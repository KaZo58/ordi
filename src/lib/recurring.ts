import { CATEGORIES, type BillingCycle, type Category, type Entry, type ISODate } from '../types';
import type { Transaction } from './bank';
import companyList from '../data/companies.json';
import { diffDays } from './dates';
import { fold, nameKey, withoutLegalForm } from './names';

// Finds contracts, insurance policies and subscriptions in bank transactions: payments to the
// same place, at regular intervals, with the same or a similar amount. Runs on the device only.

export interface Suggestion {
  /** Stays the same until the amount changes. */
  id: string;
  /** Who is paid, as the bank writes it. */
  merchant: string;
  category: Category;
  /** Id of a type from the catalog, or `custom`. */
  type: string;
  /** Under this key a correction by the user is kept. */
  ruleKey: string;
  /** False when only the rhythm was recognised, not what it is. */
  known: boolean;
  /** Recognised, but paid only once, irregularly, or not for a while. The cycle is a guess then. */
  uncertain: boolean;
  /** The amount is different every time; `amount` is the average of the last year. */
  varies: boolean;
  amount: number;
  cycle: BillingCycle;
  count: number;
  firstPayment: ISODate;
  lastPayment: ISODate;
}

// ---- What is it? All patterns are used on folded text; the first match wins. ----

type Rule = readonly [pattern: RegExp, type: string];

const SUBSCRIPTIONS: readonly Rule[] = [
  [/netflix/, 'netflix'],
  [/disney ?(\+|plus)/, 'disney_plus'],
  [/prime ?video/, 'prime_video'],
  [/(amazon|amzn) ?prime|prime ?mitglied/, 'amazon_prime'],
  [/apple ?tv/, 'apple_tv'],
  [/youtube ?music/, 'youtube_music'],
  [/youtube/, 'youtube_premium'],
  [/hbo ?max/, 'hbo_max'],
  [/paramount/, 'paramount_plus'],
  [/\bdazn\b/, 'dazn'],
  [/\bsky (deutschland|oesterreich|ticket)|\bwow ?tv/, 'sky'],
  [/crunchyroll/, 'crunchyroll'],
  [/\bjoyn\b|rtl ?(\+|plus)|\bmubi\b|waipu|zattoo/, 'video_other'],
  [/spotify/, 'spotify'],
  [/apple ?music/, 'apple_music'],
  [/amazon ?music/, 'amazon_music'],
  [/\bdeezer\b/, 'deezer'],
  [/\btidal\b/, 'tidal'],
  [/audible/, 'audible'],
  [/kindle/, 'kindle_unlimited'],
  [/google ?one/, 'google_one'],
  [/icloud/, 'icloud'],
  [/dropbox/, 'dropbox'],
  [/microsoft ?365|office ?365/, 'microsoft_365'],
  [/\badobe\b/, 'adobe_cc'],
  [/openai|chatgpt/, 'chatgpt'],
  [/anthropic|claude\.ai/, 'claude'],
  [/game ?pass|\bxbox\b/, 'xbox_game_pass'],
  [/playstation/, 'playstation_plus'],
  [/nintendo/, 'nintendo_switch_online'],
  [/\bvpn\b|nordvpn|surfshark|mullvad/, 'vpn'],
  [/\b(strato|ionos|hetzner|netcup|all-inkl|cloudflare|godaddy|namecheap)\b|webhosting/, 'hosting'],
  [/apple\.com\/bill|itunes|google ?(play|storage|workspace)|github|\bnotion\b|\bcanva\b|1password|bitwarden/, 'software'],
  [/zeitung|zeitschrift|\bspiegel\b|\bverlag\b|readly/, 'news'],
  [/hellofresh|hello ?fresh/, 'delivery'],
  [/\bspende|patenschaft|unicef|aerzte ohne grenzen|\bwwf\b|greenpeace|\bdrk\b|rotes kreuz|\bpatreon\b|steady ?hq/, 'donation'],
  [/strava|freeletics|gymondo/, 'fitness_app'],
];

