import { Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { isNative } from '../lib/platform';
import { availableUpdate, checkForUpdate, loadUpdateState } from '../lib/update';
import { useStore } from '../state/store';

/** Only in the Android app: the website is updated together with its server. */
export function UpdateSettings() {
  const { t, settings, updateSettings } = useStore();
  const [state, setState] = useState(loadUpdateState);
  const [status, setStatus] = useState<'idle' | 'checking' | 'done' | 'failed'>('idle');
  if (!isNative()) return null;
  const update = availableUpdate(state);

  const check = async () => {
    setStatus('checking');
    try {
      setState(await checkForUpdate());
      setStatus('done');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <section className="card" aria-labelledby="update-title">
      <h2 className="card-title" id="update-title">{t('update.title')}</h2>
      <div role="status">
        {update ? (
          <p>{t('update.available', { version: update.version })}</p>
        ) : (
          <p>{status === 'done' ? t('update.none', { version: __APP_VERSION__ }) : t('about.version', { version: __APP_VERSION__ })}</p>
        )}
        {status === 'failed' && <p className="field-error">{t('update.failed')}</p>}
      </div>
      <div className="button-row">
        {update && (
          <a className="btn btn-primary" href={update.url} target="_blank" rel="noreferrer noopener">
            <Download size={18} aria-hidden="true" />
            {t('update.download')}
          </a>
        )}
        <button className="btn" onClick={check} disabled={status === 'checking'}>
          <RefreshCw size={18} aria-hidden="true" />
          {status === 'checking' ? t('update.checking') : t('update.check')}
        </button>
      </div>
      {update && <p className="field-hint">{t('update.install.hint')}</p>}
      <label className="switch-row">
        <span>
          <span className="switch-title">{t('update.auto')}</span>
          <span className="field-hint">{t('update.auto.hint')}</span>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={settings.checkUpdates}
          onChange={(event) => updateSettings({ checkUpdates: event.target.checked })}
        />
      </label>
    </section>
  );
}
