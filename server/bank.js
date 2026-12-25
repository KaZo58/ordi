// Bank accounts, read only, through Enable Banking (https://enablebanking.com/docs/api/reference/).
// The user signs in on the page of the bank; Ordi never sees that password. What the bank allows is
// a "session", valid for up to 180 days.
//
//   DATA_DIR/bank.json        access to Enable Banking: application id and private key (secret)
//   DATA_DIR/bank/<id>.json   connections and transactions of one Ordi account

import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { addDays } from '../src/lib/dates.ts';
import { CATEGORIES } from '../src/types.ts';
import { AccountError } from './accounts.js';
import { writeJson } from './files.js';

const API = 'https://api.enablebanking.com';
export const CALLBACK_PATH = '/api/bank/callback';
const REQUEST_TIMEOUT_MS = 45_000;
const DAY_MS = 86_400_000;
const PENDING_MS = 60 * 60_000;
const MAX_PENDING = 100;
const MAX_CONSENT_DAYS = 180;
const MAX_CONNECTIONS = 20;
const MAX_PAGES = 200;
const FIRST_FETCH_DAYS = 730;
/** Banks still change recent transactions, so the last days are always replaced by what the bank says now. */
const REPLACE_DAYS = 14;
/** Asked for in addition: some banks filter by another date than the booking date. */
const MARGIN_DAYS = 3;
const MAX_TRANSACTIONS = 5000;
const MAX_CORRECTIONS = 500;

const EXPIRED = new Set([
  'EXPIRED_SESSION', 'REVOKED_SESSION', 'CLOSED_SESSION', 'SESSION_DOES_NOT_EXIST', 'ASPSP_PSU_ACTION_REQUIRED',
]);
/** Booked balances first: "available" ones can include an overdraft. */
const BALANCE_TYPES = ['ITBD', 'CLBD', 'XPCD', 'ITAV', 'CLAV'];

class BankError extends Error {
  constructor(status, code) {
    super(`Enable Banking: ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** What the bank needs to know about a user who is asking right now. Without it, banks allow about 4 requests a day. */
export function userHeaders(req) {
  const forwarded = String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = (isIP(forwarded) ? forwarded : (req.socket.remoteAddress ?? '')).replace(/^::ffff:/, '');
  if (!isIP(ip)) return {};
  const headers = { 'Psu-Ip-Address': ip };
  for (const [name, source] of [
    ['Psu-User-Agent', 'user-agent'], ['Psu-Accept', 'accept'], ['Psu-Accept-Encoding', 'accept-encoding'], ['Psu-Accept-Language', 'accept-language'],
  ]) {
    if (req.headers[source]) headers[name] = String(req.headers[source]).slice(0, 300);
  }
  return headers;
}

/** The parts of a transaction that Ordi keeps, or null when it is not booked or not usable. */
export function cleanTransaction(raw) {
  const date = [raw?.booking_date, raw?.value_date, raw?.transaction_date].find(isDate);
  const amount = Math.abs(Number(raw?.transaction_amount?.amount));
  if (raw?.status !== 'BOOK' || !date || !Number.isFinite(amount)) return null;
  const incoming = raw.credit_debit_indicator === 'CRDT';
  const info = Array.isArray(raw.remittance_information) ? raw.remittance_information.filter((s) => typeof s === 'string').join(' ') : '';
  return {
    date,
    amount: incoming ? amount : -amount,
    currency: text(raw.transaction_amount.currency, 3),
    name: text((incoming ? raw.debtor : raw.creditor)?.name, 140),
    text: text(info, 500) || text(raw.bank_transaction_code?.description, 140),
  };
}

/** `request` and `now` are replaced in tests. */
export function createBank({ dataDir, accounts, request = fetch, now = () => new Date() }) {
  const setupFile = join(dataDir, 'bank.json');
  const fileOf = (accountId) => join(dataDir, 'bank', `${accountId}.json`);
  const today = () => now().toISOString().slice(0, 10);

  async function readFileOr(file, fallback) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }

  // ---- Talking to Enable Banking ----

  async function call(setup, path, { method = 'GET', body, headers = {} } = {}) {
    const issued = Math.floor(now().getTime() / 1000);
    const content = `${base64url({ typ: 'JWT', alg: 'RS256', kid: setup.appId })}.${base64url({
      iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: issued, exp: issued + 600,
    })}`;
    const signature = sign('sha256', Buffer.from(content), setup.key).toString('base64url');
    let response;
    let data;
    try {
      response = await request(`${API}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${content}.${signature}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      data = await response.json().catch(() => null);
    } catch {
      throw new BankError(0, 'UNREACHABLE');
    }
    if (!response.ok) throw new BankError(response.status, typeof data?.error === 'string' ? data.error : 'UNKNOWN');
    if (!data || typeof data !== 'object') throw new BankError(response.status, 'NO_JSON');
    return data;
  }

