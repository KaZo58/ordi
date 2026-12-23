export type Category = 'contract' | 'insurance' | 'subscription';
export const CATEGORIES: readonly Category[] = ['contract', 'insurance', 'subscription'];

export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly';
export const BILLING_CYCLES: readonly BillingCycle[] = [
  'weekly',
  'monthly',
  'quarterly',
  'semiannual',
  'yearly',
];

export type PeriodUnit = 'days' | 'weeks' | 'months';
export const PERIOD_UNITS: readonly PeriodUnit[] = ['days', 'weeks', 'months'];

export type EntryStatus = 'active' | 'cancelled';

/** Calendar date as `YYYY-MM-DD`. Compares correctly as a plain string. */
export type ISODate = string;

/** A household or person whose entries are kept apart, for example "Parents". */
export interface Profile {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

/** Every device has this profile. It is only stored once it has been renamed. */
export const DEFAULT_PROFILE = 'default';
/** Choice in the profile menu: entries of all profiles together. */
export const ALL_PROFILES = 'all';

export interface Entry {
  id: string;
  /** Missing or unknown means the default profile. */
  profileId?: string;
  category: Category;
  /** Id of a type from the catalog, or `custom`. */
  type: string;
  /** Free-text type label, used when `type` is `custom`. */
  customType?: string;
  name: string;
  provider?: string;
  /** Cost per billing cycle, in the currency chosen in the settings. */
  amount: number;
  cycle: BillingCycle;
  startDate?: ISODate;
  /** Any payment date; later payments are derived from it using `cycle`. */
  nextPayment?: ISODate;
  /** End of the current (minimum) term. */
  endDate?: ISODate;
  /** Whether the term renews automatically when it is not cancelled in time. */
  autoRenew: boolean;
  /** Length of each renewal, in months. */
  renewalMonths?: number;
  noticeValue?: number;
  noticeUnit?: PeriodUnit;
  /** Contract, policy or customer number. */
  reference?: string;
  notes?: string;
  status: EntryStatus;
  createdAt: string;
  updatedAt: string;
}

export type ThemeSetting = 'system' | 'light' | 'dark' | 'black';
export const THEME_SETTINGS: readonly ThemeSetting[] = ['system', 'light', 'dark', 'black'];

export type Language = 'en' | 'de';
export const LANGUAGES: readonly Language[] = ['en', 'de'];

export interface Settings {
  theme: ThemeSetting;
  language: Language;
  /** ISO 4217 code. */
  currency: string;
  /** Profile shown on this device: an id or `ALL_PROFILES`. */
  profile: string;
  /** Android app: look for a new version on GitHub once a day. */
  checkUpdates: boolean;
  /** Remind of deadlines on this device. */
  reminders: boolean;
  /** Days before a deadline for the first reminder. */
  reminderDays: number;
  /** Also remind of payments. */
  reminderPayments: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  language: 'en',
  currency: 'EUR',
  profile: DEFAULT_PROFILE,
  checkUpdates: false,
  reminders: false,
  reminderDays: 30,
  reminderPayments: false,
};

export const CURRENCIES: readonly string[] = [
  'EUR', 'USD', 'GBP', 'CHF', 'TRY', 'PLN', 'SEK', 'NOK', 'DKK', 'CZK',
  'HUF', 'RON', 'CAD', 'AUD', 'NZD', 'JPY', 'INR', 'BRL', 'MXN', 'ZAR',
];
