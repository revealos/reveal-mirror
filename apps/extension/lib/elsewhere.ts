import {
  type Activity,
  addDays,
  correctionsIn,
  dayStart,
  type Observation,
  type Span,
  timeElsewhere,
} from '@mirror/core';
import type { MirrorDB } from './db.ts';

/** Less than this in a day is not worth asking about. */
const MIN_ELSEWHERE_MS = 15 * 60_000;

/**
 * One day's time in use outside the allowed applications, that the person has not spoken for. It
 * does not say where it was: Mirror cannot see that, and keeps nothing about it.
 */
export interface Elsewhere {
  /** Stable while the day's time does not change. */
  id: string;
  day: number;
  /** When the last of it ended. */
  end: number;
  ms: number;
  spans: Span[];
}

const idOf = (day: number) => `elsewhere:${day}`;

/** What is left of `spans` without the time in `taken`. */
function without(spans: readonly Span[], taken: readonly Span[]): Span[] {
  return taken.reduce<Span[]>(
    (left, t) =>
      left.flatMap((s) =>
        t.end <= s.start || t.start >= s.end
          ? [s]
          : [
              { start: s.start, end: Math.min(s.end, t.start) },
              { start: Math.max(s.start, t.end), end: s.end },
            ].filter((x) => x.end > x.start),
      ),
    [...spans],
  );
}

/** Time in [from, to) outside the allowed applications, by day, latest first. */
export function elsewhereIn(
  observations: readonly Observation[],
  facts: readonly { kind: string }[],
  hidden: ReadonlyMap<string, number | null>,
  from: number,
  to: number,
  zone: string,
): Elsewhere[] {
  // Work the person entered for the same moments is an answer already.
  const said = correctionsIn(facts, zone).flatMap((c): Span[] =>
    c.kind !== 'manual'
      ? []
      : (c.covers ?? (c.start === null ? [] : [{ start: c.start, end: c.start + c.ms }])),
  );
  const days = new Map<number, Span[]>();
  for (const s of without(timeElsewhere(observations, from, to), said)) {
    for (let day = dayStart(s.start, zone); day < s.end; ) {
      const next = addDays(day, 1, zone);
      // Time they left out stays out. What comes after it that day is new.
      const start = Math.max(s.start, day, hidden.get(idOf(day)) ?? 0);
      const end = Math.min(s.end, next);
      if (end > start) days.set(day, [...(days.get(day) ?? []), { start, end }]);
      day = next;
    }
  }
  return [...days]
    .map(([day, spans]) => ({
      id: idOf(day),
      day,
      end: (spans.at(-1) as Span).end,
      ms: spans.reduce((s, x) => s + x.end - x.start, 0),
      spans,
    }))
    .filter((d) => d.ms >= MIN_ELSEWHERE_MS)
    .sort((a, b) => b.day - a.day);
}

/** Adds a day's time outside the allowed applications as work the person entered. */
export async function addElsewhere(
  db: MirrorDB,
  item: Pick<Elsewhere, 'day' | 'ms' | 'spans'>,
  work: { orgKey: string | null; activity: Activity; ms?: number },
  ts: number,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.add('facts', {
    kind: 'manual',
    id,
    ts,
    day: item.day,
    start: null,
    ms: work.ms ?? item.ms,
    orgKey: work.orgKey,
    activity: work.activity,
    covers: item.spans,
  });
  return id;
}
