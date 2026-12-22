// The Ordi sync server: stores one person's entries and serves the web app.
// It has no dependencies besides Node.js itself. See README.md, "Sync".
//
//   GET  /api/status   check the address and the access token
//   POST /api/sync     send this device's data, receive the merged data
//   GET  /…            the web app (from dist/), if it has been built

import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { mergeState } from '../shared/merge.js';

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 5000;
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

function sameSecret(given, expected) {
  // Hashing first gives equal lengths, so the comparison takes constant time.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Minimal shape check. The app validates every field when it receives the data. */
function cleanState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) return null;
  const entries = raw.entries
    .filter(
      (e) =>
        e && typeof e === 'object' && !Array.isArray(e) &&
        typeof e.id === 'string' && e.id.length > 0 && e.id.length <= 64 &&
        typeof e.updatedAt === 'string' && e.updatedAt.length <= 40,
    )
    .slice(0, MAX_ENTRIES);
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
  return { entries, deleted };
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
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
 * @param {string} options.dataDir     folder for the data file
 * @param {string} options.token       access token the apps must send
 * @param {string | null} [options.staticDir]  built web app to serve (dist/)
 * @param {string} [options.version]
 * @param {number} [options.failureDelayMs]  pause before answering a wrong token
 */
export function createOrdiServer({ dataDir, token, staticDir = null, version = '', failureDelayMs = 500 }) {
  const dataFile = join(dataDir, 'ordi-data.json');
  const webRoot = staticDir ? resolve(staticDir) : null;

  async function load() {
    try {
      return cleanState(JSON.parse(await readFile(dataFile, 'utf8'))) ?? { entries: [], deleted: {} };
    } catch (error) {
      if (error.code === 'ENOENT') return { entries: [], deleted: {} };
      throw error;
    }
  }

  async function save(state) {
    await mkdir(dataDir, { recursive: true });
    // Write to a temporary file first so a crash never leaves a half-written file.
    const temp = `${dataFile}.tmp`;
    await writeFile(temp, JSON.stringify({ format: 'ordi-server', version: 1, ...state }));
    await rename(temp, dataFile);
  }

  // Requests that change the data run one after another.
  let queue = Promise.resolve();
  function exclusive(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

  async function handleApi(req, res, path) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    if (!match || !sameSecret(match[1], token)) {
      // Slows down guessing; a long random token is the real protection.
      await new Promise((r) => setTimeout(r, failureDelayMs));
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }

    if (path === '/api/status' && req.method === 'GET') {
      sendJson(res, 200, { app: 'ordi', version });
      return;
    }

    if (path === '/api/sync' && req.method === 'POST') {
      let incoming;
      try {
        incoming = cleanState(JSON.parse(await readBody(req)));
      } catch (error) {
        sendJson(res, error.status ?? 400, { error: error.status === 413 ? 'too_large' : 'invalid' });
        return;
      }
      if (!incoming) {
        sendJson(res, 400, { error: 'invalid' });
        return;
      }
      const merged = await exclusive(async () => {
        const result = mergeState(await load(), incoming);
        await save(result);
        return result;
      });
      sendJson(res, 200, merged);
      return;
    }

    sendJson(res, 404, { error: 'not_found' });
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
      console.error('[ordi]', error);
      if (!res.headersSent) sendJson(res, 500, { error: 'server_error' });
      else res.end();
    }
  });
}
