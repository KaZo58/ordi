import { describe, expect, it } from 'vitest';
import { createFormatters, createTranslate } from '../i18n';
import type { Entry } from '../types';
import { dueReminders, planReminders, reminderNumber, reminderText, remindersOn, type ReminderPrefs } from './reminders';

const PREFS: ReminderPrefs = { days: 30, payments: false };

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'e1', category: 'contract', type: 'internet', name: 'Internet', amount: 39.99, cycle: 'monthly',
    autoRenew: true, renewalMonths: 12, noticeValue: 1, noticeUnit: 'months', endDate: '2027-04-15', status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// The contract above has to be cancelled by 2027-03-15.
describe('reminders', () => {
  it('come at the chosen time, 7 days and 1 day before a deadline', () => {
    const days = planReminders([entry()], '2027-01-01', PREFS, { days: 90 }).map((r) => [r.on, r.kind, r.days]);
    expect(days).toEqual([['2027-02-13', 'cancelBy', 30], ['2027-03-08', 'cancelBy', 7], ['2027-03-14', 'cancelBy', 1]]);
    const short = planReminders([entry()], '2027-01-01', { ...PREFS, days: 7 }, { days: 90 });
    expect(short.map((r) => r.on)).toEqual(['2027-03-08', '2027-03-14']);
  });

  it('continue with the next term', () => {
    const plan = planReminders([entry()], '2027-03-15', PREFS, { days: 366 });
    expect(plan.map((r) => r.on)).toEqual(['2028-02-14', '2028-03-08', '2028-03-14']);
  });

  it('tell when a cancelled entry ends, and then stop', () => {
    const plan = planReminders([entry({ status: 'cancelled' })], '2027-01-01', PREFS);
    expect(plan.map((r) => [r.on, r.kind])).toEqual([['2027-03-16', 'ends'], ['2027-04-08', 'ends'], ['2027-04-14', 'ends']]);
  });

  it('include payments only when wanted', () => {
    const paid = entry({ endDate: undefined, nextPayment: '2027-01-10' });
    expect(planReminders([paid], '2027-01-01', PREFS)).toEqual([]);
    const plan = planReminders([paid], '2027-01-01', { ...PREFS, payments: true }, { days: 60 });
    expect(plan.map((r) => r.on)).toEqual(['2027-01-09', '2027-02-09']);
  });

  it('are limited in number', () => {
    const weekly = Array.from({ length: 10 }, (_, i) => entry({ id: `e${i}`, cycle: 'weekly', nextPayment: '2027-01-02' }));
    expect(planReminders(weekly, '2027-01-01', { ...PREFS, payments: true })).toHaveLength(200);
  });

  it('have a number of their own that stays the same when planned again', () => {
    const prefs = { ...PREFS, payments: true };
    const entries = Array.from({ length: 8 }, (_, i) => entry({ id: `e${i}`, nextPayment: '2027-01-02' }));
    const numbers = planReminders(entries, '2027-01-01', prefs).map(reminderNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.every((n) => n >= 0 && n <= 0x7fffffff)).toBe(true);
    const later = planReminders(entries, '2027-02-01', prefs).map(reminderNumber);
    expect(later.filter((n) => numbers.includes(n)).length).toBeGreaterThan(50);
  });

  it('are made up for after a break, once per deadline and counted from today', () => {
    expect(remindersOn([entry()], '2027-03-08', PREFS)).toHaveLength(1);
    expect(dueReminders([entry()], '2027-03-07', '2027-03-08', PREFS).map((r) => r.days)).toEqual([7]);
    expect(dueReminders([entry()], '2027-03-07', '2027-03-10', PREFS).map((r) => r.days)).toEqual([5]);
    expect(dueReminders([entry()], '2027-03-08', '2027-03-10', PREFS)).toEqual([]);
    // Both missed: only one notification.
    expect(dueReminders([entry()], '2027-03-07', '2027-03-14', PREFS).map((r) => r.days)).toEqual([1]);
    // The deadline has passed in the meantime.
    expect(dueReminders([entry()], '2027-03-13', '2027-03-16', PREFS)).toEqual([]);
  });

  it('say what to do, in the language of the user', () => {
    const [reminder] = remindersOn([entry()], '2027-03-14', PREFS);
    const german = reminderText(reminder, createTranslate('de'), createFormatters('de', 'EUR'), 'Eltern');
    expect(german).toEqual({ title: 'Internet', body: 'Kündigen bis 15.03.2027 · morgen · Eltern' });
    const english = reminderText(reminder, createTranslate('en'), createFormatters('en', 'EUR', 'en-GB'));
    expect(english.body).toBe('Cancel by 15 Mar 2027 · tomorrow');
  });
});
