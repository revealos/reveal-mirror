import {
  applyResolutions,
  belowTarget,
  buildIntervals,
  clientRates,
  clientSwitches,
  correctedIntervals,
  correctedWork,
  DEFAULT_ZONE,
  daysIn,
  effectiveHourly,
  episodes,
  type Interval,
  isWeekday,
  type JobState,
  medianRate,
  normalise,
  type ProviderId,
  type Question,
  questionFor,
  quietTime,
  monthStart as startOfMonth,
  type WorkflowId,
  type WorkLine,
  zoneFormat,
  zoneParts,
} from '@mirror/core';
import {
  allFacts,
  type ClientRecord,
  clientRef,
  dismissed,
  feesByClient,
  labourPence,
  type MirrorDB,
  observationsBetween,
  practiceZone,
  type ReadObservations,
  soleClients,
  targetPence,
  weeklyHours,
} from './db.ts';
import { type ClientEconomics, clientEconomics } from './economics.ts';
import { type Membership, practiceKeys, practiceRole } from './practice.ts';
import { PROVIDER_LABELS, totalsOf } from './summary.ts';

/** How far back to replay so that state carried over from before the period is known. */
const LOOKBACK_MS = 24 * 3_600_000;
/** How far past the end of a past month to read, so the last interval closes properly. */
const LOOKAHEAD_MS = 2 * 60_000;
/** Unplaced stretches closer than this, with the same suggestion, are listed as one item. */
const MERGE_GAP_MS = 10 * 60_000;
/** Shorter unplaced stretches still count towards the total but are not listed. */
const MIN_CHECK_MS = 60_000;
const MONTHS_SHOWN = 6;

export interface ClientName {
  orgKey: string;
  /** "Client 007". */
  name: string;
  label: string | null;
}

export interface ClientRow extends ClientName {
  provider: ProviderId;
  ms: number;
  feePence: number | null;
  /** The part of the fee that counts for the period: all of it for a complete month. */
  feeUsedPence: number | null;
  /** Null without a fee or with too little time for the figure to mean anything. */
  perHourPence: number | null;
  /** The person said only they work on this client this month. */
  sole: boolean;
  /** A name given here goes to the others in the practice. */
  nameShared: boolean;
  /** What took the time, what it cost, and what the fee left. */
  economics: ClientEconomics;
}

export interface CheckItem {
  /** Stable while the data around it does not change. */
  id: string;
  start: number;
  end: number;
  ms: number;
  provider: ProviderId;
  /** The client open in the same tab just before, offered as a suggestion only. */
  suggestion: ClientName | null;
  /** The time itself. Between these, the person may have worked elsewhere or corrected some. */
  stretches: { start: number; end: number }[];
}

/** A run of work on one client's task that touched the month shown. */
export interface WorkRow extends ClientName {
  workflow: WorkflowId;
  /** First and last activity, which may fall outside the month. */
  start: number;
  end: number;
  /** All placed time in the run, not only this month's. */
  ms: number;
  sittings: number;
  /** The state the person last gave it; Mirror never sets one. */
  state: JobState | null;
  stateTs: number | null;
  /** Time between sittings the person confirmed was waiting on the client. */
  waitingMs: number;
  /** A question Mirror would like answered about this run, if any. */
  question: Question | null;
}

export interface MonthPoint {
  /** "Dec". */
  label: string;
  ms: number;
  medianPence: number | null;
  /** The month is still running. */
  toDate: boolean;
}

