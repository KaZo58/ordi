import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  SyncError, fetchAccount, loadOwner, loadSyncConfig, normalizeUrl, pushPull, saveOwner, saveSyncConfig, signIn, signOut,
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
  /**
   * Signs in, saves the connection and syncs. Throws a SyncError on failure.
   * When this device holds entries of another account, nothing happens yet: the returned
   * connection must be passed to `finishConnect` or `cancelConnect`.
   */
  connect: (url: string, name: string, password: string) => Promise<SyncConfig | null>;
  /** `keep` adds the entries on this device to the account, otherwise they are removed from the device first. */
  finishConnect: (config: SyncConfig, keep: boolean) => Promise<void>;
  cancelConnect: (config: SyncConfig) => void;
  /**
   * Signs this device out. With `clear`, its entries are removed from the device after a last sync.
   * Returns false (and stays signed in) when that sync failed, so that nothing gets lost.
   */
  disconnect: (clear: boolean) => Promise<boolean>;
  /** true = synced, false = failed (see `error`), null = a sync was already running and will repeat. */
  syncNow: () => Promise<boolean | null>;
}

const SyncContext = createContext<SyncApi | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const { entries, profiles, deleted, localRevision, applyRemote, clearDevice } = useStore();
  const [config, setConfig] = useState<SyncConfig | null>(loadSyncConfig);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);

  // Refs give the sync loop the latest values without restarting timers.
  const state = useRef({ entries, profiles, deleted });
  state.current = { entries, profiles, deleted };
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
            profiles: [...state.current.profiles],
            deleted: { ...state.current.deleted },
          });
          if (generation !== connection.current) {
            again.current = true;
            continue;
          }
          applyRemote(remote);
          // Connected with a token from before version 0.4: find out which account it belongs to now.
          const account = cfg.account ?? (await fetchAccount(cfg).catch(() => undefined));
          if (generation !== connection.current) {
            again.current = true;
            continue;
          }
          if (account) saveOwner(account.id);
          const next: SyncConfig = { ...cfg, account, lastSync: new Date().toISOString() };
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

  const setConnection = useCallback((cfg: SyncConfig | null) => {
    connection.current += 1;
    configRef.current = cfg;
    saveSyncConfig(cfg);
    setConfig(cfg);
    setError(null);
  }, []);

  const cancelConnect = useCallback((cfg: SyncConfig) => {
    signOut(cfg).catch(() => {
      // The unused session stays on the server; it does no harm.
    });
  }, []);

  const finishConnect = useCallback(
    async (cfg: SyncConfig, keep: boolean) => {
      if (!keep) {
        clearDevice();
        // The next sync may start before React has rendered the empty state.
        state.current = { entries: [], profiles: [], deleted: {} };
      }
      setConnection(cfg);
      await run();
    },
    [clearDevice, run, setConnection],
  );

  const connect = useCallback(
    async (rawUrl: string, name: string, password: string) => {
      const url = normalizeUrl(rawUrl);
      if (!url) throw new SyncError('invalidUrl');
      const cfg = await signIn(url, name.trim(), password.trim());
      const owner = loadOwner();
      const { entries: own, profiles: ownProfiles } = state.current;
      if (owner && owner !== cfg.account?.id && (own.length > 0 || ownProfiles.length > 0)) return cfg;
      // An empty device brings nothing along, unless it was signed in here before: then it may
      // have deleted something in the meantime.
      await finishConnect(cfg, own.length > 0 || ownProfiles.length > 0 || owner === cfg.account?.id);
      return null;
    },
    [finishConnect],
  );

  const disconnect = useCallback(
    async (clear: boolean) => {
      const cfg = configRef.current;
      if (!cfg) return true;
      if (clear) {
        // null means that a sync is running already: wait for it and check again.
        let synced = await run();
        while (synced === null) {
          await new Promise((resolve) => window.setTimeout(resolve, 200));
          synced = await run();
        }
        if (!synced) return false;
      }
      setConnection(null);
      if (clear) {
        clearDevice();
        saveOwner(null);
      }
      cancelConnect(cfg);
      return true;
    },
    [cancelConnect, clearDevice, run, setConnection],
  );

  const api = useMemo<SyncApi>(
    () => ({ config, syncing, error, connect, finishConnect, cancelConnect, disconnect, syncNow: run }),
    [config, syncing, error, connect, finishConnect, cancelConnect, disconnect, run],
  );

  return <SyncContext.Provider value={api}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncApi {
  const api = useContext(SyncContext);
  if (!api) throw new Error('useSync must be used inside <SyncProvider>');
  return api;
}
