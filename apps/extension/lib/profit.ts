import {
  type Activity,
  applyResolutions,
  buildIntervals,
  type ClientTerms,
  cellsIn,
  correctedIntervals,
  correctedWork,
  correctionsIn,
  type Dimension,
  daysIn,
  type Figures,
  figures,
  GROUPED,
  groupServices,
  isWeekday,
  labourOf,
  livePlan,
  monthStart,
  NAMED_ACTIVITIES,
  normalise,
  type PlanFact,
  type Profit,
  type ProfitCell,
  type ProfitRow,
  profit,
  quietTime,
  REASONS,
  type Reason,
  rowsBy,
  SERVICE_SUGGESTED,
  SERVICES,
  type Selection,
  type ServiceId,
  type WorkflowId,
  type WorkLine,
  withServices,
  zoneFormat,
  zoneParts,
  zoneTime,
} from '@mirror/core';
import {
  allFacts,
  datedLabour,
  feesIn,
  type MirrorDB,
  monthKeyOf,
  observationsBetween,
  practiceZone,
  type ReadObservations,
  soleClients,
  targetPence,
} from './db.ts';
import { linkIntervals, linkLines, linksIn, shownAs, soleIn } from './linked.ts';
import { normaliseName } from './names.ts';
import { membership, practiceKeys, practiceView } from './practice.ts';
import { type ClientName, daysShare, nameOf, shortMonth } from './report.ts';

const LOOKBACK_MS = 24 * 3_600_000;
const LOOKAHEAD_MS = 2 * 60_000;
/** Services that fewer clients than this have are shown together in the practice total. */
export const MIN_CLIENTS = 3;
/** A day with more counted time than this is worth checking. */
const LONG_DAY_MS = 16 * 3_600_000;

export type Scope = 'device' | 'practice';

export const SERVICE_LABELS: Record<string, string> = {
  bookkeeping: 'Bookkeeping',
  payroll: 'Payroll',
  accounts: 'Accounts',
  tax: 'Tax',
  advisory: 'Advisory',
};

export interface ServiceName {
  id: ServiceId;
  name: string;
}

/** Where the time came from and what is known to be missing from it. Counts, never a score. */
export interface Evidence {
  measuredMs: number;
  /** Given to an activity by the person. */
  splitMs: number;
  /** Entered by the person, for work away from the browser. */
  enteredMs: number;
  /** Placed with a client, or moved, by the person. */
  placedByHandMs: number;
  /** Clients and tasks Mirror filled in from earlier answers. */
  filledMs: number;
  /** Task recognised by smart mode rather than by the page's address. */
  recognisedMs: number;
  /** Left out by the person, and measured time their own entries took the place of. */
  excludedMs: number;
  replacedMs: number;
  /** Entered twice for the same moment, and counted once. */
  overlapMs: number;
  /** Without keyboard or mouse use: reading, or away. */
  quietMs: number;
  toCheckMs: number;
  daysRecorded: number;
  workingDays: number;
}

export type RecordIssue =
  | { kind: 'overlap'; ms: number }
  /** The same amount entered twice for a day, client and activity. */
  | { kind: 'twice'; ids: string[]; day: number; client: string | null; ms: number }
  | { kind: 'long-day'; day: number; ms: number }
  /** Two entries from different applications with one name. */
  | { kind: 'same-name'; a: string; b: string; name: string };

/** Time without a service that a person could settle in one go. */
export interface ServiceQuestion {
  workflow: WorkflowId;
  suggested: ServiceId | null;
  ms: number;
  clients: string[];
  byClient: Record<string, number>;
}

export interface ProfitMonth {
  monthKey: string;
  from: number;
  to: number;
  zone: string;
  title: string;
  range: string;
  /** The month is still running, or only its first days are counted. */
  partial: boolean;
  scope: Scope;
  /** The practice total can be shown on this computer. */
  practiceAvailable: boolean;
  profit: Profit;
  names: Map<string, ClientName>;
  services: ServiceName[];
  evidence: Evidence | null;
  reasons: { client: string; reason: Reason; times: number }[];
  issues: RecordIssue[];
  questions: ServiceQuestion[];
  /** Mirrors that have added to the month, for the practice total. */
  contributors: number | null;
  /** Services shown together in the practice total, because too few clients have them. */
  grouped?: (ServiceId | null)[];
  /** The practice total starts part way through the month. */
  startsAt: number | null;
  rateAssumed: boolean;
  /** The hourly rate each client's is counted against in this month. */
  targetPence: number;
}

