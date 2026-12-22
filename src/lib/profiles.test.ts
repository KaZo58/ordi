import { describe, expect, it } from 'vitest';
import { generatePassword } from '../../shared/password.js';
import { mergeState } from '../../shared/merge.js';
import { ALL_PROFILES, DEFAULT_PROFILE, type Entry, type Profile } from '../types';
import { entriesOf, profileOptions, resolveProfile } from './profiles';

const profile = (id: string, name: string): Profile => ({ id, name, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
const entry = (id: string, profileId?: string) => ({ id, profileId, updatedAt: '2026-01-01' }) as Entry;

describe('profiles', () => {
  const options = profileOptions([profile('2', 'Parents'), profile('1', 'Holiday home')], 'My entries');
  const entries = [entry('a'), entry('b', '2'), entry('c', 'gone')];
  const ids = (chosen: string) => entriesOf(entries, chosen, options).map((e) => e.id);

  it('lists the default profile first, under its own name if it has one', () => {
    expect(options.map((o) => o.name)).toEqual(['My entries', 'Holiday home', 'Parents']);
    expect(profileOptions([profile(DEFAULT_PROFILE, 'Me')], 'My entries')).toEqual([{ id: DEFAULT_PROFILE, name: 'Me' }]);
  });

  it('shows entries of a profile that no longer exists in the default profile', () => {
    expect(ids(DEFAULT_PROFILE)).toEqual(['a', 'c']);
    expect(ids('2')).toEqual(['b']);
    expect(ids(ALL_PROFILES)).toEqual(['a', 'b', 'c']);
  });

  it('falls back to the default profile when the chosen one is gone', () => {
    expect(resolveProfile('gone', options)).toBe(DEFAULT_PROFILE);
    expect(resolveProfile(ALL_PROFILES, options)).toBe(ALL_PROFILES);
    expect(resolveProfile(ALL_PROFILES, options.slice(0, 1))).toBe(DEFAULT_PROFILE);
  });

  it('syncs renames and deletions', () => {
    const a = { entries: [], profiles: [profile('1', 'Old'), profile('2', 'Parents')], deleted: {} };
    const b = { entries: [], profiles: [{ ...profile('1', 'New'), updatedAt: '2026-01-02' }], deleted: { '2': '2026-01-03' } };
    expect(mergeState(a, b).profiles.map((p) => p.name)).toEqual(['New']);
    expect(mergeState(b, a).profiles.map((p) => p.name)).toEqual(['New']);
  });
});

describe('generatePassword', () => {
  it('makes long, different, easy to type passwords', () => {
    const made = new Set(Array.from({ length: 200 }, generatePassword));
    expect(made.size).toBe(200);
    for (const password of made) expect(password).toMatch(/^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/i);
  });
});
