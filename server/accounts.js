// Accounts and sign-ins of the Ordi server, kept in DATA_DIR/accounts.json.
//
// Passwords are stored as scrypt hashes, session keys as SHA-256 hashes: neither can be read back
// from the file. A session has no end date. It stays valid until the person signs out, the
// password is reset or the account is deleted.

import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, generatePassword } from '../shared/password.js';
import { writeJson } from './files.js';

const scryptAsync = promisify(scrypt);
const NAME_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N} ._@-]{0,38}[\p{L}\p{N}])?$/u;
const MAX_ACCOUNTS = 200;
/** The oldest sign-ins of an account are dropped beyond this number. */
const MAX_SESSIONS_PER_ACCOUNT = 100;

/** An expected failure; `code` is sent to the app. */
export class AccountError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const sameName = (a, b) => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en');

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await scryptAsync(password.normalize('NFC'), salt, 32);
  return { salt, hash: hash.toString('hex') };
}

export function cleanName(raw) {
  const name = typeof raw === 'string' ? raw.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  if (!NAME_PATTERN.test(name)) throw new AccountError(400, 'invalid_name');
  return name;
}

export const publicAccount = ({ id, name, admin, createdAt }) => ({ id, name, admin, createdAt });

export function createAccounts(dataDir) {
  const file = join(dataDir, 'accounts.json');
  let cache = null;
  let cacheStamp = '';
  /** Compared against when the account does not exist, so the answer takes equally long. */
  const nobody = hashPassword(randomBytes(16).toString('hex'));

  /** Current content. Read again when the file changed, for example by `reset-password`. */
  async function read() {
    const info = await stat(file);
    const stamp = `${info.mtimeMs}-${info.size}-${info.ino}`;
    if (!cache || stamp !== cacheStamp) {
      const raw = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(raw.accounts) || !Array.isArray(raw.sessions)) throw new Error('accounts.json is damaged');
      cache = { accounts: raw.accounts, sessions: raw.sessions };
      cacheStamp = stamp;
    }
    return cache;
  }

  async function write(next) {
    await writeJson(file, { format: 'ordi-accounts', version: 1, ...next });
    cache = null;
  }

  // Changes run one after another.
  let queue = Promise.resolve();
  function change(task) {
    const run = queue.then(async () => {
      const { next, result } = await task(await read());
      if (next) await write(next);
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  const find = (data, id) => {
    const account = data.accounts.find((a) => a.id === id);
    if (!account) throw new AccountError(404, 'no_account');
    return account;
  };

  /** Where the entries of an account are stored. Ids are made by the server, never by a client. */
  const dataFile = (id) => join(dataDir, 'accounts', `${id}.json`);

  async function matches(account, password) {
    const expected = account ?? (await nobody);
    const { hash } = await hashPassword(password, expected.salt);
    return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expected.hash, 'hex')) && Boolean(account);
  }

  /** The token file of an older version holds the first password. It goes once that is replaced. */
  const dropOldToken = (account) => (account.admin ? rm(join(dataDir, 'token.txt'), { force: true }) : undefined);

  const withPassword = (data, id, secret) => data.accounts.map((a) => (a.id === id ? { ...a, ...secret } : a));

  return {
    dataFile,

    /**
     * First start: creates the administrator. An installation from before version 0.4 is taken
     * over: its access token becomes the password, devices using it stay signed in, and its data
     * goes to the administrator.
     * @returns {Promise<{ name: string, password: string | null, upgraded: boolean } | null>}
     *   null when accounts exist already; `password` only when it was generated just now
     */
    async setUp({ name = 'admin', password = null, legacyToken = null } = {}) {
      await mkdir(join(dataDir, 'accounts'), { recursive: true });
      try {
        await stat(file);
        return null;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const chosen = password ?? legacyToken;
      const secret = chosen ?? generatePassword();
      const id = randomUUID();
      const now = new Date().toISOString();
      const oldData = join(dataDir, 'ordi-data.json');
      let hasOldData = true;
      try {
        await copyFile(oldData, dataFile(id));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        hasOldData = false;
      }
      await write({
        accounts: [{ id, name: cleanName(name), admin: true, createdAt: now, ...(await hashPassword(secret)) }],
        sessions: legacyToken ? [{ key: sha256(legacyToken), account: id, createdAt: now }] : [],
      });
      if (hasOldData) await rename(oldData, join(dataDir, 'ordi-data.before-accounts.json'));
      return { name: cleanName(name), password: chosen ? null : secret, upgraded: Boolean(legacyToken) };
    },

    /** The account a session key belongs to, or null. */
    bySession(key) {
      return this.bySessionHash(sha256(key));
    },

    async bySessionHash(hash) {
      const data = await read();
      const session = data.sessions.find((s) => s.key === hash);
      return (session && data.accounts.find((a) => a.id === session.account)) || null;
    },

    /** @returns {Promise<{ token: string, account: object } | null>} null when name or password is wrong */
    async signIn(name, password) {
      const { accounts } = await read();
      const account = accounts.find((a) => sameName(a.name, name.normalize('NFC').trim()));
      if (!(await matches(account, password.trim()))) return null;
      const token = randomBytes(32).toString('base64url');
      return change((data) => {
        // Checked again: a reset or removal may have happened in between.
        const current = data.accounts.find((a) => a.id === account.id);
        if (!current || current.hash !== account.hash) return { result: null };
        const own = data.sessions.filter((s) => s.account === account.id).slice(-(MAX_SESSIONS_PER_ACCOUNT - 1));
        const others = data.sessions.filter((s) => s.account !== account.id);
        const session = { key: sha256(token), account: account.id, createdAt: new Date().toISOString() };
        return { next: { ...data, sessions: [...others, ...own, session] }, result: { token, account: publicAccount(current) } };
      });
    },

    signOut(key) {
      const hash = sha256(key);
      return change((data) => ({ next: { ...data, sessions: data.sessions.filter((s) => s.key !== hash) } }));
    },

    /** Returns false when the current password is wrong. */
    async changePassword(id, current, next, { key, signOutOthers = false }) {
      const password = typeof next === 'string' ? next.trim() : '';
      if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        throw new AccountError(400, 'weak_password');
      }
      if (!(await matches(find(await read(), id), current.trim()))) return false;
      const secret = await hashPassword(password);
      const own = sha256(key);
      return change(async (data) => {
        await dropOldToken(find(data, id));
        return {
          next: {
            accounts: withPassword(data, id, secret),
            sessions: signOutOthers ? data.sessions.filter((s) => s.account !== id || s.key === own) : data.sessions,
          },
          result: true,
        };
      });
    },

    async list() {
      return (await read()).accounts.map(publicAccount);
    },

    /** New accounts always get a random password; it is returned once and never stored in clear. */
    async create(rawName) {
      const name = cleanName(rawName);
      const password = generatePassword();
      const secret = await hashPassword(password);
      return change((data) => {
        if (data.accounts.some((a) => sameName(a.name, name))) throw new AccountError(409, 'name_taken');
        if (data.accounts.length >= MAX_ACCOUNTS) throw new AccountError(409, 'too_many_accounts');
        const account = { id: randomUUID(), name, admin: false, createdAt: new Date().toISOString(), ...secret };
        return { next: { ...data, accounts: [...data.accounts, account] }, result: { account: publicAccount(account), password } };
      });
    },

    /** Gives an account a new random password and signs out all its devices. */
    async resetPassword(id) {
      const password = generatePassword();
      const secret = await hashPassword(password);
      return change(async (data) => {
        await dropOldToken(find(data, id));
        return {
          next: { accounts: withPassword(data, id, secret), sessions: data.sessions.filter((s) => s.account !== id) },
          result: { password },
        };
      });
    },

    /** Deletes an account with all its data. The administrator cannot be deleted. */
    async remove(id) {
      await change((data) => {
        if (find(data, id).admin) throw new AccountError(403, 'forbidden');
        return {
          next: {
            accounts: data.accounts.filter((a) => a.id !== id),
            sessions: data.sessions.filter((s) => s.account !== id),
          },
        };
      });
      await rm(dataFile(id), { force: true });
    },
  };
}
