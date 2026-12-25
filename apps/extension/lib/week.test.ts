import 'fake-indexeddb/auto';
import { type Correction, type Observation, zoneTime } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import {
  addFact,
  DB_NAME,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  record,
  setBudget,
  setLabel,
} from './db.ts';
import { linkClients } from './plan-entries.ts';
import { buildWeek, lastCompleteWeek, minutes, timesheetCsv, weekToShow } from './week.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-week-${++n}`);
const MIN = 60_000;
const HOUR = 60 * MIN;
const LONDON = 'Europe/London';
const MON = zoneTime(LONDON, 2026, 12, 14);
const at = (day: number, hour: number, minute = 0) =>
  zoneTime(LONDON, 2026, 12, 14 + day, hour, minute);
const LATER = zoneTime(LONDON, 2026, 12, 23, 12);

/** `length` minutes of work in one tab, with a checkpoint every minute. */
function session(start: number, length: number, orgKey: string | null): Observation[] {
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
      workflow: 'bank_reconciliation',
      source: orgKey ? 'url' : 'none',
    },
    ...Array.from(
      { length },
      (_, i): Observation => ({ kind: 'checkpoint', ts: start + (i + 1) * MIN }),
    ),
    { kind: 'focus', ts: start + length * MIN, windowFocused: false },
  ];
}

async function log(db: MirrorDB, ...sessions: Observation[][]) {
  for (const o of sessions.flat()) await record(db, o);
}

let id = 0;
type Without<T> = T extends Correction ? Omit<T, 'id' | 'ts'> : never;
const correction = (c: Without<Correction>): Correction =>
  ({ ...c, id: `c${++id}`, ts: at(7, 0) + id }) as Correction;

/** The worked example: Alder 165 minutes against 120, Birch 75 against 90, Cedar 35 with none. */
async function fixture() {
  const db = await freshDB();
  for (const key of ['alder', 'birch', 'cedar']) await ensureClient(db, key, MON);
  await setLabel(db, 'alder', 'Alder Ltd');
  await log(
    db,
    session(at(0, 9), 110, 'alder'),
    session(at(1, 14), 55, 'alder'),
    session(at(2, 9), 45, 'birch'),
    session(at(2, 11), 30, 'birch'),
    session(at(3, 10), 35, 'cedar'),
  );
  await setBudget(db, 'alder', { period: 'week', minutes: 120 });
  await setBudget(db, 'birch', { period: 'week', minutes: 90 });
  return db;
}

