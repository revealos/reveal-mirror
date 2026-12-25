/**
 * What there is to send for a practice that takes part in comparisons, and the turn that sends it.
 * The preview in Settings and the sender use the same function, so what is shown is what goes.
 */
import {
  CONSENT_VERSION,
  type Contribution,
  type MonthInput,
  type NotReady,
  openPeriod,
  PURPOSES,
  type Purpose,
  peerReadiness,
  periodStart,
  windowFor,
} from '@mirror/core';
import { answersKept, correctionBody } from './answers.ts';
import { contributeTurn, takingPart } from './bench.ts';
import { type MirrorDB, practiceZone } from './db.ts';
import { finishedOutcomes } from './impact.ts';
import {
  METRIC_TITLES,
  MISSING_TEXT,
  practiceHistory,
  practiceTraits,
  wholeTraits,
} from './metrics.ts';
import { type BenchTransport, benchHost, benchServer } from './net/benchmarks.ts';
import { addToLog } from './net/requests.ts';
import { practiceView, syncStatus } from './practice.ts';

export { takingPart } from './bench.ts';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const periodText = (period: string): string =>
  period.includes('H')
    ? `the ${period.endsWith('1') ? 'first' : 'second'} half of ${period.slice(0, 4)}`
    : MONTH.format(periodStart(period));

/** The bodies for a purpose and period as things stand: what the preview shows and what is sent. */
async function bodiesNow(
  db: MirrorDB,
  purpose: Purpose,
  period: string,
  since: number,
  now: number,
): Promise<Contribution['body'][]> {
  if (purpose === 'correction') {
    const body = await correctionBody(db, period, await practiceZone(db));
    return body ? [body] : [];
  }
  const traits = wholeTraits(await practiceTraits(db));
  if (!traits) return [];
  if (purpose === 'outcome') return finishedOutcomes(db, period, since, traits, now);
  const month = (await practiceHistory(db, now))?.months.find((m) => m.month === period);
  const values = month ? peerReadiness(month).values : {};
  return Object.keys(values).length > 0 ? [{ v: 1, traits, values }] : [];
}

/**
 * The practice total must have been read since the days for sending began, so that colleagues' last
 * hours of the month, and a changed mind, are in it.
 */
async function readFor(db: MirrorDB, period: string): Promise<boolean> {
  const status = await syncStatus(db);
  const read = status?.okAt ?? (status?.ok ? status.at : 0);
  return read >= windowFor(period).from;
}

/** What the sender is given: null while it cannot be told, so that nothing is sent or taken back. */
export async function bodiesFor(
  db: MirrorDB,
  purpose: Purpose,
  period: string,
  since: number,
  now: number,
): Promise<Contribution['body'][] | null> {
  if (purpose === 'peer' && (await readFor(db, period))) {
    // Someone's no is acted on whatever else is missing.
    const total = (await practiceView(db))[period];
    if (total && total.contributors > (total.agreed ?? 0)) return [];
  }
  if (purpose !== 'correction') {
    const known = (await readFor(db, period)) && wholeTraits(await practiceTraits(db));
    if (!known) return null;
  }
  if (purpose === 'peer') {
    // A new code leaves its first months out of the history, though nobody refused. A no added
    // under the new code still shows in the total.
    const month = (await practiceHistory(db, now))?.months.find((m) => m.month === period);
    // Figures from one Mirror were sent only while it was known to be the owner's. A new code, or
    // time, makes this Mirror forget what it added, and that is not a reason to take them back.
    if (!month || (month.contributors === 1 && !month.mine)) return null;
  }
  if (purpose === 'outcome' && openPeriod('outcome', now) !== period) {
    const traits = wholeTraits(await practiceTraits(db));
    const sent = (await takingPart(db))?.sent.map((s) => s.body) ?? [];
    return traits ? finishedOutcomes(db, period, since, traits, now, sent) : null;
  }
  return bodiesNow(db, purpose, period, since, now);
}

const WHAT = {
  join: 'Taking part in comparisons',
  peer: 'Monthly figures for comparisons',
  outcome: 'Result of a measured change',
  correction: 'Counts of page suggestions put right',
  drop: 'Remove one part of what was sent',
  leave: 'Remove everything sent for comparisons',
};

/** The same service, with each call noted in the log shown in Settings. */
function noted(db: MirrorDB, server: BenchTransport): BenchTransport {
  const note = async <T>(what: string, task: () => Promise<T>, arrived: (v: T) => boolean) => {
    let result: 'Sent' | 'Not sent' = 'Not sent';
    try {
      const value = await task();
      if (arrived(value)) result = 'Sent';
      return value;
    } finally {
      await addToLog(db, { at: Date.now(), host: benchHost(), what, result });
    }
  };
  return {
    contribute: (call) =>
      note(
        WHAT[call.op === 'put' ? call.purpose : call.op],
        () => server.contribute(call),
        (a) => a === 'ok',
      ),
    releases: () =>
      note(
        'Read the published summaries',
        () => server.releases(),
        () => true,
      ),
  };
}

/** The service with its log, or null in a build that has none. */
export const comparisons = (db: MirrorDB): BenchTransport | null =>
  benchServer && noted(db, benchServer);

/** One turn of taking part: a removal first, then whatever is due. Nothing without agreement. */
export async function takeTurn(db: MirrorDB, now: number): Promise<void> {
  const server = comparisons(db);
  if (!server) return;
  await contributeTurn(
    db,
    server,
    (purpose, period, since) => bodiesFor(db, purpose, period, since, now),
    now,
  );
}

