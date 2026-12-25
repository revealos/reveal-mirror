import type { Activity, LineSource } from './corrections.ts';
import { apportion, type FeePart, type ServiceId, type SplitFee, splitFee } from './plan.ts';
import { MIN_MS_FOR_RATE } from './rollup.ts';

/**
 * Fees, labour and what is left, by client, service and activity, for one month or part of it.
 *
 * Every figure is a sum of the same smallest cells, so any two ways of reaching a figure agree and
 * parts always add up to their total. Contribution is fees less direct labour: overheads are not in
 * it. A figure that depends on something nobody has said is null, never zero.
 */

const HOUR = 3_600_000;

/** Time with one client, service, activity and source. `client` is null for time with none. */
export interface ProfitCell {
  client: string | null;
  service: ServiceId | null;
  activity: Activity;
  source: LineSource;
  ms: number;
}

/** What is known about a client's fee and about how much of the work Mirror has. */
export interface ClientTerms {
  client: string;
  /** The whole monthly fee, and the part of it for the period. Null without one. */
  feePence: number | null;
  usedPence: number | null;
  /** The fee is not known for this month: the earliest one given is used. */
  assumed: boolean;
  parts: FeePart[] | null;
  /**
   * The recorded time is all the work on the client: one person said only they work on it, or it is
   * the total of the whole practice. Without this no labour is set against a fee.
   */
  whole: boolean;
  /** Time still without a client that was suggested for this one. */
  suggestedMs: number;
}

export interface ProfitInput {
  /** This computer's time, or the total the practice's Mirrors add up. */
  scope: 'device' | 'practice';
  cells: ProfitCell[];
  clients: ClientTerms[];
  ratePence: number | null;
}

/** Undefined: not filtered. A null service is time with none; a null client, time with none. */
export interface Selection {
  client?: string | null;
  service?: ServiceId | null;
  activity?: Activity;
  /** What is left out of it. */
  except?: { client?: string; service?: ServiceId; activity?: Activity };
}

/**
 * What stops a figure being worked out.
 * - `rate`: what an hour of staff time costs is not known.
 * - `fee`: the client has no fee.
 * - `split`: the fee is known but not how much of it is for the service.
 * - `coverage`: other people may have worked on the client.
 * - `no-time`: the client has a fee and no recorded time, so its cost is not known.
 */
export type GapReason = 'rate' | 'fee' | 'split' | 'coverage' | 'no-time';

export interface Gap {
  client: string;
  reason: GapReason;
  ms: number;
}

export interface Known {
  clients: number;
  ms: number;
  feePence: number;
  labourPence: number;
  contributionPence: number;
  /** Null when the fees are zero. */
  margin: number | null;
}

export interface Figures {
  ms: number;
  /** Null without a staff cost. */
  labourPence: number | null;
  /** Clients in the selection, and how many of them have a known fee for it. */
  clients: number;
  feeClients: number;
  /** Known fees added up; null when none is known. */
  feePence: number | null;
  /** Null when any part of the selection is missing something: see `known` and `gaps`. */
  contributionPence: number | null;
  margin: number | null;
  /** Known fees over the hours of the same clients; null under 15 minutes. */
  hourlyPence: number | null;
  /** The part of the selection where everything is known. */
  known: Known;
  gaps: Gap[];
  /**
   * What the contribution would fall to if all the time still to be placed belonged here. Null when
   * there is none, or no contribution.
   */
  lowPence: number | null;
  /** The time behind `lowPence`. */
  openMs: number;
}

export interface CostedCell extends ProfitCell {
  /** Null without a staff cost. */
  labourPence: number | null;
}

export interface Profit {
  input: ProfitInput;
  cells: CostedCell[];
  splits: Map<string, SplitFee | null>;
}

/** What `ms` costs, in whole pence. */
export function labourOf(ms: number, ratePence: number): number {
  return Math.round((ms * ratePence) / HOUR);
}

const groupBy = <T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> => {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
};
const sum = <T>(items: readonly T[], of: (item: T) => number) =>
  items.reduce((s, item) => s + of(item), 0);

