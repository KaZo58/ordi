import { CUSTOM_TYPE, findType } from '../data/catalog';
import type { Category, Language } from '../types';
import { en, type TKey } from './en.ts';
import type { Translate } from './format.ts';

export type { TKey };
export { createFormatters, createTranslate, formatLocale, type Formatters, type Translate } from './format.ts';

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  de: 'Deutsch',
};

function hasKey(key: string): key is TKey {
  return key in en;
}

/** Label of an entry's type: a translated generic type, a service name, or the user's own text. */
export function typeLabel(
  t: Translate,
  category: Category,
  type: string,
  customType?: string,
): string {
  if (type !== CUSTOM_TYPE) {
    const def = findType(category, type);
    if (def?.brand) return def.brand;
    const key = `type.${type}`;
    if (def && hasKey(key)) return t(key);
  }
  return customType?.trim() || t('type.custom');
}
