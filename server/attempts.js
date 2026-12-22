import { AccountError } from './accounts.js';

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
const MAX_WAITING = 20;
const MAX_NAMES = 1000;

/**
 * Limits password guessing: after 10 failures for a name, that name has to wait until 15 minutes
 * after the first of them. Devices that are signed in are not affected. Checks run one at a time,
 * because every one of them costs the server real work.
 */
export function createAttempts({ now = Date.now } = {}) {
  const failures = new Map();
  let waiting = 0;
  let queue = Promise.resolve();

  const recent = (key) => {
    const entry = failures.get(key);
    if (entry && now() - entry.since < WINDOW_MS) return entry;
    failures.delete(key);
    return null;
  };

  return {
    /** Runs `check`; a falsy result counts as a failure for this name. */
    async run(name, check) {
      const key = name.normalize('NFC').trim().toLocaleLowerCase('en').slice(0, 100);
      if (waiting >= MAX_WAITING) throw new AccountError(429, 'too_many_attempts');
      waiting += 1;
      const turn = queue.then(async () => {
        if ((recent(key)?.count ?? 0) >= MAX_FAILURES) throw new AccountError(429, 'too_many_attempts');
        const result = await check();
        if (result) {
          failures.delete(key);
          return result;
        }
        if (!failures.has(key) && failures.size >= MAX_NAMES) failures.delete(failures.keys().next().value);
        const entry = recent(key) ?? { since: now(), count: 0 };
        entry.count += 1;
        failures.set(key, entry);
        return result;
      });
      queue = turn.catch(() => {});
      try {
        return await turn;
      } finally {
        waiting -= 1;
      }
    },
  };
}
