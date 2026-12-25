/**
 * What was measured before and after a change the practice made. It sets whole months either side
 * of the change beside each other, for the clients who were there throughout, and says so when
 * something else could explain the difference. It never says why a figure moved.
 */
import type { Activity } from '../corrections.ts';
import { clientMs } from '../practice.ts';
import {
  CAPTURE_TOOLS,
  CHANGE_TOOLS,
  type ChangeTool,
  type ChangeType,
  type OutcomeBody,
  type OutcomeMetric,
  relativeToGrid,
  type Traits,
  type Unusable,
} from './contract.ts';
import {
  ACTIVE_CLIENT_MS,
  allAgreed,
  CHASING,
  isService,
  isUnknown,
  MAX_UNKNOWN,
  type MetricId,
  type MonthInput,
  SHARE_NEEDS,
  timeOn,
} from './metrics.ts';

/** One of the figures, or a whole job whichever applications and activities it was in. */
export type ImpactTarget =
  | {
      metric: Extract<
        MetricId,
        'chasing_share' | 'reconciliation_share' | 'repeat_visits_per_client' | 'minutes_per_client'
      >;
    }
  /** `documents`: getting, entering and checking bills. `all`: everything done for the clients. */
  | { job: 'documents' | 'all' };

export interface ImpactPlan {
  change: ChangeType;
  /** The day the change was made, and the day it was fully in place if that was later. */
  startedOn: string;
  settledOn?: string;
  /** The practice's keys for the clients it was made for. */
  clients: 'all' | string[];
  target: ImpactTarget;
  /** The applications the owner confirms, for a change of software. */
  tools?: { from?: string; to?: string };
  /** Whole months compared on each side. */
  months: 1 | 2 | 3;
  /** How much came in a month on each side, if the owner gives it, so that time can be a rate. */
  volume?: { before: number; after: number };
}

/** A month as the comparison needs it. */
export type ImpactMonth = Pick<
  MonthInput,
  'month' | 'clients' | 'counts' | 'contributors' | 'mine' | 'agreed' | 'marked'
>;

/** The months before a change as last held, kept with it because Mirror holds only six. */
export interface Snapshot {
  /** When measuring started. */
  at: number;
  /** The definitions of the figures, and Mirror's way of recognising work, at that time. */
  registry: number;
  rules: number;
  months: ImpactMonth[];
}

/** What rules out a conclusion. */
export type Stop =
  /** The months after are not over yet. */
  | 'not_yet'
  | 'before_missing'
  | 'after_missing'
  /** The figure could be one other person's, so it is not shown. */
  | 'few_clients'
  | 'tagging'
  | 'unknown_time'
  | 'no_counts'
  | 'people'
  | 'clients_changed'
  | 'workload'
  | 'overlap';

/** What to bear in mind beside a conclusion. */
export type Caveat =
  'people' | 'tagging' | 'fee' | 'season' | 'short' | 'days' | 'volume' | 'rules';

/** Other work on the clients, their time that is not client work, their visits, or all their time. */
export type Against = 'work' | 'unnamed' | 'visits' | 'all';

export interface ImpactResult {
  verdict: 'improved' | 'unchanged' | 'worse' | 'mixed' | 'insufficient';
  /** `ms` a month over all the clients, `ms_per_client`, or `visits_per_client`. */
  unit: 'ms' | 'ms_per_client' | 'visits_per_client';
  before: number | null;
  after: number | null;
  /** Null whenever the verdict is `insufficient`, so that nobody reads a conclusion into it. */
  change: number | null;
  /** Percent. Null from zero, which has no percentage. */
  relative: number | null;
  /** Time for every hundred of what the owner counted. `change` and `relative` are of this. */
  rate: { before: number; after: number } | null;
  /** What went the other way. The verdict is `mixed` then, unless the figure itself hardly moved. */
  against?: Against;
  parts: { activity: Activity; before: number; after: number }[];
  /** All the time on the same clients, and their return visits, to set beside the figure. */
  whole: { before: number; after: number } | null;
  visits: { before: number; after: number } | null;
  /** Share of client time with no known task, 0 to 1. */
  unknown: { before: number; after: number } | null;
  months: { before: string[]; left: string[]; after: string[] };
  /** Clients with time in every month, and all of those the change was for. */
  clients: number;
  inScope: number;
  stops: Stop[];
  caveats: Caveat[];
  /** Everyone whose time is in it agreed to a comparison with other practices. */
  agreed: boolean;
}

