// Looks for a newer version of the Android app among the releases on GitHub. The website needs
// none of this: it is as new as the server it comes from.

export const RELEASES_PAGE = 'https://github.com/KaZo58/ordi/releases/latest';
const RELEASES_API = 'https://api.github.com/repos/KaZo58/ordi/releases/latest';
const TRUSTED_PREFIX = 'https://github.com/KaZo58/ordi/releases/';
const STATE_KEY = 'ordi.update';
const TIMEOUT_MS = 15_000;
const CHECK_EVERY_MS = 24 * 60 * 60_000;

export interface Release {
  version: string;
  /** Direct download of the APK, or the release page when there is none. */
  url: string;
}

export interface UpdateState {
  /** Time of the last successful check, in milliseconds. */
  checkedAt?: number;
  latest?: Release;
  /** Version whose notice was closed. */
  dismissed?: string;
}

function parts(version: string): [number, number, number] | null {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parts(candidate);
  const b = parts(current);
  if (!a || !b) return false;
  const index = a.findIndex((value, i) => value !== b[i]);
  return index >= 0 && a[index] > b[index];
}

/** Reads an answer of the GitHub API. Links that lead anywhere else are not used. */
export function readRelease(raw: unknown): Release | null {
  if (!raw || typeof raw !== 'object') return null;
  const { tag_name: tag, assets } = raw as Record<string, unknown>;
  if (typeof tag !== 'string' || !parts(tag)) return null;
  const urls = (Array.isArray(assets) ? assets : []).map((asset) => (asset as Record<string, unknown> | null)?.browser_download_url);
  const apk = urls.find((url): url is string => typeof url === 'string' && url.startsWith(TRUSTED_PREFIX) && url.endsWith('.apk'));
  return { version: tag.replace(/^v/, ''), url: apk ?? RELEASES_PAGE };
}

export function loadUpdateState(): UpdateState {
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as Record<string, unknown> | null;
    const latest = raw?.latest as Partial<Release> | undefined;
    const valid = typeof latest?.version === 'string' && typeof latest.url === 'string' && latest.url.startsWith(TRUSTED_PREFIX);
    return {
      checkedAt: typeof raw?.checkedAt === 'number' ? raw.checkedAt : undefined,
      latest: valid ? (latest as Release) : undefined,
      dismissed: typeof raw?.dismissed === 'string' ? raw.dismissed : undefined,
    };
  } catch {
    return {};
  }
}

export function saveUpdateState(state: UpdateState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the next start simply checks again.
  }
}

/** A clock that was set back must not stop the checks. */
export function isCheckDue(state: UpdateState, now = Date.now()): boolean {
  return !state.checkedAt || now - state.checkedAt >= CHECK_EVERY_MS || state.checkedAt > now;
}

/** Asks GitHub for the latest release and remembers it. Throws when that is not possible. */
export async function checkForUpdate(): Promise<UpdateState> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const latest = readRelease(await response.json());
    if (!latest) throw new Error('Unexpected answer');
    const state = { ...loadUpdateState(), checkedAt: Date.now(), latest };
    saveUpdateState(state);
    return state;
  } finally {
    window.clearTimeout(timer);
  }
}

/** The release to offer, if it is newer than this app. */
export function availableUpdate(state: UpdateState, current: string = __APP_VERSION__): Release | null {
  return state.latest && isNewer(state.latest.version, current) ? state.latest : null;
}
