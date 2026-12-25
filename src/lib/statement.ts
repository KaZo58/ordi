import type { ISODate } from '../types';
import type { Transaction } from './bank';
import { isValidISO } from './dates';
import { fold } from './names';

// Reads transactions from files that people download from their online banking: CSV in the many
// forms banks use, CAMT (XML, ISO 20022) and ZIP archives with these. Runs on the device only.

export type StatementProblem = 'unknown' | 'empty' | 'tooBig';

export class StatementError extends Error {
  readonly kind: StatementProblem;
  constructor(kind: StatementProblem) {
    super(kind);
    this.kind = kind;
  }
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;
const MAX_ZIP_FILES = 500;
const MAX_NAME = 140;
const MAX_TEXT = 500;

/** Marks accounts from files whose own IBAN is not in the file. */
const FILE_ACCOUNT = 'file:';

const clean = (value: string | undefined, max: number) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanIban = (value: string) => value.replace(/\s/g, '').toUpperCase();
const isIban = (value: string) => /^[A-Z]{2}\d{2}[A-Z\d]{10,30}$/.test(value);

/** All transactions in a file. `currency` is used when the file does not name one. */
export async function readStatement(file: File, currency: string): Promise<Transaction[]> {
  if (file.size > MAX_FILE_BYTES) throw new StatementError('tooBig');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const parts = isZip ? await unzip(bytes) : [{ name: file.name, bytes }];
  const found: Transaction[] = [];
  let understood = false;
  for (const part of parts) {
    const text = decode(part.bytes);
    const list = parseStatement(text, part.name, currency);
    if (!list) continue;
    understood = true;
    // Archives often hold one file for each day; the same day can be in two of them.
    const merged = mergeTransactions(found, list);
    found.length = 0;
    found.push(...merged);
  }
  if (!understood) throw new StatementError('unknown');
  if (found.length === 0) throw new StatementError('empty');
  return found;
}

/** The transactions in the content of a file, or null when it is no known format. */
export function parseStatement(text: string, fileName: string, currency: string): Transaction[] | null {
  const account = FILE_ACCOUNT + fileName;
  return /^\s*(<\?xml|<([\w-]+:)?Document\b)/.test(text) ? parseCamt(text, account, currency) : parseCsv(text, account, currency);
}

/** Older German banking exports are not in UTF-8. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// ---- Several files, and files together with a connected bank ----

/**
 * Adds transactions, but not those that are there already: downloads often overlap. Two equal payments
 * on one day stay two. Accounts are only told apart when both are known by their IBAN.
 */
export function mergeTransactions(known: readonly Transaction[], added: readonly Transaction[]): Transaction[] {
  const keyOf = (tx: Transaction) => `${tx.date}|${Math.round(tx.amount * 100)}|${tx.currency}`;
  const free = new Map<string, Transaction[]>();
  for (const tx of known) free.set(keyOf(tx), [...(free.get(keyOf(tx)) ?? []), tx]);
  const result = [...known];
  for (const tx of added) {
    const same = free.get(keyOf(tx)) ?? [];
    const index = same.findIndex((other) => other.account === tx.account || !isIban(other.account) || !isIban(tx.account));
    if (index >= 0) same.splice(index, 1);
    else result.push(tx);
  }
  return result.sort((a, b) => b.date.localeCompare(a.date));
}

/** How an account from a file is shown. */
export const accountLabel = (account: string) => (account.startsWith(FILE_ACCOUNT) ? account.slice(FILE_ACCOUNT.length) : account);

// ---- Values ----

/** "1.234,56", "1,234.56", "1'234.56", "12,50-", "−12.50 €" */
export function parseMoney(value: string): number | null {
  const text = value.replace(/[\s'’€]|EUR|CHF|USD|GBP/gi, '').replace(/[−–]/g, '-');
  const match = /^([+-]?)(\d[\d.,]*|[.,]\d+)([+-]?)$/.exec(text);
  if (!match) return null;
  let digits = match[2];
  const last = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  const sign = digits[last];
  // One kind of sign, used several times or before three digits, separates thousands.
  const onlyKind = last >= 0 && !digits.includes(sign === ',' ? '.' : ',');
  const thousands = onlyKind && (digits.indexOf(sign) !== last || (digits.length - last === 4 && !/^0/.test(digits)));
  digits = last < 0 || thousands
    ? digits.replace(/[.,]/g, '')
    : `${digits.slice(0, last).replace(/[.,]/g, '')}.${digits.slice(last + 1)}`;
  const number = Number(digits);
  if (!Number.isFinite(number)) return null;
  return match[1] === '-' || match[3] === '-' ? -number : number;
}

/** "24.12.2026", "24.12.26", "24/12/2026", "2026-12-24", also with a time behind it. */
export function parseDay(value: string): ISODate | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(text);
  const local = /^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)/.exec(text);
  let day = '';
  if (iso) day = iso[0];
  else if (local) day = `${local[3].length === 2 ? '20' : ''}${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`;
  return isValidISO(day) ? day : null;
}

// ---- CSV ----

function splitCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
    } else if (char === '"' && field.trim() === '') { quoted = true; field = ''; } else if (char === separator) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field || row.length > 0) rows.push([...row, field]);
  return rows;
}

