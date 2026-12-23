import {
  ALL_PROFILES, BILLING_CYCLES, CATEGORIES, DEFAULT_PROFILE, DEFAULT_SETTINGS, LANGUAGES, PERIOD_UNITS, THEME_SETTINGS,
  type Entry, type Profile, type Settings,
} from '../types.ts';
import { isValidISO } from './dates.ts';

const DATA_KEY = 'ordi.v1';
/** Read by the inline script in index.html before the app starts. */
const THEME_KEY = 'ordi.theme';

export const BACKUP_FORMAT = 'ordi-backup';
export const BACKUP_VERSION = 1;
const MAX_ENTRIES = 5000;
export const MAX_PROFILES = 50;
export const MAX_PROFILE_NAME = 40;
const MAX_TOMBSTONES = 20000;

export interface AppData {
  entries: Entry[];
  /** The profiles the user has made, plus the default one if it has been renamed. */
  profiles: Profile[];
  /** Tombstones of deleted entries and profiles (id → time of deletion), so deletions reach other devices. */
  deleted: Record<string, string>;
  settings: Settings;
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, max);
  return trimmed || undefined;
}

function positiveNumber(value: unknown, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? value : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

/** Validates data from storage or a backup file. Returns null for anything unusable. */
export function sanitizeEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id, 64);
  const category = oneOf(r.category, CATEGORIES);
  const name = text(r.name, 120);
  if (!id || !category || !name) return null;
  const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount >= 0 ? r.amount : 0;
  const now = new Date().toISOString();
  const profileId = text(r.profileId, 64);
  return {
    id,
    profileId: profileId === DEFAULT_PROFILE ? undefined : profileId,
    category,
    type: text(r.type, 64) ?? 'custom',
    customType: text(r.customType, 60),
    name,
    provider: text(r.provider, 120),
    amount: Math.min(amount, 1e9),
    cycle: oneOf(r.cycle, BILLING_CYCLES) ?? 'monthly',
    startDate: isValidISO(r.startDate) ? r.startDate : undefined,
    nextPayment: isValidISO(r.nextPayment) ? r.nextPayment : undefined,
    endDate: isValidISO(r.endDate) ? r.endDate : undefined,
    autoRenew: r.autoRenew === true,
    renewalMonths: positiveNumber(r.renewalMonths, 600),
    noticeValue: positiveNumber(r.noticeValue, 3650),
    noticeUnit: oneOf(r.noticeUnit, PERIOD_UNITS),
    reference: text(r.reference, 120),
    notes: text(r.notes, 4000),
    status: r.status === 'cancelled' ? 'cancelled' : 'active',
    createdAt: text(r.createdAt, 40) ?? now,
    updatedAt: text(r.updatedAt, 40) ?? now,
  };
}

export function sanitizeEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const item of raw.slice(0, MAX_ENTRIES)) {
    const entry = sanitizeEntry(item);
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      entries.push(entry);
    }
  }
  return entries;
}

export function sanitizeProfiles(raw: unknown): Profile[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const profiles = new Map<string, Profile>();
  for (const item of raw.slice(0, MAX_PROFILES + 1)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = text(r.id, 64);
    const name = text(r.name, MAX_PROFILE_NAME);
    if (!id || !name || id === ALL_PROFILES || profiles.has(id)) continue;
    profiles.set(id, { id, name, createdAt: text(r.createdAt, 40) ?? now, updatedAt: text(r.updatedAt, 40) ?? now });
  }
  return [...profiles.values()];
}

export function sanitizeDeleted(raw: unknown): Record<string, string> {
  const deleted: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return deleted;
  let count = 0;
  for (const [id, at] of Object.entries(raw)) {
    if (count >= MAX_TOMBSTONES) break;
    if (id && id.length <= 64 && id !== '__proto__' && typeof at === 'string' && at.length <= 40) {
      deleted[id] = at;
      count += 1;
    }
  }
  return deleted;
}

function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const currency = typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency) ? r.currency : undefined;
  return {
    theme: oneOf(r.theme, THEME_SETTINGS) ?? DEFAULT_SETTINGS.theme,
    language: oneOf(r.language, LANGUAGES) ?? DEFAULT_SETTINGS.language,
    currency: currency ?? DEFAULT_SETTINGS.currency,
    profile: text(r.profile, 64) ?? DEFAULT_SETTINGS.profile,
    checkUpdates: r.checkUpdates === true,
    reminders: r.reminders === true,
    reminderDays: positiveNumber(r.reminderDays, 90) ?? DEFAULT_SETTINGS.reminderDays,
    reminderPayments: r.reminderPayments === true,
  };
}

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        entries: sanitizeEntries(parsed.entries),
        profiles: sanitizeProfiles(parsed.profiles),
        deleted: sanitizeDeleted(parsed.deleted),
        settings: sanitizeSettings(parsed.settings),
      };
    }
  } catch {
    // Unreadable storage: start empty rather than crash.
  }
  return { entries: [], profiles: [], deleted: {}, settings: { ...DEFAULT_SETTINGS } };
}

/** Returns false when the data could not be written (storage full or blocked). */
export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
    localStorage.setItem(THEME_KEY, data.settings.theme);
    return true;
  } catch {
    return false;
  }
}

export function serializeBackup(data: Pick<AppData, 'entries' | 'profiles' | 'settings'>): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      currency: data.settings.currency,
      profiles: data.profiles,
      entries: data.entries,
    },
    null,
    2,
  );
}

/** Parses a backup file. Throws when the file is not an Ordi backup. */
export function parseBackup(json: string): { entries: Entry[]; profiles: Profile[] } {
  const parsed = JSON.parse(json) as Record<string, unknown> | null;
  if (!parsed || parsed.format !== BACKUP_FORMAT || !Array.isArray(parsed.entries)) {
    throw new Error('Not an Ordi backup');
  }
  return { entries: sanitizeEntries(parsed.entries), profiles: sanitizeProfiles(parsed.profiles) };
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