export interface Report {
  /** First moment of the month shown. */
  from: number;
  /** End of the month shown, or now for the current month. */
  to: number;
  /** The practice's time zone, which the month's days follow. */
  zone: string;
  /** "December 2026". */
  title: string;
  /** "1–18 Dec". */
  range: string;
  current: boolean;
  /** This Mirror's part in a practice, whose shared total its client time is added to. */
  practiceRole: Membership['role'] | null;
  /** All time in the month with the person's corrections, as on the week page. */
  activeMs: number;
  placedMs: number;
  toCheckMs: number;
  /** The parts of `activeMs` the person entered, and said were not for a client. */
  manualMs: number;
  internalMs: number;
  /**
   * Clients with placed time this month: lowest per hour first, then those without a figure. For a
   * month still running, per-hour figures use the share of the fee for the days so far.
   */
  clients: ClientRow[];
  medianPence: number | null;
  below: { below: number; of: number };
  targetPence: number;
  /** What an hour of staff time costs, if the person said. */
  labourPence: number | null;
  /** "2026-12", for settings kept per month. */
  monthKey: string;
  byWorkflow: { workflow: WorkflowId; ms: number }[];
  checks: CheckItem[];
  months: MonthPoint[];
  /** Every client ever seen, for placing time to check. */
  allClients: ClientName[];
  /** Placed time the user assigned by hand. */
  confirmedMs: number;
  /** Days in the month with any measured time, and weekdays in the month so far. */
  daysRecorded: number;
  workingDays: number;
  /** Weekdays in the month with any measured time. */
  workingDaysRecorded: number;
  /** Counted time with no keyboard or mouse input in the minute: reading, or away. */
  quietMs: number;
  /** Moves between clients without a break, per placed hour; null under an hour. */
  switchesPerHour: number | null;
  /** Runs of work per client and task that touched the month, most recent first. */
  work: WorkRow[];
  /** Hours a week the person said they work, and the hours that makes for the month so far. */
  weeklyHours: number | null;
  expectedMs: number | null;
  /** Days of the month counted so far, and days in the month, for pro-rating fees. */
  feeDays: number;
  monthDays: number;
}

