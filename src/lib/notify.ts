// Shows reminders on this device. The Android app plans them ahead on the phone, without any
// server. Browsers cannot do that, so there the user's Ordi server sends them (see server/push.js).

import type { Formatters, Translate } from '../i18n';
import type { Entry, ISODate, Settings } from '../types';
import { isNative } from './platform';
import { REMINDER_HOUR, planReminders, reminderNumber, reminderText } from './reminders';
import { fetchPushKey, registerPush, testPush, unregisterPush, type SyncConfig } from './sync';

export type NotifyProblem = 'unsupported' | 'noAccount' | 'denied' | 'failed';

export class NotifyError extends Error {
  readonly problem: NotifyProblem;

  constructor(problem: NotifyProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface NotifyContext {
  entries: readonly Entry[];
  settings: Settings;
  today: ISODate;
  t: Translate;
  fmt: Formatters;
  /** Name of the entry's profile, if there are several profiles. */
  profileOf: (entry: Entry) => string | undefined;
  config: SyncConfig | null;
}

const CHANNEL = 'reminders';
const TEST_ID = 1_000_000;
const SERVICE_WORKER_TIMEOUT_MS = 5000;
/** The first contact with the push service can get stuck; the next one then works at once. */
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const SUBSCRIBE_ATTEMPTS = 3;

// Resolves to the module, never to the plugin itself: plugins are proxies that also answer to `then`,
// so a promise for one would wait forever.
const plugin = () => import('@capacitor/local-notifications');

function isWebSupported(): boolean {
  return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** What currently keeps reminders from working here, or null. Never asks the user anything. */
export async function findProblem(config: SyncConfig | null): Promise<NotifyProblem | null> {
  if (isNative()) return (await (await plugin()).LocalNotifications.checkPermissions()).display === 'denied' ? 'denied' : null;
  if (!isWebSupported()) return 'unsupported';
  if (!config) return 'noAccount';
  return Notification.permission === 'denied' ? 'denied' : null;
}

/** Asks for permission if needed. Throws a NotifyError when reminders cannot be shown. */
export async function requestPermission(config: SyncConfig | null): Promise<void> {
  const problem = await findProblem(config);
  if (problem === 'unsupported' || problem === 'noAccount') throw new NotifyError(problem);
  const granted = isNative()
    ? (await (await plugin()).LocalNotifications.requestPermissions()).display === 'granted'
    : (await Notification.requestPermission()) === 'granted';
  if (!granted) throw new NotifyError('denied');
}

// Changes run one after another, so that two of them never plan the same reminders twice.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

async function cancelAllExcept(keep: ReadonlySet<number>): Promise<void> {
  const { LocalNotifications: notifications } = await plugin();
  const { notifications: pending } = await notifications.getPending();
  const obsolete = pending.filter(({ id }) => !keep.has(id)).map(({ id }) => ({ id }));
  if (obsolete.length > 0) await notifications.cancel({ notifications: obsolete });
}

async function planOnPhone({ entries, settings, today, t, fmt, profileOf }: NotifyContext) {
  const { LocalNotifications: notifications } = await plugin();
  await notifications.createChannel({ id: CHANNEL, name: t('reminder.title'), importance: 3 });
  const now = Date.now();
  const planned = planReminders(entries, today, { days: settings.reminderDays, payments: settings.reminderPayments })
    .map((reminder) => {
      const [year, month, day] = reminder.on.split('-').map(Number);
      return {
        id: reminderNumber(reminder),
        ...reminderText(reminder, t, fmt, profileOf(reminder.entry)),
        channelId: CHANNEL,
        extra: { entry: reminder.entry.id },
        // A few minutes earlier or later do not matter, so no permission for exact alarms is needed.
        isExactNotification: false,
        schedule: { at: new Date(year, month - 1, day, REMINDER_HOUR), allowWhileIdle: true },
      };
    });
  // Android may show a reminder up to an hour late. One of today that is still to come must stay.
  await cancelAllExcept(new Set(planned.map(({ id }) => id)));
  const upcoming = planned.filter(({ schedule }) => schedule.at.getTime() > now);
  if (upcoming.length > 0) await notifications.schedule({ notifications: upcoming });
}

function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    task,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new NotifyError('failed')), ms)),
  ]);
}

const serviceWorker = () => withTimeout(navigator.serviceWorker.ready, SERVICE_WORKER_TIMEOUT_MS);

async function subscribe(pushManager: PushManager, applicationServerKey: string): Promise<PushSubscription> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withTimeout(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }), SUBSCRIBE_TIMEOUT_MS);
    } catch (error) {
      if (attempt === SUBSCRIBE_ATTEMPTS) throw error;
    }
  }
}

const toBase64Url = (buffer: ArrayBuffer | null) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer ?? new ArrayBuffer(0)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function registerBrowser({ settings, config }: NotifyContext) {
  if (!config || Notification.permission !== 'granted') return;
  const publicKey = await fetchPushKey(config);
  const { pushManager } = await serviceWorker();
  let subscription = await pushManager.getSubscription();
  // Made for another server: that key does not fit here.
  if (subscription && toBase64Url(subscription.options.applicationServerKey) !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await subscribe(pushManager, publicKey);
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys) throw new NotifyError('failed');
  await registerPush(config, {
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    days: settings.reminderDays,
    payments: settings.reminderPayments,
    language: settings.language,
    locale: settings.language === 'de' ? 'de-DE' : /^en\b/i.test(navigator.language) ? navigator.language : 'en-GB',
    currency: settings.currency,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}

/** Brings the planned reminders (or the registration at the server) up to date. */
export function updateReminders(context: NotifyContext): Promise<void> {
  return inTurn(() => (isNative() ? planOnPhone(context) : registerBrowser(context)));
}

export function stopReminders(config: SyncConfig | null): Promise<void> {
  return inTurn(async () => {
    if (isNative()) {
      await cancelAllExcept(new Set());
      return;
    }
    if (!isWebSupported()) return;
    const subscription = await (await serviceWorker()).pushManager.getSubscription();
    if (!subscription) return;
    if (config) await unregisterPush(config, subscription.endpoint).catch(() => {});
    // From here on the push service refuses messages, even if the server was not reached.
    await subscription.unsubscribe();
  });
}

export async function sendTest({ config, t }: NotifyContext): Promise<void> {
  if (isNative()) {
    const { LocalNotifications: notifications } = await plugin();
    await notifications.createChannel({ id: CHANNEL, name: t('reminder.title'), importance: 3 });
    await notifications.schedule({
      notifications: [{ id: TEST_ID, title: t('reminder.test.title'), body: t('reminder.test.body'), channelId: CHANNEL, isExactNotification: false }],
    });
    return;
  }
  const subscription = await (await serviceWorker()).pushManager.getSubscription();
  if (!subscription || !config) throw new NotifyError('failed');
  await testPush(config, subscription.endpoint);
}

/** Calls `open` with the entry whose reminder was tapped. Returns a function that stops this. */
export function onReminderTap(open: (entryId: string) => void): () => void {
  if (!isNative()) return () => {}; // The service worker opens the entry itself.
  const handle = plugin().then(({ LocalNotifications }) =>
    LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
      const id: unknown = notification.extra?.entry;
      if (typeof id === 'string') open(id);
    }),
  );
  return () => void handle.then((listener) => listener.remove());
}
