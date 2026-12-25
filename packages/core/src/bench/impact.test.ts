import { describe, expect, it } from 'vitest';
import type { ClientTotals } from '../practice.ts';
import { checkCall, type OutcomeBody } from './contract.ts';
import {
  compareImpact,
  type ImpactContext,
  type ImpactMonth,
  type ImpactPlan,
  isSharedTarget,
  outcomeBody,
  readyOn,
  targetsFor,
  windowsOf,
} from './impact.ts';

const HOUR = 3_600_000;
const CLIENTS = ['a', 'b', 'c', 'd', 'e'];

/** Hours over five clients, the same for each. */
const spread = (hours: Record<string, number>): ClientTotals =>
  Object.fromEntries(
    CLIENTS.map((c) => [
      c,
      Object.fromEntries(Object.entries(hours).map(([a, h]) => [a, (h * HOUR) / CLIENTS.length])),
    ]),
  );
const month = (
  key: string,
  clients: ClientTotals,
  more: Partial<ImpactMonth> = {},
): ImpactMonth => ({
  month: key,
  clients,
  counts: Object.fromEntries(CLIENTS.map((c) => [c, { revisits: 2 }])),
  contributors: 3,
  mine: true,
  agreed: 3,
  marked: 'all',
  ...more,
});
/** Two months either side of October, when the change was made. */
const held = (
  before: Record<string, number>,
  after: Record<string, number>,
  more: { before?: Partial<ImpactMonth>; after?: Partial<ImpactMonth> } = {},
) =>
  new Map(
    [
      month('2026-08', spread(before), more.before),
      month('2026-09', spread(before), more.before),
      month('2026-10', spread({ sales: 500 })),
      month('2026-11', spread(after), more.after),
      month('2026-12', spread(after), more.after),
    ].map((m) => [m.month, m]),
  );
const plan: ImpactPlan = {
  change: 'request_cadence',
  startedOn: '2026-10-12',
  clients: 'all',
  target: { metric: 'chasing_share' },
  months: 2,
};
const ctx: ImpactContext = {
  until: '2027-01',
  others: [],
  feeChanged: false,
  rulesChanged: false,
};
const chasing = (before: number, after: number, restAfter = 32) =>
  held({ chasing_documents: before, sales: 32 }, { chasing_documents: after, sales: restAfter });

describe('the months compared', () => {
  it('leaves out every month the change touched', () => {
    expect(windowsOf(plan)).toEqual({
      before: ['2026-08', '2026-09'],
      left: ['2026-10'],
      after: ['2026-11', '2026-12'],
    });
    expect(windowsOf({ startedOn: '2026-11-20', settledOn: '2027-01-08', months: 1 })).toEqual({
      before: ['2026-10'],
      left: ['2026-11', '2026-12', '2027-01'],
      after: ['2027-02'],
    });
    expect(readyOn(plan)).toBe('2027-01-02');
  });

  it('takes a month it does not have as missing, never as no work', () => {
    const gone = chasing(8, 6);
    gone.delete('2026-08');
    expect(compareImpact(plan, gone, ctx)).toMatchObject({
      verdict: 'insufficient',
      stops: ['before_missing'],
      before: null,
    });
    const hole = chasing(8, 6);
    hole.delete('2026-12');
    expect(compareImpact(plan, hole, ctx).stops).toEqual(['after_missing']);
  });

  it('waits until the months after are over', () => {
    const r = compareImpact(plan, chasing(8, 6), { ...ctx, until: '2026-12' });
    expect(r).toMatchObject({ verdict: 'insufficient', stops: ['not_yet'] });
    expect(outcomeBody(plan, r, { mix: 'both' })).toBeNull();
  });
});

