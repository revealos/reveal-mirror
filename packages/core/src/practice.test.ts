import { describe, expect, it } from 'vitest';
import type { WorkLine } from './corrections.ts';
import {
  activityHours,
  addDifference,
  type ClientTotals,
  difference,
  emptyMonth,
  isEmptyTotals,
  monthMs,
  parseMonth,
  practiceCounts,
  practiceTotals,
} from './practice.ts';

const MIN = 60_000;
const line = (orgKey: string | null, activity: string, minutes: number): WorkLine =>
  ({
    day: 0,
    orgKey,
    workflow: 'bank_reconciliation',
    activity,
    source: 'recorded',
    ms: minutes * MIN,
  }) as WorkLine;

const keys = new Map([
  ['xero.mine1', 'xero.P1'],
  ['xero.mine2', 'xero.P2'],
]);

describe('practiceTotals', () => {
  it('sums time per practice client and activity, leaving out the rest', () => {
    expect(
      practiceTotals(
        [
          line('xero.mine1', 'bank_reconciliation', 30),
          line('xero.mine1', 'bank_reconciliation', 15),
          line('xero.mine1', 'finding_invoices', 10),
          line('xero.mine2', 'sales', 20),
          line('xero.before', 'sales', 99),
          line(null, 'client_contact', 5),
        ],
        keys,
      ),
    ).toEqual({
      'xero.P1': { bank_reconciliation: 45 * MIN, finding_invoices: 10 * MIN },
      'xero.P2': { sales: 20 * MIN },
    });
  });
});

describe('adding to the practice total', () => {
  it('adds only what changed since last time, including corrections that take time away', () => {
    const monday: ClientTotals = { 'xero.P1': { bank_reconciliation: 60 * MIN } };
    const tuesday: ClientTotals = {
      'xero.P1': { bank_reconciliation: 40 * MIN, finding_invoices: 20 * MIN },
      'xero.P2': { sales: 30 * MIN },
    };
    expect(difference(monday, {})).toEqual(monday);
    expect(difference(tuesday, monday)).toEqual({
      'xero.P1': { bank_reconciliation: -20 * MIN, finding_invoices: 20 * MIN },
      'xero.P2': { sales: 30 * MIN },
    });
    expect(isEmptyTotals(difference(tuesday, tuesday))).toBe(true);
  });

  it('gives the same total whatever order two Mirrors add in', () => {
    const a1: ClientTotals = { 'xero.P1': { sales: 30 * MIN } };
    const a2: ClientTotals = { 'xero.P1': { sales: 10 * MIN, review: 5 * MIN } };
    const b1: ClientTotals = { 'xero.P1': { sales: 50 * MIN }, 'xero.P2': { tax: 15 * MIN } };

    let one = emptyMonth('2026-12');
    one = addDifference(one, difference(a1, {}));
    one = addDifference(one, difference(b1, {}));
    one = addDifference(one, difference(a2, a1));

    let two = emptyMonth('2026-12');
    two = addDifference(two, difference(b1, {}));
    two = addDifference(two, difference(a1, {}));
    two = addDifference(two, difference(a2, a1));

    expect(one.clients).toEqual(two.clients);
    expect(one.clients).toEqual({
      'xero.P1': { sales: 60 * MIN, review: 5 * MIN },
      'xero.P2': { tax: 15 * MIN },
    });
    expect(monthMs(one)).toBe(80 * MIN);
  });

  it('removes a client once all its time is taken away, and never goes below zero', () => {
    const month = addDifference(emptyMonth('2026-12'), { 'xero.P1': { sales: 10 * MIN } });
    expect(addDifference(month, { 'xero.P1': { sales: -10 * MIN } }).clients).toEqual({});
    expect(addDifference(month, { 'xero.P1': { sales: -25 * MIN } }).clients).toEqual({});
  });

  it('does not change the month it was given', () => {
    const month = addDifference(emptyMonth('2026-12'), { 'xero.P1': { sales: 10 * MIN } });
    addDifference(month, { 'xero.P1': { sales: 5 * MIN } });
    expect(month.clients['xero.P1']?.sales).toBe(10 * MIN);
  });
});

describe('parseMonth', () => {
  it('accepts a month and refuses anything else', () => {
    const month = addDifference(emptyMonth('2026-12'), { 'xero.P1': { sales: MIN } });
    expect(parseMonth(JSON.parse(JSON.stringify(month)), '2026-12')).toEqual(month);
    expect(parseMonth(month, '2026-11')).toBeNull();
    expect(parseMonth({ ...month, clients: { x: { sales: -1 } } }, '2026-12')).toBeNull();
    expect(parseMonth({ ...month, labels: { x: 3 } }, '2026-12')).toBeNull();
    expect(parseMonth('nope', '2026-12')).toBeNull();
  });
});

describe('activityHours', () => {
  it('adds each activity across clients, to a tenth of an hour, with no clients in it', () => {
    const hours = activityHours({
      ...emptyMonth('2026-12'),
      clients: {
        'xero.A': { sales: 90 * 60_000, bank_reconciliation: 20 * 60_000 },
        'xero.B': { sales: 30 * 60_000, payroll: 60_000 },
      },
      contributors: 3,
      labels: { 'xero.A': 'Harbour Bakery' },
    });
    expect(hours).toEqual({ bank_reconciliation: 0.3, sales: 2 });
    expect(JSON.stringify(hours)).not.toMatch(/xero|Harbour|contributors/);
  });
});

describe('practiceCounts', () => {
  const keys = new Map([
    ['xero.dev1', 'xero.P'],
    ['xero.dev2', 'xero.Q'],
  ]);

  it('counts return visits after the first sitting, and each reason given', () => {
    const counts = practiceCounts(
      new Map([
        ['xero.dev1', 3],
        ['xero.dev2', 1],
        ['xero.notInPractice', 4],
      ]),
      [
        { orgKey: 'xero.dev1', reason: 'missing_paperwork' },
        { orgKey: 'xero.dev1', reason: 'missing_paperwork' },
        { orgKey: 'xero.dev2', reason: 'client_query' },
        { orgKey: 'xero.notInPractice', reason: 'other' },
      ],
      keys,
    );
    expect(counts).toEqual({
      'xero.P': { revisits: 2, missing_paperwork: 2 },
      'xero.Q': { client_query: 1 },
    });
  });

  it('adds counts to the month apart from time, and reads months sealed before counts', () => {
    const month = addDifference(
      emptyMonth('2026-12'),
      { 'xero.P': { sales: 60_000 } },
      {
        'xero.P': { revisits: 2 },
      },
    );
    expect(month.counts).toEqual({ 'xero.P': { revisits: 2 } });
    expect(addDifference(month, {}, { 'xero.P': { revisits: -2 } }).counts).toEqual({});
    const { counts: _, ...older } = month;
    expect(parseMonth(older, '2026-12')).toEqual(older);
    expect(parseMonth({ ...month, counts: { 'xero.P': { revisits: 'x' } } }, '2026-12')).toBeNull();
  });
});
