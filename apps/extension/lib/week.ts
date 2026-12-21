import {
  applyResolutions,
  buildIntervals,
  type Correction,
  correctedWork,
  daysIn,
  isCorrection,
  normalise,
  type Observation,
  type ReasonFact,
  type WorkLine,
  weekStart,
  zoneFormat,
  zoneParts,
} from '@mirror/core';
import { activityLabel, SOURCE_LABELS } from './activities.ts';
import {
  allFacts,
  type Budget,
  budgets,
  type ClientRecord,
  clientRef,
  type MirrorDB,
  observationsBetween,
  practiceZone,
} from './db.ts';
import { csvCell } from './report.ts';
import { WORKFLOW_LABELS } from './summary.ts';

const LOOKBACK_MS = 24 * 3_600_000;
const LOOKAHEAD_MS = 2 * 60_000;
const MIN = 60_000;
/** Work on the same client after a longer break than this is a return visit. */
export const VISIT_GAP_MS = 30 * MIN;

export interface WeekClient {
  orgKey: string;
  /** "Client 007". */
  name: string;
  label: string | null;
  /** Time per day, Monday first. */
  byDay: number[];
  ms: number;
  /** Separate sittings on this client in the week. */
  visits: number;
  budget: Budget | null;
  /** Time over a weekly budget; null without one. */
  overMs: number | null;
  lines: WorkLine[];
  reasons: ReasonFact[];
}

export interface WeekReport {
  /** Monday at midnight, and the following Monday, in the practice's time zone. */
  from: number;
  end: number;
  /** `end`, or now while the week is still running. */
  to: number;
  zone: string;
  current: boolean;
  /** "14–20 Dec 2026". */
  range: string;
  /** Midnight at the start of each day, Monday first. */
  days: number[];
  clients: WeekClient[];
  /** Recorded time no client has been given yet, per day. */
  toCheck: { byDay: number[]; ms: number; lines: WorkLine[] };
  /** Work entered as not for any client, per day. */
  internal: { byDay: number[]; ms: number; lines: WorkLine[] };
  ms: number;
  placedMs: number;
  byDay: number[];
  excludedMs: number;
  replacedMs: number;
  pausedMs: number;
  daysRecorded: number;
  returnVisits: number;
  overBudget: { clients: number; ms: number };
  /** Total for the week before, when both weeks are complete. */
  previousMs: number | null;
  /** The person's corrections that apply to this week, newest first, with undone ones left out. */
  changes: Correction[];
  lead: { text: string; basis: string[] };
}

