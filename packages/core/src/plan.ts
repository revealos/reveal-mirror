import type { Activity, WorkLine } from './corrections.ts';
import type { WorkflowId } from './types.ts';

/**
 * What a practice says about its fees, costs and services. Like corrections, these are facts kept
 * apart from what Mirror observed: each is added with the month it applies from, none is edited,
 * and withdrawing one puts the figures back. Earlier months so keep the figures they had.
 */

/** "2026-12". Months in this form sort in order. */
export type MonthKey = string;

/** Services most practices sell. A practice can add its own, whose ids start with `own-`. */
export const SERVICES = ['bookkeeping', 'payroll', 'accounts', 'tax', 'advisory'] as const;
export type ServiceId = string;

interface Base {
  id: string;
  ts: number;
  /** The import it came from. The person's own answers have none, and an import never changes them. */
  source?: string;
}

/** A client's monthly fee from a month on. Null: no fee is known from then. */
export interface FeeFact extends Base {
  kind: 'fee';
  orgKey: string;
  feePence: number | null;
  from: MonthKey;
  /** The linked entries whose fees this one stands for as well as its own. */
  covers?: string[];
}

/** What an hour of staff time costs from a month on. */
export interface RateFact extends Base {
  kind: 'rate';
  ratePence: number | null;
  from: MonthKey;
}

/** Part of a monthly fee given to a service: an amount, or a share in hundredths of a percent. */
export type FeePart = { service: ServiceId; pence: number } | { service: ServiceId; share: number };

/** How a client's fee divides between services from a month on. Null: it is no longer divided. */
export interface FeeSplitFact extends Base {
  kind: 'fee-split';
  orgKey: string;
  parts: FeePart[] | null;
  from: MonthKey;
  /** The linked entries whose fees this divides as well as its own. */
  covers?: string[];
}

/**
 * Which service some time was for. Null for a client, task or activity means any. Null for the
 * service leaves the time without one. With `ms`, only that much of it, the earliest first.
 * One that names a client and nothing else is the client's usual service: it applies only to time
 * that nothing else gives a service.
 */
export interface ServiceFact extends Base {
  kind: 'service';
  orgKey: string | null;
  workflow: WorkflowId | null;
  activity: Activity | null;
  service: ServiceId | null;
  from: MonthKey | null;
  to: MonthKey | null;
  ms: number | null;
}

/** A service the practice added, or renamed. Null takes it off the list. */
export interface ServiceNameFact extends Base {
  kind: 'service-name';
  service: ServiceId;
  name: string | null;
}

/** The person said two entries, from different applications, are the same client. */
export interface LinkFact extends Base {
  kind: 'link';
  /** Shown as part of `to` from now on. */
  orgKey: string;
  to: string;
  /** The two pay separately, so their fees add up. Otherwise one fee counts, once. */
  fees?: 'added';
}

export type PlanFact = FeeFact | RateFact | FeeSplitFact | ServiceFact | ServiceNameFact | LinkFact;

const PLAN_KINDS = new Set(['fee', 'rate', 'fee-split', 'service', 'service-name', 'link']);

export function isPlanFact(fact: { kind: string }): fact is PlanFact {
  return PLAN_KINDS.has(fact.kind);
}

/** Facts still in force, oldest first. */
export function livePlan(facts: readonly { kind: string }[]): PlanFact[] {
  const withdrawn = new Set(
    facts.flatMap((f) => (f.kind === 'withdraw' ? [(f as { target?: string }).target] : [])),
  );
  return facts
    .filter(isPlanFact)
    .filter((f) => !withdrawn.has(f.id))
    .sort((a, b) => a.ts - b.ts);
}

/** The one in force in `month`: the latest to start by then and, of those, the last one given. */
export function inForce<T extends { from: MonthKey | null; ts: number }>(
  facts: readonly T[],
  month: MonthKey,
): T | null {
  let best: T | null = null;
  for (const f of facts) {
    if (f.from !== null && f.from > month) continue;
    const later =
      best === null ||
      (f.from ?? '') > (best.from ?? '') ||
      ((f.from ?? '') === (best.from ?? '') && f.ts >= best.ts);
    if (later) best = f;
  }
  return best;
}

