/**
 * The figures a practice can look at month by month, each with one definition. The practice's own
 * history, what it may share and what it is compared with all use these, so they always agree.
 *
 * Everything is worked out from corrected time, where an entry that replaced measured time has
 * already taken its place. A figure that cannot be known is a reason, never a zero.
 */
import type { Activity } from '../corrections.ts';
import type { ClientTotals } from '../practice.ts';
import { figures, type Profit, rowsBy } from '../profit.ts';
import { MIN_MS_FOR_RATE } from '../rollup.ts';
import { type SharedMetric, toGrid } from './contract.ts';

/** Raised when any definition below changes, so that old and new results are not mistaken. */
export const REGISTRY_VERSION = 1;

/** Whether time finding, chasing and reviewing was marked in a month, as the owner says. */
export type Marked = 'all' | 'some' | 'none';

export interface MonthInput {
  /** "2026-11". */
  month: string;
  /** The month is over and everything measured in it has been added up. */
  complete: boolean;
  /** Corrected time by client and activity, with linked entries joined. */
  clients: ClientTotals;
  /**
   * Return visits and the like. Undefined when the month was added up before Mirror counted.
   * `waits` are the ones confirmed on this computer, and only in a month that is all its own.
   */
  counts?: ClientTotals | undefined;
  /** Mirrors whose time is in it, and whether this one is among them. */
  contributors: number;
  mine: boolean;
  /** Mirrors whose people agreed to a comparison with other practices. Null when not known. */
  agreed: number | null;
  /** Null when the owner has not said. */
  marked: Marked | null;
  /** Fees and staff cost for the same month. Kept on this computer. */
  profit?: Profit | null;
  /** Transactions in the month, only when someone gives the number. */
  transactions?: number;
}

export type MetricId =
  | 'chasing_share'
  | 'reconciliation_share'
  | 'repeat_visits_per_client'
  | 'minutes_per_client'
  | 'document_minutes_per_client'
  | 'confirmed_delays_per_client'
  | 'hourly_revenue'
  | 'margin_after_labour'
  | 'minutes_per_100_transactions';

export type Missing =
  /** No client time in the month. */
  | 'no_time'
  /** There is time, and nothing to divide by. */
  | 'zero_denominator'
  /** Nobody has said that this kind of time was marked for the whole month. */
  | 'tagging_unknown'
  /** Too much of the time has no known task. */
  | 'too_much_unknown'
  | 'no_counts'
  /** No delay has been confirmed, which does not mean that there were none. */
  | 'none_confirmed'
  /** Waits a person confirms are not added to a total, so only their own month has them. */
  | 'waits_not_added'
  | 'no_fees'
  | 'no_staff_cost'
  | 'no_volume';

export type Measured =
  | {
      ok: true;
      value: number;
      numerator: number;
      denominator: number;
      /** For money: the part of client time it covers, 0 to 1. */
      covered?: number;
    }
  | {
      ok: false;
      why: Missing /** What is known so far, when more could be found. */;
      atLeast?: number;
    };

export interface Metric {
  id: MetricId;
  version: number;
  unit: 'percent' | 'count' | 'minutes' | 'pence';
  /** What less of it means. Most figures are neither good nor bad on their own. */
  direction: 'lower' | 'higher' | 'neither';
  /** What the top and bottom of the sum are, in words. */
  numerator: string;
  denominator: string;
  needs: readonly ('tagging' | 'counts' | 'fees' | 'staff_cost' | 'volume')[];
  /** Time worked, time spent waiting, or neither. The two are never added together. */
  time: 'active' | 'waiting' | 'none';
  /** Whether it rests on what a person confirmed or on what Mirror recognised. */
  evidence: 'confirmed' | 'recognised';
  /** The most client time that may have no known task, 0 to 1. Null where it does not matter. */
  maxUnknown: number | null;
  window: 'calendar_month';
  zone: 'practice';
  /** The figure it is shared as. Null: it never leaves the computer. */
  share: SharedMetric | null;
  measure(m: MonthInput): Measured;
}

