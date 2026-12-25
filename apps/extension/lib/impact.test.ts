import 'fake-indexeddb/auto';
import {
  type ClientTotals,
  emptyMonth,
  type ImpactPlan,
  type ImpactResult,
  type Observation,
  type PracticeMonth,
  type ProviderId,
  readyOn,
  targetsFor,
} from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { stretch } from '../../../e2e/example-data.mjs';
import { DB_NAME, ensureClient, type MirrorDB, openMirrorDB, setFee } from './db.ts';
import {
  appTime,
  CAVEAT_TEXT,
  changeMeasure,
  finishedOutcomes,
  followUp,
  impactLine,
  measurements,
  STOP_TEXT,
  startMeasure,
  targetCalled,
  targetLabel,
} from './impact.ts';
import { put } from './insights.ts';
import { practiceHistory, setMarked } from './metrics.ts';
import { linkClients } from './plan-entries.ts';
import { type ReviewAction, reviewActions, saveAction } from './review.ts';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const ALL = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
/** Every month up to November is over and added up. */
const NOW = Date.UTC(2026, 11, 10, 12);
let n = 0;

/** Six clients: `chasing` hours over all of them, beside 60 hours of other work. */
const work = (chasing: number, other = 60): ClientTotals =>
  Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((i) => [
      `xero.${i}`,
      { chasing_documents: (chasing * HOUR) / 6, sales: (other * HOUR) / 6 },
    ]),
  );
const total = (key: string, clients: ClientTotals, agreed = 3): PracticeMonth => ({
  ...emptyMonth(key),
  clients,
  counts: Object.fromEntries(Object.keys(clients).map((c) => [c, { revisits: 2 }])),
  contributors: 3,
  agreed,
});

const setView = (db: MirrorDB, hours: Record<string, number>, agreed = 3) =>
  db.put(
    'meta',
    Object.fromEntries(Object.entries(hours).map(([k, h]) => [k, total(k, work(h), agreed)])),
    'practiceView',
  );

/** The change came on 1 August, with 8 hours a month of chasing before it and 6 after. */
async function withPractice(after = 6) {
  const db = await openMirrorDB(`${DB_NAME}-impact-${++n}`);
  await db.put('meta', { id: 'p', key: 'k', salt: 's', role: 'owner', joinedAt: 0 }, 'practice');
  await db.put('meta', { a: 'xero.1', b: 'xero.2' }, 'practiceOrgs');
  await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
  await setView(db, Object.fromEntries(ALL.map((m) => [m, m < '2026-08' ? 8 : after])));
  for (const m of ALL) await setMarked(db, m, 'all');
  return db;
}

const plan: ImpactPlan = {
  change: 'process',
  startedOn: '2026-08-01',
  clients: 'all',
  target: { metric: 'chasing_share' },
  months: 3,
};
const action = (id: string, decision = 'Ask for paperwork on a set day'): ReviewAction => ({
  id,
  client: '',
  decision,
  owner: 'Sam',
  due: '',
  status: 'open',
  created: 1,
});

async function start(db: MirrorDB, p: ImpactPlan = plan, id = 'one', now = NOW) {
  await saveAction(db, action(id));
  await startMeasure(db, id, { ...p, reviewOn: readyOn(p) }, now);
}
const look = async (db: MirrorDB, now = NOW) => {
  const history = await practiceHistory(db, now);
  if (!history) throw new Error('expected a practice');
  return measurements(db, history, now);
};

