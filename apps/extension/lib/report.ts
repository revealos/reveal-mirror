import {
  applyResolutions,
  belowTarget,
  buildIntervals,
  clientRates,
  type Interval,
  medianRate,
  normalise,
  type ProviderId,
  rollup,
  type WorkflowId,
} from '@mirror/core';
import {
  type ClientRecord,
  clientRef,
  dismissed,
  feesByClient,
  type MirrorDB,
  observationsBetween,
  targetPence,
} from './db.ts';

/** How far back to replay so that state carried over from before the period is known. */
const LOOKBACK_MS = 24 * 3_600_000;
/** How far past the end of a past month to read, so the last interval closes properly. */
const LOOKAHEAD_MS = 2 * 60_000;
/** Unplaced stretches closer than this, with the same suggestion, are listed as one item. */
const MERGE_GAP_MS = 10 * 60_000;
/** Shorter unplaced stretches still count towards the total but are not listed. */
const MIN_CHECK_MS = 60_000;
const MONTHS_SHOWN = 6;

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
  /** Null without a fee or with too little time for the figure to mean anything. */
  perHourPence: number | null;
}

export interface CheckItem {
  /** Stable while the data around it does not change. */
  id: string;
  start: number;
  end: number;
  ms: number;
  provider: ProviderId;
  /** The client open in the same tab just before, offered as a suggestion only. */
  suggestion: ClientName | null;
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
  /** "December 2026". */
  title: string;
  /** "1–18 Dec". */
  range: string;
  current: boolean;
  activeMs: number;
  placedMs: number;
  toCheckMs: number;
  /**
   * Clients with placed time this month: lowest per hour first, then those without a figure. For a
   * month still running, per-hour figures use the share of the fee for the days so far.
   */
  clients: ClientRow[];
  medianPence: number | null;
  below: { below: number; of: number };
  targetPence: number;
  byWorkflow: { workflow: WorkflowId; ms: number }[];
  checks: CheckItem[];
  months: MonthPoint[];
  /** Every client ever seen, for placing time to check. */
  allClients: ClientName[];
}

export function monthStart(ts: number, offset = 0): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = { format: (ts: number) => MONTHS[new Date(ts).getMonth()] as string };
const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

function nameOf(orgKey: string, clients: Map<string, ClientRecord>): ClientName {
  const client = clients.get(orgKey);
  return {
    orgKey,
    name: client ? clientRef(client.ref) : 'Client',
    label: client?.label ?? null,
  };
}

function providerOf(orgKey: string): ProviderId {
  return orgKey.slice(0, orgKey.indexOf('.')) as ProviderId;
}

