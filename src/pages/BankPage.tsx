import { RefreshCw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BankImport } from '../components/BankImport';
import { BankConnect } from '../components/BankConnect';
import { BankSetup } from '../components/BankSetup';
import { BankSuggestions } from '../components/BankSuggestions';
import { useToast } from '../components/Toast';
import { createFormatters } from '../i18n';
import {
  disconnectBank, fetchBankStatus, fetchTransactions, refreshBank, removeBankSetup, saveCorrection,
  type BankConnection, type BankStatus, type Transaction,
} from '../lib/bank';
import { loadRules, saveRules, type Kind } from '../lib/recurring';
import { pageHref } from '../lib/router';
import { SyncError, type SyncConfig, type SyncErrorKind } from '../lib/sync';
import { accountLabel, mergeTransactions } from '../lib/statement';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';

const POLL_MS = 3000;
const PAGE_SIZE = 100;

/** Transactions from files stay in memory until Ordi is closed, so that other pages can be opened in between. */
let fromFiles: Transaction[] = [];

export function BankPage() {
  const { t } = useStore();
  const { config } = useSync();
  const [imported, setImported] = useState(fromFiles);
  const change = (list: Transaction[]) => {
    fromFiles = list;
    setImported(list);
  };
  const files = <BankImport imported={imported} onChange={change} />;
  if (config) return <Banks key={config.token} config={config} imported={imported} files={files} />;
  return (
    <>
      <Head />
      <div className="settings">
        {files}
        <section className="card" aria-labelledby="no-server-title">
          <h2 className="card-title" id="no-server-title">{t('bank.noServer.title')}</h2>
          <p>{t('bank.noServer.text')}</p>
          <div className="button-row">
            <a className="btn" href={pageHref('settings')}>{t('nav.settings')}</a>
          </div>
        </section>
      </div>
      <LocalAnalysis transactions={imported} />
    </>
  );
}

/** For files without a server: corrections are kept on this device. */
function LocalAnalysis({ transactions }: { transactions: Transaction[] }) {
  const [rules, setRules] = useState<Record<string, Kind>>(loadRules);
  if (transactions.length === 0) return null;
  return (
    <>
      <BankSuggestions
        transactions={transactions}
        corrections={rules}
        onCorrect={async (key, kind) => {
          const next = { ...rules, [key]: kind };
          setRules(next);
          saveRules(next);
        }}
      />
      <Transactions list={transactions} connections={[]} refreshing={false} />
    </>
  );
}

function Head({ children }: { children?: ReactNode }) {
  const { t } = useStore();
  return (
    <header className="page-head">
      <h1>{t('nav.bank')}</h1>
      {children}
    </header>
  );
}

