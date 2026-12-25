// Starts the Ordi sync server. Configuration through environment variables:
//
//   PORT                  port to listen on (default 8080)
//   HOST                  address to listen on (default 0.0.0.0)
//   DATA_DIR              folder for accounts and data (default ./data)
//   ORDI_ADMIN            name of the first account (default admin)       } only used on the very
//   ORDI_ADMIN_PASSWORD   its password; generated and logged when not set } first start
//
//   node server/index.js reset-password [name]    gives an account a new random password

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_PASSWORD_LENGTH } from '../shared/password.js';
import { createAccounts } from './accounts.js';
import { createOrdiServer } from './app.js';
import { createBank } from './bank.js';
import { createReminders } from './reminders.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';

mkdirSync(dataDir, { recursive: true });
const accounts = createAccounts(dataDir);

function fail(message) {
  console.error(`[ordi] ${message}`);
  process.exit(1);
}

if (process.argv[2] === 'reset-password') {
  if (!existsSync(join(dataDir, 'accounts.json'))) fail(`No accounts found in ${dataDir}.`);
  const list = await accounts.list();
  const wanted = process.argv[3]?.trim().toLowerCase();
  const account = wanted ? list.find((a) => a.name.toLowerCase() === wanted) : list.find((a) => a.admin);
  if (!account) fail(`There is no account named "${process.argv[3]}". Accounts: ${list.map((a) => a.name).join(', ')}`);
  const { password } = await accounts.resetPassword(account.id);
  console.log(`[ordi] New password for "${account.name}": ${password}`);
  console.log('[ordi] All devices of this account have been signed out.');
  process.exit(0);
}

// Before version 0.4 there was one access token instead of accounts.
const tokenFile = join(dataDir, 'token.txt');
const legacyToken = process.env.ORDI_TOKEN?.trim() || (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '') || null;
const adminPassword = process.env.ORDI_ADMIN_PASSWORD?.trim() || null;
if (adminPassword && adminPassword.length < MIN_PASSWORD_LENGTH) {
  fail(`ORDI_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
}

const created = await accounts.setUp({
  name: process.env.ORDI_ADMIN?.trim() || 'admin',
  password: adminPassword,
  legacyToken,
});
if (created?.password) {
  console.log(`[ordi] Account created. Name: ${created.name}   Password: ${created.password}`);
  console.log('[ordi] Sign in with it in the app under Settings > Account and sync. It is not shown again.');
} else if (created?.upgraded) {
  console.log(`[ordi] Your data now belongs to the account "${created.name}".`);
  console.log(
    adminPassword
      ? '[ordi] Its password is the one in ORDI_ADMIN_PASSWORD.'
      : '[ordi] Its password is your previous access token. Please change it in the app under Settings > Account and sync.',
  );
  console.log('[ordi] Devices that are already connected stay signed in.');
}

const distDir = join(root, 'dist');
const staticDir = existsSync(join(distDir, 'index.html')) ? distDir : null;

const reminders = createReminders({ dataDir, accounts });
const bank = createBank({ dataDir, accounts });
const server = createOrdiServer({ accounts, reminders, bank, staticDir, version });
server.listen(port, host, () => {
  console.log(`[ordi] Sync server ${version} listening on http://${host}:${port}`);
  console.log(`[ordi] Data folder: ${dataDir}`);
  console.log(staticDir ? '[ordi] Serving the web app from dist/' : '[ordi] dist/ not found: serving the sync API only');
});

const CHECK_REMINDERS_MS = 5 * 60_000;
const checkReminders = () => reminders.check().catch((error) => console.error('[ordi] Reminders:', error));
setInterval(checkReminders, CHECK_REMINDERS_MS).unref();
void checkReminders();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
