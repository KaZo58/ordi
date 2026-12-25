// Makes src/data/companies.json: names of companies whose payments are probably insurance, phone or
// internet, energy, a gym, a membership or donations, and of shops, whose payments are no contracts.
// Sources: https://github.com/datenanfragen/data (CC0 1.0) and
// https://github.com/osmlab/name-suggestion-index (BSD 3-Clause, see licenses/name-suggestion-index.txt).
//
//   node scripts/generate-companies.mjs <datenanfragen folder> <commit> <name-suggestion-index folder> <commit>
//
// Only run by hand, to take over newer data. Look at the result before committing it.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameKey } from '../src/lib/names.ts';

const [folder, commit, indexFolder, indexCommit] = process.argv.slice(2);
if (!indexCommit) throw new Error('Usage: node scripts/generate-companies.mjs <folder> <commit> <index folder> <commit>');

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
const GENERIC = new Set(['name', 'mail', 'free', 'smart', 'documents', 'pobox', 'media', 'direkt', 'online', 'mobil', 'energie', 'versicherung', 'bund', 'my place']);
const SUFFIX = /( (gruppe|group|konzern|unternehmensgruppe|holding|vertrieb|services?|aktiengesellschaft|ggmbh|v?vag|v? ?a g|e [vk]|egbr|kdoer|sas|pty|uab|pte))+$/;
/** "Telecommunication" covers mobile phone brands, internet providers and all kinds of online services. */
const MOBILE = /mobil|sim\b|talk\b|\bsmart$|prepaid|lebara|yildiz|\bblau|connect$|fonic|congstar|netzclub|yourfone|maxxim|\bsimply\b|debitel|super select|nettokom|e plus|o blue|drillisch|hutchison|freenet funk/;
const INTERNET = /tel\b|telekom|telefonica|glasfaser|telecolumbus|tele columbus|vodafone|pyur|inexio|easybell|starlink|netcologne|freenet/;

const groups = Object.fromEntries(
  ['healthFund', 'insurance', 'utility', 'mobile', 'internet', 'online', 'gym', 'education', 'storage', 'membership', 'nonprofit', 'shops']
    .map((key) => [key, new Set()]),
);

// ---- Name Suggestion Index: brands in OpenStreetMap ----

const HEALTH_FUND = /\b(aok|bkk|ikk|barmer|dak|hkk|kkh|knappschaft|techniker|big)\b/;
/** Operators of substations and charging points that also sell energy. The app knows "Stadtwerke" and "Energie" itself. */
const ENERGY = /werke?$|werke? |strom|energie|versorgung|^(aew|bkw|ewz|ekz|swb|ewe|evn|eam|evo|ikb|wvv|ewr|ewv|kelag|tiwag|wemag|badenova|entega|enercity|maingau|suewag|mark e|stawag|avacon|ovag|rewag|leag|oiken|repower|mainova|drewag|enviam|naturenergie|rheinenergie|illwerke vkw)$/;
const NO_ENERGY = /stadtwerk|\benerg(ie|y)\b|^strom|netz|verkehr|bahn|kraftwerk|transmission|infrastruktur|autostrom|autohaus|totalenergies|charging|\b(drive|mobil|mobility|volkswagen|airbus|parken|flughafen|handwerk)\b/;
const CHARITY = /arbeiter samariter|rotes kreuz|johanniter|malteser|dlrg|nabu|greenpeace|^bund$/;
const TOO_BROAD = /arbeiterwohlfahrt|diakonie|caritas/;
const INDEX = [
  ['brands/office/insurance', (key) => (HEALTH_FUND.test(key) ? 'healthFund' : key === 'wuestenrot' ? null : 'insurance')],
  ['brands/leisure/fitness_centre', () => 'gym'],
  ['brands/shop/telecommunication', (key) => (/^(drei|salt|telekom shop)$/.test(key) ? null : INTERNET.test(key) ? 'internet' : 'mobile')],
  ['brands/shop/mobile_phone', (key) => (MOBILE.test(key) && key !== 'mobilezone' ? 'mobile' : null)],
  ...['operators/power/substation', 'operators/power/line', 'operators/amenity/charging_station', 'brands/amenity/charging_station']
    .map((file) => [file, (key) => (ENERGY.test(key) && !NO_ENERGY.test(key) ? 'utility' : null)]),
  ['brands/amenity/prep_school', () => 'education'],
  ['brands/shop/storage_rental', () => 'storage'],
  ['brands/office/union', () => 'membership'],
  ['brands/club/scout', () => 'membership'],
  ['brands/office/association', (key) => (CHARITY.test(key) ? 'nonprofit' : TOO_BROAD.test(key) ? null : 'membership')],
  // Only everyday shopping: regular payments to a furniture or electronics store can be instalments.
  ...['shop/supermarket', 'shop/convenience', 'shop/bakery', 'shop/butcher', 'shop/beverages', 'shop/chemist', 'shop/kiosk',
    'shop/variety_store', 'shop/confectionery', 'amenity/fuel', 'amenity/fast_food', 'amenity/restaurant', 'amenity/cafe',
    'amenity/ice_cream'].map((file) => [`brands/${file}`, (key) => (/^(lotto|aida|star|total|metro|westfalen)$|raiffeisen/.test(key) ? null : 'shops')]),
];
const LOCAL = /^(de|at|ch)([-_].*geojson)?$/;
const EVERYWHERE = /^(001|150|155)$/;
/** Of the shops found everywhere, only these are common here. */
const COMMON_SHOPS = /mcdonald|burger king|starbucks|subway|kfc|^(esso|shell)$/;
const isNear = ({ include = [], exclude = [] } = {}, pattern) => !exclude.includes('de') &&
  include.some((place) => typeof place === 'string' && pattern.test(place));
