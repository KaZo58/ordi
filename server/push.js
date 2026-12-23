// Web Push without dependencies: encrypts a message for one browser (RFC 8291, aes128gcm) and
// hands it to the push service of the browser maker, signed with the key of this server (VAPID,
// RFC 8292). The push service only sees encrypted data.

import { createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, createCipheriv, randomBytes, sign } from 'node:crypto';

const TIMEOUT_MS = 10_000;
const RECORD_SIZE = 4096;
/** How long the push service keeps a message for a browser that is not running. */
const TTL_SECONDS = 24 * 60 * 60;
/** Shown to push services as contact for problems. */
const CONTACT = 'https://github.com/KaZo58/ordi';

/** Push services of Chrome, Chromium, Firefox, Safari and Edge. Other addresses are never contacted. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^jmt\d+\.google\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function isPushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const fromBase64 = (text) => Buffer.from(text, 'base64url');

/** Whether these are a P-256 public key and a 16-byte secret, as browsers create them. */
export function areKeysValid(keys) {
  if (typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') return false;
  if (keys.p256dh.length > 100 || fromBase64(keys.auth).length !== 16) return false;
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    ecdh.computeSecret(fromBase64(keys.p256dh));
    return fromBase64(keys.p256dh).length === 65;
  } catch {
    return false;
  }
}

export function createVapidKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = privateKey.export({ format: 'jwk' });
  const publicKey = Buffer.concat([Buffer.from([4]), fromBase64(jwk.x), fromBase64(jwk.y)]).toString('base64url');
  return { publicKey, jwk };
}

/** `salt` and `privateKey` are only given in tests. */
export function encrypt(message, keys, { salt = randomBytes(16), privateKey } = {}) {
  const receiver = fromBase64(keys.p256dh);
  const ecdh = createECDH('prime256v1');
  if (privateKey) ecdh.setPrivateKey(privateKey);
  else ecdh.generateKeys();
  const sender = ecdh.getPublicKey();
  const derive = (secret, saltBytes, info, length) => Buffer.from(hkdfSync('sha256', secret, saltBytes, info, length));
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]);
  const secret = derive(ecdh.computeSecret(receiver), fromBase64(keys.auth), info, 32);
  const key = derive(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = derive(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // The byte 2 marks the last (and only) record.
  const body = Buffer.concat([cipher.update(Buffer.from(message)), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, size, Buffer.from([sender.length]), sender, body]);
}

export function vapidHeader(endpoint, vapid, now = Date.now()) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: CONTACT };
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode(claims)}`;
  const key = createPrivateKey({ key: vapid.jwk, format: 'jwk' });
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${unsigned}.${signature}, k=${vapid.publicKey}`;
}

/** Sends one message. @returns {Promise<'sent' | 'gone' | 'failed'>} 'gone': the browser has unsubscribed */
export async function sendPush({ endpoint, keys }, payload, vapid) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: vapidHeader(endpoint, vapid),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(TTL_SECONDS),
        Urgency: 'normal',
      },
      body: encrypt(JSON.stringify(payload), keys),
    });
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return 'gone';
    if (!response.ok) console.error(`[ordi] Push service ${new URL(endpoint).host} answered ${response.status}`);
    return response.ok ? 'sent' : 'failed';
  } catch (error) {
    console.error(`[ordi] Push service ${new URL(endpoint).host} not reached: ${error.message}`);
    return 'failed';
  }
}
