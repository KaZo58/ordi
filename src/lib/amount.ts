import type { Language } from '../types';

const MAX_AMOUNT = 1e9;

/**
 * Reads an amount typed with either a comma or a dot as decimal separator
 * ("12,99", "12.99", "1.234,56", "1,234.56"). Returns null when it is not a number.
 */
export function parseAmount(input: string): number | null {
  let s = input.trim().replace(/[\s'’]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // The separator that comes last is the decimal one; the other groups thousands.
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    s = s.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma > -1) {
    s = s.replace(',', '.');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const value = Number(s);
  return Number.isFinite(value) && value <= MAX_AMOUNT ? value : null;
}

/** Plain editable text for an amount, with the decimal separator of the language. */
export function amountToInput(amount: number, language: Language): string {
  const text = String(amount);
  return language === 'de' ? text.replace('.', ',') : text;
}