/** Works out each cell's cost once. A client's cells add up to the cost of the client's time. */
export function profit(input: ProfitInput): Profit {
  const merged = new Map<string, ProfitCell>();
  for (const c of input.cells) {
    if (c.ms <= 0) continue;
    const key = JSON.stringify([c.client, c.service, c.activity, c.source]);
    const m = merged.get(key);
    if (m) m.ms += c.ms;
    else merged.set(key, { ...c });
  }
  const cells: CostedCell[] = [];
  const rate = input.ratePence;
  for (const own of groupBy([...merged.values()], (c) => c.client).values()) {
    const services = [...groupBy(own, (c) => c.service).values()];
    const costs = apportion(
      rate === null
        ? 0
        : labourOf(
            sum(own, (c) => c.ms),
            rate,
          ),
      services.map((s) => sum(s, (c) => c.ms)),
    );
    services.forEach((service, i) => {
      const parts = apportion(
        costs[i] as number,
        service.map((c) => c.ms),
      );
      service.forEach((c, k) => {
        cells.push({ ...c, labourPence: rate === null ? null : (parts[k] as number) });
      });
    });
  }
  const splits = new Map(
    input.clients.map((t) => [
      t.client,
      t.parts && t.feePence !== null && t.usedPence !== null
        ? splitFee(t.parts, t.feePence, t.usedPence)
        : null,
    ]),
  );
  return { input, cells, splits };
}

/** The name of a group of services starts with this, followed by the ones in it. */
export const GROUPED = 'grouped:';

/**
 * Puts together the services that fewer than `least` clients have time in, so that a total over
 * several people never shows, or lets anyone work out, what was done for one or two clients. When
 * those are themselves too few, the next smallest service joins them.
 */
export function groupServices(
  cells: readonly ProfitCell[],
  clients: readonly ClientTerms[],
  least: number,
): { cells: ProfitCell[]; clients: ClientTerms[]; grouped: (ServiceId | null)[] } {
  const having = new Map<ServiceId | null, Set<string | null>>();
  for (const t of clients) for (const p of t.parts ?? []) having.set(p.service, new Set());
  for (const c of cells) {
    const own = having.get(c.service) ?? new Set();
    having.set(c.service, own.add(c.client));
  }
  const order = [...having].sort((a, b) => a[1].size - b[1].size);
  const together = new Set<string | null>();
  const grouped: (ServiceId | null)[] = [];
  for (const [service, own] of order) {
    // A service nobody has time in shows nobody's work.
    if (own.size === 0) continue;
    if (own.size >= least && (grouped.length === 0 || together.size >= least)) break;
    grouped.push(service);
    for (const client of own) together.add(client);
  }
  if (grouped.length === 0) return { cells: [...cells], clients: [...clients], grouped };
  const id = `${GROUPED}${grouped
    .map((s) => s ?? '')
    .sort()
    .join(',')}`;
  const as = (service: ServiceId | null) => (grouped.includes(service) ? id : service);
  return {
    cells: cells.map((c) => ({ ...c, service: as(c.service) })),
    clients: clients.map((t) => {
      if (!t.parts || t.feePence === null) return t;
      // Parts can be amounts or shares, so they are worked out in pence before they are added.
      const split = splitFee(t.parts, t.feePence, t.feePence);
      if (!split) return { ...t, parts: null };
      const parts = new Map<ServiceId, number>();
      for (const [service, pence] of split.byService) {
        const s = as(service) as ServiceId;
        parts.set(s, (parts.get(s) ?? 0) + pence);
      }
      return { ...t, parts: [...parts].map(([service, pence]) => ({ service, pence })) };
    }),
    grouped,
  };
}

/** The fee for a client, or for one or all but one of its services. A string says what is missing. */
function feeFor(
  p: Profit,
  t: ClientTerms,
  service: ServiceId | undefined,
  except?: ServiceId,
): number | GapReason {
  if (service === undefined && except !== undefined) {
    const [all, part] = [feeFor(p, t, undefined), feeFor(p, t, except)];
    return typeof all !== 'number' ? all : typeof part !== 'number' ? part : all - part;
  }
  if (t.usedPence === null) return 'fee';
  if (service === undefined) return t.usedPence;
  if (t.feePence === 0) return 0;
  const split = p.splits.get(t.client);
  if (!split) return 'split';
  // When every pound of the fee is given to other services, this one is known to have none.
  return split.byService.get(service) ?? (split.restPence === 0 ? 0 : 'split');
}

