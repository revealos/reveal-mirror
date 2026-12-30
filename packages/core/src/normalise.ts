import { intervalId, withTask } from './timeline.ts';
import type { Attribution, Interval, Resolution } from './types.ts';

const RANK: Record<Attribution, number> = { confirmed: 3, observed: 2, inferred: 1, unknown: 0 };

type Body = Omit<Interval, 'id' | 'start' | 'end'>;

function body(i: Interval): Body {
  return {
    provider: i.provider,
    orgKey: i.orgKey,
    workflow: i.workflow,
    attribution: i.attribution,
    taskSource: i.taskSource,
    ...(i.family ? { family: i.family } : {}),
    ...(i.placedAt === undefined ? {} : { placedAt: i.placedAt }),
    ...(i.filled ? { filled: i.filled } : {}),
  };
}

function sameBody(a: Body, b: Body): boolean {
  return (
    a.provider === b.provider &&
    a.orgKey === b.orgKey &&
    a.workflow === b.workflow &&
    a.attribution === b.attribution &&
    a.taskSource === b.taskSource &&
    a.family === b.family &&
    a.placedAt === b.placedAt &&
    a.filled === b.filled
  );
}

function tieBreak(a: Interval, b: Interval): number {
  return (
    RANK[b.attribution] - RANK[a.attribution] ||
    a.start - b.start ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) ||
    JSON.stringify(body(a)).localeCompare(JSON.stringify(body(b)))
  );
}

/**
 * Makes any set of intervals safe to sum: the result is sorted, never overlaps, and covers
 * exactly the union of the input. Where inputs overlap, the strongest attribution wins
 * (confirmed, then observed, inferred, unknown), so duplicated or re-derived batches never
 * count the same minute twice. Empty and inverted intervals are dropped.
 */
export function normalise(intervals: readonly Interval[]): Interval[] {
  const valid = intervals.filter((i) => i.end > i.start);
  // Already in order without overlaps, as every timeline is: only touching pieces need joining.
  if (valid.every((i, k) => k === 0 || i.start >= (valid[k - 1] as Interval).end)) {
    const joined: Interval[] = [];
    for (const i of valid) {
      const last = joined[joined.length - 1];
      if (last && last.end === i.start && sameBody(last, i)) last.end = i.end;
      else joined.push({ id: intervalId(i.start), start: i.start, end: i.end, ...body(i) });
    }
    return joined;
  }
  const bounds = [...new Set(valid.flatMap((i) => [i.start, i.end]))].sort((a, b) => a - b);
  const out: Interval[] = [];

  for (let k = 0; k + 1 < bounds.length; k++) {
    const from = bounds[k] as number;
    const to = bounds[k + 1] as number;
    const covering = valid.filter((i) => i.start <= from && i.end >= to);
    if (covering.length === 0) continue;
    const winner = covering.sort(tieBreak)[0] as Interval;
    const last = out[out.length - 1];
    if (last && last.end === from && sameBody(last, winner)) {
      last.end = to;
    } else {
      out.push({ id: intervalId(from), start: from, end: to, ...body(winner) });
    }
  }
  return out;
}

/**
 * Applies the user's decisions. Time inside a resolution that has no organisation yet, or only a
 * suggested one, becomes `confirmed` for the chosen one. Time already placed stays where it is: a
 * resolution can cover several stretches of unplaced time with another client's work in between,
 * and the decision was not about that. A later decision about exactly the same time replaces the
 * earlier one, or takes it back when it names no organisation. A decision can give the task too.
 * Time outside is unchanged.
 */
export function applyResolutions(
  intervals: readonly Interval[],
  resolutions: readonly Resolution[],
): Interval[] {
  let current = normalise(intervals);
  const latest = new Map(resolutions.map((r) => [`${r.start}:${r.end}`, r]));
  for (const r of resolutions) {
    if (r.end <= r.start || r.orgKey === null || latest.get(`${r.start}:${r.end}`) !== r) continue;
    const next: Interval[] = [];
    for (const i of current) {
      const from = Math.max(i.start, r.start);
      const to = Math.min(i.end, r.end);
      const placed =
        i.orgKey !== null && (i.attribution === 'observed' || i.attribution === 'confirmed');
      if (placed || from >= to) {
        next.push(i);
        continue;
      }
      if (i.start < from) next.push({ ...i, end: from });
      next.push({
        ...(r.workflow === undefined ? i : withTask(i, r.workflow)),
        start: from,
        end: to,
        orgKey: r.orgKey,
        attribution: 'confirmed',
        ...(r.ts === undefined ? {} : { placedAt: r.ts }),
        ...(r.by ? { filled: true as const } : {}),
      });
      if (to < i.end) next.push({ ...i, start: to });
    }
    current = next;
  }
  return normalise(current);
}
