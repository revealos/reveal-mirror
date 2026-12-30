import { addDays, dayStart, zoneTime } from './calendar.ts';
import { workCells } from './ledger.ts';
import { normalise } from './normalise.ts';
import type { Interval, Timestamp, WorkflowId } from './types.ts';

/**
 * Corrections a person makes to their recorded time. Like other facts they are kept apart from
 * what Mirror observed and never change it: every figure is worked out from both, so withdrawing
 * a correction puts the figures back.
 */

/**
 * Activities only a person can name. Mirror can see which area of an application was open, but
 * an open invoice screen does not show that someone was hunting for an invoice, and a return
 * visit does not show rework, so time is only given these when someone says so.
 */
export const NAMED_ACTIVITIES = [
  'finding_invoices',
  'chasing_documents',
  'correcting_errors',
  'review',
  'client_contact',
  'unspecified',
] as const;
export type NamedActivity = (typeof NAMED_ACTIVITIES)[number];

/** What time was spent on: the application area Mirror saw, or an activity a person named. */
export type Activity = WorkflowId | NamedActivity;

/** Why work was returned to. Chosen from this list; nothing typed is kept. */
export const REASONS = [
  'missing_paperwork',
  'client_query',
  'extra_scope',
  'correction',
  'other',
] as const;
export type Reason = (typeof REASONS)[number];

/** One day's recorded time for one client (or time to check, when null) and one task. */
export interface CellRef {
  day: Timestamp;
  orgKey: string | null;
  workflow: WorkflowId;
}

interface Base {
  /** Made when the correction is, so it can be withdrawn. */
  id: string;
  ts: Timestamp;
}

/** Gives part of a cell's time to a named activity. The cell's total is unchanged. */
export interface SplitFact extends Base {
  kind: 'split';
  cell: CellRef;
  activity: Activity;
  ms: number;
}

/** Moves a whole cell, as it stood when the correction was made, to another client or task. */
export interface ReassignFact extends Base {
  kind: 'reassign';
  cell: CellRef;
  orgKey: string;
  workflow: WorkflowId;
  /** Filled in by Mirror from earlier answers. Absent on the person's own corrections. */
  by?: 'mirror';
  /**
   * Where some of the cell had been moved from there, only that goes back. Absent on moves made
   * before this was so: they take the whole cell, and the figures they gave stay as they were.
   */
  onlyMoved?: true;
}

/** Leaves time out of every figure: the whole cell as it stood, or `ms` of it. */
export interface ExcludeFact extends Base {
  kind: 'exclude';
  cell: CellRef;
  ms: number | null;
}

/**
 * Work done away from the browser, such as a call. With a start time, any recorded time in the
 * same span is replaced rather than counted twice. Without one, it is an allocation of a
 * duration to a day.
 */
export interface ManualFact extends Base {
  kind: 'manual';
  day: Timestamp;
  start: Timestamp | null;
  ms: number;
  orgKey: string | null;
  activity: Activity;
  /**
   * The time in use outside the allowed applications that this says something about, so that it is
   * not asked about again. None of it was counted, so nothing is counted twice.
   */
  covers?: { start: Timestamp; end: Timestamp }[];
}

/** Why a client's work was returned to on a day. Adds no time. */
export interface ReasonFact extends Base {
  kind: 'reason';
  day: Timestamp;
  orgKey: string;
  reason: Reason;
}

/** Undoes an earlier correction. */
export interface WithdrawFact extends Base {
  kind: 'withdraw';
  target: string;
  /** The import that did it, if not the person. */
  source?: string;
}

export type Correction =
  SplitFact | ReassignFact | ExcludeFact | ManualFact | ReasonFact | WithdrawFact;

const CORRECTION_KINDS = new Set(['split', 'reassign', 'exclude', 'manual', 'reason', 'withdraw']);

export function isCorrection(fact: { kind: string }): fact is Correction {
  return CORRECTION_KINDS.has(fact.kind);
}

/** Corrections still in force, oldest first: withdrawals and what they withdrew are left out. */
export function liveCorrections(facts: readonly { kind: string }[]): Correction[] {
  const corrections = facts.filter(isCorrection);
  const withdrawn = new Set(corrections.flatMap((c) => (c.kind === 'withdraw' ? [c.target] : [])));
  return corrections
    .filter((c) => c.kind !== 'withdraw' && !withdrawn.has(c.id))
    .sort((a, b) => a.ts - b.ts);
}

/**
 * The day a correction is about, in `zone`. Days are kept as their first moment, which is another
 * moment, but the same date, once the practice's time zone is changed.
 */