const HEALTH_FUND =
  /krankenkasse|\b(aok|barmer|dak|ikk|bkk|kkh|hkk)\b/;
const INSURER =
  /versicherung|versich\b|haftpflicht|rechtsschutz|hausrat|insurance|assurance|\b(allianz|huk|huk24|huk-coburg|axa|ergo|generali|debeka|devk|lvm|vhv|gothaer|barmenia|cosmosdirekt|hannoversche|alte leipziger|hallesche|wuerttembergische|continentale|provinzial|hanse ?merkur|hansemerkur|signal iduna|arag|getsafe|r\+v|die bayerische|swiss life|wertgarantie|nuernberger (leben|allgemeine|kranken))\b/;
const INSURANCE_TYPES: readonly Rule[] = [
  [/haftpflicht.*\bkfz|\bkfz|kraftfahrt|kraftfahrzeug|autoversicherung/, 'car_insurance'],
  [/haftpflicht/, 'liability'],
  [/rechtsschutz|\barag\b/, 'legal'],
  [/hausrat/, 'household'],
  [/gebaeude/, 'building'],
  [/berufsunfaehig/, 'disability'],
  [/unfall/, 'accident'],
  [/zahn/, 'dental'],
  [/pflege/, 'care'],
  [/kranken/, 'private_health'],
  [/rente|altersvorsorge|riester|ruerup/, 'pension'],
  [/leben/, 'life'],
  [/reise/, 'travel'],
  [/\b(tier|hunde?|katzen?|pferde?)/, 'pet'],
  [/fahrrad|e-?bike/, 'bike_insurance'],
  [/wertgarantie|handy|geraete|elektronik/, 'device'],
];

const CONTRACTS: readonly Rule[] = [
  [/rundfunk|ard.{0,3}zdf|beitragsservice/, 'broadcast_fee'],
  [/kontofuehrung|kontoentgelt|entgeltabschluss|rechnungsabschluss/, 'bank_account'],
  [/kreditkarte.*(gebuehr|entgelt|jahrespreis)/, 'credit_card'],
  [/leasing/, 'leasing'],
  [/darlehen|kreditrate|ratenkredit|baufinanzierung|\btilgung/, 'loan'],
  [/fernwaerme|heizkosten/, 'heating'],
  [/\b(erdgas|gasabschlag|gas)\b/, 'gas'],
  [/\bstrom|stadtwerk|\be\.on\b|\beon\b|vattenfall|\benbw\b|eprimo|lichtblick|naturstrom|\btibber\b|octopus energy|\byello\b|\benergie\b|\benergy\b/, 'electricity'],
  [/wasserwerk|wasserbetriebe|wasserverband|zweckverband.*wasser|abwasser/, 'water'],
  [/abfall|muellabfuhr|entsorgung/, 'waste'],
  [/mobilfunk|congstar|aldi ?talk|drillisch|winsim|simplytel|premiumsim|klarmobil|fonic|lebara|fraenk|\bblau\b|\bo2\b|telefonica/, 'mobile'],
  [/\bdsl\b|glasfaser|\binternet|telekom|vodafone|1 ?(&|und|u\.) ?1|\bm-?net\b|netcologne|\bpyur\b|\bewe tel\b/, 'internet'],
  [/deutschland-?ticket|\b(bvg|mvv|mvg|hvv|vvs|ssb|rmv|vrr|kvb|vgn|vbb)\b|jobticket|bahncard|abo-?center|verkehrsbetrieb|verkehrsverbund/, 'public_transport'],
  [/mcfit|\brsg group|fitness|\bfitx\b|clever ?fit|urban sports|john reed|\bgym\b/, 'gym'],
  [/kindergarten|\bkita\b|kinderkrippe|tagesmutter/, 'childcare'],
  [/hochschule|universitaet|studierendenwerk|semesterbeitrag|volkshochschule|musikschule|nachhilfe/, 'education'],
  [/\b(kalt|warm)?miete\b|hausverwaltung|wohnungsbau|wohnbau|wohnungsgenossenschaft|vonovia|\bhausgeld\b/, 'rent'],
  [/\badac\b|mitgliedsbeitrag|gewerkschaft|\bverein\b|\be\. ?v\b|sportverein/, 'membership'],
  [/wartung|schornsteinfeger/, 'maintenance'],
];

