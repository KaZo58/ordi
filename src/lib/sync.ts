import type { SyncedState } from '../../shared/merge.js';
import type { Entry, Profile } from '../types';
import { sanitizeDeleted, sanitizeEntries, sanitizeProfiles } from './storage';

// Talking to the user's own Ordi sync server (see server/ and README.md).

const CONFIG_KEY = 'ordi.sync';
/** Id of the account this device's entries were last synced with, kept after signing out. */
const OWNER_KEY = 'ordi.sync.owner';
const TIMEOUT_MS = 15_000;

export interface Account {
  id: string;
  name: string;
  /** May create accounts, reset their passwords and delete them. */
  admin: boolean;
}

export interface SyncConfig {
  /** Base address of the server, without a trailing slash. */
  url: string;
  /** Session key from signing in (or the access token of a server before version 0.4). It does not expire. */
  token: string;
  /** Who is signed in. Unknown on servers before version 0.4. */
  account?: Account;
  /** When this device last synced successfully (ISO timestamp). */
  lastSync?: string;
}

export type SyncErrorKind =
  | 'invalidUrl' | 'unreachable' | 'notServer' | 'oldServer' | 'server'
  | 'signedOut' | 'wrongLogin' | 'wrongPassword' | 'weakPassword' | 'tooManyAttempts'
  | 'nameTaken' | 'invalidName' | 'forbidden'
  | 'bankNotSetUp' | 'bankKey' | 'bankAddress' | 'bankInactive' | 'bankTooMany' | 'bankFailed';

export class SyncError extends Error {
  readonly kind: SyncErrorKind;

  constructor(kind: SyncErrorKind) {
    super(kind);
    this.kind = kind;
  }
}

/** The address as typed by the user, cleaned up. Adds https:// when no scheme is given. */
export function normalizeUrl(input: string): string | null {
  let text = input.trim();
  if (!text) return null;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

// The session key is kept in local storage on purpose: backups never contain it.
export function loadSyncConfig(): SyncConfig | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as Partial<SyncConfig> | null;
    if (!raw || typeof raw.url !== 'string' || typeof raw.token !== 'string') return null;
    const url = normalizeUrl(raw.url);
    if (!url || !raw.token) return null;
    return {
      url,
      token: raw.token,
      account: readAccount(raw.account),
      lastSync: typeof raw.lastSync === 'string' ? raw.lastSync : undefined,
    };
  } catch {
    return null;
  }
}

export function saveSyncConfig(config: SyncConfig | null): void {
  try {
    if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    else localStorage.removeItem(CONFIG_KEY);
  } catch {
    // Storage full or blocked: syncing still works for this session.
  }
}

export function loadOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function saveOwner(accountId: string | null): void {
  try {
    if (accountId) localStorage.setItem(OWNER_KEY, accountId);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    // As above.
  }
}

/** Error codes of the server, and what they mean for the user. */
const SERVER_ERRORS: Record<string, SyncErrorKind> = {
  unauthorized: 'signedOut',
  wrong_login: 'wrongLogin',
  wrong_password: 'wrongPassword',
  weak_password: 'weakPassword',
  too_many_attempts: 'tooManyAttempts',
  name_taken: 'nameTaken',
  invalid_name: 'invalidName',
  forbidden: 'forbidden',
  bank_not_set_up: 'bankNotSetUp',
  bank_key: 'bankKey',
  bank_address: 'bankAddress',
  bank_inactive: 'bankInactive',
  bank_too_many: 'bankTooMany',
  bank_failed: 'bankFailed',
};

interface Connection {
  url: string;
  token?: string;
}

