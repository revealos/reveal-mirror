/**
 * The practice's own figures month by month: what the review shows, what may be shared and what is
 * compared all start from the months built here.
 */
import {
  type ClientTotals,
  coverage,
  type Marked,
  type Measured,
  type Metric,
  type Missing,
  type MonthInput,
  monthStart,
  shiftMonth,
  type Traits,
  type WaitFact,
} from '@mirror/core';
import { allFacts, clientLinks, type MirrorDB, practiceZone } from './db.ts';
import { percent } from './economics.ts';
import { money } from './explore.ts';
import { shownAs } from './linked.ts';
import { membership, monthKeyOf, practiceKeys, practiceView, syncStatus } from './practice.ts';
import { loadProfit } from './profit.ts';
import { minutes } from './summary.ts';

/** Which practice client each one is shown as, once the owner has linked its entries. */
export async function joinedClients(db: MirrorDB): Promise<Map<string, string>> {
  const keys = await practiceKeys(db);
  const links = await clientLinks(db);
  const shown = new Map<string, string>();
  const out = new Map<string, string>();
  for (const [own, key] of keys) {
    const as = shownAs(links, own);
    // The one it is shown as may not have been opened since joining, and then has no key here.
    const one = keys.get(as) ?? shown.get(as) ?? key;
    shown.set(as, one);
    out.set(key, one);
  }
  return out;
}

function join(totals: ClientTotals, joined: ReadonlyMap<string, string>): ClientTotals {
  const out: ClientTotals = {};
  for (const [key, byName] of Object.entries(totals)) {
    const as = joined.get(key) ?? key;
    const sum = out[as] ?? {};
    for (const [name, value] of Object.entries(byName)) sum[name] = (sum[name] ?? 0) + value;
    out[as] = sum;
  }
  return out;
}

/** A month with linked entries added up as the one client they are. */
export function joinMonth<T extends { clients: ClientTotals; counts?: ClientTotals | undefined }>(
  month: T,
  joined: ReadonlyMap<string, string>,
): T {
  return {
    ...month,
    clients: join(month.clients, joined),
    ...(month.counts ? { counts: join(month.counts, joined) } : {}),
  };
}

// ---- What the owner says about a month and about the practice.

/** Whether time finding, chasing and reviewing was marked, by month. */
export async function markedMonths(db: MirrorDB): Promise<Record<string, Marked>> {
  return ((await db.get('meta', 'marked')) as Record<string, Marked> | undefined) ?? {};
}

export async function setMarked(db: MirrorDB, month: string, marked: Marked | null): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  const { [month]: _, ...rest } =
    ((await tx.store.get('marked')) as Record<string, Marked> | undefined) ?? {};
  await tx.store.put(marked ? { ...rest, [month]: marked } : rest, 'marked');
  await tx.done;
}

/** What the owner has said so far about the practice, to set it beside similar ones only. */
export async function practiceTraits(db: MirrorDB): Promise<Partial<Traits> | null> {
  return ((await db.get('meta', 'traits')) as Partial<Traits> | undefined) ?? null;
}

export async function setPracticeTraits(db: MirrorDB, traits: Partial<Traits>): Promise<void> {
  await db.put('meta', traits, 'traits');
}

/** The same once there is enough of it to have a group. */
export const wholeTraits = (t: Partial<Traits> | null): Traits | null =>
  t?.mix && t.size ? { ...t, mix: t.mix, size: t.size } : null;

// ---- The months.

/**
 * Counts with the waits confirmed on this computer that ended in [from, to). They are never added
 * to the practice total, so they stand for a month only when nobody else's time is in it.
 */
function withWaits(
  counts: ClientTotals,
  waits: readonly WaitFact[],
  from: number,
  to: number,
  keys: ReadonlyMap<string, string>,
  joined: ReadonlyMap<string, string>,
): ClientTotals {
  const out = { ...counts };
  for (const { orgKey, end } of waits) {
    const key = keys.get(orgKey);
    if (key === undefined || end < from || end >= to) continue;
    const client = joined.get(key) ?? key;
    out[client] = { ...out[client], waits: (out[client]?.waits ?? 0) + 1 };
  }
  return out;
}