/** Regular, but nothing to cancel: shopping, cash, savings, card settlements. */
const IGNORED =
  /\b(rewe|edeka|lidl|aldi|kaufland|netto|penny|rossmann|mueller drogerie|dm|dm-?drogerie|ikea|shell|aral|esso|jet|total)\b|tankstelle|supermarkt|baeckerei|restaurant|lieferando|uber ?eats|geldautomat|bargeld|\batm\b|sparplan|sparrate|sparvertrag|wertpapier|\bdepot|trade ?republic|scalable|kreditkartenabrechnung|umbuchung|uebertrag\b/;

// ---- Known companies, for names the patterns do not cover ----

const COMPANY_KIND: Record<keyof typeof companyList.companies, Kind> = {
  healthFund: { category: 'insurance', type: 'health' },
  insurance: { category: 'insurance', type: 'custom' },
  utility: { category: 'contract', type: 'custom' },
  mobile: { category: 'contract', type: 'mobile' },
  internet: { category: 'contract', type: 'internet' },
  online: { category: 'subscription', type: 'software' },
  gym: { category: 'contract', type: 'gym' },
  education: { category: 'contract', type: 'education' },
  storage: { category: 'contract', type: 'custom' },
  membership: { category: 'contract', type: 'membership' },
  nonprofit: { category: 'subscription', type: 'donation' },
};
const COMPANIES = new Map(
  Object.entries(companyList.companies).flatMap(([group, names]) =>
    names.map((name) => [name, COMPANY_KIND[group as keyof typeof COMPANY_KIND]] as const)),
);

const SHOPS = new Map(companyList.shops.map((name) => [name, true] as const));

/**
 * Looks up a merchant in a list of names. Banks often add a branch or city, card payments after "//".
 * Names of one word are too ambiguous for that and must match exactly.
 */
