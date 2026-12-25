import { describe, expect, it } from 'vitest';
import type { Activity } from './corrections.ts';
import type { FeePart } from './plan.ts';
import {
  type ClientTerms,
  couldTurn,
  figures,
  nextStep,
  type ProfitCell,
  profit,
  released,
  rowsBy,
  unsplitPence,
  withParts,
  withPlaced,
} from './profit.ts';

const HOUR = 3_600_000;
const cell = (
  client: string | null,
  service: string | null,
  hours: number,
  activity: Activity = 'transactions',
): ProfitCell => ({ client, service, activity, source: 'recorded', ms: hours * HOUR });
const terms = (client: string, pounds: number | null, more: Partial<ClientTerms> = {}) => ({
  client,
  feePence: pounds === null ? null : pounds * 100,
  usedPence: pounds === null ? null : pounds * 100,
  assumed: false,
  parts: null,
  whole: true,
  suggestedMs: 0,
  ...more,
});
const gbp = (service: string, pounds: number): FeePart => ({ service, pence: pounds * 100 });

const A_SPLIT = [gbp('bookkeeping', 400), gbp('payroll', 200), gbp('advisory', 400)];
/** A closed month at £50 an hour: two clients, three services, every fee split confirmed. */
const month = (parts: FeePart[] | null = A_SPLIT) =>
  profit({
    scope: 'device',
    ratePence: 5000,
    cells: [
      cell('A', 'bookkeeping', 8),
      cell('A', 'bookkeeping', 3, 'chasing_documents'),
      cell('A', 'payroll', 1.6, 'payroll'),
      cell('A', 'advisory', 2, 'reporting'),
      cell('B', 'bookkeeping', 6),
    ],
    clients: [terms('A', 1000, { parts }), terms('B', 600, { parts: [gbp('bookkeeping', 600)] })],
  });

describe('a fixed-fee month', () => {
  it('agrees by client, by service and for the practice', () => {
    const p = month();
    const at = (where: object) => {
      const f = figures(p, where);
      return [f.feePence, f.labourPence, f.contributionPence, f.margin];
    };
    expect(at({ client: 'A', service: 'bookkeeping' })).toEqual([40_000, 55_000, -15_000, -0.375]);
    expect(at({ client: 'A', service: 'payroll' })).toEqual([20_000, 8_000, 12_000, 0.6]);
    expect(at({ client: 'A', service: 'advisory' })).toEqual([40_000, 10_000, 30_000, 0.75]);
    expect(at({ client: 'B', service: 'bookkeeping' })).toEqual([60_000, 30_000, 30_000, 0.5]);
    expect(at({ client: 'A' })).toEqual([100_000, 73_000, 27_000, 0.27]);
    expect(at({ service: 'bookkeeping' })).toEqual([100_000, 85_000, 15_000, 0.15]);
    expect(at({})).toEqual([160_000, 103_000, 57_000, 0.35625]);
  });

  it('reaches each cell with the same figures from either side', () => {
    const p = month();
    for (const c of rowsBy(p, 'client')) {
      for (const s of rowsBy(p, 'service', { client: c.key })) {
        const other = rowsBy(p, 'client', { service: s.key }).find((r) => r.key === c.key);
        expect(other?.figures).toEqual(s.figures);
      }
    }
  });

  it('gives the package and no service margin without a split', () => {
    const p = month(null);
    expect(figures(p, { client: 'A' }).contributionPence).toBe(27_000);
    const own = figures(p, { client: 'A', service: 'bookkeeping' });
    expect(own).toMatchObject({ contributionPence: null, margin: null, labourPence: 55_000 });
    expect(own.feePence).toBeNull();
    const all = figures(p, { service: 'bookkeeping' });
    expect(all).toMatchObject({ contributionPence: null, margin: null });
    expect(all.known).toMatchObject({ clients: 1, contributionPence: 30_000 });
    expect(all.gaps).toEqual([{ client: 'A', reason: 'split', ms: 11 * HOUR }]);
    expect(unsplitPence(p, 'A')).toBe(100_000);
    expect(figures(p).contributionPence).toBe(57_000);
  });

  it('moves the loss and earns nothing when the split changes', () => {
    const before = month();
    const after = withParts(before, 'A', [
      gbp('bookkeeping', 550),
      gbp('payroll', 200),
      gbp('advisory', 250),
    ]);
    expect(figures(after, { client: 'A', service: 'bookkeeping' })).toMatchObject({
      contributionPence: 0,
      margin: 0,
    });
    expect(figures(after, { client: 'A', service: 'advisory' }).contributionPence).toBe(15_000);
    expect(figures(after).contributionPence).toBe(57_000);
    expect(figures(before).contributionPence).toBe(57_000);
  });

  it('works out what half the chasing would free', () => {
    expect(
      released(month(), { client: 'A', service: 'bookkeeping' }, ['chasing_documents'], 0.5),
    ).toEqual({ ms: 1.5 * HOUR, worthPence: 7_500, beforePence: -15_000, afterPence: -7_500 });
  });
});

