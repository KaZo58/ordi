import { describe, expect, it } from 'vitest';
import { amountToInput, parseAmount } from './amount';
import { parseBackup, sanitizeEntry, serializeBackup } from './storage';
import { DEFAULT_SETTINGS } from '../types';

describe('parseAmount', () => {
  it('accepts a comma or a dot as decimal separator', () => {
    expect(parseAmount('12.99')).toBe(12.99);
    expect(parseAmount('12,99')).toBe(12.99);
    expect(parseAmount(' 7 ')).toBe(7);
    expect(parseAmount('0')).toBe(0);
  });

  it('handles thousands separators', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('1 234,5')).toBe(1234.5);
  });

  it('rejects anything that is not a plain amount', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('12.99€')).toBeNull();
    expect(parseAmount('1e5')).toBeNull();
    expect(parseAmount('99999999999')).toBeNull();
  });

  it('formats an amount for editing', () => {
    expect(amountToInput(12.5, 'en')).toBe('12.5');
    expect(amountToInput(12.5, 'de')).toBe('12,5');
  });
});

describe('backup', () => {
  const entry = {
    id: 'a1', category: 'insurance', type: 'legal', name: 'Legal', amount: 20, cycle: 'monthly',
    autoRenew: true, status: 'active', createdAt: 'x', updatedAt: 'y',
  };

  it('round-trips entries and profiles', () => {
    const profile = { id: 'p1', name: 'Parents', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const clean = sanitizeEntry(entry);
    expect(clean).not.toBeNull();
    const json = serializeBackup({ entries: [clean!], profiles: [profile], settings: DEFAULT_SETTINGS });
    expect(parseBackup(json)).toEqual({ entries: [clean], profiles: [profile] });
  });

  it('drops broken entries and repairs bad fields', () => {
    const json = JSON.stringify({
      format: 'ordi-backup',
      entries: [
        entry,
        { ...entry, id: 'a1' },
        { ...entry, id: 'a2', category: 'nope' },
        { ...entry, id: 'a3', amount: 'lots', cycle: 'daily', endDate: '2026-02-30', notes: 5, status: 'weird' },
        null,
        'text',
      ],
    });
    const { entries: result, profiles } = parseBackup(json);
    expect(profiles).toEqual([]);
    expect(result.map((e) => e.id)).toEqual(['a1', 'a3']);
    expect(result[1]).toMatchObject({ amount: 0, cycle: 'monthly', status: 'active' });
    expect(result[1].endDate).toBeUndefined();
    expect(result[1].notes).toBeUndefined();
  });

  it('rejects files that are not Ordi backups', () => {
    expect(() => parseBackup('{"entries": []}')).toThrow();
    expect(() => parseBackup('[]')).toThrow();
    expect(() => parseBackup('null')).toThrow();
    expect(() => parseBackup('not json')).toThrow();
  });
});
