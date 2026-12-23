// Texts and formats without the type catalogue (and its icons), so the server can use them too.

import type { ISODate, Language } from '../types.ts';
import { de } from './de.ts';
import { en, type TKey } from './en.ts';

const DICTIONARIES: Record<Language, Record<TKey, string>> = { en, de };

export type Translate = (key: TKey, vars?: Record<string, string | number>) => string;

export function createTranslate(language: Language): Translate {
  const dictionary = DICTIONARIES[language] ?? en;
  return (key, vars) => {
    const template = dictionary[key] ?? en[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in vars ? String(vars[name]) : match,
    );
  };
}

/** Locale used for dates and numbers. English follows the device's English variant if it has one. */
export function formatLocale(language: Language): string {
  if (language === 'de') return 'de-DE';
  const device = typeof navigator !== 'undefined' ? navigator.language : '';
  return device.toLowerCase().startsWith('en') ? device : 'en-GB';
}

export interface Formatters {
  money: (amount: number) => string;
  date: (iso: ISODate) => string;
  /** Date and time of a moment (an ISO timestamp), in the device time zone. */
  dateTime: (timestamp: string) => string;
  dayMonth: (iso: ISODate) => { day: string; month: string };
  percent: (fraction: number) => string;
}

export function createFormatters(language: Language, currency: string, locale: string = formatLocale(language)): Formatters {
  let moneyFormat: Intl.NumberFormat;
  try {
    moneyFormat = new Intl.NumberFormat(locale, { style: 'currency', currency });
  } catch {
    moneyFormat = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  }
  // Calendar dates are formatted in UTC so they never shift with the device time zone.
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: 'UTC' });
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const dateTimeFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const percentFormat = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const asDate = (iso: ISODate) => new Date(`${iso}T00:00:00Z`);
  return {
    money: (amount) => moneyFormat.format(amount),
    date: (iso) => dateFormat.format(asDate(iso)),
    dateTime: (timestamp) => dateTimeFormat.format(new Date(timestamp)),
    dayMonth: (iso) => ({ day: dayFormat.format(asDate(iso)), month: monthFormat.format(asDate(iso)) }),
    percent: (fraction) => percentFormat.format(fraction),
  };
}