describe('buildWeek', () => {
  it('totals the worked example', async () => {
    const w = await buildWeek(await fixture(), MON, LATER);
    expect(w.ms).toBe(275 * MIN);
    expect(w.clients.map((c) => [c.orgKey, c.ms / MIN])).toEqual([
      ['alder', 165],
      ['birch', 75],
      ['cedar', 35],
    ]);
    // Birch's spare 15 minutes do not offset Alder's 45 over.
    expect(w.overBudget).toEqual({ clients: 1, ms: 45 * MIN });
    expect(w.clients.find((c) => c.orgKey === 'cedar')?.overMs).toBeNull();
    expect(w.lead.text).toBe(
      'One client went over its weekly budget, by 45m in all. Worth a look at what the extra time went on.',
    );
    expect(w.lead.basis).toEqual(['Client 001 · Alder Ltd: 2h 45m against 2h 00m']);
  });

  it('counts a return after a break as a visit', async () => {
    const w = await buildWeek(await fixture(), MON, LATER);
    expect(w.clients.map((c) => c.visits)).toEqual([2, 2, 1]);
    expect(w.returnVisits).toBe(2);
  });

  it('drops excluded time from every total', async () => {
    const db = await fixture();
    await addFact(
      db,
      correction({
        kind: 'exclude',
        cell: { day: at(3, 0), orgKey: 'cedar', workflow: 'bank_reconciliation' },
        ms: null,
      }),
    );
    const w = await buildWeek(db, MON, LATER);
    expect(w.ms).toBe(240 * MIN);
    expect(w.clients).toHaveLength(2);
    expect(w.excludedMs).toBe(35 * MIN);
  });

  it('keeps a split after reloading, and the day total with it', async () => {
    const db = await fixture();
    const split = correction({
      kind: 'split',
      cell: { day: MON, orgKey: 'alder', workflow: 'bank_reconciliation' },
      activity: 'finding_invoices',
      ms: 45 * MIN,
    });
    await addFact(db, split);
    const w = await buildWeek(db, MON, LATER);
    expect(w.byDay[0]).toBe(110 * MIN);
    expect(w.clients[0]?.lines.map((l) => [l.activity, l.source, l.ms / MIN])).toContainEqual([
      'finding_invoices',
      'allocated',
      45,
    ]);
    expect(w.changes.map((c) => c.id)).toEqual([split.id]);

    await addFact(db, correction({ kind: 'withdraw', target: split.id }));
    const undone = await buildWeek(db, MON, LATER);
    expect(undone.changes).toEqual([]);
    expect(undone.clients[0]?.lines.every((l) => l.source === 'recorded')).toBe(true);
  });

  it('shows offline work for no client apart from time to check', async () => {
    const db = await fixture();
    await log(db, session(at(4, 9), 20, null));
    await addFact(
      db,
      correction({
        kind: 'manual',
        day: at(4, 0),
        start: null,
        ms: 30 * MIN,
        orgKey: null,
        activity: 'other',
      }),
    );
    const w = await buildWeek(db, MON, LATER);
    expect(w.toCheck.ms).toBe(20 * MIN);
    expect(w.internal.ms).toBe(30 * MIN);
    expect(w.placedMs).toBe(275 * MIN);
    expect(w.ms).toBe(325 * MIN);
  });

  it('labels a week still running and leaves out the comparison', async () => {
    const db = await fixture();
    const w = await buildWeek(db, MON, at(2, 10));
    expect(w.current).toBe(true);
    expect(w.to).toBe(at(2, 10));
    expect(w.previousMs).toBeNull();
    expect(w.ms).toBe((110 + 55 + 45) * MIN);
  });

  it('opens on the last complete week', () => {
    expect(lastCompleteWeek(at(2, 10), LONDON)).toBe(MON - 7 * 24 * HOUR);
    expect(lastCompleteWeek(at(7, 0), LONDON)).toBe(MON);
  });

  it('says so when nothing was recorded', async () => {
    const w = await buildWeek(await freshDB(), MON, LATER);
    expect(w.ms).toBe(0);
    expect(w.clients).toEqual([]);
    expect(w.lead.text).toBe('No time this week.');
  });

  it('has seven days and one hour less in the week the clocks go forward', async () => {
    const w = await buildWeek(await freshDB(), zoneTime(LONDON, 2026, 3, 25), LATER);
    expect(w.days).toHaveLength(7);
    expect(w.end - w.from).toBe(7 * 24 * HOUR - HOUR);
    expect(w.range).toBe('23–29 Mar 2026');
  });

  it('writes a timesheet without names unless asked', async () => {
    const w = await buildWeek(await fixture(), MON, LATER);
    const plain = timesheetCsv(w, false).trim().split('\r\n');
    expect(plain[0]).toBe('Date,Client,Task,Activity,Hours,Minutes,Source');
    expect(plain[1]).toBe(
      '2026-12-14,Client 001,Bank reconciliation,Bank reconciliation,1.83,110,Measured',
    );
    expect(plain.join('\n')).not.toContain('Alder');
    const named = timesheetCsv(w, true).trim().split('\r\n');
    expect(named[1]).toBe(
      '2026-12-14,Client 001,Alder Ltd,Bank reconciliation,Bank reconciliation,1.83,110,Measured',
    );
  });

  it('gives a timesheet whose minutes add up to the week', async () => {
    const db = await freshDB();
    for (const key of ['alder', 'birch', 'cedar']) await ensureClient(db, key, MON);
    // Three pieces of 10 minutes 25 seconds: 31 minutes in all, not 30.
    for (const [k, key] of ['alder', 'birch', 'cedar'].entries()) {
      const start = at(0, 9 + k);
      await log(db, session(start, 10, key).slice(0, -1), [
        { kind: 'checkpoint', ts: start + 10 * MIN + 25_000 },
        { kind: 'lifecycle', ts: start + 10 * MIN + 25_000, event: 'sw-start' },
      ]);
    }
    const w = await buildWeek(db, MON, LATER);
    const rows = timesheetCsv(w, false).trim().split('\r\n').slice(1);
    const total = rows.reduce((sum, row) => sum + Number(row.split(',').at(-2)), 0);
    expect(total).toBe(Math.round(w.ms / MIN));
    expect(total).toBe(31);
  });

  it('opens on the last complete week, or this one when that has nothing in it', async () => {
    const zone = LONDON;
    const inWeek = at(2, 12);
    expect(await weekToShow(await fixture(), at(9, 12), zone)).toBe(MON);
    expect(await weekToShow(await fixture(), inWeek, zone)).toBe(MON);
  });

  it('formats whole minutes', () => {
    expect(minutes(12_000)).toBe('<1m');
    expect(minutes(0)).toBe('0m');
    expect(minutes(45 * MIN)).toBe('45m');
    expect(minutes(150 * MIN)).toBe('2h 30m');
  });
});

