// Reminders for browsers. Every browser that wants them is kept in DATA_DIR/reminders.json,
// together with the sign-in it belongs to: signing out or a password reset ends its reminders.
// The rules for when to remind are the ones of the app (src/lib/reminders.ts).

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createFormatters, createTranslate } from '../src/i18n/format.ts';
import { addDays } from '../src/lib/dates.ts';
import { profileOf, profileOptions } from '../src/lib/profiles.ts';
import { REMINDER_DAYS, REMINDER_HOUR, dueReminders, reminderText } from '../src/lib/reminders.ts';
import { sanitizeEntries, sanitizeProfiles } from '../src/lib/storage.ts';
import { AccountError } from './accounts.js';
import { writeJson } from './files.js';
import { areKeysValid, createVapidKeys, isPushEndpoint, sendPush } from './push.js';

const MAX_PER_ACCOUNT = 20;
/** A push message holds about 4 kB; this many reminders a day are sent one by one. */
const MAX_PER_DAY = 20;

const idOf = (endpoint) => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

/** Calendar date and hour in a time zone. */
export function localTime(now, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function cleanSubscription(raw) {
  const invalid = () => new AccountError(400, 'invalid');
  if (!isPushEndpoint(raw.endpoint) || !areKeysValid(raw.keys)) throw invalid();
  if (!REMINDER_DAYS.includes(raw.days) || !/^[A-Z]{3}$/.test(raw.currency)) throw invalid();
  const { endpoint, keys, days, currency } = raw;
  const language = raw.language === 'de' ? 'de' : 'en';
  try {
    const [locale] = Intl.getCanonicalLocales(String(raw.locale).slice(0, 40));
    const timeZone = String(raw.timeZone).slice(0, 60);
    localTime(new Date(), timeZone);
    return {
      endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, days, payments: raw.payments === true, currency, language, locale, timeZone,
    };
  } catch {
    throw invalid();
  }
}

/** `send` and `now` are replaced in tests. */
export function createReminders({ dataDir, accounts, send = sendPush, now = () => new Date() }) {
  const file = join(dataDir, 'reminders.json');
  let cache = null;

  async function read() {
    if (cache) return cache;
    try {
      const { vapid, subscriptions } = JSON.parse(await readFile(file, 'utf8'));
      cache = { vapid, subscriptions };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      cache = { vapid: createVapidKeys(), subscriptions: [] };
      await writeJson(file, { format: 'ordi-reminders', version: 1, ...cache });
    }
    return cache;
  }

  // Changes run one after another.
  let queue = Promise.resolve();
  function change(update) {
    const run = queue.then(async () => {
      const data = await read();
      const next = { ...data, subscriptions: update(data.subscriptions) };
      await writeJson(file, { format: 'ordi-reminders', version: 1, ...next });
      cache = next;
    });
    queue = run.catch(() => {});
    return run;
  }
  const initialised = () => change((list) => list);

  async function dataOf(accountId) {
    try {
      const raw = JSON.parse(await readFile(accounts.dataFile(accountId), 'utf8'));
      return { entries: sanitizeEntries(raw.entries), profiles: sanitizeProfiles(raw.profiles) };
    } catch (error) {
      if (error.code === 'ENOENT') return { entries: [], profiles: [] };
      throw error;
    }
  }

  async function remind(subscription, vapid) {
    const account = await accounts.bySessionHash(subscription.session);
    if (!account) return change((list) => list.filter((s) => s.id !== subscription.id));

    const { date, hour } = localTime(now(), subscription.timeZone);
    if (hour < REMINDER_HOUR || subscription.lastDay >= date) return undefined;

    const { entries, profiles } = await dataOf(account.id);
    const t = createTranslate(subscription.language);
    const fmt = createFormatters(subscription.language, subscription.currency, subscription.locale);
    const options = profileOptions(profiles, t('profile.default'));
    const due = dueReminders(entries, subscription.lastDay, date, subscription).slice(0, MAX_PER_DAY);
    for (const reminder of due) {
      const { entry, kind } = reminder;
      const profile = options.length > 1 ? options.find((o) => o.id === profileOf(entry, options))?.name : undefined;
      // The tag replaces a notification that is shown already, so trying again does no harm.
      const message = { ...reminderText(reminder, t, fmt, profile), entry: entry.id, tag: `${entry.id}-${kind}` };
      const result = await send(subscription, message, vapid);
      if (result === 'gone') return change((list) => list.filter((s) => s.id !== subscription.id));
      if (result === 'failed') return undefined; // tried again at the next check
    }
    return change((list) => list.map((s) => (s.id === subscription.id ? { ...s, lastDay: date } : s)));
  }

  let checking = null;

  return {
    async publicKey() {
      if (!cache) await initialised();
      return cache.vapid.publicKey;
    },

    /** Adds a browser, or updates its choices. */
    async subscribe(raw, account, session) {
      const subscription = { id: idOf(String(raw.endpoint)), account: account.id, session, ...cleanSubscription(raw) };
      const { date, hour } = localTime(now(), subscription.timeZone);
      const lastDay = hour >= REMINDER_HOUR ? date : addDays(date, -1);
      await change((list) => {
        const current = list.find((s) => s.id === subscription.id);
        const others = list.filter((s) => s.id !== subscription.id);
        const own = others.filter((s) => s.account === account.id).slice(-(MAX_PER_ACCOUNT - 1));
        const next = { ...subscription, lastDay: current?.account === account.id ? current.lastDay : lastDay };
        return [...others.filter((s) => s.account !== account.id), ...own, next];
      });
    },

    async unsubscribe(endpoint, account) {
      await change((list) => list.filter((s) => s.id !== idOf(String(endpoint)) || s.account !== account.id));
    },

    /** Sends a test message to one browser of this account. */
    async test(endpoint, account) {
      const { vapid, subscriptions } = await read();
      const subscription = subscriptions.find((s) => s.id === idOf(String(endpoint)) && s.account === account.id);
      if (!subscription) throw new AccountError(404, 'no_subscription');
      const t = createTranslate(subscription.language);
      const result = await send(subscription, { title: t('reminder.test.title'), body: t('reminder.test.body'), tag: 'test' }, vapid);
      if (result !== 'sent') throw new AccountError(502, 'push_failed');
    },

    /** Sends everything that is due. Runs every few minutes; a check that is still running is not repeated. */
    check() {
      checking ??= (async () => {
        const { vapid, subscriptions } = await read();
        for (const subscription of subscriptions) {
          try {
            await remind(subscription, vapid);
          } catch (error) {
            console.error('[ordi] Reminder failed:', error);
          }
        }
      })().finally(() => {
        checking = null;
      });
      return checking;
    },
  };
}
