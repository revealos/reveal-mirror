import { normalise } from './normalise.ts';
import type { Interval } from './types.ts';

/** Work on the same client after a longer break than this is a return visit. */
export const VISIT_GAP_MS = 30 * 60_000;
/** A sitting shorter than this is a glance, such as the wrong client opened and closed again. */
export const VISIT_MIN_MS = 60_000;

/**
 * Sittings per client in [from, to): a break longer than VISIT_GAP_MS starts a new one. Only time
 * placed on a client counts; suggested time does not, nor does a sitting under VISIT_MIN_MS.
 */
export function visitsIn(
  intervals: readonly Interval[],
  from: number,
  to: number,
): Map<string, number> {
  const sitting = new Map<string, { end: number; ms: number; counted: boolean }>();
  const visits = new Map<string, number>();
  for (const i of normalise(intervals)) {
    const placed = (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey;
    if (!placed || i.end <= from || i.start >= to) continue;
    const key = i.orgKey as string;
    let s = sitting.get(key);
    if (!s || i.start - s.end > VISIT_GAP_MS) {
      s = { end: i.end, ms: 0, counted: false };
      sitting.set(key, s);
    }
    s.end = Math.max(s.end, i.end);
    s.ms += i.end - i.start;
    if (s.counted || s.ms < VISIT_MIN_MS) continue;
    s.counted = true;
    visits.set(key, (visits.get(key) ?? 0) + 1);
  }
  return visits;
}
