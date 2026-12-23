import { CloudOff, X } from 'lucide-react';
import { useState } from 'react';
import { pageHref } from '../lib/router';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';

/** Time until which the notice stays closed, in milliseconds. */
const CLOSED_KEY = 'ordi.localNotice';
const CLOSED_FOR_MS = 30 * 24 * 60 * 60_000;

function isClosed(): boolean {
  try {
    const until = Number(localStorage.getItem(CLOSED_KEY));
    return until > Date.now() && until <= Date.now() + CLOSED_FOR_MS;
  } catch {
    return false;
  }
}

/** Slim strip at the top: without a server, the entries exist on this device only. */
export function LocalNotice() {
  const { t } = useStore();
  const { config } = useSync();
  const [closed, setClosed] = useState(isClosed);
  if (config || closed) return null;

  const close = () => {
    try {
      localStorage.setItem(CLOSED_KEY, String(Date.now() + CLOSED_FOR_MS));
    } catch {
      // Storage blocked: closed until the next start.
    }
    setClosed(true);
  };

  // The settings open at the top; go on to the section this is about.
  const showSection = () => window.setTimeout(() => document.getElementById('sync-title')?.scrollIntoView(), 100);

  return (
    <aside className="local-notice" aria-label={t('local.label')}>
      <CloudOff size={16} aria-hidden="true" />
      <p>
        {t('local.text')} <a href={pageHref('settings')} onClick={showSection}>{t('local.action')}</a>
      </p>
      <button className="local-notice-close" aria-label={t('local.close')} onClick={close}>
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  );
}
