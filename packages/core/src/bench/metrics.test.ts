import { describe, expect, it } from 'vitest';
import { type ClientTerms, figures, profit } from '../profit.ts';
import { SHARED_METRICS } from './contract.ts';
import {
  ACTIVE_CLIENT_MS,
  coverage,
  METRIC_IDS,
  METRICS,
  type MonthInput,
  metricOf,
  peerReadiness,
} from './metrics.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Five clients, 40 hours of client work and 6 of them finding invoices and chasing documents. */
const clients = (): MonthInput['clients'] => ({
  a: { bank_reconciliation: 8 * HOUR, chasing_documents: 2 * HOUR },
  b: { bank_reconciliation: 8 * HOUR, finding_invoices: 2 * HOUR },
  c: { sales: 8 * HOUR, chasing_documents: 2 * HOUR },
  d: { purchases: 6 * HOUR, settings: 3 * HOUR },
  e: { payroll: 4 * HOUR, practice: HOUR },
});
const month = (more: Partial<MonthInput> = {}): MonthInput => ({
  month: '2026-11',
  complete: true,
  clients: clients(),
  counts: { a: { revisits: 6 }, b: { revisits: 4 } },
  contributors: 3,
  mine: true,
  agreed: 3,
  marked: 'all',
  ...more,
});

describe('the figures', () => {
  it('gives 6 hours of chasing out of 40 as 15%', () => {
    expect(METRICS.chasing_share.measure(month())).toEqual({
      ok: true,
      value: 15,
      numerator: 6 * HOUR,
      denominator: 40 * HOUR,
    });
  });

  it('leaves settings, practice work and unknown time out of client work', () => {
    const c = clients();
    c.a = { ...c.a, other: 3 * HOUR, unspecified: HOUR };
    expect(coverage({ clients: c })).toEqual({
      allMs: 48 * HOUR,
      serviceMs: 40 * HOUR,
      unknownMs: 4 * HOUR,
      internalMs: 4 * HOUR,
      active: ['a', 'b', 'c', 'd', 'e'],
    });
    expect(METRICS.chasing_share.measure(month({ clients: c }))).toMatchObject({ value: 15 });
  });

  it('tells a confirmed zero from chasing that nobody marked', () => {
    const none = { a: { sales: 10 * HOUR } };
    expect(METRICS.chasing_share.measure(month({ clients: none }))).toMatchObject({
      ok: true,
      value: 0,
    });
    for (const marked of ['some', 'none', null] as const) {
      expect(METRICS.chasing_share.measure(month({ clients: none, marked }))).toEqual({
        ok: false,
        why: 'tagging_unknown',
      });
      expect(METRICS.chasing_share.measure(month({ marked }))).toEqual({
        ok: false,
        why: 'tagging_unknown',
        atLeast: 15,
      });
    }
  });

  it('gives a reason when there is nothing to divide by', () => {
    expect(METRICS.chasing_share.measure(month({ clients: {} }))).toEqual({
      ok: false,
      why: 'no_time',
    });
    const internal = { a: { settings: HOUR } };
    for (const id of ['chasing_share', 'minutes_per_client'] as const)
      expect(METRICS[id].measure(month({ clients: internal }))).toEqual({
        ok: false,
        why: 'zero_denominator',
      });
  });

  it('gives no figure when over a quarter of the time has no known task', () => {
    const with_ = (other: number) => month({ clients: { a: { sales: 3 * HOUR, other } } });
    expect(METRICS.reconciliation_share.measure(with_(HOUR))).toMatchObject({ ok: true });
    expect(METRICS.reconciliation_share.measure(with_(HOUR + MIN))).toEqual({
      ok: false,
      why: 'too_much_unknown',
    });
  });

  it('counts clients from 15 minutes of work', () => {
    const c = {
      a: { sales: 2 * HOUR },
      b: { sales: ACTIVE_CLIENT_MS },
      c: { sales: ACTIVE_CLIENT_MS - 1 },
    };
    expect(METRICS.minutes_per_client.measure(month({ clients: c }))).toMatchObject({
      value: 67.5,
      denominator: 2,
    });
  });

  it('gives return visits per active client, and no zero for a month without counts', () => {
    expect(METRICS.repeat_visits_per_client.measure(month())).toMatchObject({ value: 2 });
    expect(METRICS.repeat_visits_per_client.measure(month({ counts: {} }))).toMatchObject({
      ok: true,
      value: 0,
    });
    expect(METRICS.repeat_visits_per_client.measure(month({ counts: undefined }))).toEqual({
      ok: false,
      why: 'no_counts',
    });
  });

  it('never takes the lack of a confirmed delay for the lack of delays', () => {
    const own = (more: Partial<MonthInput> = {}) =>
      METRICS.confirmed_delays_per_client.measure(month({ contributors: 1, ...more }));
    expect(own()).toEqual({ ok: false, why: 'none_confirmed' });
    expect(own({ counts: { a: { waits: 5 } } })).toMatchObject({ ok: true, value: 1 });
    expect(own({ counts: undefined })).toEqual({ ok: false, why: 'no_counts' });
  });

  it('has no confirmed delays for a total with anyone else’s time in it', () => {
    for (const more of [{ contributors: 3 }, { contributors: 2 }, { contributors: 1, mine: false }])
      expect(METRICS.confirmed_delays_per_client.measure(month(more))).toEqual({
        ok: false,
        why: 'waits_not_added',
      });
  });

  it('counts purchases, finding, chasing and review as time on documents', () => {
    const c = clients();
    c.e = { ...c.e, review: 3 * HOUR };
    // 6 of purchases, 6 finding and chasing and 3 of review, over five clients.
    expect(METRICS.document_minutes_per_client.measure(month({ clients: c }))).toMatchObject({
      value: 180,
    });
    expect(
      METRICS.document_minutes_per_client.measure(month({ clients: c, marked: null })),
    ).toEqual({ ok: false, why: 'tagging_unknown', atLeast: 180 });
  });

  it('shows what the time went on however few Mirrors there are', () => {
    for (const few of [
      { contributors: 2, mine: true },
      { contributors: 1, mine: true },
      { contributors: 1, mine: false },
    ]) {
      expect(METRICS.chasing_share.measure(month(few))).toMatchObject({ ok: true, value: 15 });
      expect(METRICS.minutes_per_client.measure(month(few))).toMatchObject({ value: 480 });
    }
  });

  it('takes money from the same place as the rest of Mirror, and says what is missing', () => {
    const terms = (client: string, pence: number | null): ClientTerms => ({
      client,
      feePence: pence,
      usedPence: pence,
      assumed: false,
      parts: null,
      whole: true,
      suggestedMs: 0,
    });
    const p = (ratePence: number | null, a: number | null) =>
      profit({
        scope: 'practice',
        ratePence,
        cells: ['a', 'b'].map((client) => ({
          client,
          service: null,
          activity: 'sales',
          source: 'recorded',
          ms: 5 * HOUR,
        })),
        clients: [terms('a', a), terms('b', null)],
      });
    const known = month({ profit: p(5_000, 50_000) });
    expect(METRICS.hourly_revenue.measure(known)).toEqual({
      ok: true,
      value: 10_000,
      numerator: 50_000,
      denominator: 5 * HOUR,
      covered: 0.5,
    });
    expect(figures(p(5_000, 50_000)).hourlyPence).toBe(10_000);
    expect(METRICS.margin_after_labour.measure(known)).toMatchObject({ value: 50, covered: 0.5 });
    expect(METRICS.margin_after_labour.measure(month({ profit: p(null, 50_000) }))).toEqual({
      ok: false,
      why: 'no_staff_cost',
    });
    for (const id of ['hourly_revenue', 'margin_after_labour'] as const)
      expect(METRICS[id].measure(month({ profit: p(5_000, null) }))).toEqual({
        ok: false,
        why: 'no_fees',
      });
  });

  it('never makes up a number of transactions', () => {
    expect(METRICS.minutes_per_100_transactions.measure(month())).toEqual({
      ok: false,
      why: 'no_volume',
    });
    expect(
      METRICS.minutes_per_100_transactions.measure(month({ transactions: 1_200 })),
    ).toMatchObject({ ok: true, value: 200 });
  });

  it('defines every shared figure once, and keeps money and delays on the computer', () => {
    for (const shared of Object.keys(SHARED_METRICS) as (keyof typeof SHARED_METRICS)[]) {
      const m = metricOf(shared);
      expect(`${m.id}@${m.version}`).toBe(shared);
      expect(m.share).toBe(shared);
    }
    const local = METRIC_IDS.filter((id) => METRICS[id].share === null);
    expect(local).toEqual([
      'confirmed_delays_per_client',
      'hourly_revenue',
      'margin_after_labour',
      'minutes_per_100_transactions',
    ]);
  });
});