export function servicesIn(plan: readonly PlanFact[]): ServiceName[] {
  const own = new Map<string, string | null>();
  for (const f of plan) if (f.kind === 'service-name') own.set(f.service, f.name);
  return [
    ...SERVICES.map((id) => ({ id, name: own.get(id) ?? (SERVICE_LABELS[id] as string) })),
    ...[...own].flatMap(([id, name]) =>
      name === null || (SERVICES as readonly string[]).includes(id) ? [] : [{ id, name }],
    ),
  ];
}

const isTask = (a: string): a is WorkflowId => !(NAMED_ACTIVITIES as readonly string[]).includes(a);

/** Offline entries that look like the same one made twice. */
function enteredTwice(facts: readonly { kind: string }[], zone: string, from: number, to: number) {
  const same = new Map<string, Extract<RecordIssue, { kind: 'twice' }>>();
  for (const c of correctionsIn(facts, zone)) {
    if (c.kind !== 'manual' || c.day < from || c.day >= to) continue;
    const key = JSON.stringify([c.day, c.start, c.orgKey, c.activity, c.ms]);
    const seen = same.get(key);
    if (seen) seen.ids.push(c.id);
    else same.set(key, { kind: 'twice', ids: [c.id], day: c.day, client: c.orgKey, ms: c.ms });
  }
  // With a start time the second one is already left out.
  return [...same.values()].filter((i) => i.ids.length > 1);
}

/** Pairs the person has said are different clients. */
async function keptApart(db: MirrorDB): Promise<Set<string>> {
  const value = await db.get('meta', 'keptApart');
  return new Set(Array.isArray(value) ? (value as string[]) : []);
}

const pairKey = (a: string, b: string) => [a, b].sort().join('|');

/** The person said two entries with one name are different clients. */
export async function keepApart(db: MirrorDB, a: string, b: string): Promise<void> {
  await db.put('meta', [...(await keptApart(db)), pairKey(a, b)], 'keptApart');
}

/**
 * Entries that may be one client: exactly two, from different applications, with one name. Three or
 * more, or two in the same application, cannot be told apart, so nothing is offered.
 */
function sameNames(names: Iterable<ClientName>, apart: ReadonlySet<string>): RecordIssue[] {
  const byName = new Map<string, ClientName[]>();
  for (const n of names) {
    const key = n.label ? normaliseName(n.label) : '';
    if (key) byName.set(key, [...(byName.get(key) ?? []), n]);
  }
  return [...byName.values()].flatMap(([a, b, more]): RecordIssue[] => {
    if (!a || !b || more) return [];
    const app = (k: string) => k.slice(0, k.indexOf('.'));
    if (app(a.orgKey) === app(b.orgKey) || apart.has(pairKey(a.orgKey, b.orgKey))) return [];
    return [{ kind: 'same-name', a: a.orgKey, b: b.orgKey, name: a.label ?? '' }];
  });
}

export interface LoadOptions {
  /** Months before the one `ts` falls in: 0, or 1 for the month before, 12 for a year before. */
  back?: number;
  scope?: Scope;
  /** Count only as much of the month as has passed at this moment in its own month. */
  sameDaysAs?: number;
  read?: ReadObservations;
}

/**
 * One month's fees, time and labour by client, service and activity, as of `now`. Null when the
 * practice total is asked for and this computer has none for the month.
 */
