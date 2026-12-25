import 'fake-indexeddb/auto';
import { emptyMonth, type PracticeMonth } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { type Budget, DB_NAME, ensureClient, openMirrorDB, setBudget, setLabel } from './db.ts';
import { linkClients } from './plan-entries.ts';
import {
  actionsFor,
  budgetMsFor,
  buildReview,
  joinBudgets,
  type ReviewAction,
  removeAction,
  reviewActions,
  reviewOf,
  saveAction,
  updateAction,
} from './review.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

const month = (key: string, clients: PracticeMonth['clients'], counts = {}): PracticeMonth => ({
  ...emptyMonth(key),
  clients,
  counts,
  contributors: 3,
});

const months: Record<string, PracticeMonth> = {
  '2026-10': month('2026-10', { 'xero.A': { sales: 4 * HOUR } }),
  '2026-11': month(
    '2026-11',
    { 'xero.A': { sales: 5 * HOUR } },
    { 'xero.A': { missing_paperwork: 1 } },
  ),
  '2026-12': month(
    '2026-12',
    {
      // Over a monthly budget of 6 hours, with paperwork missing again.
      'xero.A': { sales: 7 * HOUR, finding_invoices: HOUR },
      // Under budget, nothing given.
      'xero.B': { bank_reconciliation: 2 * HOUR },
      // No budget, but returned to again and again.
      'xero.C': { payroll: HOUR },
    },
    {
      'xero.A': { missing_paperwork: 1, revisits: 1 },
      'xero.C': { revisits: 4, client_query: 2 },
    },
  ),
};

const budgets: Record<string, Budget> = {
  'xero.A': { orgKey: 'a', period: 'month', minutes: 360 },
  'xero.B': { orgKey: 'b', period: 'week', minutes: 70 },
};

const review = (current = false, elapsedDays = 31) =>
  reviewOf({
    month: '2026-12',
    months,
    names: (key) => key.replace('xero.', 'Client '),
    budgetFor: (key) => budgets[key],
    days: 31,
    elapsedDays,
    current,
    asOf: 123,
  });

describe('practice review', () => {
  it('opens with the month, coverage, effort and time over budget', () => {
    const r = review();
    expect(r).toMatchObject({
      month: '2026-12',
      contributors: 3,
      clients: 3,
      ms: 11 * HOUR,
      overBudget: { jobs: 1, ms: 2 * HOUR },
      months: ['2026-12', '2026-11', '2026-10'],
    });
  });

  it('lists jobs that need attention, the furthest over budget first, with a next step', () => {
    const jobs = review()?.jobs ?? [];
    expect(jobs.map((j) => j.name)).toEqual(['Client A', 'Client C']);
    const [a, c] = jobs;
    expect(a).toMatchObject({ budgetMs: 6 * HOUR, varianceMs: 2 * HOUR, paperwork: true });
    expect(a?.flags).toEqual(['2h 00m over budget']);
    expect(a?.next).toMatch(/paperwork/);
    expect(a?.history).toEqual([
      { month: '2026-10', ms: 4 * HOUR },
      { month: '2026-11', ms: 5 * HOUR },
    ]);
    expect(c).toMatchObject({ budgetMs: null, revisits: 4, reasons: { client_query: 2 } });
    expect(c?.flags).toEqual(['4 return visits', 'A question from the client: 2']);
    expect(c?.next).toMatch(/questions/);
  });

  it('measures a month still running against the budget so far', () => {
    expect(budgetMsFor(budgets['xero.A'], 31, 15)).toBe(Math.round((360 * MIN * 15) / 31));
    expect(budgetMsFor(budgets['xero.B'], 31, 31)).toBe(Math.round((70 * MIN * 31) / 7));
    // Half way through, client B's weekly budget so far is 2h 30m, so 2 hours is within it.
    expect(review(true, 15)?.overBudget).toEqual({
      jobs: 1,
      ms: 8 * HOUR - Math.round((360 * MIN * 15) / 31),
    });
  });

  it('carries open actions into every review and shows done ones in their month', () => {
    const base = { client: 'xero.A', decision: 'x', owner: 'Sam', due: '', created: 1 };
    const actions: ReviewAction[] = [
      { ...base, id: '1', status: 'open' },
      { ...base, id: '2', status: 'done', done: Date.UTC(2026, 10, 20) },
      { ...base, id: '3', status: 'done', done: Date.UTC(2026, 11, 2) },
    ];
    const monthOf = (ts: number) => new Date(ts).toISOString().slice(0, 7);
    expect(actionsFor(actions, '2026-12', monthOf).map((a) => a.id)).toEqual(['1', '3']);
  });

  it('says nothing about what the time on one client went on', () => {
    expect(JSON.stringify(review())).not.toMatch(/finding_invoices|bank_reconciliation|payroll/);
  });
});

