import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { mergeTransactions, parseDay, parseMoney, parseStatement, readStatement } from './statement';

const read = (text: string) => parseStatement(text, 'umsaetze.csv', 'EUR');
const file = (content: BlobPart, name = 'umsaetze.csv') => new File([content], name);

describe('values', () => {
  it('reads amounts as banks write them', () => {
    const cases: [string, number | null][] = [
      ['-1.234,56', -1234.56], ['1,234.56', 1234.56], ["1'234.50", 1234.5], ['12,50-', -12.5], ['−12.5 €', -12.5], ['+3', 3],
      ['1.234', 1234], ['1.234.567', 1234567], ['12,5', 12.5], ['0,125', 0.125], ['-0.99', -0.99], ['', null], ['abc', null], ['1-2', null],
    ];
    for (const [text, value] of cases) expect(parseMoney(text), text).toBe(value);
  });
  it('reads dates', () => {
    expect(['24.12.2026', '24.12.26', '4/1/2026', '2026-12-24 10:11:12', '31.02.2026', 'offen', ''].map(parseDay))
      .toEqual(['2026-12-24', '2026-12-24', '2026-01-04', '2026-12-24', null, null, null]);
  });
});

describe('CSV', () => {
  it('reads the format of Sparkassen (CSV-CAMT)', () => {
    expect(read(
      '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"\n' +
      '"DE00123456780000000001";"03.12.26";"03.12.26";"FOLGELASTSCHRIFT";"Beitrag ""Haus""; 12/26";"X";"Beispiel Versicherung";"DE1";"BIC";"-12,34";"EUR";"Umsatz gebucht"\n' +
      '"DE00123456780000000001";"04.12.26";"04.12.26";"KARTE";"Kiosk";"";"Kiosk";"";"";"-3,00";"EUR";"Umsatz vorgemerkt"\n',
    )).toEqual([{
      account: 'DE00123456780000000001', date: '2026-12-03', amount: -12.34, currency: 'EUR',
      name: 'Beispiel Versicherung', text: 'Beitrag "Haus"; 12/26',
    }]);
  });

  it('reads tables below other lines, with one column for each side (DKB)', () => {
    expect(read(
      '"Girokonto";"DE00"\n"Zeitraum:";"01.01.2026 - 24.12.2026"\n""\n' +
      '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID"\n' +
      '"03.12.26";"03.12.26";"Gebucht";"Max Muster";"Stromwerk";"Abschlag";"Ausgang";"DE1";"-1.074,5";""\n' +
      '"01.12.26";"01.12.26";"Gebucht";"Arbeit GmbH";"Max Muster";"Gehalt";"Eingang";"DE2";"2.000";""\n',
    )).toMatchObject([{ name: 'Stromwerk', amount: -1074.5, currency: 'EUR' }, { name: 'Arbeit GmbH', amount: 2000 }]);
  });

  it('takes the currency next to the amount (ING)', () => {
    expect(read(
      'Umsatzanzeige;Datei erstellt am: 24.12.2026\n\nIBAN;DE00\n\n' +
      'Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung\n' +
      '03.12.2026;03.12.2026;Streaming;Lastschrift;Abo 12;100,00;USD;-9,99;EUR\n',
    )).toMatchObject([{ name: 'Streaming', text: 'Abo 12', amount: -9.99, currency: 'EUR' }]);
  });

  it('reads separate columns for money in and out (Deutsche Bank)', () => {
    expect(read(
      'Buchungstag;Wert;Umsatzart;Begünstigter / Auftraggeber;Verwendungszweck;IBAN;Betrag;Soll;Haben;Währung\n' +
      '3.12.2026;3.12.2026;SEPA;Fitness;Beitrag;DE1;;-29,90;;EUR\n4.12.2026;4.12.2026;SEPA;Arbeit;Lohn;DE1;;;1.500,00;EUR\n',
    )?.map((tx) => tx.amount)).toEqual([-29.9, 1500]);
    expect(read('Datum;Text;Betrag;Soll/Haben\n03.12.2026;Miete;800,00;S\n')).toMatchObject([{ name: 'Miete', amount: -800 }]);
  });

  it('reads several tables and packed texts (comdirect)', () => {
    expect(read(
      ';\n"Umsätze Girokonto";"Zeitraum: 1 Jahr";\n"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";\n' +
      '"offen";"03.12.2026";"Lastschrift";"x";"-1,00";\n' +
      '"03.12.2026";"03.12.2026";"Lastschrift";" Auftraggeber: BEISPIEL AG Buchungstext: Beitrag 12 Ref. 1/2";"-5,00";\n"Alter Kontostand";"1,00 EUR";\n' +
      '"Umsätze Visa-Karte";\n"Buchungstag";"Umsatztag";"Vorgang";"Referenz";"Buchungstext";"Umsatz in EUR";\n"02.12.2026";"01.12.2026";"Visa";"1";"LADEN";"-7,00";\n',
    )).toMatchObject([{ name: 'BEISPIEL AG', text: 'Beitrag 12 Ref. 1/2', amount: -5 }, { text: 'LADEN', amount: -7 }]);
  });

  it('reads English files with commas (N26, Revolut)', () => {
    expect(read(
      '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency"\n' +
      '2026-12-03,2026-12-03,"Music, Inc.",,Card,,Main,-10.99,-12.00,USD\n',
    )).toMatchObject([{ name: 'Music, Inc.', amount: -10.99 }]);
    expect(read(
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n' +
      'CARD,Current,2026-12-01 10:00:00,2026-12-03 10:00:00,Video,-4.99,0.00,EUR,COMPLETED,5\nCARD,Current,2026-12-01 10:00:00,,Shop,-1.00,0.00,EUR,PENDING,5\n',
    )).toMatchObject([{ name: 'Video', date: '2026-12-03', amount: -4.99, currency: 'EUR' }]);
  });

  it('does not guess when a file is something else', async () => {
    expect(read('Name;Alter\nMax;5\n')).toBe(null);
    await expect(readStatement(file('hello'), 'EUR')).rejects.toMatchObject({ kind: 'unknown' });
    await expect(readStatement(file('Datum;Name;Betrag\n'), 'EUR')).rejects.toMatchObject({ kind: 'empty' });
  });

  it('reads files in the old Windows encoding', async () => {
    const bytes = Uint8Array.from('Datum;Empf\xe4nger;Betrag\n03.12.2026;B\xe4cker;-1,00\n', (char) => char.charCodeAt(0));
    expect(await readStatement(file(bytes), 'CHF')).toMatchObject([{ name: 'Bäcker', currency: 'CHF' }]);
  });
});

