import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccounts } from './accounts.js';
import { cleanTransaction, createBank, userHeaders } from './bank.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
const APP = '11111111-2222-3333-4444-555555555555';
const SETUP = { appId: APP, key: KEY, url: 'https://ordi.example.com/' };
const USER = { 'Psu-Ip-Address': '203.0.113.7' };

const tx = (date, amount, name, more = {}) => ({
  status: 'BOOK', booking_date: date, credit_debit_indicator: amount < 0 ? 'DBIT' : 'CRDT',
  transaction_amount: { amount: String(Math.abs(amount)), currency: 'EUR' },
  creditor: { name: amount < 0 ? name : 'Me' }, debtor: { name: amount < 0 ? 'Me' : name },
  remittance_information: ['Invoice', '42'], ...more,
});

let dir;
let accounts;
let admin;
let clock;
let requests;
/** Answers of the pretended Enable Banking, by "METHOD /path". A test can replace them. */
let answers;
let bank;

const error = (status, code) => ({ status, body: { message: 'x', error: code } });

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), 'ordi-bank-'));
  accounts = createAccounts(dir);
  await accounts.setUp({ password: 'correct horse battery' });
  [admin] = await accounts.list();
  clock = new Date('2026-12-01T12:00:00Z');
  requests = [];
  answers = {
    'GET /application': { active: true, redirect_urls: ['https://ordi.example.com/api/bank/callback'] },
    'GET /aspsps': { aspsps: [{ name: 'Test Bank', maximum_consent_validity: 90 * 86_400 }] },
    'POST /auth': { url: 'https://auth.example.com/start' },
    'POST /sessions': () => ({
      session_id: `s${requests.filter((r) => r.route === 'POST /sessions').length}`,
      access: { valid_until: '2027-03-01T12:00:00Z' },
      accounts: [{ uid: `uid${requests.length}`, identification_hash: 'hash', name: 'Giro', account_id: { iban: 'DE00123456780000000000' } }],
    }),
    'GET transactions': { transactions: [tx('2026-11-30', -9.99, 'Streaming'), tx('2026-11-01', 2000, 'Employer')] },
    'GET balances': { balances: [
      { balance_type: 'CLAV', balance_amount: { amount: '1500', currency: 'EUR' } },
      { balance_type: 'CLBD', balance_amount: { amount: '500.5', currency: 'EUR' } },
    ] },
  };
  const request = async (address, { method, headers, body }) => {
    const url = new URL(address);
    const list = /\/(transactions|balances)$/.exec(url.pathname)?.[1];
    const entry = {
      route: `${method} ${list ?? url.pathname}`, path: url.pathname, query: Object.fromEntries(url.searchParams),
      headers, body: body && JSON.parse(body),
    };
    requests.push(entry);
    let answer = answers[entry.route] ?? { message: 'OK' };
    if (typeof answer === 'function') answer = answer(entry);
    const { status = 200, body: content = answer } = answer.status ? answer : {};
    return new Response(JSON.stringify(content), { status });
  };
  bank = createBank({ dataDir: dir, accounts, request, now: () => clock });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(params = {}) {
  await bank.connect({ bank: 'Test Bank', country: 'DE', language: 'de' }, admin);
  const { state } = requests.findLast((r) => r.route === 'POST /auth').body;
  const answer = await bank.finish(new URLSearchParams({ state, code: 'abc', ...params }), USER);
  await bank.idle(admin);
  return { state, answer };
}

const fetches = () => requests.filter((r) => r.route === 'GET transactions');
const names = async () => (await bank.transactions(admin)).map((t) => `${t.date} ${t.name}`);

