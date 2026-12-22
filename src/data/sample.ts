import { addDays, addMonths } from '../lib/dates';
import type { Category, Entry, ISODate } from '../types';

export const SAMPLE_ID_PREFIX = 'sample-';

/**
 * Fictional example entries so new users can explore the app.
 * Amounts are made up and most providers are invented; dates are relative to today.
 * Entries are named after their type, in the user's language.
 */
export function sampleEntries(today: ISODate, label: (category: Category, type: string) => string): Entry[] {
  const now = new Date().toISOString();
  const base = { status: 'active' as const, createdAt: now, updatedAt: now };
  const list: Omit<Entry, 'id' | 'name' | 'status' | 'createdAt' | 'updatedAt'>[] = [
    {
      category: 'contract', type: 'electricity', provider: 'Example Energy',
      amount: 68, cycle: 'monthly', startDate: addMonths(today, -14), nextPayment: addDays(today, 6),
      endDate: addDays(today, 75), autoRenew: true, renewalMonths: 12, noticeValue: 1, noticeUnit: 'months',
      reference: 'EX-102938',
    },
    {
      category: 'contract', type: 'internet', provider: 'Example Net',
      amount: 39.99, cycle: 'monthly', startDate: addMonths(today, -20), nextPayment: addDays(today, 12),
      endDate: addDays(today, 120), autoRenew: true, renewalMonths: 12, noticeValue: 3, noticeUnit: 'months',
    },
    {
      category: 'contract', type: 'mobile', provider: 'Example Mobile',
      amount: 19.99, cycle: 'monthly', nextPayment: addDays(today, 20),
      endDate: addDays(today, 200), autoRenew: true, renewalMonths: 1, noticeValue: 1, noticeUnit: 'months',
    },
    {
      category: 'contract', type: 'gym', provider: 'Example Fitness',
      amount: 29, cycle: 'monthly', endDate: addDays(today, 40), autoRenew: false,
    },
    {
      category: 'insurance', type: 'liability', provider: 'Example Insurance',
      amount: 64.5, cycle: 'yearly', nextPayment: addDays(today, 150),
      endDate: addDays(today, 150), autoRenew: true, renewalMonths: 12, noticeValue: 3, noticeUnit: 'months',
    },
    {
      category: 'insurance', type: 'legal', provider: 'Example Insurance',
      amount: 24.9, cycle: 'monthly', nextPayment: addDays(today, 3),
      endDate: addDays(today, 100), autoRenew: true, renewalMonths: 12, noticeValue: 3, noticeUnit: 'months',
    },
    {
      category: 'insurance', type: 'household', provider: 'Example Mutual',
      amount: 96, cycle: 'yearly', endDate: addDays(today, 260), autoRenew: true, renewalMonths: 12,
      noticeValue: 3, noticeUnit: 'months',
    },
    {
      category: 'subscription', type: 'netflix', provider: 'Netflix',
      amount: 13.99, cycle: 'monthly', nextPayment: addDays(today, 9), autoRenew: true,
    },
    {
      category: 'subscription', type: 'spotify', provider: 'Spotify',
      amount: 10.99, cycle: 'monthly', nextPayment: addDays(today, 17), autoRenew: true,
    },
    {
      category: 'subscription', type: 'cloud_storage', provider: 'Example Cloud',
      amount: 21.99, cycle: 'yearly', nextPayment: addDays(today, 25), autoRenew: true,
    },
  ];
  return list.map((entry, index) => ({
    ...base,
    ...entry,
    name: label(entry.category, entry.type),
    id: `${SAMPLE_ID_PREFIX}${index + 1}`,
  }));
}
