import {
  applyResolutions,
  buildIntervals,
  correctedIntervals,
  correctedWork,
  DONE_GRACE_MS,
  dayStart,
  type Fact,
  type Interval,
  type JobState,
  PROVIDERS,
  type StateFact,
  type WorkflowId,
  type WorkLine,
  weekStart,
} from '@mirror/core';
import {
  allFacts,
  type ClientRecord,
  clientLinks,
  clientRef,
  dismissed,
  type MirrorDB,
  observationsBetween,
  placeItem,
  practiceZone,
} from './db.ts';
import { elsewhereIn } from './elsewhere.ts';
import { practiceKeys, practiceRole } from './practice.ts';

/** Unplaced stretches closer than this, with the same suggestion, are one item to answer. */
export const MERGE_GAP_MS = 10 * 60_000;

/** How far back to replay so that state carried over from before the period is known. */
const LOOKBACK_MS = 24 * 3_600_000;

export interface TodaySummary {
  activeMs: number;
  placedMs: number;
  toCheckMs: number;
  clientCount: number;
  /** Time this week so far, with the person's corrections, as on the week page. */
  weekMs: number;
  /** Time in use today outside the allowed applications, not in any figure, if it is worth a word. */
  elsewhereMs: number;
  /** This Mirror adds its client time to a practice's shared total. */
  inPractice: boolean;
  current: {
    provider: string;
    /** The client's number, when the time is placed. */
    clientRef: number | null;
    clientName: string | null;
    /** The person's own name for the client, or the practice owner's where they gave none. */
    clientLabel: string | null;
    /** The person's own name alone: the one they can change here. */
    ownLabel: string | null;
    /** A name given here goes to the others in the practice. */
    nameShared: boolean;
    workflow: string;
    attribution: Interval['attribution'];
    /** The page shows its own client, so only the task is the person's to say. */
    shown: boolean;
    /**
     * The client to have chosen already, by its number in the list to choose from: the one there
     * is, or the one Mirror would suggest.
     */
    suggested: number | null;
    /** The task the person last gave time in this application, if they did lately. */
    usualTask: string | null;
    /** The time without a client in this application that runs up to now. */
    beforeMs: number;
    msOnClientToday: number;
    /** The state the person last gave this client's task, while it still applies. */
    state: JobState | null;
  } | null;
}

/** Totals of corrected lines: the one sum behind the panel, the dashboard and the report. */
export function totalsOf(lines: readonly WorkLine[]) {
  const sum = (of: (l: WorkLine) => boolean) =>
    lines.reduce((ms, l) => (of(l) ? ms + l.ms : ms), 0);
  const internal = (l: WorkLine) => l.orgKey === null && l.source === 'manual';
  const byClient = new Map<string, number>();
  for (const l of lines) {
    if (l.orgKey !== null) byClient.set(l.orgKey, (byClient.get(l.orgKey) ?? 0) + l.ms);
  }
  return {
    activeMs: sum(() => true),
    placedMs: sum((l) => l.orgKey !== null),
    toCheckMs: sum((l) => l.orgKey === null && !internal(l)),
    manualMs: sum((l) => l.source === 'manual'),
    internalMs: sum(internal),
    byClient,
  };
}

/** Time from Monday until now, with corrections applied. */
async function weekSoFar(db: MirrorDB, now: number): Promise<number> {
  const zone = await practiceZone(db);
  const from = weekStart(now, zone);
  const work = correctedWork(
    await intervalsFor(db, from, now),
    await allFacts(db),
    from,
    now,
    zone,
  );
  return work.lines.reduce((s, l) => s + l.ms, 0);
}

/** Midnight today in the practice's time zone. */
export async function startOfDay(db: MirrorDB, now: number): Promise<number> {
  return dayStart(now, await practiceZone(db));
}

/**
 * Intervals up to `to`. When `to` is the present, a checkpoint is added at that moment so time
 * still being counted runs up to now, and only time still being counted ends exactly at `to`.
 */
export async function intervalsFor(db: MirrorDB, from: number, to: number): Promise<Interval[]> {
  const observations = await observationsBetween(db, from - LOOKBACK_MS, to);
  observations.push({ kind: 'checkpoint', ts: to });
  const resolutions = await db.getAll('resolutions');
  return applyResolutions(buildIntervals(observations), resolutions);
}

/** States older than this are no longer shown as current. */
const STATE_MAX_AGE_MS = 14 * 86_400_000;

/**
 * The latest state the person gave a client's task, if it still applies at `now`. Done stops
 * applying once work on the task carries on after it.
 */