export interface ImpactContext {
  /** The first month that is not over and added up. */
  until: string;
  /** The other changes being measured. */
  others: readonly Pick<ImpactPlan, 'startedOn' | 'settledOn' | 'clients'>[];
  /** A fee of one of the clients changed between the two sides. */
  feeChanged: boolean;
  /** Mirror's way of recognising work changed between the two sides. */
  rulesChanged: boolean;
}

/** Everything done to get a bill or receipt in and right, whichever application it was in. */
export const DOCUMENT_JOB: readonly Activity[] = [
  'purchases',
  ...CHASING,
  'documents',
  'correcting_errors',
  'review',
  // Some applications that read bills do not say what the person was doing in them.
  'other',
  'unspecified',
];

const HALF_HOUR = 30 * 60_000;
/** A smaller change than this is no change: a tenth, and half an hour a month or half a visit. */
/** For fewer clients than this, what the time went on is not shown from the practice total. */
const LEAST_CLIENTS = 3;
const LEAST_CHANGE = 0.1;
const LEAST_VISITS = 0.5;
/** Other time counts against a result once it took up at least this part of the figure's own change. */
const LEAST_OFFSET = 0.5;
const STABLE_SHARE = 0.7;
/** Other work on the same clients moving this much, when it matters to the whole. */
const WORK_SHIFT = 0.25;

export const isSoftware = (change: ChangeType): boolean => change.startsWith('software_');

/**
 * What a change can be measured by. New software is judged by the whole job, never by a part of it.
 * Without `activities` only targets that say nothing of what the time went on are left.
 */
export function targetsFor(
  change: ChangeType,
  tools: ImpactPlan['tools'] = undefined,
  activities = true,
): ImpactTarget[] {
  if (isSoftware(change)) {
    const reads = [tools?.to, tools?.from].some((t) =>
      (CAPTURE_TOOLS as readonly (string | undefined)[]).includes(t),
    );
    return [{ job: reads && activities ? 'documents' : 'all' }];
  }
  const all: ImpactTarget[] = [
    { metric: 'chasing_share' },
    { metric: 'reconciliation_share' },
    { metric: 'repeat_visits_per_client' },
    { metric: 'minutes_per_client' },
    { job: 'documents' },
    { job: 'all' },
  ];
  return activities ? all : all.filter((t) => !needsActivities(t));
}

/** Whether a target says what the time went on, which a small practice total must not. */
export const needsActivities = (t: ImpactTarget): boolean =>
  'job' in t ? t.job === 'documents' : t.metric !== 'repeat_visits_per_client';

/** Whether it is some of the work on the clients, so that the rest can be set beside it. */
const isPart = (t: ImpactTarget): boolean =>
  needsActivities(t) && !('metric' in t && t.metric === 'minutes_per_client');

/** The month `by` months after a month. */
export function shiftMonth(month: string, by: number): string {
  const n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  const year = String(Math.floor(n / 12)).padStart(4, '0');
  return `${year}-${String((n % 12) + 1).padStart(2, '0')}`;
}

/** Whole months either side of the change. Every month it touched is left out. */
export function windowsOf(
  plan: Pick<ImpactPlan, 'startedOn' | 'settledOn' | 'months'>,
): ImpactResult['months'] {
  const first = plan.startedOn.slice(0, 7);
  const settled = plan.settledOn?.slice(0, 7) ?? first;
  const left = [first];
  while ((left.at(-1) as string) < settled) left.push(shiftMonth(left.at(-1) as string, 1));
  const side = (from: string, by: number) =>
    Array.from({ length: plan.months }, (_, i) => shiftMonth(from, by + i));
  return { before: side(first, -plan.months), left, after: side(left.at(-1) as string, 1) };
}

const among = (list: readonly string[]) => (activity: string) => list.includes(activity);

/** The activities a target is about. Null for one that is not about time. */
function activitiesOf(t: ImpactTarget): ((activity: string) => boolean) | null {
  if ('job' in t) return t.job === 'all' ? () => true : among(DOCUMENT_JOB);
  switch (t.metric) {
    case 'chasing_share':
      return among(CHASING);
    case 'reconciliation_share':
      return among(['bank_reconciliation']);
    case 'minutes_per_client':
      return isService;
    case 'repeat_visits_per_client':
      return null;
  }
}

const average = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;

function weekdaysIn(month: string): number {
  const [year, mon] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= days; d++) if (new Date(Date.UTC(year, mon - 1, d)).getUTCDay() % 6) n++;
  return n;
}

