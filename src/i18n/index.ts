import { CUSTOM_TYPE, findType } from '../data/catalog';
import type { Category, ISODate, Language } from '../types';
import { de } from './de';
import { en, type TKey } from './en';

export type { TKey };

const DICTIONARIES: Record<Language, Record<TKey, string>> = { en, de };

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  de: 'Deutsch',
};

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

function hasKey(key: string): key is TKey {
  return key in en;
}

/** Label of an entry's type: a translated generic type, a service name, or the user's own text. */
export function typeLabel(
  t: Translate,
  category: Category,
  type: string,
  customType?: string,
): string {
  if (type !== CUSTOM_TYPE) {
    const def = findType(category, type);
    if (def?.brand) return def.brand;
    const key = `type.${type}`;
    if (def && hasKey(key)) return t(key);
  }
  return customType?.trim() || t('type.custom');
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

export function createFormatters(language: Language, currency: string): Formatters {
  const locale = formatLocale(language);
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
