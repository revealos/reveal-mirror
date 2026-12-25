/**
 * The practice review: the owner's look back over a month of the practice total. It uses only the
 * total, which has no figure for any one person, and the owner's own budgets, names and actions.
 */
import { clientMs, monthStart, type PracticeMonth, REASONS, type Reason } from '@mirror/core';
import { REASON_LABELS } from './activities.ts';
import { type Budget, budgets, clientLinks, clientRef, type MirrorDB, practiceZone } from './db.ts';
import type { Measure } from './impact.ts';
import { shownAs } from './linked.ts';
import { joinedClients, joinMonth } from './metrics.ts';
import { membership, monthKeyOf, practiceKeys, practiceView, syncStatus } from './practice.ts';
import { minutes } from './summary.ts';

const MIN = 60_000;
/** Return visits in a month that make a job worth a look on their own. */
const REVISITS_FLAG = 3;
/** Reasons given in a month that make a job worth a look on their own. */
const REASONS_FLAG = 2;

/** A decision the owner wrote down in a review. Kept on the owner's computer only. */
export interface ReviewAction {
  id: string;
  /** The practice client key. Empty for the whole practice. */
  client: string;
  decision: string;
  /** Who will do it, as the owner wrote it. */
  owner: string;
  /** "2027-01-15", or empty. */
  due: string;
  status: 'open' | 'done';
  created: number;
  done?: number | undefined;
  /** How what it changed is measured. Being done is not a result: this is kept apart from it. */
  measure?: Measure;
}

export interface ReviewJob {
  key: string;
  name: string;
  ms: number;
  /** The budget for the period, in ms; for a month still running, the part of it so far. */
  budgetMs: number | null;
  varianceMs: number | null;
  revisits: number;
  reasons: Partial<Record<Reason, number>>;
  /** Why the job is listed, in words. */
  flags: string[];
  next: string;
  /** Missing paperwork keeps coming up for this client. */
  paperwork: boolean;
  /** Time in the months before, oldest first. */
  history: { month: string; ms: number }[];
}

export interface Review {
  month: string;
  current: boolean;
  /** When the owner's Mirror last read the total. */
  asOf: number | null;
  contributors: number;
  clients: number;
  ms: number;
  overBudget: { jobs: number; ms: number };
  jobs: ReviewJob[];
  /** Every client in the months held, by name. */
  names: { key: string; name: string }[];
  /** Months the owner's Mirror holds, newest first. */
  months: string[];
}

export function budgetMsFor(
  budget: Budget | undefined,
  days: number,
  elapsedDays: number,
): number | null {
  if (!budget) return null;
  const full = budget.period === 'month' ? budget.minutes : (budget.minutes * days) / 7;
  return Math.round((full * MIN * Math.min(elapsedDays, days)) / days);
}

function nextStep(job: Omit<ReviewJob, 'next' | 'flags' | 'paperwork'>): string {
  const top = REASONS.map((r) => [r, job.reasons[r] ?? 0] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])[0];
  switch (top?.[0]) {
    case 'missing_paperwork':
      return 'Agree when and how this client sends their paperwork.';
    case 'client_query':
      return 'Agree one way for this client to raise questions, and answer them together.';
    case 'extra_scope':
      return 'Talk to the client about the scope of the work or the fee.';
    case 'correction':
      return 'Find what keeps needing correcting, and fix it at the start.';
    default:
      if (job.varianceMs !== null && job.varianceMs > 0)
        return 'Check whether the budget still fits the work.';
      if (job.revisits >= REVISITS_FLAG) return 'Plan this client’s work into fewer sittings.';
      return 'Keep an eye on it next month.';
  }
}