function correctionDay(day: Timestamp, zone: string): Timestamp {
  if (dayStart(day, zone) === day) return day;
  // Midnight falls up to 14 hours before midnight UTC of the same date, or up to 10 after it. The
  // few zones further west share their midnights with the date before in zones far to the east.
  const date = new Date(day + 14 * 3_600_000 - 60_000);
  return zoneTime(zone, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Corrections still in force, oldest first, with their days in `zone`. */
export function correctionsIn(facts: readonly { kind: string }[], zone: string): Correction[] {
  return liveCorrections(facts).map((c) => dated(c, zone));
}

export function dated(c: Correction, zone: string): Correction {
  if ('cell' in c) return { ...c, cell: { ...c.cell, day: correctionDay(c.cell.day, zone) } };
  return 'day' in c ? { ...c, day: correctionDay(c.day, zone) } : c;
}

/** A correction, with when it was undone if it was. */
interface Step {
  c: Correction;
  undone: Timestamp | undefined;
}

/** Every correction made, oldest first, those since undone included. */
function steps(facts: readonly { kind: string }[], zone: string): Step[] {
  const undone = new Map<string, Timestamp>();
  for (const f of facts.filter(isCorrection)) {
    if (f.kind !== 'withdraw') continue;
    undone.set(f.target, Math.min(f.ts, undone.get(f.target) ?? f.ts));
  }
  return facts
    .filter(isCorrection)
    .filter((c) => c.kind !== 'withdraw')
    .sort((a, b) => a.ts - b.ts)
    .map((c) => ({ c: dated(c, zone), undone: undone.get(c.id) }));
}

/** Where a line of time came from. */
export type LineSource = 'recorded' | 'allocated' | 'manual';

export interface WorkLine extends CellRef {
  activity: Activity;
  source: LineSource;
  ms: number;
}

export interface CorrectedWork {
  /** Time per day, client, task, activity and source, after corrections. */
  lines: WorkLine[];
  /** Recorded time left out by the person. */
  excludedMs: number;
  /** Recorded time replaced by offline work given a start time. */
  replacedMs: number;
  /** Offline work entered over offline work entered before it. It is counted once, as the first. */
  overlapMs: number;
  reasons: ReasonFact[];
}

const isWorkflowActivity = (a: Activity): a is WorkflowId =>
  !(NAMED_ACTIVITIES as readonly string[]).includes(a);

/** Intervals with the given spans cut out. */
function cut(intervals: readonly Interval[], spans: readonly [number, number][]): Interval[] {
  let current = normalise(intervals);
  for (const [from, to] of spans) {
    if (to <= from) continue;
    const next: Interval[] = [];
    for (const i of current) {
      if (i.end <= from || i.start >= to) next.push(i);
      else {
        if (i.start < from) next.push({ ...i, end: from });
        if (i.end > to) next.push({ ...i, start: to });
      }
    }
    current = next;
  }
  return current;
}

/** Offline work given a start time, which takes the place of anything recorded in its span. */
const timedSpans = (live: readonly Correction[]) =>
  live.flatMap((c): [number, number][] =>
    c.kind === 'manual' && c.start !== null && c.ms > 0 ? [[c.start, c.start + c.ms]] : [],
  );

const placedWith = (i: Interval) =>
  i.attribution === 'observed' || i.attribution === 'confirmed' ? i.orgKey : null;

type CellStep = Step & { c: SplitFact | ReassignFact | ExcludeFact };

/** A stretch of recorded time within one day, and the corrections that covered it when made. */
interface Piece {
  i: Interval;
  day: Timestamp;
  by: CellStep[];
  /** When it was replaced by offline work since undone: from when that was made until then. */
  replaced: [made: Timestamp, undone: Timestamp][];
}

/** Where corrections put a stretch of time. */
interface Place {
  orgKey: string | null;
  workflow: WorkflowId;
  activity: Activity;
  source: LineSource;
  moved: boolean;
  /**
   * The clients and the tasks it was moved from to be where it is, the latest last. Empty where it
   * was not moved, or is back as it was recorded: there is then nothing to return.
   */
  clients: readonly (string | null)[];
  tasks: readonly WorkflowId[];
}

/** Where a stretch has been, once moved. Taken back to one of those, it is as it was there. */
function trail<T>(been: readonly T[], from: T, to: T): readonly T[] {
  if (from === to) return been;
  const before = been.indexOf(to);
  return before < 0 ? [...been, from] : been.slice(0, before);
}

/** Whether a move takes a stretch back to where the latest move of it came from. */
const returns = (at: Place, c: ReassignFact) =>
  c.orgKey !== at.orgKey
    ? at.clients.at(-1) === c.orgKey
    : c.workflow !== at.workflow && at.tasks.at(-1) === c.workflow;

/** Where a stretch is now, or was at `ts`. Null when it is left out or replaced. */
function placeOf(p: Piece, ts?: Timestamp): Place | null {
  if (ts !== undefined && p.replaced.some(([made, undone]) => ts >= made && ts < undone))
    return null;
  const { workflow } = p.i;
  let at: Place = {
    orgKey: placedWith(p.i),
    workflow,
    activity: workflow,
    source: 'recorded',
    moved: false,
    clients: [],
    tasks: [],
  };
  for (const { c, undone } of p.by) {
    if (undone !== undefined && (ts === undefined || undone <= ts)) continue;
    if (at.orgKey !== c.cell.orgKey || at.workflow !== c.cell.workflow) continue;
    if (c.kind === 'exclude') return null;
    if (c.kind === 'reassign') {
      const activity = at.activity === at.workflow ? c.workflow : at.activity;
      at = {
        ...at,
        orgKey: c.orgKey,
        workflow: c.workflow,
        activity,
        moved: true,
        clients: trail(at.clients, at.orgKey, c.orgKey),
        tasks: trail(at.tasks, at.workflow, c.workflow),
      };
    } else if (at.activity === at.workflow && at.source === 'recorded') {
      at = { ...at, activity: c.activity, source: 'allocated' };
    }
  }
  return at;
}

/**
 * Works out which recorded time each correction covers: what was in its day, client and task when
 * it was made, with the corrections then in force. Undoing one so puts its own time back and
 * leaves the others as they were. Days without corrections are returned as they are.
 */
function settle(
  intervals: readonly Interval[],
  made: readonly Step[],
  zone: string,
): { untouched: Interval[]; pieces: Piece[] } {
  const live = made.flatMap((s) => (s.undone === undefined ? [s.c] : []));
  let untouched = cut(intervals, timedSpans(live));
  const isCellStep = (s: Step): s is CellStep => 'cell' in s.c;
  const byDay = new Map<Timestamp, CellStep[]>();
  for (const s of made.filter(isCellStep)) {
    const list = byDay.get(s.c.cell.day);
    if (list) list.push(s);
    else byDay.set(s.c.cell.day, [s]);
  }

  const pieces: Piece[] = [];
  for (const [day, list] of byDay) {
    const next = addDays(day, 1, zone);
    let own: Piece[] = [];
    const rest: Interval[] = [];
    for (const i of untouched) {
      if (i.end <= day || i.start >= next) rest.push(i);
      else {
        if (i.start < day) rest.push({ ...i, end: day });
        const [start, end] = [Math.max(i.start, day), Math.min(i.end, next)];
        own.push({ i: { ...i, start, end }, day, by: [], replaced: [] });
        if (i.end > next) rest.push({ ...i, start: next });
      }
    }
    untouched = rest;
    /** Divides stretches at a moment. */
    const divide = (ts: Timestamp) => {
      own = own.flatMap((p) =>
        p.i.start < ts && p.i.end > ts
          ? [
              { ...p, i: { ...p.i, end: ts }, by: [...p.by], replaced: [...p.replaced] },
              { ...p, i: { ...p.i, start: ts }, by: [...p.by], replaced: [...p.replaced] },
            ]
          : [p],
      );
    };

    for (const { c, undone } of made) {
      if (undone === undefined || c.kind !== 'manual' || c.start === null) continue;
      const [from, to] = [c.start, c.start + c.ms];
      divide(from);
      divide(to);
      for (const p of own) if (p.i.start >= from && p.i.end <= to) p.replaced.push([c.ts, undone]);
    }

    for (const step of list) {
      const { c } = step;
      divide(c.ts);
      const inCell = (at: Place | null) =>
        at?.orgKey === c.cell.orgKey && at.workflow === c.cell.workflow;
      const found = own.flatMap((p) => {
        if (p.i.start >= c.ts || (p.i.placedAt ?? 0) > c.ts) return [];
        const then = placeOf(p, c.ts);
        if (!then || !inCell(then)) return [];
        const named = then.activity !== then.workflow;
        if (c.kind === 'split') {
          const taken = named || then.source !== 'recorded';
          if (taken || c.activity === c.cell.workflow) return [];
        }
        // Some minutes of a cell are taken from time that is still in it before any that was only
        // passing through, so that undoing what brought that time in leaves the number as it was.
        const back = c.kind === 'reassign' && c.onlyMoved === true && returns(then, c);
        return [{ p, named, back, passing: p.replaced.length > 0 || !inCell(placeOf(p)) }];
      });
      if (c.kind === 'reassign') {
        // Moving time back returns what was moved, and leaves the time that was there before it.
        const back = found.filter((f) => f.back);
        for (const { p } of back.length > 0 ? back : found) p.by.push(step);
        continue;
      }
      if (c.kind === 'exclude' && c.ms === null) {
        for (const { p } of found) p.by.push(step);
        continue;
      }
      // Time with a named activity is left out last, and otherwise the latest goes first. Splits
      // take the earliest, as which minutes they were is not known.
      const order = c.kind === 'split' ? 1 : -1;
      found.sort(
        (a, b) =>
          Number(a.named) - Number(b.named) ||
          Number(a.passing) - Number(b.passing) ||
          order * (a.p.i.start - b.p.i.start),
      );
      let left = c.ms ?? 0;
      for (const { p } of found) {
        const ms = p.i.end - p.i.start;
        if (left <= 0) break;
        if (ms > left) {
          const edge = c.kind === 'split' ? p.i.start + left : p.i.end - left;
          const other = { ...p, by: [...p.by], replaced: [...p.replaced] };
          if (c.kind === 'split') {
            other.i = { ...p.i, start: edge };
            p.i = { ...p.i, end: edge };
          } else {
            other.i = { ...p.i, end: edge };
            p.i = { ...p.i, start: edge };
          }
          own.push(other);
        }
        p.by.push(step);
        left -= ms;
      }
    }
    pieces.push(...own);
  }
  return { untouched, pieces };
}

/**
 * The recorded time each move of a cell covered when it was made, as Mirror measured it, by the
 * move's id. Moves since undone are included.
 */
export function timeMoved(
  intervals: readonly Interval[],
  facts: readonly { kind: string }[],
  zone: string,
): Map<string, Interval[]> {
  const out = new Map<string, Interval[]>();
  for (const { i, by } of settle(intervals, steps(facts, zone), zone).pieces)
    for (const { c } of by) {
      if (c.kind !== 'reassign') continue;
      const list = out.get(c.id);
      if (list) list.push(i);
      else out.set(c.id, [i]);
    }
  return out;
}

/**
 * Intervals with corrections applied, for figures that need to know when work happened. They add
 * up to the recorded time in `correctedWork`. Time moved by hand is `confirmed`. A number of
 * minutes left out does not say which minutes: the latest are taken. Splits change what work was,
 * not when, so they are not here, and neither is offline work.
 *
 * With `sittings`, offline work entered over measured time on the same client leaves that time in
 * place: the person was with one client throughout, not away and back.
 */
export function correctedIntervals(
  intervals: readonly Interval[],
  facts: readonly { kind: string }[],
  zone: string,
  { sittings = false }: { sittings?: boolean } = {},
): Interval[] {
  const made = steps(facts, zone);
  const live = made.flatMap((s) => (s.undone === undefined ? [s.c] : []));
  const { untouched, pieces } = settle(intervals, made, zone);
  // Set aside until the end: a correction of the client's recorded time is not about these.
  const underCalls = !sittings
    ? []
    : live.flatMap((c) =>
        c.kind !== 'manual' || c.start === null || c.orgKey === null
          ? []
          : intervals.flatMap((i): Interval[] => {
              const start = Math.max(i.start, c.start ?? 0);
              const end = Math.min(i.end, (c.start ?? 0) + c.ms);
              return placedWith(i) === c.orgKey && end > start ? [{ ...i, start, end }] : [];
            }),
      );
  const corrected = pieces.flatMap((p): Interval[] => {
    const at = placeOf(p);
    if (!at) return [];
    if (!at.moved) return [p.i];
    const { filled: _, ...i } = p.i;
    const last = p.by.filter((s) => s.undone === undefined && s.c.kind === 'reassign').at(-1)?.c;
    const filled = last?.kind === 'reassign' && last.by ? { filled: true as const } : {};
    const { orgKey, workflow } = at;
    return [{ ...i, orgKey, workflow, attribution: 'confirmed', ...filled }];
  });
  const inOrder = [...untouched, ...corrected].sort((a, b) => a.start - b.start);
  return normalise([...inOrder, ...underCalls]);
}

/**
 * Recorded time for [from, to), with a person's corrections applied in the order they were made.
 * Corrections that were withdrawn are ignored, and corrections for days outside the period
 * belong to other periods. A correction covers the time that was there when it was made: work that
 * carries on afterwards, or time placed with the client later, is not moved or left out with it.
 * Recorded time stays recorded, split-off time is marked as an allocation, and offline work is
 * marked as manual.
 */
export function correctedWork(
  intervals: readonly Interval[],
  facts: readonly { kind: string }[],
  from: Timestamp,
  to: Timestamp,
  zone: string,
): CorrectedWork {
  const made = steps(facts, zone);
  const live = made.flatMap((s) => (s.undone === undefined ? [s.c] : []));
  const firstDay = dayStart(from, zone);
  const inPeriod = (day: Timestamp) => day >= firstDay && day < to;

  const total = (cells: readonly { ms: number }[]) => cells.reduce((s, c) => s + c.ms, 0);
  const recorded = cut(intervals, [
    [Number.NEGATIVE_INFINITY, from],
    [to, Number.POSITIVE_INFINITY],
  ]);
  const { untouched, pieces } = settle(recorded, made, zone);
  const lines: WorkLine[] = workCells(untouched, from, to, zone).map((c) => ({
    ...c,
    activity: c.workflow,
    source: 'recorded',
  }));
  let excludedMs = 0;
  for (const p of pieces) {
    const ms = p.i.end - p.i.start;
    const at = placeOf(p);
    if (!at) excludedMs += ms;
    else {
      const { orgKey, workflow, activity, source } = at;
      lines.push({ day: p.day, orgKey, workflow, activity, source, ms });
    }
  }
  const replacedMs = total(workCells(recorded, from, to, zone)) - total(lines) - excludedMs;
  const reasons: ReasonFact[] = [];
  let overlapMs = 0;
  let entered: [number, number][] = [];
  /** Offline work said of certain times, and how much of those it did not take. */
  const covered: { spans: { start: Timestamp; end: Timestamp }[]; spare: number }[] = [];
  /** How much of a stretch is in work said of the same times already. */
  const alreadyCovered = (from: Timestamp, to: Timestamp): number => {
    let taken = 0;
    for (const c of covered) {
      const within = c.spans.reduce(
        (s, x) => s + Math.max(0, Math.min(to, x.end) - Math.max(from, x.start)),
        0,
      );
      const fits = Math.min(within, c.spare);
      c.spare -= fits;
      taken += within - fits;
    }
    return taken;
  };
  /** The part of a stretch of offline work that no earlier entry covers. */
  const notYetEntered = (from: Timestamp, to: Timestamp): [number, number][] => {
    let free: [number, number][] = [[from, to]];
    for (const [a, b] of entered) {
      free = free.flatMap(([x, y]): [number, number][] =>
        b <= x || a >= y ? [[x, y]] : [[x, a] as [number, number], [b, y] as [number, number]],
      );
      free = free.filter(([x, y]) => y > x);
    }
    entered = [...entered, [from, to]];
    return free;
  };

  for (const c of live) {
    switch (c.kind) {
      case 'manual': {
        const day = c.start === null ? c.day : dayStart(c.start, zone);
        if (!inPeriod(day) || !(c.ms > 0)) break;
        const ms =
          c.start === null
            ? c.ms
            : notYetEntered(c.start, c.start + c.ms).reduce(
                (s, [x, y]) => s + y - x - alreadyCovered(x, y),
                0,
              );
        if (c.start === null && c.covers) {
          const spans = c.covers;
          const all = spans.reduce((s, x) => s + x.end - x.start, 0);
          covered.push({ spans, spare: Math.max(0, all - c.ms) });
        }
        overlapMs += c.ms - ms;
        lines.push({
          day,
          orgKey: c.orgKey,
          workflow: isWorkflowActivity(c.activity) ? c.activity : 'other',
          activity: c.activity,
          source: 'manual',
          ms,
        });
        break;
      }
      case 'reason': {
        if (inPeriod(c.day)) reasons.push(c);
        break;
      }
    }
  }

  // Lines that now share every key are merged; empty ones are dropped.
  const merged = new Map<string, WorkLine>();
  for (const l of lines) {
    if (l.ms <= 0) continue;
    const key = `${l.day}\0${l.orgKey ?? ''}\0${l.workflow}\0${l.activity}\0${l.source}`;
    const m = merged.get(key);
    if (m) m.ms += l.ms;
    else merged.set(key, { ...l });
  }
  return {
    lines: [...merged.values()].sort(
      (a, b) =>
        a.day - b.day ||
        (a.orgKey ?? '￿').localeCompare(b.orgKey ?? '￿') ||
        a.workflow.localeCompare(b.workflow) ||
        a.activity.localeCompare(b.activity) ||
        a.source.localeCompare(b.source),
    ),
    excludedMs,
    replacedMs,
    overlapMs,
    reasons,
  };
}