/** "2h 30m", "45m", "0m": whole minutes. */
export function minutes(ms: number): string {
  const m = Math.round(Math.max(0, ms) / MIN);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function rangeLabel(from: number, end: number, zone: string): string {
  const a = zoneParts(from, zone);
  const b = zoneParts(end - 1, zone);
  const month = (ts: number) => zoneFormat(zone, { month: 'short' }).format(ts);
  if (a.month === b.month) return `${a.day}–${b.day} ${month(from)} ${b.year}`;
  if (a.year === b.year) return `${a.day} ${month(from)} – ${b.day} ${month(end - 1)} ${b.year}`;
  return `${a.day} ${month(from)} ${a.year} – ${b.day} ${month(end - 1)} ${b.year}`;
}

/** Time the person had Mirror paused in [from, to). */
function pausedIn(observations: readonly Observation[], from: number, to: number): number {
  let ms = 0;
  let since: number | null = null;
  for (const o of [...observations].sort((a, b) => a.ts - b.ts)) {
    if (o.kind !== 'lifecycle') continue;
    if (o.event === 'pause' && since === null) since = o.ts;
    if (o.event === 'resume' && since !== null) {
      ms += Math.max(0, Math.min(o.ts, to) - Math.max(since, from));
      since = null;
    }
  }
  if (since !== null) ms += Math.max(0, to - Math.max(since, from));
  return ms;
}

/** Sittings per client in [from, to): a break longer than VISIT_GAP_MS starts a new one. */
function visitsIn(
  intervals: ReturnType<typeof normalise>,
  from: number,
  to: number,
): Map<string, number> {
  const last = new Map<string, number>();
  const visits = new Map<string, number>();
  for (const i of intervals) {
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

async function intervalsFor(db: MirrorDB, from: number, end: number, now: number) {
  const current = now < end;
  const observations = await observationsBetween(
    db,
    from - LOOKBACK_MS,
    current ? now : Math.min(now, end + LOOKAHEAD_MS),
  );
  if (current) observations.push({ kind: 'checkpoint', ts: now });
  const intervals = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));
  return { observations, intervals };
}

const dayIndex = (days: number[], day: number) => days.indexOf(day);

function lead(week: Omit<WeekReport, 'lead'>): WeekReport['lead'] {
  const named = (c: WeekClient) => (c.label ? `${c.name} · ${c.label}` : c.name);
  let text: string;
  let basis: string[] = [];
  const over = week.clients.filter((c) => (c.overMs ?? 0) > 0);
  if (week.ms === 0) {
    text = week.current ? 'Nothing recorded yet this week.' : 'Mirror recorded no work this week.';
    basis = ['Mirror measures time only in the accounting software you have switched on.'];
  } else if (over.length > 0) {
    const n = over.length;
    text = `${n === 1 ? 'One client' : `${n} clients`} went over ${n === 1 ? 'its' : 'their'} weekly budget, by ${minutes(week.overBudget.ms)} in all. Worth a look at what the extra time went on.`;
    basis = over.map(
      (c) => `${named(c)}: ${minutes(c.ms)} against ${minutes((c.budget?.minutes ?? 0) * MIN)}`,
    );
  } else if (week.toCheck.ms >= 30 * MIN && week.toCheck.ms >= week.ms * 0.2) {
    text = `${minutes(week.toCheck.ms)} of this week still needs a client. Placing it makes the client figures complete.`;
    basis = [`${minutes(week.placedMs)} is already placed with a client.`];
  } else {
    const top = week.clients[0];
    if (top) {
      text = `${named(top)} took the most time: ${minutes(top.ms)}, over ${top.visits} ${top.visits === 1 ? 'visit' : 'visits'}.`;
      basis = week.clients.slice(1, 4).map((c) => `${named(c)}: ${minutes(c.ms)}`);
    } else {
      text = `${minutes(week.ms)} recorded, none of it placed with a client yet.`;
    }
  }
  if (!week.current && week.ms > 0 && week.daysRecorded < 3) {
    basis.push(
      `Mirror recorded on ${week.daysRecorded} ${week.daysRecorded === 1 ? 'day' : 'days'} this week, so this is only part of the picture.`,
    );
  }
  return { text, basis };
}

/** The Monday-to-Sunday week containing `ts`, as of `now`. */
export async function buildWeek(db: MirrorDB, ts: number, now: number): Promise<WeekReport> {
  const zone = await practiceZone(db);
  const from = weekStart(ts, zone);
  const end = weekStart(ts, zone, 1);
  const current = now < end;
  const to = Math.max(from, current ? now : end);
  const days = daysIn(from, end, zone);

  const { observations, intervals } = await intervalsFor(db, from, end, now);
  const facts = await allFacts(db);
  const work = correctedWork(intervals, facts, from, to, zone);
  const clientRecords = new Map<string, ClientRecord>(
    (await db.getAll('clients')).map((c) => [c.orgKey, c]),
  );
  const allBudgets = new Map((await budgets(db)).map((b) => [b.orgKey, b]));
  const visits = visitsIn(normalise(intervals), from, to);

  const empty = () => days.map(() => 0);
  const clients = new Map<string, WeekClient>();
  const toCheck = { byDay: empty(), ms: 0, lines: [] as WorkLine[] };
  const internal = { byDay: empty(), ms: 0, lines: [] as WorkLine[] };
  const byDay = empty();
  for (const line of work.lines) {
    const d = dayIndex(days, line.day);
    if (d < 0) continue;
    byDay[d] = (byDay[d] ?? 0) + line.ms;
    let bucket: { byDay: number[]; ms: number; lines: WorkLine[] };
    if (line.orgKey === null) bucket = line.source === 'manual' ? internal : toCheck;
    else {
      let c = clients.get(line.orgKey);
      if (!c) {
        const record = clientRecords.get(line.orgKey);
        c = {
          orgKey: line.orgKey,
          name: record ? clientRef(record.ref) : 'Client',
          label: record?.label ?? null,
          byDay: empty(),
          ms: 0,
          visits: visits.get(line.orgKey) ?? 0,
          budget: allBudgets.get(line.orgKey) ?? null,
          overMs: null,
          lines: [],
          reasons: [],
        };
        clients.set(line.orgKey, c);
      }
      bucket = c;
    }
    bucket.byDay[d] = (bucket.byDay[d] ?? 0) + line.ms;
    bucket.ms += line.ms;
    bucket.lines.push(line);
  }
  for (const r of work.reasons) clients.get(r.orgKey)?.reasons.push(r);

  const rows = [...clients.values()].sort((a, b) => b.ms - a.ms);
  let overClients = 0;
  let overMs = 0;
  for (const c of rows) {
    if (c.budget?.period !== 'week') continue;
    c.overMs = Math.max(0, c.ms - c.budget.minutes * MIN);
    // Only time over a budget counts; time under one never offsets another client's.
    if (c.overMs > 0) {
      overClients++;
      overMs += c.overMs;
    }
  }

  let previousMs: number | null = null;
  if (!current) {
    const prevFrom = weekStart(from, zone, -1);
    const prev = await intervalsFor(db, prevFrom, from, now);
    previousMs = correctedWork(prev.intervals, facts, prevFrom, from, zone).lines.reduce(
      (s, l) => s + l.ms,
      0,
    );
  }

  const firstDay = from;
  const withdrawn = new Set(
    facts.filter(isCorrection).flatMap((f) => (f.kind === 'withdraw' ? [f.target] : [])),
  );
  const changes = facts
    .filter(isCorrection)
    .filter((f) => f.kind !== 'withdraw' && !withdrawn.has(f.id))
    .filter((f) => {
      const day =
        f.kind === 'split' || f.kind === 'reassign' || f.kind === 'exclude'
          ? f.cell.day
          : f.kind === 'manual'
            ? f.start === null
              ? f.day
              : f.start
            : f.kind === 'reason'
              ? f.day
              : -1;
      return day >= firstDay && day < end;
    })
    .sort((a, b) => b.ts - a.ts);

  const ms = byDay.reduce((s, x) => s + x, 0);
  const base: Omit<WeekReport, 'lead'> = {
    from,
    end,
    to,
    zone,
    current,
    range: rangeLabel(from, end, zone),
    days,
    clients: rows,
    toCheck,
    internal,
    ms,
    placedMs: rows.reduce((s, c) => s + c.ms, 0),
    byDay,
    excludedMs: work.excludedMs,
    replacedMs: work.replacedMs,
    pausedMs: pausedIn(observations, from, to),
    daysRecorded: byDay.filter((x) => x > 0).length,
    returnVisits: rows.reduce((s, c) => s + Math.max(0, c.visits - 1), 0),
    overBudget: { clients: overClients, ms: overMs },
    previousMs: previousMs !== null && previousMs > 0 ? previousMs : null,
    changes,
  };
  return { ...base, lead: lead(base) };
}

/** The date of a day in the practice's time zone, as 2026-12-14. */
export function isoDay(day: number, zone: string): string {
  const p = zoneParts(day, zone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** One row per day, client, task and activity, for a timesheet. Names only when asked for. */
export function timesheetCsv(week: WeekReport, withNames: boolean): string {
  const header = ['Date', 'Client', ...(withNames ? ['Name'] : []), 'Task', 'Activity'];
  const rows: (string | number | null)[][] = [[...header, 'Hours', 'Minutes', 'Source']];
  const add = (who: string, label: string | null, lines: WorkLine[]) => {
    for (const l of [...lines].sort((a, b) => a.day - b.day)) {
      rows.push([
        isoDay(l.day, week.zone),
        who,
        ...(withNames ? [label] : []),
        WORKFLOW_LABELS[l.workflow] ?? l.workflow,
        activityLabel(l.activity),
        (Math.round(l.ms / MIN) / 60).toFixed(2),
        Math.round(l.ms / MIN),
        SOURCE_LABELS[l.source],
      ]);
    }
  };
  for (const c of week.clients) add(c.name, c.label, c.lines);
  add('Not for a client', null, week.internal.lines);
  add('To check', null, week.toCheck.lines);
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Monday of the last complete week before `now`. */
export function lastCompleteWeek(now: number, zone: string): number {
  return weekStart(now, zone, -1);
}