describe('what may be shared', () => {
  it('gives rounded figures for a whole month everyone agreed to', () => {
    expect(peerReadiness(month())).toEqual({
      stops: [],
      withheld: [],
      values: {
        'chasing_share@1': 15,
        'reconciliation_share@1': 40,
        'repeat_visits_per_client@1': 2,
        'minutes_per_client@1': 480,
        'document_minutes_per_client@1': 150,
      },
    });
  });

  it('leaves out a figure it does not know', () => {
    const r = peerReadiness(month({ marked: 'some', counts: undefined }));
    expect(Object.keys(r.values)).toEqual(['reconciliation_share@1', 'minutes_per_client@1']);
    expect(r.withheld).toEqual([
      { metric: 'chasing_share@1', why: 'tagging_unknown' },
      { metric: 'repeat_visits_per_client@1', why: 'no_counts' },
      { metric: 'document_minutes_per_client@1', why: 'tagging_unknown' },
    ]);
  });

  it.each([
    ['part_month', { complete: false }],
    ['few_mirrors', { contributors: 2, agreed: 2 }],
    ['few_mirrors', { contributors: 1, agreed: 1, mine: false }],
    ['not_agreed', { agreed: 2 }],
    ['not_agreed', { agreed: null }],
    ['few_clients', { clients: { a: { sales: 40 * HOUR } } }],
    [
      'few_hours',
      { clients: Object.fromEntries('abcde'.split('').map((k) => [k, { sales: HOUR }])) },
    ],
  ] as const)('shares nothing: %s', (why, more) => {
    const r = peerReadiness(month(more as Partial<MonthInput>));
    expect(r.stops).toContain(why);
    expect(r.values).toEqual({});
  });

  it('takes a practice of one', () => {
    expect(peerReadiness(month({ contributors: 1, agreed: 1 })).stops).toEqual([]);
  });
});
