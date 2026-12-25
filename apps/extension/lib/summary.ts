import {
  applyResolutions,
  buildIntervals,
  correctedWork,
  DONE_GRACE_MS,
  dayStart,
  type Interval,
  type JobState,
  PROVIDERS,
  type StateFact,
  type WorkLine,
  weekStart,
} from '@mirror/core';
import {
  allFacts,
  type ClientRecord,
  clientLinks,
  clientRef,
  type MirrorDB,
  observationsBetween,
  practiceZone,
} from './db.ts';
import { practiceKeys, practiceRole } from './practice.ts';

/** How far back to replay so that state carried over from before the period is known. */
const LOOKBACK_MS = 24 * 3_600_000;

export interface TodaySummary {
  activeMs: number;
  placedMs: number;
  toCheckMs: number;
  clientCount: number;
  /** Time this week so far, with the person's corrections, as on the week page. */
  weekMs: number;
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

export async function todaySummary(db: MirrorDB, now: number): Promise<TodaySummary> {
  const from = await startOfDay(db, now);
  const intervals = await intervalsFor(db, from, now);
  const { lines } = correctedWork(intervals, await allFacts(db), from, now, await practiceZone(db));
  const r = totalsOf(lines);
  const clients = new Map<string, ClientRecord>(
    (await db.getAll('clients')).map((c) => [c.orgKey, c]),
  );

  const last = intervals[intervals.length - 1];
  const role = await practiceRole(db);
  let current: TodaySummary['current'] = null;
  if (last && last.end === now) {
    const client = last.orgKey ? clients.get(last.orgKey) : undefined;
    const placed = last.attribution === 'observed' || last.attribution === 'confirmed';
    // The name of the client it was matched to in the owner's own list.
    const listed = clients.get((await clientLinks(db)).get(last.orgKey ?? '') ?? '')?.label;
    current = {
      provider: last.provider,
      clientRef: placed && client ? client.ref : null,
      clientName: placed && client ? clientRef(client.ref) : null,
      clientLabel: placed ? (client?.label ?? client?.sharedLabel ?? listed ?? null) : null,
      ownLabel: placed ? (client?.label ?? null) : null,
      nameShared:
        placed &&
        last.orgKey !== null &&
        role === 'owner' &&
        (await practiceKeys(db)).has(last.orgKey),
      workflow: last.workflow,
      attribution: last.attribution,
      msOnClientToday: placed && last.orgKey ? (r.byClient.get(last.orgKey) ?? 0) : 0,
      state:
        placed && last.orgKey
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

export const PROVIDER_LABELS: Record<string, string> = {
  ...Object.fromEntries(PROVIDERS.map((p) => [p.id, p.name])),
  // A client the owner brought in, before any page has been matched to it.
  import: 'Your client list',
};