export async function loadProfit(
  db: MirrorDB,
  ts: number,
  now: number,
  { back = 0, scope = 'device', sameDaysAs, read = observationsBetween }: LoadOptions = {},
): Promise<ProfitMonth | null> {
  const zone = await practiceZone(db);
  const from = monthStart(ts, zone, -back);
  const end = monthStart(from, zone, 1);
  let to = Math.min(end, Math.max(from, now));
  if (sameDaysAs !== undefined) {
    const at = zoneParts(sameDaysAs, zone);
    const month = zoneParts(from, zone);
    const last = zoneParts(end - 1, zone).day;
    if (at.day <= last)
      to = Math.min(to, zoneTime(zone, month.year, month.month, at.day, at.hour, at.minute));
  }
  const month = monthKeyOf(from, zone);
  const facts = await allFacts(db);
  const links = linksIn(facts);
  // An answer about one entry's work holds for the client it is part of.
  const plan = livePlan(facts).map((f) =>
    f.kind === 'service' && f.orgKey !== null ? { ...f, orgKey: shownAs(links, f.orgKey) } : f,
  );
  const records = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const paid = await feesIn(db, month, now);
  const fees = new Map([...paid].flatMap(([key, { fee }]) => (fee ? [[key, fee] as const] : [])));
  const rate = await datedLabour(db, month, now);
  const share = daysShare(from, to, zone);
  const names = new Map<string, ClientName>();
  for (const key of records.keys())
    if (shownAs(links, key) === key) names.set(key, nameOf(key, records));

  const member = await membership(db);
  const total = member?.role === 'owner' ? (await practiceView(db))[month] : undefined;
  const lastDay = zoneParts(Math.max(from, to - 1), zone).day;
  const base = {
    monthKey: month,
    from,
    to,
    zone,
    title: zoneFormat(zone, { month: 'long', year: 'numeric' }).format(from),
    range: lastDay === 1 ? `1 ${shortMonth(from, zone)}` : `1–${lastDay} ${shortMonth(from, zone)}`,
    partial: to < end,
    scope,
    practiceAvailable: total !== undefined,
    names,
    services: servicesIn(plan),
    rateAssumed: rate?.assumed ?? false,
    targetPence: await targetPence(db, month),
  };

  const termsFor = (
    client: string,
    more: Pick<ClientTerms, 'whole' | 'suggestedMs'>,
  ): ClientTerms => {
    const fee = fees.get(client);
    return {
      client,
      feePence: fee?.pence ?? null,
      usedPence: fee ? Math.round(fee.pence * share) : null,
      assumed: fee?.assumed ?? false,
      parts: paid.get(client)?.parts ?? null,
      ...more,
    };
  };

  if (scope === 'practice') {
    if (!total || !member) return null;
    // The total is kept by month, so it cannot be cut to some of a month's days.
    if (sameDaysAs !== undefined && to < end) return null;
    const own = new Map([...(await practiceKeys(db))].map(([key, shared]) => [shared, key]));
    const lines: WorkLine[] = [];
    const reasons: ProfitMonth['reasons'] = [];
    let unnamed = 0;
    const shown = (key: string) => {
      const mine = own.get(key);
      const client = mine ? shownAs(links, mine) : key;
      if (!names.has(client)) {
        const label = total.labels[key] ?? null;
        names.set(client, { orgKey: client, name: `Not opened here ${++unnamed}`, label });
      }
      return client;
    };
    const mirrors = total.contributors;
    for (const [key, byActivity] of Object.entries(total.clients)) {
      const orgKey = shown(key);
      for (const [name, ms] of Object.entries(byActivity)) {
        const workflow = isTask(name) ? name : 'other';
        lines.push({
          day: 0,
          orgKey,
          workflow,
          activity: name as Activity,
          source: 'recorded',
          ms,
        });
      }
      for (const reason of REASONS) {
        const times = total.counts?.[key]?.[reason] ?? 0;
        if (times > 0) reasons.push({ client: orgKey, reason, times });
      }
    }
    // Minutes given to a service by hand are this computer's own, and say nothing about the total.
    const general = plan.filter((f) => f.kind !== 'service' || f.ms === null);
    const cells = withServices(lines, general, month);
    const startsAt = member.joinedAt > from ? member.joinedAt : null;
    const clients = new Set([...cells.map((c) => c.orgKey as string), ...fees.keys()]);
    const shared = groupSmall(
      cells.map((c) => ({
        client: c.orgKey,
        service: c.service,
        activity: c.activity,
        source: c.source,
        ms: c.ms,
      })),
      [...clients].map((c) => termsFor(c, { whole: startsAt === null, suggestedMs: 0 })),
      base.services,
    );
    return {
      ...base,
      services: shared.services,
      grouped: shared.grouped,
      profit: profit({
        scope,
        ratePence: rate?.pence ?? null,
        cells: shared.cells,
        clients: shared.clients,
      }),
      evidence: null,
      reasons,
      issues: [],
      // Asked for the whole practice only: what was done for one client is not in the total.
      questions: questionsIn(cells, facts)
        .filter((q) => q.clients.length >= MIN_CLIENTS)
        .map((q) => ({ ...q, byClient: {} })),
      contributors: mirrors,
      startsAt,
    };
  }

  const observations = await read(db, from - LOOKBACK_MS, Math.min(now, end + LOOKAHEAD_MS));
  if (now < end) observations.push({ kind: 'checkpoint', ts: now });
  const measured = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));
  const work = correctedWork(measured, facts, from, to, zone);
  const lines = linkLines(work.lines, links);
  const cells = withServices(lines, plan, month);
  const intervals = linkIntervals(correctedIntervals(measured, facts, zone), links);

  const suggested = new Map<string, number>();
  const days = new Map<number, number>();
  let placedByHandMs = 0;
  let filledMs = 0;
  let recognisedMs = 0;
  for (const i of normalise(intervals)) {
    const ms = Math.min(i.end, to) - Math.max(i.start, from);
    if (ms <= 0) continue;
    if (i.filled) filledMs += ms;
    else if (i.attribution === 'confirmed') placedByHandMs += ms;
    if (i.taskSource === 'model') recognisedMs += ms;
    if (i.attribution === 'inferred' && i.orgKey)
      suggested.set(i.orgKey, (suggested.get(i.orgKey) ?? 0) + ms);
    for (const d of daysIn(Math.max(i.start, from), Math.min(i.end, to), zone))
      if (!days.has(d)) days.set(d, 0);
  }
  const daysRecorded = [...days.keys()].filter((d) => isWeekday(d, zone)).length;
  days.clear();
  for (const l of lines) days.set(l.day, (days.get(l.day) ?? 0) + l.ms);

  const sole = await soleClients(db);
  const clients = new Set([
    ...lines.flatMap((l) => (l.orgKey === null ? [] : [l.orgKey])),
    ...fees.keys(),
  ]);
  const sumOf = (of: (l: WorkLine) => boolean) => lines.reduce((s, l) => (of(l) ? s + l.ms : s), 0);
  const reasons = new Map<string, ProfitMonth['reasons'][number]>();
  for (const r of work.reasons) {
    const client = shownAs(links, r.orgKey);
    const key = `${client}|${r.reason}`;
    const seen = reasons.get(key);
    if (seen) seen.times++;
    else reasons.set(key, { client, reason: r.reason, times: 1 });
  }
  return {
    ...base,
    profit: profit({
      scope,
      ratePence: rate?.pence ?? null,
      cells: cells.map((c) => ({
        client: c.orgKey,
        service: c.service,
        activity: c.activity,
        source: c.source,
        ms: c.ms,
      })),
      clients: [...clients].map((c) =>
        termsFor(c, { whole: soleIn(sole, links, c, month), suggestedMs: suggested.get(c) ?? 0 }),
      ),
    }),
    evidence: {
      measuredMs: sumOf((l) => l.source === 'recorded'),
      splitMs: sumOf((l) => l.source === 'allocated'),
      enteredMs: sumOf((l) => l.source === 'manual'),
      placedByHandMs,
      filledMs,
      recognisedMs,
      excludedMs: work.excludedMs,
      replacedMs: work.replacedMs,
      overlapMs: work.overlapMs,
      quietMs: quietTime(intervals, observations, from, to).quietMs,
      toCheckMs: sumOf((l) => l.orgKey === null && l.source !== 'manual'),
      daysRecorded,
      workingDays: daysIn(from, to, zone).filter((d) => isWeekday(d, zone)).length,
    },
    reasons: [...reasons.values()],
    issues: [
      ...(work.overlapMs > 0 ? [{ kind: 'overlap' as const, ms: work.overlapMs }] : []),
      ...enteredTwice(facts, zone, from, to),
      ...[...days].flatMap(([day, ms]): RecordIssue[] =>
        ms > LONG_DAY_MS ? [{ kind: 'long-day', day, ms }] : [],
      ),
      ...sameNames(names.values(), await keptApart(db)),
    ],
    questions: questionsIn(cells, facts),
    contributors: null,
    startsAt: null,
  };
}

