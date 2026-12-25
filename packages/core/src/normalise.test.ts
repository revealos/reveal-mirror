import { describe, expect, it } from 'vitest';
import { applyResolutions, normalise } from './normalise.ts';
import type { Attribution, Interval } from './types.ts';

const iv = (
  start: number,
  end: number,
  orgKey: string | null,
  attribution: Attribution = 'observed',
): Interval => ({
  id: `x${start}`,
  start,
  end,
  provider: 'xero',
  orgKey,
  workflow: 'sales',
  attribution,
  taskSource: 'address',
});
const brief = (xs: Interval[]) => xs.map((i) => [i.start, i.end, i.orgKey, i.attribution]);

describe('normalise', () => {
  it('drops exact duplicates', () => {
    expect(brief(normalise([iv(0, 10, 'A'), iv(0, 10, 'A')]))).toEqual([[0, 10, 'A', 'observed']]);
  });

  it('merges touching intervals with the same meaning', () => {
    expect(brief(normalise([iv(0, 10, 'A'), iv(10, 20, 'A')]))).toEqual([[0, 20, 'A', 'observed']]);
  });

  it('lets the stronger attribution win where intervals overlap', () => {
    const out = normalise([
      iv(0, 20, null, 'unknown'),
      iv(5, 10, 'A', 'observed'),
      iv(8, 12, 'B', 'confirmed'),
    ]);
    expect(brief(out)).toEqual([
      [0, 5, null, 'unknown'],
      [5, 8, 'A', 'observed'],
      [8, 12, 'B', 'confirmed'],
      [12, 20, null, 'unknown'],
    ]);
  });

  it('drops empty and inverted intervals', () => {
    expect(normalise([iv(5, 5, 'A'), iv(9, 3, 'A')])).toEqual([]);
  });

  it('never totals more than the union of its input', () => {
    const out = normalise([
      iv(0, 10, 'A'),
      iv(5, 15, 'B'),
      iv(14, 30, 'A', 'unknown'),
      iv(2, 4, 'C'),
    ]);
    expect(out.reduce((s, i) => s + i.end - i.start, 0)).toBe(30);
  });
});

describe('applyResolutions', () => {
  it('confirms only the resolved span', () => {
    const out = applyResolutions(
      [iv(0, 60, null, 'unknown')],
      [{ start: 10, end: 40, orgKey: 'A' }],
    );
    expect(brief(out)).toEqual([
      [0, 10, null, 'unknown'],
      [10, 40, 'A', 'confirmed'],
      [40, 60, null, 'unknown'],
    ]);
  });

  it('turns an inferred suggestion into a placement once accepted', () => {
    const out = applyResolutions(
      [iv(0, 30, 'A', 'inferred')],
      [{ start: 0, end: 30, orgKey: 'A' }],
    );
    expect(brief(out)).toEqual([[0, 30, 'A', 'confirmed']]);
  });

  it('leaves time that already has a client where it is', () => {
    const out = applyResolutions(
      [iv(0, 10, null, 'unknown'), iv(10, 20, 'C'), iv(20, 30, 'A', 'inferred')],
      [{ start: 0, end: 30, orgKey: 'A' }],
    );
    expect(brief(out)).toEqual([
      [0, 10, 'A', 'confirmed'],
      [10, 20, 'C', 'observed'],
      [20, 30, 'A', 'confirmed'],
    ]);
  });

  it('replaces an earlier decision about exactly the same time', () => {
    const out = applyResolutions(
      [iv(0, 10, null, 'unknown'), iv(10, 20, 'C'), iv(20, 30, null, 'unknown')],
      [
        { start: 0, end: 30, orgKey: 'A' },
        { start: 0, end: 30, orgKey: 'B' },
      ],
    );
    expect(brief(out)).toEqual([
      [0, 10, 'B', 'confirmed'],
      [10, 20, 'C', 'observed'],
      [20, 30, 'B', 'confirmed'],
    ]);
  });

  it('keeps an earlier decision when a later one spans it', () => {
    const out = applyResolutions(
      [iv(0, 30, null, 'unknown')],
      [
        { start: 10, end: 20, orgKey: 'B' },
        { start: 0, end: 30, orgKey: 'A' },
      ],
    );
    expect(brief(out)).toEqual([
      [0, 10, 'A', 'confirmed'],
      [10, 20, 'B', 'confirmed'],
      [20, 30, 'A', 'confirmed'],
    ]);
  });

  it('never creates time that was not recorded', () => {
    const out = applyResolutions(
      [iv(10, 20, null, 'unknown')],
      [{ start: 0, end: 100, orgKey: 'A' }],
    );
    expect(brief(out)).toEqual([[10, 20, 'A', 'confirmed']]);
  });
});

describe('the kind of page', () => {
  it('is kept, and keeps neighbouring time apart only where it differs', () => {
    const at = (start: number, family?: 'xero_files' | 'xero_home'): Interval => ({
      ...iv(start, start + 10, 'A', 'observed'),
      ...(family ? { family } : {}),
    });
    const out = normalise([at(0, 'xero_files'), at(10, 'xero_files'), at(20, 'xero_home'), at(30)]);
    expect(out.map((i) => [i.start, i.end, i.family])).toEqual([
      [0, 20, 'xero_files'],
      [20, 30, 'xero_home'],
      [30, 40, undefined],
    ]);
    // Overlapping copies count once and keep it too.
    expect(normalise([at(0, 'xero_files'), at(5, 'xero_files')])).toHaveLength(1);
    expect(normalise([at(0)])[0]).not.toHaveProperty('family');
  });
});