export async function currentState(
  db: MirrorDB,
  orgKey: string,
  workflow: string,
  now: number,
  workedSince: (ts: number) => boolean,
): Promise<JobState | null> {
  const facts = (await allFacts(db)).filter(
    (f): f is StateFact => f.kind === 'state' && f.orgKey === orgKey && f.workflow === workflow,
  );
  /** Given to a run that ended when it was marked done, with work on the task since. */
  const ofEarlierRun = ({ at, ts }: StateFact) =>
    at !== undefined &&
    facts.some(
      (d) =>
        d.state === 'done' &&
        d.ts < ts &&
        (d.at ?? d.ts) >= at - DONE_GRACE_MS &&
        workedSince(d.ts),
    );
  const last = facts
    .filter((f) => now - (f.at ?? f.ts) < STATE_MAX_AGE_MS && !ofEarlierRun(f))
    .sort((a, b) => b.ts - a.ts)[0];
  if (!last) return null;
  if (last.state === 'done' && workedSince(last.ts)) return null;
  return last.state;
}

const placed = (i: Interval) => i.attribution === 'observed' || i.attribution === 'confirmed';

/** Time without the stretches the person left out, which stay out even if some is placed later. */
export function withoutLeftOut<T extends Pick<Interval, 'provider' | 'start' | 'end'>>(
  time: readonly T[],
  hidden: ReadonlyMap<string, number | null>,
): T[] {
  const left = [...hidden].flatMap(([id, end]) => {
    const [, provider, start] = /^(.+):(\d+)$/.exec(id) ?? [];
    return end === null ? [] : [{ provider, start: Number(start), end }];
  });
  return time.flatMap((i) => {
    let pieces = [i];
    for (const l of left) {
      if (l.provider !== i.provider || l.end <= i.start || l.start >= i.end) continue;
      pieces = pieces.flatMap((p) =>
        [
          { ...p, end: Math.min(p.end, l.start) },
          { ...p, start: Math.max(p.start, l.end) },
        ].filter((x) => x.end > x.start),
      );
    }
    return pieces;
  });
}

/**
 * Today's sitting up to `now` that still waits for a client: not what the person has since placed,
 * corrected or left out.
 */
async function openSitting(
  db: MirrorDB,
  intervals: readonly Interval[],
  facts: readonly Fact[],
  from: number,
  now: number,
  zone: string,
): Promise<Interval[]> {
  const today = correctedIntervals(intervals, facts, zone).flatMap((i) =>
    i.end > from ? [{ ...i, start: Math.max(i.start, from) }] : [],
  );
  return sittingTo(withoutLeftOut(today, await dismissed(db)), now);
}

/** The unplaced time in one application that runs up to `now` with no other work in between. */
export function sittingTo(intervals: readonly Interval[], now: number): Interval[] {
  const out: Interval[] = [];
  for (const i of [...intervals].reverse()) {
    const next = out[0];
    if (placed(i)) break;
    if (next ? next.provider !== i.provider || next.start - i.end > MERGE_GAP_MS : i.end !== now)
      break;
    out.unshift(i);
  }
  return out;
}

/**
 * Places the time without a client that runs up to `ts` with the one the person says it was for.
 * The task they give goes to the time whose pages gave the same one as the page they are on.
 */
export async function placeSitting(
  db: MirrorDB,
  orgKey: string,
  task: { page: WorkflowId; said: WorkflowId },
  ts: number,
): Promise<void> {
  const zone = await practiceZone(db);
  const from = dayStart(ts, zone);
  const time = await openSitting(
    db,
    await intervalsFor(db, from, ts),
    await allFacts(db),
    from,
    ts,
    zone,
  );
  await placeItem(db, { stretches: time.filter((i) => i.workflow !== task.page) }, orgKey, ts);
  const same = time.filter((i) => i.workflow === task.page);
  await placeItem(db, { stretches: same }, orgKey, ts, task.said);
}