export async function call(
  { url, token }: Connection,
  path: string,
  { method = 'GET', body, timeout = TIMEOUT_MS }: { method?: string; body?: unknown; timeout?: number } = {},
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(`${url}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await response.text();
    try {
      answer = JSON.parse(text);
    } catch {
      answer = null;
    }
  } catch {
    throw new SyncError('unreachable');
  } finally {
    window.clearTimeout(timer);
  }
  const data = answer && typeof answer === 'object' && !Array.isArray(answer) ? (answer as Record<string, unknown>) : null;
  if (!response.ok) {
    const known = typeof data?.error === 'string' ? SERVER_ERRORS[data.error] : undefined;
    // A 404 with an unknown code still comes from an Ordi server.
    const elsewhere = response.status === 404 && (typeof data?.error !== 'string' || data.error === 'not_found');
    throw new SyncError(known ?? (elsewhere ? 'notServer' : 'server'));
  }
  if (!data) throw new SyncError('notServer');
  return data;
}

function readAccount(raw: unknown): Account | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { id, name, admin } = raw as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string' ? { id, name, admin: admin === true } : undefined;
}

/** Signs in with name and password. Throws a SyncError when something is wrong. */
export async function signIn(url: string, name: string, password: string): Promise<SyncConfig> {
  let body: Record<string, unknown>;
  try {
    body = await call({ url }, '/api/login', { method: 'POST', body: { name, password } });
  } catch (error) {
    // Servers before version 0.4 have no accounts and reject every request without a token.
    if (error instanceof SyncError && error.kind === 'signedOut') throw new SyncError('oldServer');
    throw error;
  }
  const account = readAccount(body.account);
  if (body.app !== 'ordi' || typeof body.token !== 'string' || !account) throw new SyncError('notServer');
  return { url, token: body.token, account };
}

/** Whose session this is. Undefined on servers before version 0.4. */
export async function fetchAccount(config: SyncConfig): Promise<Account | undefined> {
  return readAccount((await call(config, '/api/status')).account);
}

export async function signOut(config: SyncConfig): Promise<void> {
  await call(config, '/api/logout', { method: 'POST' });
}

export async function changePassword(config: SyncConfig, current: string, next: string, signOutOthers: boolean): Promise<void> {
  await call(config, '/api/account/password', { method: 'POST', body: { current, next, signOutOthers } });
}

export async function listAccounts(config: SyncConfig): Promise<Account[]> {
  const { accounts } = await call(config, '/api/accounts');
  return Array.isArray(accounts) ? accounts.flatMap((raw) => readAccount(raw) ?? []) : [];
}

function readPassword(body: Record<string, unknown>): string {
  if (typeof body.password !== 'string') throw new SyncError('server');
  return body.password;
}

/** Creates an account and returns its random password. */
export async function createAccount(config: SyncConfig, name: string): Promise<string> {
  return readPassword(await call(config, '/api/accounts', { method: 'POST', body: { name } }));
}

/** Gives an account a new random password and returns it. */
export async function resetPassword(config: SyncConfig, id: string): Promise<string> {
  return readPassword(await call(config, `/api/accounts/${encodeURIComponent(id)}/reset-password`, { method: 'POST' }));
}

export async function deleteAccount(config: SyncConfig, id: string): Promise<void> {
  await call(config, `/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Sends this device's data and returns the merged data from the server. */
export async function pushPull(config: SyncConfig, state: SyncedState<Entry, Profile>): Promise<SyncedState<Entry, Profile>> {
  const body = await call(config, '/api/sync', { method: 'POST', body: state });
  if (!Array.isArray(body.entries)) throw new SyncError('notServer');
  return {
    entries: sanitizeEntries(body.entries),
    profiles: sanitizeProfiles(body.profiles),
    deleted: sanitizeDeleted(body.deleted),
  };
}

/** A browser that wants reminders from the server. */
export interface PushRegistration {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  days: number;
  payments: boolean;
  language: string;
  locale: string;
  currency: string;
  timeZone: string;
}

/** The key browsers need to accept messages from this server. */
export async function fetchPushKey(config: SyncConfig): Promise<string> {
  const { publicKey } = await call(config, '/api/push');
  if (typeof publicKey !== 'string') throw new SyncError('server');
  return publicKey;
}

export async function registerPush(config: SyncConfig, registration: PushRegistration): Promise<void> {
  await call(config, '/api/push', { method: 'PUT', body: registration });
}

export async function unregisterPush(config: SyncConfig, endpoint: string): Promise<void> {
  await call(config, '/api/push', { method: 'DELETE', body: { endpoint } });
}

export async function testPush(config: SyncConfig, endpoint: string): Promise<void> {
  await call(config, '/api/push/test', { method: 'POST', body: { endpoint } });
}
