import { describe, expect, it } from 'vitest';
import { dayStart, zoneParts, zoneTime } from './calendar.ts';
import {
  type Correction,
  correctedIntervals,
  correctedWork,
  type WorkLine,
} from './corrections.ts';
import { workCells } from './ledger.ts';
import type { Interval, WorkflowId } from './types.ts';
import { visitsIn } from './visits.ts';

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
/** A correction made after the week it is about, unless `ts` says otherwise. */
const fact = <T extends Correction['kind']>(
  kind: T,
  rest: Omit<Extract<Correction, { kind: T }>, 'kind' | 'id' | 'ts'>,
): Extract<Correction, { kind: T }> =>
  ({ kind, id: `c${++n}`, ts: WEEK_END + n, ...rest }) as Extract<Correction, { kind: T }>;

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

  it('moves back only what was moved, and the rest when moved again', () => {
    const both = [
      iv(at(0, 9), at(0, 10), 'abc'),
      iv(at(0, 11), at(0, 11, 30), 'xyz'),
      iv(at(0, 12), at(0, 12, 20), 'xyz', 'sales'),
    ];
    const xyz = { ...abc, orgKey: 'xyz' };
    const there = fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' });
    const move = { cell: xyz, orgKey: 'abc', workflow: 'transactions' as const };
    const back = () => fact('reassign', { ...move, onlyMoved: true });
    const facts = [there, back()];
    expect(short(week(both, facts).lines)).toEqual([
      ['abc', 'transactions', 'recorded', 60],
      ['xyz', 'bank_reconciliation', 'recorded', 30],
      ['xyz', 'sales', 'recorded', 20],
    ]);
    expect(short(week(both, [...facts, back()]).lines)).toEqual([
      ['abc', 'transactions', 'recorded', 90],
      ['xyz', 'sales', 'recorded', 20],
    ]);
    // A move made before this was so still gives the figures it gave then.
    expect(short(week(both, [there, fact('reassign', move)]).lines)).toEqual([
      ['abc', 'transactions', 'recorded', 90],
      ['xyz', 'sales', 'recorded', 20],
    ]);
  });

  it('puts a task back only on the time that was given another', () => {
    const both = [iv(at(0, 9), at(0, 10), 'abc'), iv(at(0, 11), at(0, 11, 30), 'abc', 'sales')];
    const sales = { ...abc, workflow: 'sales' as const };
    const r = week(both, [
      fact('reassign', { cell: abc, orgKey: 'abc', workflow: 'sales' }),
      fact('reassign', {
        cell: sales,
        orgKey: 'abc',
        workflow: 'bank_reconciliation',
        onlyMoved: true,
      }),
    ]);
    expect(r.lines).toEqual(week(both, []).lines);
  });

  it('moves a whole cell again, with later work, once what was moved is back', () => {
    const day = [
      iv(at(0, 9), at(0, 10), 'abc', 'sales'),
      iv(at(0, 11), at(0, 13), 'abc', 'sales'),
      iv(at(0, 14), at(0, 16), 'abc', 'transactions'),
    ];
    const move = (
      ts: number,
      [from, task]: [string, WorkflowId],
      [orgKey, workflow]: [string, WorkflowId],
    ) => ({
      ...fact('reassign', {
        cell: { day: MON, orgKey: from, workflow: task },
        orgKey,
        workflow,
        onlyMoved: true,
      }),
      ts,
    });
    const there = move(at(0, 10, 6), ['abc', 'sales'], ['xyz', 'sales']);
    const back = move(at(0, 10, 12), ['xyz', 'sales'], ['abc', 'sales']);
    const again = move(at(0, 17), ['abc', 'sales'], ['xyz', 'sales']);
    expect(short(week(day.slice(0, 2), [there, back, again]).lines)).toEqual([
      ['xyz', 'sales', 'recorded', 180],
    ]);
    // The client is back, though the task is still another.
    const other = move(at(0, 10, 6), ['abc', 'sales'], ['xyz', 'transactions']);
    const client = move(at(0, 10, 12), ['xyz', 'transactions'], ['abc', 'transactions']);
    const both = move(at(0, 17), ['abc', 'transactions'], ['xyz', 'transactions']);
    expect(short(week([...day.slice(0, 1), ...day.slice(2)], [other, client, both]).lines)).toEqual(
      [['xyz', 'transactions', 'recorded', 180]],
    );
    // The task is back, though the client is still another.
    const task = move(at(0, 10, 12), ['xyz', 'transactions'], ['xyz', 'sales']);
    const more = iv(at(0, 11), at(0, 13), 'xyz', 'sales');
    const whole = move(at(0, 17), ['xyz', 'sales'], ['xyz', 'transactions']);
    expect(short(week([...day.slice(0, 1), more], [other, task, whole]).lines)).toEqual([
      ['xyz', 'transactions', 'recorded', 180],
    ]);
  });

  it('returns only what was moved after it has been to a third client and back', () => {
    const both = [
      iv(at(0, 9), at(0, 10), 'abc'),
      iv(at(0, 11), at(0, 13), 'xyz'),
      iv(at(0, 14), at(0, 15), 'other'),
    ];
    const move = (from: string, orgKey: string) =>
      fact('reassign', {
        cell: { ...abc, orgKey: from },
        orgKey,
        workflow: 'bank_reconciliation',
        onlyMoved: true,
      });
    const there = [move('abc', 'xyz'), move('xyz', 'other'), move('other', 'xyz')];
    expect(week(both, [...there, move('xyz', 'abc')]).lines).toEqual(week(both, []).lines);
  });

  it('returns only what was moved each time it goes there and back', () => {
    const both = [iv(at(0, 9), at(0, 10), 'abc'), iv(at(0, 11), at(0, 11, 30), 'xyz')];
    const move = (from: string, orgKey: string) =>
      fact('reassign', {
        cell: { ...abc, orgKey: from },
        orgKey,
        workflow: 'bank_reconciliation',
        onlyMoved: true,
      });
    const once = [move('abc', 'xyz'), move('xyz', 'abc')];
    const twice = [...once, move('abc', 'xyz'), move('xyz', 'abc')];
    expect(week(both, once).lines).toEqual(week(both, []).lines);
    expect(week(both, twice).lines).toEqual(week(both, []).lines);
  });

  it('moves or leaves out only the time recorded when the correction was made', () => {
    const early = iv(at(0, 9), at(0, 10), 'abc');
    const later = iv(at(0, 14), at(0, 14, 30), 'abc');
    const made = { ts: at(0, 11) };
    const move = {
      ...fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' }),
      ...made,
    };
    expect(short(week([early, later], [move]).lines)).toEqual([
      ['abc', 'bank_reconciliation', 'recorded', 30],
      ['xyz', 'bank_reconciliation', 'recorded', 60],
    ]);
    const leaveOut = { ...fact('exclude', { cell: abc, ms: null }), ...made };
    const left = week([early, later], [leaveOut]);
    expect(short(left.lines)).toEqual([['abc', 'bank_reconciliation', 'recorded', 30]]);
    expect(left.excludedMs).toBe(HOUR);
  });

  it('splits the full amount from a cell made of its own time and time moved into it', () => {
    const r = week(
      [iv(at(0, 9), at(0, 9, 30), 'abc'), iv(at(0, 10), at(0, 10, 30), 'xyz')],
      [
        fact('reassign', {
          cell: { ...abc, orgKey: 'xyz' },
          orgKey: 'abc',
          workflow: 'bank_reconciliation',
        }),
        fact('split', { cell: abc, activity: 'review', ms: 50 * MIN }),
      ],
    );
    expect(short(r.lines)).toEqual([
      ['abc', 'bank_reconciliation', 'recorded', 10],
      ['abc', 'review', 'allocated', 50],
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

describe('correctedIntervals', () => {
  const fixed = (intervals: Interval[], facts: Correction[]) =>
    correctedIntervals(intervals, facts, LONDON);

  it('is the measured time when nothing was corrected', () => {
    expect(fixed(monday, []).map((i) => [i.start, i.end, i.orgKey])).toEqual([
      [at(0, 9), at(0, 11, 30), 'abc'],
    ]);
  });

  it('moves and leaves out exactly what the totals do, minute for minute', () => {
    const day = [
      iv(at(0, 9), at(0, 10), 'abc'),
      iv(at(0, 10), at(0, 10, 20), 'abc', 'sales', 'inferred'),
      iv(at(0, 12), at(0, 13), 'abc'),
      iv(at(1, 9), at(1, 10), 'abc'),
    ];
    const unsure = { day: MON, orgKey: null, workflow: 'sales' as const };
    const facts = [
      {
        ...fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'purchases' }),
        ts: at(0, 12, 30),
      },
      fact('reassign', { cell: unsure, orgKey: 'abc', workflow: 'sales' }),
      fact('exclude', { cell: { ...abc, day: MON + DAY }, ms: null }),
      fact('manual', {
        day: MON,
        orgKey: 'abc',
        activity: 'review',
        start: at(0, 9),
        ms: 15 * MIN,
      }),
    ];
    const out = fixed(day, facts);
    expect(out.map((i) => [i.start, i.end, i.orgKey, i.workflow, i.attribution])).toEqual([
      [at(0, 9, 15), at(0, 10), 'xyz', 'purchases', 'confirmed'],
      [at(0, 10), at(0, 10, 20), 'abc', 'sales', 'confirmed'],
      [at(0, 12), at(0, 12, 30), 'xyz', 'purchases', 'confirmed'],
      [at(0, 12, 30), at(0, 13), 'abc', 'bank_reconciliation', 'observed'],
    ]);
    const recorded = week(day, facts).lines.filter((l) => l.source === 'recorded');
    for (const org of ['abc', 'xyz']) {
      const inLines = recorded.filter((l) => l.orgKey === org).reduce((s, l) => s + l.ms, 0);
      const inTime = out.filter((i) => i.orgKey === org).reduce((s, i) => s + i.end - i.start, 0);
      expect(inTime, org).toBe(inLines);
    }
  });

  it('adds up to the recorded lines, cell by cell, for any corrections', () => {
    let seed = 7;
    const r = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
    const orgs = ['a', 'b', null] as const;
    const tasks = ['sales', 'tax'] as const;
    for (let round = 0; round < 400; round++) {
      const measured: Interval[] = [];
      let t = at(0, 8);
      while (t < at(1, 20)) {
        const end = t + (1 + Math.floor(r() * 90)) * MIN;
        if (r() < 0.7) {
          const org = pick(orgs);
          const placed =
            org && r() < 0.3 ? { placedAt: at(pick([0, 1]), Math.floor(r() * 24)) } : {};
          measured.push({
            ...iv(t, end, org, pick(tasks), org ? 'observed' : 'unknown'),
            ...placed,
          });
        }
        t = end;
      }
      const facts = Array.from({ length: Math.floor(r() * 7) }, (): Correction => {
        const cell = { day: at(pick([0, 1]), 0), orgKey: pick(orgs), workflow: pick(tasks) };
        const ms = (1 + Math.floor(r() * 120)) * MIN;
        const made = pick([
          fact('reassign', { cell, orgKey: pick(['a', 'b']), workflow: pick(tasks) }),
          fact('exclude', { cell, ms: pick([null, ms]) }),
          fact('split', { cell, activity: 'review', ms }),
          fact('manual', {
            day: cell.day,
            orgKey: cell.orgKey,
            activity: 'review',
            start: pick([null, cell.day + Math.floor(r() * 24 * 60) * MIN]),
            ms,
          }),
        ]);
        return { ...made, ts: pick([made.ts, cell.day + Math.floor(r() * 24 * 60) * MIN]) };
      });
      for (const { id, ts } of [...facts]) {
        if (r() < 0.25) {
          const undo = fact('withdraw', { target: id });
          facts.push({ ...undo, ts: pick([undo.ts, ts + Math.floor(r() * 600) * MIN]) });
        }
      }
      const cells = (
        list: { day: number; orgKey: string | null; workflow: string; ms: number }[],
      ) => {
        const out: Record<string, number> = {};
        for (const l of list) {
          const key = `${l.day}|${l.orgKey}|${l.workflow}`;
          out[key] = (out[key] ?? 0) + l.ms;
        }
        return out;
      };
      const { lines, excludedMs, replacedMs } = week(measured, facts);
      const kept = lines.filter((l) => l.source !== 'manual');
      const inTime = workCells(fixed(measured, facts), MON, WEEK_END, LONDON);
      expect(cells(inTime), `round ${round}`).toEqual(cells(kept));
      const total = (list: { ms: number }[]) => list.reduce((s, l) => s + l.ms, 0);
      const before = measured.reduce((s, i) => s + i.end - i.start, 0);
      expect(total(kept) + excludedMs + replacedMs, `round ${round}`).toBe(before);
    }
    // Hundreds of days worked out twice: slow when the whole suite runs at once.
  }, 30_000);

  it('does not take time placed with the client after the correction was made', () => {
    const measured = [
      { ...iv(at(0, 9), at(0, 9, 30), 'abc', 'sales', 'confirmed'), placedAt: at(0, 14) },
      iv(at(0, 11), at(0, 12), 'abc', 'sales'),
    ];
    const cell = { ...abc, workflow: 'sales' as const };
    for (const [c, left] of [
      [fact('reassign', { cell, orgKey: 'xyz', workflow: 'sales' }), { abc: 30, xyz: 60 }],
      [fact('exclude', { cell, ms: null }), { abc: 30 }],
    ] as const) {
      const perClient = (made: Correction) => [
        Object.fromEntries(week(measured, [made]).lines.map((l) => [l.orgKey, l.ms / MIN])),
        Object.fromEntries(fixed(measured, [made]).map((i) => [i.orgKey, (i.end - i.start) / MIN])),
      ];
      expect(perClient({ ...c, ts: at(0, 13) })).toEqual([left, left]);
      // Made the next morning, after both, it covers both.
      const both = c.kind === 'reassign' ? { xyz: 90 } : {};
      const [lines] = perClient({ ...c, ts: at(1, 9) });
      expect(lines).toEqual(both);
    }
  });

  it('keep to their date when the time zone of the practice is changed', () => {
    const work = [iv(at(0, 9), at(0, 10), 'abc')];
    const move = fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' });
    const nextDay = iv(at(1, 9), at(1, 10), 'abc');
    const zones = ['Europe/Paris', 'Europe/Dublin', 'America/New_York', 'Pacific/Auckland'];
    for (const zone of zones) {
      const { lines } = correctedWork(work, [move], MON - DAY, WEEK_END, zone);
      expect(
        lines.map((l) => [l.orgKey, l.ms / MIN]),
        zone,
      ).toEqual([['xyz', 60]]);
      const both = [...work, nextDay];
      expect(correctedIntervals(both, [move], zone).map((i) => i.orgKey)).toEqual(['xyz', 'abc']);
    }
    // And from a practice whose midnight falls half a day before London's.
    const auckland = 'Pacific/Auckland';
    const day = zoneTime(auckland, 2026, 12, 16);
    const there = [14, 15, 16, 17].map((d) => {
      const start = zoneTime(auckland, 2026, 12, d, 14);
      return iv(start, start + HOUR, 'abc');
    });
    const wednesday = { ...move, cell: { ...abc, day } };
    for (const zone of [auckland, LONDON, 'America/New_York', 'Pacific/Honolulu']) {
      const start = dayStart(day + 14 * HOUR, zone);
      const moved = correctedWork(there, [wednesday], start - 9 * DAY, start + 9 * DAY, zone).lines;
      const dates = moved.filter((l) => l.orgKey === 'xyz').map((l) => zoneParts(l.day, zone).day);
      expect(dates, zone).toEqual([16]);
    }
  });

  it('puts time back where it was when undone, whatever was corrected since', () => {
    const work = [iv(at(0, 9), at(0, 10), 'abc'), iv(at(0, 14), at(0, 14, 30), 'abc')];
    const task = 'bank_reconciliation' as const;
    const to = (orgKey: string) => fact('reassign', { cell: abc, orgKey, workflow: task });
    const out = (ms: number | null) => fact('exclude', { cell: abc, ms });
    const call = fact('manual', {
      day: MON,
      orgKey: 'xyz',
      activity: 'review',
      start: at(0, 9),
      ms: HOUR,
    });
    const made = <T extends Correction>(c: T, hour: number): T => ({ ...c, ts: at(0, hour) });
    for (const [first, second, left] of [
      // The afternoon was the only time there when the second one was made.
      [made(to('xyz'), 11), made(to('def'), 15), { abc: 60, def: 30 }],
      [made(out(null), 11), made(to('def'), 15), { abc: 60, def: 30 }],
      [made(out(null), 11), made(out(null), 15), { abc: 60 }],
      [made(out(20 * MIN), 11), made(to('def'), 15), { abc: 20, def: 70 }],
      [made(call, 11), made(to('def'), 15), { abc: 60, def: 30 }],
    ] as const) {
      const undo = fact('withdraw', { target: first.id });
      const facts = [first, second, made(undo, 16)];
      const perClient = (list: readonly { orgKey: string | null; ms: number }[]) => {
        const sums: Record<string, number> = {};
        for (const { orgKey, ms } of list) sums[`${orgKey}`] = (sums[`${orgKey}`] ?? 0) + ms / MIN;
        return sums;
      };
      expect(perClient(week(work, facts).lines)).toEqual(left);
      const inTime = fixed(work, facts).map((i) => ({ orgKey: i.orgKey, ms: i.end - i.start }));
      expect(perClient(inTime)).toEqual(left);
      // Made again after the first was undone, it covers everything.
      const again = made(to('ghi'), 17);
      const { abc: back, ...rest } = left as Record<string, number>;
      expect(perClient(week(work, [...facts, again]).lines)).toEqual({ ...rest, ghi: back });
    }
  });

  it('keeps a later correction when one that made no difference to it is undone', () => {
    const work = [iv(at(0, 9), at(0, 10), 'abc')];
    const task = 'bank_reconciliation' as const;
    const move = (hour: number, from: string, orgKey: string) => ({
      ...fact('reassign', { cell: { ...abc, orgKey: from }, orgKey, workflow: task }),
      ts: at(0, hour),
    });
    const undo = (c: Correction) => ({
      ...fact('withdraw', { target: c.id }),
      ts: at(0, 16),
    });
    const same = move(11, 'abc', 'abc');
    const away = move(11, 'abc', 'xyz');
    const back = move(12, 'xyz', 'abc');
    const last = move(13, 'abc', 'def');
    const all = { ...fact('exclude', { cell: abc, ms: null }), ts: at(0, 13) };
    for (const [facts, left] of [
      [[same, last, undo(same)], ['def']],
      [[away, back, last, undo(away)], ['def']],
      [[away, back, last, undo(away), undo(back)], ['def']],
      [[same, all, undo(same)], []],
      [[away, back, all, undo(away)], []],
    ] as const) {
      expect(week(work, [...facts]).lines.map((l) => l.orgKey)).toEqual(left);
      expect(fixed(work, [...facts]).map((i) => i.orgKey)).toEqual(left);
    }
  });

  it('gives back only the time under a call when that is undone', () => {
    const work = [iv(at(0, 9), at(0, 10), 'abc')];
    const some = { ...fact('exclude', { cell: abc, ms: 30 * MIN }), ts: at(0, 11) };
    const move = {
      ...fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' }),
      ts: at(0, 13),
    };
    for (const minute of [0, 20, 40]) {
      const call = {
        ...fact('manual', {
          day: MON,
          orgKey: 'def',
          activity: 'review',
          start: at(0, 9, minute),
          ms: 20 * MIN,
        }),
        ts: at(0, 12),
      };
      const undo = { ...fact('withdraw', { target: call.id }), ts: at(0, 16) };
      // Ten minutes were there to move: an hour, less the thirty left out and the call.
      const { lines } = week(work, [some, call, move, undo]);
      expect(lines.map((l) => [l.orgKey, l.ms / MIN])).toEqual([
        ['abc', 20],
        ['xyz', 10],
      ]);
    }
  });

  it('does not move a call with the rest of the time recorded for its client', () => {
    const work = [iv(at(0, 9), at(0, 10, 30), 'abc')];
    const call = fact('manual', {
      day: MON,
      orgKey: 'abc',
      activity: 'review',
      start: at(0, 9),
      ms: HOUR,
    });
    const move = fact('reassign', { cell: abc, orgKey: 'xyz', workflow: 'bank_reconciliation' });
    const out = correctedIntervals(work, [call, move], LONDON, { sittings: true });
    expect(out.map((i) => [i.orgKey, (i.end - i.start) / MIN])).toEqual([
      ['abc', 60],
      ['xyz', 30],
    ]);
  });

  it('keeps a sitting whole when a call with the same client is entered over part of it', () => {
    const call = fact('manual', {
      day: MON,
      orgKey: 'abc',
      activity: 'review',
      start: at(0, 9, 30),
      ms: 45 * MIN,
    });
    const visits = (orgKey: string) =>
      visitsIn(
        correctedIntervals(monday, [{ ...call, orgKey } as Correction], LONDON, { sittings: true }),
        MON,
        WEEK_END,
      ).get('abc');
    expect(visits('abc')).toBe(1);
    expect(visits('xyz')).toBe(2);
  });
});