/** A value kept from before Mirror noted when values change. `set` is when it was given, if known. */
export interface Undated {
  pence: number;
  set: MonthKey | null;
  /** The import it came from, if one gave it. */
  source?: string;
}

export interface Dated {
  pence: number;
  /** Nothing says what the figure was in this month, so the earliest one known is used. */
  assumed: boolean;
}

/**
 * The figure for `month`: from the facts or, before any of them, the undated one, which is taken as
 * right for the month it was given and later. `now` stands in when that month is not known.
 */
export function datedValue(
  facts: readonly { from: MonthKey; ts: number; pence: number | null }[],
  undated: Undated | null,
  month: MonthKey,
  now: MonthKey,
): Dated | null {
  const fact = inForce(facts, month);
  const set = undated?.set ?? null;
  if (undated && set !== null && set <= month && (fact === null || fact.from < set))
    return { pence: undated.pence, assumed: false };
  if (fact) return fact.pence === null ? null : { pence: fact.pence, assumed: false };
  return undated ? { pence: undated.pence, assumed: month < (undated.set ?? now) } : null;
}

/** The month the next change after `month` applies from, or null when there is none. */
export function nextChange(
  facts: readonly { from: MonthKey }[],
  undated: Undated | null,
  month: MonthKey,
): MonthKey | null {
  const later = [...facts.map((f) => f.from), undated?.set ?? month].filter((m) => m > month);
  return later.sort()[0] ?? null;
}

/** Where each linked entry is shown. Entries that are not linked are not in it. */
export function linkedTo(plan: readonly PlanFact[]): Map<string, string> {
  const to = new Map<string, string>();
  for (const f of plan) if (f.kind === 'link' && f.orgKey !== f.to) to.set(f.orgKey, f.to);
  const out = new Map<string, string>();
  for (const key of to.keys()) {
    const seen = new Set([key]);
    let at = to.get(key) as string;
    while (to.has(at) && !seen.has(at)) {
      seen.add(at);
      at = to.get(at) as string;
    }
    // Two entries linked to each other are no use as an answer: each stays as it was.
    if (!seen.has(at)) out.set(key, at);
  }
  return out;
}

/**
 * Tasks that belong to one service wherever they are done. Others are not guessed at: a VAT return
 * may be part of bookkeeping, and a report may be accounts or advice.
 */
export const SERVICE_OF_TASK: Partial<Record<WorkflowId, ServiceId>> = {
  bank_reconciliation: 'bookkeeping',
  transactions: 'bookkeeping',
  sales: 'bookkeeping',
  purchases: 'bookkeeping',
  payroll: 'payroll',
};

/** Offered for a person to confirm, and not used until they do. */
export const SERVICE_SUGGESTED: Partial<Record<WorkflowId, ServiceId>> = {
  tax: 'tax',
  filing: 'accounts',
};

/** How time came to have its service. */
export type ServiceBasis = 'confirmed' | 'task' | 'none';

export interface ServiceLine extends WorkLine {
  service: ServiceId | null;
  basis: ServiceBasis;
}

const isUsual = (f: ServiceFact) =>
  f.orgKey !== null && f.workflow === null && f.activity === null && f.ms === null;

/**
 * Gives each line its service in `month`. A line may be divided when only some of its time was
 * given to a service, and the parts always add up to it.
 */
