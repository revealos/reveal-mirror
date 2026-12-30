import 'fake-indexeddb/auto';
import { type Correction, dayStart, type Observation, zoneTime } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import {
  addFact,
  addResolution,
  DB_NAME,
  dismiss,
  ensureClient,
  openMirrorDB,
  placeItem,
  record,
  setFee,
  setLabel,
  setLabourPence,
  setPracticeZone,
  setRunState,
  setSoleClient,
  setTargetPence,
  setWeeklyHours,
} from './db.ts';
import { buildReport, feeShare, monthStart, pounds, reportCsv, summaryRows } from './report.ts';
import { todaySummary } from './summary.ts';
import { buildWeek } from './week.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-report-${++n}`);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Logs `minutes` of work in one tab, with a checkpoint every minute. */
function session(
  start: number,
  minutes: number,
  orgKey: string | null,
  workflow: Observation & { kind: 'context' } extends { workflow: infer W } ? W : never,
): Observation[] {
  return [
    { kind: 'lifecycle', ts: start, event: 'sw-start' },
    { kind: 'focus', ts: start, windowFocused: true },
    { kind: 'idle', ts: start, state: 'active' },
    { kind: 'activeTab', ts: start, tabId: 1 },
    {
      kind: 'context',
      ts: start,
      tabId: 1,
      provider: 'xero',
      orgKey,
      workflow,
      source: orgKey ? 'url' : 'none',
    },
    ...Array.from(
      { length: minutes },
      (_, i): Observation => ({
        kind: 'checkpoint',
        ts: start + (i + 1) * MIN,
      }),
    ),
    { kind: 'focus', ts: start + minutes * MIN, windowFocused: false },
  ];
}

async function seed() {
  const db = await freshDB();
  const dec = new Date(2026, 11, 2, 9).getTime();
  const nov = new Date(2026, 10, 10, 9).getTime();
  await ensureClient(db, 'xero.aaa', nov);
  await ensureClient(db, 'xero.bbb', nov);
  await setLabel(db, 'xero.aaa', 'Harbour Bakery');
  const log = [
    ...session(nov, 120, 'xero.aaa', 'sales'),
    ...session(dec, 180, 'xero.aaa', 'bank_reconciliation'),
    ...session(dec + 4 * HOUR, 60, 'xero.bbb', 'reporting'),
    // Then a page without an organisation in the same tab: suggested, not placed.
    ...session(dec + 6 * HOUR, 30, 'xero.bbb', 'transactions').slice(0, 5),
    {
      kind: 'context',
      ts: dec + 6 * HOUR + 10 * MIN,
      tabId: 1,
      provider: 'xero',
      orgKey: null,
      workflow: 'transactions',
      source: 'none',
    },
    ...Array.from(
      { length: 30 },
      (_, i): Observation => ({
        kind: 'checkpoint',
        ts: dec + 6 * HOUR + (i + 1) * MIN,
      }),
    ),
  ] as Observation[];
  for (const o of log) await record(db, o);
  return { db, dec, nov, now: new Date(2026, 11, 18, 12).getTime() };
}