/** Cells in a selection. */
export function cellsIn(p: Profit, where: Selection): CostedCell[] {
  const { client, service, activity } = where.except ?? {};
  return p.cells.filter(
    (c) =>
      (client === undefined || c.client !== client) &&
      (service === undefined || c.service !== service) &&
      (activity === undefined || c.activity !== activity) &&
      (where.client === undefined || c.client === where.client) &&
      (where.service === undefined || c.service === where.service) &&
      (where.activity === undefined || c.activity === where.activity),
  );
}

const NOTHING: Known = {
  clients: 0,
  ms: 0,
  feePence: 0,
  labourPence: 0,
  contributionPence: 0,
  margin: null,
};

/** The figures for a selection. Activities have no fee of their own, so only time and cost. */
export function figures(p: Profit, where: Selection = {}): Figures {
  const { ratePence } = p.input;
  const cells = cellsIn(p, where);
  const ms = sum(cells, (c) => c.ms);
  const base: Figures = {
    ms,
    labourPence: ratePence === null ? null : sum(cells, (c) => c.labourPence ?? 0),
    clients: 0,
    feeClients: 0,
    feePence: null,
    contributionPence: null,
    margin: null,
    hourlyPence: null,
    known: NOTHING,
    gaps: [],
    lowPence: null,
    openMs: 0,
  };
  const { service, except } = where;
  if (
    where.activity !== undefined ||
    except?.activity !== undefined ||
    service === null ||
    where.client === null
  )
    return base;

  const byClient = groupBy(cells, (c) => c.client);
  const terms = p.input.clients.filter(
    (t) =>
      (where.client === undefined || t.client === where.client) &&
      t.client !== except?.client &&
      (byClient.has(t.client) ||
        (except?.service !== undefined
          ? ![0, 'fee'].includes(feeFor(p, t, undefined, except.service))
          : service === undefined
            ? (t.usedPence ?? 0) > 0
            : (p.splits.get(t.client)?.byService.get(service) ?? 0) > 0)),
  );
  const known = { ...NOTHING };
  let fee = 0;
  let hourlyFee = 0;
  let hourlyMs = 0;
  let openMs = 0;
  for (const t of terms) {
    const own = byClient.get(t.client) ?? [];
    const ownMs = sum(own, (c) => c.ms);
    const amount = feeFor(p, t, service, except?.service);
    const gap = (reason: GapReason) => base.gaps.push({ client: t.client, reason, ms: ownMs });
    if (typeof amount === 'number') {
      base.feeClients++;
      fee += amount;
      if (ownMs > 0) {
        hourlyFee += amount;
        hourlyMs += ownMs;
      }
    }
    if (typeof amount !== 'number') gap(amount);
    else if (!cellsIn(p, { client: t.client }).length) gap('no-time');
    else if (ratePence === null) gap('rate');
    else if (!t.whole) gap('coverage');
    else {
      known.clients++;
      known.ms += ownMs;
      known.feePence += amount;
      known.labourPence += sum(own, (c) => c.labourPence ?? 0);
      openMs +=
        t.suggestedMs +
        (service === undefined
          ? 0
          : sum(cellsIn(p, { client: t.client, service: null }), (c) => c.ms));
    }
  }
  known.contributionPence = known.feePence - known.labourPence;
  known.margin = known.feePence > 0 ? known.contributionPence / known.feePence : null;
  const complete = terms.length > 0 && base.gaps.length === 0;
  return {
    ...base,
    clients: terms.length,
    feePence: base.feeClients > 0 ? fee : null,
    hourlyPence: hourlyMs >= MIN_MS_FOR_RATE ? Math.round((hourlyFee * HOUR) / hourlyMs) : null,
    known,
    contributionPence: complete ? known.contributionPence : null,
    margin: complete ? known.margin : null,
    lowPence:
      complete && openMs > 0 && ratePence !== null
        ? known.contributionPence - labourOf(openMs, ratePence)
        : null,
    openMs: complete ? openMs : 0,
  };
}

