import { dayStart } from './calendar.ts';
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

/** Moves a whole cell to another client or task. */
export interface ReassignFact extends Base {
  kind: 'reassign';
  cell: CellRef;
  orgKey: string;
  workflow: WorkflowId;
}

/** Leaves time out of every figure: the whole cell, or `ms` of it. */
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

const sameCell = (line: CellRef, cell: CellRef) =>
  line.day === cell.day && line.orgKey === cell.orgKey && line.workflow === cell.workflow;

/**
 * Recorded time for [from, to), with a person's corrections applied in the order they were made.
 * Corrections that were withdrawn are ignored, and corrections for days outside the period
 * belong to other periods. Recorded time stays recorded, split-off time is marked as an
 * allocation, and offline work is marked as manual.
 */
export function correctedWork(
  intervals: readonly Interval[],
  facts: readonly { kind: string }[],
  from: Timestamp,
  to: Timestamp,
  zone: string,
): CorrectedWork {
  const live = liveCorrections(facts);
  const firstDay = dayStart(from, zone);
  const inPeriod = (day: Timestamp) => day >= firstDay && day < to;

  const timed = live.filter(
    (c): c is ManualFact & { start: number } => c.kind === 'manual' && c.start !== null && c.ms > 0,
  );
  const spans = timed.map((c): [number, number] => [c.start, c.start + c.ms]);
  const before = workCells(intervals, from, to, zone);
  const after = workCells(cut(intervals, spans), from, to, zone);
  const total = (cells: typeof before) => cells.reduce((s, c) => s + c.ms, 0);

  let lines: WorkLine[] = after.map((c) => ({
    ...c,
    activity: c.workflow,
    source: 'recorded',
  }));
  let excludedMs = 0;
  const reasons: ReasonFact[] = [];

  for (const c of live) {
    switch (c.kind) {
      case 'reassign': {
        if (!inPeriod(c.cell.day)) break;
        lines = lines.map((l) =>
          sameCell(l, c.cell) && l.source !== 'manual'
            ? {
                ...l,
                orgKey: c.orgKey,
                workflow: c.workflow,
                activity: l.activity === l.workflow ? c.workflow : l.activity,
              }
            : l,
        );
        break;
      }
      case 'split': {
        if (!inPeriod(c.cell.day) || !(c.ms > 0)) break;
        const base = lines.find(
          (l) => sameCell(l, c.cell) && l.source === 'recorded' && l.activity === l.workflow,
        );
        if (!base || base.activity === c.activity) break;
        const ms = Math.min(c.ms, base.ms);
        base.ms -= ms;
        lines.push({ ...c.cell, activity: c.activity, source: 'allocated', ms });
        break;
      }
      case 'exclude': {
        if (!inPeriod(c.cell.day)) break;
        let left = c.ms === null ? Number.POSITIVE_INFINITY : Math.max(0, c.ms);
        // The time not yet given to a named activity goes first.
        const order = lines
          .filter((l) => sameCell(l, c.cell) && l.source !== 'manual')
          .sort((a, b) => Number(b.activity === b.workflow) - Number(a.activity === a.workflow));
        for (const l of order) {
          const ms = Math.min(left, l.ms);
          l.ms -= ms;
          left -= ms;
          excludedMs += ms;
        }
        break;
      }
      case 'manual': {
        const day = c.start === null ? c.day : dayStart(c.start, zone);
        if (!inPeriod(day) || !(c.ms > 0)) break;
        lines.push({
          day,
          orgKey: c.orgKey,
          workflow: isWorkflowActivity(c.activity) ? c.activity : 'other',
          activity: c.activity,
          source: 'manual',
          ms: c.ms,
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
    replacedMs: total(before) - total(after),
    reasons,
  };
}