describe('buildReport', () => {
  it('reports the month, its clients and work to check', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000, '2026-12');
    await setFee(db, 'xero.bbb', 9_000, '2026-12');
    const r = await buildReport(db, dec, now);

    expect(r.title).toBe('December 2026');
    expect(r.range).toBe('1–18 Dec');
    expect(r.current).toBe(true);
    expect(r.placedMs).toBe(180 * MIN + 70 * MIN);
    expect(r.toCheckMs).toBe(20 * MIN);
    expect(r.activeMs).toBe(r.placedMs + r.toCheckMs);

    // Only the days so far of each monthly fee count, today included, while the month is running.
    const share = 18 / 31;
    expect(r.clients.map((c) => [c.name, c.feePence, c.perHourPence])).toEqual([
      ['Client 002', 9_000, Math.round((9_000 * share * 60) / 70)],
      ['Client 001', 30_000, Math.round((30_000 * share) / 3)],
    ]);
    expect(r.clients[1]?.label).toBe('Harbour Bakery');
    expect(r.below).toEqual({ below: 2, of: 2 });

    expect(r.checks).toHaveLength(1);
    expect(r.checks[0]).toMatchObject({ ms: 20 * MIN, suggestion: { name: 'Client 002' } });

    expect(r.byWorkflow[0]).toEqual({ workflow: 'bank_reconciliation', ms: 180 * MIN });
    expect(r.months).toHaveLength(6);
    expect(r.months.map((m) => m.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(r.months[4]).toMatchObject({ ms: 120 * MIN, toDate: false, medianPence: 15_000 });
    expect(r.months[5]?.toDate).toBe(true);
    expect(r).toMatchObject({ daysRecorded: 1, workingDays: 14, feeDays: 18, monthDays: 31 });
    expect(r.confirmedMs).toBe(0);
  });

  it('places checked time with the chosen client, or leaves it out of the list', async () => {
    const { db, dec, now } = await seed();
    const item = (await buildReport(db, dec, now)).checks[0];
    if (!item) throw new Error('expected an item');

    await dismiss(db, item);
    const hidden = await buildReport(db, dec, now);
    expect(hidden.checks).toHaveLength(0);
    expect(hidden.toCheckMs).toBe(20 * MIN);

    await addResolution(db, { start: item.start, end: item.end, orgKey: 'xero.bbb' });
    const placed = await buildReport(db, dec, now);
    expect(placed.toCheckMs).toBe(0);
    expect(placed.clients.find((c) => c.name === 'Client 002')?.ms).toBe(90 * MIN);
    expect(placed.confirmedMs).toBe(20 * MIN);
  });

  it('lists time again when more of it comes after it was left unplaced', async () => {
    const db = await freshDB();
    const start = new Date(2026, 11, 2, 9).getTime();
    for (const o of session(start, 40, null, 'sales')) await record(db, o);
    const early = await buildReport(db, start, start + 20 * MIN);
    expect(early.checks.map((c) => c.ms)).toEqual([20 * MIN]);
    if (early.checks[0]) await dismiss(db, early.checks[0]);
    expect((await buildReport(db, start, start + 20 * MIN)).checks).toEqual([]);
    // The page can read a moment before or after the time really ended.
    await dismiss(db, { id: `xero:${start}`, end: start + 20 * MIN + 150 });
    const later = await buildReport(db, start, start + 40 * MIN);
    expect(later.checks.map((c) => c.ms)).toEqual([20 * MIN - 150]);
    expect(later.toCheckMs).toBe(40 * MIN);
  });

  it('lists later time in the same application, within minutes of what was left unplaced', async () => {
    const db = await freshDB();
    const start = new Date(2026, 11, 2, 9).getTime();
    for (const o of session(start, 20, null, 'sales')) await record(db, o);
    const [item] = (await buildReport(db, start, start + 21 * MIN)).checks;
    if (item) await dismiss(db, item);
    for (const o of session(start + 25 * MIN, 15, null, 'sales')) await record(db, o);
    const later = await buildReport(db, start, start + HOUR);
    expect(later.checks.map((c) => [c.start, c.ms])).toEqual([[start + 25 * MIN, 15 * MIN]]);
    expect(later.toCheckMs).toBe(35 * MIN);
  });

  it('takes no time from a client worked on between the stretches of a checked item', async () => {
    const db = await freshDB();
    const start = new Date(2026, 11, 2, 9).getTime();
    await ensureClient(db, 'xero.aaa', start);
    await ensureClient(db, 'xero.ccc', start);
    const visits = [
      ['xero', 'xero.aaa', 1],
      ['dext', null, 3],
      ['xero', 'xero.ccc', 2],
      ['xero', 'xero.aaa', 1],
      ['dext', null, 3],
    ] as const;
    const log: Observation[] = session(start, 10, null, 'other').filter(
      (o) => o.kind !== 'activeTab' && o.kind !== 'context',
    );
    let ts = start;
    visits.forEach(([provider, orgKey, minutes], i) => {
      const tabId = i + 1;
      log.push(
        { kind: 'activeTab', ts, tabId },
        {
          kind: 'context',
          ts,
          tabId,
          provider,
          orgKey,
          workflow: 'other',
          source: orgKey ? 'url' : 'none',
        },
      );
      ts += minutes * MIN;
    });
    for (const o of log) await record(db, o);
    const now = start + HOUR;
    const time = async () => {
      const r = await buildReport(db, start, now);
      return { ...Object.fromEntries(r.clients.map((c) => [c.orgKey, c.ms / MIN])), r };
    };

    const before = await time();
    expect(before).toMatchObject({ 'xero.aaa': 2, 'xero.ccc': 2 });
    // Two stretches of three minutes, listed as one item with the other client's time between them.
    const [item] = before.r.checks;
    if (!item) throw new Error('expected an item');
    expect(before.r.checks).toHaveLength(1);
    expect(item).toMatchObject({ ms: 6 * MIN, suggestion: { orgKey: 'xero.aaa' } });
    expect(item.end - item.start).toBe(9 * MIN);

    await addResolution(db, { start: item.start, end: item.end, orgKey: 'xero.aaa' });
    const after = await time();
    expect(after).toMatchObject({ 'xero.aaa': 8, 'xero.ccc': 2 });
    expect(after.r.toCheckMs).toBe(0);
    expect(after.r.activeMs).toBe(before.r.activeMs);
    expect(after.r.confirmedMs).toBe(6 * MIN);
  });

  it('counts clients below the target the user set', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000, '2026-12');
    await setFee(db, 'xero.bbb', 9_000, '2026-12');
    await setTargetPence(db, 5_000, '2026-12');
    const r = await buildReport(db, dec, now);
    expect(r.targetPence).toBe(5_000);
    expect(r.below).toEqual({ below: 1, of: 2 });
  });

  it('keeps the target past months were counted against when it changes', async () => {
    const { db, dec, nov, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000, '2026-11');
    const at = async (month: number) => {
      const { targetPence, below } = await buildReport(db, month, now);
      return [targetPence, below.below];
    };
    // £300 for two hours in November is above the target it had then.
    expect(await at(nov)).toEqual([6_000, 0]);
    await setTargetPence(db, 20_000, '2026-12');
    expect(await at(nov)).toEqual([6_000, 0]);
    expect(await at(dec)).toEqual([20_000, 1]);
    // Said twice in a month, the last one counts.
    await setTargetPence(db, 1_000, '2026-12');
    expect(await at(dec)).toEqual([1_000, 0]);
    // Changed for a past month, it holds until the next change.
    await setTargetPence(db, 16_000, '2026-11');
    expect(await at(nov)).toEqual([16_000, 1]);
    expect(await at(dec)).toEqual([1_000, 0]);
    expect((await buildReport(db, nov - 31 * 24 * HOUR, now)).targetPence).toBe(6_000);
  });

  it('keeps nothing when the target is left as it was', async () => {
    const { db, dec, nov, now } = await seed();
    await setTargetPence(db, 6_000, '2026-12');
    await setTargetPence(db, 8_000, '2026-11');
    expect((await buildReport(db, nov, now)).targetPence).toBe(8_000);
    expect((await buildReport(db, dec, now)).targetPence).toBe(8_000);
  });

  it('counts months against the target kept before changes were dated', async () => {
    const { db, dec, nov, now } = await seed();
    await db.put('meta', 9_000, 'targetPence');
    expect((await buildReport(db, dec, now)).targetPence).toBe(9_000);
    await setTargetPence(db, 7_000, '2026-12');
    expect((await buildReport(db, nov, now)).targetPence).toBe(9_000);
    expect((await buildReport(db, dec, now)).targetPence).toBe(7_000);
  });

  it('shows a past month in full, with the whole fee', async () => {
    const { db, nov, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000, '2026-12');
    const r = await buildReport(db, nov, now);
    expect(r.title).toBe('November 2026');
    expect(r.range).toBe('1–30 Nov');
    expect(r.current).toBe(false);
    expect(r.placedMs).toBe(120 * MIN);
    expect(r.medianPence).toBe(15_000);
  });

  it('is empty before anything is recorded', async () => {
    const db = await freshDB();
    const now = Date.now();
    const r = await buildReport(db, monthStart(now), now);
    expect(r.activeMs).toBe(0);
    expect(r.clients).toEqual([]);
    expect(r.checks).toEqual([]);
  });
});

