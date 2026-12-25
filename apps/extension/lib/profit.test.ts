import 'fake-indexeddb/auto';
import { cellsIn, type Fact, figures, type Observation, type Selection } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { A, B, example, stretch } from '../../../e2e/example-data.mjs';
import {
  addFact,
  allFacts,
  DB_NAME,
  datedFees,
  ensureClient,
  feesIn,
  openMirrorDB,
  setFee,
  setFeeSplit,
  setLabourPence,
  withdraw,
} from './db.ts';
import { fromHash, profitCsv, START, shownRows, toHash } from './explore.ts';
import { insightsIn, put, toShow, whatIfText } from './insights.ts';
import { linkClients, planEntries } from './plan-entries.ts';
import { figuresIn, loadProfit, MIN_CLIENTS, rowsIn, withheld } from './profit.ts';
import { buildReport, reportCsv } from './report.ts';

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 18, 12).getTime();
const NOV = new Date(2026, 10, 1).getTime();
let n = 0;

async function withExample() {
  const db = await openMirrorDB(`${DB_NAME}-profit-${++n}`);
  const e = example(NOW);
  for (const o of e.observations) await db.add('observations', o);
  for (const f of e.facts) await db.add('facts', f as Fact);
  for (const c of e.clients) await db.put('clients', c);
  for (const f of e.fees) await db.put('fees', f);
  for (const [k, v] of Object.entries(e.meta)) await db.put('meta', v, k);
  return db;
}
const load = async (db: Awaited<ReturnType<typeof withExample>>, options = {}) => {
  const m = await loadProfit(db, NOV, NOW, options);
  if (!m) throw new Error('expected a month');
  return m;
};
const contribution = (m: Awaited<ReturnType<typeof load>>, where: Selection) =>
  figuresIn(m, where)?.contributionPence;

