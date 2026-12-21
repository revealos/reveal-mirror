import type { WorkLine } from './corrections.ts';

/** Time per practice client and activity, in milliseconds. */
export type ClientTotals = Record<string, Record<string, number>>;

/** The client's entry, made empty if it is not there yet. */
function entry(totals: ClientTotals, client: string): Record<string, number> {
  let byActivity = totals[client];
  if (!byActivity) {
    byActivity = {};
    totals[client] = byActivity;
  }
  return byActivity;
}

/**
 * One practice's month, as every Mirror in it adds to it. There is no per-person figure in it:
 * only the sum, a count of the Mirrors that have added to it, and the owner's client names.
 */
export interface PracticeMonth {
  v: 1;
  /** "2026-12". */
  month: string;
  clients: ClientTotals;
  /** How many Mirrors have added to this month. A count only, with nothing to tell them apart. */
  contributors: number;
  /** Names the owner gave clients, by practice client key. */
  labels: Record<string, string>;
  /**
   * Counts per practice client: `revisits`, the sittings after each Mirror's first on the client
   * that month, and how many times each reason for returning to the work was given. Months
   * sealed before counts were added have none.
   */
  counts?: ClientTotals;
  /**
   * One random value for each addition, so that a Mirror whose connection failed can tell whether
   * its addition arrived. Each is new, so they show how many additions there were and not whose.
   * A Mirror from before marks keeps those that are there and adds none.
   */
  marks?: string[];
}

/** More than two months of daily additions from thirty Mirrors, in about 30 KB. */
const MARKS_KEPT = 2000;

/** The month with one more addition marked. */
export function addMark(month: PracticeMonth, mark: string): PracticeMonth {
  return { ...month, marks: [...(month.marks ?? []), mark].slice(-MARKS_KEPT) };
}

export function hasMark(month: PracticeMonth, mark: string): boolean {
  return month.marks?.includes(mark) ?? false;
}

export function emptyMonth(month: string): PracticeMonth {
  return { v: 1, month, clients: {}, contributors: 0, labels: {}, counts: {} };
}

/** This Mirror's counts per practice client: return visits and reasons given. */
export function practiceCounts(
  visits: ReadonlyMap<string, number>,
  reasons: readonly { orgKey: string; reason: string }[],
  practiceKeys: ReadonlyMap<string, string>,
): ClientTotals {
  const counts: ClientTotals = {};
  for (const [orgKey, n] of visits) {
    const client = practiceKeys.get(orgKey);
    if (client && n > 1) entry(counts, client).revisits = n - 1;
  }
  for (const r of reasons) {
    const client = practiceKeys.get(r.orgKey);
    if (!client) continue;
    const byName = entry(counts, client);
    byName[r.reason] = (byName[r.reason] ?? 0) + 1;
  }
  return counts;
}

/**
 * This Mirror's time per practice client and activity. Lines for clients with no practice key,
 * and time not given to a client, are left out.
 */
export function practiceTotals(
  lines: readonly WorkLine[],
  practiceKeys: ReadonlyMap<string, string>,
): ClientTotals {
  const totals: ClientTotals = {};
  for (const line of lines) {
    if (line.orgKey === null || line.ms <= 0) continue;
    const client = practiceKeys.get(line.orgKey);
    if (!client) continue;
    const byActivity = entry(totals, client);
    byActivity[line.activity] = (byActivity[line.activity] ?? 0) + line.ms;
  }
  return totals;
}

/** What to add so that what was added before becomes `current`. Entries can be negative. */
export function difference(current: ClientTotals, added: ClientTotals): ClientTotals {
  const out: ClientTotals = {};
  for (const client of new Set([...Object.keys(current), ...Object.keys(added)])) {
    const now = current[client] ?? {};
    const before = added[client] ?? {};
    for (const activity of new Set([...Object.keys(now), ...Object.keys(before)])) {
      const ms = (now[activity] ?? 0) - (before[activity] ?? 0);
      if (ms !== 0) entry(out, client)[activity] = ms;
    }
  }
  return out;
}

export function isEmptyTotals(totals: ClientTotals): boolean {
  return Object.values(totals).every((byActivity) => Object.keys(byActivity).length === 0);
}

/** Totals with a difference added. Anything that falls to zero or below is removed. */
function addTo(totals: ClientTotals, diff: ClientTotals): ClientTotals {
  const out: ClientTotals = {};
  for (const [client, byName] of Object.entries(totals)) out[client] = { ...byName };
  for (const [client, byName] of Object.entries(diff)) {
    for (const [name, value] of Object.entries(byName)) {
      const next = (out[client]?.[name] ?? 0) + value;
      if (next > 0) entry(out, client)[name] = next;
      else delete out[client]?.[name];
    }
  }
  for (const client of Object.keys(out)) {
    if (Object.keys(out[client] ?? {}).length === 0) delete out[client];
  }
  return out;
}

/** The month with differences in time and, if given, in counts added. */
export function addDifference(
  month: PracticeMonth,
  diff: ClientTotals,
  countDiff: ClientTotals = {},
): PracticeMonth {
  return {
    ...month,
    clients: addTo(month.clients, diff),
    counts: addTo(month.counts ?? {}, countDiff),
  };
}

/** Total time for one client, or for the whole month. */
export function clientMs(byActivity: Record<string, number> | undefined): number {
  return Object.values(byActivity ?? {}).reduce((s, ms) => s + ms, 0);
}

export function monthMs(month: PracticeMonth): number {
  return Object.values(month.clients).reduce((s, c) => s + clientMs(c), 0);
}

/** Reads a decrypted month, or null when it is not one. */
export function parseMonth(value: unknown, month: string): PracticeMonth | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Partial<PracticeMonth>;
  if (m.v !== 1 || m.month !== month || typeof m.contributors !== 'number') return null;
  if (!m.clients || typeof m.clients !== 'object' || !m.labels || typeof m.labels !== 'object') {
    return null;
  }
  for (const totals of [m.clients, m.counts ?? {}]) {
    if (!totals || typeof totals !== 'object') return null;
    for (const byName of Object.values(totals)) {
      if (!byName || typeof byName !== 'object') return null;
      for (const value of Object.values(byName))
        if (typeof value !== 'number' || !(value >= 0)) return null;
    }
  }
  for (const label of Object.values(m.labels)) if (typeof label !== 'string') return null;
  if (
    m.marks !== undefined &&
    !(Array.isArray(m.marks) && m.marks.every((k) => typeof k === 'string'))
  )
    return null;
  return m as PracticeMonth;
}

/**
 * Hours per activity for the practice as a whole, to a tenth of an hour, with clients left out.
 * This is all a practice owner can choose to share with Reveal.
 */
export function activityHours(month: PracticeMonth): Record<string, number> {
  const ms: Record<string, number> = {};
  for (const byActivity of Object.values(month.clients)) {
    for (const [activity, value] of Object.entries(byActivity)) {
      ms[activity] = (ms[activity] ?? 0) + value;
    }
  }
  const hours: Record<string, number> = {};
  for (const [activity, value] of Object.entries(ms).sort(([a], [b]) => a.localeCompare(b))) {
    const rounded = Math.round(value / 360_000) / 10;
    if (rounded > 0) hours[activity] = rounded;
  }
  return hours;
}