/** The review of one month, worked out from what the owner's Mirror holds. Pure, for testing. */
export function reviewOf(input: {
  month: string;
  months: Record<string, PracticeMonth>;
  names: (key: string) => string;
  budgetFor: (key: string) => Budget | undefined;
  days: number;
  elapsedDays: number;
  current: boolean;
  asOf: number | null;
}): Review | null {
  const total = input.months[input.month];
  if (!total) return null;
  const earlier = Object.keys(input.months)
    .filter((m) => m < input.month)
    .sort()
    .slice(-5);
  const previous = earlier.at(-1);
  const jobs: ReviewJob[] = [];
  let all = 0;
  let over = { jobs: 0, ms: 0 };
  for (const [key, byActivity] of Object.entries(total.clients)) {
    const ms = clientMs(byActivity);
    all += ms;
    const counts = total.counts?.[key] ?? {};
    const reasons: Partial<Record<Reason, number>> = {};
    for (const r of REASONS) if (counts[r]) reasons[r] = counts[r];
    const budgetMs = budgetMsFor(input.budgetFor(key), input.days, input.elapsedDays);
    const varianceMs = budgetMs === null ? null : ms - budgetMs;
    if (varianceMs !== null && varianceMs > 0)
      over = { jobs: over.jobs + 1, ms: over.ms + varianceMs };
    const revisits = counts.revisits ?? 0;
    const base = {
      key,
      name: input.names(key),
      ms,
      budgetMs,
      varianceMs,
      revisits,
      reasons,
      history: earlier.map((m) => ({ month: m, ms: clientMs(input.months[m]?.clients[key]) })),
    };
    const flags: string[] = [];
    if (varianceMs !== null && varianceMs > 0) flags.push(`${minutes(varianceMs)} over budget`);
    if (revisits >= REVISITS_FLAG) flags.push(`${revisits} return visits`);
    const given = Object.values(reasons).reduce((s, n) => s + (n ?? 0), 0);
    if (given >= REASONS_FLAG) {
      flags.push(
        Object.entries(reasons)
          .map(([r, n]) => `${REASON_LABELS[r as Reason]}: ${n}`)
          .join('; '),
      );
    }
    if (!flags.length) continue;
    const paperwork =
      (reasons.missing_paperwork ?? 0) >= 2 ||
      ((reasons.missing_paperwork ?? 0) >= 1 &&
        (previous ? (input.months[previous]?.counts?.[key]?.missing_paperwork ?? 0) : 0) >= 1);
    jobs.push({ ...base, flags, next: nextStep(base), paperwork });
  }
  jobs.sort(
    (a, b) =>
      (b.varianceMs ?? Number.NEGATIVE_INFINITY) - (a.varianceMs ?? Number.NEGATIVE_INFINITY) ||
      b.revisits +
        Object.values(b.reasons).reduce((s, n) => s + (n ?? 0), 0) -
        (a.revisits + Object.values(a.reasons).reduce((s, n) => s + (n ?? 0), 0)) ||
      b.ms - a.ms,
  );
  return {
    month: input.month,
    current: input.current,
    asOf: input.asOf,
    contributors: total.contributors,
    clients: Object.keys(total.clients).length,
    ms: all,
    overBudget: over,
    jobs,
    names: [...new Set(Object.values(input.months).flatMap((m) => Object.keys(m.clients)))]
      .map((key) => ({ key, name: input.names(key) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en-GB', { numeric: true })),
    months: Object.keys(input.months).sort().reverse(),
  };
}

/** One budget for a client whose entries each have their own. Those of another kind are converted. */
export function joinBudgets(list: readonly Budget[], days: number): Budget | undefined {
  const [first, ...rest] = list;
  if (!first || rest.length === 0) return first;
  const period = rest.every((b) => b.period === first.period) ? first.period : 'month';
  const inPeriod = (b: Budget) => (b.period === period ? b.minutes : (b.minutes * days) / 7);
  return { ...first, period, minutes: list.reduce((s, b) => s + inPeriod(b), 0) };
}

/** The review for a month, or the latest month held. Null outside a practice owner's Mirror. */
export async function buildReview(
  db: MirrorDB,
  month: string | null,
  now: number,
): Promise<Review | null> {
  const member = await membership(db);
  if (member?.role !== 'owner') return null;
  // Entries linked as one client are one client here too.
  const joined = await joinedClients(db);
  const months = Object.fromEntries(
    Object.entries(await practiceView(db)).map(([k, m]) => [k, joinMonth(m, joined)]),
  );
  const zone = await practiceZone(db);
  const thisMonth = monthKeyOf(now, zone);
  const chosen = month && months[month] ? month : (Object.keys(months).sort().at(-1) ?? null);
  if (!chosen) return null;
  const [year, mon] = chosen.split('-').map(Number) as [number, number];
  const start = monthStart(Date.UTC(year, mon - 1, 15, 12), zone);
  const end = monthStart(start, zone, 1);
  const days = Math.round((end - start) / 86_400_000);
  const current = chosen === thisMonth;
  const elapsedDays = current ? Math.max(1, Math.ceil((now - start) / 86_400_000)) : days;

  const links = await clientLinks(db);
  const entries = new Map<string, string[]>();
  for (const [own, key] of await practiceKeys(db)) {
    const as = joined.get(key) ?? key;
    entries.set(as, [...(entries.get(as) ?? []), own]);
  }
  const shownKey = (key: string) => shownAs(links, entries.get(key)?.[0] ?? '');
  const records = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const allBudgets = new Map((await budgets(db)).map((b) => [b.orgKey, b]));
  let unnamed = 0;
  const names = new Map<string, string>();
  const name = (key: string) => {
    const known = names.get(key);
    if (known) return known;
    const record = records.get(shownKey(key));
    const label =
      record?.label ??
      [chosen, ...Object.keys(months).sort().reverse()]
        .map((m) => months[m]?.labels[key])
        .find((l) => l);
    const text = record
      ? `${clientRef(record.ref)}${label ? ` · ${label}` : ''}`
      : (label ?? `Not opened here ${++unnamed}`);
    names.set(key, text);
    return text;
  };
  return reviewOf({
    month: chosen,
    months,
    names: name,
    budgetFor: (key) =>
      joinBudgets(
        (entries.get(key) ?? []).flatMap((own) => allBudgets.get(own) ?? []),
        days,
      ),
    days,
    elapsedDays,
    current,
    asOf: (await syncStatus(db))?.at ?? null,
  });
}

export async function reviewActions(db: MirrorDB): Promise<ReviewAction[]> {
  const value = await db.get('meta', 'reviewActions');
  return Array.isArray(value) ? (value as ReviewAction[]) : [];
}

/** Reads and saves in one step, so that two windows cannot undo each other. */
async function changeActions(
  db: MirrorDB,
  change: (actions: ReviewAction[]) => ReviewAction[],
): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  const value = await tx.store.get('reviewActions');
  await tx.store.put(
    change(Array.isArray(value) ? (value as ReviewAction[]) : []),
    'reviewActions',
  );
  await tx.done;
}

export const saveAction = (db: MirrorDB, action: ReviewAction): Promise<void> =>
  changeActions(db, (all) => [...all.filter((a) => a.id !== action.id), action]);

export const updateAction = (
  db: MirrorDB,
  id: string,
  change: (action: ReviewAction) => ReviewAction,
): Promise<void> => changeActions(db, (all) => all.map((a) => (a.id === id ? change(a) : a)));

export const removeAction = (db: MirrorDB, id: string): Promise<void> =>
  changeActions(db, (all) => all.filter((a) => a.id !== id));

/** Actions to show in a month's review: every open one, and those done in that month. */
export function actionsFor(
  actions: readonly ReviewAction[],
  month: string,
  monthOf: (ts: number) => string,
): ReviewAction[] {
  return actions
    .filter((a) => a.status === 'open' || (a.done !== undefined && monthOf(a.done) === month))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.created - b.created);
}
