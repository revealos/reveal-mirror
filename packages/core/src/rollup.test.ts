import { describe, expect, it } from 'vitest';
import { belowTarget, clientRates, effectiveHourly, medianRate, rollup } from './rollup.ts';
import type { Attribution, Interval, WorkflowId } from './types.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const iv = (
  start: number,
  end: number,
  orgKey: string | null,
  attribution: Attribution = 'observed',
  workflow: WorkflowId = 'sales',
): Interval => ({
  id: `x${start}`,
  start,
  end,
  provider: 'xero',
  orgKey,
  workflow,
  attribution,
  taskSource: 'address',
});

describe('rollup', () => {
  const data = [
    iv(0, 2 * HOUR, 'A', 'observed', 'bank_reconciliation'),
    iv(2 * HOUR, 3 * HOUR, 'B', 'confirmed'),
    iv(3 * HOUR, 3.5 * HOUR, 'A', 'inferred'),
    iv(3.5 * HOUR, 4 * HOUR, null, 'unknown', 'tax'),
  ];

  it('splits placed time from time to check', () => {
    const r = rollup(data, 0, 10 * HOUR);
    expect(r.activeMs).toBe(4 * HOUR);
    expect(r.placedMs).toBe(3 * HOUR);
    expect(r.toCheckMs).toBe(HOUR);
    expect(r.placedMs + r.toCheckMs).toBe(r.activeMs);
  });

  it('gives clients only placed time; inferred time is not counted for the suggested client', () => {
    const r = rollup(data, 0, 10 * HOUR);
    expect(r.byClient.get('A')).toBe(2 * HOUR);
    expect(r.byClient.get('B')).toBe(HOUR);
  });

  it('counts every active minute by workflow', () => {
    const r = rollup(data, 0, 10 * HOUR);
    expect([...r.byWorkflow.values()].reduce((a, b) => a + b, 0)).toBe(r.activeMs);
    expect(r.byWorkflow.get('bank_reconciliation')).toBe(2 * HOUR);
  });

  it('clips to the period', () => {
    const r = rollup(data, HOUR, 2.5 * HOUR);
    expect(r.activeMs).toBe(1.5 * HOUR);
    expect(r.byClient.get('A')).toBe(HOUR);
    expect(r.byClient.get('B')).toBe(0.5 * HOUR);
  });

  it('does not double count overlapping input', () => {
    expect(rollup([...data, ...data], 0, 10 * HOUR).activeMs).toBe(4 * HOUR);
  });
});

describe('per-hour figures', () => {
  it('divides the fee by observed time, in pence', () => {
    expect(effectiveHourly(22_000, 6 * HOUR + 40 * MIN)).toBe(3300);
  });

  it('refuses a figure on too little time', () => {
    expect(effectiveHourly(10_000, 10 * MIN)).toBeNull();
  });

  it('lists clients with a fee, worst first, and counts those below target', () => {
    const byClient = new Map([
      ['A', 6 * HOUR + 40 * MIN],
      ['B', 7.5 * HOUR],
      ['C', 2 * HOUR],
      ['D', 5 * MIN],
    ]);
    const fees = new Map([
      ['A', 22_000],
      ['B', 45_000],
      ['D', 10_000],
    ]);
    const rows = clientRates(byClient, fees);
    expect(rows.map((r) => [r.orgKey, r.perHourPence])).toEqual([
      ['A', 3300],
      ['B', 6000],
    ]);
    expect(belowTarget(rows, 6000)).toEqual({ below: 1, of: 2 });
    expect(medianRate(rows)).toBe(4650);
    expect(medianRate([])).toBeNull();
  });
});