describe('before and after a change', () => {
  it('gives 8 hours to 6 as 2 hours less and 25% lower', () => {
    const r = compareImpact(plan, chasing(8, 6), ctx);
    expect(r).toMatchObject({
      verdict: 'improved',
      unit: 'ms',
      stops: [],
      clients: 5,
      inScope: 5,
    });
    expect(r.before).toBeCloseTo(8 * HOUR);
    expect(r.after).toBeCloseTo(6 * HOUR);
    expect(r.change).toBeCloseTo(-2 * HOUR);
    expect(r.relative).toBeCloseTo(-25);
    expect(outcomeBody(plan, r, { mix: 'bookkeeping' })).toEqual({
      v: 1,
      change: 'request_cadence',
      metric: 'chasing_share@1',
      mix: 'bookkeeping',
      relative: -25,
    });
  });

  it('says unchanged for a small move, and worse for a rise', () => {
    expect(compareImpact(plan, chasing(8, 7.4), ctx).verdict).toBe('unchanged');
    // A tenth and more, and under half an hour.
    expect(compareImpact(plan, chasing(2, 1.6), ctx).verdict).toBe('unchanged');
    const worse = compareImpact(plan, chasing(6, 8), ctx);
    expect(worse.verdict).toBe('worse');
    expect(outcomeBody(plan, worse, { mix: 'both' })?.relative).toBe(35);
  });

  it('says mixed when the rest of the work took up what the figure lost', () => {
    const r = compareImpact(plan, chasing(8, 6, 36), ctx);
    expect(r).toMatchObject({ verdict: 'mixed', stops: [] });
  });

  it('has no percentage from zero', () => {
    const r = compareImpact(plan, chasing(0, 2), ctx);
    expect(r).toMatchObject({ verdict: 'worse', relative: null });
    expect(outcomeBody(plan, r, { mix: 'both' })).toMatchObject({
      relative: null,
      why: 'zero_baseline',
    });
  });

  it('draws no conclusion when chasing was not marked on both sides', () => {
    for (const side of ['before', 'after'] as const) {
      const r = compareImpact(
        plan,
        held(
          { chasing_documents: 8, sales: 32 },
          { chasing_documents: 6, sales: 32 },
          {
            [side]: { marked: 'some' },
          },
        ),
        ctx,
      );
      expect(r).toMatchObject({ verdict: 'insufficient', stops: ['tagging'], before: null });
    }
  });

  it('draws no conclusion when the clients are not the same', () => {
    const months = chasing(8, 6);
    for (const key of ['2026-11', '2026-12']) {
      const m = months.get(key) as ImpactMonth;
      const { a, b } = m.clients;
      months.set(key, { ...m, clients: { a, b, x: a, y: a, z: a } as ClientTotals });
    }
    const r = compareImpact({ ...plan, target: { metric: 'minutes_per_client' } }, months, ctx);
    expect(r.stops).toContain('clients_changed');
    expect(r).toMatchObject({ verdict: 'insufficient', change: null, relative: null });
    expect(
      outcomeBody({ ...plan, target: { metric: 'minutes_per_client' } }, r, { mix: 'both' }),
    ).toMatchObject({ relative: null, why: 'clients_changed' });
  });

  it('draws no conclusion when a colleague came or left, unless that was the change', () => {
    const more = held({ sales: 40 }, { sales: 30 }, { after: { contributors: 4, agreed: 4 } });
    const p: ImpactPlan = { ...plan, target: { metric: 'minutes_per_client' } };
    expect(compareImpact(p, more, ctx).stops).toEqual(['people']);
    const staffing = compareImpact({ ...p, change: 'staffing' }, more, ctx);
    expect(staffing).toMatchObject({ verdict: 'improved', stops: [] });
    expect(staffing.caveats).toContain('people');
  });

  it('draws no conclusion over another measured change', () => {
    const other = { startedOn: '2026-11-03', clients: ['a'] };
    const r = compareImpact(plan, chasing(8, 6), { ...ctx, others: [other] });
    expect(r.stops).toEqual(['overlap']);
    expect(outcomeBody(plan, r, { mix: 'both' })?.why).toBe('overlap');
    // Another time, or other clients.
    for (const [o, clients] of [
      [{ ...other, startedOn: '2026-03-03' }, 'all'],
      [other, ['b']],
    ] as const)
      expect(
        compareImpact(
          { ...plan, clients: clients === 'all' ? 'all' : [...clients] },
          chasing(8, 6),
          {
            ...ctx,
            others: [o],
          },
        ).stops,
      ).not.toContain('overlap');
  });

  it('mentions a fee, January and few months beside a conclusion', () => {
    const r = compareImpact(plan, chasing(8, 6), { ...ctx, feeChanged: true, rulesChanged: true });
    expect(r.caveats).toEqual(expect.arrayContaining(['fee', 'rules', 'short']));
    expect(r.caveats).not.toContain('season');
    const later: ImpactPlan = { ...plan, startedOn: '2026-12-01', months: 1 };
    const months = new Map([
      ['2026-11', month('2026-11', spread({ sales: 32, chasing_documents: 8 }))],
      ['2027-01', month('2027-01', spread({ sales: 32, chasing_documents: 6 }))],
    ]);
    expect(compareImpact(later, months, { ...ctx, until: '2027-02' }).caveats).toContain('season');
  });

  it('counts return visits, and says mixed when time went the other way', () => {
    const visits = (n: number) => Object.fromEntries(CLIENTS.map((c) => [c, { revisits: n }]));
    const p: ImpactPlan = { ...plan, target: { metric: 'repeat_visits_per_client' } };
    const fewer = held(
      { sales: 40 },
      { sales: 40 },
      {
        before: { counts: visits(4) },
        after: { counts: visits(2) },
      },
    );
    expect(compareImpact(p, fewer, ctx)).toMatchObject({
      verdict: 'improved',
      unit: 'visits_per_client',
      before: 4,
      after: 2,
      relative: -50,
    });
    const longer = held(
      { sales: 40 },
      { sales: 60 },
      {
        before: { counts: visits(4) },
        after: { counts: visits(2) },
      },
    );
    expect(compareImpact(p, longer, ctx).verdict).toBe('mixed');
    const old = held({ sales: 40 }, { sales: 40 }, { before: { counts: undefined } });
    expect(compareImpact(p, old, ctx).stops).toEqual(['no_counts']);
  });
});