function lookUp<T>(names: ReadonlyMap<string, T>, merchant: string): T | undefined {
  const words = nameKey(merchant.split('//')[0].replace(/['’`]/g, '')).split(' ');
  for (let count = words.length; count > 1; count -= 1) {
    const found = names.get(words.slice(0, count).join(' '));
    if (found) return found;
  }
  return words.length === 1 ? names.get(words[0]) : undefined;
}

const isIgnored = (merchant: string, text: string) => IGNORED.test(fold(`${merchant} ${text}`)) || lookUp(SHOPS, merchant) === true;

export interface Kind {
  category: Category;
  /** Id of a type from the catalog, or `custom`. */
  type: string;
}

export function classify(merchant: string, text: string): Kind | null {
  const all = fold(`${merchant} ${text}`);
  const find = (rules: readonly Rule[]) => rules.find(([pattern]) => pattern.test(all))?.[1];
  const subscription = find(SUBSCRIPTIONS);
  if (subscription) return { category: 'subscription', type: subscription };
  if (HEALTH_FUND.test(all) && !INSURER.test(all)) return { category: 'insurance', type: 'health' };
  const company = lookUp(COMPANIES, merchant);
  if (INSURER.test(all) || (company?.category === 'insurance' && company.type === 'custom')) {
    return { category: 'insurance', type: find(INSURANCE_TYPES) ?? 'custom' };
  }
  // Before the contracts: "e.V." alone would make every aid organisation a membership.
  if (company?.type === 'donation') return company;
  const contract = find(CONTRACTS);
  if (contract) return { category: 'contract', type: contract };
  return company ?? null;
}

// ---- Who is paid? ----

/** Services that collect money for others. The real name is in the text, if anywhere. */
const COLLECTORS = /paypal|klarna|\bstripe\b|adyen|mollie|\bsumup\b/;

function merchantOf(tx: Transaction): { merchant: string; key: string; collector: boolean } {
  let merchant = tx.name;
  let collector = COLLECTORS.test(fold(merchant));
  if (collector || !merchant) {
    const bought = /(?:einkauf bei|purchase (?:at|from))\s+([^,;]+)/i.exec(tx.text)?.[1]?.trim();
    if (bought) {
      merchant = bought;
      collector = false;
    } else if (!merchant) {
      merchant = tx.text.slice(0, 60).trim();
    }
  }
  const key = nameKey(merchant);
  return { merchant, key: key || fold(merchant), collector };
}

// ---- How often? ----

const DAYS: readonly [cycle: BillingCycle, min: number, max: number][] = [
  ['weekly', 6, 8],
  // Weekends and holidays move bookings by a few days.
  ['monthly', 25, 36],
  ['quarterly', 84, 99],
  ['semiannual', 174, 192],
  ['yearly', 350, 381],
];

/** The rhythm of payments, or null. One or two payments in a row may be missing now and then. `dates` are ascending. */
export function findCycle(dates: readonly ISODate[]): BillingCycle | null {
  const gaps = dates.slice(1).map((date, i) => diffDays(date, dates[i]));
  if (gaps.length === 0) return null;
  for (const [cycle, min, max] of DAYS) {
    const regular = gaps.filter((gap) => gap >= min && gap <= max).length;
    const skipped = gaps.filter((gap) => [2, 3].some((n) => gap >= n * min && gap <= n * max)).length;
    if (regular + skipped === gaps.length && regular / gaps.length >= 0.7) return cycle;
  }
  return null;
}

/** The payments that make up a rhythm. In a longer list one may be out of line, such as a correction or an extra payment. */
function steady(list: Transaction[]): { cycle: BillingCycle; list: Transaction[] } | null {
  const cycleOf = (some: Transaction[]) => findCycle([...new Set(some.map((tx) => tx.date))]);
  const cycle = cycleOf(list);
  if (cycle) return { cycle, list };
  if (list.length < 6) return null;
  for (let i = 0; i < list.length; i += 1) {
    const others = list.filter((_, j) => j !== i);
    const found = cycleOf(others);
    if (found && found !== 'weekly') return { cycle: found, list: others };
  }
  return null;
}

/** The rhythm that fits best when there is no clear one. */
function guessCycle(dates: readonly ISODate[], newest: ISODate): BillingCycle {
  if (dates.length < 2) return diffDays(newest, dates[0]) > 45 ? 'yearly' : 'monthly';
  const gaps = dates.slice(1).map((date, i) => diffDays(date, dates[i])).sort((a, b) => a - b);
  const middle = gaps[Math.floor(gaps.length / 2)];
  return DAYS.find(([cycle, , max]) => cycle !== 'weekly' && middle <= max * 1.3)?.[0] ?? 'yearly';
}

const cents = (tx: Transaction) => Math.round(tx.amount * -100);
const ratio = (a: number, b: number) => Math.max(a, b) / Math.min(a, b);
/** A new price may differ this much from the old one and still belong to the same contract. */
const PRICE_CHANGE = 1.35;

/** Splits the payments to one place into series, one for each contract. */
function seriesOf(list: Transaction[], collector: boolean): Transaction[][] {
  const dates = list.map((tx) => tx.date);
  const amounts = list.map(cents);
  const spread = ratio(Math.max(...amounts), Math.min(...amounts));
  if (!collector && spread <= PRICE_CHANGE && new Set(dates).size === dates.length) {
    const cycle = findCycle(dates);
    // Similar amounts every week are more likely shopping.
    if (cycle && (cycle !== 'weekly' || spread === 1)) return [list];
  }
  // Different amounts at a steady rhythm: billed by use, such as energy or phone.
  if (!collector && list.length >= 4 && new Set(dates).size === dates.length) {
    const cycle = findCycle(dates);
    if (cycle && cycle !== 'weekly') return [list];
  }
  const byAmount = new Map<number, Transaction[]>();
  for (const tx of list) byAmount.set(cents(tx), [...(byAmount.get(cents(tx)) ?? []), tx]);
  if (collector) return [...byAmount.values()];
  // A series that starts when another one stopped is the same contract with a new price.
  const series: Transaction[][] = [];
  for (const next of [...byAmount.values()].sort((a, b) => a[0].date.localeCompare(b[0].date))) {
    const before = series.find((s) => {
      const last = s[s.length - 1];
      return s.length > 1 && last.date < next[0].date && ratio(cents(last), cents(next[0])) <= PRICE_CHANGE &&
        findCycle([...s, ...next].map((tx) => tx.date)) !== null;
    });
    if (before) before.push(...next);
    else series.push([...next]);
  }
  return series;
}

/** Transactions that only move money between the connected accounts. */
function ownTransfers(list: readonly Transaction[]): Set<Transaction> {
  const incoming = new Map<number, Transaction[]>();
  for (const tx of list) if (tx.amount > 0) incoming.set(-cents(tx), [...(incoming.get(-cents(tx)) ?? []), tx]);
  return new Set(
    list.filter((tx) => tx.amount < 0 &&
      incoming.get(cents(tx))?.some((other) => other.account !== tx.account && Math.abs(diffDays(other.date, tx.date)) <= 4)),
  );
}

const CYCLE_DAYS = Object.fromEntries(DAYS.map(([cycle, , max]) => [cycle, max])) as Record<BillingCycle, number>;
const PER_YEAR: Record<BillingCycle, number> = { weekly: 52, monthly: 12, quarterly: 4, semiannual: 2, yearly: 1 };

/** Older payments than this are not worth a question. A yearly one still counts. */
const UNCERTAIN_DAYS = 400;

/**
 * Everything regular that is still being paid, and recognised companies without a clear rhythm.
 * Certain ones first, then by yearly cost.
 */
export function findRecurring(
  transactions: readonly Transaction[],
  currency: string,
  corrections: Readonly<Record<string, Kind>> = {},
): Suggestion[] {
  const own = ownTransfers(transactions);
  const groups = new Map<string, { list: Transaction[]; collector: boolean }>();
  let newest = '';
  for (const tx of transactions) {
    if (tx.date > newest) newest = tx.date;
    if (tx.amount >= 0 || tx.currency !== currency || own.has(tx)) continue;
    const { key, collector } = merchantOf(tx);
    if (!key) continue;
    const group = groups.get(key) ?? { list: [], collector };
    group.list.push(tx);
    groups.set(key, group);
  }

  const found: Suggestion[] = [];
  const kindOf = (key: string, last: Transaction) => {
    const { merchant } = merchantOf(last);
    const guess = classify(merchant, last.text);
    // Two policies with the same insurer can be corrected separately if they were told apart.
    const ruleKey = `${key.slice(0, 120)}|${guess ? `${guess.category}/${guess.type}` : ''}`;
    return { merchant, ruleKey, kind: corrections[ruleKey] ?? guess };
  };
  for (const [key, { list, collector }] of groups) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let certain = false;
    for (const series of seriesOf(list, collector)) {
      const rhythm = steady(series);
      if (!rhythm) continue;
      const { cycle, list: paid } = rhythm;
      const last = paid[paid.length - 1];
      const { merchant, ruleKey, kind } = kindOf(key, last);
      if (!kind && isIgnored(merchant, last.text)) continue;
      if (paid.length < (cycle === 'weekly' ? 4 : kind ? 2 : 3)) continue;
      // The last payment is too long ago: it has ended.
      if (diffDays(newest, last.date) > CYCLE_DAYS[cycle] * 1.5) continue;
      const amounts = paid.filter((tx) => diffDays(last.date, tx.date) < 360).map(cents);
      const varies = amounts.length > 2 && new Set(amounts).size > amounts.length / 2 &&
        ratio(Math.max(...amounts), Math.min(...amounts)) > PRICE_CHANGE;
      const amount = varies ? Math.round(amounts.reduce((a, b) => a + b, 0) / amounts.length) : cents(last);
      certain = true;
      found.push({
        id: `${key}|${cycle}|${varies ? 'varies' : amount}`,
        merchant,
        ruleKey,
        ...(kind ?? { category: 'contract' as const, type: 'custom' }),
        known: kind !== null,
        uncertain: false,
        varies,
        amount: amount / 100,
        cycle,
        count: paid.length,
        firstPayment: paid[0].date,
        lastPayment: last.date,
      });
    }
    const last = list[list.length - 1];
    if (certain || diffDays(newest, last.date) > UNCERTAIN_DAYS) continue;
    const { merchant, ruleKey, kind } = kindOf(key, last);
    if (!kind || isIgnored(merchant, last.text)) continue;
    const dates = [...new Set(list.map((tx) => tx.date))];
    const cycle = findCycle(dates);
    found.push({
      id: `${key}|uncertain`,
      merchant,
      ruleKey,
      ...kind,
      known: true,
      uncertain: true,
      varies: false,
      amount: cents(last) / 100,
      cycle: cycle && cycle !== 'weekly' ? cycle : guessCycle(dates, newest),
      count: list.length,
      firstPayment: list[0].date,
      lastPayment: last.date,
    });
  }
  const yearly = (s: Suggestion) => s.amount * PER_YEAR[s.cycle];
  return found.sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || Number(b.known) - Number(a.known) || yearly(b) - yearly(a));
}

/** Leaves out what is in Ordi already. One entry stands for one suggestion, the one with the closest amount. */
export function withoutExisting(
  suggestions: readonly Suggestion[],
  entries: readonly Pick<Entry, 'name' | 'provider' | 'category' | 'type' | 'amount' | 'cycle'>[],
): Suggestion[] {
  const words = (value: string) => withoutLegalForm(fold(value)).split(/[^a-z\d]+/).filter((word) => word.length > 2);
  const pairs = suggestions.flatMap((suggestion) => {
    const merchant = new Set(words(suggestion.merchant));
    return entries.flatMap((entry) => {
      const sameType = entry.category === suggestion.category && entry.type === suggestion.type && entry.type !== 'custom';
      const sameName = [entry.provider ?? '', entry.name].some((name) => {
        const list = words(name);
        return list.length > 0 && list.every((word) => merchant.has(word));
      });
      const sameAmount = entry.cycle === suggestion.cycle && Math.abs(entry.amount - suggestion.amount) < 0.005;
      const difference = entry.amount > 0
        ? ratio(entry.amount * PER_YEAR[entry.cycle], suggestion.amount * PER_YEAR[suggestion.cycle]) : 2;
      return (sameName && (sameType || difference <= 1.5)) || (sameType && sameAmount) ? [{ suggestion, entry, difference }] : [];
    });
  });
  const covered = new Set<Suggestion>();
  const used = new Set<unknown>();
  for (const { suggestion, entry } of pairs.sort((a, b) => a.difference - b.difference)) {
    if (covered.has(suggestion) || used.has(entry)) continue;
    covered.add(suggestion);
    used.add(entry);
  }
  return suggestions.filter((suggestion) => !covered.has(suggestion));
}

// ---- Suggestions the user does not want to see again, on this device. Only a hash is stored. ----

const HIDDEN_KEY = 'ordi.bankHidden';
const MAX_HIDDEN = 500;

function hash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

export function loadHidden(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function saveHidden(hidden: readonly string[]): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden.slice(-MAX_HIDDEN)));
  } catch {
    // Storage full or blocked: it is only hidden until the page is closed.
  }
}

export const hiddenId = (suggestion: Suggestion) => hash(suggestion.id);

// ---- Corrections by the user on a device without a server. With one they are kept there. ----

const RULES_KEY = 'ordi.bankRules';

export function loadRules(): Record<string, Kind> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RULES_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).flatMap(([key, kind]: [string, Partial<Kind> | null]) =>
      (kind && CATEGORIES.includes(kind.category as Category) && typeof kind.type === 'string'
        ? [[key, { category: kind.category as Category, type: kind.type }]] : [])));
  } catch {
    return {};
  }
}

/** Throws when the storage is full or blocked. */
export function saveRules(rules: Readonly<Record<string, Kind>>): void {
  localStorage.setItem(RULES_KEY, JSON.stringify(Object.fromEntries(Object.entries(rules).slice(-MAX_HIDDEN))));
}
