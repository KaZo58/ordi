import { createECDH } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccounts } from './accounts.js';
import { createOrdiServer } from './app.js';
import { createReminders, localTime } from './reminders.js';

const PASSWORD = 'correct horse battery';
const browser = createECDH('prime256v1');
browser.generateKeys();
const registration = (name = 'phone', more = {}) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: browser.getPublicKey('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') },
  days: 30, payments: false, language: 'en', locale: 'en-GB', currency: 'EUR', timeZone: 'Europe/Berlin',
  ...more,
});
// Has to be cancelled by 2027-03-15.
const contract = {
  id: 'e1', updatedAt: '2026-01-01T00:00:00.000Z', category: 'contract', type: 'internet', name: 'Internet', amount: 40, cycle: 'monthly',
  status: 'active', autoRenew: true, renewalMonths: 12, noticeValue: 1, noticeUnit: 'months', endDate: '2027-04-15',
};

let dir;
let server;
let accounts;
let reminders;
let call;
let token;
let time;
let sent;
let answer;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ordi-reminders-'));
  time = '2027-03-07T12:00:00Z';
  sent = [];
  answer = 'sent';
  accounts = createAccounts(dir);
  await accounts.setUp({ password: PASSWORD });
  reminders = createReminders({
    dataDir: dir,
    accounts,
    now: () => new Date(time),
    send: async (subscription, message) => {
      sent.push({ to: subscription.endpoint.split('/').at(-1), ...message });
      return answer;
    },
  });
  server = createOrdiServer({ accounts, reminders, failureDelayMs: 0 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  call = async (method, path, body, auth = token) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  token = (await call('POST', '/api/login', { name: 'admin', password: PASSWORD }, null)).body.token;
  await call('POST', '/api/sync', { entries: [contract], deleted: {} });
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const stored = () => JSON.parse(readFileSync(join(dir, 'reminders.json'), 'utf8')).subscriptions;

describe('reminders in the browser', () => {
  it('are sent once a day, from 9 o’clock in the time zone of the browser', async () => {
    expect((await call('PUT', '/api/push', registration())).status).toBe(200);
    time = '2027-03-08T07:59:00Z'; // 8:59 in Berlin
    await reminders.check();
    expect(sent).toEqual([]);
    time = '2027-03-08T08:00:00Z';
    await reminders.check();
    await reminders.check();
    expect(sent).toEqual([{ to: 'phone', title: 'Internet', body: 'Cancel by 15 Mar 2027 · in 7 days', entry: 'e1', tag: 'e1-cancelBy' }]);
    time = '2027-03-09T08:00:00Z';
    await reminders.check();
    expect(sent).toHaveLength(1);
  });

  it('survive a restart and make up for missed days', async () => {
    await call('PUT', '/api/push', registration());
    time = '2027-03-10T09:00:00Z';
    const restarted = createReminders({ dataDir: dir, accounts, now: () => new Date(time), send: async (_, m) => (sent.push(m), 'sent') });
    expect(await restarted.publicKey()).toBe((await call('GET', '/api/push')).body.publicKey);
    await restarted.check();
    expect(sent.map((m) => m.body)).toEqual(['Cancel by 15 Mar 2027 · in 5 days']);
  });

  it('are tried again when the push service fails', async () => {
    await call('PUT', '/api/push', registration());
    time = '2027-03-08T09:00:00Z';
    answer = 'failed';
    await reminders.check();
    answer = 'sent';
    await reminders.check();
    await reminders.check();
    expect(sent).toHaveLength(2);
  });

  it('use the choices, language and profiles of the user', async () => {
    const profiles = [{ id: 'p1', name: 'Eltern', updatedAt: '2026-01-01T00:00:00.000Z' }];
    const paid = { ...contract, id: 'e2', name: 'Strom', endDate: undefined, nextPayment: '2027-03-09', profileId: 'p1', updatedAt: '2026-01-02T00:00:00.000Z' };
    await call('POST', '/api/sync', { entries: [paid], profiles, deleted: {} });
    await call('PUT', '/api/push', registration('web', { language: 'de', locale: 'de-DE' }));
    await call('PUT', '/api/push', registration('web', { language: 'de', locale: 'de-DE', payments: true, days: 14 }));
    expect(stored()).toHaveLength(1);
    time = '2027-03-08T09:00:00Z';
    await reminders.check();
    expect(sent.map((m) => `${m.title}: ${m.body.replace(/\s/g, ' ')}`).sort()).toEqual([
      'Internet: Kündigen bis 15.03.2027 · in 7 Tagen · Meine Einträge',
      'Strom: Zahlung von 40,00 € · morgen · Eltern',
    ]);
  });

  it('end with signing out, unsubscribing or when the browser is gone', async () => {
    const second = (await call('POST', '/api/login', { name: 'admin', password: PASSWORD }, null)).body.token;
    await call('PUT', '/api/push', registration('signed-out'), second);
    await call('PUT', '/api/push', registration('stopped'));
    await call('PUT', '/api/push', registration('gone'));
    await call('POST', '/api/logout', undefined, second);
    await call('DELETE', '/api/push', { endpoint: registration('stopped').endpoint });
    time = '2027-03-08T09:00:00Z';
    answer = 'gone';
    await reminders.check();
    expect(sent.map((m) => m.to)).toEqual(['gone']);
    expect(stored()).toEqual([]);
  });

  it('cannot be read, tested or removed by another account', async () => {
    await call('PUT', '/api/push', registration());
    const { body } = await call('POST', '/api/accounts', { name: 'Anna' });
    const anna = (await call('POST', '/api/login', { name: 'Anna', password: body.password }, null)).body.token;
    const { endpoint } = registration();
    expect((await call('POST', '/api/push/test', { endpoint }, anna)).status).toBe(404);
    await call('DELETE', '/api/push', { endpoint }, anna);
    expect(stored()).toHaveLength(1);
    expect((await call('GET', '/api/push', undefined, null)).status).toBe(401);
    expect((await call('PUT', '/api/push', registration(), null)).status).toBe(401);
  });

  it('can be tested', async () => {
    await call('PUT', '/api/push', registration());
    const { endpoint } = registration();
    expect((await call('POST', '/api/push/test', { endpoint })).status).toBe(200);
    expect(sent[0].title).toBe('Reminders are working');
    answer = 'failed';
    expect(await call('POST', '/api/push/test', { endpoint })).toEqual({ status: 502, body: { error: 'push_failed' } });
  });

  it('reject anything that is not a browser', async () => {
    for (const more of [
      { endpoint: 'http://192.168.1.1/' }, { endpoint: undefined }, { keys: null }, { days: 3 }, { days: '30' }, { currency: 'euro' },
      { timeZone: 'Nowhere/City' }, { locale: '!' },
    ]) {
      expect((await call('PUT', '/api/push', registration('x', more))).status, JSON.stringify(more)).toBe(400);
    }
  });

  it('cope with damaged entries', async () => {
    const id = (await accounts.list())[0].id;
    writeFileSync(accounts.dataFile(id), JSON.stringify({ entries: [null, { ...contract, id: 'x', endDate: '2027-99-99' }, contract] }));
    await call('PUT', '/api/push', registration());
    time = '2027-03-08T09:00:00Z';
    await reminders.check();
    expect(sent).toHaveLength(1);
  });

  it('know the local date', () => {
    expect(localTime(new Date('2027-01-01T23:30:00Z'), 'Europe/Berlin')).toEqual({ date: '2027-01-02', hour: 0 });
    expect(localTime(new Date('2027-01-01T03:30:00Z'), 'America/New_York')).toEqual({ date: '2026-12-31', hour: 22 });
  });
});