/** Unplaced time in [from, to), merged into items a person can decide on. */
function checkItems(
  intervals: readonly Interval[],
  from: number,
  to: number,
  clients: Map<string, ClientRecord>,
  hidden: Set<string>,
): CheckItem[] {
  const items: CheckItem[] = [];
  let open: (CheckItem & { suggestionKey: string | null }) | null = null;
  const close = () => {
    if (open && open.ms >= MIN_CHECK_MS && !hidden.has(open.id)) {
      const { suggestionKey: _, ...item } = open;
      items.push(item);
    }
    open = null;
  };
  for (const i of normalise(intervals)) {
    const placed = (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey;
    if (placed) continue;
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    const suggestionKey = i.attribution === 'inferred' ? i.orgKey : null;
    const current = open as (CheckItem & { suggestionKey: string | null }) | null;
    if (
      current &&
      current.provider === i.provider &&
      current.suggestionKey === suggestionKey &&
      start - current.end <= MERGE_GAP_MS
    ) {
      current.end = end;
      current.ms += end - start;
      continue;
    }
    close();
    open = {
      id: `${i.provider}:${start}`,
      start,
      end,
      ms: end - start,
      provider: i.provider,
      suggestion: suggestionKey ? nameOf(suggestionKey, clients) : null,
      suggestionKey,
    };
  }
  close();
  return items.sort((a, b) => b.start - a.start);
}

/**
 * Fees for [from, to) within one month. A month still running earns only the part of its fee for
 * the days so far, so its per-hour figures compare fairly with complete months.
 */
function feesFor(fees: ReadonlyMap<string, number>, from: number, to: number): Map<string, number> {
  const share = Math.min(1, (to - from) / (monthStart(from, 1) - from));
  return new Map([...fees].map(([orgKey, pence]) => [orgKey, pence * share]));
}

/** Everything the dashboard shows for the month containing `month`, as of `now`. */
export async function buildReport(db: MirrorDB, month: number, now: number): Promise<Report> {
  const from = monthStart(month);
  const monthEnd = monthStart(month, 1);
  const current = now < monthEnd;
  const to = current ? now : monthEnd;
  const earliest = monthStart(from, 1 - MONTHS_SHOWN);

  const observations = await observationsBetween(
    db,
    earliest - LOOKBACK_MS,
    current ? now : Math.min(now, monthEnd + LOOKAHEAD_MS),
  );
  // Time still being counted runs up to now.
  if (current) observations.push({ kind: 'checkpoint', ts: now });
  const intervals = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));

  const clients = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const fees = await feesByClient(db);
  const target = await targetPence(db);

  const r = rollup(intervals, from, to);
  const rates = clientRates(r.byClient, feesFor(fees, from, to));
  const perHour = new Map(rates.map((row) => [row.orgKey, row.perHourPence]));

  const rows: ClientRow[] = [...r.byClient].map(([orgKey, ms]) => ({
    ...nameOf(orgKey, clients),
    provider: providerOf(orgKey),
    ms,
    feePence: fees.get(orgKey) ?? null,
    perHourPence: perHour.get(orgKey) ?? null,
  }));
  rows.sort((a, b) => {
    if (a.perHourPence !== null && b.perHourPence !== null) return a.perHourPence - b.perHourPence;
    if (a.perHourPence !== null) return -1;
    if (b.perHourPence !== null) return 1;
    return b.ms - a.ms;
  });

  const months: MonthPoint[] = [];
  for (let k = 1 - MONTHS_SHOWN; k <= 0; k++) {
    const mFrom = monthStart(from, k);
    const mTo = Math.min(monthStart(from, k + 1), now);
    const m = rollup(intervals, mFrom, Math.max(mFrom, mTo));
    months.push({
      label: MONTH.format(mFrom),
      ms: m.activeMs,
      medianPence: medianRate(clientRates(m.byClient, feesFor(fees, mFrom, mTo))),
      toDate: mTo === now && now < monthStart(from, k + 1),
    });
  }

  const lastDay = new Date(to - 1).getDate();
  return {
    from,
    to,
    title: MONTH_YEAR.format(from),
    range: lastDay === 1 ? `1 ${MONTH.format(from)}` : `1–${lastDay} ${MONTH.format(from)}`,
    current,
    activeMs: r.activeMs,
    placedMs: r.placedMs,
    toCheckMs: r.toCheckMs,
    clients: rows,
    medianPence: medianRate(rates),
    below: belowTarget(rates, target),
    targetPence: target,
    byWorkflow: [...r.byWorkflow]
      .map(([workflow, ms]) => ({ workflow, ms }))
      .sort((a, b) => b.ms - a.ms),
    checks: checkItems(intervals, from, to, clients, await dismissed(db)),
    months,
    allClients: [...clients.values()]
      .sort((a, b) => a.ref - b.ref)
      .map((c) => nameOf(c.orgKey, clients)),
  };
}

/** "£71". */
export function pounds(pence: number): string {
  return `£${Math.round(pence / 100).toLocaleString('en-GB')}`;
}

/** One row per client, for a spreadsheet. Cells that a spreadsheet would run as formulas are escaped. */
export function reportCsv(report: Report): string {
  const cell = (value: string | number | null) => {
    if (value === null) return '';
    let s = String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ['Client', 'Name', 'Software', 'Hours', 'Monthly fee (£)', 'Per hour (£)'],
    ...report.clients.map((c) => [
      c.name,
      c.label,
      c.provider,
      (c.ms / 3_600_000).toFixed(2),
      c.feePence === null ? null : (c.feePence / 100).toFixed(2),
      c.perHourPence === null ? null : (c.perHourPence / 100).toFixed(2),
    ]),
  ];
  return `${lines.map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`;
}
