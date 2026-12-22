// Random passwords for accounts. Used by the server (new accounts, resets) and by the app
// ("Generate" when changing a password).

/** No characters that are easily confused, such as 0/O or 1/l/I. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GROUPS = 4;
const GROUP_LENGTH = 5;

/** Shortest password a person may choose. */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

/** For example "hK7pw-Zq3mT-x9RdB-uE4sn": 20 random characters, about 115 bits. */
export function generatePassword() {
  const chars = [];
  const byte = new Uint8Array(1);
  const limit = 256 - (256 % ALPHABET.length); // skip values that would favour some characters
  while (chars.length < GROUPS * GROUP_LENGTH) {
    globalThis.crypto.getRandomValues(byte);
    if (byte[0] < limit) chars.push(ALPHABET[byte[0] % ALPHABET.length]);
  }
  const groups = [];
  for (let i = 0; i < chars.length; i += GROUP_LENGTH) groups.push(chars.slice(i, i + GROUP_LENGTH).join(''));
  return groups.join('-');
}
