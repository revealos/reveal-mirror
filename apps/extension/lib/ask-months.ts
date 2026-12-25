import { zoneParts } from '@mirror/core';
import type { Months } from './ask.ts';
import { type MirrorDB, practiceZone, type ReadObservations } from './db.ts';
import { loadProfit, type Scope } from './profit.ts';

interface Options {
  scope?: Scope;
  read?: ReadObservations;
}

/**
 * The month `ts` falls in, the one before and the same one last year. While the month is still
 * going, the others stop at the same day. Null when the practice has no total for it.
 */
export async function loadMonths(
  db: MirrorDB,
  ts: number,
  now: number,
  options: Options = {},
): Promise<Months | null> {
  const zone = await practiceZone(db);
  const at = (t: number) => {
    const { year, month } = zoneParts(t, zone);
    return year * 12 + month;
  };
  const same = at(ts) === at(now) ? { sameDaysAs: now } : {};
  const [current, before, year] = await Promise.all([
    loadProfit(db, ts, now, options),
    loadProfit(db, ts, now, { ...options, back: 1, ...same }),
    loadProfit(db, ts, now, { ...options, back: 12, ...same }),
  ]);
  return current && { now: current, before, year };
}

/**
 * The same with the three months before a finished month, which say what is usual. They are only
 * needed for some questions, so a page can show the rest before reading them.
 */
export async function withUsual(
  db: MirrorDB,
  ts: number,
  now: number,
  months: Months,
  options: Options & { stop?: () => boolean } = {},
): Promise<Months> {
  if (months.now.partial) return months;
  const { stop, ...how } = options;
  const earlier = [];
  // One at a time, and no further once the figures have changed, so a save is never kept waiting.
  for (const back of [2, 3]) {
    if (stop?.()) return months;
    earlier.push(await loadProfit(db, ts, now, { ...how, back }));
  }
  return { ...months, usual: [months.before, ...earlier].flatMap((m) => m ?? []) };
}
