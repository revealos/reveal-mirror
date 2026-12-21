import { normalise } from './normalise.ts';
import type { Interval } from './types.ts';

/** Work on the same client after a longer break than this is a return visit. */
export const VISIT_GAP_MS = 30 * 60_000;

/**
 * Sittings per client in [from, to): a break longer than VISIT_GAP_MS starts a new one. Only time
 * placed on a client counts; suggested time does not.
 */
export function visitsIn(
  intervals: readonly Interval[],
  from: number,
  to: number,
): Map<string, number> {
  const last = new Map<string, number>();
  const visits = new Map<string, number>();
  for (const i of normalise(intervals)) {
    const placed = (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey;
    if (!placed || i.end <= from || i.start >= to) continue;
    const key = i.orgKey as string;
    const end = last.get(key);
    if (end === undefined || i.start - end > VISIT_GAP_MS)
      visits.set(key, (visits.get(key) ?? 0) + 1);
    last.set(key, Math.max(end ?? 0, i.end));
  }
  return visits;
}
