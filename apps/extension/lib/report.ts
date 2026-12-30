import {
  applyResolutions,
  belowTarget,
  buildIntervals,
  type CellRef,
  clientRates,
  clientSwitches,
  correctedIntervals,
  correctedWork,
  correctionsIn,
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
  type Resolution,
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
  datedLabour,
  dismissed,
  feesByClient,
  type MirrorDB,
  monthKeyOf,
  observationsBetween,
  practiceZone,
  type ReadObservations,
  soleClients,
  targetPence,
  weeklyHours,
} from './db.ts';
import { type ClientEconomics, clientEconomics } from './economics.ts';
import { type Elsewhere, elsewhereIn } from './elsewhere.ts';
import {
  appAt,
  decisions,
  type Learning,
  learnFromAnswers,
  MERGE_GAP_MS,
  together,
  whyClient,
} from './learn.ts';
import {
  type Links,
  linkFacts,
  linkIntervals,
  linkLines,
  linksIn,
  membersOf,
  shownAs,
  soleIn,
} from './linked.ts';
import { type Membership, practiceKeys, practiceRole } from './practice.ts';
import { PROVIDER_LABELS, totalsOf, withoutLeftOut } from './summary.ts';

/** How far back to replay so that state carried over from before the period is known. */
export const LOOKBACK_MS = 24 * 3_600_000;
/** How far past the end of a past month to read, so the last interval closes properly. */
const LOOKAHEAD_MS = 2 * 60_000;
/** Shorter unplaced stretches still count towards the total but are not listed. */
const MIN_CHECK_MS = 60_000;
export const MONTHS_SHOWN = 6;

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
  /** Mirror's best guess at the client, offered as a suggestion only. */
  suggestion: ClientName | null;
  /** What the guess rests on. */
  why: string | null;
  /** Earlier answers leave no doubt about it. */
  sure: boolean;
  /** The tasks its pages gave, the one with most time first. */
  tasks: WorkflowId[];
  /** What the person usually says the task is, for a client and for anyone. */
  taskFor(orgKey: string | null): WorkflowId | null;
  /** The time itself. Between these, the person may have worked elsewhere or corrected some. */
  stretches: { start: number; end: number }[];
}

/** Time in one application whose pages did not say the task, to be answered together. */
export interface NoTaskItem {
  provider: ProviderId;
  ms: number;
  clients: number;
  suggestion: WorkflowId | null;
  cells: CellRef[];
}

/** Time placed with a client by Mirror, from the person's earlier answers. */
export interface FilledItem {
  id: string;
  start: number;
  end: number;
  ms: number;
  provider: ProviderId;
  client: ClientName;
  stretches: { start: number; end: number }[];
}

/** Tasks Mirror filled in for one application. */
export interface FilledTask {
  provider: ProviderId;
  workflow: WorkflowId;
  days: number;
  /** The corrections that did it. */
  ids: string[];
}

