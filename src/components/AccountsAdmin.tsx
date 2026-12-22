import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  SyncError, createAccount, deleteAccount, listAccounts, resetPassword,
  type Account, type SyncConfig, type SyncErrorKind,
} from '../lib/sync';
import { useStore } from '../state/store';
import { PasswordNote } from './PasswordNote';
import { useToast } from './Toast';

/** Account management, for administrators of the server. */
export function AccountsAdmin({ config }: { config: SyncConfig }) {
  const { t } = useStore();
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<{ id: string; action: 'reset' | 'delete' } | null>(null);
  const [secret, setSecret] = useState<{ name: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);
  const { url, token } = config;

  const load = useCallback(async () => setAccounts(await listAccounts({ url, token })), [url, token]);

  /** Runs a request and shows its error, if any. */
  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'unreachable');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => void run(load), [run, load]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim();
    if (!wanted) return;
    void run(async () => {
      const password = await createAccount(config, wanted);
      setSecret({ name: wanted, password });
      setName('');
      await load();
    });
  };

  const reset = (account: Account) =>
    run(async () => {
      const password = await resetPassword(config, account.id);
      setSecret({ name: account.name, password });
      setOpen(null);
    });

  const remove = (account: Account) =>
    run(async () => {
      await deleteAccount(config, account.id);
      setOpen(null);
      toast(t('accounts.deleted'));
      await load();
    });

  return (
    <section className="card" aria-labelledby="accounts-title">
      <h2 className="card-title" id="accounts-title">{t('accounts.title')}</h2>
      <p>{t('accounts.text')}</p>

      {accounts && (
        <ul className="manage-list">
          {accounts.map((account) => {
            const action = open?.id === account.id ? open.action : null;
            const toggle = (next: 'reset' | 'delete') => setOpen(action === next ? null : { id: account.id, action: next });
            return (
              <li key={account.id}>
                <div className="manage-row">
                  <span className="manage-name">
                    {account.name}
                    {account.admin && <span className="muted small">{t('accounts.admin')}</span>}
                  </span>
                  {account.id !== config.account?.id && (
                    <button
                      className="icon-btn"
                      aria-label={t('accounts.reset', { name: account.name })}
                      aria-expanded={action === 'reset'}
                      onClick={() => toggle('reset')}
                    >
                      <KeyRound size={18} aria-hidden="true" />
                    </button>
                  )}
                  {!account.admin && (
                    <button
                      className="icon-btn"
                      aria-label={t('accounts.delete', { name: account.name })}
                      aria-expanded={action === 'delete'}
                      onClick={() => toggle('delete')}
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {action && (
                  <div className="manage-confirm">
                    <p>{t(action === 'reset' ? 'accounts.reset.text' : 'accounts.delete.text', { name: account.name })}</p>
                    <div className="button-row">
                      {action === 'reset' ? (
                        <button className="btn btn-primary" disabled={busy} onClick={() => reset(account)}>{t('accounts.reset.confirm')}</button>
                      ) : (
                        <button className="btn btn-danger" disabled={busy} onClick={() => remove(account)}>{t('form.delete.confirm')}</button>
                      )}
                      <button className="btn" onClick={() => setOpen(null)}>{t('common.cancel')}</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {secret && <PasswordNote key={secret.password} {...secret} onClose={() => setSecret(null)} />}
      {error && <p className="field-error" role="alert">{t(`sync.error.${error}`)}</p>}

      <form className="inline-form" onSubmit={add}>
        <input
          className="input"
          value={name}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t('sync.name')}
          aria-label={t('sync.name')}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !name.trim()}>
          <Plus size={18} aria-hidden="true" />
          {t('accounts.add')}
        </button>
      </form>
      <p className="field-hint">{t('accounts.add.hint')}</p>
    </section>
  );
}