describe('a month from recorded time', () => {
  it('gives the worked example from every side', async () => {
    const m = await load(await withExample());
    expect(m).toMatchObject({ title: 'November 2026', partial: false });
    expect(figuresIn(m, { client: A, service: 'bookkeeping' })).toMatchObject({
      ms: 11 * HOUR,
      contributionPence: -15_000,
      margin: -0.375,
    });
    expect(contribution(m, { client: A })).toBe(27_000);
    expect(contribution(m, { service: 'bookkeeping' })).toBe(15_000);
    expect(figuresIn(m, {})).toMatchObject({ contributionPence: 57_000, margin: 0.35625 });
    expect(figuresIn(m, { client: A, activity: 'chasing_documents' })?.ms).toBe(3 * HOUR);
    expect(m.evidence).toMatchObject({ splitMs: 3 * HOUR, measuredMs: 1056 * 60_000 });
  });

  it('agrees with the report and its file', async () => {
    const db = await withExample();
    const m = await load(db);
    const report = await buildReport(db, NOV, NOW);
    for (const c of report.clients) {
      const f = figuresIn(m, { client: c.orgKey });
      expect([c.ms, c.economics.labourPence, c.economics.feeLessLabourPence]).toEqual([
        f?.ms,
        f?.labourPence,
        f?.contributionPence,
      ]);
    }
    expect(reportCsv(report)).toContain('270.00');
    const csv = profitCsv(m, false);
    expect(csv).toContain('Client 001,Bookkeeping,11.00,550.00,400.00,-150.00,-37.5,');
    expect(csv).toContain('Total,All services,20.60,1030.00,1600.00,570.00,35.6,');
    expect(csv).not.toContain('Client A');
  });

  it('keeps the package figures when the split is withdrawn', async () => {
    const db = await withExample();
    await withdraw(db, [`split-${A}`]);
    const m = await load(db);
    expect(contribution(m, { client: A })).toBe(27_000);
    expect(contribution(m, { client: A, service: 'bookkeeping' })).toBeNull();
    expect(contribution(m, { service: 'bookkeeping' })).toBeNull();
    const split = insightsIn(m, null).find((i) => i.kind === 'split');
    expect(split?.title).toBe('Client A’s bookkeeping needs £550 of the £1,000 fee');
  });

  it('leaves earlier months alone when a fee, cost or split changes', async () => {
    const db = await withExample();
    await setFee(db, A, 200_000, '2026-12');
    await setLabourPence(db, 9_000, '2026-12');
    await setFeeSplit(db, A, null, '2026-12');
    const nov = await load(db);
    expect(contribution(nov, { client: A, service: 'bookkeeping' })).toBe(-15_000);
    const dec = await loadProfit(db, NOW, NOW);
    expect(dec?.profit.input.ratePence).toBe(9_000);
    expect((await datedFees(db, '2026-12', NOW)).get(A)?.pence).toBe(200_000);
    expect(dec?.partial).toBe(true);
    expect(dec?.profit.input.clients.find((c) => c.client === A)?.usedPence).toBe(
      Math.round((200_000 * 18) / 31),
    );
  });

  it('reads fees kept before months were noted, and says they are assumed', async () => {
    const db = await withExample();
    await db.put('fees', { orgKey: A, feePence: 100_000 });
    await db.delete('meta', 'labourSet');
    const m = await load(db);
    expect(contribution(m, { client: A })).toBe(27_000);
    expect(m.rateAssumed).toBe(true);
    expect(m.profit.input.clients.find((c) => c.client === A)?.assumed).toBe(true);
  });

  it('compares the same days of a month still running', async () => {
    const db = await withExample();
    const at = new Date(2026, 11, 3, 12).getTime();
    const past = await loadProfit(db, at, at, { back: 1, sameDaysAs: at });
    expect(past).toMatchObject({ partial: true, range: '1–3 Nov', monthKey: '2026-11' });
    expect(past?.to).toBe(new Date(2026, 10, 3, 12).getTime());
    expect(past?.profit.input.clients.find((c) => c.client === B)?.usedPence).toBe(6_000);
  });

  it('counts a client in two applications once linked, and undoes it', async () => {
    const db = await withExample();
    await ensureClient(db, 'sage.other', NOW);
    await setFee(db, 'sage.other', 100_000, '2026-11');
    const day = new Date(2026, 10, 12, 9).getTime();
    for (const o of stretch(day, 60, 'sage.other', 'payroll'))
      await db.add('observations', o as Observation);
    const apart = await load(db);
    await addFact(db, { kind: 'link', id: 'link-1', ts: 1, orgKey: 'sage.other', to: A });
    const m = await load(db);
    // One fee, not two, and no margin until the person says the other entry is only theirs too.
    expect(figuresIn(m, { client: A })).toMatchObject({ ms: 15.6 * HOUR, feePence: 100_000 });
    expect(contribution(m, { client: A })).toBeNull();
    expect(figures(m.profit).ms).toBe(figures(apart.profit).ms);
    expect(m.names.has('sage.other')).toBe(false);
    await withdraw(db, ['link-1']);
    expect(contribution(await load(db), { client: A })).toBe(27_000);
  });

  describe('two fees added together', () => {
    const S = 'sage.other';
    const fees = async (db: Awaited<ReturnType<typeof withExample>>, month: string) => {
      const at = new Date(`${month}-15T12:00`).getTime();
      const m = await loadProfit(db, at, NOW);
      const terms = m?.profit.input.clients.find((c) => c.client === A);
      return { fee: terms?.feePence ?? null, parts: terms?.parts ?? null, assumed: terms?.assumed };
    };

    it('count in every month, with their splits, and one undo puts all of it back', async () => {
      const db = await withExample();
      await ensureClient(db, S, NOW);
      await setFee(db, S, 50_000, '2026-10');
      await setFee(db, S, 60_000, '2026-12');
      await setFeeSplit(db, S, [{ service: 'payroll', share: 10_000 }], '2026-10');
      const alone = await Promise.all(
        ['2026-09', '2026-10', '2026-11', '2026-12'].map((m) => fees(db, m)),
      );
      await linkClients(db, A, S, 'two');
      const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
      const linked = await Promise.all(months.map((m) => fees(db, m)));
      expect(linked.map((f, i) => (f.fee ?? 0) - (alone[i]?.fee ?? 0))).toEqual([
        50_000, 50_000, 50_000, 60_000,
      ]);
      // September is only taken to be the same as October.
      expect(linked[0]?.assumed).toBe(true);
      const payroll = (parts: (typeof linked)[number]['parts']) =>
        parts?.map((p) => (p.service === 'payroll' && 'pence' in p ? p.pence : 0));
      const before = Math.max(...(payroll(alone[2]?.parts ?? null) ?? [0]));
      expect(Math.max(...(payroll(linked[2]?.parts ?? null) ?? [0]))).toBe(before + 50_000);

      const now = await load(db);
      const [entry] = await planEntries(db, now);
      expect(entry?.text).toMatch(/counts as part of .* with their fees added together$/);
      await withdraw(db, [entry?.id ?? '']);
      expect(await Promise.all(months.map((m) => fees(db, m)))).toEqual(alone);
      expect((await datedFees(db, '2026-11', NOW)).get(S)?.pence).toBe(50_000);
    });

    it('go when the fee is cleared, and stay in the months before', async () => {
      const db = await withExample();
      await ensureClient(db, S, NOW);
      await setFee(db, S, 50_000, '2026-11');
      await linkClients(db, A, S, 'two');
      await setFee(db, A, null, '2026-12');
      expect((await fees(db, '2026-12')).fee).toBeNull();
      expect((await fees(db, '2026-11')).fee).toBe(150_000);
    });
  });

  describe('a fee kept under a linked entry', () => {
    const S = 'sage.other';
    const Q = 'quickbooks.other';
    const C = 'xero.none';
    const MONTHS = ['2026-10', '2026-11', '2026-12'];
    /** C has no fee of its own; S, linked to it, has one from October, divided in two. */
    async function lent() {
      const db = await withExample();
      for (const key of [C, S, Q]) await ensureClient(db, key, NOW);
      await setFee(db, S, 50_000, '2026-10');
      const parts = [
        { service: 'bookkeeping', pence: 30_000 },
        { service: 'payroll', pence: 20_000 },
      ];
      await setFeeSplit(db, S, parts, '2026-10');
      await linkClients(db, C, S, 'one');
      return db;
    }
    const each = (db: Awaited<ReturnType<typeof lent>>) =>
      Promise.all(MONTHS.map(async (m) => (await feesIn(db, m, NOW)).get(C)));
    const pence = async (db: Awaited<ReturnType<typeof lent>>) =>
      (await each(db)).map((f) => f?.fee?.pence);

    it('keeps the months before when it is changed, and how it divides', async () => {
      const db = await lent();
      await setFee(db, C, 60_000, '2026-12');
      expect(await pence(db)).toEqual([50_000, 50_000, 60_000]);
      const all = await each(db);
      expect(all.map((f) => f?.fee?.assumed)).toEqual([false, false, false]);
      expect(all.map((f) => f?.parts?.length)).toEqual([2, 2, 2]);
    });

    it('keeps the months before when it is cleared and given again', async () => {
      const db = await lent();
      await setFee(db, C, null, '2026-11');
      await setFee(db, C, 60_000, '2026-12');
      expect(await pence(db)).toEqual([50_000, undefined, 60_000]);
    });

    it('is in the sum when a third entry’s fee is added', async () => {
      const db = await lent();
      await setFee(db, Q, 20_000, '2026-10');
      await linkClients(db, C, Q, 'two');
      expect(await pence(db)).toEqual([70_000, 70_000, 70_000]);
      expect((await each(db))[0]?.parts).toHaveLength(2);
    });

    it('leaves the sum right whichever part of it is undone', async () => {
      const db = await withExample();
      for (const key of [C, S, Q]) await ensureClient(db, key, NOW);
      await setFee(db, C, 30_000, '2026-10');
      await setFee(db, S, 20_000, '2026-10');
      await setFee(db, Q, 10_000, '2026-10');
      await setFee(db, C, 35_000, '2026-12');
      await linkClients(db, C, S, 'two');
      await linkClients(db, C, Q, 'two');
      expect(await pence(db)).toEqual([60_000, 60_000, 65_000]);
      const entries = await planEntries(db, await load(db));
      const undo = (text: RegExp) =>
        withdraw(db, [entries.find((e) => text.test(e.text))?.id ?? '']);
      await undo(/fee of £350/);
      expect(await pence(db)).toEqual([60_000, 60_000, 60_000]);
      const [first] = (await allFacts(db)).filter((f) => f.kind === 'link');
      await withdraw(db, [first?.id ?? '']);
      expect(await pence(db)).toEqual([40_000, 40_000, 40_000]);
      expect((await datedFees(db, '2026-11', NOW)).get(S)?.pence).toBe(20_000);
    });

    it('loses no penny of a divided fee', async () => {
      const db = await withExample();
      for (const key of [C, S]) await ensureClient(db, key, NOW);
      await setFee(db, C, 99_999, '2026-11');
      await setFeeSplit(
        db,
        C,
        [
          { service: 'bookkeeping', share: 5000 },
          { service: 'payroll', share: 5000 },
        ],
        '2026-11',
      );
      await setFee(db, S, 20_000, '2026-11');
      await setFeeSplit(db, S, [{ service: 'payroll', share: 10_000 }], '2026-11');
      await linkClients(db, C, S, 'two');
      const parts = (await each(db))[1]?.parts ?? [];
      expect(parts.reduce((s, p) => s + ('pence' in p ? p.pence : 0), 0)).toBe(119_999);
    });
  });

  it('keeps a client’s own split and service answers when another entry is linked', async () => {
    const db = await withExample();
    const S = 'sage.other';
    await ensureClient(db, S, NOW);
    await setFee(db, S, 20_000, '2026-11');
    await setFeeSplit(db, S, [{ service: 'payroll', pence: 20_000 }], '2026-11');
    const start = new Date(2026, 10, 12, 9).getTime();
    for (const o of stretch(start, 120, S, 'settings'))
      await db.add('observations', o as Observation);
    await addFact(db, {
      kind: 'service',
      id: 'tax',
      ts: 1,
      orgKey: S,
      workflow: 'settings',
      activity: null,
      service: 'tax',
      from: null,
      to: null,
      ms: null,
    });
    const partsOf = (m: Awaited<ReturnType<typeof load>>) =>
      m.profit.input.clients.find((c) => c.client === A)?.parts;
    const alone = await load(db);
    expect(figuresIn(alone, { service: 'tax' })?.ms).toBe(2 * HOUR);
    await linkClients(db, A, S, 'one');
    const m = await load(db);
    expect(partsOf(m)).toEqual(partsOf(alone));
    expect(figuresIn(m, { client: A, service: 'tax' })?.ms).toBeGreaterThanOrEqual(2 * HOUR);
    expect(m.questions.some((q) => q.workflow === 'settings' && q.clients.includes(A))).toBe(false);
  });

  it('offers a link only when one other entry has the same name', async () => {
    const db = await withExample();
    await db.put('clients', { orgKey: 'sage.x', ref: 3, firstSeen: 0, label: 'CLIENT A Ltd' });
    const same = () => load(db).then((m) => m.issues.filter((i) => i.kind === 'same-name'));
    expect(await same()).toHaveLength(1);
    await db.put('clients', { orgKey: 'freeagent.y', ref: 4, firstSeen: 0, label: 'Client A' });
    expect(await same()).toHaveLength(0);
  });

  it('counts work entered twice for the same moment once, and flags matching entries', async () => {
    const db = await withExample();
    const day = new Date(2026, 10, 20).getTime();
    const entry = (id: string, start: number | null) =>
      ({ kind: 'manual', id, ts: 1, day, start, ms: HOUR, orgKey: B, activity: 'review' }) as Fact;
    await addFact(db, entry('m1', day + 9 * HOUR));
    await addFact(db, entry('m2', day + 9.5 * HOUR));
    let m = await load(db);
    expect(m.evidence).toMatchObject({ enteredMs: 1.5 * HOUR, overlapMs: HOUR / 2 });
    await addFact(db, entry('m3', null));
    await addFact(db, entry('m4', null));
    m = await load(db);
    expect(m.issues).toContainEqual(
      expect.objectContaining({ kind: 'twice', ids: ['m3', 'm4'], ms: HOUR }),
    );
    expect(insightsIn(m, null)[0]?.kind).toBe('check-entries');
  });
});