/** How filling in is going. */
export interface Filling {
  on: boolean;
  /** How Mirror's latest guesses compare with the person's answers. */
  record: { right: number; tried: number };
  /** Its guesses have been right often enough to offer to fill them in. */
  ready: boolean;
  ms: number;
  items: FilledItem[];
  tasks: FilledTask[];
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
  /** Time in use outside the allowed applications, by day, which is in no other figure. */
  elsewhere: Elsewhere[];
  months: MonthPoint[];
  /** Every client ever seen, for placing time to check. */
  allClients: ClientName[];
  /** Placed time the user assigned by hand. */
  confirmedMs: number;
  /** Time without a task, by application, most first. */
  noTask: NoTaskItem[];
  /** What Mirror filled in from earlier answers, and whether it may. */
  filling: Filling;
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
export const shortMonth = (ts: number, zone: string) =>
  MONTHS[zoneParts(ts, zone).month - 1] as string;

export function nameOf(orgKey: string, clients: Map<string, ClientRecord>): ClientName {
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
export function checkItems(
  intervals: readonly Interval[],
  from: number,
  to: number,
  clients: Map<string, ClientRecord>,
  hidden: Map<string, number | null>,
  learned: Learning,
): CheckItem[] {
  const items: CheckItem[] = [];
  type Open = CheckItem & { suggestionKey: string | null; byTask: Map<WorkflowId, number> };
  let open: Open | null = null;
  const close = () => {
    if (open && open.ms >= MIN_CHECK_MS && !hidden.has(open.id)) {
      const { suggestionKey, byTask, ...item } = open;
      const { provider } = item;
      item.tasks = [...byTask].sort((a, b) => b[1] - a[1]).map(([task]) => task);
      const [task, another] = item.tasks;
      // Where the pages gave several, one answer would say too much.
      if (task && !another)
        item.taskFor = (orgKey) => learned.given(task, { provider, client: orgKey });
      const guess = learned.clients.guess({
        provider: item.provider,
        before: suggestionKey,
        after: learned.after(item.end),
      });
      if (guess && clients.has(guess.value)) {
        item.suggestion = nameOf(guess.value, clients);
        item.why = whyClient(guess, item.provider, item.suggestion.label ?? item.suggestion.name);
        item.sure = guess.sure;
      }
      items.push(item);
    }
    open = null;
  };
  // Time left unplaced stays off the list, even when some of it is corrected later. What comes
  // after it is a new item.
  const unplaced = withoutLeftOut(
    normalise(intervals).filter(
      (i) => !((i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey),
    ),
    hidden,
  );
  for (const i of unplaced) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    const suggestionKey = i.attribution === 'inferred' ? i.orgKey : null;
    const current = open as Open | null;
    if (
      current &&
      current.provider === i.provider &&
      // After a while Mirror stops carrying the client on, but it is still the same sitting.
      (current.suggestionKey === suggestionKey ||
        (suggestionKey === null && start === current.end)) &&
      start - current.end <= MERGE_GAP_MS
    ) {
      current.end = end;
      current.ms += end - start;
      current.byTask.set(i.workflow, (current.byTask.get(i.workflow) ?? 0) + end - start);
      const last = current.stretches[current.stretches.length - 1];
      if (last?.end === start) last.end = end;
      else current.stretches.push({ start, end });
      continue;
    }
    close();
    open = {
      id: `${i.provider}:${start}`,
      start,
      end,
      ms: end - start,
      provider: i.provider,
      suggestion: null,
      why: null,
      sure: false,
      tasks: [],
      taskFor: () => null,
      stretches: [{ start, end }],
      suggestionKey,
      byTask: new Map([[i.workflow, end - start]]),
    };
  }
  close();
  return items.sort((a, b) => b.start - a.start);
}

/** Less than this without a task, in one application, is not worth asking about. */
const MIN_NO_TASK_MS = 15 * 60_000;
/** Answers Mirror's guesses are compared with before it offers to fill in, and how many must agree. */
const READY_AFTER = 10;
const READY_AT = 0.9;

export const readyToFill = (r: { right: number; tried: number }): boolean =>
  r.tried >= READY_AFTER && r.right / r.tried >= READY_AT;

/** Placed time in [from, to) whose pages did not say the task, by application. */
function noTaskItems(
  measured: readonly Interval[],
  facts: readonly { kind: string }[],
  from: number,
  to: number,
  zone: string,
  links: Links,
  learned: Learning,
): NoTaskItem[] {
  const out = new Map<ProviderId, NoTaskItem & { keys: Set<string> }>();
  for (const l of correctedWork(measured, facts, from, to, zone).lines) {
    if (l.source !== 'recorded' || l.activity !== 'other' || l.orgKey === null) continue;
    const provider = learned.appOf(l.day, l.orgKey);
    if (!provider) continue;
    const item = out.get(provider) ?? {
      provider,
      ms: 0,
      clients: 0,
      suggestion: learned.tasks.guess({ provider, client: null })?.value ?? null,
      cells: [],
      keys: new Set<string>(),
    };
    item.ms += l.ms;
    item.keys.add(shownAs(links, l.orgKey));
    item.clients = item.keys.size;
    item.cells.push({ day: l.day, orgKey: l.orgKey, workflow: 'other' });
    out.set(provider, item);
  }
  return [...out.values()]
    .filter((i) => i.ms >= MIN_NO_TASK_MS)
    .sort((a, b) => b.ms - a.ms)
    .map(({ keys: _, ...item }) => item);
}

/** Placings by Mirror still in force that touch [from, to), newest first. */
function filledItems(
  raw: readonly Interval[],
  resolutions: readonly Resolution[],
  from: number,
  to: number,
  clients: Map<string, ClientRecord>,
  links: Links,
): FilledItem[] {
  const own = decisions(resolutions).filter((r) => r.by && r.end > from && r.start < to);
  return together(own, raw)
    .flatMap((group): FilledItem[] => {
      const [first, last] = [group[0] as Resolution, group[group.length - 1] as Resolution];
      const provider = appAt(raw, first);
      if (!provider || first.orgKey === null) return [];
      return [
        {
          id: `${provider}:${first.start}`,
          start: first.start,
          end: last.end,
          ms: group.reduce((s, r) => s + Math.min(r.end, to) - Math.max(r.start, from), 0),
          provider,
          client: nameOf(shownAs(links, first.orgKey), clients),
          stretches: group.map(({ start, end }) => ({ start, end })),
        },
      ];
    })
    .sort((a, b) => b.start - a.start);
}

/** Tasks filled in by Mirror and still in force in [from, to), by application and task. */
function filledTasks(
  facts: readonly { kind: string }[],
  from: number,
  to: number,
  zone: string,
  learned: Learning,
): FilledTask[] {
  const out = new Map<string, FilledTask & { on: Set<number> }>();
  const live = correctionsIn(facts, zone);
  for (const f of live) {
    if (f.kind !== 'reassign' || !f.by || f.cell.day < from || f.cell.day >= to) continue;
    const provider = f.cell.orgKey === null ? null : learned.appOf(f.cell.day, f.cell.orgKey);
    if (!provider) continue;
    // Changed by the person since: undoing it here would undo their answer too.
    const changed = live.some(
      (c) =>
        'cell' in c &&
        c.ts > f.ts &&
        c.cell.day === f.cell.day &&
        c.cell.orgKey === f.orgKey &&
        c.cell.workflow === f.workflow,
    );
    if (changed) continue;
    const key = `${provider}|${f.workflow}`;
    const item = out.get(key) ?? {
      provider,
      workflow: f.workflow,
      days: 0,
      ids: [],
      on: new Set<number>(),
    };
    item.ids.push(f.id);
    item.days = item.on.add(f.cell.day).size;
    out.set(key, item);
  }
  return [...out.values()].map(({ on: _, ...item }) => item);
}

/** The part of a month's fee that [from, to) earns, in whole days: today counts as a day. */
export function daysShare(from: number, to: number, zone: string): number {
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
  return new Map([...fees].map(([orgKey, pence]) => [orgKey, Math.round(pence * share)]));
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
  const raw = buildIntervals(observations);
  const resolutions = await db.getAll('resolutions');
  const measured = applyResolutions(raw, resolutions);

  const clients = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const sole = await soleClients(db);
  const facts = await allFacts(db);
  const links = linksIn(facts);
  const learned = learnFromAnswers(raw, measured, resolutions, facts, links, zone);
  const monthKey = monthKeyOf(from, zone);
  const target = await targetPence(db, monthKey);
  const labour = (await datedLabour(db, monthKey, now))?.pence ?? null;
  /** The fees of the month that starts at `ts`, one for each client shown. */
  const feesOf = async (ts: number) => {
    return feesByClient(db, monthKeyOf(ts, zone), now);
  };

  // Every figure includes the person's own corrections, so that they agree with each other and with
  // the week page. What was measured is unchanged underneath.
  const intervals = linkIntervals(correctedIntervals(measured, facts, zone), links);
  const lines = linkLines(correctedWork(measured, facts, from, to, zone).lines, links);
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
  const fees = await feesOf(from);
  const feesUsed = feesFor(fees, from, to, zone);
  const rates = clientRates(byClient, feesUsed);
  const perHour = new Map(rates.map((row) => [row.orgKey, row.perHourPence]));

  /** The application most of a client's time was in, for one no page has shown. */
  const appWith = (orgKey: string): ProviderId | null => {
    const apps = new Map<ProviderId, number>();
    for (const i of intervals)
      if (i.orgKey === orgKey && i.attribution === 'confirmed' && i.end > from && i.start < to)
        apps.set(i.provider, (apps.get(i.provider) ?? 0) + i.end - i.start);
    return [...apps].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const role = await practiceRole(db);
  // Only the owner's names are shared, and only for clients opened since the practice started.
  const inPractice = role === 'owner' ? await practiceKeys(db) : new Map<string, string>();
  const rows: ClientRow[] = [...byClient].map(([orgKey, ms]) => {
    const used = feesUsed.get(orgKey);
    const isSole = soleIn(sole, links, orgKey, monthKey);
    return {
      ...nameOf(orgKey, clients),
      // A client from the owner's list is shown with the software its time was measured in.
      provider: providerOf(
        (orgKey.startsWith('import.')
          ? (membersOf(links, orgKey)[1] ?? `${appWith(orgKey) ?? 'import'}.`)
          : null) ?? orgKey,
      ),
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
        : totalsOf(
            linkLines(
              correctedWork(measured, facts, mFrom, Math.max(mFrom, mTo), zone).lines,
              links,
            ),
          );
    months.push({
      label: shortMonth(mFrom, zone),
      ms: m.activeMs,
      medianPence: medianRate(
        clientRates(m.byClient, feesFor(await feesOf(mFrom), mFrom, mTo, zone)),
      ),
      toDate: mTo === now && now < monthStart(from, k + 1, zone),
    });
  }

  const left = await dismissed(db);
  let confirmedMs = 0;
  let filledMs = 0;
  const days = new Set<number>();
  for (const i of normalise(intervals)) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    if (i.filled) filledMs += end - start;
    else if (i.attribution === 'confirmed') confirmedMs += end - start;
    for (const d of daysIn(start, end, zone)) days.add(d);
  }
  const quiet = quietTime(intervals, observations, from, to);
  const switches = clientSwitches(intervals, from, to);
  const said = linkFacts(facts, links);
  const work: WorkRow[] = episodes(
    linkIntervals(correctedIntervals(measured, facts, zone, { sittings: true }), links),
    said,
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
      question: current ? questionFor(e, said, now) : null,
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
    checks: checkItems(intervals, from, to, clients, left, learned),
    elsewhere: elsewhereIn(
      observations.filter((o) => o.ts >= from - LOOKBACK_MS && o.ts <= to),
      facts,
      left,
      from,
      to,
      zone,
    ),
    noTask: noTaskItems(measured, facts, from, to, zone, links, learned),
    filling: {
      on: (await db.get('meta', 'fillIn')) === true,
      record: learned.clients.record,
      ready: readyToFill(learned.clients.record),
      ms: filledMs,
      items: filledItems(raw, resolutions, from, to, clients, links),
      tasks: filledTasks(facts, from, to, zone, learned),
    },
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
      .filter((c) => shownAs(links, c.orgKey) === c.orgKey)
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
  // A loss is written with a minus sign and has to arrive as a number.
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s = `'${s}`;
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
      'Contribution (£)',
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
  /** For a client one person works on, and for combined rows when every client in them has it. */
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
    const labour =
      report.labourPence === null
        ? null
        : clients.reduce((s, c) => s + (c.economics.labourPence ?? 0), 0);
    // Part of a total could read as all of it, so one client without a figure leaves it out.
    const left = clients.map((c) => c.economics.feeLessLabourPence);
    const contribution =
      left.length > 0 && left.every((p) => p !== null)
        ? left.reduce<number>((s, p) => s + (p as number), 0)
        : null;
    // The fees for the period, which are what each client's own figure was worked out from.
    const charged = contribution === null ? 0 : contribution + (labour ?? 0);
    const software = [...new Set(clients.map((c) => PROVIDER_NAMES[c.provider] ?? c.provider))];
    return {
      label,
      software: software.length === 1 ? (software[0] as string) : 'Mixed',
      ms: clients.reduce((s, c) => s + c.ms, 0),
      feePence: priced.length ? fee : null,
      perHourPence: priced.length ? effectiveHourly(fee * share, pricedMs) : null,
      labourPence: labour,
      feeLessLabourPence: contribution,
      margin: contribution !== null && charged > 0 ? contribution / charged : null,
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
