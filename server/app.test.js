import { request } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAccounts } from './accounts.js';
import { createOrdiServer } from './app.js';
import { createAttempts } from './attempts.js';
import { createBank } from './bank.js';

const ADMIN_PASSWORD = 'correct horse battery';

let dir;
let count = 0;
const servers = [];

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ordi-server-'));
  mkdirSync(join(dir, 'web', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'web', 'index.html'), '<!doctype html><title>Ordi</title>');
  writeFileSync(join(dir, 'web', 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'secret.txt'), 'secret');
});

afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  rmSync(dir, { recursive: true, force: true });
});

const newDataDir = () => {
  const path = join(dir, `data-${(count += 1)}`);
  mkdirSync(path);
  return path;
};

/** Starts a server and returns a small client for it. */
async function start({ dataDir = newDataDir(), setUp = { password: ADMIN_PASSWORD } } = {}) {
  const accounts = createAccounts(dataDir);
  const created = await accounts.setUp(setUp);
  const server = createOrdiServer({ accounts, bank: createBank({ dataDir, accounts }), staticDir: join(dir, 'web'), version: 'test', failureDelayMs: 0 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, token, body) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  const login = (name, password) => call('POST', '/api/login', null, { name, password });
  const signIn = async (name, password) => {
    const res = await login(name, password);
    expect(res.status).toBe(200);
    return res.body.token;
  };
  const sync = async (token, body) => (await call('POST', '/api/sync', token, body)).body;
  return { base, dataDir, accounts, created, call, login, signIn, sync };
}

/** A server with the administrator signed in and a second account "Anna". */
async function startWithAnna() {
  const s = await start();
  const admin = await s.signIn('admin', ADMIN_PASSWORD);
  const { body } = await s.call('POST', '/api/accounts', admin, { name: 'Anna' });
  return { ...s, admin, anna: body.account, annaPassword: body.password };
}

const entry = (id, updatedAt = '2026-01-01T00:00:00.000Z', name = id) => ({ id, updatedAt, name, category: 'contract' });

/** Raw request, so the path is sent exactly as written. */
function rawGet(base, path) {
  const { hostname, port } = new URL(base);
  return new Promise((resolveStatus, reject) => {
    const req = request({ hostname, port, path, method: 'GET' }, (res) => {
      res.resume();
      resolveStatus(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('signing in', () => {
  it('needs the right name and password', async () => {
    const s = await start();
    expect((await s.call('GET', '/api/status')).status).toBe(401);
    expect((await s.call('GET', '/api/status', 'wrong')).status).toBe(401);
    expect((await s.call('POST', '/api/sync', null, { entries: [], deleted: {} })).status).toBe(401);
    expect(await s.login('admin', 'wrong')).toEqual({ status: 401, body: { error: 'wrong_login' } });
    expect(await s.login('nobody', ADMIN_PASSWORD)).toEqual({ status: 401, body: { error: 'wrong_login' } });
    expect((await s.login('admin')).status).toBe(400);

    const token = await s.signIn(' ADMIN ', ADMIN_PASSWORD);
    const status = await s.call('GET', '/api/status', token);
    expect(status.body).toMatchObject({ app: 'ordi', version: 'test', account: { name: 'admin', admin: true } });
    expect(JSON.stringify(status.body)).not.toMatch(/hash|salt/);
  });

  it('keeps devices signed in across restarts, until they sign out', async () => {
    const first = await start();
    const phone = await first.signIn('admin', ADMIN_PASSWORD);
    const web = await first.signIn('admin', ADMIN_PASSWORD);
    const second = await start({ dataDir: first.dataDir });
    expect(second.created).toBeNull();
    expect((await second.call('GET', '/api/status', phone)).status).toBe(200);
    expect((await second.call('POST', '/api/logout', phone)).status).toBe(200);
    expect((await second.call('GET', '/api/status', phone)).status).toBe(401);
    expect((await second.call('GET', '/api/status', web)).status).toBe(200);
  });

  it('stores neither passwords nor session keys in readable form', async () => {
    const s = await startWithAnna();
    const file = readFileSync(join(s.dataDir, 'accounts.json'), 'utf8');
    for (const secret of [ADMIN_PASSWORD, s.annaPassword, s.admin]) expect(file).not.toContain(secret);
  });

  it('stops guessing after 10 failures, for that name only', async () => {
    const s = await startWithAnna();
    for (let i = 0; i < 10; i += 1) expect((await s.login('Anna', `guess ${i}`)).status).toBe(401);
    expect(await s.login('anna', s.annaPassword)).toEqual({ status: 429, body: { error: 'too_many_attempts' } });
    expect((await s.login('admin', ADMIN_PASSWORD)).status).toBe(200);
    expect((await s.call('GET', '/api/status', s.admin)).status).toBe(200);
  });

  it('allows new attempts after 15 minutes', async () => {
    let time = 0;
    const attempts = createAttempts({ now: () => time });
    for (let i = 0; i < 10; i += 1) await attempts.run('x', () => null);
    await expect(attempts.run('x', () => 'ok')).rejects.toMatchObject({ code: 'too_many_attempts' });
    time = 15 * 60_000;
    expect(await attempts.run('x', () => 'ok')).toBe('ok');
  });
});

describe('accounts', () => {
  it('are created by administrators only, with a random password', async () => {
    const s = await startWithAnna();
    expect(s.annaPassword.length).toBeGreaterThanOrEqual(20);
    const anna = await s.signIn('Anna', s.annaPassword);
    for (const [method, path] of [
      ['GET', '/api/accounts'],
      ['POST', '/api/accounts'],
      ['POST', `/api/accounts/${s.anna.id}/reset-password`],
      ['DELETE', `/api/accounts/${s.anna.id}`],
    ]) {
      expect((await s.call(method, path, anna, method === 'POST' ? { name: 'Eve' } : undefined)).status).toBe(403);
      expect((await s.call(method, path)).status).toBe(401);
    }
    // A password sent by the client is ignored.
    const { body } = await s.call('POST', '/api/accounts', s.admin, { name: 'Ben', password: 'chosen-by-client', admin: true });
    expect(body.password).not.toBe('chosen-by-client');
    expect(body.account.admin).toBe(false);
    const { accounts } = (await s.call('GET', '/api/accounts', s.admin)).body;
    expect(accounts.map((a) => a.name)).toEqual(['admin', 'Anna', 'Ben']);
    expect(JSON.stringify(accounts)).not.toMatch(/hash|salt/);
  });

  it('have unique, sensible names', async () => {
    const s = await startWithAnna();
    const create = async (name) => (await s.call('POST', '/api/accounts', s.admin, { name })).body.error;
    expect(await create('ANNA')).toBe('name_taken');
    for (const name of ['', '   ', '../x', '<b>', 'x'.repeat(41), 5]) expect(await create(name)).toBe('invalid_name');
    expect(await create('Jörg Müller')).toBeUndefined();
  });

  it('do not see the data of each other', async () => {
    const s = await startWithAnna();
    const anna = await s.signIn('Anna', s.annaPassword);
    await s.sync(s.admin, { entries: [entry('a')], deleted: {} });
    expect((await s.sync(anna, { entries: [entry('b')], deleted: {} })).entries.map((e) => e.id)).toEqual(['b']);
    expect((await s.sync(s.admin, { entries: [], deleted: {} })).entries.map((e) => e.id)).toEqual(['a']);
  });

  it('can change their own password', async () => {
    const s = await startWithAnna();
    const phone = await s.signIn('Anna', s.annaPassword);
    const web = await s.signIn('Anna', s.annaPassword);
    const change = (body) => s.call('POST', '/api/account/password', phone, body);
    expect(await change({ current: 'wrong', next: 'a new password' })).toEqual({ status: 403, body: { error: 'wrong_password' } });
    expect((await change({ current: s.annaPassword, next: 'short' })).body.error).toBe('weak_password');

    expect((await change({ current: s.annaPassword, next: 'a new password' })).status).toBe(200);
    expect((await s.login('Anna', s.annaPassword)).status).toBe(401);
    expect((await s.login('Anna', 'a new password')).status).toBe(200);
    expect((await s.call('GET', '/api/status', web)).status).toBe(200);

    expect((await change({ current: 'a new password', next: 'another password', signOutOthers: true })).status).toBe(200);
    expect((await s.call('GET', '/api/status', web)).status).toBe(401);
    expect((await s.call('GET', '/api/status', phone)).status).toBe(200);
    expect((await s.call('GET', '/api/status', s.admin)).status).toBe(200);
  });

  it('get a new password from the administrator, which signs out their devices', async () => {
    const s = await startWithAnna();
    const phone = await s.signIn('Anna', s.annaPassword);
    await s.sync(phone, { entries: [entry('a')], deleted: {} });
    const { body } = await s.call('POST', `/api/accounts/${s.anna.id}/reset-password`, s.admin);
    expect((await s.call('GET', '/api/status', phone)).status).toBe(401);
    expect((await s.login('Anna', s.annaPassword)).status).toBe(401);
    const again = await s.signIn('Anna', body.password);
    expect((await s.sync(again, { entries: [], deleted: {} })).entries).toHaveLength(1);
    expect((await s.call('GET', '/api/status', s.admin)).status).toBe(200);
  });

  it('are deleted with their data, except the administrator', async () => {
    const s = await startWithAnna();
    const phone = await s.signIn('Anna', s.annaPassword);
    await s.sync(phone, { entries: [entry('a')], deleted: {} });
    expect(existsSync(s.accounts.dataFile(s.anna.id))).toBe(true);
    expect((await s.call('DELETE', `/api/accounts/${s.anna.id}`, s.admin)).status).toBe(200);
    expect(existsSync(s.accounts.dataFile(s.anna.id))).toBe(false);
    expect((await s.call('GET', '/api/status', phone)).status).toBe(401);
    expect((await s.login('Anna', s.annaPassword)).status).toBe(401);
    const own = (await s.call('GET', '/api/status', s.admin)).body.account.id;
    expect((await s.call('DELETE', `/api/accounts/${own}`, s.admin)).status).toBe(403);
    expect((await s.call('DELETE', '/api/accounts/unknown', s.admin)).status).toBe(404);
  });

  it('notice a password reset from the command line without a restart', async () => {
    const s = await startWithAnna();
    const { password } = await createAccounts(s.dataDir).resetPassword(s.anna.id);
    expect((await s.login('Anna', password)).status).toBe(200);
    expect((await s.login('Anna', s.annaPassword)).status).toBe(401);
  });
});

describe('first start', () => {
  it('creates an administrator with a random password', async () => {
    const s = await start({ setUp: {} });
    expect(s.created).toMatchObject({ name: 'admin', upgraded: false });
    expect((await s.login('admin', s.created.password)).status).toBe(200);
  });

  it('takes over an installation with an access token', async () => {
    const token = 'old-token-0123456789';
    const dataDir = newDataDir();
    writeFileSync(join(dataDir, 'token.txt'), `${token}\n`);
    writeFileSync(
      join(dataDir, 'ordi-data.json'),
      JSON.stringify({ format: 'ordi-server', version: 1, entries: [entry('a')], deleted: { x: '2026-01-01T00:00:00.000Z' } }),
    );
    const s = await start({ dataDir, setUp: { legacyToken: token } });
    expect(s.created).toEqual({ name: 'admin', password: null, upgraded: true });

    // A device with the old app keeps working, and so does the token as a password.
    const old = await s.sync(token, { entries: [], deleted: {} });
    expect(old.entries.map((e) => e.id)).toEqual(['a']);
    expect(old.deleted).toHaveProperty('x');
    const web = await s.signIn('admin', token);
    expect(existsSync(join(dataDir, 'ordi-data.before-accounts.json'))).toBe(true);
    expect(existsSync(join(dataDir, 'ordi-data.json'))).toBe(false);

    // The readable token file goes as soon as the password is replaced.
    await s.call('POST', '/api/account/password', web, { current: token, next: ADMIN_PASSWORD });
    expect(existsSync(join(dataDir, 'token.txt'))).toBe(false);
    expect((await s.login('admin', token)).status).toBe(401);
    expect((await s.call('GET', '/api/status', token)).status).toBe(200);
  });
});

describe('sync', () => {
  it('merges two devices, including edits and deletions, and keeps the data on disk', async () => {
    const s = await start();
    const phone = await s.signIn('admin', ADMIN_PASSWORD);
    const web = await s.signIn('admin', ADMIN_PASSWORD);
    await s.sync(phone, { entries: [entry('a')], deleted: {} });
    let state = await s.sync(web, { entries: [entry('b')], deleted: {} });
    expect(state.entries.map((e) => e.id).sort()).toEqual(['a', 'b']);

    // The phone edits "a"; an older copy from the website does not overwrite it.
    await s.sync(phone, { entries: [entry('a', '2026-02-01T00:00:00.000Z', 'edited')], deleted: {} });
    state = await s.sync(web, { entries: state.entries, deleted: {} });
    expect(state.entries.find((e) => e.id === 'a').name).toBe('edited');

    // The website deletes "b"; the phone still has it and learns about the deletion.
    await s.sync(web, { entries: [], deleted: { b: '2026-03-01T00:00:00.000Z' } });
    state = await s.sync(phone, { entries: [entry('b')], deleted: {} });
    expect(state.entries.map((e) => e.id)).toEqual(['a']);
    expect(state.deleted).toEqual({ b: '2026-03-01T00:00:00.000Z' });

    const restarted = await start({ dataDir: s.dataDir });
    expect((await restarted.sync(phone, { entries: [], deleted: {} })).entries.map((e) => e.id)).toEqual(['a']);
  });

  it('keeps profiles when a device with an older app syncs', async () => {
    const s = await start();
    const token = await s.signIn('admin', ADMIN_PASSWORD);
    const parents = { id: 'p1', name: 'Parents', updatedAt: '2026-01-01T00:00:00.000Z' };
    await s.sync(token, { entries: [{ ...entry('a'), profileId: 'p1' }], profiles: [parents], deleted: {} });
    const state = await s.sync(token, { entries: [entry('a')], deleted: {} });
    expect(state.profiles).toEqual([parents]);
    expect(state.entries[0].profileId).toBe('p1');
  });

  it('does not lose changes sent at the same time', async () => {
    const s = await start();
    const token = await s.signIn('admin', ADMIN_PASSWORD);
    await Promise.all(Array.from({ length: 20 }, (_, i) => s.sync(token, { entries: [entry(`e${i}`)], deleted: {} })));
    expect((await s.sync(token, { entries: [], deleted: {} })).entries).toHaveLength(20);
  });

  it('rejects invalid data', async () => {
    const s = await start();
    const token = await s.signIn('admin', ADMIN_PASSWORD);
    const bad = await fetch(`${s.base}/api/sync`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: 'not json' });
    expect(bad.status).toBe(400);
    expect((await s.call('POST', '/api/sync', token, { nothing: true })).status).toBe(400);
    expect((await s.call('GET', '/api/sync', token)).status).toBe(404);
  });
});

describe('web', () => {
  it('answers CORS preflight requests', async () => {
    const { base } = await start();
    const res = await fetch(`${base}/api/accounts/x`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-headers')).toMatch(/Authorization/);
    expect(res.headers.get('access-control-allow-methods')).toMatch(/DELETE/);
  });

  it('serves the web app and nothing outside it', async () => {
    const { base } = await start();
    const index = await fetch(`${base}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toMatch(/text\/html/);
    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.headers.get('cache-control')).toMatch(/immutable/);
    expect(await rawGet(base, '/../secret.txt')).toBe(404);
    expect(await rawGet(base, '/%2e%2e/secret.txt')).toBe(404);
    expect(await rawGet(base, '/assets/%2e%2e%2f%2e%2e%2fsecret.txt')).toBe(404);
  });
});

describe('bank accounts', () => {
  it('needs a session, and an administrator for the setup', async () => {
    const s = await startWithAnna();
    const anna = await s.signIn('Anna', s.annaPassword);
    expect((await s.call('GET', '/api/bank')).status).toBe(401);
    expect((await s.call('GET', '/api/bank/transactions')).status).toBe(401);
    expect((await s.call('GET', '/api/bank', anna)).body).toEqual({ configured: false, refreshing: false, corrections: {}, connections: [] });
    expect((await s.call('PUT', '/api/bank/setup', anna, {})).status).toBe(403);
    expect((await s.call('DELETE', '/api/bank/setup', anna)).status).toBe(403);
    expect((await s.call('PUT', '/api/bank/setup', s.admin, {})).body).toEqual({ error: 'bank_key' });
    expect((await s.call('GET', '/api/bank/banks/DE', anna)).body).toEqual({ error: 'bank_not_set_up' });
    expect((await s.call('POST', '/api/bank/refresh', anna)).status).toBe(409);
  });

  it('answers people who come back from the bank with a page', async () => {
    const { base } = await start();
    const res = await fetch(`${base}/api/bank/callback?state=%3Cscript%3E&code=x`);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    const page = await res.text();
    expect(page).toContain('no longer valid');
    expect(page).not.toContain('<script');
  });
});