describe('measuring a change', () => {
  it('compares the same length before and after, leaving out the month it began', async () => {
    const db = await withPractice();
    await start(db);
    const [m] = await look(db);
    expect(m?.result).toMatchObject({
      verdict: 'improved',
      before: 8 * HOUR,
      after: 6 * HOUR,
      relative: -25,
      months: { left: ['2026-08'], before: ALL.slice(0, 3), after: ALL.slice(4) },
    });
    expect(impactLine(plan, m?.result as never)).toBe(
      '2h 00m less, 25% lower: 8h 00m a month before and 6h 00m after.',
    );
  });

  it('still knows a practice of one’s months are its own after a new code', async () => {
    const db = await withPractice();
    const alone = (m: string) => ({ ...total(m, work(m < '2026-08' ? 8 : 6), 1), contributors: 1 });
    await db.put('meta', Object.fromEntries(ALL.map((m) => [m, alone(m)])), 'practiceView');
    const counted = Object.fromEntries(ALL.map((m) => [m, { clients: {}, counted: true }]));
    await db.put('meta', counted, 'practiceAdded');
    await start(db);
    expect((await look(db))[0]?.result.verdict).toBe('improved');
    await db.delete('meta', 'practiceAdded');
    const [m] = await look(db);
    expect(m?.result.verdict).toBe('improved');
    expect(m?.action.measure.baseline.months.every((x) => x.mine)).toBe(true);
  });

  it('is not part of the action being done, and stopping leaves the action', async () => {
    const db = await withPractice();
    await start(db);
    expect((await reviewActions(db))[0]).toMatchObject({ status: 'open', decision: /paperwork/ });
    await changeMeasure(db, 'one', () => null);
    expect(await reviewActions(db)).toEqual([action('one')]);
    expect(await look(db)).toEqual([]);
  });

  it('gives no result where a month was never held, instead of counting it as nought', async () => {
    const db = await withPractice();
    await setView(db, Object.fromEntries(ALL.slice(1).map((m) => [m, m < '2026-08' ? 8 : 6])));
    await start(db);
    const [m] = await look(db);
    expect(m?.result).toMatchObject({ verdict: 'insufficient', change: null, relative: null });
    expect(m?.result.stops).toContain('before_missing');
    expect(m?.action.measure.first).toBeUndefined();
  });

  it('still compares once the months before are no longer in the total', async () => {
    const db = await withPractice();
    // Started in August, when only the months before were over.
    await db.put('meta', { at: Date.UTC(2026, 7, 5), ok: true }, 'practiceSync');
    await start(db, plan, 'one', Date.UTC(2026, 7, 5));
    expect((await reviewActions(db))[0]?.measure?.baseline.months).toHaveLength(3);
    await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
    await setView(db, Object.fromEntries(ALL.slice(3).map((m) => [m, 6])));
    expect((await look(db))[0]?.result).toMatchObject({ verdict: 'improved', relative: -25 });
  });

  it('adds a month before the change that was not over when measuring started', async () => {
    const db = await withPractice();
    const early = Date.UTC(2026, 6, 20);
    await db.put('meta', { at: early, ok: true }, 'practiceSync');
    await start(db, plan, 'one', early);
    expect((await reviewActions(db))[0]?.measure?.baseline.months).toHaveLength(2);
    await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
    await look(db);
    expect((await reviewActions(db))[0]?.measure?.baseline.months.map((m) => m.month)).toEqual(
      ALL.slice(0, 3),
    );
  });

  it('keeps a correction to a month before the change once that month has gone', async () => {
    const db = await withPractice();
    const early = Date.UTC(2026, 7, 5);
    await db.put('meta', { at: early, ok: true }, 'practiceSync');
    await start(db, plan, 'one', early);
    // A colleague's time for July came in after measuring started.
    await setView(db, { '2026-05': 8, '2026-06': 8, '2026-07': 14 });
    await look(db, early + DAY);
    await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
    await setView(db, Object.fromEntries(ALL.slice(3).map((m) => [m, 6])));
    expect((await look(db))[0]?.result).toMatchObject({
      verdict: 'improved',
      before: 10 * HOUR,
      after: 6 * HOUR,
    });
  });

  it('counts an entry linked after the months before have gone on both sides', async () => {
    const db = await withPractice();
    const early = Date.UTC(2026, 7, 5);
    await db.put('meta', { at: early, ok: true }, 'practiceSync');
    await start(db, { ...plan, clients: ['xero.1'], target: { job: 'all' } }, 'one', early);
    await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
    await setView(db, Object.fromEntries(ALL.slice(3).map((m) => [m, 6])));
    await linkClients(db, 'a', 'b', 'one');
    // Two of the six clients, with 68 hours between all six before and 66 after.
    const [m] = await look(db);
    expect(m?.result).toMatchObject({ verdict: 'unchanged', stops: [], clients: 1 });
    expect(m?.result.before).toBeCloseTo((68 / 3) * HOUR);
    expect(m?.result.after).toBeCloseTo(22 * HOUR);
  });

  it('waits for colleagues’ last days before it keeps a first result', async () => {
    const db = await withPractice();
    const first = Date.UTC(2026, 11, 1, 12);
    await db.put('meta', { at: first, ok: true }, 'practiceSync');
    await start(db, plan, 'one', first);
    const [m] = await look(db, first);
    expect(m?.result.verdict).toBe('improved');
    expect(m?.action.measure.first).toBeUndefined();
    await look(db, first + DAY);
    expect((await reviewActions(db))[0]?.measure?.first?.at).toBe(first + DAY);
  });

  it('keeps the first result beside a later one, and the later one when months go', async () => {
    const db = await withPractice();
    await start(db);
    expect((await look(db))[0]?.first).toBeNull();
    // Time in the months after was corrected.
    await setView(db, Object.fromEntries(ALL.map((m) => [m, m < '2026-08' ? 8 : 9])));
    const [again] = await look(db);
    expect(again?.result).toMatchObject({ verdict: 'worse', after: 9 * HOUR });
    expect(again?.first?.result).toMatchObject({ verdict: 'improved', after: 6 * HOUR });
    // Later still, the months after have gone from the total too.
    await setView(db, { '2027-03': 6 });
    const later = Date.UTC(2027, 3, 10);
    await db.put('meta', { at: later, ok: true }, 'practiceSync');
    expect((await look(db, later))[0]).toMatchObject({
      kept: false,
      result: { verdict: 'worse', after: 9 * HOUR },
      first: { result: { verdict: 'improved', after: 6 * HOUR } },
    });
    // What the owner says afterwards still counts.
    await changeMeasure(db, 'one', (m) => ({ ...m, volume: { before: 100, after: 200 } }));
    expect((await look(db, later))[0]?.result).toMatchObject({
      verdict: 'improved',
      rate: { before: 8 * HOUR, after: 4.5 * HOUR },
    });
  });

  it('keeps the first result of visits beside a corrected one', async () => {
    const db = await withPractice();
    const visits = async (after: number) => {
      const view = (await db.get('meta', 'practiceView')) as Record<string, PracticeMonth>;
      const set = Object.fromEntries(
        Object.entries(view).map(([k, m]) => [
          k,
          {
            ...m,
            counts: Object.fromEntries(
              Object.keys(m.clients).map((c) => [c, { revisits: k < '2026-08' ? 4 : after }]),
            ),
          },
        ]),
      );
      await db.put('meta', set, 'practiceView');
    };
    await visits(2);
    await start(db, { ...plan, target: { metric: 'repeat_visits_per_client' } });
    await look(db);
    await visits(1);
    const [m] = await look(db);
    expect([m?.first?.result.after, m?.result.after]).toEqual([2, 1]);
  });

  it('falls back to the first result for a record without the months after', async () => {
    const db = await withPractice();
    await start(db);
    await look(db);
    await changeMeasure(db, 'one', ({ after: _, ...m }) => m);
    await setView(db, { '2027-03': 6 });
    const later = Date.UTC(2027, 3, 10);
    await db.put('meta', { at: later, ok: true }, 'practiceSync');
    expect((await look(db, later))[0]).toMatchObject({ kept: true, result: { relative: -25 } });
  });

  it('draws no conclusion for two changes in the same months', async () => {
    const db = await withPractice();
    await start(db);
    await start(db, { ...plan, startedOn: '2026-09-10', months: 1 }, 'two');
    for (const m of await look(db)) expect(m.result.stops).toContain('overlap');
  });

  it('notes a fee that changed for one of the clients', async () => {
    const db = await withPractice();
    await ensureClient(db, 'a', 1);
    await setFee(db, 'a', 10_000, '2026-05');
    await start(db);
    expect((await look(db))[0]?.result.caveats).not.toContain('fee');
    await setFee(db, 'a', 20_000, '2026-09');
    expect((await look(db))[0]?.result.caveats).toContain('fee');
  });
});

