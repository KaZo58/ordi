import { Cloud, CloudAlert, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { isNative } from '../lib/platform';
import { SyncError, type SyncConfig, type SyncErrorKind } from '../lib/sync';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';
import { AccountsAdmin } from './AccountsAdmin';
import { ChangePassword } from './ChangePassword';
import { useToast } from './Toast';

/** The website usually comes from the user's own server, so its address is a good suggestion. */
function suggestedUrl(): string {
  return isNative() ? '' : new URL('.', window.location.href).href.replace(/\/$/, '');
}

export function SyncSettings() {
  const { t } = useStore();
  const { config, error } = useSync();
  return (
    <>
      <section className="card" aria-labelledby="sync-title">
        <h2 className="card-title" id="sync-title">{t('sync.title')}</h2>
        {!config && <p>{t('sync.text')}</p>}
        {config && <Connected config={config} />}
        {(!config || error === 'signedOut') && <SignIn previous={config} />}
      </section>
      {config?.account?.admin && error !== 'signedOut' && <AccountsAdmin key={config.token} config={config} />}
    </>
  );
}

function SignIn({ previous }: { previous: SyncConfig | null }) {
  const { t, entries } = useStore();
  const sync = useSync();
  const toast = useToast();
  const [url, setUrl] = useState(previous?.url ?? suggestedUrl);
  const [name, setName] = useState(previous?.account?.name ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);
  /** Signed in, but this device holds entries of another account: the user has to decide. */
  const [pending, setPending] = useState<SyncConfig | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const undecided = await sync.connect(url, name, password);
      setPassword('');
      if (undecided) setPending(undecided);
      else toast(t('sync.connectedToast'));
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'unreachable');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (config: SyncConfig, keep: boolean) => {
    setBusy(true);
    await sync.finishConnect(config, keep);
    toast(t('sync.connectedToast'));
  };

  if (pending) {
    return (
      <div className="panel" role="alertdialog" aria-labelledby="other-title">
        <h3 className="panel-title" id="other-title">{t('sync.other.title')}</h3>
        <p>{t('sync.other.text', { count: entries.length, name: pending.account?.name ?? '' })}</p>
        <div className="button-row">
          <button className="btn btn-primary" disabled={busy} onClick={() => decide(pending, false)}>{t('sync.other.remove')}</button>
          <button className="btn" disabled={busy} onClick={() => decide(pending, true)}>{t('sync.other.keep')}</button>
          <button
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => {
              sync.cancelConnect(pending);
              setPending(null);
            }}
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="sync-form" onSubmit={submit} noValidate>
      <div className="field">
        <label className="label" htmlFor="sync-url">{t('sync.url')}</label>
        <input
          id="sync-url"
          className="input"
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={url}
          placeholder="https://ordi.example.com"
          aria-describedby="sync-url-hint"
          aria-invalid={error === 'invalidUrl' || error === 'notServer' || error === 'unreachable' ? true : undefined}
          onChange={(event) => setUrl(event.target.value)}
        />
        <p className="field-hint" id="sync-url-hint">{t('sync.url.hint')}</p>
      </div>
      <div className="field">
        <label className="label" htmlFor="sync-name">{t('sync.name')}</label>
        <input
          id="sync-name"
          className="input"
          autoComplete="username"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={name}
          aria-invalid={error === 'wrongLogin' ? true : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="sync-password">{t('sync.password')}</label>
        <input
          id="sync-password"
          className="input"
          type="password"
          autoComplete="current-password"
          value={password}
          aria-describedby="sync-password-hint"
          aria-invalid={error === 'wrongLogin' ? true : undefined}
          onChange={(event) => setPassword(event.target.value)}
        />
        <p className="field-hint" id="sync-password-hint">{t('sync.password.hint')}</p>
      </div>
      {error && <p className="field-error" role="alert">{t(`sync.error.${error}`)}</p>}
      <div className="button-row">
        <button type="submit" className="btn btn-primary" disabled={busy || !url.trim() || !name.trim() || !password.trim()}>
          <LogIn size={18} aria-hidden="true" />
          {busy ? t('sync.connecting') : t('sync.connect')}
        </button>
      </div>
    </form>
  );
}

function Connected({ config }: { config: SyncConfig }) {
  const { t, fmt } = useStore();
  const sync = useSync();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const host = new URL(config.url).host;
  const signedOut = sync.error === 'signedOut';
  const StateIcon = sync.error ? CloudAlert : Cloud;

  const syncNow = async () => {
    if (await sync.syncNow()) toast(t('sync.done'));
  };

  const leave = async (clear: boolean) => {
    setBusy(true);
    setClearFailed(false);
    const done = await sync.disconnect(clear);
    // On success this component is gone.
    if (done) toast(t('sync.disconnected'));
    else {
      setBusy(false);
      setClearFailed(true);
    }
  };

  return (
    <>
      <p className="sync-state">
        <StateIcon size={18} aria-hidden="true" />
        {config.account ? t('sync.connectedAs', { name: config.account.name, host }) : t('sync.connected', { host })}
      </p>
      <p className="muted small" role="status">
        {sync.syncing
          ? t('sync.syncing')
          : config.lastSync
            ? t('sync.last', { time: fmt.dateTime(config.lastSync) })
            : t('sync.never')}
      </p>
      {sync.error && <p className="field-error">{t(`sync.error.${sync.error}`)}</p>}

      {leaving ? (
        <div className="panel">
          <h3 className="panel-title">{t('sync.disconnect')}</h3>
          <p>{t('sync.leave.text')}</p>
          {clearFailed && <p className="field-error" role="alert">{t('sync.leave.failed')}</p>}
          <div className="button-row">
            <button className="btn btn-primary" disabled={busy} onClick={() => leave(false)}>{t('sync.leave.keep')}</button>
            {!signedOut && <button className="btn" disabled={busy} onClick={() => leave(true)}>{t('sync.leave.clear')}</button>}
            <button className="btn btn-quiet" disabled={busy} onClick={() => setLeaving(false)}>{t('common.cancel')}</button>
          </div>
        </div>
      ) : (
        <div className="button-row">
          {!signedOut && (
            <button className="btn" onClick={syncNow} disabled={sync.syncing}>
              <RefreshCw size={18} aria-hidden="true" />
              {t('sync.now')}
            </button>
          )}
          {config.account && !signedOut && <ChangePassword config={config} />}
          <button className="btn btn-quiet" onClick={() => setLeaving(true)}>
            <LogOut size={18} aria-hidden="true" />
            {t('sync.disconnect')}
          </button>
        </div>
      )}
      {!signedOut && <p className="field-hint">{t('sync.auto.hint')}</p>}
    </>
  );
}