function Banks({ config, imported, files }: { config: SyncConfig; imported: Transaction[]; files: ReactNode }) {
  const { t } = useStore();
  const { url, token } = config;
  const [status, setStatus] = useState<BankStatus | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [error, setError] = useState<SyncErrorKind | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchBankStatus({ url, token });
      const list = next.connections.length > 0 ? await fetchTransactions({ url, token }) : [];
      setStatus(next);
      setTransactions(list);
      setError(null);
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'server');
    }
  }, [url, token]);

  // Also when the user comes back from the page of the bank.
  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    document.addEventListener('visibilitychange', whenVisible);
    return () => document.removeEventListener('visibilitychange', whenVisible);
  }, [load]);

  // While the server is fetching, look again every few seconds. Every answer makes a new `status`.
  useEffect(() => {
    if (!status?.refreshing) return;
    const timer = window.setTimeout(() => void load(), POLL_MS);
    return () => window.clearTimeout(timer);
  }, [status, load]);

  const run = async (task: () => Promise<void>) => {
    try {
      await task();
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'server');
      return;
    }
    await load();
  };

  const all = useMemo(() => mergeTransactions(transactions, imported), [transactions, imported]);

  // Servers before version 0.7 do not know bank accounts and answer like a missing page.
  const problem = error && (
    <p className="field-error bank-error" role="alert">{t(error === 'notServer' ? 'bank.oldServer' : `sync.error.${error}`)}</p>
  );
  if (!status) {
    return (
      <>
        <Head />
        {problem ?? <p className="muted" role="status">{t('bank.loading')}</p>}
        {/* Files need no server, so they also work while it cannot be reached. */}
        {problem && <div className="settings">{files}</div>}
        {problem && <LocalAnalysis transactions={imported} />}
      </>
    );
  }

  const admin = config.account?.admin === true;
  const connected = status.connections.length > 0;
  const shown = connected || imported.length > 0;
  return (
    <>
      <Head>
        {status.configured && connected && (
          <button className="btn" disabled={status.refreshing} onClick={() => void run(() => refreshBank(config))}>
            <RefreshCw size={18} aria-hidden="true" className={status.refreshing ? 'spin' : undefined} />
            {t(status.refreshing ? 'bank.refreshing' : 'bank.refresh')}
          </button>
        )}
      </Head>
      {problem}
      <div className="settings">
        {!connected && files}
        {!status.configured && (admin ? <BankSetup config={config} onDone={load} /> : <p className="card">{t('bank.askAdmin')}</p>)}
        {status.connections.map((connection) => (
          <Connection
            key={connection.id}
            connection={connection}
            onRemove={() => run(() => disconnectBank(config, connection.id))}
          />
        ))}
        {status.configured && (!connected || adding) && <BankConnect config={config} />}
        {status.configured && (
          <div className="button-row bank-actions">
            {connected && !adding && <button className="btn" onClick={() => setAdding(true)}>{t('bank.connect.more')}</button>}
            {admin && <RemoveSetup onRemove={() => run(() => removeBankSetup(config))} />}
          </div>
        )}
        {connected && files}
      </div>
      {shown && (
        <BankSuggestions
          transactions={all}
          corrections={status.corrections}
          onCorrect={async (key, kind) => {
            await saveCorrection(config, key, kind);
            setStatus((current) => current && { ...current, corrections: { ...current.corrections, [key]: kind } });
          }}
        />
      )}
      {shown && <Transactions list={all} connections={status.connections} refreshing={status.refreshing} />}
    </>
  );
}

function RemoveSetup({ onRemove }: { onRemove: () => Promise<void> }) {
  const { t } = useStore();
  const [confirm, setConfirm] = useState(false);
  if (!confirm) return <button className="btn btn-quiet" onClick={() => setConfirm(true)}>{t('bank.setup.remove')}</button>;
  return (
    <div className="panel">
      <p>{t('bank.setup.remove.text')}</p>
      <div className="button-row">
        <button className="btn btn-danger" onClick={() => void onRemove()}>{t('bank.setup.remove.confirm')}</button>
        <button className="btn" onClick={() => setConfirm(false)}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}

/** Banks also report accounts in other currencies than the one in the settings. */
function useMoney(): (amount: number, currency: string) => string {
  const { settings } = useStore();
  return useMemo(() => {
    const known = new Map<string, (amount: number) => string>();
    return (amount, currency) => {
      const format = known.get(currency) ?? createFormatters(settings.language, currency || settings.currency).money;
      known.set(currency, format);
      return format(amount);
    };
  }, [settings.language, settings.currency]);
}

/** Enough of an IBAN to recognise the account. */
const shortIban = (iban: string) => (iban.length > 8 ? `${iban.slice(0, 4)} … ${iban.slice(-4)}` : iban);

function Connection({ connection, onRemove }: { connection: BankConnection; onRemove: () => Promise<void> }) {
  const { t, fmt } = useStore();
  const toast = useToast();
  const money = useMoney();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    await onRemove();
    setBusy(false);
    toast(t('bank.removed'));
  };

  return (
    <section className="card" aria-label={connection.bank}>
      <h2 className="card-title">{connection.bank}</h2>
      <ul className="bank-accounts">
        {connection.accounts.map((account) => (
          <li key={account.key}>
            <span className="entry-body">
              <span>{account.name || t('bank.account')}</span>
              {account.iban && <span className="muted small">{shortIban(account.iban)}</span>}
            </span>
            {account.balance && <span className="entry-amount">{money(account.balance.amount, account.balance.currency)}</span>}
          </li>
        ))}
      </ul>
      {connection.problem && <p className="field-error" role="alert">{t(`bank.problem.${connection.problem}`)}</p>}
      <p className="field-hint">
        {connection.accounts[0]?.fetchedAt && `${t('bank.fetched', { time: fmt.dateTime(connection.accounts[0].fetchedAt) })} `}
        {connection.problem !== 'expired' && t('bank.validUntil', { date: fmt.date(connection.validUntil.slice(0, 10)) })}
      </p>
      <div className="button-row">
        {confirm ? (
          <>
            <button className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
              <Trash2 size={18} aria-hidden="true" />
              {t('bank.remove.confirm')}
            </button>
            <button className="btn" disabled={busy} onClick={() => setConfirm(false)}>{t('common.cancel')}</button>
          </>
        ) : (
          <button className="btn btn-ghost-danger" onClick={() => setConfirm(true)}>{t('bank.remove')}</button>
        )}
      </div>
    </section>
  );
}