type Without<T> = T extends Correction ? Omit<T, 'id' | 'ts'> : never;
let ids = 0;
const correction = (c: Without<Correction>): Correction =>
  ({ ...c, id: `c${++ids}`, ts: Date.UTC(2026, 11, 1) + ids }) as Correction;

/** ABC Ltd in November: ten measured hours, part of it split off by the person. */
async function abc() {
  const db = await freshDB();
  const nov = new Date(2026, 10, 10, 9).getTime();
  await ensureClient(db, 'xero.abc', nov);
  for (const o of [
    ...session(nov, 495, 'xero.abc', 'bank_reconciliation'),
    ...session(nov + 9 * HOUR, 105, 'xero.abc', 'transactions'),
  ]) {
    await record(db, o);
  }
  const cell = {
    day: dayStart(nov, 'Europe/London'),
    orgKey: 'xero.abc',
    workflow: 'bank_reconciliation',
  } as const;
  for (const [activity, minutes] of [
    ['finding_invoices', 135],
    ['chasing_documents', 90],
    ['correcting_errors', 60],
    ['review', 30],
  ] as const) {
    await addFact(db, correction({ kind: 'split', cell, activity, ms: minutes * MIN }));
  }
  await setFee(db, 'xero.abc', 30_000, '2026-12');
  return { db, nov, cell, now: new Date(2026, 11, 18, 12).getTime() };
}