const camt = (entries: string, iban = 'DE00123456780000000001') => `<?xml version="1.0" encoding="UTF-8"?>
<!-- x --><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><GrpHdr><MsgId>1</MsgId></GrpHdr>
<Rpt><Acct><Id><IBAN>${iban}</IBAN></Id></Acct>${entries}</Rpt></BkToCstmrAcctRpt></Document>`;
const entry = (amount: string, details: string, status = '<Sts><Cd>BOOK</Cd></Sts>', side = 'DBIT') =>
  `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${side}</CdtDbtInd>${status}<BookgDt><Dt>2026-12-03</Dt></BookgDt><NtryDtls>${details}</NtryDtls><AddtlNtryInf>LASTSCHRIFT</AddtlNtryInf></Ntry>`;
const party = (name: string, purpose: string) =>
  `<RltdPties><Dbtr><Pty><Nm>Max Muster</Nm></Pty></Dbtr><Cdtr><Pty><Nm>${name}</Nm></Pty></Cdtr></RltdPties><RmtInf><Ustrd>${purpose}</Ustrd></RmtInf>`;

describe('CAMT', () => {
  it('reads names, texts and direction, and leaves out what is not booked', () => {
    expect(read(camt(
      entry('12.34', `<TxDtls>${party('Haus &amp; Hof &#38; Co', 'Beitrag')}</TxDtls>`) +
      entry('5.00', `<TxDtls>${party('x', 'y')}</TxDtls>`, '<Sts>PDNG</Sts>') +
      entry('99.00', `<TxDtls>${party('x', '')}</TxDtls>`, '<Sts>BOOK</Sts>', 'CRDT'),
    ))).toEqual([
      { account: 'DE00123456780000000001', date: '2026-12-03', amount: -12.34, currency: 'EUR', name: 'Haus & Hof & Co', text: 'Beitrag' },
      { account: 'DE00123456780000000001', date: '2026-12-03', amount: 99, currency: 'EUR', name: 'Max Muster', text: 'LASTSCHRIFT' },
    ]);
  });

  it('splits bookings for several payments only if the parts add up', () => {
    const part = (amount: string, name: string) => `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${amount}</Amt></TxAmt></AmtDtls>${party(name, '')}</TxDtls>`;
    expect(read(camt(entry('30.00', part('10.00', 'A') + part('20.00', 'B'))))?.map((tx) => tx.amount)).toEqual([-10, -20]);
    expect(read(camt(entry('30.00', part('10.00', 'A') + part('5.00', 'B'))))?.map((tx) => tx.amount)).toEqual([-30]);
  });

  it('ignores other XML', () => {
    expect(read('<?xml version="1.0"?><Document><Other/></Document>')).toBe(null);
  });
});

/** A ZIP archive with the given files. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    list.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...list, end]));
}

describe('ZIP', () => {
  it('reads all statements in it and counts overlapping days once', async () => {
    const day = camt(entry('1.00', `<TxDtls>${party('A', '')}</TxDtls>`));
    const other = camt(entry('2.00', `<TxDtls>${party('B', '')}</TxDtls>`));
    const list = await readStatement(file(zip([['a/1.xml', day], ['2.xml', day], ['3.xml', other], ['notes.txt', 'x']]), 'x.zip'), 'EUR');
    expect(list.map((tx) => tx.name).sort()).toEqual(['A', 'B']);
  });
  it('refuses broken archives and those that unpack to far too much', async () => {
    await expect(readStatement(file('PK\x03\x04 broken', 'x.zip'), 'EUR')).rejects.toMatchObject({ kind: 'unknown' });
    const bomb = zip([['1.csv', '0'.repeat(61 * 1024 * 1024)]]);
    expect(bomb.length).toBeLessThan(200_000);
    await expect(readStatement(file(bomb, 'x.zip'), 'EUR')).rejects.toMatchObject({ kind: 'tooBig' });
  });
});

describe('mergeTransactions', () => {
  const tx = (account: string, amount = -5) => ({ account, date: '2026-12-03', amount, currency: 'EUR', name: 'A', text: '' });
  it('leaves out what is known, but keeps equal payments and other accounts', () => {
    const iban = 'DE00123456780000000001';
    const other = 'DE00123456780000000002';
    expect(mergeTransactions([tx(iban)], [tx(iban), tx(iban)])).toHaveLength(2);
    expect(mergeTransactions([tx(iban)], [tx(other)])).toHaveLength(2);
    expect(mergeTransactions([tx('k1')], [tx(iban)])).toHaveLength(1);
    expect(mergeTransactions([tx('file:a.csv')], [tx('file:b.csv'), tx('file:b.csv', -6)])).toHaveLength(2);
  });
});
