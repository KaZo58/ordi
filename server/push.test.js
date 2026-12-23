import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { areKeysValid, createVapidKeys, encrypt, isPushEndpoint, vapidHeader } from './push.js';

const bytes = (text) => Buffer.from(text, 'base64url');

describe('web push', () => {
  it('encrypts like the example in RFC 8291, appendix A', () => {
    const keys = {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    };
    const result = encrypt('When I grow up, I want to be a watermelon', keys, {
      salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
      privateKey: bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
    });
    expect(result.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('can be read by the browser it is meant for', () => {
    const browser = createECDH('prime256v1');
    browser.generateKeys();
    const auth = Buffer.alloc(16, 7);
    const keys = { p256dh: browser.getPublicKey('base64url'), auth: auth.toString('base64url') };
    const sent = encrypt('{"title":"Jörg"}', keys);

    const salt = sent.subarray(0, 16);
    const sender = sent.subarray(21, 21 + 65);
    const derive = (secret, saltBytes, info, size) => Buffer.from(hkdfSync('sha256', secret, saltBytes, info, size));
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), sender]);
    const secret = derive(browser.computeSecret(sender), auth, info, 32);
    const cipher = createDecipheriv(
      'aes-128-gcm',
      derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16),
      derive(secret, salt, 'Content-Encoding: nonce\0', 12),
    );
    cipher.setAuthTag(sent.subarray(-16));
    const text = Buffer.concat([cipher.update(sent.subarray(86, -16)), cipher.final()]);
    expect(text.at(-1)).toBe(2);
    expect(text.subarray(0, -1).toString()).toBe('{"title":"Jörg"}');
  });

  it('signs messages with the key of the server', () => {
    const vapid = createVapidKeys();
    expect(bytes(vapid.publicKey)).toHaveLength(65);
    const now = Date.UTC(2027, 0, 1);
    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(vapidHeader('https://fcm.googleapis.com/fcm/send/abc', vapid, now));
    expect(key).toBe(vapid.publicKey);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(bytes(claims))).toMatchObject({ aud: 'https://fcm.googleapis.com', exp: now / 1000 + 43200 });
    const { d: _private, ...publicJwk } = vapid.jwk;
    const publicKey = createPublicKey({ key: publicJwk, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, bytes(signature))).toBe(true);
  });

  it('only contacts the push services of browsers', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://jmt17.google.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
      expect(isPushEndpoint(ok)).toBe(true);
    }
    for (const bad of [
      'http://fcm.googleapis.com/x', 'https://192.168.1.1/x', 'https://fcm.googleapis.com.example.com/x', 'https://fcm.googleapis.com:8443/x',
      'https://evil-push.apple.com.test/', 'https://user@fcm.googleapis.com/x', 'file:///etc/passwd', '', null, 5,
    ]) {
      expect(isPushEndpoint(bad)).toBe(false);
    }
    expect(areKeysValid({ p256dh: 'AAAA', auth: 'BTBZMqHH6r4Tts7J_aSIgg' })).toBe(false);
    expect(areKeysValid(undefined)).toBe(false);
  });
});