/** Tasks whose time has no service, most time first, to be settled together. */
function questionsIn(
  cells: ReturnType<typeof withServices>,
  facts: readonly { kind: string }[],
): ServiceQuestion[] {
  // What the person last said about a task, for any client, is a better guess than Mirror's own.
  const said = new Map<WorkflowId, ServiceId>();
  for (const f of livePlan(facts))
    if (f.kind === 'service' && f.workflow && f.service) said.set(f.workflow, f.service);
  const out = new Map<WorkflowId, ServiceQuestion>();
  for (const c of cells) {
    if (c.orgKey === null || c.service !== null) continue;
    const q = out.get(c.workflow) ?? {
      workflow: c.workflow,
      suggested: said.get(c.workflow) ?? SERVICE_SUGGESTED[c.workflow] ?? null,
      ms: 0,
      clients: [],
      byClient: {},
    };
    q.ms += c.ms;
    q.byClient[c.orgKey] = (q.byClient[c.orgKey] ?? 0) + c.ms;
    if (!q.clients.includes(c.orgKey)) q.clients.push(c.orgKey);
    out.set(c.workflow, q);
  }
  return [...out.values()].sort((a, b) => b.ms - a.ms);
}

/** The services a person can choose from, without the group a practice total may put some in. */
export const choosable = (month: ProfitMonth): ServiceName[] =>
  month.services.filter((s) => !s.id.startsWith(GROUPED));