export interface PracticeHistory {
  zone: string;
  /** Whole months this Mirror holds, oldest first. */
  months: MonthInput[];
  /** The first month that is not over and added up. */
  until: string;
  /** Which client each practice key is shown as. */
  joined: Map<string, string>;
  /** What the owner has said about any month, also those no longer held. */
  marked: Record<string, Marked>;
}

/**
 * Every whole month the owner's Mirror holds. Null outside a practice owner's Mirror. `money` adds
 * fees and staff cost, which takes a little longer.
 */
export async function practiceHistory(
  db: MirrorDB,
  now: number,
  { money = false }: { money?: boolean } = {},
): Promise<PracticeHistory | null> {
  const member = await membership(db);
  if (member?.role !== 'owner') return null;
  const zone = await practiceZone(db);
  const view = await practiceView(db);
  const added = ((await db.get('meta', 'practiceAdded')) ?? {}) as Record<
    string,
    { counted?: boolean }
  >;
  const marked = await markedMonths(db);
  const joined = await joinedClients(db);
  const keys = await practiceKeys(db);
  const waits = (await allFacts(db)).filter((f): f is WaitFact => f.kind === 'wait');
  // A month is whole once the total has been read after it ended.
  const status = await syncStatus(db);
  const read = status?.okAt ?? status?.at ?? monthStart(now, zone, -1);
  const until = monthKeyOf(Math.min(now, read), zone);
  // After a new code each colleague's time is added again only once they have it, so that month and
  // the one before may be short of some of it for good.
  const renewed = member.renewedAt === undefined ? null : monthKeyOf(member.renewedAt, zone);
  const months: MonthInput[] = [];
  for (const month of Object.keys(view).sort()) {
    const total = view[month] as NonNullable<(typeof view)[string]>;
    const [year, mon] = month.split('-').map(Number) as [number, number];
    const start = monthStart(Date.UTC(year, mon - 1, 15, 12), zone);
    if (month >= until || member.joinedAt > start) continue;
    // Read before it ended and not since, as when this Mirror was not opened for a whole month.
    if (total.readAt !== undefined && total.readAt < monthStart(start, zone, 1)) continue;
    if (renewed === month || renewed === shiftMonth(month, 1)) continue;
    const { clients, counts } = joinMonth(total, joined);
    const mine = added[month]?.counted ?? false;
    months.push({
      month,
      complete: true,
      clients,
      counts:
        counts && mine && total.contributors === 1
          ? withWaits(counts, waits, start, monthStart(start, zone, 1), keys, joined)
          : counts,
      contributors: total.contributors,
      mine,
      agreed: total.agreed ?? null,
      marked: marked[month] ?? null,
      ...(money
        ? { profit: (await loadProfit(db, start, now, { scope: 'practice' }))?.profit ?? null }
        : {}),
    });
  }
  return { zone, months, until, joined, marked };
}

// ---- In words.

export const METRIC_TITLES: Record<Metric['id'], string> = {
  chasing_share: 'Finding invoices and chasing documents',
  reconciliation_share: 'Bank reconciliation',
  repeat_visits_per_client: 'Return visits per client',
  minutes_per_client: 'Time per client',
  document_minutes_per_client: 'Bills and receipts, time per client',
  confirmed_delays_per_client: 'Confirmed waits per client',
  hourly_revenue: 'Fees per hour worked',
  margin_after_labour: 'Margin after staff time',
  minutes_per_100_transactions: 'Time per 100 transactions',
};

const MIN = 60_000;
/** "15%", "2.5", "1h 30m" or "£57.50". */
export function metricText(unit: Metric['unit'], value: number): string {
  switch (unit) {
    case 'percent':
      return percent(value / 100);
    case 'count':
      return String(Number(value.toFixed(1)));
    case 'minutes':
      return minutes(value * MIN);
    case 'pence':
      return money(Math.round(value));
  }
}

