import type { ISODate } from '../types';
import type { Kind } from './recurring';
import { call, type SyncConfig } from './sync';

// Bank accounts, connected through the user's own Ordi server (see server/bank.js). Transactions
// are shown from there and never stored on this device.

/** Asking a bank through the server can take a while. */
const BANK_TIMEOUT_MS = 60_000;

export type BankProblem = 'expired' | 'limit' | 'failed';

export interface BankAccount {
  key: string;
  name: string;
  iban: string;
  balance: { amount: number; currency: string } | null;
  /** When the transactions were last fetched (ISO timestamp). */
  fetchedAt: string | null;
}

export interface BankConnection {
  id: string;
  bank: string;
  country: string;
  /** Until then the bank allows access (ISO timestamp). */
  validUntil: string;
  problem: BankProblem | null;
  accounts: BankAccount[];
}

export interface BankStatus {
  /** The server has access to Enable Banking. */
  configured: boolean;
  /** Transactions are being fetched right now. */
  refreshing: boolean;
  connections: BankConnection[];
  /** How the user sorts payments, by `Suggestion.ruleKey`. */
  corrections: Record<string, Kind>;
}

export interface Transaction {
  /** Key of the bank account. */
  account: string;
  date: ISODate;
  /** Negative when money left the account. */
  amount: number;
  currency: string;
  /** The other side: who paid or was paid. May be empty. */
  name: string;
  text: string;
}

/** Countries with banks that Enable Banking supports. */
export const BANK_COUNTRIES: readonly string[] = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE',
  'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
];

/** The address that has to be entered at Enable Banking. */
export const callbackUrl = (config: SyncConfig) => `${config.url}/api/bank/callback`;

export async function fetchBankStatus(config: SyncConfig): Promise<BankStatus> {
  return (await call(config, '/api/bank')) as unknown as BankStatus;
}

export async function fetchTransactions(config: SyncConfig): Promise<Transaction[]> {
  return (await call(config, '/api/bank/transactions', { timeout: BANK_TIMEOUT_MS })).transactions as Transaction[];
}

export async function setUpBank(config: SyncConfig, appId: string, key: string): Promise<void> {
  await call(config, '/api/bank/setup', { method: 'PUT', body: { appId, key, url: config.url }, timeout: BANK_TIMEOUT_MS });
}

export async function removeBankSetup(config: SyncConfig): Promise<void> {
  await call(config, '/api/bank/setup', { method: 'DELETE' });
}

export async function fetchBanks(config: SyncConfig, country: string): Promise<string[]> {
  return (await call(config, `/api/bank/banks/${country}`, { timeout: BANK_TIMEOUT_MS })).banks as string[];
}

/** Returns the address where the user signs in to the bank. */
export async function connectBank(config: SyncConfig, bank: string, country: string, language: string): Promise<string> {
  const { url } = await call(config, '/api/bank/connect', { method: 'POST', body: { bank, country, language }, timeout: BANK_TIMEOUT_MS });
  return url as string;
}

export async function refreshBank(config: SyncConfig): Promise<void> {
  await call(config, '/api/bank/refresh', { method: 'POST' });
}

export async function saveCorrection(config: SyncConfig, key: string, { category, type }: Kind): Promise<void> {
  await call(config, '/api/bank/corrections', { method: 'PUT', body: { key, category, type } });
}

export async function disconnectBank(config: SyncConfig, id: string): Promise<void> {
  await call(config, `/api/bank/connections/${encodeURIComponent(id)}`, { method: 'DELETE', timeout: BANK_TIMEOUT_MS });
}

/** Banks whose name contains every word; those that start with the text come first. */
export function findBanks(banks: readonly string[], query: string, limit = 8): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const starts = (name: string) => (name.toLowerCase().startsWith(words[0]) ? 0 : 1);
  return banks
    .filter((name) => words.every((word) => name.toLowerCase().includes(word)))
    .sort((a, b) => starts(a) - starts(b) || a.localeCompare(b))
    .slice(0, limit);
}
