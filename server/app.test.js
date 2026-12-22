import { request } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrdiServer } from './app.js';

const TOKEN = 'test-token-0123456789';
const AUTH = { Authorization: `Bearer ${TOKEN}` };

let dir;
let base;
const servers = [];

async function start() {
  const server = createOrdiServer({
    dataDir: join(dir, 'data'),
    token: TOKEN,
    staticDir: join(dir, 'web'),
    version: 'test',
    failureDelayMs: 0,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ordi-server-'));
  mkdirSync(join(dir, 'web', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'web', 'index.html'), '<!doctype html><title>Ordi</title>');
  writeFileSync(join(dir, 'web', 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'secret.txt'), 'secret');
  base = await start();
});

afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  rmSync(dir, { recursive: true, force: true });
});

const entry = (id, updatedAt, name = id) => ({ id, updatedAt, name, category: 'contract' });

function sync(body, url = base, headers = AUTH) {
  return fetch(`${url}/api/sync`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Raw request, so the path is sent exactly as written. */
function rawGet(path) {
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

describe('sync server', () => {
  it('requires the access token', async () => {
    expect((await fetch(`${base}/api/status`)).status).toBe(401);
    expect((await fetch(`${base}/api/status`, { headers: { Authorization: 'Bearer wrong-token-000000' } })).status).toBe(401);
    expect((await sync({ entries: [], deleted: {} }, base, {})).status).toBe(401);
    const ok = await fetch(`${base}/api/status`, { headers: AUTH });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ app: 'ordi', version: 'test' });
  });

  it('answers CORS preflight requests', async () => {
    const res = await fetch(`${base}/api/sync`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-headers')).toMatch(/Authorization/);
  });

  it('merges two devices, including edits and deletions', async () => {
    // Phone and website each have their own entry.
    await sync({ entries: [entry('a', '2026-01-01T00:00:00.000Z')], deleted: {} });
    let web = await (await sync({ entries: [entry('b', '2026-01-01T00:00:00.000Z')], deleted: {} })).json();
    expect(web.entries.map((e) => e.id).sort()).toEqual(['a', 'b']);

    // The phone edits "a"; an older copy from the website does not overwrite it.
    await sync({ entries: [entry('a', '2026-02-01T00:00:00.000Z', 'edited')], deleted: {} });
    web = await (await sync({ entries: web.entries, deleted: {} })).json();
    expect(web.entries.find((e) => e.id === 'a').name).toBe('edited');

    // The website deletes "b"; the phone still has it and learns about the deletion.
    await sync({ entries: [entry('a', '2026-02-01T00:00:00.000Z', 'edited')], deleted: { b: '2026-03-01T00:00:00.000Z' } });
    const phone = await (await sync({ entries: [entry('b', '2026-01-01T00:00:00.000Z')], deleted: {} })).json();
    expect(phone.entries.map((e) => e.id)).toEqual(['a']);
    expect(phone.deleted).toEqual({ b: '2026-03-01T00:00:00.000Z' });
  });

  it('keeps the data on disk', async () => {
    const second = await start();
    const res = await (await sync({ entries: [], deleted: {} }, second)).json();
    expect(res.entries.map((e) => e.id)).toEqual(['a']);
  });

  it('rejects invalid data', async () => {
    const bad = await fetch(`${base}/api/sync`, { method: 'POST', headers: AUTH, body: 'not json' });
    expect(bad.status).toBe(400);
    expect((await sync({ nothing: true })).status).toBe(400);
    expect((await fetch(`${base}/api/sync`, { headers: AUTH })).status).toBe(404);
  });

  it('serves the web app and nothing outside it', async () => {
    const index = await fetch(`${base}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toMatch(/text\/html/);
    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.headers.get('cache-control')).toMatch(/immutable/);
    expect(await rawGet('/../secret.txt')).toBe(404);
    expect(await rawGet('/%2e%2e/secret.txt')).toBe(404);
    expect(await rawGet('/assets/%2e%2e%2f%2e%2e%2fsecret.txt')).toBe(404);
  });
});
