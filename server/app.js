// The Ordi sync server: stores the entries of its accounts and serves the web app.
// It has no dependencies besides Node.js itself. See README.md, "Sync".
//
//   POST   /api/login                       name and password in, session key out
//   GET    /api/status                      check the session, who am I
//   POST   /api/sync                        send this device's data, receive the merged data
//   POST   /api/logout
//   POST   /api/account/password            change the own password
//   GET    /api/push                      reminders in the browser: public key of this server,
//   PUT    /api/push                      add or update a browser, remove it, send a test
//   DELETE /api/push
//   POST   /api/push/test
//   GET    /api/accounts                    administrators: list, create, reset, delete
//   POST   /api/accounts
//   POST   /api/accounts/<id>/reset-password
//   DELETE /api/accounts/<id>
//   GET    /…                               the web app (from dist/), if it has been built

import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { mergeState } from '../shared/merge.js';
import { MAX_PASSWORD_LENGTH } from '../shared/password.js';
import { AccountError, publicAccount, sha256 } from './accounts.js';
import { createAttempts } from './attempts.js';
import { writeJson } from './files.js';

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const SMALL_BODY_BYTES = 10 * 1024;
const MAX_ENTRIES = 5000;
const MAX_PROFILES = 100;
const MAX_TOMBSTONES = 20000;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

/** Minimal shape check. The app validates every field when it receives the data. */
function cleanState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) return null;
  const usable = (list, max) =>
    list
      .filter(
        (e) =>
          e && typeof e === 'object' && !Array.isArray(e) &&
          typeof e.id === 'string' && e.id.length > 0 && e.id.length <= 64 && e.id !== '__proto__' &&
          typeof e.updatedAt === 'string' && e.updatedAt.length <= 40,
      )
      .slice(0, max);
  const entries = usable(raw.entries, MAX_ENTRIES);
  const profiles = Array.isArray(raw.profiles) ? usable(raw.profiles, MAX_PROFILES) : [];
  const deleted = {};
  if (raw.deleted && typeof raw.deleted === 'object' && !Array.isArray(raw.deleted)) {
    let count = 0;
    for (const [id, at] of Object.entries(raw.deleted)) {
      if (count >= MAX_TOMBSTONES) break;
      if (id && id.length <= 64 && id !== '__proto__' && typeof at === 'string' && at.length <= 40) {
        deleted[id] = at;
        count += 1;
      }
    }
  }
  return { entries, profiles, deleted };
}

function readBody(req, limit) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/**
 * @param {object} options
 * @param {ReturnType<typeof import('./accounts.js').createAccounts>} options.accounts  already set up
 * @param {ReturnType<typeof import('./reminders.js').createReminders>} options.reminders
 * @param {string | null} [options.staticDir]  built web app to serve (dist/)
 * @param {string} [options.version]
 * @param {number} [options.failureDelayMs]  pause before answering a wrong password or session
 */