/** Client time that is not work on a service, or that nobody has put a name to. */
const NOT_SERVICE: ReadonlySet<string> = new Set(['settings', 'practice', 'other', 'unspecified']);
const UNKNOWN: ReadonlySet<string> = new Set(['other', 'unspecified']);
export const CHASING: readonly Activity[] = ['finding_invoices', 'chasing_documents'];
export const DOCUMENT_WORK: readonly Activity[] = ['purchases', ...CHASING, 'review'];
/** A client counts as active from this much service time in the month. */
export const ACTIVE_CLIENT_MS = 15 * 60_000;
/** Below this many Mirrors, what the time went on is not sent outside the practice. */
export const LEAST_MIRRORS = 3;
export const MAX_UNKNOWN = 0.25;
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Time in some activities, or in every one that `of` takes. */
export function timeOn(
  byActivity: Record<string, number> | undefined,
  of: (activity: string) => boolean,
): number {
  let ms = 0;
  for (const [activity, value] of Object.entries(byActivity ?? {})) if (of(activity)) ms += value;
  return ms;
}
export const isService = (activity: string): boolean => !NOT_SERVICE.has(activity);
export const isUnknown = (activity: string): boolean => UNKNOWN.has(activity);
const among = (list: readonly string[]) => (activity: string) => list.includes(activity);

/** What a month's figures cover, for the explanation beside each. */
export interface Coverage {
  /** All client time, and the part of it that is work on a service. */
  allMs: number;
  serviceMs: number;
  /** With no known task, and in settings or the practice's own work. */
  unknownMs: number;
  internalMs: number;
  /** Clients with enough service time to count. */
  active: string[];
}

export function coverage(m: Pick<MonthInput, 'clients'>): Coverage {
  const c: Coverage = { allMs: 0, serviceMs: 0, unknownMs: 0, internalMs: 0, active: [] };
  for (const [client, byActivity] of Object.entries(m.clients)) {
    const all = timeOn(byActivity, () => true);
    const service = timeOn(byActivity, isService);
    const unknown = timeOn(byActivity, isUnknown);
    c.allMs += all;
    c.serviceMs += service;
    c.unknownMs += unknown;
    c.internalMs += all - service - unknown;
    if (service >= ACTIVE_CLIENT_MS) c.active.push(client);
  }
  return c;
}

/** Whether figures may leave the practice without being one other person's work. */
export const enoughToShare = (m: Pick<MonthInput, 'contributors' | 'mine'>): boolean =>
  m.contributors >= LEAST_MIRRORS || (m.contributors === 1 && m.mine);

const missing = (why: Missing): Measured => ({ ok: false, why });

/** The checks every figure from time shares. Null when nothing stands in the way. */
function stopped(c: Coverage): Measured | null {
  if (c.allMs === 0) return missing('no_time');
  if (c.unknownMs / c.allMs > MAX_UNKNOWN) return missing('too_much_unknown');
  return null;
}

function shareOf(m: MonthInput, activities: readonly Activity[], tagged: boolean): Measured {
  const c = coverage(m);
  const stop = stopped(c);
  if (stop) return stop;
  if (c.serviceMs === 0) return missing('zero_denominator');
  const ms = Object.values(m.clients).reduce((s, a) => s + timeOn(a, among(activities)), 0);
  const value = (ms / c.serviceMs) * 100;
  if (tagged && m.marked !== 'all')
    return { ok: false, why: 'tagging_unknown', ...(ms > 0 ? { atLeast: value } : {}) };
  return { ok: true, value, numerator: ms, denominator: c.serviceMs };
}

/** Minutes for each active client on some activities, held back where those are. */
function perClient(m: MonthInput, of: (activity: string) => boolean, tagged: boolean): Measured {
  const c = coverage(m);
  const stop = stopped(c);
  if (stop) return stop;
  const n = c.active.length;
  if (n === 0) return missing('zero_denominator');
  const ms = c.active.reduce((s, client) => s + timeOn(m.clients[client], of), 0);
  const value = ms / MIN / n;
  if (tagged && m.marked !== 'all')
    return { ok: false, why: 'tagging_unknown', ...(ms > 0 ? { atLeast: value } : {}) };
  return { ok: true, value, numerator: ms, denominator: n };
}

function countsPerClient(m: MonthInput, name: string): Measured {
  const c = coverage(m);
  const stop = stopped(c);
  if (stop) return stop;
  if (!m.counts) return missing('no_counts');
  const n = c.active.length;
  if (n === 0) return missing('zero_denominator');
  const total = c.active.reduce((s, client) => s + (m.counts?.[client]?.[name] ?? 0), 0);
  return { ok: true, value: total / n, numerator: total, denominator: n };
}

