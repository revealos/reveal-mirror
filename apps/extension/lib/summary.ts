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

/** "3h 12m", "42m", "0m". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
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