const meets = (a: ImpactPlan['clients'], b: ImpactPlan['clients']) =>
  a === 'all' || b === 'all' || a.some((c) => b.includes(c));

/** Whether a move from `before` to `after` is large enough to mention. */
const moved = (before: number, after: number, least: number) =>
  Math.abs(after - before) >= least &&
  (before === 0 || Math.abs(after - before) / before >= LEAST_CHANGE);

export function compareImpact(
  plan: ImpactPlan,
  held: ReadonlyMap<string, ImpactMonth>,
  ctx: ImpactContext,
): ImpactResult {
  const months = windowsOf(plan);
  const isJob = 'job' in plan.target;
  const visitsTarget =
    !isJob && 'metric' in plan.target && plan.target.metric === 'repeat_visits_per_client';
  const each = 'metric' in plan.target && plan.target.metric === 'minutes_per_client';
  const out: ImpactResult = {
    verdict: 'insufficient',
    unit: visitsTarget ? 'visits_per_client' : each ? 'ms_per_client' : 'ms',
    before: null,
    after: null,
    change: null,
    relative: null,
    rate: null,
    parts: [],
    whole: null,
    visits: null,
    unknown: null,
    months,
    clients: 0,
    inScope: 0,
    stops: [],
    caveats: [],
    agreed: false,
  };
  const found = (keys: string[]) => keys.flatMap((k) => held.get(k) ?? []);
  const before = found(months.before);
  const after = found(months.after);
  // A month Mirror does not have is missing. It is never taken as a month without work.
  if (before.length < plan.months) out.stops.push('before_missing');
  if ((months.after.at(-1) as string) >= ctx.until) out.stops.push('not_yet');
  else if (after.length < plan.months) out.stops.push('after_missing');
  if (out.stops.length) return out;

  const every = [...before, ...after];
  out.agreed = every.every(allAgreed);
  const inScope = (client: string) => plan.clients === 'all' || plan.clients.includes(client);
  const timed = (m: ImpactMonth) =>
    Object.keys(m.clients).filter((c) => inScope(c) && clientMs(m.clients[c]) >= ACTIVE_CLIENT_MS);
  out.inScope = new Set(every.flatMap(timed)).size;
  const stable = timed(every[0] as ImpactMonth).filter((c) =>
    every.every((m) => clientMs(m.clients[c]) >= ACTIVE_CLIENT_MS),
  );
  out.clients = stable.length;
  const sum = (m: ImpactMonth, of: (activity: string) => boolean, clients = stable) =>
    clients.reduce((s, c) => s + timeOn(m.clients[c], of), 0);
  const all = () => true;
  const sides = (value: (m: ImpactMonth) => number) => ({
    before: average(before.map(value)),
    after: average(after.map(value)),
  });

  const covered = (side: ImpactMonth[]) => {
    const total = side.reduce((s, m) => s + sum(m, all, timed(m)), 0);
    return total > 0 ? side.reduce((s, m) => s + sum(m, all), 0) / total : 0;
  };
  if (Math.min(covered(before), covered(after)) < STABLE_SHARE) out.stops.push('clients_changed');
  if (stable.length === 0) return out;

  // The same rule as everywhere else for a total of several people: nothing of what was done for
  // one client, or for so few that it could be one person's work.
  const alone = every.every((m) => m.contributors === 1 && m.mine);
  const shown = alone || (plan.clients === 'all' && stable.length >= LEAST_CLIENTS);
  if (needsActivities(plan.target) && !shown) {
    out.stops.push('few_clients');
    return out;
  }

  const people = sides((m) => m.contributors);
  if (people.before !== people.after || every.some((m) => m.contributors !== people.before)) {
    const much = Math.abs(people.after - people.before) / people.before >= LEAST_CHANGE;
    if (much && plan.change !== 'staffing') out.stops.push('people');
    else out.caveats.push('people');
  }

  // Time marked as chasing on one side only would look like a change in the work.
  const tagged = every.every((m) => m.marked === 'all');
  const chasing = 'metric' in plan.target && plan.target.metric === 'chasing_share';
  if ((chasing || (isJob && isPart(plan.target))) && !tagged) {
    if (chasing || new Set(every.map((m) => m.marked)).size > 1) {
      out.stops.push('tagging');
      return out;
    }
    out.caveats.push('tagging');
  }

  const whole = sides((m) => sum(m, all));
  const unknown = sides((m) => sum(m, isUnknown));
  const share = (part: number, of: number) => (of > 0 ? part / of : 0);
  const gaps = {
    before: share(unknown.before, whole.before),
    after: share(unknown.after, whole.after),
  };
  out.whole = whole;
  if (shown) out.unknown = gaps;
  // A whole job counts time with no known task as part of it, so there it is not a gap.
  if (!isJob && !visitsTarget && Math.max(gaps.before, gaps.after) > MAX_UNKNOWN)
    out.stops.push('unknown_time');

  if (every.every((m) => m.counts))
    out.visits = sides(
      (m) => stable.reduce((s, c) => s + (m.counts?.[c]?.revisits ?? 0), 0) / stable.length,
    );

  const of = activitiesOf(plan.target);
  let total: { before: number; after: number };
  if (of) total = sides((m) => sum(m, of));
  else if (out.visits) total = out.visits;
  else {
    out.stops.push('no_counts');
    return out;
  }
  const per = each ? stable.length : 1;
  out.before = total.before / per;
  out.after = total.after / per;
  if (of && shown && (isJob || chasing)) {
    const names = new Set(
      every.flatMap((m) => stable.flatMap((c) => Object.keys(m.clients[c] ?? {}))),
    );
    out.parts = [...names]
      .filter(of)
      .map((activity) => ({
        activity: activity as Activity,
        ...sides((m) => sum(m, (a) => a === activity)),
      }))
      .filter((p) => p.before > 0 || p.after > 0)
      .sort((a, b) => b.before + b.after - (a.before + a.after));
  }

  const volume =
    of && plan.volume && plan.volume.before > 0 && plan.volume.after > 0 ? plan.volume : null;
  const rest = isPart(plan.target)
    ? { before: whole.before - total.before, after: whole.after - total.after }
    : null;
  if (rest && !volume) {
    const shift = Math.abs(rest.after - rest.before);
    if (shift >= rest.before * WORK_SHIFT && shift >= whole.before * LEAST_CHANGE)
      out.stops.push('workload');
  } else if (of && !volume) out.caveats.push('volume');

  const touches = [...months.before, ...months.left, ...months.after];
  const overlaps = ctx.others.some(
    (o) =>
      meets(plan.clients, o.clients) &&
      windowsOf({ ...o, months: 1 }).left.some((m) => touches.includes(m)),
  );
  if (overlaps) out.stops.push('overlap');

  if (ctx.feeChanged) out.caveats.push('fee');
  if (ctx.rulesChanged) out.caveats.push('rules');
  const january = (keys: string[]) => keys.some((k) => k.endsWith('-01'));
  if (january(months.before) !== january(months.after)) out.caveats.push('season');
  if (plan.months < 3) out.caveats.push('short');
  const days = [months.before, months.after].map((keys) => average(keys.map(weekdaysIn)));
  if (Math.abs((days[1] as number) - (days[0] as number)) / (days[0] as number) >= LEAST_CHANGE)
    out.caveats.push('days');

  if (volume)
    out.rate = {
      before: (total.before / volume.before) * 100,
      after: (total.after / volume.after) * 100,
    };
  if (out.stops.length) return out;

  const [was, is] = out.rate ? [out.rate.before, out.rate.after] : [out.before, out.after];
  out.change = is - was;
  out.relative = was === 0 ? null : (out.change / was) * 100;
  // Half an hour a month is of all the time behind the figure, also when it is shown per client.
  const scale = out.rate ? Math.max(volume?.after ?? 0, volume?.before ?? 0) / 100 : per;
  const least = of ? HALF_HOUR / scale : LEAST_VISITS;
  const small = !moved(was, is, least);
  out.verdict = small ? 'unchanged' : out.change < 0 ? 'improved' : 'worse';
  // One figure fell and what goes with it grew, or the other way round: the work may have moved.
  const other = { before: whole.before - total.before, after: whole.after - total.after };
  const against: [Against, { before: number; after: number } | null][] = !of
    ? [['all', whole]]
    : isPart(plan.target)
      ? [
          // Time that only lost its task is not less time on it. In a whole job it is counted already.
          ['unnamed', isJob ? null : unknown],
          ['work', other],
        ]
      : [
          // Time that only lost its task, or went on internal work, is still time on the client.
          ['unnamed', isJob ? null : other],
          ['visits', out.visits],
        ];
  // The figure's own change, at the amount of work there was afterwards.
  const grew = volume ? volume.after / volume.before : 1;
  const own = total.after - total.before * grew;
  const opposite = (name: Against, from: number, to: number) =>
    (to - from) * own < 0 &&
    (of && name !== 'visits'
      ? Math.abs(to - from) >= Math.max(HALF_HOUR, Math.abs(own) * LEAST_OFFSET)
      : moved(from, to, of ? LEAST_VISITS : HALF_HOUR));
  // It has to have moved the other way both as it is and for the amount of work.
  const offset = against.find(
    ([name, t]) => t && [1, grew].every((by) => opposite(name, t.before * by, t.after)),
  );
  if (offset) {
    out.against = offset[0];
    if (!small) out.verdict = 'mixed';
  }
  return out;
}