/** What stands in the way of a money figure: what an hour costs, or what clients pay. */
const moneyMissing = (f: ReturnType<typeof figures>): Measured =>
  missing(
    f.gaps.some((g) => g.reason === 'rate') ? 'no_staff_cost' : f.ms === 0 ? 'no_time' : 'no_fees',
  );

const COMMON = { version: 1, window: 'calendar_month', zone: 'practice' } as const;

export const METRICS: Record<MetricId, Metric> = {
  chasing_share: {
    ...COMMON,
    id: 'chasing_share',
    unit: 'percent',
    direction: 'lower',
    numerator: 'time finding invoices and chasing documents',
    denominator: 'time on client work',
    needs: ['tagging'],
    time: 'active',
    evidence: 'confirmed',
    maxUnknown: MAX_UNKNOWN,
    share: 'chasing_share@1',
    measure: (m) => shareOf(m, CHASING, true),
  },
  reconciliation_share: {
    ...COMMON,
    id: 'reconciliation_share',
    unit: 'percent',
    direction: 'neither',
    numerator: 'time on bank reconciliation',
    denominator: 'time on client work',
    needs: [],
    time: 'active',
    evidence: 'recognised',
    maxUnknown: MAX_UNKNOWN,
    share: 'reconciliation_share@1',
    measure: (m) => shareOf(m, ['bank_reconciliation'], false),
  },
  repeat_visits_per_client: {
    ...COMMON,
    id: 'repeat_visits_per_client',
    unit: 'count',
    // Coming back to a client can be planned, so more of it is not rework.
    direction: 'neither',
    numerator: 'return visits to active clients',
    denominator: 'active clients',
    needs: ['counts'],
    time: 'none',
    evidence: 'recognised',
    maxUnknown: MAX_UNKNOWN,
    share: 'repeat_visits_per_client@1',
    measure: (m) => countsPerClient(m, 'revisits'),
  },
  minutes_per_client: {
    ...COMMON,
    id: 'minutes_per_client',
    unit: 'minutes',
    direction: 'neither',
    numerator: 'time on client work',
    denominator: 'active clients',
    needs: [],
    time: 'active',
    evidence: 'recognised',
    maxUnknown: MAX_UNKNOWN,
    share: 'minutes_per_client@1',
    measure: (m) => perClient(m, isService, false),
  },
  document_minutes_per_client: {
    ...COMMON,
    id: 'document_minutes_per_client',
    unit: 'minutes',
    direction: 'neither',
    numerator: 'time on purchases, finding invoices, chasing documents and review',
    denominator: 'active clients',
    needs: ['tagging'],
    time: 'active',
    evidence: 'confirmed',
    maxUnknown: MAX_UNKNOWN,
    share: 'document_minutes_per_client@1',
    measure: (m) => perClient(m, among(DOCUMENT_WORK), true),
  },
  confirmed_delays_per_client: {
    ...COMMON,
    id: 'confirmed_delays_per_client',
    unit: 'count',
    direction: 'lower',
    numerator: 'delays confirmed as waiting for the client',
    denominator: 'active clients',
    needs: ['counts'],
    time: 'waiting',
    evidence: 'confirmed',
    maxUnknown: MAX_UNKNOWN,
    share: null,
    measure: (m) => {
      if (m.contributors !== 1 || !m.mine) return missing('waits_not_added');
      const r = countsPerClient(m, 'waits');
      // Mirror asks about some pauses only, so no confirmed delay is not the same as no delay.
      return r.ok && r.numerator === 0 ? missing('none_confirmed') : r;
    },
  },
  hourly_revenue: {
    ...COMMON,
    id: 'hourly_revenue',
    unit: 'pence',
    direction: 'higher',
    numerator: 'fees of clients whose fee is known',
    denominator: 'time on those clients',
    needs: ['fees'],
    time: 'active',
    evidence: 'recognised',
    maxUnknown: null,
    share: null,
    measure: (m) => {
      if (!m.profit) return missing('no_fees');
      const f = figures(m.profit);
      if (f.hourlyPence === null) return missing(f.ms === 0 ? 'no_time' : 'no_fees');
      // The same clients the figure is worked out from: a known fee and some time.
      const paid = rowsBy(m.profit, 'client').filter(
        (r) => r.key !== null && r.figures.feePence !== null && r.figures.ms > 0,
      );
      const ms = paid.reduce((s, r) => s + r.figures.ms, 0);
      return ms < MIN_MS_FOR_RATE
        ? missing('no_time')
        : {
            ok: true,
            value: f.hourlyPence,
            numerator: paid.reduce((s, r) => s + (r.figures.feePence ?? 0), 0),
            denominator: ms,
            covered: ms / f.ms,
          };
    },
  },
  margin_after_labour: {
    ...COMMON,
    id: 'margin_after_labour',
    unit: 'percent',
    direction: 'higher',
    numerator: 'fees less the cost of staff time',
    denominator: 'fees',
    needs: ['fees', 'staff_cost'],
    time: 'active',
    evidence: 'recognised',
    maxUnknown: null,
    share: null,
    measure: (m) => {
      if (!m.profit) return missing('no_fees');
      const f = figures(m.profit);
      const { known } = f;
      if (known.clients === 0) return moneyMissing(f);
      if (known.margin === null) return missing('zero_denominator');
      return {
        ok: true,
        value: known.margin * 100,
        numerator: known.contributionPence,
        denominator: known.feePence,
        covered: known.ms / f.ms,
      };
    },
  },
  minutes_per_100_transactions: {
    ...COMMON,
    id: 'minutes_per_100_transactions',
    unit: 'minutes',
    direction: 'neither',
    numerator: 'time on client work',
    denominator: 'transactions, in hundreds',
    needs: ['volume'],
    time: 'active',
    evidence: 'recognised',
    maxUnknown: MAX_UNKNOWN,
    share: null,
    measure: (m) => {
      const c = coverage(m);
      const stop = stopped(c);
      if (stop) return stop;
      // Pages opened say nothing of how many transactions there were.
      if (m.transactions === undefined) return missing('no_volume');
      if (m.transactions <= 0) return missing('zero_denominator');
      return {
        ok: true,
        value: (c.serviceMs / MIN / m.transactions) * 100,
        numerator: c.serviceMs,
        denominator: m.transactions / 100,
      };
    },
  },
};