describe('figures after corrections', () => {
  it('are the same on the dashboard, the week, the panel and the months', async () => {
    const db = await freshDB();
    const zone = 'Europe/London';
    const day = zoneTime(zone, 2026, 12, 14);
    const at = (hour: number) => day + hour * HOUR;
    for (const key of ['a', 'b']) await ensureClient(db, key, day);
    for (const o of [
      ...session(at(9), 60, 'a', 'sales'),
      ...session(at(11), 30, 'b', 'tax'),
      ...session(at(13), 20, null, 'purchases'),
    ]) {
      await record(db, o);
    }
    const made = (c: Without<Correction>, ts: number) =>
      addFact(db, { ...c, id: `f${++ids}`, ts } as Correction);
    const cell = { day, orgKey: 'b', workflow: 'tax' } as const;
    await made({ kind: 'reassign', cell, orgKey: 'a', workflow: 'tax' }, at(12));
    const sales = { day, orgKey: 'a', workflow: 'sales' } as const;
    await made({ kind: 'exclude', cell: sales, ms: 15 * MIN }, at(12));
    const call = { day, start: null, activity: 'review', ms: 25 * MIN } as const;
    await made({ kind: 'manual', orgKey: 'b', ...call }, at(12));
    await made({ kind: 'manual', orgKey: null, ...call }, at(12));

    const now = at(15);
    const report = await buildReport(db, now, now);
    const week = await buildWeek(db, now, now);
    const panel = await todaySummary(db, now);
    const figures = {
      activeMs: (45 + 30 + 25 + 25 + 20) * MIN,
      placedMs: (45 + 30 + 25) * MIN,
      toCheckMs: 20 * MIN,
    };
    expect(report).toMatchObject({ ...figures, manualMs: 50 * MIN, internalMs: 25 * MIN });
    expect(panel).toMatchObject(figures);
    expect({ activeMs: week.ms, placedMs: week.placedMs, toCheckMs: week.toCheck.ms }).toEqual(
      figures,
    );
    const perClient = (list: { orgKey: string; ms: number }[]) =>
      Object.fromEntries(list.map((c) => [c.orgKey, c.ms / MIN]));
    expect(perClient(report.clients)).toEqual({ a: 75, b: 25 });
    expect(perClient(week.clients)).toEqual({ a: 75, b: 25 });
    expect(report.byWorkflow.reduce((ms, t) => ms + t.ms, 0)).toBe(report.activeMs);
    expect(report.months.at(-1)?.ms).toBe(report.activeMs);
    expect(report.confirmedMs).toBe(30 * MIN);
  });
});

describe('the median for each month', () => {
  it('follows corrections, in the chart as in the headline', async () => {
    const { db, dec, nov, now } = await seed();
    for (const month of ['2026-11', '2026-12'] as const)
      await setFee(db, 'xero.aaa', 30_000, month);
    const shown = async (ts: number) => {
      const r = await buildReport(db, ts, now);
      return [r.medianPence, r.months.at(-1)?.medianPence];
    };
    const november = async () => (await buildReport(db, dec, now)).months.at(-2)?.medianPence;
    expect([await shown(nov), await november()]).toEqual([[15_000, 15_000], 15_000]);
    const cell = { day: dayStart(nov, 'Europe/London'), orgKey: 'xero.aaa', workflow: 'sales' };
    await addFact(db, { kind: 'exclude', id: 'x', ts: nov + DAY, cell, ms: HOUR } as Correction);
    expect([await shown(nov), await november()]).toEqual([[30_000, 30_000], 30_000]);
    const [headline, last] = await shown(dec);
    expect(last).toBe(headline);
  });
});

