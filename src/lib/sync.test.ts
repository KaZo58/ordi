import { describe, expect, it } from 'vitest';
import { mergeState } from '../../shared/merge.js';
import { normalizeUrl } from './sync';

const e = (id: string, updatedAt: string, name = id) => ({ id, updatedAt, name });

describe('mergeState', () => {
  it('keeps the newest version of each entry', () => {
    const a = { entries: [e('1', '2026-01-02', 'new'), e('2', '2026-01-01')], deleted: {} };
    const b = { entries: [e('1', '2026-01-01', 'old'), e('3', '2026-01-01')], deleted: {} };
    const merged = mergeState(a, b);
    expect(merged.entries.map((x) => x.id).sort()).toEqual(['1', '2', '3']);
    expect(merged.entries.find((x) => x.id === '1')?.name).toBe('new');
    expect(mergeState(b, a).entries.find((x) => x.id === '1')?.name).toBe('new');
  });

  it('applies deletions that are newer than the entry', () => {
    const merged = mergeState({ entries: [e('1', '2026-01-01')], deleted: {} }, { entries: [], deleted: { '1': '2026-01-05' } });
    expect(merged.entries).toEqual([]);
    expect(merged.deleted).toEqual({ '1': '2026-01-05' });
  });

  it('keeps an entry edited after it was deleted elsewhere', () => {
    const merged = mergeState({ entries: [e('1', '2026-01-09')], deleted: {} }, { entries: [], deleted: { '1': '2026-01-05' } });
    expect(merged.entries.map((x) => x.id)).toEqual(['1']);
    expect(merged.deleted).toEqual({});
  });

  it('lets a deletion win a tie and gives the same result when repeated', () => {
    const a = { entries: [e('1', '2026-01-05')], deleted: {} };
    const b = { entries: [], deleted: { '1': '2026-01-05' } };
    const once = mergeState(a, b);
    expect(once.entries).toEqual([]);
    expect(mergeState(once, b)).toEqual(once);
  });
});

describe('normalizeUrl', () => {
  it('cleans up typed addresses', () => {
    expect(normalizeUrl('ordi.example.com')).toBe('https://ordi.example.com');
    expect(normalizeUrl(' https://ordi.example.com/ ')).toBe('https://ordi.example.com');
    expect(normalizeUrl('https://example.com/ordi/')).toBe('https://example.com/ordi');
    expect(normalizeUrl('http://192.168.1.20:8080')).toBe('http://192.168.1.20:8080');
    expect(normalizeUrl('https://user:pw@example.com?x=1#y')).toBe('https://example.com');
  });

  it('rejects anything that is not a web address', () => {
    expect(normalizeUrl('')).toBeNull();
    expect(normalizeUrl('ftp://example.com')).toBeNull();
    expect(normalizeUrl('javascript://alert(1)')).toBeNull();
    expect(normalizeUrl('https://')).toBeNull();
  });
});
