import { Cloud, RefreshCw, Unplug } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { SyncError, type SyncErrorKind } from '../lib/sync';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';
import { useToast } from './Toast';

export function SyncSettings() {
  const { t, fmt } = useStore();
  const sync = useSync();
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<SyncErrorKind | null>(null);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await sync.connect(url, token);
      setToken('');
      toast(t('sync.connectedToast'));
    } catch (error) {
      setFormError(error instanceof SyncError ? error.kind : 'unreachable');
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    const result = await sync.syncNow();
    if (result) toast(t('sync.done'));
  };

  const disconnect = () => {
    sync.disconnect();
    toast(t('sync.disconnected'));
  };

  return (
    <section className="card" aria-labelledby="sync-title">
      <h2 className="card-title" id="sync-title">{t('sync.title')}</h2>
      <p>{t('sync.text')}</p>

      {sync.config ? (
        <>
          <p className="sync-state">
            <Cloud size={18} aria-hidden="true" />
            {t('sync.connected', { host: new URL(sync.config.url).host })}
          </p>
          <p className="muted small" role="status">
            {sync.syncing
              ? t('sync.syncing')
              : sync.config.lastSync
                ? t('sync.last', { time: fmt.dateTime(sync.config.lastSync) })
                : t('sync.never')}
          </p>
          {sync.error && <p className="field-error">{t(`sync.error.${sync.error}`)}</p>}
          <div className="button-row">
            <button className="btn" onClick={syncNow} disabled={sync.syncing}>
              <RefreshCw size={18} aria-hidden="true" />
              {t('sync.now')}
            </button>
            <button className="btn btn-quiet" onClick={disconnect}>
              <Unplug size={18} aria-hidden="true" />
              {t('sync.disconnect')}
            </button>
          </div>
          <p className="field-hint">{t('sync.disconnect.hint')}</p>
        </>
      ) : (
        <form className="sync-form" onSubmit={connect} noValidate>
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
              aria-invalid={formError === 'invalidUrl' || formError === 'notServer' || formError === 'unreachable' ? true : undefined}
              onChange={(event) => setUrl(event.target.value)}
            />
            <p className="field-hint" id="sync-url-hint">{t('sync.url.hint')}</p>
          </div>
          <div className="field">
            <label className="label" htmlFor="sync-token">{t('sync.token')}</label>
            <input
              id="sync-token"
              className="input"
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={token}
              aria-describedby="sync-token-hint"
              aria-invalid={formError === 'unauthorized' ? true : undefined}
              onChange={(event) => setToken(event.target.value)}
            />
            <p className="field-hint" id="sync-token-hint">{t('sync.token.hint')}</p>
          </div>
          {formError && <p className="field-error" role="alert">{t(`sync.error.${formError}`)}</p>}
          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={busy || !url.trim() || !token.trim()}>
              <Cloud size={18} aria-hidden="true" />
              {busy ? t('sync.connecting') : t('sync.connect')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