/** The start of the month `ts` falls in, in the practice's time zone, moved by `offset` months. */
export function monthStart(ts: number, offset = 0, zone = DEFAULT_ZONE): number {
  return startOfMonth(ts, zone, offset);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortMonth = (ts: number, zone: string) => MONTHS[zoneParts(ts, zone).month - 1] as string;

function nameOf(orgKey: string, clients: Map<string, ClientRecord>): ClientName {
  const client = clients.get(orgKey);
  return {
    orgKey,
    name: client ? clientRef(client.ref) : 'Client',
    label: client?.label ?? client?.sharedLabel ?? null,
  };
}

function providerOf(orgKey: string): ProviderId {
  return orgKey.slice(0, orgKey.indexOf('.')) as ProviderId;
}

/** Unplaced time in [from, to), merged into items a person can decide on. */
function checkItems(
  intervals: readonly Interval[],
  from: number,
  to: number,
  clients: Map<string, ClientRecord>,
  hidden: Map<string, number | null>,
): CheckItem[] {
  const items: CheckItem[] = [];
  // Time left unplaced stays off the list, even when some of it is corrected later. What comes
  // after it is a new item.
  const left = [...hidden].flatMap(([id, end]) => {
    const [, provider, start] = /^(.+):(\d+)$/.exec(id) ?? [];
    return end === null ? [] : [{ provider, start: Number(start), end }];
  });
  let open: (CheckItem & { suggestionKey: string | null }) | null = null;
  const close = () => {
    if (open && open.ms >= MIN_CHECK_MS && !hidden.has(open.id)) {
      const { suggestionKey: _, ...item } = open;
      items.push(item);
    }
    open = null;
  };
  const unplaced = normalise(intervals)
    .filter((i) => !((i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey))
    .flatMap((i) => {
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
  for (const i of unplaced) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    const suggestionKey = i.attribution === 'inferred' ? i.orgKey : null;
    const current = open as (CheckItem & { suggestionKey: string | null }) | null;
    if (
      current &&
      current.provider === i.provider &&
      current.suggestionKey === suggestionKey &&
      start - current.end <= MERGE_GAP_MS
    ) {
      current.end = end;
      current.ms += end - start;
      current.stretches.push({ start, end });
      continue;
    }
    close();
    open = {
      id: `${i.provider}:${start}`,
      start,
      end,
      ms: end - start,
      provider: i.provider,
      suggestion: suggestionKey ? nameOf(suggestionKey, clients) : null,
      stretches: [{ start, end }],
      suggestionKey,
    };
  }
  close();
  return items.sort((a, b) => b.start - a.start);
}

/** The part of a month's fee that [from, to) earns, in whole days: today counts as a day. */
function daysShare(from: number, to: number, zone: string): number {
  if (to <= from) return 0;
  const days = zoneParts(monthStart(from, 1, zone) - 1, zone).day;
  return Math.min(1, zoneParts(to - 1, zone).day / days);
}

/**
 * Fees for [from, to) within one month. A month still running earns only the part of its fee for
 * the days so far, so its per-hour figures compare fairly with complete months.
 */
function feesFor(
  fees: ReadonlyMap<string, number>,
  from: number,
  to: number,
  zone: string,
): Map<string, number> {
  const share = daysShare(from, to, zone);
  return new Map([...fees].map(([orgKey, pence]) => [orgKey, pence * share]));
}

/** Everything the dashboard shows for the month containing `month`, as of `now`. */
export async function buildReport(
  db: MirrorDB,
  month: number,
  now: number,
  read: ReadObservations = observationsBetween,
): Promise<Report> {
  const zone = await practiceZone(db);
  const from = monthStart(month, 0, zone);
  const monthEnd = monthStart(month, 1, zone);
  const current = now < monthEnd;
  const to = current ? now : monthEnd;
  const earliest = monthStart(from, 1 - MONTHS_SHOWN, zone);

  const observations = await read(
    db,
    earliest - LOOKBACK_MS,
    current ? now : Math.min(now, monthEnd + LOOKAHEAD_MS),
  );
  // Time still being counted runs up to now.
  if (current) observations.push({ kind: 'checkpoint', ts: now });
  const measured = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));

  const clients = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const fees = await feesByClient(db);
  const target = await targetPence(db);
  const labour = await labourPence(db);
  const sole = await soleClients(db);
  const facts = await allFacts(db);
  const start = zoneParts(from, zone);
  const monthKey = `${start.year}-${String(start.month).padStart(2, '0')}`;

  // Every figure includes the person's own corrections, so that they agree with each other and with
  // the week page. What was measured is unchanged underneath.
  const intervals = correctedIntervals(measured, facts, zone);
  const { lines } = correctedWork(measured, facts, from, to, zone);
  const r = totalsOf(lines);
  const linesBy = new Map<string, WorkLine[]>();
  for (const line of lines) {
    if (line.orgKey === null) continue;
    const list = linesBy.get(line.orgKey);
    if (list) list.push(line);
    else linesBy.set(line.orgKey, [line]);
  }
  const { byClient } = r;
  const byTask = new Map<WorkflowId, number>();
  for (const l of lines) byTask.set(l.workflow, (byTask.get(l.workflow) ?? 0) + l.ms);
  const feesUsed = feesFor(fees, from, to, zone);
  const rates = clientRates(byClient, feesUsed);
  const perHour = new Map(rates.map((row) => [row.orgKey, row.perHourPence]));

  const role = await practiceRole(db);
  // Only the owner's names are shared, and only for clients opened since the practice started.
  const inPractice = role === 'owner' ? await practiceKeys(db) : new Map<string, string>();
  const rows: ClientRow[] = [...byClient].map(([orgKey, ms]) => {
    const used = feesUsed.get(orgKey);
    const isSole = sole.has(`${orgKey}|${monthKey}`);
    return {
      ...nameOf(orgKey, clients),
      provider: providerOf(orgKey),
      ms,
      feePence: fees.get(orgKey) ?? null,
      feeUsedPence: used === undefined ? null : Math.round(used),
      perHourPence: perHour.get(orgKey) ?? null,
      sole: isSole,
      nameShared: inPractice.has(orgKey),
      economics: clientEconomics(linesBy.get(orgKey) ?? [], used ?? null, labour, isSole),
    };
  });
  rows.sort((a, b) => {
    if (a.perHourPence !== null && b.perHourPence !== null) return a.perHourPence - b.perHourPence;
    if (a.perHourPence !== null) return -1;
    if (b.perHourPence !== null) return 1;
    return b.ms - a.ms;
  });

  const months: MonthPoint[] = [];
  for (let k = 1 - MONTHS_SHOWN; k <= 0; k++) {
    const mFrom = monthStart(from, k, zone);
    const mTo = Math.min(monthStart(from, k + 1, zone), now);
    const m =
      k === 0
        ? r
        : totalsOf(correctedWork(measured, facts, mFrom, Math.max(mFrom, mTo), zone).lines);
    months.push({
      label: shortMonth(mFrom, zone),
      ms: m.activeMs,
      medianPence: medianRate(clientRates(m.byClient, feesFor(fees, mFrom, mTo, zone))),
      toDate: mTo === now && now < monthStart(from, k + 1, zone),
    });
  }

  let confirmedMs = 0;
  const days = new Set<number>();
  for (const i of normalise(intervals)) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    if (i.attribution === 'confirmed') confirmedMs += end - start;
    for (const d of daysIn(start, end, zone)) days.add(d);
  }
  const quiet = quietTime(intervals, observations, from, to);
  const switches = clientSwitches(intervals, from, to);
  const work: WorkRow[] = episodes(
    correctedIntervals(measured, facts, zone, { sittings: true }),
    facts,
  )
    .filter((e) => e.end > from && e.start < to)
    .sort((a, b) => b.end - a.end)
    .map((e) => ({
      ...nameOf(e.orgKey, clients),
      workflow: e.workflow,
      start: e.start,
      end: e.end,
      ms: e.activeMs,
      sittings: e.sittings,
      state: e.state,
      stateTs: e.stateTs,
      waitingMs: e.waitingMs,
      // Only the month still running asks anything; past months are a record.
      question: current ? questionFor(e, facts, now) : null,
    }));
  const hours = await weeklyHours(db);
  const workingDays = daysIn(from, to, zone).filter((d) => isWeekday(d, zone)).length;

  const lastDay = zoneParts(to - 1, zone).day;
  return {
    from,
    to,
    zone,
    title: zoneFormat(zone, { month: 'long', year: 'numeric' }).format(from),
    range: lastDay === 1 ? `1 ${shortMonth(from, zone)}` : `1–${lastDay} ${shortMonth(from, zone)}`,
    current,
    practiceRole: role,
    activeMs: r.activeMs,
    placedMs: r.placedMs,
    toCheckMs: r.toCheckMs,
    manualMs: r.manualMs,
    internalMs: r.internalMs,
    clients: rows,
    medianPence: medianRate(rates),
    below: belowTarget(rates, target),
    targetPence: target,
    labourPence: labour,
    monthKey,
    byWorkflow: [...byTask].map(([workflow, ms]) => ({ workflow, ms })).sort((a, b) => b.ms - a.ms),
    checks: checkItems(intervals, from, to, clients, await dismissed(db)),
    months,
    confirmedMs,
    daysRecorded: days.size,
    workingDays,
    workingDaysRecorded: [...days].filter((d) => isWeekday(d, zone)).length,
    quietMs: quiet.quietMs,
    switchesPerHour: r.placedMs >= 3_600_000 ? switches / (r.placedMs / 3_600_000) : null,
    work,
    weeklyHours: hours,
    expectedMs: hours === null ? null : (hours / 5) * workingDays * 3_600_000,
    feeDays: lastDay,
    monthDays: zoneParts(monthEnd - 1, zone).day,
    allClients: [...clients.values()]
      .sort((a, b) => a.ref - b.ref)
      .map((c) => nameOf(c.orgKey, clients)),
  };
}