describe('new software', () => {
  const software: ImpactPlan = {
    ...plan,
    change: 'software_added',
    tools: { to: 'dext' },
    target: { job: 'documents' },
  };

  it('is judged by the whole job, never by the part it took over', () => {
    expect(targetsFor('software_added', { to: 'dext' })).toEqual([{ job: 'documents' }]);
    expect(targetsFor('software_replaced', { from: 'xero', to: 'sage' })).toEqual([{ job: 'all' }]);
    expect(targetsFor('process')).not.toHaveLength(1);
    expect(targetsFor('software_added', { to: 'dext' }, false)).toEqual([{ job: 'all' }]);
    expect(targetsFor('process', undefined, false)).toEqual([
      { metric: 'repeat_visits_per_client' },
      { job: 'all' },
    ]);
  });

  it('finds no overall reduction when 10 hours and 2 become 6 and 6', () => {
    const r = compareImpact(
      software,
      held({ purchases: 10, review: 2, sales: 28 }, { purchases: 6, review: 6, sales: 28 }),
      ctx,
    );
    expect(r).toMatchObject({ verdict: 'unchanged', stops: [] });
    expect(r.before).toBeCloseTo(12 * HOUR);
    expect(r.after).toBeCloseTo(12 * HOUR);
    const parts = Object.fromEntries(
      r.parts.map((p) => [p.activity, [p.before / HOUR, p.after / HOUR].map(Math.round)]),
    );
    expect(parts).toEqual({ purchases: [10, 6], review: [2, 6] });
    expect(outcomeBody(software, r, { mix: 'both' })).toEqual({
      v: 1,
      change: 'software_added',
      metric: 'job_minutes@1',
      mix: 'both',
      to: 'dext',
      relative: 0,
    });
  });

  it('counts time in an application that does not say what was done', () => {
    const r = compareImpact(
      software,
      held({ purchases: 10, sales: 28 }, { purchases: 4, other: 6, sales: 28 }),
      ctx,
    );
    expect(r.verdict).toBe('unchanged');
  });

  it('draws no conclusion when the work itself grew, unless its amount is given', () => {
    const more = held({ purchases: 10, sales: 28 }, { purchases: 15, sales: 42 });
    const r = compareImpact(software, more, ctx);
    expect(r).toMatchObject({ verdict: 'insufficient', stops: ['workload'], change: null });
    expect(outcomeBody(software, r, { mix: 'both' })?.why).toBe('workload');
    const rated = compareImpact({ ...software, volume: { before: 500, after: 1_000 } }, more, ctx);
    expect(rated).toMatchObject({ verdict: 'improved', stops: [] });
    expect(rated.rate?.before).toBeCloseTo(2 * HOUR);
    expect(rated.rate?.after).toBeCloseTo(1.5 * HOUR);
    expect(rated.relative).toBeCloseTo(-25);
  });
});

