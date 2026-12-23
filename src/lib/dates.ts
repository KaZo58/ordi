import type { ISODate, PeriodUnit } from '../types.ts';

// All date maths is done on plain calendar dates (no time, no time zone),
// so daylight-saving changes can never shift a deadline by a day.

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

interface YMD {
  y: number;
  m: number; // 1-12
  d: number;
}

function parts(iso: ISODate): YMD {
  const match = ISO_RE.exec(iso);
  if (!match) throw new Error(`Invalid date: ${iso}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function toUTC(iso: ISODate): number {
  const { y, m, d } = parts(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function isValidISO(value: unknown): value is ISODate {
  if (typeof value !== 'string') return false;
  const match = ISO_RE.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** Today's calendar date in the user's local time zone. */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: ISODate, days: number): ISODate {
  return fromUTC(toUTC(iso) + days * DAY_MS);
}

/** Adds calendar months, clamping to the last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: ISODate, months: number): ISODate {
  const { y, m, d } = parts(iso);
  const index = y * 12 + (m - 1) + months;
  const ty = Math.floor(index / 12);
  const tm = (index % 12) + 1;
  const td = Math.min(d, daysInMonth(ty, tm));
  return `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(td).padStart(2, '0')}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(to: ISODate, from: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS);
}

export function subtractPeriod(iso: ISODate, value: number, unit: PeriodUnit): ISODate {
  if (unit === 'months') return addMonths(iso, -value);
  return addDays(iso, -value * (unit === 'weeks' ? 7 : 1));
}

/**
 * First date on or after `from` in the series anchor, anchor + step, anchor + 2·step, …
 * Steps are always counted from the anchor so month-end dates do not drift.
 */
export function nextByMonths(anchor: ISODate, stepMonths: number, from: ISODate): ISODate {
  if (anchor >= from) return anchor;
  const step = Math.max(1, Math.round(stepMonths));
  const a = parts(anchor);
  const f = parts(from);
  const monthsBetween = (f.y - a.y) * 12 + (f.m - a.m);
  let k = Math.max(0, Math.floor(monthsBetween / step) - 1);
  for (;;) {
    const candidate = addMonths(anchor, k * step);
    if (candidate >= from) return candidate;
    k += 1;
  }
}

export function nextByDays(anchor: ISODate, stepDays: number, from: ISODate): ISODate {
  if (anchor >= from) return anchor;
  const step = Math.max(1, Math.round(stepDays));
  const k = Math.ceil(diffDays(from, anchor) / step);
  return addDays(anchor, k * step);
}
