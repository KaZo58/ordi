import { describe, expect, it } from 'vitest';
import { findType } from '../data/catalog';
import type { ISODate } from '../types';
import type { Transaction } from './bank';
import { addDays, addMonths } from './dates';
import { classify, findCycle, findRecurring, withoutExisting } from './recurring';

const TODAY = '2026-12-20';
const pay = (date: ISODate, amount: number, name: string, text = '', account = 'a'): Transaction => ({
  account, date, amount: -amount, currency: 'EUR', name, text,
});
/** `count` payments, the last one on `last`, `step` months apart. */
const every = (step: number, count: number, amount: number, name: string, text = '', last = '2026-12-01') =>
  Array.from({ length: count }, (_, i) => pay(addMonths(last, -step * i), amount, name, text));
const find = (...lists: Transaction[][]) => findRecurring([pay(TODAY, 1, 'Kiosk'), ...lists.flat()], 'EUR');
const short = (list: ReturnType<typeof find>) => list.map((s) => `${s.category}/${s.type} ${s.amount} ${s.cycle}`);

describe('findCycle', () => {
  it('knows all rhythms and allows weekends and a missing payment', () => {
    expect(findCycle(['2026-01-01', '2026-01-08', '2026-01-15'])).toBe('weekly');
    expect(findCycle(['2026-01-30', '2026-03-02', '2026-03-30', '2026-05-04'])).toBe('monthly');
    expect(findCycle(['2026-01-01', '2026-02-01', '2026-04-01', '2026-05-01', '2026-06-01'])).toBe('monthly');
    expect(findCycle(['2026-01-01', '2026-04-01'])).toBe('quarterly');
    expect(findCycle(['2026-01-01', '2026-07-01'])).toBe('semiannual');
    expect(findCycle(['2025-01-02', '2026-01-01'])).toBe('yearly');
    expect(findCycle(['2026-01-01', '2026-01-12', '2026-02-25'])).toBe(null);
    expect(findCycle(['2026-01-01'])).toBe(null);
  });
});

