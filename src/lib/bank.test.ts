import { describe, expect, it } from 'vitest';
import { findBanks } from './bank';

describe('findBanks', () => {
  const banks = ['Volksbank Nord', 'Sparkasse Nord', 'Nordbank', 'Sparkasse Süd'];
  it('finds every word in any order, names that start with the text first', () => {
    expect(findBanks(banks, 'nord')).toEqual(['Nordbank', 'Sparkasse Nord', 'Volksbank Nord']);
    expect(findBanks(banks, 'nord spar')).toEqual(['Sparkasse Nord']);
    expect(findBanks(banks, '  ')).toEqual([]);
    expect(findBanks(banks, 'nord', 1)).toHaveLength(1);
  });
});
