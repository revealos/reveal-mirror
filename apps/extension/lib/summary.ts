import { applyResolutions, buildIntervals, type Interval, rollup } from '@mirror/core';
import { type ClientRecord, clientRef, type MirrorDB, observationsBetween } from './db.ts';

/** How far back to replay so that state carried over from before the period is known. */
const LOOKBACK_MS = 24 * 3_600_000;

export interface TodaySummary {
  activeMs: number;
  placedMs: number;
  toCheckMs: number;
  clientCount: number;
  current: {
    provider: string;
    clientName: string | null;
    clientLabel: string | null;
    workflow: string;
    attribution: Interval['attribution'];
    msOnClientToday: number;
  } | null;
}

export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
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

export async function todaySummary(db: MirrorDB, now: number): Promise<TodaySummary> {
  const from = startOfDay(now);
  const intervals = await intervalsFor(db, from, now);
  const r = rollup(intervals, from, now);
  const clients = new Map<string, ClientRecord>(
    (await db.getAll('clients')).map((c) => [c.orgKey, c]),
  );

  const last = intervals[intervals.length - 1];
  let current: TodaySummary['current'] = null;
  if (last && last.end === now) {
    const client = last.orgKey ? clients.get(last.orgKey) : undefined;
    const placed = last.attribution === 'observed' || last.attribution === 'confirmed';
    current = {
      provider: last.provider,
      clientName: placed && client ? clientRef(client.ref) : null,
      clientLabel: placed ? (client?.label ?? null) : null,
      workflow: last.workflow,
      attribution: last.attribution,
      msOnClientToday: placed && last.orgKey ? (r.byClient.get(last.orgKey) ?? 0) : 0,
    };
  }
  return {
    activeMs: r.activeMs,
    placedMs: r.placedMs,
    toCheckMs: r.toCheckMs,
    clientCount: r.byClient.size,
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
  tax: 'VAT',
  payroll: 'Payroll',
  contacts: 'Contacts',
  settings: 'Settings',
  other: 'Other',
};

export const PROVIDER_LABELS: Record<string, string> = {
  xero: 'Xero',
  freeagent: 'FreeAgent',
  sage: 'Sage',
  quickbooks: 'QuickBooks',
  briefcase: 'Briefcase',
};