describe('time without a task that was moved to a client', () => {
  it('is listed under the application it was in, though the client had nothing open', async () => {
    const db = await freshDB();
    const day = zoneTime('Europe/London', 2026, 12, 14);
    const now = day + 20 * HOUR;
    for (const key of ['xero.aaa', 'xero.bbb']) await ensureClient(db, key, day);
    for (const o of session(day + 9 * HOUR, 40, 'xero.aaa', 'other')) await record(db, o);
    const cell = { day, orgKey: 'xero.aaa', workflow: 'other' } as const;
    const move = correction({ kind: 'reassign', cell, orgKey: 'xero.bbb', workflow: 'other' });
    await addFact(db, { ...move, ts: day + 12 * HOUR });
    expect((await buildReport(db, now, now)).noTask).toMatchObject([
      { provider: 'xero', ms: 40 * MIN, clients: 1, cells: [{ ...cell, orgKey: 'xero.bbb' }] },
    ]);
  });
});

describe('time to check after corrections', () => {
  const zone = 'Europe/London';
  const day = zoneTime(zone, 2026, 12, 14);
  const at = (minute: number) => day + 9 * HOUR + minute * MIN;
  const now = at(300);
  const made = (db: Awaited<ReturnType<typeof freshDB>>, c: Without<Correction>) =>
    addFact(db, { ...c, id: `f${++ids}`, ts: now } as Correction);
  const cell = (workflow: 'sales' | 'purchases') => ({ day, orgKey: null, workflow }) as const;
  /** Sales, then eight minutes of purchases, then sales, none of it with a client. */
  const mixed = async () => {
    const db = await freshDB();
    for (const key of ['a', 'b']) await ensureClient(db, key, day);
    for (const o of [
      ...session(at(0), 20, null, 'sales'),
      ...session(at(20), 8, null, 'purchases'),
      ...session(at(28), 22, null, 'sales'),
    ]) {
      await record(db, o);
    }
    return db;
  };
  const clientsOf = async (db: Awaited<ReturnType<typeof freshDB>>) => {
    const r = await buildReport(db, now, now);
    return [r.activeMs / MIN, Object.fromEntries(r.clients.map((c) => [c.orgKey, c.ms / MIN]))];
  };

  it('places only the time listed, not what was given to another client in between', async () => {
    const db = await mixed();
    const [orgKey, workflow] = ['a', 'purchases'] as const;
    await made(db, { kind: 'reassign', cell: cell('purchases'), orgKey, workflow });
    const item = (await buildReport(db, now, now)).checks[0];
    expect(item?.ms).toBe(42 * MIN);
    if (item) await placeItem(db, item, 'b', now);
    expect(await clientsOf(db)).toEqual([50, { a: 8, b: 42 }]);
  });

  it('does not list again what was left unplaced when part of it is corrected', async () => {
    const db = await mixed();
    const item = (await buildReport(db, now, now)).checks[0];
    if (item) await dismiss(db, item);
    await made(db, { kind: 'exclude', cell: cell('purchases'), ms: null });
    const r = await buildReport(db, now, now);
    expect([r.toCheckMs, r.checks]).toEqual([42 * MIN, []]);
  });

  it('keeps time that was left out left out', async () => {
    const db = await mixed();
    await made(db, { kind: 'exclude', cell: cell('purchases'), ms: null });
    await made(db, { kind: 'exclude', cell: cell('sales'), ms: 12 * MIN });
    const r = await buildReport(db, now, now);
    expect(r.checks.map((c) => c.ms)).toEqual([r.toCheckMs]);
    expect(r.toCheckMs).toBe(30 * MIN);
    if (r.checks[0]) await placeItem(db, r.checks[0], 'b', now);
    expect(await clientsOf(db)).toEqual([30, { b: 30 }]);
  });
});