describe('the reminder to look at a result', () => {
  it('comes once there is a result, goes with an answer, and is one at a time', async () => {
    const db = await withPractice();
    await start(db);
    const item = await followUp(db, {}, NOW);
    expect(item).toMatchObject({ id: 'measured|one', kind: 'measured' });
    expect((await followUp(db, {}, NOW))?.id).toBe(item?.id);
    await changeMeasure(db, 'one', (m) => ({ ...m, owner: 'agreed' }));
    expect(await followUp(db, {}, NOW)).toBeNull();
  });

  it('can be put away for good, or until later, like any other', async () => {
    const db = await withPractice();
    await start(db);
    const item = await followUp(db, {}, NOW);
    if (!item) throw new Error('expected one');
    expect(await followUp(db, put({}, item, NOW, true), NOW + 300 * DAY)).toBeNull();
    expect(await followUp(db, put({}, item, NOW, false), NOW)).toBeNull();
    await changeMeasure(db, 'one', (m) => ({ ...m, owner: { later: NOW + 30 * DAY } }));
    expect(await followUp(db, {}, NOW)).toBeNull();
    expect(await followUp(db, {}, NOW + 31 * DAY)).not.toBeNull();
  });

  it('does not come before the day chosen, or where nothing can be concluded', async () => {
    const db = await withPractice();
    await saveAction(db, action('one'));
    await startMeasure(db, 'one', { ...plan, reviewOn: '2027-02-01' }, NOW);
    expect(await followUp(db, {}, NOW)).toBeNull();
    const other = await withPractice();
    await setMarked(other, '2026-09', 'none');
    await start(other);
    expect(await followUp(other, {}, NOW)).toBeNull();
  });
});

