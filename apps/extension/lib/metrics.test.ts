import 'fake-indexeddb/auto';
import { emptyMonth, METRICS, type MonthInput, type PracticeMonth } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { addFact, DB_NAME, openMirrorDB } from './db.ts';
import {
  explain,
  joinedClients,
  markedMonths,
  measuredText,
  metricText,
  practiceHistory,
  practiceTraits,
  setMarked,
  setPracticeTraits,
  wholeTraits,
} from './metrics.ts';
import { linkClients } from './plan-entries.ts';

const HOUR = 3_600_000;
const NOW = Date.UTC(2027, 0, 12, 12);
let n = 0;

const month = (key: string, clients: PracticeMonth['clients']): PracticeMonth => ({
  ...emptyMonth(key),
  clients,
  counts: { 'xero.A': { revisits: 2 }, 'xero.B': { revisits: 1 } },
  contributors: 3,
});

async function withPractice(member: object = {}) {
  const db = await openMirrorDB(`${DB_NAME}-metrics-${++n}`);
  await db.put(
    'meta',
    { id: 'p', key: 'k', salt: 's', role: 'owner', joinedAt: Date.UTC(2026, 9, 10), ...member },
    'practice',
  );
  await db.put('meta', { a: 'xero.A', b: 'xero.B' }, 'practiceOrgs');
  await db.put('meta', { at: NOW, ok: true }, 'practiceSync');
  const clients = { 'xero.A': { sales: 2 * HOUR }, 'xero.B': { sales: HOUR, payroll: HOUR } };
  const months = ['2026-10', '2026-11', '2026-12', '2027-01'];
  await db.put(
    'meta',
    Object.fromEntries(months.map((k) => [k, month(k, clients)])),
    'practiceView',
  );
  await db.put('meta', { '2026-12': { counted: true } }, 'practiceAdded');
  return db;
}
const kept = async (db: Awaited<ReturnType<typeof withPractice>>, now = NOW) =>
  (await practiceHistory(db, now))?.months.map((m) => m.month);

describe('the months a practice holds', () => {
  it('leaves out the month still running and the one the practice started in', async () => {
    const db = await withPractice();
    expect(await kept(db)).toEqual(['2026-11', '2026-12']);
    const history = await practiceHistory(db, NOW);
    expect(history?.until).toBe('2027-01');
    expect(history?.months.map((m) => m.mine)).toEqual([false, true]);
    expect(history?.months[0]).toMatchObject({ agreed: null, marked: null, contributors: 3 });
  });

  it('does not call a month whole until the total was read after it ended', async () => {
    const db = await withPractice();
    await db.put('meta', { at: Date.UTC(2026, 11, 20), ok: false }, 'practiceSync');
    expect(await kept(db)).toEqual(['2026-11']);
  });

  it('goes by the last time every month was read, not by a later turn that failed', async () => {
    const db = await withPractice();
    await db.put('meta', { at: NOW, ok: false, okAt: Date.UTC(2026, 11, 20) }, 'practiceSync');
    expect(await kept(db)).toEqual(['2026-11']);
  });

  it('leaves out a month last read before it ended, though a later one was read since', async () => {
    const db = await withPractice();
    const view = (await db.get('meta', 'practiceView')) as Record<string, PracticeMonth>;
    const read = (readAt: number) =>
      db.put('meta', { ...view, '2026-11': { ...view['2026-11'], readAt } }, 'practiceView');
    await read(Date.UTC(2026, 10, 20));
    expect(await kept(db)).toEqual(['2026-12']);
    await read(Date.UTC(2026, 11, 2));
    expect(await kept(db)).toEqual(['2026-11', '2026-12']);
  });

  it('counts the waits confirmed here in a month that is all this Mirror’s', async () => {
    const db = await withPractice();
    await linkClients(db, 'a', 'b', 'one');
    const clients = { 'xero.A': { sales: 2 * HOUR }, 'xero.B': { sales: HOUR } };
    const alone = (key: string) => ({ ...month(key, clients), contributors: 1 });
    const view = { '2026-11': alone('2026-11'), '2026-12': alone('2026-12') };
    await db.put('meta', view, 'practiceView');
    const delays = async () =>
      (await practiceHistory(db, NOW))?.months.map((m) =>
        METRICS.confirmed_delays_per_client.measure(m),
      );
    // November has one Mirror's time in it, and not this one's.
    expect(await delays()).toEqual([
      { ok: false, why: 'waits_not_added' },
      { ok: false, why: 'none_confirmed' },
    ]);
    const wait = (orgKey: string, end: number) =>
      addFact(db, {
        kind: 'wait',
        ts: NOW,
        orgKey,
        workflow: 'sales',
        start: end - 5 * 24 * HOUR,
        end,
      });
    await wait('a', Date.UTC(2026, 11, 2, 10));
    await wait('b', Date.UTC(2026, 11, 20, 10));
    // Another month, and a client that is not in the practice.
    await wait('a', Date.UTC(2027, 0, 4, 10));
    await wait('z', Date.UTC(2026, 11, 20, 10));
    expect((await delays())?.[1]).toMatchObject({ ok: true, numerator: 2, denominator: 1 });
    // With a colleague's time in it, the waits confirmed here are only some of them.
    await db.put('meta', { '2026-12': { ...view['2026-12'], contributors: 2 } }, 'practiceView');
    expect(await delays()).toEqual([{ ok: false, why: 'waits_not_added' }]);
  });

  it('leaves out months that may be short of colleagues’ time after a new code', async () => {
    const db = await withPractice({ renewedAt: Date.UTC(2027, 0, 5) });
    expect(await kept(db)).toEqual(['2026-11']);
  });

  it('gives nothing to a member', async () => {
    expect(await practiceHistory(await withPractice({ role: 'member' }), NOW)).toBeNull();
  });

  it('adds linked entries up as one client', async () => {
    const db = await withPractice();
    await linkClients(db, 'a', 'b', 'one');
    const joined = await joinedClients(db);
    expect(new Set(joined.values()).size).toBe(1);
    const m = (await practiceHistory(db, NOW))?.months.at(-1);
    expect(Object.values(m?.clients ?? {})).toEqual([{ sales: 3 * HOUR, payroll: HOUR }]);
    expect(Object.values(m?.counts ?? {})).toEqual([{ revisits: 3 }]);
  });

  it('keeps what the owner says about a month, and lets it be taken back', async () => {
    const db = await withPractice();
    await setMarked(db, '2026-11', 'all');
    await setMarked(db, '2026-12', 'some');
    expect((await practiceHistory(db, NOW))?.months.map((m) => m.marked)).toEqual(['all', 'some']);
    await setMarked(db, '2026-12', null);
    expect(await markedMonths(db)).toEqual({ '2026-11': 'all' });
  });

  it('has no group until the kind and size of practice are both known', async () => {
    const db = await withPractice();
    expect(await practiceTraits(db)).toBeNull();
    await setPracticeTraits(db, { mix: 'both' });
    expect(wholeTraits(await practiceTraits(db))).toBeNull();
    await setPracticeTraits(db, { mix: 'both', size: '2-5' });
    expect(wholeTraits(await practiceTraits(db))).toEqual({ mix: 'both', size: '2-5' });
  });
});

