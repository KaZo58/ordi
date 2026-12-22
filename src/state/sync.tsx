import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  SyncError, checkServer, loadSyncConfig, normalizeUrl, pushPull, saveSyncConfig,
  type SyncConfig, type SyncErrorKind,
} from '../lib/sync';
import { useStore } from './store';

/** Wait this long after a change before syncing, so quick edits go out together. */
const CHANGE_DELAY_MS = 1500;
const INTERVAL_MS = 5 * 60_000;

interface SyncApi {
  config: SyncConfig | null;
  syncing: boolean;
  /** Problem of the last attempt, cleared by the next successful sync. */
  error: SyncErrorKind | null;
  /** Checks the server, saves the connection and syncs. Throws a SyncError on failure. */
  connect: (url: string, token: string) => Promise<void>;
  disconnect: () => void;
  /** true = synced, false = failed (see `error`), null = a sync was already running and will repeat. */
  syncNow: () => Promise<boolean | null>;
}

const SyncContext = createContext<SyncApi | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const { entries, deleted, localRevision, applyRemote } = useStore();
  const [config, setConfig] = useState<SyncConfig | null>(loadSyncConfig);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);

  // Refs give the sync loop the latest values without restarting timers.
  const state = useRef({ entries, deleted });
  state.current = { entries, deleted };
  const configRef = useRef<SyncConfig | null>(config);
  /** Changes whenever the connection changes, so answers from an old connection are ignored. */
  const connection = useRef(0);
  const running = useRef(false);
  const again = useRef(false);

  const run = useCallback(async (): Promise<boolean | null> => {
    if (!configRef.current) return false;
    if (running.current) {
      again.current = true;
      return null;
    }
    running.current = true;
    setSyncing(true);
    let ok = false;
    try {
      do {
        again.current = false;
        const cfg: SyncConfig | null = configRef.current;
        if (!cfg) break;
        const generation = connection.current;
        try {
          const remote = await pushPull(cfg, {
            entries: [...state.current.entries],
            deleted: { ...state.current.deleted },
          });
          if (generation !== connection.current) {
            again.current = true;
            continue;
          }
          applyRemote(remote);
          const next: SyncConfig = { ...cfg, lastSync: new Date().toISOString() };
          configRef.current = next;
          saveSyncConfig(next);
          setConfig(next);
          setError(null);
          ok = true;
        } catch (err) {
          if (generation !== connection.current) {
            again.current = true;
            continue;
          }
          setError(err instanceof SyncError ? err.kind : 'unreachable');
          ok = false;
        }
      } while (again.current);
    } finally {
      running.current = false;
      setSyncing(false);
    }
    return ok;
  }, [applyRemote]);

  // Sync on start, when the app comes back to the foreground or online, and every few minutes.
  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    void run();
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('online', whenVisible);
    const timer = window.setInterval(whenVisible, INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('online', whenVisible);
      window.clearInterval(timer);
    };
  }, [run]);

  // Sync shortly after every change made on this device.
  useEffect(() => {
    if (localRevision === 0 || !configRef.current) return;
    const timer = window.setTimeout(() => void run(), CHANGE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [localRevision, run]);

  const connect = useCallback(
    async (rawUrl: string, rawToken: string) => {
      const url = normalizeUrl(rawUrl);
      if (!url) throw new SyncError('invalidUrl');
      const token = rawToken.trim();
      if (!token) throw new SyncError('unauthorized');
      const cfg: SyncConfig = { url, token };
      await checkServer(cfg);
      connection.current += 1;
      configRef.current = cfg;
      saveSyncConfig(cfg);
      setConfig(cfg);
      setError(null);
      await run();
    },
    [run],
  );

  const disconnect = useCallback(() => {
    connection.current += 1;
    configRef.current = null;
    saveSyncConfig(null);
    setConfig(null);
    setError(null);
  }, []);

  const api = useMemo<SyncApi>(
    () => ({ config, syncing, error, connect, disconnect, syncNow: run }),
    [config, syncing, error, connect, disconnect, run],
  );

  return <SyncContext.Provider value={api}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncApi {
  const api = useContext(SyncContext);
  if (!api) throw new Error('useSync must be used inside <SyncProvider>');
  return api;
}