  /** With the details of the user; without them when the bank does not accept those. */
  async function callForUser(setup, path, headers) {
    try {
      return await call(setup, path, { headers });
    } catch (error) {
      if (!/^PSU_HEADER_/.test(error.code) || Object.keys(headers).length === 0) throw error;
      return call(setup, path);
    }
  }

  async function needSetup() {
    const setup = await readFileOr(setupFile, null);
    if (!setup) throw new AccountError(409, 'bank_not_set_up');
    return setup;
  }

  /** Turns a failed request into an answer for the app. */
  function failed(error) {
    if (!(error instanceof BankError)) throw error;
    console.error('[ordi]', error.message);
    throw new AccountError(502, 'bank_failed');
  }

  // ---- Data of one Ordi account. Changes run one after another. ----

  const queues = new Map();
  const read = (accountId) => readFileOr(fileOf(accountId), { connections: [], transactions: {} });
  function change(accountId, update) {
    const run = (queues.get(accountId) ?? Promise.resolve()).then(async () => {
      const next = update(await read(accountId));
      // The account may have been deleted while the bank was answering.
      if (!next || !(await accounts.list()).some((a) => a.id === accountId)) return;
      await mkdir(join(dataDir, 'bank'), { recursive: true, mode: 0o700 });
      await writeJson(fileOf(accountId), { format: 'ordi-bank', version: 1, ...next });
    });
    const settled = run.catch(() => {}).finally(() => {
      if (queues.get(accountId) === settled) queues.delete(accountId);
    });
    queues.set(accountId, settled);
    return run;
  }