describe('buildReport client economics', () => {
  it('works out labour, contribution and margin for ABC Ltd', async () => {
    const { db, nov, now } = await abc();
    await setLabourPence(db, 2_000, '2026-12');
    await setSoleClient(db, 'xero.abc', '2026-11', true);
    const r = await buildReport(db, nov, now);
    const row = r.clients[0];
    expect(r.labourPence).toBe(2_000);
    expect(r.monthKey).toBe('2026-11');
    expect(row).toMatchObject({
      ms: 600 * MIN,
      feeUsedPence: 30_000,
      perHourPence: 3_000,
      sole: true,
    });
    expect(row?.economics).toMatchObject({
      labourPence: 20_000,
      feeLessLabourPence: 10_000,
      measuredMs: 285 * MIN,
      splitMs: 315 * MIN,
    });
    expect(row?.economics.margin).toBeCloseTo(1 / 3, 10);
    expect(row?.economics.activities.map((a) => [a.activity, a.ms / MIN])).toEqual([
      ['bank_reconciliation', 180],
      ['finding_invoices', 135],
      ['transactions', 105],
      ['chasing_documents', 90],
      ['correcting_errors', 60],
      ['review', 30],
    ]);
    const csv = reportCsv(r).trim().split('\r\n');
    expect(csv[0]).toBe(
      'Client,Software,Hours,Monthly fee (£),Fee used (£),Per hour (£),Labour cost (£),Contribution (£),Margin after labour (%),Coverage',
    );
    expect(csv[1]).toBe('Client 001,xero,10.00,300.00,300.00,30.00,200.00,100.00,33.3,Only me');
  });

  it('keeps the margin unavailable for time recorded on this device only', async () => {
    const { db, nov, now } = await abc();
    await setLabourPence(db, 2_000, '2026-12');
    await setSoleClient(db, 'xero.abc', '2026-10', true);
    const row = (await buildReport(db, nov, now)).clients[0];
    expect(row?.sole).toBe(false);
    expect(row?.economics.labourPence).toBe(20_000);
    expect(row?.economics.margin).toBeNull();
    expect(
      reportCsv(await buildReport(db, nov, now))
        .trim()
        .split('\r\n')[1],
    ).toBe('Client 001,xero,10.00,300.00,300.00,30.00,200.00,,,This device');
  });

  it('shows no labour or margin without a cost per hour', async () => {
    const { db, nov, now } = await abc();
    await setSoleClient(db, 'xero.abc', '2026-11', true);
    const row = (await buildReport(db, nov, now)).clients[0];
    expect(row?.economics.labourPence).toBeNull();
    expect(row?.economics.margin).toBeNull();
  });

  it('follows a split and its undo through to the month', async () => {
    const { db, nov, cell, now } = await abc();
    const before = (await buildReport(db, nov, now)).clients[0]?.economics;
    const split = correction({ kind: 'split', cell, activity: 'client_contact', ms: 45 * MIN });
    await addFact(db, split);
    const after = (await buildReport(db, nov, now)).clients[0];
    expect(after?.ms).toBe(600 * MIN);
    expect(after?.economics.activities.find((a) => a.activity === 'client_contact')?.ms).toBe(
      45 * MIN,
    );
    expect(after?.economics.activities[0]).toMatchObject({
      activity: 'bank_reconciliation',
      ms: 135 * MIN,
    });

    await addFact(db, correction({ kind: 'withdraw', target: split.id }));
    expect((await buildReport(db, nov, now)).clients[0]?.economics).toEqual(before);
  });

  it('drops excluded time from the client and its per hour figure', async () => {
    const { db, nov, cell, now } = await abc();
    await addFact(db, correction({ kind: 'exclude', cell, ms: 120 * MIN }));
    const row = (await buildReport(db, nov, now)).clients[0];
    expect(row?.ms).toBe(480 * MIN);
    expect(row?.perHourPence).toBe(3_750);
  });

  it('uses the share of the fee for a month still running', async () => {
    const { db, now } = await seed();
    await setFee(db, 'xero.aaa', 31_000, '2026-12');
    await setLabourPence(db, 2_000, '2026-12');
    await setSoleClient(db, 'xero.aaa', '2026-12', true);
    const row = (await buildReport(db, now, now)).clients.find((c) => c.orgKey === 'xero.aaa');
    const share = 18 / 31;
    expect(row?.feeUsedPence).toBe(Math.round(31_000 * share));
    expect(row?.economics.labourPence).toBe(6_000);
    expect(row?.economics.feeLessLabourPence).toBe(Math.round(31_000 * share) - 6_000);
  });
});

