// Which reminders are due on which day. Used by the Android app, which plans them ahead on the
// phone, and by the server, which sends them to browsers. Both therefore remind on the same days.

import type { Formatters, Translate } from '../i18n/format.ts';
import type { Entry, ISODate } from '../types.ts';
import { isRunning, upcomingEvents, type UpcomingEvent } from './calc.ts';
import { addDays, diffDays } from './dates.ts';
import { relativeDays } from './describe.ts';

/** Reminders are shown at this hour, in the time zone of the device. */
export const REMINDER_HOUR = 9;
/** Days before a deadline to choose from for the first reminder. */
export const REMINDER_DAYS: readonly number[] = [7, 14, 30, 60, 90];
const REPEAT_DAYS = [7, 1];
const PAYMENT_DAYS = 1;
/** After a break (server switched off), reminders up to this old are made up for. */
const CATCH_UP_DAYS = 7;

export interface ReminderPrefs {
  /** Days before a deadline for the first reminder. It is repeated 7 days and 1 day before. */
  days: number;
  /** Also remind of payments, one day before. */
  payments: boolean;
}

export type Reminder = UpcomingEvent;

/** The reminders for one day. */
export function remindersOn(entries: readonly Entry[], day: ISODate, prefs: ReminderPrefs): Reminder[] {
  const leads = [prefs.days, ...REPEAT_DAYS.filter((days) => days < prefs.days)];
  return upcomingEvents(entries, day, prefs.days, PAYMENT_DAYS).filter((event) => {
    if (event.kind === 'payment') return prefs.payments && event.days === PAYMENT_DAYS;
    // "Renews" only appears once it is too late to cancel: nothing left to do.
    return event.kind !== 'renews' && leads.includes(event.days);
  });
}

/** Reminders since `lastDay` (already done) up to today, each deadline once, counted from today. */
export function dueReminders(entries: readonly Entry[], lastDay: ISODate, today: ISODate, prefs: ReminderPrefs): Reminder[] {
  const due = new Map<string, Reminder>();
  const missed = Math.min(diffDays(today, lastDay), CATCH_UP_DAYS);
  for (let ago = missed - 1; ago >= 0; ago -= 1) {
    for (const reminder of remindersOn(entries, addDays(today, -ago), prefs)) {
      const days = diffDays(reminder.date, today);
      if (days >= 0) due.set(`${reminder.entry.id}|${reminder.kind}|${reminder.date}`, { ...reminder, days });
    }
  }
  return [...due.values()];
}

export interface PlannedReminder extends Reminder {
  /** Day to show it on. */
  on: ISODate;
}

/** Number of a planned reminder: always the same for the same reminder, as Android identifies them by it. */
export function reminderNumber({ entry, kind, on }: PlannedReminder): number {
  let hash = 0x811c9dc5; // FNV-1a
  for (const char of `${entry.id}|${kind}|${on}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return hash & 0x7fffffff;
}

/** All reminders of the coming days, the next ones first. */
export function planReminders(
  entries: readonly Entry[],
  today: ISODate,
  prefs: ReminderPrefs,
  { days = 366, max = 200 }: { days?: number; max?: number } = {},
): PlannedReminder[] {
  const relevant = entries.filter((entry) => isRunning(entry, today) && (entry.endDate || (prefs.payments && entry.nextPayment)));
  const planned: PlannedReminder[] = [];
  if (relevant.length === 0) return planned;
  for (let ahead = 0; ahead <= days && planned.length < max; ahead += 1) {
    const on = addDays(today, ahead);
    for (const reminder of remindersOn(relevant, on, prefs)) planned.push({ ...reminder, on });
  }
  return planned.slice(0, max);
}

/** Title and text of the notification. `profile` is only given when there are several. */
export function reminderText(reminder: Reminder, t: Translate, fmt: Formatters, profile?: string): { title: string; body: string } {
  const { entry, kind, date, days } = reminder;
  const what =
    kind === 'payment'
      ? t('reminder.payment', { amount: fmt.money(entry.amount) })
      : t(kind === 'cancelBy' ? 'event.cancelBy.long' : 'event.ends.long', { date: fmt.date(date) });
  return { title: entry.name, body: [what, relativeDays(t, days), profile].filter(Boolean).join(' · ') };
}