  const closeSession = (setup, id) =>
    call(setup, `/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch((error) => console.error('[ordi]', error.message));

  // ---- Fetching ----

  async function fetchPages(setup, uid, query, headers) {
    const found = [];
    let key = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params = new URLSearchParams(key ? { ...query, continuation_key: key } : query);
      const data = await callForUser(setup, `/accounts/${encodeURIComponent(uid)}/transactions?${params}`, headers);
      if (Array.isArray(data.transactions)) found.push(...data.transactions.flatMap((raw) => cleanTransaction(raw) ?? []));
      key = data.continuation_key;
      if (!key) return found;
    }
    // An incomplete list must not replace what is stored.
    throw new BankError(0, 'TOO_MANY_PAGES');
  }

  /** New transactions and the date from which they replace the stored ones (null = nothing to replace). */
  async function fetchTransactions(setup, account, headers) {
    const longest = async (from) => {
      const found = await fetchPages(setup, account.uid, { strategy: 'longest', date_from: from }, headers);
      return { found, from: found.reduce((min, tx) => (min === null || tx.date < min ? tx.date : min), null) };
    };
    if (!account.fetchedAt) return longest(addDays(today(), -FIRST_FETCH_DAYS));
    const from = addDays(account.fetchedAt.slice(0, 10), -REPLACE_DAYS);
    const dateFrom = addDays(from, -MARGIN_DAYS);
    try {
      const found = await fetchPages(setup, account.uid, { date_from: dateFrom }, headers);
      // An empty answer is more likely a fault of the bank than a reason to delete what is stored.
      return { found, from: found.length > 0 ? from : null };
    } catch (error) {
      if (error.code !== 'WRONG_TRANSACTIONS_PERIOD') throw error;
      return longest(dateFrom);
    }
  }

  async function fetchBalance(setup, account, headers) {
    const { balances } = await callForUser(setup, `/accounts/${encodeURIComponent(account.uid)}/balances`, headers);
    if (!Array.isArray(balances)) return null;
    const rank = (b) => (BALANCE_TYPES.indexOf(b?.balance_type) + BALANCE_TYPES.length + 1) % (BALANCE_TYPES.length + 1);
    const [best] = [...balances].sort((a, b) => rank(a) - rank(b));
    const amount = Number(best?.balance_amount?.amount);
    return best && Number.isFinite(amount) ? { amount, currency: text(best.balance_amount.currency, 3) } : null;
  }

  async function refreshConnection(accountId, setup, connection, headers) {
    let problem = null;
    for (const account of connection.accounts) {
      try {
        const { found, from } = await fetchTransactions(setup, account, headers);
        const balance = await fetchBalance(setup, account, headers);
        await change(accountId, (data) => {
          const current = data.connections.find((c) => c.id === connection.id);
          if (!current) return null;
          const fresh = from === null ? [] : found.filter((tx) => tx.date >= from);
          const kept = (data.transactions[account.key] ?? []).filter((tx) => from === null || tx.date < from);
          return {
            ...data,
            connections: data.connections.map((c) => (c !== current ? c : {
              ...c,
              accounts: c.accounts.map((a) => (a.key === account.key ? { ...a, balance, fetchedAt: now().toISOString() } : a)),
            })),
            transactions: {
              ...data.transactions,
              [account.key]: [...fresh, ...kept].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_TRANSACTIONS),
            },
          };
        });
      } catch (error) {
        console.error('[ordi]', error instanceof BankError ? error.message : error);
        problem = EXPIRED.has(error.code) ? 'expired' : error.status === 429 ? 'limit' : 'failed';
        if (problem === 'expired') break;
      }
    }
    await change(accountId, (data) => ({
      ...data, connections: data.connections.map((c) => (c.id === connection.id ? { ...c, problem } : c)),
    }));
  }

  /** Ordi accounts whose transactions are being fetched right now. */
  const refreshing = new Map();
  function refresh(accountId, headers) {
    if (!refreshing.has(accountId)) {
      const run = (async () => {
        const setup = await needSetup();
        const { connections } = await read(accountId);
        await Promise.all(connections.map((c) => refreshConnection(accountId, setup, c, headers)));
      })()
        .catch((error) => console.error('[ordi] Bank:', error))
        .finally(() => refreshing.delete(accountId));
      refreshing.set(accountId, run);
    }
    return refreshing.get(accountId);
  }

  // ---- Connecting ----

  const bankLists = new Map();
  async function listBanks(setup, country) {
    if (!/^[A-Z]{2}$/.test(country)) throw new AccountError(400, 'invalid');
    const cached = bankLists.get(country);
    if (cached && cached.appId === setup.appId && now().getTime() - cached.at < DAY_MS) return cached.banks;
    const { aspsps } = await call(setup, `/aspsps?country=${country}&psu_type=personal&service=AIS`);
    const banks = (Array.isArray(aspsps) ? aspsps : [])
      .filter((b) => typeof b?.name === 'string')
      .map((b) => ({ name: b.name, seconds: Number(b.maximum_consent_validity) || 90 * 86_400 }));
    bankLists.set(country, { appId: setup.appId, at: now().getTime(), banks });
    return banks;
  }

  /** Started on the page of a bank, by the random value the bank sends back. */
  const pending = new Map();

  return {
    CALLBACK_PATH,

    /** Everything about the connections, without the transactions. */
    async status(account) {
      const setup = await readFileOr(setupFile, null);
      const { connections, corrections = {} } = await read(account.id);
      return {
        configured: Boolean(setup),
        ...(account.admin && setup ? { appId: setup.appId } : {}),
        refreshing: refreshing.has(account.id),
        corrections,
        connections: connections.map(({ id, bank, country, validUntil, problem, accounts: list }) => ({
          id, bank, country, validUntil,
          problem: Date.parse(validUntil) <= now().getTime() ? 'expired' : (problem ?? null),
          accounts: list.map(({ key, name, iban, balance, fetchedAt }) => ({ key, name, iban, balance, fetchedAt })),
        })),
      };
    },

    /** Remembers how the user sorts payments to a company (keys are made by the app, see src/lib/recurring.ts). */
    async correct({ key, category, type }, account) {
      const valid = typeof key === 'string' && key.length <= 200 && key.includes('|') &&
        CATEGORIES.includes(category) && typeof type === 'string' && /^\w{1,64}$/.test(type);
      if (!valid) throw new AccountError(400, 'invalid');
      await change(account.id, (data) => {
        const { [key]: _old, ...others } = data.corrections ?? {};
        return {
          ...data,
          corrections: Object.fromEntries([...Object.entries(others), [key, { category, type }]].slice(-MAX_CORRECTIONS)),
        };
      });
    },

    /** Newest first. */
    async transactions(account) {
      const { transactions } = await read(account.id);
      return Object.entries(transactions)
        .flatMap(([key, list]) => list.map((tx) => ({ account: key, ...tx })))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, MAX_TRANSACTIONS);
    },

    /** Saves the access to Enable Banking after trying it. */
    async setUp({ appId, key, url }) {
      if (typeof appId !== 'string' || !/^[\w-]{8,64}$/.test(appId.trim()) || typeof key !== 'string') throw new AccountError(400, 'bank_key');
      let redirectUrl;
      try {
        if (createPrivateKey(key).asymmetricKeyType !== 'rsa') throw new Error('Not an RSA key');
      } catch {
        throw new AccountError(400, 'bank_key');
      }
      try {
        const base = new URL(url);
        if (!/^https?:$/.test(base.protocol)) throw new Error('Not a web address');
        redirectUrl = `${base.origin}${base.pathname.replace(/\/+$/, '')}${CALLBACK_PATH}`;
      } catch {
        throw new AccountError(400, 'invalid');
      }
      const setup = { appId: appId.trim(), key, redirectUrl };
      const application = await call(setup, '/application').catch((error) => {
        if (error.status >= 400 && error.status < 500 && error.status !== 429) throw new AccountError(400, 'bank_key');
        return failed(error);
      });
      if (!application.redirect_urls?.includes(redirectUrl)) throw new AccountError(400, 'bank_address');
      if (application.active === false) throw new AccountError(400, 'bank_inactive');
      await writeJson(setupFile, { format: 'ordi-bank-setup', version: 1, ...setup });
    },

    /** Forgets the access to Enable Banking. Transactions that are stored already stay. */
    async removeSetup() {
      await rm(setupFile, { force: true });
      pending.clear();
    },

    async banks(country) {
      const setup = await needSetup();
      return (await listBanks(setup, country).catch(failed)).map((b) => b.name);
    },

    /** Returns the address where the user signs in to the bank. */
    async connect({ bank, country, language }, account) {
      const setup = await needSetup();
      const known = (await listBanks(setup, String(country)).catch(failed)).find((b) => b.name === bank);
      if (!known) throw new AccountError(400, 'invalid');
      if ((await read(account.id)).connections.length >= MAX_CONNECTIONS) throw new AccountError(409, 'bank_too_many');

      for (const [key, { at }] of pending) if (now().getTime() - at > PENDING_MS) pending.delete(key);
      if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
      const state = randomBytes(24).toString('base64url');
      const lang = language === 'de' ? 'de' : 'en';
      const validity = Math.min(known.seconds * 1000, MAX_CONSENT_DAYS * DAY_MS) - 60_000;
      const { url } = await call(setup, '/auth', {
        method: 'POST',
        body: {
          access: { valid_until: new Date(now().getTime() + validity).toISOString() },
          aspsp: { name: known.name, country },
          state,
          redirect_url: setup.redirectUrl,
          psu_type: 'personal',
          language: lang,
        },
      }).catch(failed);
      if (!/^https:\/\//.test(url)) failed(new BankError(0, 'NO_ADDRESS'));
      pending.set(state, { account: account.id, bank: known.name, country, language: lang, at: now().getTime() });
      return url;
    },

    /**
     * The user comes back from the bank. Not signed in to Ordi here: the random value says who it is,
     * and works once.
     * @returns {Promise<{ result: 'done' | 'cancelled' | 'noAccounts' | 'unknown' | 'failed', language: string, home: string }>}
     */
    async finish(params, headers) {
      const start = pending.get(params.get('state') ?? '');
      pending.delete(params.get('state') ?? '');
      const setup = await readFileOr(setupFile, null);
      const home = setup ? setup.redirectUrl.slice(0, -CALLBACK_PATH.length) : '';
      const answer = (result) => ({ result, language: start?.language ?? 'en', home });
      if (!start || !setup || now().getTime() - start.at > PENDING_MS) return answer('unknown');
      const code = params.get('code');
      if (!code) return answer(params.get('error') === 'access_denied' ? 'cancelled' : 'failed');

      let session;
      try {
        session = await call(setup, '/sessions', { method: 'POST', body: { code } });
      } catch (error) {
        console.error('[ordi]', error.message);
        return answer(error.code === 'NO_ACCOUNTS_ADDED' ? 'noAccounts' : 'failed');
      }
      const found = (Array.isArray(session.accounts) ? session.accounts : []).filter((a) => typeof a?.uid === 'string');
      if (typeof session.session_id !== 'string' || found.length === 0) {
        if (typeof session.session_id === 'string') await closeSession(setup, session.session_id);
        return answer('noAccounts');
      }

      let replaced = [];
      await change(start.account, (data) => {
        const before = new Map(data.connections.flatMap((c) => c.accounts).map((a) => [a.key, a]));
        const list = found.map((raw) => {
          const key = text(raw.identification_hash, 200) || raw.uid;
          return {
            key,
            uid: raw.uid,
            name: text(raw.name, 100) || text(raw.product, 100) || text(raw.details, 100),
            iban: text(raw.account_id?.iban, 40),
            balance: before.get(key)?.balance ?? null,
            // Known from an earlier connection: only what is new is fetched.
            fetchedAt: before.get(key)?.fetchedAt ?? null,
          };
        });
        // Signing in again replaces the old connection to the same accounts.
        const keys = new Set(list.map((a) => a.key));
        const others = data.connections.map((c) => ({ ...c, accounts: c.accounts.filter((a) => !keys.has(a.key)) }));
        replaced = others.filter((c) => c.accounts.length === 0).map((c) => c.id);
        const connection = {
          id: session.session_id, bank: start.bank, country: start.country,
          validUntil: String(session.access?.valid_until ?? new Date(now().getTime() + 90 * DAY_MS).toISOString()),
          problem: null, accounts: list,
        };
        return { ...data, connections: [...others.filter((c) => c.accounts.length > 0), connection] };
      });
      for (const id of replaced) void closeSession(setup, id);
      // Banks give the full history only shortly after signing in, so it is fetched right away.
      const running = refreshing.get(start.account);
      if (running) void running.then(() => refresh(start.account, headers));
      else void refresh(start.account, headers);
      return answer('done');
    },

    /** Starts fetching; `status` says when it is finished. */
    async refresh(account, headers) {
      await needSetup();
      void refresh(account.id, headers);
    },

    /** Ends the access to a bank and deletes its transactions. */
    async disconnect(id, account) {
      let known = false;
      await change(account.id, (data) => {
        const connection = data.connections.find((c) => c.id === id);
        if (!connection) return null;
        known = true;
        const gone = new Set(connection.accounts.map((a) => a.key));
        const connections = data.connections.filter((c) => c !== connection);
        return {
          connections,
          // The names of companies go together with the last transactions.
          corrections: connections.length > 0 ? data.corrections : {},
          transactions: Object.fromEntries(Object.entries(data.transactions).filter(([key]) => !gone.has(key))),
        };
      });
      if (!known) throw new AccountError(404, 'no_connection');
      const setup = await readFileOr(setupFile, null);
      if (setup) await closeSession(setup, id);
    },

    /** The Ordi account has been deleted. */
    async forget(accountId) {
      for (const [key, start] of pending) if (start.account === accountId) pending.delete(key);
      await queues.get(accountId);
      const setup = await readFileOr(setupFile, null);
      const { connections } = await read(accountId);
      await rm(fileOf(accountId), { force: true });
      if (setup) await Promise.all(connections.map((c) => closeSession(setup, c.id)));
    },

    /** For tests: waits for a fetch that is running. */
    idle: (account) => refreshing.get(account.id),
  };
}