describe('what may be shared of a finished change', () => {
  const traits = { mix: 'both' as const };

  it('has the kind of change and a rounded result, and nothing about whose it was', async () => {
    const db = await withPractice();
    await start(db);
    const [body, ...rest] = await finishedOutcomes(db, '2026-H2', 0, traits, NOW);
    expect(rest).toEqual([]);
    expect(body).toMatchObject({ change: 'process', mix: 'both', relative: -25 });
    expect(JSON.stringify(body)).not.toMatch(/xero\.|paperwork|Sam|2026|3600000/);
  });

  it('includes worse results as they are', async () => {
    const db = await withPractice(12);
    await start(db);
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toMatchObject([{ relative: 50 }]);
  });

  it('gives nothing for another half-year, or a change from before the owner agreed', async () => {
    const db = await withPractice();
    await start(db);
    expect(await finishedOutcomes(db, '2026-H1', 0, traits, NOW)).toEqual([]);
    expect(await finishedOutcomes(db, '2026-H2', NOW + 1, traits, NOW)).toEqual([]);
    // The months before the change began in May, so agreeing in June or July is too late for it.
    expect(await finishedOutcomes(db, '2026-H2', Date.UTC(2026, 5, 1), traits, NOW)).toEqual([]);
    expect(await finishedOutcomes(db, '2026-H2', Date.UTC(2026, 3, 1), traits, NOW)).toHaveLength(
      1,
    );
  });

  it('gives nothing unless everyone in the total agreed', async () => {
    const db = await withPractice();
    await setView(db, Object.fromEntries(ALL.map((m) => [m, m < '2026-08' ? 8 : 6])), 2);
    await start(db);
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toEqual([]);
  });

  it('hears a no given under a new code, though the month has left the history', async () => {
    const db = await withPractice();
    await start(db);
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toHaveLength(1);
    const member = (await db.get('meta', 'practice')) as object;
    await db.put('meta', { ...member, renewedAt: NOW }, 'practice');
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toHaveLength(1);
    await setView(db, Object.fromEntries(ALL.map((m) => [m, m < '2026-08' ? 8 : 6])), 2);
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toEqual([]);
  });

  it('counts a result the owner dismissed as one with no usable result', async () => {
    const db = await withPractice();
    await start(db);
    await changeMeasure(db, 'one', (m) => ({ ...m, owner: 'dismissed' }));
    expect(await finishedOutcomes(db, '2026-H2', 0, traits, NOW)).toMatchObject([
      { relative: null, why: 'no_follow_up' },
    ]);
  });
});