const keyOf = (label) => nameKey(label.replace(/\(.*?\)/g, ' ').replace(/['’`]/g, '')).replace(SUFFIX, '');
/** Abbreviations are only taken from these lists, where they can hardly mean anything else. */
const SHORT = /insurance|power|charging|union|association/;

for (const [file, groupOf] of INDEX) {
  const { items } = JSON.parse(readFileSync(join(indexFolder, 'data', `${file}.json`), 'utf8'));
  for (const item of items) {
    const group = groupOf(keyOf(item.displayName));
    if (!group) continue;
    const near = isNear(item.locationSet, LOCAL) ||
      (isNear(item.locationSet, EVERYWHERE) && (group !== 'shops' || COMMON_SHOPS.test(keyOf(item.displayName))));
    if (!near) continue;
    const { brand, operator, name } = item.tags ?? {};
    for (const label of [item.displayName, brand, operator, name, ...(item.matchNames ?? [])]) {
      if (!label) continue;
      const key = keyOf(label);
      if (key.length < (SHORT.test(file) ? 3 : 4) || key.split(' ').length > 5 || GENERIC.has(key)) continue;
      // "High5" and "9Round" would only leave a common word.
      if (/\d/.test(label) && !key.includes(' ')) continue;
      groups[group].add(key);
    }
  }
}
const fromIndex = new Set(Object.values(groups).flatMap((names) => [...names]));

// ---- Datenanfragen.de ----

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
    if (fromIndex.has(key) || key.length < 4 || key.split(' ').length > 5 || GENERIC.has(key) || SKIP.test(key)) continue;
    const part = group.key !== 'telecommunication' ? group.key : MOBILE.test(key) ? 'mobile' : INTERNET.test(key) ? 'internet' : 'online';
    groups[part].add(key);
  }
}
// A name in two groups says nothing.
const seen = new Map();
for (const names of Object.values(groups)) for (const name of names) seen.set(name, (seen.get(name) ?? 0) + 1);
// Names of several words also match longer ones, so "a b c" is not needed next to "a b".
const covered = (name, names) => name.split(' ').some((_, i, words) => i > 1 && names.has(words.slice(0, i).join(' ')));
const { shops, ...companies } = Object.fromEntries(
  Object.entries(groups).map(([key, names]) => [
    key, [...names].filter((name) => seen.get(name) === 1 && !covered(name, names)).sort(),
  ]),
);
const sources = [
  { url: 'https://github.com/datenanfragen/data', licence: 'CC0-1.0', commit },
  { url: 'https://github.com/osmlab/name-suggestion-index', licence: 'BSD-3-Clause', commit: indexCommit },
];
const result = { sources, companies, shops };
writeFileSync(new URL('../src/data/companies.json', import.meta.url), `${JSON.stringify(result, null, 1)}\n`);
console.log(Object.entries({ ...companies, shops }).map(([key, names]) => `${key}: ${names.length}`).join(', '));
