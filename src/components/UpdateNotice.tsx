import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isNative } from '../lib/platform';
import { availableUpdate, checkForUpdate, isCheckDue, loadUpdateState, saveUpdateState } from '../lib/update';
import { useStore } from '../state/store';

/** Looks for a new Android app once a day, if the user wants that, and points it out. */
export function UpdateNotice() {
  const { t, settings } = useStore();
  const [state, setState] = useState(loadUpdateState);
  const active = isNative() && settings.checkUpdates;

  useEffect(() => {
    if (!active) return;
    const check = () => {
      if (document.visibilityState !== 'visible' || !isCheckDue(loadUpdateState())) return;
      checkForUpdate().then(setState, () => {
        // Offline or GitHub not reachable: try again next time, without bothering anyone.
      });
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [active]);

  const update = active ? availableUpdate(state) : null;
  if (!update || state.dismissed === update.version) return null;

  const dismiss = () => {
    const next = { ...loadUpdateState(), dismissed: update.version };
    saveUpdateState(next);
    setState(next);
  };

  return (
    <aside className="update-notice" aria-label={t('update.title')}>
      <p>{t('update.available', { version: update.version })}</p>
      <a className="btn btn-primary" href={update.url} target="_blank" rel="noreferrer noopener">
        <Download size={18} aria-hidden="true" />
        {t('update.download')}
      </a>
      <button className="icon-btn" aria-label={t('common.close')} onClick={dismiss}>
        <X size={18} aria-hidden="true" />
      </button>
    </aside>
  );
}
