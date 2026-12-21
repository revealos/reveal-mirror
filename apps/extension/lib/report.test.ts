import 'fake-indexeddb/auto';
import type { Observation } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import {
  addFact,
  addResolution,
  DB_NAME,
  dismiss,
  ensureClient,
  openMirrorDB,
  record,
  setFee,
  setLabel,
  setPracticeZone,
  setTargetPence,
  setWeeklyHours,
} from './db.ts';
import { buildReport, feeShare, monthStart, pounds, reportCsv, summaryRows } from './report.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-report-${++n}`);
const MIN = 60_000;
const HOUR = 60 * MIN;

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
    await setFee(db, 'xero.aaa', 30_000);
    await setFee(db, 'xero.bbb', 9_000);
    const r = await buildReport(db, dec, now);

    expect(r.title).toBe('December 2026');
    expect(r.range).toBe('1–18 Dec');
    expect(r.current).toBe(true);
    expect(r.placedMs).toBe(180 * MIN + 70 * MIN);
    expect(r.toCheckMs).toBe(20 * MIN);
    expect(r.activeMs).toBe(r.placedMs + r.toCheckMs);

    // Only the part of each monthly fee for the days so far counts while the month is running.
    const share = (now - monthStart(dec)) / (monthStart(dec, 1) - monthStart(dec));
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

    await dismiss(db, item.id);
    const hidden = await buildReport(db, dec, now);
    expect(hidden.checks).toHaveLength(0);
    expect(hidden.toCheckMs).toBe(20 * MIN);

    await addResolution(db, { start: item.start, end: item.end, orgKey: 'xero.bbb' });
    const placed = await buildReport(db, dec, now);
    expect(placed.toCheckMs).toBe(0);
    expect(placed.clients.find((c) => c.name === 'Client 002')?.ms).toBe(90 * MIN);
    expect(placed.confirmedMs).toBe(20 * MIN);
  });

  it('counts clients below the target the user set', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000);
    await setFee(db, 'xero.bbb', 9_000);
    await setTargetPence(db, 5_000);
    const r = await buildReport(db, dec, now);
    expect(r.targetPence).toBe(5_000);
    expect(r.below).toEqual({ below: 1, of: 2 });
  });

  it('shows a past month in full, with the whole fee', async () => {
    const { db, nov, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000);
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

describe('summaryRows', () => {
  it('shows the busiest clients, combines the rest and totals', async () => {
    const { db, dec, now } = await seed();
    await setFee(db, 'xero.aaa', 30_000);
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
});

describe('reportCsv', () => {
  it('writes one row per client and escapes formulas', async () => {
    const { db, dec, now } = await seed();
    await setLabel(db, 'xero.bbb', '=HYPERLINK("x")');
    await setFee(db, 'xero.bbb', 9_000);
    const csv = reportCsv(await buildReport(db, dec, now));
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Client,Name,Software,Hours,Monthly fee (£),Per hour (£)');
    expect(lines.find((l) => l.startsWith('Client 002'))).toMatch(
      /^Client 002,"'=HYPERLINK\(""x""\)",xero,1\.17,90\.00,\d+\.\d\d$/,
    );
    expect(lines).toContain('Client 001,Harbour Bakery,xero,3.00,,');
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
