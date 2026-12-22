import type { SyncedState } from '../../shared/merge.js';
import type { Entry } from '../types';
import { sanitizeDeleted, sanitizeEntries } from './storage';

// Talking to the user's own Ordi sync server (see server/ and README.md).

const CONFIG_KEY = 'ordi.sync';
const TIMEOUT_MS = 15_000;

export interface SyncConfig {
  /** Base address of the server, without a trailing slash. */
  url: string;
  token: string;
  /** When this device last synced successfully (ISO timestamp). */
  lastSync?: string;
}

export type SyncErrorKind = 'invalidUrl' | 'unreachable' | 'unauthorized' | 'notServer' | 'server';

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

// The token is kept in local storage on purpose: backups never contain it.
export function loadSyncConfig(): SyncConfig | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as Partial<SyncConfig> | null;
    if (!raw || typeof raw.url !== 'string' || typeof raw.token !== 'string') return null;
    const url = normalizeUrl(raw.url);
    if (!url || !raw.token) return null;
    return { url, token: raw.token, lastSync: typeof raw.lastSync === 'string' ? raw.lastSync : undefined };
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

async function call(config: SyncConfig, path: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${config.url}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${config.token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch {
    throw new SyncError('unreachable');
  } finally {
    window.clearTimeout(timer);
  }
  if (response.status === 401) throw new SyncError('unauthorized');
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SyncError(response.ok ? 'notServer' : 'server');
  }
  if (!response.ok) throw new SyncError(response.status === 404 ? 'notServer' : 'server');
  return body;
}

/** Checks the address and the token. Throws a SyncError when something is wrong. */
export async function checkServer(config: SyncConfig): Promise<void> {
  const body = (await call(config, '/api/status')) as { app?: unknown } | null;
  if (!body || body.app !== 'ordi') throw new SyncError('notServer');
}

/** Sends this device's data and returns the merged data from the server. */
export async function pushPull(config: SyncConfig, state: SyncedState<Entry>): Promise<SyncedState<Entry>> {
  const body = (await call(config, '/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  })) as { entries?: unknown; deleted?: unknown } | null;
  if (!body || !Array.isArray(body.entries)) throw new SyncError('notServer');
  return { entries: sanitizeEntries(body.entries), deleted: sanitizeDeleted(body.deleted) };
}
