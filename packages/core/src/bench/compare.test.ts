import { describe, expect, it } from 'vitest';
import { byTool, comparePeers, elsewhere } from './compare.ts';
import { type Cell, checkRelease, RELEASE_RULES, type Release, type Traits } from './contract.ts';
import type { Measured } from './metrics.ts';

const traits: Traits = { mix: 'bookkeeping', size: '2-5' };
const release = (period: string, cells: Cell[], kind: Release['kind'] = 'peer'): Release => {
  const r = checkRelease({ v: 1, kind, period, built: '2026-12-16', rules: RELEASE_RULES, cells });
  if (!r) throw new Error('not a release');
  return r;
};
const chasing = (path: string[], median: number, more: Partial<Cell> = {}): Cell => ({
  metric: 'chasing_share@1',
  path,
  practices: '20-49',
  median,
  ...more,
});
const own =
  (value: number, months = ['2026-11']) =>
  (m: string): Measured | null =>
    months.includes(m) ? { ok: true, value, numerator: value, denominator: 100 } : null;
const compare = (releases: Release[], value = 15, month = '2026-11') =>
  comparePeers('chasing_share@1', month, own(value), traits, releases);

describe('beside similar practices', () => {
  it('puts 15% five points above a median of 10%, and half as much again', () => {
    expect(compare([release('2026-11', [chasing(['bookkeeping', '2-5'], 10)])])).toEqual({
      state: 'compared',
      group: {
        path: ['bookkeeping', '2-5'],
        broadened: false,
        practices: '20-49',
        period: '2026-11',
        built: '2026-12-16',
      },
      moved: false,
      own: 15,
      median: 10,
      gap: 5,
      relative: 50,
      side: 'above',
      middle: null,
    });
  });

  it('says when the group is wider than the practice’s own', () => {
    const wide = chasing(['bookkeeping'], 10);
    const other = chasing(['accounts_tax', '2-5'], 5);
    const neighbour = chasing(['bookkeeping', '6-15'], 5);
    expect(compare([release('2026-11', [other, neighbour, wide])])).toMatchObject({
      group: { path: ['bookkeeping'], broadened: true },
      median: 10,
    });
  });

  it('has nothing to say without a group, and never uses another kind of practice', () => {
    expect(compare([])).toEqual({ state: 'none' });
    expect(compare([release('2026-11', [chasing(['accounts_tax'], 5)])])).toEqual({
      state: 'none',
    });
    expect(comparePeers('chasing_share@1', '2026-11', own(15), null, [])).toEqual({
      state: 'no_traits',
    });
  });

  it('places a figure against the middle half only when that was published', () => {
    const cell = chasing(['bookkeeping'], 10, { practices: '50-99', middle: [7.5, 15] });
    const place = (value: number) => compare([release('2026-11', [cell])], value);
    expect(place(15)).toMatchObject({ middle: { place: 'within' }, side: 'above' });
    expect(place(16)).toMatchObject({ middle: { place: 'above' } });
    expect(place(5)).toMatchObject({ middle: { place: 'below' }, gap: -5, relative: -50 });
    expect(place(10.5)).toMatchObject({ side: 'level' });
  });

  it('compares the same month on both sides, and says when that is another one', () => {
    const older = release('2026-10', [chasing(['bookkeeping'], 10)]);
    expect(
      comparePeers('chasing_share@1', '2026-11', own(20, ['2026-10']), traits, [older]),
    ).toMatchObject({ state: 'compared', moved: true, own: 20, group: { period: '2026-10' } });
    expect(compare([older])).toMatchObject({ state: 'no_own', why: 'no_month', median: 10 });
  });

  it('passes on why its own figure is missing', () => {
    const r = comparePeers(
      'chasing_share@1',
      '2026-11',
      () => ({ ok: false, why: 'tagging_unknown', atLeast: 12 }),
      traits,
      [release('2026-11', [chasing(['bookkeeping'], 10)])],
    );
    expect(r).toMatchObject({ state: 'no_own', why: 'tagging_unknown' });
  });

  it('has no percentage of a median of nothing', () => {
    expect(compare([release('2026-11', [chasing(['bookkeeping'], 0)])])).toMatchObject({
      gap: 15,
      relative: null,
    });
  });

  it('lists applications by name, for the same work and a like amount of it', () => {
    const cell = (path: string[], median: number): Cell => ({
      metric: 'document_minutes_per_client@1',
      path,
      practices: '20-49',
      median,
    });
    const r = release('2026-11', [
      cell(['bookkeeping', '500-2000', 'reveal'], 120),
      cell(['bookkeeping', '500-2000', 'dext'], 150),
      cell(['bookkeeping', 'over_2000', 'apron'], 90),
      cell(['bookkeeping', '500-2000'], 120),
    ]);
    const tools = byTool('2026-11', { ...traits, volume: '500-2000', capture: 'dext' }, [r]);
    expect(tools?.tools.map((t) => t.tool)).toEqual(['dext', 'reveal']);
    expect(byTool('2026-11', traits, [r])).toBeNull();
  });
});

describe('what happened elsewhere', () => {
  const cell = (path: string[], median: number, more: Partial<Cell> = {}): Cell => ({
    metric: 'chasing_share@1',
    path,
    practices: '20-49',
    median,
    ...more,
  });

  it('shows no change and worse results as they are', () => {
    const r = release(
      '2026-H2',
      [
        cell(['request_cadence', 'bookkeeping'], 0),
        cell(['process', 'bookkeeping'], 15, {
          practices: '50-99',
          middle: [-10, 30],
          unusable: 40,
        }),
      ],
      'outcome',
    );
    expect(elsewhere('chasing_share@1', ['request_cadence', 'bookkeeping'], [r])).toMatchObject({
      median: 0,
      unusable: null,
    });
    expect(elsewhere('chasing_share@1', ['process', 'bookkeeping'], [r])).toMatchObject({
      median: 15,
      middle: [-10, 30],
      unusable: 40,
    });
    expect(elsewhere('minutes_per_client@1', ['process', 'bookkeeping'], [r])).toBeNull();
  });

  it('sets a change of software beside the same application only', () => {
    const job = (path: string[], median: number): Cell => ({
      ...cell(path, median),
      metric: 'job_minutes@1',
    });
    const wide = release('2026-H2', [job(['software_added', 'bookkeeping'], -20)], 'outcome');
    const path = ['software_added', 'bookkeeping', 'dext'];
    expect(elsewhere('job_minutes@1', path, [wide])).toBeNull();
    const same = release('2026-H2', [job(path, 5)], 'outcome');
    expect(elsewhere('job_minutes@1', [...path, 'hubdoc'], [same])).toMatchObject({
      median: 5,
      group: { broadened: true },
    });
  });
});
