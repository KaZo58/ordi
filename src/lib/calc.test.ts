import { describe, expect, it } from 'vitest';
import type { Entry } from '../types';
import { isRunning, monthlyCost, nextPaymentDate, termInfo, totals, upcomingEvents, yearlyCost } from './calc';
import { addMonths, diffDays, isValidISO, nextByDays, nextByMonths, subtractPeriod } from './dates';

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'e1',
    category: 'contract',
    type: 'electricity',
    name: 'Test',
    amount: 12,
    cycle: 'monthly',
    autoRenew: false,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('dates', () => {
  it('validates ISO dates', () => {
    expect(isValidISO('2024-02-29')).toBe(true);
    expect(isValidISO('2026-02-29')).toBe(false);
    expect(isValidISO('2026-13-01')).toBe(false);
    expect(isValidISO('1.2.2026')).toBe(false);
    expect(isValidISO(undefined)).toBe(false);
  });

  it('clamps month ends and crosses years', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
  });

  it('subtracts notice periods', () => {
    expect(subtractPeriod('2026-12-31', 3, 'months')).toBe('2026-09-30');
    expect(subtractPeriod('2026-03-15', 2, 'weeks')).toBe('2026-03-01');
    expect(subtractPeriod('2026-03-01', 1, 'days')).toBe('2026-02-28');
  });

  it('counts days across a daylight-saving change', () => {
    expect(diffDays('2026-03-30', '2026-03-28')).toBe(2);
    expect(diffDays('2026-01-01', '2026-01-10')).toBe(-9);
  });

  it('rolls a series forward without month-end drift', () => {
    expect(nextByMonths('2026-01-31', 1, '2026-03-01')).toBe('2026-03-31');
    expect(nextByMonths('2020-06-15', 12, '2026-06-15')).toBe('2026-06-15');
    expect(nextByMonths('2020-06-15', 12, '2026-06-16')).toBe('2027-06-15');
    expect(nextByMonths('2027-01-01', 12, '2026-06-16')).toBe('2027-01-01');
    expect(nextByDays('2026-01-01', 7, '2026-01-09')).toBe('2026-01-15');
    expect(nextByDays('2026-01-01', 7, '2026-01-08')).toBe('2026-01-08');
  });
});

describe('costs', () => {
  it('normalises every billing cycle', () => {
    expect(yearlyCost({ amount: 10, cycle: 'weekly' })).toBe(520);
    expect(monthlyCost({ amount: 10, cycle: 'monthly' })).toBe(10);
    expect(monthlyCost({ amount: 30, cycle: 'quarterly' })).toBe(10);
    expect(monthlyCost({ amount: 60, cycle: 'semiannual' })).toBe(10);
    expect(monthlyCost({ amount: 120, cycle: 'yearly' })).toBe(10);
  });

  it('only counts running entries', () => {
    const list = [
      entry({ id: 'a', amount: 10 }),
      entry({ id: 'b', amount: 20, category: 'insurance' }),
      entry({ id: 'c', amount: 99, status: 'cancelled' }),
      entry({ id: 'd', amount: 5, status: 'cancelled', endDate: '2026-12-31', category: 'subscription' }),
      entry({ id: 'e', amount: 99, endDate: '2026-01-31' }),
    ];
    const result = totals(list, '2026-06-01');
    expect(result.count).toBe(3);
    expect(result.monthly).toBe(35);
    expect(result.yearly).toBe(420);
    expect(result.byCategory.map((c) => c.monthly)).toEqual([10, 20, 5]);
  });
});