function Transactions({ list, connections, refreshing }: { list: Transaction[]; connections: BankConnection[]; refreshing: boolean }) {
  const { t, fmt } = useStore();
  const money = useMoney();
  const [query, setQuery] = useState('');
  const [account, setAccount] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const accounts = useMemo(() => {
    const connected = connections.flatMap((c) =>
      c.accounts.map((a) => ({ key: a.key, label: [c.bank, a.name || shortIban(a.iban)].filter(Boolean).join(' · ') })),
    );
    const others = new Set(list.map((tx) => tx.account));
    for (const { key } of connected) others.delete(key);
    return [...connected, ...[...others].map((key) => {
      const label = accountLabel(key);
      return { key, label: label === key ? shortIban(key) : label };
    })];
  }, [connections, list]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return list.filter(
      (tx) => (!account || tx.account === account) && (!needle || `${tx.name} ${tx.text}`.toLowerCase().includes(needle)),
    );
  }, [list, query, account]);

  return (
    <section className="bank-transactions" aria-labelledby="transactions-title">
      <h2 className="card-title" id="transactions-title">{t('bank.transactions')}</h2>
      <div className="toolbar">
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('bank.search')}
            aria-label={t('bank.search')}
          />
        </div>
        {accounts.length > 1 && (
          <select className="input bank-filter" aria-label={t('bank.account')} value={account} onChange={(event) => setAccount(event.target.value)}>
            <option value="">{t('bank.allAccounts')}</option>
            {accounts.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
          </select>
        )}
      </div>
      {visible.length === 0 ? (
        <p className="muted empty-note" role="status">
          {t(refreshing ? 'bank.fetching' : list.length === 0 ? 'bank.empty' : 'list.noMatch')}
        </p>
      ) : (
        <ul className="card transactions">
          {visible.slice(0, limit).map((tx, index) => (
            <li key={index}>
              <span className="entry-body">
                <span className="transaction-name">{tx.name || tx.text || t('bank.unnamed')}</span>
                {tx.name && tx.text && <span className="transaction-text">{tx.text}</span>}
                <span className="muted small">{fmt.date(tx.date)}</span>
              </span>
              <span className="entry-amount">{tx.amount > 0 ? '+' : ''}{money(tx.amount, tx.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {visible.length > limit && (
        <div className="button-row">
          <button className="btn" onClick={() => setLimit(limit + PAGE_SIZE)}>{t('bank.more')}</button>
        </div>
      )}
    </section>
  );
}
