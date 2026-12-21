import { emptyMonth, type PracticeMonth } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import type { Budget } from './db.ts';
import { actionsFor, beforeAndAfter, budgetMsFor, type ReviewAction, reviewOf } from './review.ts';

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

  it('compares a job before and after a change', () => {
    const history = [
      { month: '2026-09', ms: 6 * HOUR },
      { month: '2026-10', ms: 8 * HOUR },
      { month: '2026-11', ms: 5 * HOUR },
      { month: '2026-12', ms: 3 * HOUR },
    ];
    expect(beforeAndAfter(history, '2026-11')).toEqual({ before: 7 * HOUR, after: 3 * HOUR });
    expect(beforeAndAfter(history, '2026-12')).toBeNull();
  });
});