describe('the review from what this Mirror holds', () => {
  const NOW = Date.UTC(2027, 0, 12, 12);
  let n = 0;
  async function withPractice(role: 'owner' | 'member' = 'owner') {
    const db = await openMirrorDB(`${DB_NAME}-review-${++n}`);
    await db.put('meta', { id: 'p', key: 'k', salt: 's', role, joinedAt: 0 }, 'practice');
    await db.put('meta', { a: 'xero.A', b: 'xero.B', c: 'xero.C' }, 'practiceOrgs');
    await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
    await db.put('meta', months, 'practiceView');
    for (const [key, name] of [
      ['a', 'Client A'],
      ['b', 'Client A books'],
      ['c', 'Client C'],
    ] as const) {
      await ensureClient(db, key, 1);
      await setLabel(db, key, name);
    }
    return db;
  }

  it('shows a client with linked entries once, with all its time and both its budgets', async () => {
    const db = await withPractice();
    await setBudget(db, 'a', { period: 'month', minutes: 360 });
    await setBudget(db, 'b', { period: 'month', minutes: 120 });
    const apart = await buildReview(db, '2026-12', NOW);
    expect(apart?.clients).toBe(3);
    await linkClients(db, 'a', 'b', 'one');
    const r = await buildReview(db, '2026-12', NOW);
    expect(r?.clients).toBe(2);
    expect(r?.ms).toBe(apart?.ms);
    expect(r?.names).toHaveLength(2);
    expect(r?.jobs.filter((j) => j.key === 'xero.A' || j.key === 'xero.B')).toMatchObject([
      { key: 'xero.A', ms: 10 * HOUR, budgetMs: 8 * HOUR, varianceMs: 2 * HOUR },
    ]);
  });

  it('turns budgets of different kinds into one for the month', () => {
    expect(joinBudgets([], 30)).toBeUndefined();
    const list: Budget[] = [
      { orgKey: 'a', period: 'month', minutes: 100 },
      { orgKey: 'b', period: 'week', minutes: 70 },
    ];
    expect(joinBudgets(list, 28)).toMatchObject({ period: 'month', minutes: 380 });
    expect(joinBudgets(list.slice(1), 28)).toMatchObject({ period: 'week', minutes: 70 });
  });

  it('is for the owner only', async () => {
    expect(await buildReview(await withPractice('member'), null, NOW)).toBeNull();
  });

  it('reads actions kept before there was anything to measure, and changes one at a time', async () => {
    const db = await withPractice();
    const old = { client: 'xero.A', decision: 'x', owner: '', due: '', status: 'open', created: 1 };
    await db.put('meta', [{ ...old, id: '1' }], 'reviewActions');
    expect(await reviewActions(db)).toEqual([{ ...old, id: '1' }]);
    await Promise.all([
      saveAction(db, { ...old, status: 'open', id: '2' }),
      updateAction(db, '1', (a) => ({ ...a, decision: 'y' })),
      saveAction(db, { ...old, status: 'open', id: '3' }),
    ]);
    expect((await reviewActions(db)).map((a) => [a.id, a.decision])).toEqual([
      ['1', 'y'],
      ['2', 'x'],
      ['3', 'x'],
    ]);
    await removeAction(db, '2');
    expect((await reviewActions(db)).map((a) => a.id)).toEqual(['1', '3']);
  });
});