describe('setting up', () => {
  it('signs requests with the key and keeps the key out of answers', async () => {
    await bank.setUp(SETUP);
    const [header, body, signature] = requests[0].headers.Authorization.slice('Bearer '.length).split('.');
    expect(verify('sha256', Buffer.from(`${header}.${body}`), createPublicKey(KEY), Buffer.from(signature, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(header, 'base64url'))).toEqual({ typ: 'JWT', alg: 'RS256', kid: APP });
    const claims = JSON.parse(Buffer.from(body, 'base64url'));
    expect(claims).toMatchObject({ iss: 'enablebanking.com', aud: 'api.enablebanking.com' });
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(86_400);
    const status = await bank.status(admin);
    expect(status).toMatchObject({ configured: true, connections: [] });
    expect(JSON.stringify(status)).not.toContain('PRIVATE');
  });

  it('refuses a wrong key, a missing address and an inactive application', async () => {
    await expect(bank.setUp({ ...SETUP, key: 'nonsense' })).rejects.toMatchObject({ code: 'bank_key' });
    await expect(bank.setUp({ ...SETUP, url: 'https://other.example.com' })).rejects.toMatchObject({ code: 'bank_address' });
    answers['GET /application'].active = false;
    await expect(bank.setUp(SETUP)).rejects.toMatchObject({ code: 'bank_inactive' });
    answers['GET /application'] = error(401, 'UNAUTHORIZED_ACCESS');
    await expect(bank.setUp(SETUP)).rejects.toMatchObject({ code: 'bank_key' });
    expect(existsSync(join(dir, 'bank.json'))).toBe(false);
    await expect(bank.banks('DE')).rejects.toMatchObject({ code: 'bank_not_set_up' });
  });
});

describe('connecting', () => {
  beforeEach(() => bank.setUp(SETUP));

  it('fetches transactions and the booked balance after signing in to the bank', async () => {
    const { answer } = await connect();
    expect(answer).toEqual({ result: 'done', language: 'de', home: 'https://ordi.example.com' });
    expect(requests.find((r) => r.route === 'POST /auth').body).toMatchObject({
      aspsp: { name: 'Test Bank', country: 'DE' }, psu_type: 'personal', access: { valid_until: '2027-03-01T11:59:00.000Z' },
    });
    expect(fetches()[0]).toMatchObject({ query: { strategy: 'longest' }, headers: USER });
    expect(await bank.transactions(admin)).toEqual([
      { account: 'hash', date: '2026-11-30', amount: -9.99, currency: 'EUR', name: 'Streaming', text: 'Invoice 42' },
      { account: 'hash', date: '2026-11-01', amount: 2000, currency: 'EUR', name: 'Employer', text: 'Invoice 42' },
    ]);
    const [connection] = (await bank.status(admin)).connections;
    expect(connection).toMatchObject({ bank: 'Test Bank', problem: null });
    expect(connection.accounts[0]).toMatchObject({ name: 'Giro', balance: { amount: 500.5, currency: 'EUR' } });
    expect(connection.accounts[0]).not.toHaveProperty('uid');
  });

  it('accepts every return from the bank only once and not after an hour', async () => {
    const { state } = await connect();
    expect((await bank.finish(new URLSearchParams({ state, code: 'abc' }), {})).result).toBe('unknown');
    expect((await bank.finish(new URLSearchParams({ state: 'made-up', code: 'abc' }), {})).result).toBe('unknown');
    await bank.connect({ bank: 'Test Bank', country: 'DE' }, admin);
    clock = new Date(clock.getTime() + 61 * 60_000);
    const late = requests.findLast((r) => r.route === 'POST /auth').body.state;
    expect((await bank.finish(new URLSearchParams({ state: late, code: 'abc' }), {})).result).toBe('unknown');
  });

  it('says when the user cancelled or no account was released', async () => {
    await bank.connect({ bank: 'Test Bank', country: 'DE' }, admin);
    const { state } = requests.findLast((r) => r.route === 'POST /auth').body;
    expect((await bank.finish(new URLSearchParams({ state, error: 'access_denied' }), {})).result).toBe('cancelled');
    answers['POST /sessions'] = { session_id: 's9', accounts: [] };
    expect((await connect()).answer.result).toBe('noAccounts');
    expect(requests.at(-1).path).toBe('/sessions/s9');
    expect((await bank.status(admin)).connections).toEqual([]);
  });

  it('only opens banks from the list', async () => {
    await expect(bank.connect({ bank: 'Other', country: 'DE' }, admin)).rejects.toMatchObject({ code: 'invalid' });
    await expect(bank.connect({ bank: 'Test Bank', country: '../x' }, admin)).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('refreshing', () => {
  beforeEach(async () => {
    await bank.setUp(SETUP);
    await connect();
  });

  async function refresh() {
    await bank.refresh(admin, USER);
    await bank.idle(admin);
  }

  it('replaces the last days and keeps what is older', async () => {
    clock = new Date('2026-12-05T12:00:00Z');
    // Streaming was corrected by the bank, the November salary is not sent again.
    answers['GET transactions'] = { transactions: [tx('2026-12-04', -5, 'Bakery'), tx('2026-11-29', -9.99, 'Streaming')] };
    await refresh();
    expect(fetches().at(-1).query).toEqual({ date_from: '2026-11-14' });
    expect(await names()).toEqual(['2026-12-04 Bakery', '2026-11-29 Streaming', '2026-11-01 Employer']);
    await refresh();
    expect(await names()).toHaveLength(3);
  });

  it('reads all pages, also after an empty one, and keeps the old list when a page fails', async () => {
    const pages = { undefined: { transactions: [], continuation_key: 'b' }, b: { transactions: [tx('2026-12-01', -1, 'Second')] } };
    answers['GET transactions'] = ({ query }) => pages[query.continuation_key];
    await refresh();
    expect(await names()).toEqual(['2026-12-01 Second', '2026-11-01 Employer']);
    pages.b = error(500, 'ASPSP_ERROR');
    await refresh();
    expect(await names()).toEqual(['2026-12-01 Second', '2026-11-01 Employer']);
    expect((await bank.status(admin)).connections[0].problem).toBe('failed');
  });

  it('takes the longest period when the bank no longer offers the wanted one', async () => {
    clock = new Date('2027-02-20T12:00:00Z');
    answers['GET transactions'] = ({ query }) =>
      query.strategy === 'longest' ? { transactions: [tx('2027-02-01', -1, 'New')] } : error(422, 'WRONG_TRANSACTIONS_PERIOD');
    await refresh();
    expect(await names()).toEqual(['2027-02-01 New', '2026-11-30 Streaming', '2026-11-01 Employer']);
  });

  it('asks again without details of the user when the bank refuses them', async () => {
    answers['GET transactions'] = ({ headers }) =>
      headers['Psu-Ip-Address'] ? error(422, 'PSU_HEADER_NOT_PROVIDED') : { transactions: [tx('2026-12-01', -1, 'New')] };
    await refresh();
    expect(await names()).toContain('2026-12-01 New');
  });

  it('tells limits and ended access apart', async () => {
    const problem = async () => (await bank.status(admin)).connections[0].problem;
    answers['GET transactions'] = error(429, 'ASPSP_RATE_LIMIT_EXCEEDED');
    await refresh();
    expect(await problem()).toBe('limit');
    answers['GET transactions'] = error(401, 'EXPIRED_SESSION');
    await refresh();
    expect(await problem()).toBe('expired');
    answers['GET transactions'] = { transactions: [] };
    await refresh();
    expect(await problem()).toBe(null);
    clock = new Date('2027-03-02T12:00:00Z');
    expect(await problem()).toBe('expired');
  });

  it('replaces the old connection when signing in again, and keeps the transactions', async () => {
    answers['GET transactions'] = { transactions: [] };
    clock = new Date('2027-01-10T12:00:00Z');
    await connect();
    const { connections } = await bank.status(admin);
    expect(connections.map((c) => c.id)).toEqual(['s2']);
    expect(requests.some((r) => r.route === 'DELETE /sessions/s1')).toBe(true);
    expect(await names()).toHaveLength(2);
  });

  it('remembers corrections until the last bank is gone', async () => {
    const key = 'beispiel verein|';
    const kind = { category: 'contract', type: 'membership' };
    await bank.correct({ key, category: 'insurance', type: 'custom' }, admin);
    await bank.correct({ key, ...kind }, admin);
    await refresh();
    expect((await bank.status(admin)).corrections).toEqual({ [key]: kind });
    for (const wrong of [{ key: '__proto__' }, { category: 'x' }, { type: '<b>' }, { key: `${'x'.repeat(300)}|` }]) {
      await expect(bank.correct({ key, ...kind, ...wrong }, admin)).rejects.toMatchObject({ code: 'invalid' });
    }
    await bank.disconnect('s1', admin);
    expect((await bank.status(admin)).corrections).toEqual({});
  });

  it('deletes everything when disconnecting or when the account is deleted', async () => {
    await expect(bank.disconnect('s1', { id: 'someone-else' })).rejects.toMatchObject({ code: 'no_connection' });
    await bank.disconnect('s1', admin);
    expect(requests.at(-1).route).toBe('DELETE /sessions/s1');
    expect(await bank.transactions(admin)).toEqual([]);

    await connect();
    const file = join(dir, 'bank', `${admin.id}.json`);
    expect(readFileSync(file, 'utf8')).toContain('Streaming');
    await bank.forget(admin.id);
    expect(existsSync(file)).toBe(false);
    expect(requests.at(-1).route).toBe('DELETE /sessions/s2');
  });
});

describe('helpers', () => {
  it('drops transactions that are not booked or not usable', () => {
    expect(cleanTransaction(tx('2026-01-01', -1, 'A', { status: 'PDNG' }))).toBe(null);
    expect(cleanTransaction({ status: 'BOOK', transaction_amount: { amount: '1' } })).toBe(null);
    expect(cleanTransaction(tx(undefined, -1, 'A', { value_date: '2026-01-02' })).date).toBe('2026-01-02');
    expect(cleanTransaction(null)).toBe(null);
  });

  it('finds the address of the user behind a proxy', () => {
    const req = (headers, remoteAddress = '::ffff:10.0.0.1') => ({ headers, socket: { remoteAddress } });
    expect(userHeaders(req({ 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Test' }))).toEqual({
      'Psu-Ip-Address': '203.0.113.7', 'Psu-User-Agent': 'Test',
    });
    expect(userHeaders(req({ 'x-forwarded-for': '203.0.113.8, 10.0.0.2' }))['Psu-Ip-Address']).toBe('203.0.113.8');
    expect(userHeaders(req({ 'x-forwarded-for': 'nonsense' }))['Psu-Ip-Address']).toBe('10.0.0.1');
  });
});