describe('what is missing', () => {
  it('shows how far time still to place could move a job', () => {
    const p = profit({
      scope: 'device',
      ratePence: 5000,
      cells: [cell('A', 'payroll', 2), cell('A', null, 2, 'practice')],
      clients: [terms('A', 160, { parts: [gbp('payroll', 160)] })],
    });
    const f = figures(p, { client: 'A', service: 'payroll' });
    expect([f.lowPence, f.contributionPence]).toEqual([-4_000, 6_000]);
    expect(couldTurn(f)).toBe(true);
    const placed = withPlaced(p, 'A', 'payroll', 2 * HOUR);
    expect(figures(placed, { client: 'A', service: 'payroll' })).toMatchObject({
      contributionPence: -4_000,
      lowPence: null,
    });
    expect(figures(placed).ms).toBe(figures(p).ms);
  });

  it('never takes part of the work away from a whole fee', () => {
    const p = profit({
      scope: 'device',
      ratePence: 5000,
      cells: [cell('A', 'bookkeeping', 2), cell('B', 'bookkeeping', 4)],
      clients: [terms('A', 1000, { whole: false }), terms('B', 600)],
    });
    expect(figures(p, { client: 'A' })).toMatchObject({ contributionPence: null, margin: null });
    expect(figures(p)).toMatchObject({ contributionPence: null, feePence: 160_000 });
    expect(figures(p).known).toMatchObject({ clients: 1, contributionPence: 40_000 });
    expect(nextStep(figures(p))).toMatchObject({ client: 'A', reason: 'coverage' });
  });

  it('keeps time and cost without a fee, and fees without a cost', () => {
    const cells = [cell('A', 'bookkeeping', 2)];
    const noFee = profit({ scope: 'device', ratePence: 5000, cells, clients: [terms('A', null)] });
    expect(figures(noFee, { client: 'A' })).toMatchObject({
      ms: 2 * HOUR,
      labourPence: 10_000,
      feePence: null,
      contributionPence: null,
      gaps: [{ reason: 'fee' }],
    });
    const noRate = profit({ scope: 'device', ratePence: null, cells, clients: [terms('A', 90)] });
    expect(figures(noRate, { client: 'A' })).toMatchObject({
      labourPence: null,
      feePence: 9_000,
      hourlyPence: 4_500,
      contributionPence: null,
      gaps: [{ reason: 'rate' }],
    });
  });

  it('shows a known loss and no percentage on a fee of zero', () => {
    const p = profit({
      scope: 'device',
      ratePence: 5000,
      cells: [cell('A', 'bookkeeping', 2)],
      clients: [terms('A', 0)],
    });
    for (const where of [{ client: 'A' }, { client: 'A', service: 'bookkeeping' }])
      expect(figures(p, where)).toMatchObject({ contributionPence: -10_000, margin: null });
  });

  it('knows a service has no fee when the others take all of it', () => {
    const cells = [cell('A', 'tax', 1)];
    const at = (parts: FeePart[]) =>
      figures(
        profit({ scope: 'device', ratePence: 5000, cells, clients: [terms('A', 100, { parts })] }),
        { client: 'A', service: 'tax' },
      );
    expect(at([gbp('payroll', 100)])).toMatchObject({ feePence: 0, contributionPence: -5_000 });
    expect(at([gbp('payroll', 60)])).toMatchObject({ feePence: null, contributionPence: null });
  });

  it('does not count a fee as earned when no time was recorded', () => {
    const p = profit({
      scope: 'practice',
      ratePence: 5000,
      cells: [cell('A', 'bookkeeping', 1)],
      clients: [terms('A', 100), terms('B', 500)],
    });
    expect(figures(p)).toMatchObject({ feePence: 60_000, contributionPence: null });
    expect(figures(p).known.contributionPence).toBe(5_000);
    expect(figures(p).gaps).toEqual([{ client: 'B', reason: 'no-time', ms: 0 }]);
  });

  it('is not held up by a client with a fee of zero and no time', () => {
    const { input } = month();
    const and = (pounds: number) =>
      figures(profit({ ...input, clients: [...input.clients, terms('Z', pounds)] }));
    expect(and(0).contributionPence).toBe(figures(month()).contributionPence);
    expect(and(1).gaps).toContainEqual({ client: 'Z', reason: 'no-time', ms: 0 });
  });

  it('gives activities time and cost and never a margin', () => {
    const f = figures(month(), { activity: 'chasing_documents' });
    expect(f).toMatchObject({ ms: 3 * HOUR, labourPence: 15_000, feePence: null, margin: null });
  });
});

describe('adding up', () => {
  it('reconciles odd pence and minutes for every filter', () => {
    const services = ['bookkeeping', 'payroll', 'tax', null];
    const activities: Activity[] = ['transactions', 'review', 'chasing_documents'];
    const cells: ProfitCell[] = [];
    let seed = 7;
    const next = () => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed;
    };
    for (const client of ['A', 'B', 'C', null])
      for (const service of services)
        for (const activity of activities)
          cells.push({ client, service, activity, source: 'recorded', ms: 1 + (next() % 900_001) });
    const p = profit({
      scope: 'device',
      ratePence: 3_333,
      cells,
      clients: ['A', 'B', 'C'].map((c) => terms(c, 99.99)),
    });
    const total = figures(p);
    expect(total.ms).toBe(cells.reduce((s, c) => s + c.ms, 0));
    for (const by of ['client', 'service', 'activity'] as const) {
      const rows = rowsBy(p, by);
      expect(rows.reduce((s, r) => s + r.figures.ms, 0)).toBe(total.ms);
      expect(rows.reduce((s, r) => s + (r.figures.labourPence ?? 0), 0)).toBe(total.labourPence);
      for (const row of rows)
        for (const then of ['client', 'service', 'activity'] as const) {
          if (then === by) continue;
          const inner = rowsBy(p, then, { [by]: row.key });
          expect(inner.reduce((s, r) => s + (r.figures.labourPence ?? 0), 0)).toBe(
            row.figures.labourPence,
          );
        }
    }
  });
});