describe('buildReport work and coverage', () => {
  it('lists runs of work per client and task with the state the person gave them', async () => {
    const { db, dec, now } = await seed();
    await addFact(db, {
      kind: 'state',
      ts: dec + 3 * HOUR,
      orgKey: 'xero.aaa',
      workflow: 'bank_reconciliation',
      state: 'waiting_client',
    });
    const r = await buildReport(db, dec, now);
    const bank = r.work.find((w) => w.workflow === 'bank_reconciliation');
    expect(bank).toMatchObject({
      name: 'Client 001',
      label: 'Harbour Bakery',
      ms: 180 * MIN,
      sittings: 1,
      state: 'waiting_client',
    });
    // Time only suggested for a client is not part of any run.
    expect(r.work.map((w) => w.workflow).sort()).toEqual([
      'bank_reconciliation',
      'reporting',
      'transactions',
    ]);
    // Last month's work is not listed.
    expect(r.work.some((w) => w.workflow === 'sales')).toBe(false);
  });

  it('gives a state to the row it was set on, not the newest run of the same work', async () => {
    const { db, dec, nov, now } = await seed();
    for (const o of session(dec + 5 * DAY, 30, 'xero.aaa', 'sales')) await record(db, o);
    const older = (await buildReport(db, nov, now)).work.find((w) => w.workflow === 'sales');
    if (!older) throw new Error('expected a row');
    await setRunState(db, older, 'waiting_client', now);
    const state = async (month: number) =>
      (await buildReport(db, month, now)).work.find((w) => w.workflow === 'sales')?.state;
    expect([await state(nov), await state(dec)]).toEqual(['waiting_client', null]);
  });

  it('asks whether quiet work is finished, and stops once answered', async () => {
    const { db, dec, now } = await seed();
    let r = await buildReport(db, dec, now);
    const bank = r.work.find((w) => w.workflow === 'bank_reconciliation');
    expect(bank?.question?.kind).toBe('done');
    await addFact(db, {
      kind: 'dismiss',
      ts: now,
      orgKey: 'xero.aaa',
      workflow: 'bank_reconciliation',
      question: 'done',
      at: bank?.question?.at ?? 0,
    });
    r = await buildReport(db, dec, now);
    expect(r.work.find((w) => w.workflow === 'bank_reconciliation')?.question).toBeNull();
    // A past month is a record and asks nothing.
    const nov = await buildReport(db, monthStart(dec, -1), now);
    expect(nov.work.every((w) => w.question === null)).toBe(true);
  });

  it('shows quiet minutes apart and compares with the hours the person works', async () => {
    const { db, dec, now } = await seed();
    await record(db, { kind: 'checkpoint', ts: dec + 30 * MIN, input: false });
    await record(db, { kind: 'checkpoint', ts: dec + 31 * MIN, input: false });
    let r = await buildReport(db, dec, now);
    expect(r.quietMs).toBe(2 * MIN);
    expect(r.expectedMs).toBeNull();
    await setWeeklyHours(db, 35);
    r = await buildReport(db, dec, now);
    expect(r.weeklyHours).toBe(35);
    expect(r.expectedMs).toBe(7 * 14 * HOUR);
  });
});

describe('feeShare', () => {
  const zone = 'Europe/London';
  const share = (to: number) => feeShare({ from: Date.UTC(2026, 11, 1), to, zone });

  it('counts whole days, today included, at any time of day', () => {
    expect(share(Date.UTC(2026, 11, 1, 0, 1))).toBe(1 / 31);
    expect(share(Date.UTC(2026, 11, 22, 9))).toBe(22 / 31);
    expect(share(Date.UTC(2026, 11, 22, 23, 59))).toBe(22 / 31);
    expect(share(Date.UTC(2027, 0, 1))).toBe(1);
  });

  it('is nothing before the month has begun, and whole in a month when the clocks change', () => {
    expect(share(Date.UTC(2026, 11, 1))).toBe(0);
    const from = Date.UTC(2026, 9, 1) - 3_600_000;
    expect(feeShare({ from, to: Date.UTC(2026, 10, 1), zone })).toBe(1);
  });
});

describe('summaryRows', () => {
  it('shows the busiest clients, combines the rest and totals', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000, '2026-12');
    const r = await buildReport(db, dec, now);
    const share = feeShare(r);

    // A single leftover client is listed rather than shown as "1 other clients".
    expect(summaryRows(r, 1).rows.map((x) => x.label)).toEqual(['Client 001', 'Client 002']);

    const none = summaryRows(r, 0);
    expect(none.rows).toEqual([]);
    expect(none.others).toMatchObject({
      label: '2 other clients',
      software: 'Xero',
      feePence: 30_000,
    });
    expect(none.total).toMatchObject({ ms: 250 * MIN, feePence: 30_000 });
    // Only clients with a fee count towards the combined per-hour figure.
    expect(none.total.perHourPence).toBe(Math.round((30_000 * share) / 3));

    const all = summaryRows(r, 8, true);
    expect(all.others).toBeNull();
    expect(all.rows[0]?.label).toBe('Client 001 · Harbour Bakery');
  });

  it('totals contribution and margin only when every client has them', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 31_000, '2026-12');
    await setFee(db, 'xero.bbb', 15_500, '2026-12');
    await setLabourPence(db, 2_000, '2026-12');
    await setSoleClient(db, 'xero.aaa', '2026-12', true);
    const part = summaryRows(await buildReport(db, dec, now), 0);
    for (const row of [part.total, part.others])
      expect(row).toMatchObject({ feeLessLabourPence: null, margin: null });

    await setSoleClient(db, 'xero.bbb', '2026-12', true);
    const r = await buildReport(db, dec, now);
    const { rows, total } = summaryRows(r);
    const left = rows.reduce((s, x) => s + (x.feeLessLabourPence ?? 0), 0);
    const fees = r.clients.reduce((s, c) => s + (c.economics.feePence ?? 0), 0);
    expect(total.feeLessLabourPence).toBe(left);
    // Of the fees counted so far, not the whole month's.
    expect(total.margin).toBeCloseTo(left / fees, 10);
    expect(summaryRows(r, 0).others).toMatchObject({ feeLessLabourPence: left });
  });
});