export async function todaySummary(db: MirrorDB, now: number): Promise<TodaySummary> {
  const zone = await practiceZone(db);
  const from = dayStart(now, zone);
  const intervals = await intervalsFor(db, from, now);
  const facts = await allFacts(db);
  const observations = await observationsBetween(db, from - LOOKBACK_MS, now);
  const { lines } = correctedWork(intervals, facts, from, now, zone);
  const r = totalsOf(lines);
  const clients = new Map<string, ClientRecord>(
    (await db.getAll('clients')).map((c) => [c.orgKey, c]),
  );

  const last = intervals[intervals.length - 1];
  const role = await practiceRole(db);
  let current: TodaySummary['current'] = null;
  if (last && last.end === now) {
    const client = last.orgKey ? clients.get(last.orgKey) : undefined;
    const isPlaced = placed(last);
    const usual = observations.findLast(
      (o) => o.kind === 'working' && o.provider === last.provider,
    );
    // The name of the client it was matched to in the owner's own list.
    const inList = clients.get((await clientLinks(db)).get(last.orgKey ?? '') ?? '');
    current = {
      provider: last.provider,
      clientRef: isPlaced && client ? client.ref : null,
      clientName: isPlaced && client ? clientRef(client.ref) : null,
      clientLabel: isPlaced
        ? (client?.label ?? client?.sharedLabel ?? inList?.label ?? null)
        : null,
      ownLabel: isPlaced ? (client?.label ?? null) : null,
      nameShared:
        isPlaced &&
        last.orgKey !== null &&
        role === 'owner' &&
        (await practiceKeys(db)).has(last.orgKey),
      workflow: last.workflow,
      attribution: last.attribution,
      shown: last.attribution === 'observed',
      suggested: (inList ?? client)?.ref ?? null,
      usualTask: (usual?.kind === 'working' && usual.workflow) || null,
      beforeMs: (await openSitting(db, intervals, facts, from, now, zone)).reduce(
        (s, i) => s + i.end - i.start,
        0,
      ),
      msOnClientToday: isPlaced && last.orgKey ? (r.byClient.get(last.orgKey) ?? 0) : 0,
      state:
        isPlaced && last.orgKey
          ? await currentState(db, last.orgKey, last.workflow, now, (ts) =>
              intervals.some(
                (i) =>
                  i.orgKey === last.orgKey &&
                  i.workflow === last.workflow &&
                  i.end > ts + 60_000 &&
                  (i.attribution === 'observed' || i.attribution === 'confirmed'),
              ),
            )
          : null,
    };
  }
  return {
    activeMs: r.activeMs,
    placedMs: r.placedMs,
    toCheckMs: r.toCheckMs,
    clientCount: r.byClient.size,
    weekMs: await weekSoFar(db, now),
    elsewhereMs: elsewhereIn(observations, facts, await dismissed(db), from, now, zone)[0]?.ms ?? 0,
    inPractice: role !== null,
    current,
  };
}

export interface DurationPart {
  value: string;
  unit: 'h' | 'm' | 's';
}

const HOUR_MS = 3_600_000;

/**
 * Splits a duration for display. Under an hour it keeps the seconds, so short spells are not
 * rounded away ("45s", "3m 45s"); from an hour up it rounds to the nearest minute ("3h 12m").
 */
export function durationParts(ms: number): DurationPart[] {
  const safe = Math.max(0, ms);
  if (safe < HOUR_MS) {
    const seconds = Math.floor(safe / 1000);
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m === 0) return [{ value: String(s), unit: 's' }];
    return [
      { value: String(m), unit: 'm' },
      { value: String(s).padStart(2, '0'), unit: 's' },
    ];
  }
  const minutes = Math.round(safe / 60_000);
  return [
    { value: String(Math.floor(minutes / 60)), unit: 'h' },
    { value: String(minutes % 60).padStart(2, '0'), unit: 'm' },
  ];
}

/** "2h 30m", "45m", "<1m", "0m": whole minutes, for figures where seconds mean nothing. */
export function minutes(ms: number): string {
  if (ms > 0 && ms < 30_000) return '<1m';
  const m = Math.round(Math.max(0, ms) / 60_000);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "3h 12m", "3m 45s", "45s", "0s". */
export function formatDuration(ms: number): string {
  return durationParts(ms)
    .map((part) => `${part.value}${part.unit}`)
    .join(' ');
}

export const WORKFLOW_LABELS: Record<string, string> = {
  bank_reconciliation: 'Bank reconciliation',
  transactions: 'Transactions',
  sales: 'Sales',
  purchases: 'Purchases',
  reporting: 'Reports',
  tax: 'Tax and VAT',
  payroll: 'Payroll',
  contacts: 'Contacts',
  settings: 'Settings',
  filing: 'Company filings',
  practice: 'Practice work',
  compliance: 'Compliance checks',
  communication: 'Email and calls',
  documents: 'Documents and spreadsheets',
  other: 'Other',
};

/** The tasks a person can give time, with the one for none of them last. */
export const TASK_CHOICES: readonly (readonly [string, string])[] = Object.entries(WORKFLOW_LABELS)
  .filter(([id]) => id !== 'other')
  .concat([['other', 'Something else']]);

export const PROVIDER_LABELS: Record<string, string> = {
  ...Object.fromEntries(PROVIDERS.map((p) => [p.id, p.name])),
  // A client the owner brought in, before any page has been matched to it.
  import: 'Your client list',
};
