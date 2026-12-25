import {
  applyResolutions,
  buildIntervals,
  type CorrectionBody,
  type CorrectionRow,
  dayStart,
  forgottenAt,
  LEAST_ANSWERS,
  ledgerOf,
  liveCorrections,
  liveLearning,
  MAPPINGS,
  MOST_ANSWERS,
  monthStart,
  rowKey,
  TASK_ANSWERS,
  type TaskAnswer,
  versionGiving,
  type WorkflowId,
  zoneTime,
} from '@mirror/core';
import { allFacts, type MirrorDB, observationsBetween, practiceZone } from './db.ts';
import { tasksGiven } from './learn.ts';

/**
 * Counts of the answers a person gave about kinds of page, for a practice that chooses to help
 * correct Mirror's own mappings. Only what they said counts: never what Mirror filled in, what it
 * was asked to remember, or time nobody has said anything about. A count holds no client, day or
 * address.
 */

/** How many of a month's answers are among the counts, and why the others are not. */
export interface AnswersKept {
  counted: number;
  /** Too few of the same answer. */
  few: number;
  /** More of the same answer than are ever counted. */
  over: number;
  /** About pages of no kind Mirror knows, or of more than one. */
  elsewhere: number;
}

/** No body has more rows than this. */
const MOST_ROWS = 40;
const DAY_MS = 86_400_000;

type Said = Omit<CorrectionRow, 'provider' | 'n'>;

const taskAnswer = (task: WorkflowId): TaskAnswer | null =>
  TASK_ANSWERS.find((t) => t === task) ?? null;

/** Every answer of a month about a known kind of page, with the moments it was given. */
async function answersIn(db: MirrorDB, period: string, zone: string) {
  const from = zoneTime(zone, Number(period.slice(0, 4)), Number(period.slice(5, 7)), 1);
  const to = monthStart(from, zone, 1);
  const facts = await allFacts(db);
  const learning = liveLearning(facts);
  const forgotten = forgottenAt(learning);
  const given = (ts: number) => ts >= from && ts < to && ts > forgotten;

  const said = new Map<string, { row: Said; at: Set<number> }>();
  const say = (row: Said, at: number) => {
    const key = [row.family, row.mapping, row.suggested, row.confirmed, row.band, row.reason];
    const entry = said.get(key.join('|')) ?? { row, at: new Set<number>() };
    entry.at.add(at);
    said.set(key.join('|'), entry);
  };

  // Changes of task the person made this month. One press is one answer, however many days it covers.
  const changes = liveCorrections(facts).flatMap((f) =>
    f.kind === 'reassign' && !f.by && f.workflow !== f.cell.workflow && given(f.ts) ? [f] : [],
  );
  const known = new Set<number>();
  if (changes.length > 0) {
    // The time they changed may be in an earlier month.
    const days = changes.map((f) => f.cell.day).sort((a, b) => a - b);
    const observations = await observationsBetween(
      db,
      (days[0] as number) - DAY_MS,
      (days[days.length - 1] as number) + 2 * DAY_MS,
    );
    const resolutions = await db.getAll('resolutions');
    const measured = applyResolutions(buildIntervals(observations), resolutions);
    for (const { ts, family, task, source, ...g } of tasksGiven(measured, facts, zone)) {
      const suggested = taskAnswer(g.suggested);
      // Smart mode answers before the mappings are looked at, so its answers go with today's.
      const mapping =
        source === 'model'
          ? MAPPINGS.current
          : versionGiving(family, suggested === 'other' ? null : suggested);
      if (g.rejected || !given(ts) || suggested === null || mapping === null) continue;
      known.add(ts);
      // Null for a task Mirror never gives a ledger's page, such as company filings.
      const confirmed = task === null ? 'other' : taskAnswer(task);
      const band = suggested === 'other' ? 'none' : source === 'model' ? 'low' : 'high';
      const reason = confirmed === null ? 'unsupported' : 'wrong';
      say({ family, mapping, suggested, confirmed: confirmed ?? 'other', band, reason }, ts);
    }
  }

  for (const f of learning) {
    if (f.kind !== 'confirm-task' || !given(f.ts)) continue;
    const suggested = taskAnswer(f.suggested);
    if (suggested === null) continue;
    const { family, answer } = f;
    // Null for what smart mode suggested: its answers go with today's version.
    const made = versionGiving(family, suggested === 'other' ? null : suggested);
    const band = suggested === 'other' ? 'none' : made === null ? 'low' : 'high';
    const confirmed = answer === 'right' ? suggested : 'other';
    const reason = { right: 'confirmed', unsure: 'no_answer', unsupported: 'unsupported' } as const;
    const mapping = made ?? MAPPINGS.current;
    // Said again the same day, it is the same answer.
    say(
      { family, mapping, suggested, confirmed, band, reason: reason[answer] },
      dayStart(f.ts, zone),
    );
  }
  const elsewhere = new Set(changes.map((f) => f.ts).filter((ts) => !known.has(ts))).size;
  return { said: [...said.values()].map(({ row, at }) => ({ row, n: at.size })), elsewhere };
}

/** The month's counts as they would be sent, or null when there are none to send. */
export async function correctionBody(
  db: MirrorDB,
  period: string,
  zone: string,
): Promise<CorrectionBody | null> {
  const rows = (await answersIn(db, period, zone)).said
    .filter(({ n }) => n >= LEAST_ANSWERS)
    .map(
      ({ row, n }): CorrectionRow => ({
        provider: ledgerOf(row.family),
        ...row,
        n: Math.min(n, MOST_ANSWERS),
      }),
    )
    .sort((a, b) => b.n - a.n || (rowKey(a) < rowKey(b) ? -1 : 1))
    .slice(0, MOST_ROWS);
  return rows.length > 0 ? { v: 1, rows } : null;
}

/** How many of the month's answers `correctionBody` counts, and how many it holds back. */
export async function answersKept(db: MirrorDB, period: string): Promise<AnswersKept> {
  const zone = await practiceZone(db);
  const { said, elsewhere } = await answersIn(db, period, zone);
  const all = said.reduce((sum, { n }) => sum + n, 0);
  const few = said.reduce((sum, { n }) => sum + (n < LEAST_ANSWERS ? n : 0), 0);
  const body = await correctionBody(db, period, zone);
  const counted = body?.rows.reduce((sum, r) => sum + r.n, 0) ?? 0;
  return { counted, few, over: all - few - counted, elsewhere };
}