describe('reportCsv', () => {
  it('writes one row per client and escapes formulas', async () => {
    const { db, dec, now } = await seed();
    await setLabel(db, 'xero.bbb', '=HYPERLINK("x")');
    await setFee(db, 'xero.bbb', 9_000, '2026-12');
    const csv = reportCsv(await buildReport(db, dec, now), true);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]?.startsWith('Client,Name,Software,')).toBe(true);
    expect(lines.find((l) => l.startsWith('Client 002'))).toMatch(
      /^Client 002,"'=HYPERLINK\(""x""\)",xero,1\.17,90\.00,\d+\.\d\d,\d+\.\d\d,,,,This device$/,
    );
    expect(lines).toContain('Client 001,Harbour Bakery,xero,3.00,,,,,,,This device');
  });

  it('leaves the names the person gave out unless asked', async () => {
    const { db, dec, now } = await seed();
    const csv = reportCsv(await buildReport(db, dec, now));
    expect(csv).not.toContain('Harbour Bakery');
    expect(csv.split('\r\n')[0]?.startsWith('Client,Software,')).toBe(true);
    expect(csv).toContain('Client 001,xero,3.00,');
  });

  it('formats pounds', () => {
    expect(pounds(7_149)).toBe('£71');
    expect(pounds(123_456)).toBe('£1,235');
  });
});

describe('practice time zone', () => {
  it('puts work in the month and on the day of the practice, not the browser', async () => {
    const db = await freshDB();
    await ensureClient(db, 'xero.aaa', Date.UTC(2026, 10, 1));
    // 02:00 UTC on 1 December: December in London, still 30 November in New York.
    const start = Date.UTC(2026, 11, 1, 2);
    for (const o of session(start, 60, 'xero.aaa', 'sales')) await record(db, o);
    const now = Date.UTC(2026, 11, 20, 12);

    const london = await buildReport(db, now, now);
    expect(london.zone).toBe('Europe/London');
    expect(london.from).toBe(Date.UTC(2026, 11, 1));
    expect(london.activeMs).toBe(60 * MIN);
    expect(london.daysRecorded).toBe(1);

    await setPracticeZone(db, 'America/New_York');
    const ny = await buildReport(db, now, now);
    expect(ny.from).toBe(Date.UTC(2026, 11, 1, 5));
    expect(ny.activeMs).toBe(0);
    const nov = await buildReport(db, monthStart(now, -1, ny.zone), now);
    expect(nov.title).toBe('November 2026');
    expect(nov.activeMs).toBe(60 * MIN);
    expect(nov.monthDays).toBe(30);
  });

  it('counts working days by the calendar across the October clock change', async () => {
    const db = await freshDB();
    const r = await buildReport(db, Date.UTC(2026, 9, 15), Date.UTC(2026, 11, 20));
    expect(r.from).toBe(Date.UTC(2026, 8, 30, 23));
    expect(r.to).toBe(Date.UTC(2026, 10, 1));
    expect(r.workingDays).toBe(22);
    expect(r.monthDays).toBe(31);
    expect(feeShare(r)).toBe(1);
  });

  it('ignores a zone the browser does not know', async () => {
    const db = await freshDB();
    await setPracticeZone(db, 'Europe/Nowhere');
    expect((await buildReport(db, Date.UTC(2026, 11, 15), Date.UTC(2026, 11, 20))).zone).toBe(
      'Europe/London',
    );
  });
});