describe('findRecurring', () => {
  it('sorts regular payments into the three categories', () => {
    const list = find(
      every(1, 6, 12.99, 'Netflix International B.V.'),
      every(12, 2, 58.4, 'Beispiel Versicherung AG', 'Privathaftpflicht 123', '2026-11-02'),
      every(1, 3, 74, 'Stadtwerke Musterstadt', 'Abschlag'),
      every(3, 3, 55.08, 'Rundfunk ARD, ZDF, DRadio'),
    );
    expect(short(list)).toEqual([
      'contract/electricity 74 monthly', 'contract/broadcast_fee 55.08 quarterly',
      'subscription/netflix 12.99 monthly', 'insurance/liability 58.4 yearly',
    ]);
    expect(list.every((s) => s.known)).toBe(true);
    expect(list[0]).toMatchObject({ count: 3, firstPayment: '2026-10-01', lastPayment: '2026-12-01' });
  });

  it('leaves out shopping, savings, irregular and ended payments, income and other currencies', () => {
    const weekly = Array.from({ length: 10 }, (_, i) => pay(addDays('2026-12-19', -7 * i), 50 + i, 'Markt am Eck'));
    const income = every(1, 6, -2500, 'Arbeitgeber');
    const dollars = every(1, 6, 10, 'Netflix').map((tx) => ({ ...tx, currency: 'USD' }));
    expect(find(
      weekly, income, dollars,
      every(1, 6, 30, 'REWE Markt 12'),
      every(1, 6, 30, 'Alnatura//Musterstadt/DE'),
      every(1, 6, 30, 'Hans im Glück'),
      every(1, 6, 100, 'Muster Bank', 'Sparplan Fonds'),
      every(1, 6, 9.99, 'Verein der Beispiele', '', '2025-10-01'),
      every(1, 6, 20, 'Max Beispiel', '', '2026-08-01'),
      [pay('2026-12-01', 20, 'Laden'), pay('2026-11-20', 20, 'Laden'), pay('2026-09-02', 20, 'Laden')],
    )).toEqual([]);
  });

  it('shows regular payments it does not recognise, but marks them', () => {
    expect(find(every(1, 3, 20, 'Max Beispiel', 'Danke'))).toMatchObject([{ known: false, type: 'custom', category: 'contract' }]);
    expect(find(every(1, 2, 20, 'Max Beispiel', 'Danke'))).toEqual([]);
  });

  it('finds a steady rhythm with changing amounts and shows the average', () => {
    const bills = [20, 45, 31, 80, 24].map((amount, i) => pay(addMonths('2026-12-01', -3 * i), amount, 'Max Beispiel'));
    expect(find(bills)).toMatchObject([{ cycle: 'quarterly', varies: true, amount: 44, count: 5, uncertain: false }]);
  });

  it('is not confused by one payment out of line', () => {
    const list = [...every(1, 9, 30, 'Beispiel Versicherung'), pay('2026-07-12', 30, 'Beispiel Versicherung')];
    expect(find(list)).toMatchObject([{ cycle: 'monthly', amount: 30, count: 9, uncertain: false }]);
  });

  it('asks about companies it knows when the rhythm is unclear or the last payment is long ago', () => {
    const list = find(
      [pay('2026-05-04', 80, 'Beispiel Versicherung')],
      every(1, 6, 9.99, 'Spotify AB', '', '2026-08-01'),
      [pay('2026-05-04', 80, 'Max Beispiel')],
      [pay('2025-10-04', 80, 'Netflix')],
    );
    expect(short(list)).toEqual(['subscription/spotify 9.99 monthly', 'insurance/custom 80 yearly']);
    expect(list.every((s) => s.uncertain)).toBe(true);
    // Two payments a week apart are no weekly contract.
    expect(find([pay('2026-11-02', 5, 'Netflix'), pay('2026-11-09', 5, 'Netflix')])).toMatchObject([{ cycle: 'monthly', uncertain: true }]);
  });

  it('follows a new price and uses the latest one', () => {
    const old = every(1, 5, 9.99, 'Spotify AB', '', '2026-10-01');
    expect(find(old, every(1, 2, 10.99, 'Spotify AB'))).toMatchObject([{ amount: 10.99, count: 7 }]);
  });

  it('keeps two contracts with the same company apart', () => {
    const list = find(
      every(1, 6, 10, 'Beispiel Versicherung', 'Hausrat'),
      every(1, 6, 12, 'Beispiel Versicherung', 'Rechtsschutz'),
      every(1, 6, 60, 'Beispiel Versicherung', 'Kfz', '2026-12-15'),
    );
    expect(short(list)).toEqual([
      'insurance/car_insurance 60 monthly', 'insurance/legal 12 monthly', 'insurance/household 10 monthly',
    ]);
  });

  it('finds the seller behind a payment service', () => {
    const text = 'PP.1234.PP . Spotify AB, Ihr Einkauf bei Spotify AB, Artikel-7';
    const noise = every(1, 1, 33, 'PayPal Europe S.a.r.l.', 'Ihr Einkauf bei Schuhladen, 1', '2026-11-14');
    expect(find(every(1, 4, 10.99, 'PayPal Europe S.a.r.l.', text), noise)).toMatchObject([{ merchant: 'Spotify AB', type: 'spotify' }]);
  });

  it('ignores transfers between connected accounts', () => {
    const out = every(1, 6, 200, 'Ich Selbst');
    const back = out.map((tx) => ({ ...tx, account: 'b', amount: 200, date: addDays(tx.date, 1) }));
    expect(find(out, back)).toEqual([]);
  });
});