/** True when time still to be placed could turn a profit into a loss. */
export function couldTurn(f: Figures): boolean {
  return f.contributionPence !== null && f.contributionPence >= 0 && (f.lowPence ?? 0) < 0;
}

export type Dimension = 'client' | 'service' | 'activity';

export interface ProfitRow {
  /** A client, service or activity; null for time with no client or no service. */
  key: string | null;
  figures: Figures;
}

/**
 * The rows of one view of a selection. They add up to the selection's own time and cost, time with
 * no client or service included.
 */
export function rowsBy(p: Profit, by: Dimension, where: Selection = {}): ProfitRow[] {
  const keys = new Set<string | null>(cellsIn(p, where).map((c) => c[by]));
  const { except } = where;
  const inView = (t: ClientTerms) =>
    (where.client === undefined || t.client === where.client) && t.client !== except?.client;
  if (
    where.activity === undefined &&
    except?.activity === undefined &&
    where.service !== null &&
    where.client !== null
  ) {
    for (const t of p.input.clients.filter(inView)) {
      const split = p.splits.get(t.client);
      const part =
        where.service !== undefined
          ? split?.byService.get(where.service)
          : except?.service === undefined
            ? t.usedPence
            : feeFor(p, t, undefined, except.service);
      if (by === 'client' && typeof part === 'number' && part > 0) keys.add(t.client);
      if (by === 'service')
        for (const [s, pence] of split?.byService ?? [])
          if (
            pence > 0 &&
            s !== except?.service &&
            (where.service === undefined || where.service === s)
          )
            keys.add(s);
    }
  }
  return [...keys]
    .map((key) => ({ key, figures: figures(p, { ...where, [by]: key } as Selection) }))
    .sort((a, b) => Number(a.key === null) - Number(b.key === null) || b.figures.ms - a.figures.ms);
}

/** Fees in a selection of clients that no service has been given. */
export function unsplitPence(p: Profit, client?: string): number {
  return sum(
    p.input.clients.filter((t) => client === undefined || t.client === client),
    (t) => (t.usedPence === null ? 0 : (p.splits.get(t.client)?.restPence ?? t.usedPence)),
  );
}

/** The one thing to add that would complete the most hours. A staff cost comes first: it is one figure. */
export function nextStep(f: Figures): Gap | null {
  const rate = f.gaps.find((g) => g.reason === 'rate');
  return rate ?? [...f.gaps].sort((a, b) => b.ms - a.ms)[0] ?? null;
}

/** The figures if a client's fee were divided differently. Nothing is saved. */
export function withParts(p: Profit, client: string, parts: FeePart[] | null): Profit {
  return profit({
    ...p.input,
    clients: p.input.clients.map((t) => (t.client === client ? { ...t, parts } : t)),
  });
}

/** The figures if `ms` of a client's time without a service were for `service`. Nothing is saved. */
export function withPlaced(p: Profit, client: string, service: ServiceId, ms: number): Profit {
  let left = ms;
  const cells = p.input.cells.flatMap((c): ProfitCell[] => {
    if (c.client !== client || c.service !== null || left <= 0) return [c];
    const part = Math.min(left, c.ms);
    left -= part;
    return [
      { ...c, service, ms: part },
      { ...c, ms: c.ms - part },
    ];
  });
  return profit({ ...p.input, cells });
}

export interface Released {
  ms: number;
  /** What the hours cost at the staff rate: capacity, not a saving in pay. Null without a rate. */
  worthPence: number | null;
  /** The contribution now, and with the hours gone and the fee as it is. */
  beforePence: number | null;
  afterPence: number | null;
}

/** What it would free if an activity in a selection took `share` of the time it did. */
export function released(
  p: Profit,
  where: Selection,
  activities: readonly Activity[],
  share: number,
): Released {
  const { activity: _, ...scope } = where;
  const all = cellsIn(p, scope).filter((c) => activities.includes(c.activity));
  const ms = Math.round(sum(all, (c) => c.ms) * (1 - share));
  const rate = p.input.ratePence;
  const worth = rate === null ? null : labourOf(ms, rate);
  const before = figures(p, scope).contributionPence;
  return {
    ms,
    worthPence: worth,
    beforePence: before,
    afterPence: before === null || worth === null ? null : before + worth,
  };
}
