import { describe, expect, it } from 'vitest';
import { RELEASES_PAGE, availableUpdate, isCheckDue, isNewer, readRelease } from './update';

const APK = 'https://github.com/KaZo58/ordi/releases/download/v0.6.0/ordi-0.6.0.apk';

describe('update check', () => {
  it('compares versions by number, not as text', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('v1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('0.5.1', '0.5.0')).toBe(true);
    expect(isNewer('0.5.0', '0.5.0')).toBe(false);
    expect(isNewer('0.4.9', '0.5.0')).toBe(false);
    expect(isNewer('0.6.0-beta', '0.5.0')).toBe(false);
  });

  it('finds the APK of a release', () => {
    const assets = [{ browser_download_url: `${APK}.sha256` }, null, { browser_download_url: APK }];
    expect(readRelease({ tag_name: 'v0.6.0', assets })).toEqual({ version: '0.6.0', url: APK });
  });

  it('falls back to the release page without a trustworthy APK', () => {
    const elsewhere = [{ browser_download_url: 'https://example.com/ordi-0.6.0.apk' }];
    expect(readRelease({ tag_name: 'v0.6.0', assets: elsewhere })).toEqual({ version: '0.6.0', url: RELEASES_PAGE });
    expect(readRelease({ tag_name: 'v0.6.0' })?.url).toBe(RELEASES_PAGE);
    for (const raw of [null, 'text', {}, { tag_name: 'latest' }]) expect(readRelease(raw)).toBeNull();
  });

  it('offers newer releases only', () => {
    const state = { latest: { version: '0.6.0', url: APK } };
    expect(availableUpdate(state, '0.5.0')).toEqual(state.latest);
    expect(availableUpdate(state, '0.6.0')).toBeNull();
    expect(availableUpdate({}, '0.5.0')).toBeNull();
  });

  it('is due once a day', () => {
    const day = 24 * 60 * 60_000;
    expect(isCheckDue({}, day)).toBe(true);
    expect(isCheckDue({ checkedAt: day }, 2 * day - 1)).toBe(false);
    expect(isCheckDue({ checkedAt: day }, 2 * day)).toBe(true);
    expect(isCheckDue({ checkedAt: 3 * day }, day)).toBe(true);
  });
});
