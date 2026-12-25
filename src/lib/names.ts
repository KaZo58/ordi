// Comparing names of companies. Also used by scripts/generate-companies.mjs, so: no imports.

/** Lower case, without umlauts: banks write "Müller", "MUELLER" and "Mueller". */
export function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const LEGAL_FORMS = /\b(gmbh|mbh|ag|se|kg|kgaa|ohg|ug|co|ltd|limited|inc|llc|sarl|s\.?a\.?r\.?l|b\.?v|ab|sa|plc|ev|e\.v|cie|deutschland|germany|europe|international)\b\.?/g;

export const withoutLegalForm = (folded: string) => folded.replace(LEGAL_FORMS, ' ');

/** The words that make up the name: no legal form, digits or punctuation. */
export const nameKey = (name: string) => withoutLegalForm(fold(name)).replace(/[^a-z]+/g, ' ').trim();