// Names of columns without spaces, signs and brackets. The first ones are preferred.
const DATE = /^(buchungstag|buchungsdatum|buchung|bookingdate|datebooking|completeddate|abschlussdatum|datum|date|transaktionsdatum|transactiondate|wertstellung|wertstellungsdatum|valutadatum|valuta|valuedate)$/;
const DATE_ORDER = ['buchungstag', 'buchungsdatum', 'buchung', 'bookingdate', 'completeddate', 'abschlussdatum', 'datum', 'date'];
const AMOUNT = /^(betrag|amount|umsatz|umsatzin|betragin|brutto|gross)(eur|euro|chf|usd|gbp)?$/;
const DEBIT = /^(soll|belastung|lastschrift|debit|ausgang|ausgabe|ausgaben|paidout|moneyout)(eur|chf|betrag|amount)?$/;
const CREDIT = /^(haben|gutschrift|credit|eingang|einnahme|einnahmen|paidin|moneyin)(eur|chf|betrag|amount)?$/;
const DIRECTION = /^(sollhaben|sollhabenkennzeichen|shkennzeichen|debitcredit|creditdebit|creditdebitindicator)$/;
const RECIPIENT = [
  'zahlungsempfaengerin', 'zahlungsempfaenger', 'beguenstigterzahlungspflichtiger', 'namezahlungsbeteiligter',
  'zahlungsbeteiligter', 'auftraggeberempfaenger', 'auftraggeberbeguenstigter', 'beguenstigterauftraggeber',
  'empfaengerauftraggeber', 'namedespartners', 'partnername', 'partner', 'gegenpartei', 'gegenkontoinhaber',
  'empfaengername', 'empfaenger', 'beguenstigter', 'payee', 'recipient', 'counterparty', 'counterpartyname', 'merchant', 'name',
];
const PAYER = ['zahlungspflichtiger', 'zahlungspflichtige', 'auftraggeber', 'payer', 'sender'];
const PURPOSE = [
  'verwendungszweck', 'vorgangverwendungszweck', 'paymentreference', 'zahlungsreferenz', 'buchungsdetails', 'umsatztext', 'reference',
  'mitteilung', 'zahlungsgrund', 'betreff', 'buchungstext',
];
const DETAILS = ['beschreibung', 'description', 'bezeichnung', 'text'];
const CURRENCY = /^(waehrung|currency|mc_currency|buchungswaehrung)$/;
const OWN_IBAN = /^(auftragskonto|ibanauftragskonto|accountiban|eigeneiban|kontoiban)$/;
const STATUS = /^(status|state|info|buchungsstatus|umsatzstatus)$/;
const NOT_BOOKED = /vorgemerkt|vormerk|ausstehend|\boffen\b|pending|declined|reverted|abgelehnt|storniert/;

interface Columns {
  date: number[];
  amount: number;
  debit: number;
  credit: number;
  direction: number;
  recipient: number;
  payer: number;
  text: number[];
  currency: number;
  /** From the title of the amount, such as "Betrag (EUR)". */
  titleCurrency: string;
  iban: number;
  status: number;
}