describe('terms', () => {
  it('reports no term without an end date', () => {
    expect(termInfo(entry(), '2026-06-01')).toBeNull();
    expect(isRunning(entry(), '2026-06-01')).toBe(true);
  });

  it('calculates the cancellation deadline of a renewing contract', () => {
    const e = entry({ endDate: '2026-12-31', autoRenew: true, renewalMonths: 12, noticeValue: 3, noticeUnit: 'months' });
    expect(termInfo(e, '2026-06-01')).toEqual({
      termEnd: '2026-12-31',
      kind: 'renews',
      cancelBy: '2026-09-30',
      cancelEffective: '2026-12-31',
      missed: false,
    });
    // The deadline day itself still counts.
    expect(termInfo(e, '2026-09-30')?.missed).toBe(false);
  });

  it('moves to the next term once the deadline has passed', () => {
    const e = entry({ endDate: '2026-12-31', autoRenew: true, renewalMonths: 12, noticeValue: 3, noticeUnit: 'months' });
    expect(termInfo(e, '2026-10-01')).toEqual({
      termEnd: '2026-12-31',
      kind: 'renews',
      cancelBy: '2027-09-30',
      cancelEffective: '2027-12-31',
      missed: true,
    });
  });

  it('rolls an old end date forward by the renewal period', () => {
    const e = entry({ endDate: '2023-03-31', autoRenew: true, renewalMonths: 1, noticeValue: 14, noticeUnit: 'days' });
    const info = termInfo(e, '2026-06-10');
    expect(info?.termEnd).toBe('2026-06-30');
    expect(info?.cancelBy).toBe('2026-06-16');
    expect(isRunning(e, '2026-06-10')).toBe(true);
  });

  it('treats a fixed term as ending', () => {
    const e = entry({ endDate: '2026-08-31' });
    expect(termInfo(e, '2026-06-01')?.kind).toBe('ends');
    expect(isRunning(e, '2026-08-31')).toBe(true);
    expect(isRunning(e, '2026-09-01')).toBe(false);
  });

  it('stops renewing a cancelled contract', () => {
    const e = entry({ endDate: '2026-08-31', autoRenew: true, status: 'cancelled' });
    expect(termInfo(e, '2026-06-01')).toMatchObject({ kind: 'ends', termEnd: '2026-08-31', cancelBy: null });
    expect(isRunning(e, '2026-09-01')).toBe(false);
  });
});

describe('upcoming', () => {
  it('derives the next payment from any earlier payment date', () => {
    expect(nextPaymentDate(entry({ nextPayment: '2026-01-15' }), '2026-06-16')).toBe('2026-07-15');
    expect(nextPaymentDate(entry({ nextPayment: '2026-01-15', cycle: 'yearly' }), '2026-06-16')).toBe('2027-01-15');
    expect(nextPaymentDate(entry({ nextPayment: '2026-06-01', cycle: 'weekly' }), '2026-06-16')).toBe('2026-06-22');
    expect(nextPaymentDate(entry({ nextPayment: '2026-01-15', endDate: '2026-07-01' }), '2026-06-16')).toBeNull();
    expect(nextPaymentDate(entry({ nextPayment: '2026-01-15', status: 'cancelled' }), '2026-06-16')).toBeNull();
  });

  it('lists deadlines and payments in date order', () => {
    const list = [
      entry({ id: 'a', name: 'Power', endDate: '2026-12-31', autoRenew: true, noticeValue: 6, noticeUnit: 'weeks' }),
      entry({ id: 'b', name: 'Stream', nextPayment: '2026-10-20' }),
      entry({ id: 'c', name: 'Gym', endDate: '2026-11-01' }),
      entry({ id: 'd', name: 'Late', endDate: '2026-10-31', autoRenew: true, noticeValue: 1, noticeUnit: 'months' }),
      entry({ id: 'e', name: 'Gone', endDate: '2026-01-01', nextPayment: '2026-01-01' }),
    ];
    const events = upcomingEvents(list, '2026-10-10');
    expect(events.map((ev) => [ev.entry.name, ev.kind, ev.date, ev.days])).toEqual([
      ['Stream', 'payment', '2026-10-20', 10],
      ['Late', 'renews', '2026-10-31', 21],
      ['Gym', 'ends', '2026-11-01', 22],
      ['Power', 'cancelBy', '2026-11-19', 40],
    ]);
  });
});