export function withServices(
  lines: readonly WorkLine[],
  plan: readonly PlanFact[],
  month: MonthKey,
): ServiceLine[] {
  const facts = plan.filter(
    (f): f is ServiceFact =>
      f.kind === 'service' &&
      (f.from === null || f.from <= month) &&
      (f.to === null || f.to >= month),
  );
  const matches = (f: ServiceFact, l: WorkLine) =>
    (f.orgKey === null || f.orgKey === l.orgKey) &&
    (f.workflow === null || f.workflow === l.workflow) &&
    (f.activity === null || f.activity === l.activity);
  const weight = (f: ServiceFact) =>
    (f.orgKey === null ? 0 : 4) + (f.workflow === null ? 0 : 2) + (f.activity === null ? 0 : 1);

  const given = (l: WorkLine): { service: ServiceId | null; basis: ServiceBasis } => {
    let best: ServiceFact | null = null;
    let usual: ServiceFact | null = null;
    for (const f of facts) {
      if (f.ms !== null || !matches(f, l)) continue;
      if (isUsual(f)) {
        usual = inForce(usual ? [usual, f] : [f], month);
        continue;
      }
      const d: number = best === null ? 1 : weight(f) - weight(best);
      if (d > 0 || (d === 0 && inForce([best as ServiceFact, f], month) === f)) best = f;
    }
    if (best) return { service: best.service, basis: best.service ? 'confirmed' : 'none' };
    const task = SERVICE_OF_TASK[l.workflow];
    if (task) return { service: task, basis: 'task' };
    if (usual?.service) return { service: usual.service, basis: 'confirmed' };
    return { service: null, basis: 'none' };
  };

  const amounts = facts.filter((f) => f.ms !== null).map((f) => ({ f, left: f.ms as number }));
  const out: ServiceLine[] = [];
  // Time not for a client belongs to no service a client buys.
  for (const l of [...lines].sort((a, b) => a.day - b.day)) {
    if (l.orgKey === null) {
      out.push({ ...l, service: null, basis: 'none' });
      continue;
    }
    let rest = l.ms;
    const usual = given(l);
    for (const a of amounts) {
      if (rest <= 0) break;
      // Amounts answer for time that had no service. Time that has one is changed by its task.
      if (a.left <= 0 || usual.service !== null || !matches(a.f, l)) continue;
      const ms = Math.min(rest, a.left);
      a.left -= ms;
      rest -= ms;
      out.push({ ...l, ms, service: a.f.service, basis: a.f.service ? 'confirmed' : 'none' });
    }
    if (rest > 0) out.push({ ...l, ms: rest, ...usual });
  }
  return out;
}

/** Whole numbers in proportion to `weights` that add up to `total` exactly. */
export function apportion(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  const short = total - out.reduce((s, n) => s + n, 0);
  const order = exact
    .map((x, i) => ({ i, rest: x - Math.floor(x) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order.slice(0, short)) out[i] = (out[i] as number) + 1;
  return out;
}

export type SplitFault = 'over' | 'amount' | 'twice';

/** Why a division of a fee cannot be used, or null when it can. */
export function splitFault(parts: readonly FeePart[], feePence: number): SplitFault | null {
  if (new Set(parts.map((p) => p.service)).size !== parts.length) return 'twice';
  const amounts = parts.map((p) => ('pence' in p ? p.pence : p.share));
  if (amounts.some((n) => !Number.isInteger(n) || n < 0)) return 'amount';
  const pence = parts.reduce((s, p) => s + ('pence' in p ? p.pence : 0), 0);
  const share = parts.reduce((s, p) => s + ('share' in p ? p.share : 0), 0);
  return pence * 10_000 + share * feePence > feePence * 10_000 ? 'over' : null;
}

export interface SplitFee {
  byService: Map<ServiceId, number>;
  /** The part of the fee no service was given. */
  restPence: number;
}

/**
 * A fee for a period divided as the parts divide the whole monthly fee. The parts and the rest add
 * up to `usedPence`. Null when they no longer fit the fee, for example after it was lowered.
 */
export function splitFee(
  parts: readonly FeePart[],
  feePence: number,
  usedPence: number,
): SplitFee | null {
  if (splitFault(parts, feePence)) return null;
  const weights = parts.map((p) => ('pence' in p ? p.pence * 10_000 : p.share * feePence));
  const rest = feePence * 10_000 - weights.reduce((s, w) => s + w, 0);
  const amounts = apportion(usedPence, [...weights, rest]);
  return {
    byService: new Map(parts.map((p, i) => [p.service, amounts[i] as number])),
    restPence: amounts[parts.length] as number,
  };
}
