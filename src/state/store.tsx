import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { mergeState, type SyncedState } from '../../shared/merge.js';
import { createFormatters, createTranslate, type Formatters, type Translate } from '../i18n';
import { todayISO } from '../lib/dates';
import { loadData, newId, saveData, type AppData } from '../lib/storage';
import type { Entry, ISODate, Settings } from '../types';

export type EntryDraft = Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>;

interface Store {
  entries: readonly Entry[];
  /** Tombstones of deleted entries, sent along when syncing. */
  deleted: Readonly<Record<string, string>>;
  /** Counts changes made on this device (not those received by syncing). */
  localRevision: number;
  settings: Settings;
  today: ISODate;
  t: Translate;
  fmt: Formatters;
  addEntry: (draft: EntryDraft) => void;
  updateEntry: (id: string, draft: EntryDraft) => void;
  deleteEntry: (id: string) => void;
  /** Imports entries. New or changed entries count as changed now, so they win when syncing. */
  mergeEntries: (entries: readonly Entry[]) => void;
  deleteAllEntries: () => void;
  /** Merges data received from the sync server into the local data. */
  applyRemote: (remote: SyncedState<Entry>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
}

const StoreContext = createContext<Store | null>(null);

/** Entry content without its timestamps, to tell whether an import changes anything. */
function content(entry: Entry): string {
  const { createdAt: _c, updatedAt: _u, ...rest } = entry;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(loadData);
  const [localRevision, setLocalRevision] = useState(0);
  const [today, setToday] = useState<ISODate>(() => todayISO());
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    saveData(data);
  }, [data]);

  // Keep "today" current when the app stays open overnight or returns from the background.
  useEffect(() => {
    const refresh = () => setToday(todayISO());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const changed = useCallback(() => setLocalRevision((r) => r + 1), []);

  const addEntry = useCallback((draft: EntryDraft) => {
    const now = new Date().toISOString();
    const id = newId();
    setData((d) => ({ ...d, entries: [...d.entries, { ...draft, id, createdAt: now, updatedAt: now }] }));
    changed();
  }, [changed]);

  const updateEntry = useCallback((id: string, draft: EntryDraft) => {
    const now = new Date().toISOString();
    setData((d) => ({
      ...d,
      entries: d.entries.map((e) => (e.id === id ? { ...draft, id, createdAt: e.createdAt, updatedAt: now } : e)),
    }));
    changed();
  }, [changed]);

  const deleteEntry = useCallback((id: string) => {
    const now = new Date().toISOString();
    setData((d) => ({
      ...d,
      entries: d.entries.filter((e) => e.id !== id),
      deleted: { ...d.deleted, [id]: now },
    }));
    changed();
  }, [changed]);

  const mergeEntries = useCallback((incoming: readonly Entry[]) => {
    const now = new Date().toISOString();
    setData((d) => {
      const byId = new Map(d.entries.map((e) => [e.id, e]));
      const deleted = { ...d.deleted };
      for (const entry of incoming) {
        const current = byId.get(entry.id);
        if (current && content(current) === content(entry)) continue;
        byId.set(entry.id, { ...entry, updatedAt: now });
        delete deleted[entry.id];
      }
      return { ...d, entries: [...byId.values()], deleted };
    });
    changed();
  }, [changed]);

  const deleteAllEntries = useCallback(() => {
    const now = new Date().toISOString();
    setData((d) => {
      const deleted = { ...d.deleted };
      for (const entry of d.entries) deleted[entry.id] = now;
      return { ...d, entries: [], deleted };
    });
    changed();
  }, [changed]);

  const applyRemote = useCallback((remote: SyncedState<Entry>) => {
    setData((d) => {
      const merged = mergeState({ entries: d.entries, deleted: d.deleted }, remote);
      const same =
        JSON.stringify(merged.entries) === JSON.stringify(d.entries) &&
        JSON.stringify(merged.deleted) === JSON.stringify(d.deleted);
      return same ? d : { ...d, entries: merged.entries, deleted: merged.deleted };
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setData((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  }, []);

  const { language, currency } = data.settings;
  const t = useMemo(() => createTranslate(language), [language]);
  const fmt = useMemo(() => createFormatters(language, currency), [language, currency]);

  const store = useMemo<Store>(
    () => ({
      entries: data.entries,
      deleted: data.deleted,
      localRevision,
      settings: data.settings,
      today,
      t,
      fmt,
      addEntry,
      updateEntry,
      deleteEntry,
      mergeEntries,
      deleteAllEntries,
      applyRemote,
      updateSettings,
    }),
    [data, localRevision, today, t, fmt, addEntry, updateEntry, deleteEntry, mergeEntries, deleteAllEntries, applyRemote, updateSettings],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