// ---- Before anything is sent.

const STOP_TEXT: Record<NotReady, string> = {
  part_month: 'The month is not over and added up yet.',
  few_mirrors: 'With so few Mirrors in the practice, a figure could be one person’s work.',
  not_agreed: 'Not everyone whose time is in the month has agreed.',
  few_clients: 'Fewer than five clients had 15 minutes or more of work.',
  few_hours: 'There were fewer than 20 hours of client work.',
};

export interface Preview {
  /** Exactly what would be sent. */
  items: Contribution[];
  /** Why there is no more than that, and when it goes. */
  notes: string[];
  /** Some of it can be sent today. */
  due: boolean;
  /** The wording has changed since it was agreed to. */
  newWords: boolean;
}

/** The month's figures as they stand, and in words what holds the rest back. */
function monthly(m: MonthInput): {
  values: ReturnType<typeof peerReadiness>['values'];
  why: string[];
} {
  const { values, stops, withheld } = peerReadiness(m);
  return {
    values,
    why: stops.length
      ? stops.map((s) => STOP_TEXT[s])
      : withheld.map(
          ({ metric, why }) =>
            `${METRIC_TITLES[metric.slice(0, metric.indexOf('@')) as keyof typeof METRIC_TITLES]} is left out. ${MISSING_TEXT[why]}`,
        ),
  };
}

/** The period to be sent next: the one open now, or the one after everything already over. */
function nextPeriod(purpose: Purpose, now: number, since: number): string {
  const open = openPeriod(purpose, now);
  if (open && periodStart(open) > since) return open;
  const d = new Date(now);
  let [year, month] = [d.getUTCFullYear(), d.getUTCMonth()];
  // The month before this one is still to come until its days for sending begin.
  if (purpose !== 'outcome') {
    const last = new Date(Date.UTC(year, month - 1, 1));
    const key = (x: Date) => x.toISOString().slice(0, 7);
    if (now < windowFor(key(last)).from && last.getTime() > since) return key(last);
    while (Date.UTC(year, month, 1) <= since) month += 1;
    return key(new Date(Date.UTC(year, month, 1)));
  }
  let half = month < 6 ? 1 : 2;
  const back = () => (half === 2 ? `${year}-H1` : `${year - 1}-H2`);
  if (now < windowFor(back()).from && periodStart(back()) > since) return back();
  while (periodStart(`${year}-H${half}`) <= since) {
    if (half === 2) year += 1;
    half = half === 1 ? 2 : 1;
  }
  return `${year}-H${half}`;
}

/** What is due next, as it stands now. Before agreeing, the last whole month as an illustration. */
export async function nextToSend(db: MirrorDB, now: number): Promise<Preview> {
  const out: Preview = { items: [], notes: [], due: false, newWords: false };
  const traits = wholeTraits(await practiceTraits(db));
  const history = await practiceHistory(db, now);
  if (!history) return out;
  const part = await takingPart(db);
  if (!part || part.refused) {
    const last = history.months.at(-1);
    if (!last || !traits) return out;
    // Shown to the owner alone, so it does not wait for the others to be asked.
    const { values } = monthly({ ...last, agreed: last.contributors });
    if (Object.keys(values).length)
      out.items.push({ purpose: 'peer', period: last.month, body: { v: 1, traits, values } });
    return out;
  }
  if (part.state === 'leaving') return out;
  out.newWords = part.consent !== CONSENT_VERSION;
  if (!traits) out.notes.push('Say what kind of practice this is, above, or nothing can be sent.');
  for (const purpose of PURPOSES) {
    const since = part.parts[purpose];
    if (since === undefined) continue;
    const period = nextPeriod(purpose, now, since);
    const { from, to } = windowFor(period);
    const bodies = await bodiesNow(db, purpose, period, since, now);
    out.items.push(...bodies.map((body) => ({ purpose, period, body }) as Contribution));
    const when = `between ${DAY.format(from)} and ${DAY.format(to - 1)}`;
    const name = {
      peer: 'Monthly figures',
      outcome: 'Results of changes',
      correction: 'Counts of suggestions put right',
    }[purpose];
    out.notes.push(
      `${name}: next for ${periodText(period)}, sent ${when}${
        bodies.length ? '. The figures shown are worked out again on the day' : ''
      }.`,
    );
    if (bodies.length && openPeriod(purpose, now) === period && !part.paused) {
      const sent = (body: Contribution['body']) =>
        part.sent.some(
          (s) =>
            !s.unsure &&
            s.purpose === purpose &&
            s.period === period &&
            JSON.stringify(s.body) === JSON.stringify(body),
        );
      if (bodies.every(sent)) out.notes.push('It has been sent.');
      else if (purpose === 'correction' || (await readFor(db, period))) out.due = true;
      else
        out.notes.push(
          'It waits until this Mirror has read the practice total again. “Add now”, under Practice, does that.',
        );
    }
    if (purpose === 'peer') {
      const month = history.months.find((m) => m.month === period);
      if (month) out.notes.push(...monthly(month).why);
    }
    if (purpose === 'correction' && periodStart(period) <= now) {
      const kept = await answersKept(db, period);
      if (kept.few)
        out.notes.push(
          `${kept.few} ${kept.few === 1 ? 'answer is' : 'answers are'} not counted, because fewer than three were the same.`,
        );
    }
  }
  return out;
}
