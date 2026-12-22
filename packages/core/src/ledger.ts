import { addDays, dayStart } from './calendar.ts';
import { normalise } from './normalise.ts';
import type { Interval, Timestamp, WorkflowId } from './types.ts';

/**
 * Recorded time broken down by day, client and task: the one calculation the week, the month,
 * client detail and exports all read, so their figures always agree.
 */
export interface WorkCell {
  /** Midnight at the start of the day, in the practice's time zone. */
  day: Timestamp;
  /**
   * The client the time is placed with, or null for time still to check (no organisation, or
   * only a suggested one). Suggested clients never count towards client figures.
   */
  orgKey: string | null;
  workflow: WorkflowId;
  ms: number;
}

/**
 * Cells for the half-open period [from, to). Intervals are normalised first, so overlapping or
 * repeated records count once, and each is clipped to the period and split at midnight. Only
 * active time is counted: gaps between sittings, however long, add nothing.
 */
export function workCells(
  intervals: readonly Interval[],
  from: Timestamp,
  to: Timestamp,
  zone: string,
): WorkCell[] {
  const cells = new Map<string, WorkCell>();
  // Most intervals fall on the same day as the one before, and finding a day's start is slow.
  let known = { day: 0, next: 0 };
  const dayOf = (ts: Timestamp) => {
    if (ts < known.day || ts >= known.next) {
      const day = dayStart(ts, zone);
      known = { day, next: addDays(day, 1, zone) };
    }
    return known;
  };
  for (const i of normalise(intervals)) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    const placed =
      (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey !== null;
    const orgKey = placed ? i.orgKey : null;
    for (let at = start; at < end; at = dayOf(at).next) {
      const { day, next } = dayOf(at);
      const ms = Math.min(end, next) - at;
      const key = `${day}\0${orgKey ?? ''}\0${i.workflow}`;
      const cell = cells.get(key);
      if (cell) cell.ms += ms;
      else cells.set(key, { day, orgKey, workflow: i.workflow, ms });
    }
  }
  return [...cells.values()].sort(
    (a, b) =>
      a.day - b.day ||
      (a.orgKey ?? '￿').localeCompare(b.orgKey ?? '￿') ||
      a.workflow.localeCompare(b.workflow),
  );
}

/** Adds up cells by any key, such as client, task or day. */
export function totalBy<K>(cells: readonly WorkCell[], key: (cell: WorkCell) => K): Map<K, number> {
  const totals = new Map<K, number>();
  for (const c of cells) totals.set(key(c), (totals.get(key(c)) ?? 0) + c.ms);
  return totals;
}

/** Total time in the cells. */
export function totalMs(cells: readonly WorkCell[]): number {
  return cells.reduce((sum, c) => sum + c.ms, 0);
}