describe('one person’s work', () => {
  it('is never shown through a change made for some clients', () => {
    const one: ImpactPlan = { ...plan, clients: ['a'] };
    const months = chasing(8, 6);
    const r = compareImpact(one, months, ctx);
    expect(r).toMatchObject({ stops: ['few_clients'], before: null, whole: null, parts: [] });
    const all = compareImpact({ ...one, target: { job: 'all' } }, months, ctx);
    expect(all).toMatchObject({ stops: [], parts: [], unknown: null, inScope: 1 });
    expect(all.before).toBeCloseTo(8 * HOUR);
  });

  it('is shown to the person whose own it is, and for the whole practice to its owner', () => {
    const own = { contributors: 1, agreed: 1 };
    const months = held(
      { chasing_documents: 8, sales: 32 },
      { chasing_documents: 6, sales: 32 },
      {
        before: own,
        after: own,
      },
    );
    expect(compareImpact({ ...plan, clients: ['a'] }, months, ctx).stops).toEqual([]);
    for (const [k, m] of months) months.set(k, { ...m, mine: false });
    expect(compareImpact(plan, months, ctx).stops).toEqual([]);
    expect(compareImpact(plan, months, ctx).agreed).toBe(false);
    expect(compareImpact({ ...plan, clients: ['a'] }, months, ctx).stops).toEqual(['few_clients']);
  });
});

describe('what may be shared of a result', () => {
  const r = compareImpact(plan, chasing(8, 6), ctx);

  it('needs everyone’s agreement and enough clients', () => {
    for (const agreed of [2, null]) {
      const some = held(
        { chasing_documents: 8, sales: 32 },
        { chasing_documents: 6, sales: 32 },
        {
          before: { agreed },
        },
      );
      expect(outcomeBody(plan, compareImpact(plan, some, ctx), { mix: 'both' })).toBeNull();
    }
    expect(outcomeBody(plan, { ...r, inScope: 4 }, { mix: 'both' })).toBeNull();
  });

  it('counts a dismissed result as one without a use', () => {
    expect(outcomeBody(plan, r, { mix: 'both' }, true)).toMatchObject({
      relative: null,
      why: 'no_follow_up',
    });
  });

  it('is exactly what the service takes, with no client in it', () => {
    const p: ImpactPlan = {
      ...plan,
      change: 'software_replaced',
      tools: { from: 'a tool nobody listed', to: 'apron' },
      target: { job: 'documents' },
    };
    const body = outcomeBody(p, compareImpact(p, chasing(8, 6), ctx), {
      mix: 'both',
    }) as OutcomeBody;
    expect(body).not.toHaveProperty('from');
    const token = 'x'.repeat(43);
    expect(
      checkCall({
        op: 'put',
        token,
        n: 1,
        consent: 1,
        purpose: 'outcome',
        period: '2026-H2',
        body,
      }),
    ).not.toBeNull();
  });

  it('shares nothing of all the time on some clients, which is not one job', () => {
    const p: ImpactPlan = { ...plan, target: { job: 'all' } };
    expect(outcomeBody(p, compareImpact(p, chasing(8, 6), ctx), { mix: 'both' })).toBeNull();
    // Nor when that is all that could be shown of a change that has a narrower job.
    const reader: ImpactPlan = { ...p, change: 'software_added', tools: { to: 'dext' } };
    const r = compareImpact(reader, chasing(8, 6), ctx);
    expect(outcomeBody(reader, r, { mix: 'both' })).toBeNull();
    const ledger = { ...reader, tools: { to: 'xero' } };
    expect(outcomeBody(ledger, r, { mix: 'both' })).toMatchObject({ to: 'xero' });
  });

  it('knows which job belongs to a kind of change', () => {
    const shared = (change: ImpactPlan['change'], target: ImpactPlan['target'], to?: string) =>
      isSharedTarget({ change, target, ...(to ? { tools: { to } } : {}) });
    expect(shared('process', { metric: 'chasing_share' })).toBe(true);
    expect(shared('process', { job: 'documents' })).toBe(true);
    expect(shared('process', { job: 'all' })).toBe(false);
    expect(shared('software_added', { job: 'documents' }, 'dext')).toBe(true);
    expect(shared('software_added', { job: 'all' }, 'dext')).toBe(false);
    expect(shared('software_added', { job: 'all' }, 'xero')).toBe(true);
  });
});

