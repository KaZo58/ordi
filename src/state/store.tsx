import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { mergeState, type SyncedState } from '../../shared/merge.js';
import { createFormatters, createTranslate, type Formatters, type Translate } from '../i18n';
import { todayISO } from '../lib/dates';
import { entriesOf, profileOf, profileOptions, resolveProfile, type ProfileOption } from '../lib/profiles';
import { loadData, newId, saveData, type AppData } from '../lib/storage';
import { DEFAULT_PROFILE, type Entry, type ISODate, type Profile, type Settings } from '../types';

export type EntryDraft = Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>;

interface Store {
  /** Entries of all profiles. */
  entries: readonly Entry[];
  /** Entries of the chosen profile (or of all profiles, if that is the choice). */
  visibleEntries: readonly Entry[];
  /** Stored profiles, as they are synced and exported. */
  profiles: readonly Profile[];
  /** Profiles to choose from; always contains the default profile. */
  profileList: readonly ProfileOption[];
  /** Id of the chosen profile, or `ALL_PROFILES`. */
  profile: string;
  /** Name of the profile an entry belongs to. */
  profileName: (entry: Entry) => string;
  /** Tombstones of deleted entries and profiles, sent along when syncing. */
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
  /** Adds a profile and shows it. */
  addProfile: (name: string) => void;
  renameProfile: (id: string, name: string) => void;
  /** Deletes a profile together with its entries. The default profile cannot be deleted. */
  deleteProfile: (id: string) => void;
  /** Imports entries and profiles. New or changed entries count as changed now, so they win when syncing. */
  mergeEntries: (entries: readonly Entry[], profiles?: readonly Profile[]) => void;
  deleteAllEntries: () => void;
  /** Merges data received from the sync server into the local data. */
  applyRemote: (remote: SyncedState<Entry, Profile>) => void;
  /** Empties this device only. Nothing is deleted on the server or on other devices. */
  clearDevice: () => void;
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

  const addProfile = useCallback((name: string) => {
    const now = new Date().toISOString();
    const id = newId();
    setData((d) => ({
      ...d,
      profiles: [...d.profiles, { id, name, createdAt: now, updatedAt: now }],
      settings: { ...d.settings, profile: id },
    }));
    changed();
  }, [changed]);

  const renameProfile = useCallback((id: string, name: string) => {
    const now = new Date().toISOString();
    setData((d) => {
      const current = d.profiles.find((p) => p.id === id);
      const next: Profile = { id, name, createdAt: current?.createdAt ?? now, updatedAt: now };
      return { ...d, profiles: [...d.profiles.filter((p) => p.id !== id), next] };
    });
    changed();
  }, [changed]);

  const deleteProfile = useCallback((id: string) => {
    if (id === DEFAULT_PROFILE) return;
    const now = new Date().toISOString();
    setData((d) => {
      const deleted = { ...d.deleted, [id]: now };
      for (const entry of d.entries) if (entry.profileId === id) deleted[entry.id] = now;
      return {
        ...d,
        entries: d.entries.filter((e) => e.profileId !== id),
        profiles: d.profiles.filter((p) => p.id !== id),
        deleted,
        settings: d.settings.profile === id ? { ...d.settings, profile: DEFAULT_PROFILE } : d.settings,
      };
    });
    changed();
  }, [changed]);

  const mergeEntries = useCallback((incoming: readonly Entry[], incomingProfiles: readonly Profile[] = []) => {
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
      const profiles = new Map(d.profiles.map((p) => [p.id, p]));
      for (const profile of incomingProfiles) {
        if (profiles.get(profile.id)?.name === profile.name) continue;
        profiles.set(profile.id, { ...profile, updatedAt: now });
        delete deleted[profile.id];
      }
      return { ...d, entries: [...byId.values()], profiles: [...profiles.values()], deleted };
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

  const applyRemote = useCallback((remote: SyncedState<Entry, Profile>) => {
    setData((d) => {
      const merged = mergeState<Entry, Profile>({ entries: d.entries, profiles: d.profiles, deleted: d.deleted }, remote);
      const same =
        JSON.stringify(merged.entries) === JSON.stringify(d.entries) &&
        JSON.stringify(merged.profiles) === JSON.stringify(d.profiles) &&
        JSON.stringify(merged.deleted) === JSON.stringify(d.deleted);
      return same ? d : { ...d, ...merged };
    });
  }, []);

  const clearDevice = useCallback(() => {
    setData((d) => ({
      entries: [],
      profiles: [],
      deleted: {},
      settings: { ...d.settings, profile: DEFAULT_PROFILE },
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setData((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  }, []);

  const { language, currency } = data.settings;
  const t = useMemo(() => createTranslate(language), [language]);
  const fmt = useMemo(() => createFormatters(language, currency), [language, currency]);

  const profileList = useMemo(() => profileOptions(data.profiles, t('profile.default')), [data.profiles, t]);
  const profile = resolveProfile(data.settings.profile, profileList);
  const visibleEntries = useMemo(() => entriesOf(data.entries, profile, profileList), [data.entries, profile, profileList]);
  const profileName = useCallback(
    (entry: Entry) => {
      const id = profileOf(entry, profileList);
      return profileList.find((option) => option.id === id)?.name ?? '';
    },
    [profileList],
  );

  const store = useMemo<Store>(
    () => ({
      entries: data.entries,
      visibleEntries,
      profiles: data.profiles,
      profileList,
      profile,
      profileName,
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
      addProfile,
      renameProfile,
      deleteProfile,
      deleteAllEntries,
      applyRemote,
      clearDevice,
      updateSettings,
    }),
    [
      data, visibleEntries, profileList, profile, profileName, localRevision, today, t, fmt, addEntry, updateEntry, deleteEntry,
      mergeEntries, addProfile, renameProfile, deleteProfile, deleteAllEntries, applyRemote, clearDevice, updateSettings,
    ],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
