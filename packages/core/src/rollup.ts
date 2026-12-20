import { normalise } from './normalise.ts';
import type { Interval, ProviderId, Timestamp, WorkflowId } from './types.ts';

export interface Rollup {
  /** All active time in the period. */
  activeMs: number;
  /** Time placed with a client: observed or confirmed. */
  placedMs: number;
  /** Inferred or unknown time, kept out of client figures until the user decides. */
  toCheckMs: number;
  /** Placed time per organisation key. */
  byClient: Map<string, number>;
  /** All active time per workflow, placed or not. */
  byWorkflow: Map<WorkflowId, number>;
  byProvider: Map<ProviderId, number>;
}

function add<K>(map: Map<K, number>, key: K, ms: number): void {
  map.set(key, (map.get(key) ?? 0) + ms);
}

/** Totals for the half-open period [from, to). Intervals are normalised first. */
export function rollup(intervals: readonly Interval[], from: Timestamp, to: Timestamp): Rollup {
  const r: Rollup = {
    activeMs: 0,
    placedMs: 0,
    toCheckMs: 0,
    byClient: new Map(),
    byWorkflow: new Map(),
    byProvider: new Map(),
  };
  for (const i of normalise(intervals)) {
    const ms = Math.min(i.end, to) - Math.max(i.start, from);
    if (ms <= 0) continue;
    r.activeMs += ms;
    add(r.byWorkflow, i.workflow, ms);
    add(r.byProvider, i.provider, ms);
    const placed =
      (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey !== null;
    if (placed) {
      r.placedMs += ms;
      add(r.byClient, i.orgKey as string, ms);
    } else {
      r.toCheckMs += ms;
    }
  }
  return r;
}

const HOUR_MS = 3_600_000;

/** Below this much observed time a per-hour figure is too noisy to show. */
export const MIN_MS_FOR_RATE = 15 * 60_000;

/**
 * Effective hourly revenue in whole pence: the fee for the period divided by the time observed
 * on that client. Null when there is too little time for the figure to mean anything.
 */
export function effectiveHourly(feePence: number, ms: number): number | null {
  if (!Number.isFinite(feePence) || feePence < 0 || ms < MIN_MS_FOR_RATE) return null;
  return Math.round((feePence * HOUR_MS) / ms);
}

export interface ClientRate {
  orgKey: string;
  feePence: number;
  ms: number;
  perHourPence: number;
}

/**
 * Per-hour figures for every client that has both a fee and enough placed time, worst first.
 * Clients without a fee are left out rather than shown as zero.
 */
export function clientRates(
  byClient: ReadonlyMap<string, number>,
  fees: ReadonlyMap<string, number>,
): ClientRate[] {
  const rows: ClientRate[] = [];
  for (const [orgKey, ms] of byClient) {
    const feePence = fees.get(orgKey);
    if (feePence === undefined) continue;
    const perHourPence = effectiveHourly(feePence, ms);
    if (perHourPence === null) continue;
    rows.push({ orgKey, feePence, ms, perHourPence });
  }
  return rows.sort((a, b) => a.perHourPence - b.perHourPence || (a.orgKey < b.orgKey ? -1 : 1));
}

/** Median of the per-hour figures, in pence, or null when there are none. */
export function medianRate(rows: readonly ClientRate[]): number | null {
  if (rows.length === 0) return null;
  const sorted = rows.map((r) => r.perHourPence).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

/** How many clients earn less than the target per hour, out of how many have a figure. */
export function belowTarget(
  rows: readonly ClientRate[],
  targetPence: number,
): { below: number; of: number } {
  return { below: rows.filter((r) => r.perHourPence < targetPence).length, of: rows.length };
}