export function createOrdiServer({ accounts, reminders, staticDir = null, version = '', failureDelayMs = 500 }) {
  const webRoot = staticDir ? resolve(staticDir) : null;
  const attempts = createAttempts();

  async function load(file) {
    try {
      return cleanState(JSON.parse(await readFile(file, 'utf8'))) ?? { entries: [], profiles: [], deleted: {} };
    } catch (error) {
      if (error.code === 'ENOENT') return { entries: [], profiles: [], deleted: {} };
      throw error;
    }
  }

  // Changes to the same account run one after another.
  const queues = new Map();
  function exclusive(id, task) {
    const run = (queues.get(id) ?? Promise.resolve()).then(task);
    const settled = run.catch(() => {}).finally(() => {
      if (queues.get(id) === settled) queues.delete(id);
    });
    queues.set(id, settled);
    return run;
  }

  /** Slows down guessing. */
  const pause = () => new Promise((r) => setTimeout(r, failureDelayMs));

  async function readJson(req, limit) {
    let body;
    try {
      body = JSON.parse(await readBody(req, limit));
    } catch (error) {
      throw new AccountError(error.status ?? 400, error.status === 413 ? 'too_large' : 'invalid');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AccountError(400, 'invalid');
    return body;
  }

  async function signIn(req, res) {
    const body = await readJson(req, SMALL_BODY_BYTES);
    if (typeof body.name !== 'string' || typeof body.password !== 'string' || body.password.length > MAX_PASSWORD_LENGTH) {
      throw new AccountError(400, 'invalid');
    }
    const result = await attempts.run(body.name, () => accounts.signIn(body.name, body.password));
    if (!result) {
      await pause();
      throw new AccountError(401, 'wrong_login');
    }
    sendJson(res, 200, { app: 'ordi', version, ...result });
  }

  async function handleApi(req, res, path) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    const route = `${req.method} ${path}`;
    if (route === 'POST /api/login') return signIn(req, res);

    const key = /^Bearer (.{1,300})$/.exec(req.headers.authorization ?? '')?.[1];
    const account = key ? await accounts.bySession(key) : null;
    if (!account) {
      await pause();
      throw new AccountError(401, 'unauthorized');
    }

    if (route === 'GET /api/status') {
      return sendJson(res, 200, { app: 'ordi', version, account: publicAccount(account) });
    }

    if (route === 'POST /api/sync') {
      const incoming = cleanState(await readJson(req, MAX_BODY_BYTES));
      if (!incoming) throw new AccountError(400, 'invalid');
      const file = accounts.dataFile(account.id);
      const merged = await exclusive(account.id, async () => {
        const result = mergeState(await load(file), incoming);
        // The account may have been deleted while this request was waiting.
        if (!(await accounts.bySession(key))) throw new AccountError(401, 'unauthorized');
        await writeJson(file, { format: 'ordi-server', version: 2, ...result });
        return result;
      });
      return sendJson(res, 200, merged);
    }

    if (route === 'POST /api/logout') {
      await accounts.signOut(key);
      return sendJson(res, 200, { ok: true });
    }

    if (route === 'POST /api/account/password') {
      const body = await readJson(req, SMALL_BODY_BYTES);
      if (typeof body.current !== 'string' || body.current.length > MAX_PASSWORD_LENGTH) throw new AccountError(400, 'invalid');
      const ok = await attempts.run(account.name, () =>
        accounts.changePassword(account.id, body.current, body.next, { key, signOutOthers: body.signOutOthers === true }),
      );
      if (!ok) {
        await pause();
        throw new AccountError(403, 'wrong_password');
      }
      return sendJson(res, 200, { ok: true });
    }

    if (route === 'GET /api/push') return sendJson(res, 200, { publicKey: await reminders.publicKey() });
    if (path === '/api/push' || route === 'POST /api/push/test') {
      if (req.method === 'PUT') await reminders.subscribe(await readJson(req, SMALL_BODY_BYTES), account, sha256(key));
      else if (req.method === 'DELETE') await reminders.unsubscribe((await readJson(req, SMALL_BODY_BYTES)).endpoint, account);
      else if (req.method === 'POST' && path !== '/api/push') await reminders.test((await readJson(req, SMALL_BODY_BYTES)).endpoint, account);
      else throw new AccountError(404, 'not_found');
      return sendJson(res, 200, { ok: true });
    }

    // Everything below is for administrators.
    const match = /^\/api\/accounts(?:\/([\w-]{1,64})(\/reset-password)?)?$/.exec(path);
    if (match) {
      if (!account.admin) throw new AccountError(403, 'forbidden');
      const [, id, reset] = match;
      if (!id && req.method === 'GET') return sendJson(res, 200, { accounts: await accounts.list() });
      if (!id && req.method === 'POST') {
        return sendJson(res, 201, await accounts.create((await readJson(req, SMALL_BODY_BYTES)).name));
      }
      if (id && reset && req.method === 'POST') return sendJson(res, 200, await accounts.resetPassword(id));
      if (id && !reset && req.method === 'DELETE') {
        await exclusive(id, () => accounts.remove(id));
        return sendJson(res, 200, { ok: true });
      }
    }

    throw new AccountError(404, 'not_found');
  }

  async function handleStatic(req, res, path) {
    if (!webRoot) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ordi sync server is running. Build the web app (npm run build) to serve it here too.');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const relative = path.endsWith('/') ? `${path}index.html` : path;
    const file = resolve(webRoot, `.${relative}`);
    if (!file.startsWith(webRoot + sep)) {
      res.writeHead(404);
      res.end();
      return;
    }
    let info;
    try {
      info = await stat(file);
    } catch {
      info = null;
    }
    if (!info?.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const isAsset = relative.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  }

  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      let path;
      try {
        path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      if (path.startsWith('/api/')) await handleApi(req, res, path);
      else await handleStatic(req, res, path);
    } catch (error) {
      if (error instanceof AccountError && !res.headersSent) {
        sendJson(res, error.status, { error: error.code });
        return;
      }
      console.error('[ordi]', error);
      if (!res.headersSent) sendJson(res, 500, { error: 'server_error' });
      else res.end();
    }
  });
}