const UNUSABLE_FOR: Record<Stop, Unusable | null> = {
  not_yet: null,
  before_missing: 'coverage',
  after_missing: 'coverage',
  few_clients: 'coverage',
  tagging: 'coverage',
  unknown_time: 'coverage',
  no_counts: 'coverage',
  people: 'coverage',
  clients_changed: 'clients_changed',
  workload: 'workload',
  overlap: 'overlap',
};

/** The name a target is shared under. */
export const outcomeMetric = (t: ImpactTarget): OutcomeMetric =>
  'job' in t ? 'job_minutes@1' : `${t.metric}@1`;

/** The part of an outcome that says what was changed, without what came of it. */
export function outcomeAbout(
  plan: ImpactPlan,
  mix: Traits['mix'],
): Omit<OutcomeBody, 'relative' | 'why'> {
  const listed = (tool: string | undefined): tool is ChangeTool =>
    isSoftware(plan.change) && (CHANGE_TOOLS as readonly (string | undefined)[]).includes(tool);
  const { from, to } = plan.tools ?? {};
  return {
    v: 1,
    change: plan.change,
    metric: outcomeMetric(plan.target),
    mix,
    ...(listed(from) ? { from } : {}),
    ...(listed(to) ? { to } : {}),
  };
}

/**
 * Whether results for this target are shared, and so can be set beside other practices'. Jobs share
 * one name, so each kind of change is only ever shared by the job that belongs to it.
 */
