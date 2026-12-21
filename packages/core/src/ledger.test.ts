import { describe, expect, it } from 'vitest';
import { zoneTime } from './calendar.ts';
import { totalBy, totalMs, workCells } from './ledger.ts';
import { rollup } from './rollup.ts';
import type { Attribution, Interval, WorkflowId } from './types.ts';

const LONDON = 'Europe/London';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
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

const MON = zoneTime(LONDON, 2026, 12, 14);
const at = (day: number, hour: number, minute = 0) =>
  zoneTime(LONDON, 2026, 12, 14 + day, hour, minute);

describe('workCells', () => {
  const data = [
    iv(at(0, 9), at(0, 11), 'A', 'observed', 'bank_reconciliation'),
    iv(at(0, 11), at(0, 12), 'B', 'confirmed'),
    iv(at(0, 12), at(0, 12, 30), 'A', 'inferred'),
    iv(at(0, 13), at(0, 13, 30), null, 'unknown', 'tax'),
    iv(at(1, 9), at(1, 10), 'A', 'observed', 'bank_reconciliation'),
  ];

  it('breaks time down by day, client and task', () => {
    expect(workCells(data, MON, MON + 7 * DAY, LONDON)).toEqual([
      { day: MON, orgKey: 'A', workflow: 'bank_reconciliation', ms: 2 * HOUR },
      { day: MON, orgKey: 'B', workflow: 'sales', ms: HOUR },
      { day: MON, orgKey: null, workflow: 'sales', ms: 30 * MIN },
      { day: MON, orgKey: null, workflow: 'tax', ms: 30 * MIN },
      { day: MON + DAY, orgKey: 'A', workflow: 'bank_reconciliation', ms: HOUR },
    ]);
  });

  it('keeps suggested clients out of client figures', () => {
    const cells = workCells(data, MON, MON + 7 * DAY, LONDON);
    expect(totalBy(cells, (c) => c.orgKey).get('A')).toBe(3 * HOUR);
  });

  it('agrees with the monthly totals for the same period', () => {
    const from = at(0, 10);
    const to = at(1, 9, 30);
    const cells = workCells(data, from, to, LONDON);
    const r = rollup(data, from, to);
    expect(totalMs(cells)).toBe(r.activeMs);
    expect(totalMs(cells.filter((c) => c.orgKey !== null))).toBe(r.placedMs);
    const byClient = totalBy(
      cells.filter((c) => c.orgKey !== null),
      (c) => c.orgKey as string,
    );
    expect(byClient).toEqual(r.byClient);
    expect(totalBy(cells, (c) => c.workflow)).toEqual(r.byWorkflow);
  });

  it('clips to the period instead of counting a whole run that only partly falls in it', () => {
    const run = [iv(zoneTime(LONDON, 2026, 11, 30, 22), zoneTime(LONDON, 2026, 12, 1, 1), 'A')];
    const dec = workCells(run, zoneTime(LONDON, 2026, 12, 1), zoneTime(LONDON, 2027, 1, 1), LONDON);
    expect(dec).toEqual([
      { day: zoneTime(LONDON, 2026, 12, 1), orgKey: 'A', workflow: 'sales', ms: HOUR },
    ]);
  });

  it('splits work that runs past midnight', () => {
    const late = [iv(at(2, 23), at(3, 1), 'A')];
    expect(workCells(late, MON, MON + 7 * DAY, LONDON).map((c) => [c.day, c.ms])).toEqual([
      [at(2, 0), HOUR],
      [at(3, 0), HOUR],
    ]);
  });

  it('splits at the practice midnight on the days the clocks change', () => {
    const night = (d: number, h: number) => zoneTime(LONDON, 2026, 10, d, h);
    // 23:00 on 24 October to 02:00 on 26 October, across the 25-hour day.
    const run = [iv(night(24, 23), night(26, 2), 'A')];
    const cells = workCells(run, night(24, 0), night(27, 0), LONDON);
    expect(cells.map((c) => c.ms / HOUR)).toEqual([1, 25, 2]);
  });

  it('counts overlapping or repeated records once', () => {
    const twice = [
      ...data,
      ...data,
      iv(at(0, 9, 30), at(0, 10, 30), 'A', 'observed', 'bank_reconciliation'),
    ];
    expect(workCells(twice, MON, MON + 7 * DAY, LONDON)).toEqual(
      workCells(data, MON, MON + 7 * DAY, LONDON),
    );
  });

  it('adds nothing for a wait between sittings', () => {
    const waited = [iv(at(0, 9), at(0, 10), 'A'), iv(at(3, 9), at(3, 10), 'A')];
    expect(totalMs(workCells(waited, MON, MON + 7 * DAY, LONDON))).toBe(2 * HOUR);
  });

  it('is empty for an empty or inverted period', () => {
    expect(workCells(data, MON, MON, LONDON)).toEqual([]);
    expect(workCells(data, MON + DAY, MON, LONDON)).toEqual([]);
    expect(workCells([], MON, MON + DAY, LONDON)).toEqual([]);
  });
});
