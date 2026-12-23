import type { BillingCycle, Category, Entry, ISODate } from '../types.ts';
import { CATEGORIES } from '../types.ts';
import { addDays, diffDays, nextByDays, nextByMonths, subtractPeriod } from './dates.ts';

/** Months per billing cycle; `weekly` is handled separately. */
const CYCLE_MONTHS: Record<Exclude<BillingCycle, 'weekly'>, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
};

export const DEFAULT_RENEWAL_MONTHS = 12;
export const DEADLINE_HORIZON_DAYS = 90;
export const PAYMENT_HORIZON_DAYS = 30;
/** Deadlines closer than this are highlighted. */
export const SOON_DAYS = 14;

export function yearlyCost(entry: Pick<Entry, 'amount' | 'cycle'>): number {
  if (entry.cycle === 'weekly') return entry.amount * 52;
  return (entry.amount * 12) / CYCLE_MONTHS[entry.cycle];
}

export function monthlyCost(entry: Pick<Entry, 'amount' | 'cycle'>): number {
  return yearlyCost(entry) / 12;
}

/** Whether the term renews by itself unless the user cancels in time. */
function renews(entry: Entry): boolean {
  return entry.status === 'active' && entry.autoRenew;
}

/**
 * Whether the entry currently costs money. A cancelled entry keeps running
 * until its end date; a fixed-term entry stops once that date has passed.
 */
export function isRunning(entry: Entry, today: ISODate): boolean {
  if (renews(entry)) return true;
  if (entry.endDate) return entry.endDate >= today;
  return entry.status === 'active';
}

export interface TermInfo {
  /** End of the term that is running today. */
  termEnd: ISODate;
  /** What happens on `termEnd`. */
  kind: 'renews' | 'ends';
  /** Last day to cancel so the entry ends on the next possible date. */
  cancelBy: ISODate | null;
  /** The date `cancelBy` would take effect. */
  cancelEffective: ISODate | null;
  /** True when the notice period for the running term has already passed. */
  missed: boolean;
}

export function termInfo(entry: Entry, today: ISODate): TermInfo | null {
  if (!entry.endDate) return null;

  if (!renews(entry)) {
    return { termEnd: entry.endDate, kind: 'ends', cancelBy: null, cancelEffective: null, missed: false };
  }

  const step = entry.renewalMonths && entry.renewalMonths > 0 ? entry.renewalMonths : DEFAULT_RENEWAL_MONTHS;
  const noticeValue = entry.noticeValue && entry.noticeValue > 0 ? entry.noticeValue : 0;
  const noticeUnit = entry.noticeUnit ?? 'months';
  const deadlineFor = (end: ISODate) => subtractPeriod(end, noticeValue, noticeUnit);

  const termEnd = nextByMonths(entry.endDate, step, today);
  const cancelBy = deadlineFor(termEnd);
  if (cancelBy >= today) {
    return { termEnd, kind: 'renews', cancelBy, cancelEffective: termEnd, missed: false };
  }

  // Too late for the running term: it will renew, the next chance is one term later.
  const nextEnd = nextByMonths(entry.endDate, step, addDays(termEnd, 1));
  return { termEnd, kind: 'renews', cancelBy: deadlineFor(nextEnd), cancelEffective: nextEnd, missed: true };
}

export function nextPaymentDate(entry: Entry, today: ISODate): ISODate | null {
  if (!entry.nextPayment || !isRunning(entry, today)) return null;
  const date =
    entry.cycle === 'weekly'
      ? nextByDays(entry.nextPayment, 7, today)
      : nextByMonths(entry.nextPayment, CYCLE_MONTHS[entry.cycle], today);
  // No more payments once a fixed or cancelled term has ended.
  if (!renews(entry) && entry.endDate && date > entry.endDate) return null;
  return date;
}

export type UpcomingKind = 'cancelBy' | 'renews' | 'ends' | 'payment';

export interface UpcomingEvent {
  entry: Entry;
  kind: UpcomingKind;
  date: ISODate;
  /** Days from today; 0 means today. */
  days: number;
}

export function upcomingEvents(
  entries: readonly Entry[],
  today: ISODate,
  deadlineDays: number = DEADLINE_HORIZON_DAYS,
  paymentDays: number = PAYMENT_HORIZON_DAYS,
): UpcomingEvent[] {
  const events: UpcomingEvent[] = [];
  const push = (entry: Entry, kind: UpcomingKind, date: ISODate, horizon: number) => {
    const days = diffDays(date, today);
    if (days >= 0 && days <= horizon) events.push({ entry, kind, date, days });
  };

  for (const entry of entries) {
    if (!isRunning(entry, today)) continue;
    const term = termInfo(entry, today);
    if (term) {
      if (term.kind === 'ends') {
        push(entry, 'ends', term.termEnd, deadlineDays);
      } else {
        if (term.missed) push(entry, 'renews', term.termEnd, deadlineDays);
        if (term.cancelBy) push(entry, 'cancelBy', term.cancelBy, deadlineDays);
      }
    }
    const payment = nextPaymentDate(entry, today);
    if (payment) push(entry, 'payment', payment, paymentDays);
  }

  const order: Record<UpcomingKind, number> = { cancelBy: 0, renews: 1, ends: 2, payment: 3 };
  return events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      order[a.kind] - order[b.kind] ||
      a.entry.name.localeCompare(b.entry.name),
  );
}

export interface CategoryTotal {
  category: Category;
  count: number;
  monthly: number;
}

export interface Totals {
  count: number;
  monthly: number;
  yearly: number;
  byCategory: CategoryTotal[];
}

/** Cost totals over everything that is currently running. */
export function totals(entries: readonly Entry[], today: ISODate): Totals {
  const byCategory: CategoryTotal[] = CATEGORIES.map((category) => ({ category, count: 0, monthly: 0 }));
  for (const entry of entries) {
    if (!isRunning(entry, today)) continue;
    const bucket = byCategory.find((b) => b.category === entry.category);
    if (!bucket) continue;
    bucket.count += 1;
    bucket.monthly += monthlyCost(entry);
  }
  const monthly = byCategory.reduce((sum, b) => sum + b.monthly, 0);
  const count = byCategory.reduce((sum, b) => sum + b.count, 0);
  return { count, monthly, yearly: monthly * 12, byCategory };
}