/** "£71". */
export function pounds(pence: number): string {
  return `£${Math.round(pence / 100).toLocaleString('en-GB')}`;
}

/** One spreadsheet cell. Text a spreadsheet would run as a formula is escaped with a quote. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const money = (pence: number | null) => (pence === null ? null : (pence / 100).toFixed(2));

/** One row per client, for a spreadsheet. Names the person gave go in only when asked for. */
export function reportCsv(report: Report, withNames = false): string {
  const lines = [
    [
      'Client',
      ...(withNames ? ['Name'] : []),
      'Software',
      'Hours',
      'Monthly fee (£)',
      'Fee used (£)',
      'Per hour (£)',
      'Labour cost (£)',
      'Fee less labour (£)',
      'Margin after labour (%)',
      'Coverage',
    ],
    ...report.clients.map((c) => [
      c.name,
      ...(withNames ? [c.label] : []),
      c.provider,
      (c.ms / 3_600_000).toFixed(2),
      money(c.feePence),
      money(c.feeUsedPence),
      money(c.perHourPence),
      money(c.economics.labourPence),
      money(c.economics.feeLessLabourPence),
      c.economics.margin === null ? null : (c.economics.margin * 100).toFixed(1),
      c.sole ? 'Only me' : 'This device',
    ]),
  ];
  return `${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The part of a monthly fee that counts for the period the report covers. */
export function feeShare(report: Pick<Report, 'from' | 'to' | 'zone'>): number {
  return daysShare(report.from, report.to, report.zone);
}

export interface SummaryRow {
  label: string;
  software: string;
  ms: number;
  /** Sum of monthly fees, or null when no client in the row has one. */
  feePence: number | null;
  perHourPence: number | null;
  /** Null without a staff cost. */
  labourPence: number | null;
  /** Only for one client the person said only they work on; never for combined rows. */
  feeLessLabourPence: number | null;
  margin: number | null;
}

/**
 * The printed client table: the clients with most time, one row for the rest and a total. Per-hour
 * figures for combined rows use only clients with a fee, and the share of fees for the period.
 */
export function summaryRows(
  report: Report,
  shown = 8,
  withNames = false,
): { rows: SummaryRow[]; others: SummaryRow | null; total: SummaryRow } {
  const share = feeShare(report);
  const combine = (label: string, clients: ClientRow[]): SummaryRow => {
    const priced = clients.filter((c) => c.feePence !== null);
    const fee = priced.reduce((s, c) => s + (c.feePence ?? 0), 0);
    const pricedMs = priced.reduce((s, c) => s + c.ms, 0);
    const software = [...new Set(clients.map((c) => PROVIDER_NAMES[c.provider] ?? c.provider))];
    return {
      label,
      software: software.length === 1 ? (software[0] as string) : 'Mixed',
      ms: clients.reduce((s, c) => s + c.ms, 0),
      feePence: priced.length ? fee : null,
      perHourPence: priced.length ? effectiveHourly(fee * share, pricedMs) : null,
      labourPence:
        report.labourPence === null
          ? null
          : clients.reduce((s, c) => s + (c.economics.labourPence ?? 0), 0),
      feeLessLabourPence: null,
      margin: null,
    };
  };
  const byTime = [...report.clients].sort((a, b) => b.ms - a.ms);
  const top = byTime.length > shown + 1 ? byTime.slice(0, shown) : byTime;
  const rest = byTime.slice(top.length);
  return {
    rows: top.map((c) => ({
      label: withNames && c.label ? `${c.name} · ${c.label}` : c.name,
      software: PROVIDER_NAMES[c.provider] ?? c.provider,
      ms: c.ms,
      feePence: c.feePence,
      perHourPence: c.perHourPence,
      labourPence: c.economics.labourPence,
      feeLessLabourPence: c.economics.feeLessLabourPence,
      margin: c.economics.margin,
    })),
    others: rest.length ? combine(`${rest.length} other clients`, rest) : null,
    total: combine('Placed total', byTime),
  };
}

const PROVIDER_NAMES = PROVIDER_LABELS;