describe('what is worth a look in a week', () => {
  it('names the client that took much more than the week before, and what it went on', async () => {
    const db = await freshDB();
    for (const key of ['alder', 'birch']) await ensureClient(db, key, MON);
    await log(
      db,
      session(at(-7, 9), 60, 'alder'),
      session(at(-6, 9), 200, 'birch'),
      session(at(0, 9), 200, 'alder'),
      session(at(1, 9), 210, 'birch'),
      session(at(2, 9), 20, 'alder'),
    );
    const week = await buildWeek(db, MON, LATER);
    expect(week.lead.text).toBe(
      'Client 001 took 2h 40m more than the week before. Was that extra work, or work that comes round at this time?',
    );
    expect(week.lead.basis[0]).toMatch(/^3h 40m against 1h 00m\. It went on /);
    expect(week.lead.basis[1]).toContain('fewer days');
  });

  it('says how long went on documents, and nothing of a first week or one still running', async () => {
    const db = await freshDB();
    await ensureClient(db, 'alder', MON);
    await log(db, session(at(0, 9), 200, 'alder'));
    expect((await buildWeek(db, MON, LATER)).grew).toBeNull();
    expect((await buildWeek(db, MON, at(1, 12))).grew).toBeNull();
    await addFact(
      db,
      correction({
        kind: 'split',
        cell: { day: at(0, 0), orgKey: 'alder', workflow: 'bank_reconciliation' },
        activity: 'chasing_documents',
        ms: 150 * MIN,
      }),
    );
    expect((await buildWeek(db, MON, LATER)).lead).toEqual({
      text: '2h 30m went on finding and chasing documents, for one client. Is it the same few each time?',
      basis: [
        'Client 001: 2h 30m',
        'There is time on only 1 day this week, so this is only part of the picture.',
      ],
    });
  });

  it('counts entries linked as one client together, in both weeks', async () => {
    const db = await freshDB();
    for (const key of ['alder', 'alder-too', 'birch']) await ensureClient(db, key, MON);
    await log(db, session(at(-7, 9), 300, 'alder-too'), session(at(0, 9), 310, 'alder'));
    expect((await buildWeek(db, MON, LATER)).grew?.fromMs).toBe(0);
    await linkClients(db, 'alder', 'alder-too', 'one');
    expect((await buildWeek(db, MON, LATER)).grew).toBeNull();
    await log(db, session(at(1, 9), 200, 'alder-too'));
    const week = await buildWeek(db, MON, LATER);
    expect(week.grew).toMatchObject({ orgKey: 'alder', ms: 510 * MIN, fromMs: 300 * MIN });
    expect(week.lead.basis[0]).toMatch(/^8h 30m against 5h 00m/);
  });

  it('claims nothing that time still without a client could explain', async () => {
    const db = await freshDB();
    await ensureClient(db, 'alder', MON);
    await log(db, session(at(-7, 9), 300, null), session(at(0, 9), 310, 'alder'));
    expect((await buildWeek(db, MON, LATER)).grew).toBeNull();
  });
});