function columnsOf(row: readonly string[]): Columns | null {
  const titles = row.map((cell) => fold(cell.replace('€', 'eur')).replace(/[^a-z_]/g, ''));
  const one = (pattern: RegExp) => titles.findIndex((title) => pattern.test(title));
  const first = (names: readonly string[]) => names.map((name) => titles.indexOf(name)).find((index) => index >= 0) ?? -1;
  const rank = (index: number) => {
    const order = DATE_ORDER.indexOf(titles[index]);
    return order < 0 ? DATE_ORDER.length : order;
  };
  const date = titles.flatMap((title, i) => (DATE.test(title) ? [i] : [])).sort((a, b) => rank(a) - rank(b));
  const amount = one(AMOUNT);
  const debit = one(DEBIT);
  const credit = one(CREDIT);
  if (date.length === 0 || (amount < 0 && (debit < 0 || credit < 0))) return null;
  let recipient = first(RECIPIENT);
  const payer = first(PAYER);
  // Without a column for the other side its name is in the description.
  if (recipient < 0) recipient = payer >= 0 ? payer : first(DETAILS);
  const text = [...PURPOSE, ...DETAILS].map((name) => titles.indexOf(name)).filter((index) => index >= 0 && index !== recipient);
  if (recipient < 0 && text.length === 0) return null;
  // The currency of the amount is next to it; others belong to the balance.
  const currencies = titles.flatMap((title, i) => (CURRENCY.test(title) ? [i] : []));
  return {
    date, amount, debit, credit, direction: one(DIRECTION), recipient, payer, text,
    currency: currencies.find((index) => index > amount) ?? currencies.at(-1) ?? -1,
    titleCurrency: /(eur|chf|usd|gbp)o?$/.exec(titles[amount] ?? '')?.[1].toUpperCase() ?? '',
    iban: one(OWN_IBAN),
    status: one(STATUS),
  };
}

function parseCsv(text: string, account: string, currency: string): Transaction[] | null {
  for (const separator of [';', ',', '\t', '|']) {
    const rows = splitCsv(text.replace(/^\ufeff/, ''), separator);
    // Many banks put lines about the account above the table.
    if (!rows.slice(0, 60).some((row) => columnsOf(row))) continue;
    // One file can hold several tables, for example for an account and a card.
    let columns: Columns | null = null;
    const list: Transaction[] = [];
    for (const row of rows) {
      const header = columnsOf(row);
      if (header) columns = header;
      else if (columns) {
        const tx = transactionOf(row, columns, account, currency);
        if (tx) list.push(tx);
      }
    }
    return list;
  }
  return null;
}

function transactionOf(row: readonly string[], columns: Columns, account: string, currency: string): Transaction | null {
  const cell = (index: number) => (index >= 0 ? (row[index] ?? '').trim() : '');
  if (NOT_BOOKED.test(fold(cell(columns.status)))) return null;
  const date = columns.date.map((index) => parseDay(cell(index))).find((day) => day !== null);
  let amount = parseMoney(cell(columns.amount));
  if (amount === null) {
    const debit = parseMoney(cell(columns.debit));
    const credit = parseMoney(cell(columns.credit));
    if (debit) amount = -Math.abs(debit);
    else if (credit) amount = Math.abs(credit);
  }
  if (!date || !amount) return null;
  if (/^(s|soll|d|debit|dbit)$/i.test(cell(columns.direction))) amount = -Math.abs(amount);

  let name = cell(amount > 0 && columns.payer >= 0 ? columns.payer : columns.recipient);
  let purpose = columns.text.map(cell).find(Boolean) ?? '';
  // comdirect puts everything into one column.
  const packed = /(?:Empfänger|Auftraggeber):\s*(.+?)\s*(?:Kto\/IBAN:|BLZ\/BIC:|Buchungstext:|$)/.exec(name || purpose);
  if (packed) {
    purpose = /Buchungstext:\s*(.+)$/.exec(name || purpose)?.[1] ?? purpose;
    name = packed[1];
  }
  const iban = cleanIban(cell(columns.iban));
  const code = cell(columns.currency).toUpperCase();
  return {
    account: isIban(iban) ? iban : account,
    date,
    amount,
    currency: /^[A-Z]{3}$/.test(code) ? code : columns.titleCurrency || currency,
    name: clean(name, MAX_NAME),
    text: clean(purpose, MAX_TEXT),
  };
}

// ---- CAMT ----