/** The practice total's services, with any that few clients have shown together as one. */
export function groupSmall(cells: ProfitCell[], clients: ClientTerms[], services: ServiceName[]) {
  const out = groupServices(cells, clients, MIN_CLIENTS);
  const id = out.cells.find((c) => c.service?.startsWith(GROUPED))?.service;
  return { ...out, services: id ? [...services, { id, name: 'Other services' }] : services };
}

/**
 * Why a selection of the practice total is not shown, or null when it can be. The total has no
 * figure for any one person, but a small enough part of it can be one person's. Screens, exports
 * and answers all ask here first.
 */
export function withheld(month: ProfitMonth, where: Selection, by?: Dimension): string | null {
  if (month.scope !== 'practice') return null;
  const { except } = where;
  const detail = where.service !== undefined || except?.service !== undefined || by === 'service';
  const activity =
    where.activity !== undefined || except?.activity !== undefined || by === 'activity';
  if (!detail && !activity) return null;
  const few = [where.service, except?.service].find(
    (s) => s !== undefined && month.grouped?.includes(s),
  );
  if (few !== undefined)
    return `${few === null ? 'Time with no service' : (month.services.find((s) => s.id === few)?.name ?? 'That service')} is shown together with other services this month, because one of them has fewer than ${MIN_CLIENTS} clients and could be one person’s work.`;
  // One group of everything is only the total again.
  if (by === 'service' && month.grouped?.length) {
    const all = cellsIn(month.profit, {});
    if (all.every((c) => c.service?.startsWith(GROUPED)))
      return `Services are not shown apart this month, because each has fewer than ${MIN_CLIENTS} clients. The total by client and by activity is.`;
  }
  // Payroll is both an activity and a service, so neither is shown for one client.
  // Leaving a client out would give the same, by taking one figure from another.
  if (where.client !== undefined || except?.client !== undefined || by === 'client')
    return 'The practice total does not show what was done for one client, because it may be one person’s work. Choose this computer to see your own.';
  if (!activity) return null;
  if (where.service !== undefined || except?.service !== undefined) {
    // Of the service, and of one left out: the rest would give it away.
    const few = [where.service, except?.service].some(
      (service) =>
        service !== undefined &&
        new Set(cellsIn(month.profit, { service }).map((c) => c.client)).size < MIN_CLIENTS,
    );
    if (few)
      return `Too few clients have this service to show its activities without showing one person’s work.`;
  }
  return null;
}

/** The figures for a selection, or null when they are withheld. */
export function figuresIn(month: ProfitMonth, where: Selection): Figures | null {
  return withheld(month, where) ? null : figures(month.profit, where);
}

export function rowsIn(month: ProfitMonth, by: Dimension, where: Selection): ProfitRow[] {
  return withheld(month, where, by) ? [] : rowsBy(month.profit, by, where);
}

/** What a number of hours costs at the month's staff rate. */
export function costIn(month: ProfitMonth, ms: number): number | null {
  const rate = month.profit.input.ratePence;
  return rate === null ? null : labourOf(ms, rate);
}