describe('findings', () => {
  it('says what the example says, and what halving the chasing would do', async () => {
    const db = await withExample();
    const m = await load(db);
    const before = await load(db, { back: 1 });
    const [first] = insightsIn(m, before);
    expect(first?.kind).toBe('loss');
    expect(first?.facts).toEqual([
      'Client A contributed £270 overall.',
      'Its bookkeeping cost £550 against £400 of the package fee.',
      '3 hours went on chasing documents, costing £150 in labour.',
    ]);
    expect(first?.question).toBe('Were those hours typical for Client A?');
    if (!first) return;
    expect(whatIfText(m, first)).toEqual([
      'If chasing documents had taken half as long, 1.5 hours would be free, worth £75 at your staff cost.',
      'With the fee split as it is, the shortfall would fall from £150 to £75.',
      'That is time for other work. Whether pay would be any lower is not known.',
    ]);
  });

  it('stays away once put away, until it is a quarter larger', async () => {
    const [i] = insightsIn(await load(await withExample()), null);
    if (!i) throw new Error('expected a finding');
    const gone = put({}, i, NOW, true);
    expect(toShow([i], gone, NOW)).toEqual([]);
    expect(toShow([{ ...i, weight: i.weight * 1.2 }], gone, NOW)).toEqual([]);
    expect(toShow([{ ...i, weight: i.weight * 1.3 }], gone, NOW)).toHaveLength(1);
    const later = put({}, i, NOW, false);
    expect(toShow([i], later, NOW + 6 * 24 * HOUR)).toEqual([]);
    expect(toShow([i], later, NOW + 8 * 24 * HOUR)).toHaveLength(1);
  });
});