export const MISSING_TEXT: Record<Missing | 'no_month', string> = {
  no_month: 'Mirror holds no whole month for this.',
  no_time: 'There is no client time in this month.',
  zero_denominator: 'There is nothing to divide by this month.',
  tagging_unknown:
    'Mirror cannot see chasing by itself. Say above whether it was marked on the timesheets.',
  too_much_unknown: 'Over a quarter of client time has no known task.',
  no_counts: 'This month was added up before Mirror counted these.',
  none_confirmed:
    'Nobody has confirmed a wait this month for a client with 15 minutes or more of work. Mirror asks about some pauses only, so there may have been some.',
  waits_not_added:
    'Confirmed waits stay on each person’s computer and are not in the practice total.',
  no_fees: 'No fee is known for the clients worked on.',
  no_staff_cost: 'Mirror needs what an hour of staff time costs.',
  no_volume: 'Mirror does not know how many transactions there were, and does not guess.',
};

/** What a figure is now, in a few words: "15%", "At least 12%" or "Not known". */
export function measuredText(metric: Metric, r: Measured | null): string {
  if (r?.ok) return metricText(metric.unit, r.value);
  return r?.atLeast === undefined ? 'Not known' : `At least ${metricText(metric.unit, r.atLeast)}`;
}

const people = (n: number) => `${n} Mirror${n === 1 ? '' : 's'}`;

/** How a figure was worked out: the sum itself, what it covers, what was left out and is missing. */
export function explain(metric: Metric, m: MonthInput): string[] {
  const r = metric.measure(m);
  const c = coverage(m);
  const lines: string[] = [];
  if (r.ok) {
    const amount = (value: number, ofTime: boolean) =>
      ofTime ? minutes(value) : metric.id === 'margin_after_labour' ? money(value) : String(value);
    const top =
      metric.id === 'hourly_revenue'
        ? money(r.numerator)
        : amount(r.numerator, metric.time === 'active' && metric.id !== 'margin_after_labour');
    const bottom = amount(
      r.denominator,
      metric.id === 'hourly_revenue' ||
        (metric.unit === 'percent' && metric.id !== 'margin_after_labour'),
    );
    lines.push(
      `${top} (${metric.numerator}) ÷ ${bottom} (${metric.denominator}) = ${metricText(metric.unit, r.value)}.`,
    );
    if (r.covered !== undefined && r.covered < 0.995)
      lines.push(`It covers ${percent(r.covered)} of client time: the rest has something missing.`);
  } else {
    lines.push(`It would be ${metric.numerator} ÷ ${metric.denominator}. ${MISSING_TEXT[r.why]}`);
  }
  lines.push(
    `Covers ${c.active.length} client${c.active.length === 1 ? '' : 's'} with 15 minutes or more of work, from ${people(m.contributors)}, added up.`,
  );
  if (metric.share !== null || metric.time === 'waiting')
    lines.push(
      metric.evidence === 'confirmed'
        ? 'It rests on time and waits that people marked or confirmed.'
        : 'It rests on what Mirror recognised, with any corrections made since.',
    );
  if (metric.id === 'hourly_revenue')
    lines.push('This is what clients pay for each hour. It is not profit.');
  else if (metric.id === 'margin_after_labour') lines.push('Overheads are not in it.');
  else if (c.internalMs + c.unknownMs > 0)
    lines.push(
      `Left out: ${minutes(c.internalMs)} on settings and the practice’s own work, and ${minutes(c.unknownMs)} with no known task (${percent(c.allMs ? c.unknownMs / c.allMs : 0)} of client time).`,
    );
  if (metric.id === 'repeat_visits_per_client')
    lines.push('A visit counts again after a break of over 30 minutes. Some are planned.');
  lines.push(
    'Missing: time not yet placed with a client, and work in applications Mirror does not measure.',
  );
  return lines;
}
