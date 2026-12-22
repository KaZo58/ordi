// Starts the Ordi sync server. Configuration through environment variables:
//
//   PORT         port to listen on (default 8080)
//   HOST         address to listen on (default 0.0.0.0)
//   DATA_DIR     folder for the data and the token (default ./data)
//   ORDI_TOKEN   access token; at least 16 characters. When it is not set,
//                a random token is created once and kept in DATA_DIR/token.txt.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrdiServer } from './app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';

mkdirSync(dataDir, { recursive: true });

let token = process.env.ORDI_TOKEN?.trim();
if (!token) {
  const tokenFile = join(dataDir, 'token.txt');
  if (existsSync(tokenFile)) {
    token = readFileSync(tokenFile, 'utf8').trim();
  } else {
    token = randomBytes(24).toString('base64url');
    writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
    console.log(`[ordi] New access token created: ${token}`);
    console.log(`[ordi] It is stored in ${tokenFile}. Enter it in the app under Settings > Sync.`);
  }
}
if (token.length < 16) {
  console.error('[ordi] The access token must be at least 16 characters long.');
  process.exit(1);
}

const distDir = join(root, 'dist');
const staticDir = existsSync(join(distDir, 'index.html')) ? distDir : null;

const server = createOrdiServer({ dataDir, token, staticDir, version });
server.listen(port, host, () => {
  console.log(`[ordi] Sync server ${version} listening on http://${host}:${port}`);
  console.log(`[ordi] Data folder: ${dataDir}`);
  console.log(staticDir ? '[ordi] Serving the web app from dist/' : '[ordi] dist/ not found: serving the sync API only');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