export function isSharedTarget(plan: Pick<ImpactPlan, 'change' | 'tools' | 'target'>): boolean {
  if (!('job' in plan.target)) return true;
  const [job] = isSoftware(plan.change)
    ? targetsFor(plan.change, plan.tools)
    : [{ job: 'documents' as const }];
  return job !== undefined && 'job' in job && job.job === plan.target.job;
}

/**
 * What may be shared of a finished comparison, or null when nothing may. A result that cannot be
 * used is still counted, and so is one the owner dismissed: leaving those out would make every
 * change look better than it was.
 *
 * The relative change is of the time behind the figure, for the same clients on both sides. For a
 * share that is its numerator: the share itself also moves when the other work does.
 */
export function outcomeBody(
  plan: ImpactPlan,
  result: ImpactResult,
  traits: Pick<Traits, 'mix'>,
  dismissed = false,
): OutcomeBody | null {
  if (result.stops.includes('not_yet') || !isSharedTarget(plan)) return null;
  const about = outcomeAbout(plan, traits.mix);
  const stop = result.stops[0];
  if (stop) {
    // Without the months there is nothing that says who agreed, and no figure to share either.
    const measured = !result.stops.some((s) => s === 'before_missing' || s === 'after_missing');
    if (measured && (!result.agreed || result.inScope < SHARE_NEEDS.clients)) return null;
    return { ...about, relative: null, why: UNUSABLE_FOR[stop] ?? 'coverage' };
  }
  if (!result.agreed || result.inScope < SHARE_NEEDS.clients) return null;
  if (dismissed) return { ...about, relative: null, why: 'no_follow_up' };
  const relative = result.relative === null ? null : relativeToGrid(result.relative);
  // Less time that Mirror could name is not less time. No change is still no change.
  if (result.against === 'unnamed' && relative !== 0)
    return { ...about, relative: null, why: 'coverage' };
  return relative === null
    ? { ...about, relative: null, why: 'zero_baseline' }
    : { ...about, relative };
}

/** The first day everything needed for the comparison can be there. */
export function readyOn(plan: Pick<ImpactPlan, 'startedOn' | 'settledOn' | 'months'>): string {
  // Two days into the next month, when each Mirror has added its last day.
  return `${shiftMonth(windowsOf(plan).after.at(-1) as string, 1)}-02`;
}
