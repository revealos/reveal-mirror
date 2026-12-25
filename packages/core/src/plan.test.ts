import { describe, expect, it } from 'vitest';
import type { WorkLine } from './corrections.ts';
import {
  apportion,
  datedValue,
  linkedTo,
  livePlan,
  nextChange,
  type ServiceFact,
  splitFault,
  splitFee,
  withServices,
} from './plan.ts';

const line = (
  workflow: WorkLine['workflow'],
  ms: number,
  more: Partial<WorkLine> = {},
): WorkLine => ({
  day: 0,
  orgKey: 'a',
  workflow,
  activity: workflow,
  source: 'recorded',
  ms,
  ...more,
});
let n = 0;
const rule = (more: Partial<ServiceFact>): ServiceFact => ({
  kind: 'service',
  id: `s${++n}`,
  ts: n,
  orgKey: null,
  workflow: null,
  activity: null,
  service: null,
  from: null,
  to: null,
  ms: null,
  ...more,
});
const services = (lines: WorkLine[], plan: ServiceFact[], month = '2026-12') =>
  withServices(lines, plan, month).map((l) => [l.service, l.basis, l.ms]);

describe('dated figures', () => {
  const facts = [
    { from: '2026-10', ts: 1, pence: 40_000 },
    { from: '2026-12', ts: 2, pence: 50_000 },
  ];
  it('keeps earlier months as they were', () => {
    const at = (m: string) => datedValue(facts, { pence: 30_000, set: '2026-08' }, m, '2026-12');
    expect(at('2026-12')).toEqual({ pence: 50_000, assumed: false });
    expect(at('2026-11')).toEqual({ pence: 40_000, assumed: false });
    expect(at('2026-09')).toEqual({ pence: 30_000, assumed: false });
    expect(at('2026-07')).toEqual({ pence: 30_000, assumed: true });
  });
  it('does not let a figure for an older month reach past a later one', () => {
    const undated = { pence: 30_000, set: '2026-11' };
    const older = [{ from: '2026-09', ts: 5, pence: 20_000 }];
    expect(datedValue(older, undated, '2026-10', '2026-12')?.pence).toBe(20_000);
    expect(datedValue(older, undated, '2026-12', '2026-12')?.pence).toBe(30_000);
    expect(nextChange(older, undated, '2026-09')).toBe('2026-11');
    expect(nextChange(older, undated, '2026-11')).toBeNull();
  });
  it('says when nothing shows what an older figure was', () => {
    const old = { pence: 30_000, set: null };
    expect(datedValue([], old, '2026-11', '2026-12')?.assumed).toBe(true);
    expect(datedValue([], old, '2026-12', '2026-12')?.assumed).toBe(false);
    expect(datedValue([], null, '2026-12', '2026-12')).toBeNull();
  });
  it('takes the last one given for the same month, and a fee can end', () => {
    const again = [...facts, { from: '2026-12', ts: 3, pence: null }];
    expect(datedValue(again, null, '2026-12', '2026-12')).toBeNull();
  });
});

describe('services', () => {
  it('uses the task where it settles the service and leaves the rest', () => {
    expect(services([line('payroll', 5), line('tax', 6), line('reporting', 7)], [])).toEqual([
      ['payroll', 'task', 5],
      [null, 'none', 6],
      [null, 'none', 7],
    ]);
  });
  it('puts what was said about a client before what was said about a task', () => {
    const plan = [
      rule({ workflow: 'tax', service: 'tax' }),
      rule({ orgKey: 'a', workflow: 'tax', service: 'bookkeeping' }),
    ];
    expect(services([line('tax', 6), line('tax', 4, { orgKey: 'b' })], plan)).toEqual([
      ['bookkeeping', 'confirmed', 6],
      ['tax', 'confirmed', 4],
    ]);
  });
  it("uses a client's usual service only where nothing else does", () => {
    const plan = [rule({ orgKey: 'a', service: 'advisory' })];
    expect(services([line('payroll', 5), line('reporting', 7)], plan)).toEqual([
      ['payroll', 'task', 5],
      ['advisory', 'confirmed', 7],
    ]);
  });
  it('gives part of the time to a service without adding any', () => {
    const plan = [rule({ orgKey: 'a', workflow: 'practice', service: 'accounts', ms: 7 })];
    const lines = [line('practice', 5), line('practice', 6, { day: 1 })];
    expect(services(lines, plan)).toEqual([
      ['accounts', 'confirmed', 5],
      ['accounts', 'confirmed', 2],
      [null, 'none', 4],
    ]);
  });
  it('keeps to its months and can take a service away', () => {
    const plan = [rule({ orgKey: 'a', workflow: 'payroll', service: null, from: '2026-12' })];
    expect(services([line('payroll', 5)], plan)).toEqual([[null, 'none', 5]]);
    expect(services([line('payroll', 5)], plan, '2026-11')).toEqual([['payroll', 'task', 5]]);
  });
  it('gives no service to time without a client', () => {
    expect(services([line('payroll', 5, { orgKey: null })], [])).toEqual([[null, 'none', 5]]);
  });
});

describe('dividing a fee', () => {
  it('adds up for part of a month, the rest included', () => {
    const parts = [
      { service: 'bookkeeping', pence: 3_333 },
      { service: 'payroll', share: 3_333 },
    ];
    const s = splitFee(parts, 10_000, 5_807);
    const total = [...(s?.byService.values() ?? [])].reduce((a, b) => a + b, 0);
    expect(total + (s?.restPence ?? 0)).toBe(5_807);
    expect(s?.restPence).toBeGreaterThan(0);
  });
  it('refuses more than the fee, the same service twice and odd amounts', () => {
    const p = (pence: number, service = 'tax') => ({ service, pence });
    expect(splitFault([p(6_000), { service: 'payroll', share: 4_001 }], 10_000)).toBe('over');
    expect(splitFault([p(6_000), { service: 'payroll', share: 4_000 }], 10_000)).toBeNull();
    expect(splitFault([p(10), p(20)], 10_000)).toBe('twice');
    expect(splitFault([p(-1)], 10_000)).toBe('amount');
    expect(splitFee([p(6_000)], 5_000, 5_000)).toBeNull();
  });
  it('shares whole numbers out exactly', () => {
    expect(apportion(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(apportion(5, [0, 0])).toEqual([0, 0]);
  });
});

describe('linked clients', () => {
  const link = (orgKey: string, to: string) => ({ kind: 'link', id: `l${++n}`, ts: n, orgKey, to });
  it('follows links and undoes them', () => {
    const facts = [link('a', 'b'), link('b', 'c')];
    expect([...linkedTo(livePlan(facts))]).toEqual([
      ['a', 'c'],
      ['b', 'c'],
    ]);
    const undone = { kind: 'withdraw', id: 'w', ts: 99, target: facts[1]?.id };
    expect([...linkedTo(livePlan([...facts, undone]))]).toEqual([['a', 'b']]);
  });
  it('ignores a circle', () => {
    expect(linkedTo(livePlan([link('a', 'b'), link('b', 'a')])).size).toBe(0);
  });
});