export const METRIC_IDS = Object.keys(METRICS) as MetricId[];
export const metricOf = (shared: SharedMetric): Metric =>
  METRICS[shared.slice(0, shared.indexOf('@')) as MetricId];

/** What a month needs before any of its figures may be shared. */
export const SHARE_NEEDS = { clients: 5, ms: 20 * HOUR } as const;

/** Why nothing from a month may be shared. */
export type NotReady = 'part_month' | 'few_mirrors' | 'not_agreed' | 'few_clients' | 'few_hours';

export interface Readiness {
  /** Rounded and bounded as they would be sent. Empty while anything is in `stops`. */
  values: Partial<Record<SharedMetric, number>>;
  /** What holds back the whole month. */
  stops: NotReady[];
  /** Figures held back on their own, and why. */
  withheld: { metric: SharedMetric; why: Missing }[];
}

/** Everyone whose time is in the month agreed, and no figure could be one other person's. */
export const allAgreed = (m: Pick<MonthInput, 'contributors' | 'mine' | 'agreed'>): boolean =>
  enoughToShare(m) && m.agreed === m.contributors;

/** The figures of a month that may be shared, and why the others may not. */
export function peerReadiness(m: MonthInput): Readiness {
  const c = coverage(m);
  const stops: NotReady[] = [];
  if (!m.complete) stops.push('part_month');
  if (!enoughToShare(m)) stops.push('few_mirrors');
  if (m.agreed !== m.contributors) stops.push('not_agreed');
  if (c.active.length < SHARE_NEEDS.clients) stops.push('few_clients');
  if (c.serviceMs < SHARE_NEEDS.ms) stops.push('few_hours');
  const out: Readiness = { values: {}, stops, withheld: [] };
  for (const metric of Object.values(METRICS)) {
    if (!metric.share) continue;
    const r = metric.measure(m);
    if (!r.ok) out.withheld.push({ metric: metric.share, why: r.why });
    else if (stops.length === 0) out.values[metric.share] = toGrid(metric.share, r.value);
  }
  return out;
}
