import { describe, expect, it } from 'vitest';
import { zoneTime } from './calendar.ts';
import { type Correction, correctedWork, type WorkLine } from './corrections.ts';
import type { Interval, WorkflowId } from './types.ts';

const LONDON = 'Europe/London';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MON = zoneTime(LONDON, 2026, 12, 14);
const WEEK_END = MON + 7 * DAY;
const at = (day: number, hour: number, minute = 0) =>
  zoneTime(LONDON, 2026, 12, 14 + day, hour, minute);

const iv = (
  start: number,
  end: number,
  orgKey: string | null,
  workflow: WorkflowId = 'bank_reconciliation',
  attribution: Interval['attribution'] = 'observed',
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

let n = 0;
const fact = <T extends Correction['kind']>(
  kind: T,
  rest: Omit<Extract<Correction, { kind: T }>, 'kind' | 'id' | 'ts'>,
): Extract<Correction, { kind: T }> =>
  ({ kind, id: `c${++n}`, ts: 1_000 + n, ...rest }) as Extract<Correction, { kind: T }>;

const abc = { day: MON, orgKey: 'abc', workflow: 'bank_reconciliation' as const };
// Monday: ABC Ltd, 2h 30m of bank reconciliation.
const monday = [iv(at(0, 9), at(0, 11, 30), 'abc')];
const week = (intervals: Interval[], facts: Correction[]) =>
  correctedWork(intervals, facts, MON, WEEK_END, LONDON);
const short = (lines: WorkLine[]) => lines.map((l) => [l.orgKey, l.activity, l.source, l.ms / MIN]);
const dayTotal = (lines: WorkLine[], day: number) =>
  lines.filter((l) => l.day === day).reduce((s, l) => s + l.ms, 0);

describe('correctedWork', () => {
  it('leaves recorded time as it is without corrections', () => {
    expect(short(week(monday, []).lines)).toEqual([
      ['abc', 'bank_reconciliation', 'recorded', 150],
    ]);
  });

  it('splits 45 minutes off to finding invoices and keeps the day at 2h 30m', () => {
    const split = fact('split', { cell: abc, activity: 'finding_invoices', ms: 45 * MIN });
    const r = week(monday, [split]);
    expect(short(r.lines)).toEqual([
      ['abc', 'bank_reconciliation', 'recorded', 105],
      ['abc', 'finding_invoices', 'allocated', 45],
    ]);
    expect(dayTotal(r.lines, MON)).toBe(150 * MIN);
  });

  it('undoes a split when it is withdrawn', () => {
    const split = fact('split', { cell: abc, activity: 'finding_invoices', ms: 45 * MIN });
    const undo = fact('withdraw', { target: split.id });
    expect(week(monday, [split, undo])).toEqual(week(monday, []));
  });

  it('never splits off more than the cell holds', () => {
    const r = week(monday, [
      fact('split', { cell: abc, activity: 'review', ms: 2 * HOUR }),
      fact('split', { cell: abc, activity: 'correcting_errors', ms: 2 * HOUR }),
    ]);
    expect(short(r.lines)).toEqual([
      ['abc', 'correcting_errors', 'allocated', 30],
      ['abc', 'review', 'allocated', 120],
    ]);
  });

  it('replaces recorded time that a timed offline call overlaps', () => {
    // A tab left open 10:00 to 11:00 while a 30-minute call starts at 10:30.
    const open = [iv(at(0, 10), at(0, 11), 'abc')];
    const call = fact('manual', {
      day: MON,
      start: at(0, 10, 30),
      ms: 30 * MIN,
      orgKey: 'abc',
      activity: 'client_contact',
    });
    const r = week(open, [call]);
    expect(short(r.lines)).toEqual([
      ['abc', 'bank_reconciliation', 'recorded', 30],
      ['abc', 'client_contact', 'manual', 30],
    ]);
    expect(dayTotal(r.lines, MON)).toBe(HOUR);
    expect(r.replacedMs).toBe(30 * MIN);
  });

  it('adds offline work without a start time as an allocation to the day', () => {
    const r = week(monday, [
      fact('manual', { day: MON + DAY, start: null, ms: 20 * MIN, orgKey: 'abc', activity: 'tax' }),
    ]);
    expect(r.lines.at(-1)).toMatchObject({ day: MON + DAY, workflow: 'tax', source: 'manual' });
    expect(r.replacedMs).toBe(0);
  });

  it('excludes a whole cell or part of one, named activities last', () => {
    const split = fact('split', { cell: abc, activity: 'finding_invoices', ms: 45 * MIN });
    const part = week(monday, [split, fact('exclude', { cell: abc, ms: 2 * HOUR })]);
    expect(short(part.lines)).toEqual([['abc', 'finding_invoices', 'allocated', 30]]);
    expect(part.excludedMs).toBe(2 * HOUR);
    const all = week(monday, [split, fact('exclude', { cell: abc, ms: null })]);
    expect(all.lines).toEqual([]);
    expect(all.excludedMs).toBe(150 * MIN);
  });

  it('moves a cell to another client or task, and time to check to a client', () => {
    const toCheck = [iv(at(1, 9), at(1, 10), 'abc', 'sales', 'inferred')];
    const r = week(
      [...monday, ...toCheck],
      [
        fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'purchases' }),
        fact('reassign', {
          cell: { day: MON + DAY, orgKey: null, workflow: 'sales' },
          orgKey: 'abc',
          workflow: 'sales',
        }),
      ],
    );
    expect(short(r.lines)).toEqual([
      ['xyz', 'purchases', 'recorded', 150],
      ['abc', 'sales', 'recorded', 60],
    ]);
  });

  it('keeps a split through a later move to another client', () => {
    const r = week(monday, [
      fact('split', { cell: abc, activity: 'finding_invoices', ms: 45 * MIN }),
      fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' }),
    ]);
    expect(short(r.lines)).toEqual([
      ['xyz', 'bank_reconciliation', 'recorded', 105],
      ['xyz', 'finding_invoices', 'allocated', 45],
    ]);
  });

  it('keeps reasons apart: they add no time', () => {
    const reason = fact('reason', { day: MON, orgKey: 'abc', reason: 'missing_paperwork' });
    const r = week(monday, [reason]);
    expect(r.lines).toEqual(week(monday, []).lines);
    expect(r.reasons).toEqual([reason]);
  });

  it('never names an activity from a repeat visit alone', () => {
    const visits = [iv(at(0, 9), at(0, 9, 20), 'abc'), iv(at(0, 15), at(0, 15, 20), 'abc')];
    const r = week(visits, []);
    expect(r.lines.every((l) => l.activity === l.workflow)).toBe(true);
    expect(r.lines.some((l) => l.activity === 'chasing_documents')).toBe(false);
  });

  it('ignores corrections for days outside the period and other kinds of fact', () => {
    const lastWeek = { ...abc, day: MON - 7 * DAY };
    const r = correctedWork(
      monday,
      [
        fact('split', { cell: lastWeek, activity: 'review', ms: HOUR }),
        { kind: 'state' },
      ] as Correction[],
      MON,
      WEEK_END,
      LONDON,
    );
    expect(r).toEqual(week(monday, []));
  });
});