describe('the practice total', () => {
  type Work = Record<string, Record<string, number>>;
  const THIRD: Work = {
    pc: { bank_reconciliation: 3 * HOUR, chasing_documents: HOUR },
    pd: { bank_reconciliation: HOUR, chasing_documents: HOUR },
  };

  async function owner(contributors: number, more: Work = {}) {
    const db = await withExample();
    await db.put(
      'meta',
      { id: 'p', key: 'k', salt: 's', role: 'owner', joinedAt: 0, noticeSeen: true },
      'practice',
    );
    await db.put('meta', { [A]: 'pa', [B]: 'pb' }, 'practiceOrgs');
    await db.put(
      'meta',
      {
        '2026-11': {
          v: 1,
          month: '2026-11',
          contributors,
          clients: {
            pa: { bank_reconciliation: 16 * HOUR, chasing_documents: 4 * HOUR },
            pb: { bank_reconciliation: 6 * HOUR },
            ...more,
          },
          labels: { pa: 'Client A', pb: 'Client B' },
        },
      },
      'practiceView',
    );
    return loadProfit(db, NOV, NOW, { scope: 'practice' });
  }

  it.each([1, 2, 3])('shows services and activities from a total of %i', async (mirrors) => {
    const m = await owner(mirrors, THIRD);
    if (!m) throw new Error('expected the practice total');
    expect(m.contributors).toBe(mirrors);
    expect(figuresIn(m, { service: 'bookkeeping' })?.ms).toBe(26 * HOUR);
    expect(figuresIn(m, { activity: 'chasing_documents' })?.ms).toBe(6 * HOUR);
    for (const by of ['service', 'activity'] as const) {
      expect(withheld(m, {}, by)).toBeNull();
      expect(rowsIn(m, by, {})).not.toEqual([]);
      expect(shownRows(m, null, by, {}, 'hours')).not.toEqual([]);
    }
    // What was done for one client is still not in it.
    expect(profitCsv(m, true)).not.toContain('Bookkeeping');
  });

  it('says so when no service has enough clients, rather than showing the total as one', async () => {
    const m = await owner(2);
    if (!m) throw new Error('expected the practice total');
    expect(withheld(m, {}, 'service')).toContain('not shown apart');
    expect(rowsIn(m, 'service', {})).toEqual([]);
    expect(rowsIn(m, 'activity', {})).not.toEqual([]);
  });

  it('shows no activities for one client', async () => {
    const m = await owner(3, THIRD);
    if (!m) throw new Error('expected the practice total');
    expect(figuresIn(m, { service: 'bookkeeping' })?.ms).toBe(26 * HOUR);
    const client = rowsIn(m, 'client', {}).find((r) => r.figures.ms === 20 * HOUR)?.key ?? '';
    expect(rowsIn(m, 'activity', { client })).toEqual([]);
    expect(rowsIn(m, 'activity', { service: 'bookkeeping' })).not.toEqual([]);
    expect(JSON.stringify(insightsIn(m, null))).not.toContain('chasing');
  });

  it('puts services that few clients have together, so none shows one person’s work', async () => {
    const few: Work = { ...THIRD, pe: { tax: 5 * HOUR }, pf: { payroll: 2 * HOUR } };
    const m = await owner(3, few);
    if (!m) throw new Error('expected the practice total');
    const all = rowsIn(m, 'service', {});
    const group = all.find((r) => r.key?.startsWith('grouped:'));
    expect(group).toBeDefined();
    const service = 'payroll';
    expect(withheld(m, { service })).toContain('together with other services');
    expect(withheld(m, { except: { service } })).toContain('together with other services');
    expect(all.some((r) => r.key === service)).toBe(false);
    // What is left after any service that is shown is still at least three clients' work.
    const having = (where: Selection) =>
      new Set(cellsIn(m.profit, where).map((c) => c.client)).size;
    for (const r of all.filter((r) => r.figures.ms > 0))
      expect(having({ service: r.key })).toBeGreaterThanOrEqual(MIN_CLIENTS);
    expect(all.reduce((s, r) => s + r.figures.ms, 0)).toBe(figuresIn(m, {})?.ms);
    // Nobody is asked which service one client's time was for.
    expect(m.questions.length).toBeGreaterThan(0);
    expect(m.questions.every((q) => q.clients.length >= MIN_CLIENTS)).toBe(true);
    expect(JSON.stringify(m.questions.map((q) => q.byClient))).not.toMatch(/\d/);
  });

  it('does not give one client’s time by service, which can be the same as by activity', async () => {
    const m = await owner(3);
    if (!m) throw new Error('expected the practice total');
    const client = rowsIn(m, 'client', {})[0]?.key ?? '';
    expect(figuresIn(m, { client })).not.toBeNull();
    expect(figuresIn(m, { client, service: 'bookkeeping' })).toBeNull();
    expect(rowsIn(m, 'service', { client })).toEqual([]);
    expect(rowsIn(m, 'client', { service: 'bookkeeping' })).toEqual([]);
    expect(profitCsv(m, false)).not.toMatch(/Client \d+,Bookkeeping/);
    for (const i of insightsIn(m, null)) {
      const { where, view } = i.slice;
      expect(withheld(m, where, view === 'practice' ? undefined : view)).toBeNull();
    }
  });

  it('is never cut to part of a month', async () => {
    const db = await withExample();
    await owner(3);
    await db.put(
      'meta',
      { id: 'p', key: 'k', salt: 's', role: 'owner', joinedAt: 0, noticeSeen: true },
      'practice',
    );
    const clients = { pa: { bank_reconciliation: 22 * HOUR } };
    const total = { v: 1, month: '2026-11', contributors: 4, clients, labels: { pa: 'Client A' } };
    await db.put('meta', { '2026-11': total }, 'practiceView');
    const past = (sameDaysAs?: number) =>
      loadProfit(db, NOW, NOW, {
        back: 1,
        scope: 'practice',
        ...(sameDaysAs === undefined ? {} : { sameDaysAs }),
      });
    expect(await past(NOW)).toBeNull();
    expect(figuresIn((await past()) as Awaited<ReturnType<typeof load>>, {})?.ms).toBe(22 * HOUR);
  });

  it('is not there for anyone who is not the owner', async () => {
    const db = await withExample();
    expect(await loadProfit(db, NOV, NOW, { scope: 'practice' })).toBeNull();
    expect((await load(db)).practiceAvailable).toBe(false);
  });
});

describe('the address of a view', () => {
  it('comes back the same, and has no name in it', async () => {
    const m = await load(await withExample());
    const state = {
      ...START,
      view: 'activity' as const,
      measure: 'labour' as const,
      where: { client: A, service: 'bookkeeping' },
    };
    const hash = toHash(state, m);
    expect(hash).toBe('view=activity&measure=labour&client=001&service=bookkeeping');
    expect(fromHash(`#${hash}`, m)).toEqual(state);
    expect(fromHash('#view=people&measure=constructor&client=999&service=x&activity=y', m)).toEqual(
      START,
    );
  });
});
