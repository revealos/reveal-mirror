import { describe, expect, it } from 'vitest';
import type { Interval } from './types.ts';
import { visitsIn } from './visits.ts';

const MIN = 60_000;
const iv = (start: number, end: number): Interval => ({
  id: `x${start}`,
  start,
  end,
  provider: 'xero',
  orgKey: 'a',
  workflow: 'sales',
  attribution: 'observed',
  taskSource: 'address',
});
const visits = (...list: Interval[]) => visitsIn(list, 0, 600 * MIN).get('a') ?? 0;

describe('visitsIn', () => {
  it('counts sittings a longer break apart', () => {
    expect(visits(iv(0, 5 * MIN), iv(20 * MIN, 25 * MIN), iv(90 * MIN, 95 * MIN))).toBe(2);
  });

  it('does not count a glance, but adds up short pieces of one sitting', () => {
    expect(visits(iv(0, 5 * MIN), iv(90 * MIN, 90 * MIN + 2_000))).toBe(1);
    expect(visits(iv(0, 40_000), iv(2 * MIN, 2 * MIN + 40_000))).toBe(1);
  });
});