describe('corrections', () => {
  it('sorts payments as the user did before, but only the same kind of payment', () => {
    const household = every(1, 6, 10, 'Beispiel Versicherung', 'Vertrag 1');
    const car = every(1, 6, 60, 'Beispiel Versicherung', 'Kfz', '2026-12-15');
    const landlord = every(1, 6, 700, 'Erika Muster', 'Danke');
    const before = find(household, car, landlord);
    const keyOf = (amount: number) => before.find((s) => s.amount === amount)!.ruleKey;
    const after = findRecurring([...household, ...car, ...landlord], 'EUR', {
      [keyOf(10)]: { category: 'insurance', type: 'household' },
      [keyOf(700)]: { category: 'contract', type: 'rent' },
    });
    expect(short(after)).toEqual([
      'contract/rent 700 monthly', 'insurance/car_insurance 60 monthly', 'insurance/household 10 monthly',
    ]);
    expect(after[0].known).toBe(true);
    // The key stays the same, so a correction can be changed again.
    expect(after[0].ruleKey).toBe(keyOf(700));
  });
});

describe('withoutExisting', () => {
  const entry = { name: 'Netflix', provider: 'Netflix', category: 'subscription', type: 'netflix', amount: 12.99, cycle: 'monthly' } as const;

  it('leaves out what is there already, also after a new price', () => {
    const list = find(every(1, 6, 13.99, 'NETFLIX INTERNATIONAL B.V.'));
    expect(withoutExisting(list, [])).toHaveLength(1);
    expect(withoutExisting(list, [entry])).toEqual([]);
    expect(withoutExisting(list, [{ ...entry, type: 'spotify', name: 'Musik', provider: undefined }])).toHaveLength(1);
  });

  it('counts one entry for one of two contracts with the same company', () => {
    const list = find(every(1, 6, 10, 'Beispiel Versicherung', 'Hausrat'), every(1, 6, 12, 'Beispiel Versicherung', 'Rechtsschutz'));
    const existing = { ...entry, name: 'Recht', provider: 'Beispiel Versicherung', category: 'insurance', type: 'legal', amount: 12 } as const;
    expect(short(withoutExisting(list, [existing]))).toEqual(['insurance/household 10 monthly']);
  });
});

describe('classify', () => {
  it.each([
    ['Muster Energie', 'Strom Abschlag', 'contract', 'electricity'],
    ['Telefonica Germany GmbH', 'Mobilfunk', 'contract', 'mobile'],
    ['Techniker Krankenkasse', '', 'insurance', 'health'],
    ['Beispiel Kranken Versicherung', '', 'insurance', 'private_health'],
    ['Beispiel Versicherung', 'KFZ-Haftpflicht', 'insurance', 'car_insurance'],
    ['Erika Muster', 'Miete Dezember', 'contract', 'rent'],
    ['Turnverein Musterdorf e.V.', 'Beitrag', 'contract', 'membership'],
    ['Fitness Studio', 'Mitgliedsbeitrag', 'contract', 'gym'],
    ['Vermieter Müller', 'Kaltmiete', 'contract', 'rent'],
    ['Feuersozietät Berlin Brandenburg Versicherung AG', 'Wohngebäude', 'insurance', 'building'],
    ['Mainova AG', 'Kunde 123', 'contract', 'custom'],
    ['Lidl Connect', '', 'contract', 'mobile'],
    ['SOS-Kinderdorf e.V. München', '', 'subscription', 'donation'],
    ['SWB', 'Abschlag', 'contract', 'custom'],
    ['Berliner Wasserbetriebe', '', 'contract', 'water'],
    ['INJOY', '', 'contract', 'gym'],
    ['Studienkreis GmbH', '', 'contract', 'education'],
    ['IG Metall Bezirk Nord', '', 'contract', 'membership'],
    ['Helvetia', 'Hausrat', 'insurance', 'household'],
    ['Knappschaft', '', 'insurance', 'health'],
  ])('%s %s', (name, text, category, type) => {
    const kind = classify(name, text);
    expect(kind).toEqual({ category, type });
    if (type !== 'custom') expect(findType(kind!.category, kind!.type)).toBeDefined();
  });

  it('does not guess', () => {
    expect(classify('Max Beispiel', 'Danke')).toBe(null);
    expect(classify('Roland Beispiel', '')).toBe(null); // also the name of an insurer
    expect(classify('Stromberg', '')?.type).toBe('electricity'); // known limit: the user confirms every suggestion
  });
});