interface Node {
  name: string;
  attributes: string;
  children: Node[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (value: string) => value.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
  if (name) return ENTITIES[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

/** Just enough XML for bank statements. Definitions in the document are ignored, so nothing can expand. */
function parseXml(text: string): Node {
  const root: Node = { name: '', attributes: '', children: [], text: '' };
  const open = [root];
  const parts = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g;
  for (const match of text.matchAll(parts)) {
    const [, cdata, closing, name, attributes, empty, content] = match;
    const parent = open[open.length - 1];
    if (cdata !== undefined) parent.text += cdata;
    else if (content !== undefined) parent.text += unescapeXml(content);
    else if (name && closing) {
      if (open.length > 1) open.pop();
    } else if (name) {
      const node: Node = { name, attributes, children: [], text: '' };
      parent.children.push(node);
      if (!empty) open.push(node);
    }
  }
  return root;
}

const all = (node: Node | undefined, name: string) => node?.children.filter((child) => child.name === name) ?? [];
/** The first element at a path such as "BookgDt/Dt". */
const at = (node: Node | undefined, path: string): Node | undefined =>
  path.split('/').reduce<Node | undefined>((current, name) => current?.children.find((child) => child.name === name), node);
const textAt = (node: Node | undefined, ...paths: string[]) =>
  paths.map((path) => at(node, path)?.text.trim()).find(Boolean) ?? '';

function parseCamt(text: string, account: string, currency: string): Transaction[] | null {
  const document = at(parseXml(text), 'Document');
  const message = document?.children.find((node) => /^BkToCstmr/.test(node.name));
  if (!message) return null;
  return message.children
    .filter((node) => /^(Stmt|Rpt|Ntfctn)$/.test(node.name))
    .flatMap((statement) => {
      const iban = cleanIban(textAt(statement, 'Acct/Id/IBAN'));
      return all(statement, 'Ntry').flatMap((entry) => entriesOf(entry, isIban(iban) ? iban : account, currency));
    });
}

function entriesOf(entry: Node, account: string, currency: string): Transaction[] {
  const status = textAt(entry, 'Sts/Cd', 'Sts');
  const day = parseDay(textAt(entry, 'BookgDt/Dt', 'BookgDt/DtTm', 'ValDt/Dt', 'ValDt/DtTm'));
  if (!day || (status && status !== 'BOOK')) return [];
  const amountOf = (node: Node | undefined, ...paths: string[]) => {
    const found = paths.map((path) => at(node, path)).find(Boolean);
    return { value: Number(found?.text.trim() || NaN), currency: /\bCcy="([A-Z]{3})"/.exec(found?.attributes ?? '')?.[1] ?? '' };
  };
  const total = amountOf(entry, 'Amt');
  if (!Number.isFinite(total.value) || total.value === 0) return [];

  const make = (details: Node | undefined, value: number): Transaction => {
    const out = (textAt(details, 'CdtDbtInd') || textAt(entry, 'CdtDbtInd')) === 'DBIT';
    const side = out ? 'Cdtr' : 'Dbtr';
    const parties = at(details, 'RltdPties');
    const purpose = all(at(details, 'RmtInf'), 'Ustrd').map((node) => node.text.trim()).join(' ');
    return {
      account,
      date: day,
      amount: out ? -value : value,
      currency: total.currency || currency,
      name: clean(textAt(parties, `${side}/Nm`, `${side}/Pty/Nm`, `Ultmt${side}/Nm`, `Ultmt${side}/Pty/Nm`), MAX_NAME),
      text: clean(purpose || textAt(details, 'RmtInf/Strd/CdtrRefInf/Ref', 'AddtlTxInf') || textAt(entry, 'AddtlNtryInf'), MAX_TEXT),
    };
  };

  // One booking can stand for several payments. They only count if they add up to it.
  const details = all(entry, 'NtryDtls').flatMap((node) => all(node, 'TxDtls'));
  if (details.length > 1) {
    const values = details.map((node) => amountOf(node, 'Amt', 'AmtDtls/TxAmt/Amt').value);
    if (Math.abs(values.reduce((a, b) => a + b, 0) - total.value) < 0.005) return details.map((node, i) => make(node, values[i]));
  }
  return [make(details[0], total.value)];
}

// ---- ZIP: many banks pack one CAMT file for each day ----

async function unzip(bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array }[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files: { name: string; bytes: Uint8Array }[] = [];
  let left = MAX_UNPACKED_BYTES;
  try {
    // The list of files is at the end, behind it only a comment.
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
    const count = view.getUint16(end + 10, true);
    let position = view.getUint32(end + 16, true);
    for (let i = 0; i < Math.min(count, MAX_ZIP_FILES); i += 1) {
      if (view.getUint32(position, true) !== 0x02014b50) break;
      const method = view.getUint16(position + 10, true);
      const size = view.getUint32(position + 20, true);
      const nameLength = view.getUint16(position + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(position + 46, position + 46 + nameLength));
      const local = view.getUint32(position + 42, true);
      position += 46 + nameLength + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
      if (!/\.(xml|csv)$/i.test(name) || name.startsWith('__MACOSX')) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const packed = bytes.slice(start, start + size);
      if (method !== 0 && method !== 8) continue;
      const content = method === 0 ? packed : await inflate(packed, left);
      left -= content.length;
      if (left < 0) throw new StatementError('tooBig');
      files.push({ name: name.split('/').at(-1) ?? name, bytes: content });
    }
  } catch (error) {
    throw error instanceof StatementError ? error : new StatementError('unknown');
  }
  return files;
}

/** Stops at `limit`, because a tiny archive can unpack to gigabytes. */
async function inflate(packed: Uint8Array<ArrayBuffer>, limit: number): Promise<Uint8Array> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new StatementError('tooBig');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
