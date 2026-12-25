import { useCallback, useEffect, useRef, useState } from 'react';
import type { Months } from '../../lib/ask.ts';
import { loadMonths, withUsual } from '../../lib/ask-months.ts';
import type { MirrorDB, ReadObservations } from '../../lib/db.ts';
import { type ExploreState, fromHash, START, stale, toHash } from '../../lib/explore.ts';
import { followUp } from '../../lib/impact.ts';
import { type Insight, type PutAway, putAway } from '../../lib/insights.ts';
import type { Report } from '../../lib/report.ts';

/** The month an address asks for, or now. */
export function monthFromHash(now: number): number {
  const m = /(?:^#|&)month=(\d{4})-(\d{2})(?:&|$)/.exec(location.hash);
  const at = m ? new Date(Number(m[1]), Number(m[2]) - 1, 15, 12).getTime() : now;
  return Math.min(at, now);
}

/**
 * The value, or null when it could not be had. For what the first load waits for but does not need:
 * a part that fails is left out, and what waits for it is shown all the same.
 */
export async function orNull<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    console.error('Mirror:', error);
    return null;
  }
}

/** What has been put away, and a measured change that is ready to look at, as the page opens. */
export interface Opening {
  away: PutAway;
  measured: Insight | null;
}

/** Fails when what was put away cannot be read, because saving over it would lose it. */
export async function opening(db: MirrorDB, now: number): Promise<Opening> {
  const away = await putAway(db);
  return { away, measured: await orNull(() => followUp(db, away, now)) };
}

/**
 * The month's figures, the same days of the month before and of last year, and what is shown of
 * them. What is shown stays the same from month to month and is kept in the page's address.
 */
export function useProfit(
  report: Report | null,
  db: () => Promise<MirrorDB>,
  read: ReadObservations,
) {
  const [state, setState] = useState<ExploreState>(START);
  const [months, setMonths] = useState<Months | null>(null);
  // What the page opens with, and whether the first load is over. The page waits for both before it
  // shows what goes under them, so that nothing moves as someone reaches for it.
  const [opened, setOpened] = useState<Opening | null>(null);
  const [settled, setSettled] = useState(false);
  const started = useRef(false);
  const turn = useRef(0);
  const { scope } = state;

  useEffect(() => {
    if (!report) return;
    const mine = ++turn.current;
    (async () => {
      const d = await db();
      const now = report.to;
      const wanted = started.current ? scope : fromHash(location.hash, EMPTY).scope;
      const load = (at: typeof scope) => loadMonths(d, report.from, now, { scope: at, read });
      // A month the practice has no total for is shown from this computer instead.
      const loaded = (await load(wanted)) ?? (await load('device'));
      const first = started.current ? null : await opening(d, Date.now());
      if (mine !== turn.current) return;
      setSettled(true);
      if (!loaded) return;
      if (first) setOpened((o) => o ?? first);
      setMonths(loaded);
      const actual = loaded.now.scope;
      if (!started.current) {
        started.current = true;
        setState({ ...fromHash(location.hash, loaded.now), scope: actual });
      } else
        setState((s) => {
          const gone = stale(s.where, loaded.now);
          return s.scope === actual && !gone
            ? s
            : { ...s, scope: actual, where: gone ? {} : s.where };
        });
      const all = await withUsual(d, report.from, now, loaded, {
        scope: actual,
        read,
        stop: () => mine !== turn.current,
      });
      if (mine === turn.current) setMonths(all);
    })().catch((error: unknown) => {
      // The rest of the page does not depend on these figures.
      console.error('Mirror:', error);
      if (mine === turn.current) setSettled(true);
    });
  }, [report, db, read, scope]);

  useEffect(() => {
    if (!started.current || !months) return;
    const hash = [report?.current ? '' : `month=${months.now.monthKey}`, toHash(state, months.now)]
      .filter(Boolean)
      .join('&');
    history.replaceState(null, '', hash ? `#${hash}` : location.pathname);
  }, [state, months, report?.current]);

  const change = useCallback(
    (next: Partial<ExploreState>) => setState((s) => ({ ...s, ...next })),
    [],
  );
  return { months, opened, settled, state, change };
}

/** Enough of a month to read the scope from an address before any month has loaded. */
const EMPTY = {
  names: new Map(),
  services: [],
  profit: { cells: [] },
} as unknown as Months['now'];
