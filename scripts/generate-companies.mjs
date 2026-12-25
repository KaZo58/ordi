// Makes src/data/companies.json: names of companies whose payments are probably insurance, phone or
// internet, energy, or donations. Source: https://github.com/datenanfragen/data (CC0 1.0).
//
//   node scripts/generate-companies.mjs <folder with a copy of that repository> <commit>
//
// Only run by hand, to take over newer data. Look at the result before committing it.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameKey } from '../src/lib/names.ts';

const [folder, commit] = process.argv.slice(2);
if (!folder || !commit) throw new Error('Usage: node scripts/generate-companies.mjs <folder> <commit>');

const COUNTRIES = ['de', 'at', 'ch', 'all'];
/** Companies that sell something else as well say little about a payment, so others are left out. */
const GROUPS = [
  { key: 'healthFund', needs: ['insurance', 'health'], allows: [] },
  { key: 'insurance', needs: ['insurance'], allows: [] },
  { key: 'utility', needs: ['utility'], allows: ['telecommunication'] },
  { key: 'telecommunication', needs: ['telecommunication'], allows: [] },
  { key: 'nonprofit', needs: ['nonprofit'], allows: ['health'] },
];
/** Wrongly or too broadly sorted for this purpose. */
const SKIP = /belfor|rentenversicherung|unfallkasse|unfallversicherung|rueckversicherung|bausparkasse|kraftstoff|totalenergies|autobahn|readdle|intuition|praxis|klinik|launderette|\btuv\b|\btuev\b|verkehrs|postbus|wohnungsgesellschaft|astradirect|schlichtungsstelle|mozilla|signal messenger|stiftung haendel|studierendenschaft|gebuehren info|denic|domains?\b|marketing|sozialforschung|wikimedia|hansainvest|donner reuschel|baustoff|solar technology/;
/** Words that say nothing on their own. */
const GENERIC = new Set(['name', 'mail', 'free', 'smart', 'documents', 'pobox', 'media', 'direkt', 'online', 'mobil', 'energie', 'versicherung']);
const SUFFIX = /( (gruppe|group|konzern|unternehmensgruppe|holding|vertrieb|services?|aktiengesellschaft|ggmbh|v?vag|v? ?a g|e [vk]|egbr|kdoer|sas|pty|uab|pte))+$/;
/** "Telecommunication" covers mobile phone brands, internet providers and all kinds of online services. */
const MOBILE = /mobil|sim\b|talk\b|\bsmart$|prepaid|lebara|yildiz|\bblau|connect$|fonic|congstar|netzclub|yourfone|maxxim|\bsimply\b|debitel|super select|nettokom|e plus|o blue|drillisch|hutchison|freenet funk/;
const INTERNET = /tel\b|telekom|telefonica|glasfaser|telecolumbus|tele columbus|vodafone|pyur|inexio|easybell|starlink|netcologne|freenet/;

const groups = Object.fromEntries(
  ['healthFund', 'insurance', 'utility', 'mobile', 'internet', 'online', 'nonprofit'].map((key) => [key, new Set()]),
);
const files = readdirSync(join(folder, 'companies')).filter((file) => file.endsWith('.json')).sort();
for (const file of files) {
  const company = JSON.parse(readFileSync(join(folder, 'companies', file), 'utf8'));
  const categories = company.categories ?? [];
  if (!company['relevant-countries']?.some((country) => COUNTRIES.includes(country))) continue;
  const group = GROUPS.find(({ needs, allows }) =>
    needs.every((c) => categories.includes(c)) && categories.every((c) => needs.includes(c) || allows.includes(c)));
  if (!group || SKIP.test(nameKey(company.name))) continue;
  const brands = (company.runs ?? []).filter((name) => !/[()/@]|www\.|\.[a-z]{2,}$|\b(app|magazin|portal)\b/i.test(name));
  for (const name of [company.name, ...brands]) {
    const key = nameKey(name.split(/ [–-] /)[0]).replace(SUFFIX, '');
    if (key.length < 4 || key.split(' ').length > 5 || GENERIC.has(key) || SKIP.test(key)) continue;
    const part = group.key !== 'telecommunication' ? group.key : MOBILE.test(key) ? 'mobile' : INTERNET.test(key) ? 'internet' : 'online';
    groups[part].add(key);
  }
}
// A name in two groups says nothing.
const seen = new Map();
for (const names of Object.values(groups)) for (const name of names) seen.set(name, (seen.get(name) ?? 0) + 1);
// Names of several words also match longer ones, so "a b c" is not needed next to "a b".
const covered = (name, names) => name.split(' ').some((_, i, words) => i > 1 && names.has(words.slice(0, i).join(' ')));
const companies = Object.fromEntries(
  Object.entries(groups).map(([key, names]) => [
    key, [...names].filter((name) => seen.get(name) === 1 && !covered(name, names)).sort(),
  ]),
);
const result = { source: 'https://github.com/datenanfragen/data', licence: 'CC0-1.0', commit, companies };
writeFileSync(new URL('../src/data/companies.json', import.meta.url), `${JSON.stringify(result, null, 1)}\n`);
console.log(Object.entries(companies).map(([key, names]) => `${key}: ${names.length}`).join(', '));