describe('time that may only have moved', () => {
  const counted: ImpactPlan = { ...plan, volume: { before: 100, after: 100 } };

  it('is looked for beside a figure for every hundred as well', () => {
    const r = compareImpact(counted, chasing(8, 4, 40), ctx);
    expect(r).toMatchObject({ verdict: 'mixed', against: 'work' });
    expect(compareImpact(counted, chasing(8, 4, 32), ctx).verdict).toBe('improved');
    // Twice the documents and twice the other work is the same for every hundred.
    const busier = { ...plan, volume: { before: 100, after: 200 } };
    expect(compareImpact(busier, chasing(8, 8, 64), ctx).verdict).toBe('improved');
  });

  it('is not called less time on a client when it only lost its task', () => {
    const each: ImpactPlan = { ...plan, target: { metric: 'minutes_per_client' } };
    const lost = held({ sales: 40, other: 2 }, { sales: 34, other: 8 });
    const r = compareImpact(each, lost, ctx);
    expect(r).toMatchObject({ verdict: 'mixed', against: 'unnamed', stops: [] });
    expect(outcomeBody(each, r, { mix: 'both' })).toMatchObject({
      relative: null,
      why: 'coverage',
    });
    const less = held({ sales: 40, other: 2 }, { sales: 34, other: 2 });
    expect(compareImpact(each, less, ctx).verdict).toBe('improved');
  });

  it('takes a half-typed year without failing', () => {
    expect(windowsOf({ startedOn: '0026-01-05', months: 1 }).before).toEqual(['0025-12']);
  });

  it('is not seen where the other work did not change, or grew only with the work', () => {
    const fewer: ImpactPlan = { ...plan, volume: { before: 200, after: 100 } };
    expect(compareImpact(fewer, chasing(20, 8, 32), ctx).verdict).not.toBe('mixed');
    const each: ImpactPlan = {
      ...plan,
      target: { metric: 'minutes_per_client' },
      volume: { before: 1000, after: 800 },
    };
    const r = compareImpact(each, held({ sales: 100, other: 2 }, { sales: 60, other: 2 }), ctx);
    expect(r).toMatchObject({ verdict: 'improved' });
    expect(outcomeBody(each, r, { mix: 'both' })?.why).toBeUndefined();
  });

  it('is measured against the size of the change, not the size of the other work', () => {
    expect(compareImpact(plan, chasing(8, 6, 34), ctx)).toMatchObject({
      verdict: 'mixed',
      against: 'work',
    });
    const each: ImpactPlan = { ...plan, target: { metric: 'minutes_per_client' } };
    const large = held({ sales: 100, other: 1 }, { sales: 80, other: 1.6 });
    const r = compareImpact(each, large, ctx);
    expect(r.verdict).toBe('improved');
    expect(outcomeBody(each, r, { mix: 'both' })).toMatchObject({ relative: -20 });
  });

  it('is not shared as a reduction when it only lost its task', () => {
    const bank: ImpactPlan = { ...plan, target: { metric: 'reconciliation_share' } };
    const moved = compareImpact(
      bank,
      held(
        { bank_reconciliation: 20, other: 2, sales: 78 },
        { bank_reconciliation: 14, other: 8, sales: 78 },
      ),
      ctx,
    );
    expect(moved).toMatchObject({ verdict: 'mixed', against: 'unnamed' });
    expect(outcomeBody(bank, moved, { mix: 'both' })).toMatchObject({ why: 'coverage' });

    const each: ImpactPlan = { ...plan, target: { metric: 'minutes_per_client' } };
    const small = (sales: number, other: number) =>
      compareImpact(each, held({ sales: 40, other: 2 }, { sales, other }), ctx);
    expect(small(36.4, 5.6).verdict).toBe('unchanged');
    expect(outcomeBody(each, small(36.4, 5.6), { mix: 'both' })).toMatchObject({ why: 'coverage' });
    // Nothing changed is still a result.
    expect(outcomeBody(each, small(39.6, 2.6), { mix: 'both' })).toMatchObject({ relative: 0 });
  });

  it('looks at return visits whether or not the work was counted', () => {
    const visits = (revisits: number) => ({
      counts: Object.fromEntries(CLIENTS.map((c) => [c, { revisits }])),
    });
    const months = held({ sales: 40 }, { sales: 30 }, { before: visits(2), after: visits(4) });
    const each: ImpactPlan = { ...plan, target: { metric: 'minutes_per_client' } };
    const same = { ...each, volume: { before: 100, after: 100 } };
    expect(compareImpact(same, months, ctx)).toMatchObject({ verdict: 'mixed', against: 'visits' });
    // Twice the work with twice the visits is the same number for each.
    const twice = { ...each, volume: { before: 100, after: 200 } };
    expect(compareImpact(twice, months, ctx).verdict).toBe('improved');
  });
});