describe('how a figure is explained', () => {
  const input: MonthInput = {
    month: '2026-11',
    complete: true,
    clients: {
      'xero.A': { chasing_documents: 6 * HOUR, sales: 14 * HOUR },
      'xero.B': { sales: 20 * HOUR, other: 2 * HOUR },
    },
    counts: {},
    contributors: 3,
    mine: true,
    agreed: null,
    marked: 'all',
  };

  it('gives the sum itself, what it covers and what was left out', () => {
    const text = explain(METRICS.chasing_share, input).join(' ');
    expect(text).toContain('6h 00m');
    expect(text).toContain('40h 00m');
    expect(text).toContain('= 15%');
    expect(text).toContain('2 clients');
    expect(text).toContain('from 3 Mirrors');
    expect(text).toContain('2h 00m with no known task');
    expect(text).toContain('Missing:');
  });

  it('gives the same explanation however few Mirrors there are', () => {
    for (const few of [
      { contributors: 2, mine: true },
      { contributors: 1, mine: false },
    ]) {
      const text = explain(METRICS.chasing_share, { ...input, ...few }).join(' ');
      expect(text).toContain('= 15%');
      expect(text).toContain('2h 00m with no known task');
    }
  });

  it('says why there is no figure instead of giving nought', () => {
    const unasked = { ...input, marked: null };
    const r = METRICS.chasing_share.measure(unasked);
    expect(measuredText(METRICS.chasing_share, r)).not.toBe('0%');
    expect(explain(METRICS.chasing_share, unasked)[0]).toContain('cannot see chasing by itself');
    expect(measuredText(METRICS.minutes_per_100_transactions, null)).toBe('Not known');
    expect(explain(METRICS.minutes_per_100_transactions, input)[0]).toContain('does not guess');
  });

  it('writes each unit out', () => {
    expect(metricText('percent', 15)).toBe('15%');
    expect(metricText('count', 2.5)).toBe('2.5');
    expect(metricText('minutes', 90)).toBe('1h 30m');
    expect(metricText('pence', 5_750)).toBe('£57.50');
  });
});