describe('time by application', () => {
  it('adds up this computer’s own time on the change’s clients, on each side', async () => {
    const db = await withPractice();
    const sitting = async (at: number, mins: number, orgKey: string, provider: string) => {
      for (const o of stretch(at, mins, orgKey, 'purchases') as Observation[])
        await db.add(
          'observations',
          o.kind === 'context' ? { ...o, provider: provider as ProviderId } : o,
        );
    };
    await sitting(Date.UTC(2026, 6, 6, 10), 90, 'a', 'xero');
    // Another client, and the month left out, are not part of it.
    await sitting(Date.UTC(2026, 6, 7, 10), 60, 'b', 'xero');
    await sitting(Date.UTC(2026, 7, 6, 10), 60, 'a', 'xero');
    await sitting(Date.UTC(2026, 8, 7, 10), 30, 'a', 'dext');
    await start(db, {
      ...plan,
      change: 'software_replaced',
      tools: { from: 'xero', to: 'dext' },
      clients: ['xero.1'],
      target: { job: 'all' },
    });
    const measure = (await reviewActions(db))[0]?.measure;
    if (!measure) throw new Error('expected one');
    const MIN = 60_000;
    expect(await appTime(db, measure, 'Europe/London')).toMatchObject([
      { provider: 'xero', before: 30 * MIN, after: 0 },
      { provider: 'dext', before: 0, after: 10 * MIN },
    ]);
  });
});

describe('the words for a result', () => {
  it('never say why a figure moved, or that anything was gained', async () => {
    const lines: string[] = [...Object.values(STOP_TEXT), ...Object.values(CAVEAT_TEXT)];
    for (const after of [4, 6, 8, 9, 14]) {
      const db = await withPractice(after);
      for (const target of [plan.target, { job: 'documents' }, { job: 'all' }] as const) {
        const p = { ...plan, target };
        await start(db, p);
        const [m] = await look(db);
        if (m) lines.push(impactLine(p, m.result), targetLabel(target));
      }
    }
    for (const line of lines)
      expect(line).not.toMatch(/\b(saved?|savings?|because of|extra revenue|thanks to|caused)\b/i);
    expect(lines.some((l) => l.startsWith('No overall reduction'))).toBe(true);
  });

  it('do not deny a small reduction that the figures show', async () => {
    const db = await withPractice();
    await start(db);
    const [m] = await look(db);
    if (!m) throw new Error('expected one');
    const small: ImpactResult = {
      ...m.result,
      verdict: 'unchanged',
      before: 100 * HOUR,
      after: 91 * HOUR,
    };
    const whole: ImpactPlan = { ...plan, target: { job: 'all' } };
    expect(impactLine(whole, small)).toBe(
      'About the same: 100h 00m a month before and 91h 00m after.',
    );
    expect(impactLine(whole, { ...small, after: 105 * HOUR })).toMatch(/^No overall reduction/);
  });

  it('name the figure that is measured, also when the choice gets shorter', () => {
    const all = targetLabel({ job: 'all' });
    expect(targetCalled(targetsFor('process'), all)).toEqual({ job: 'all' });
    const fewer = targetsFor('process', undefined, false);
    expect(targetCalled(fewer, all)).toEqual({ job: 'all' });
    expect(targetCalled(fewer, targetLabel({ job: 'documents' }))).toEqual(fewer[0]);
    expect(targetCalled(fewer, '')).toEqual(fewer[0]);
  });
});
