import 'fake-indexeddb/auto';
import { type Observation, type ProviderId, type WorkflowId, zoneTime } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import {
  addFact,
  allFacts,
  DB_NAME,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  placeItem,
  record,
  setPracticeZone,
  withdraw,
} from './db.ts';
import { fillIn, fillsIn, giveTask, setFillsIn, takeBack, takeBackTasks } from './fill.ts';
import { loadProfit } from './profit.ts';
import { buildReport } from './report.ts';
import { buildWeek } from './week.ts';

let n = 0;
const MIN = 60_000;
const at = (day: number, hour: number, minute = 0) =>
  zoneTime('Europe/London', 2026, 12, day, hour, minute);
const NOW = at(22, 18);
const [A, B] = ['xero.a', 'xero.b'];

type Page = [minutes: number, orgKey: string | null, provider?: ProviderId, workflow?: WorkflowId];

/** Pages open one after another in one tab. */
function day(start: number, ...pages: Page[]): Observation[] {
  const out: Observation[] = [
    { kind: 'lifecycle', ts: start, event: 'sw-start' },
    { kind: 'idle', ts: start, state: 'active' },
    { kind: 'activeTab', ts: start, tabId: 1 },
  ];
  let ts = start;
  for (const [minutes, orgKey, provider = 'xero', workflow = 'bank_reconciliation'] of pages) {
    const source = orgKey ? 'url' : 'none';
    out.push({ kind: 'context', ts, tabId: 1, provider, orgKey, workflow, source });
    for (let m = 1; m <= minutes; m++) out.push({ kind: 'checkpoint', ts: ts + m * MIN });
    ts += minutes * MIN;
  }
  out.push({ kind: 'activeTab', ts, tabId: 2 });
  return out;
}

async function mirror(...days: Observation[][]): Promise<MirrorDB> {
  const db = await openMirrorDB(`${DB_NAME}-fill-${++n}`);
  await ensureClient(db, A, 0);
  await ensureClient(db, B, 0);
  for (const o of days.flat()) await record(db, o);
  return db;
}

/** A page of receipts between two pages of the same client, on `count` days from the 1st. */
const receipts = (count: number, client = A, from = 1) =>
  Array.from({ length: count }, (_, i) =>
    day(at(from + i, 10), [10, client], [20, null, 'dext', 'purchases'], [10, client]),
  );

const report = (db: MirrorDB) => buildReport(db, NOW, NOW);

/** Accepts everything Mirror suggests, one answer at a time. */
async function agree(db: MirrorDB, count: number) {
  const { checks } = await report(db);
  for (const [k, item] of checks.slice(-count).entries())
    await placeItem(db, item, item.suggestion?.orgKey as string, NOW - 1000 + k);
}

describe('after the practice changes its time zone', () => {
  const madrid = async (db: MirrorDB) => {
    await setPracticeZone(db, 'Europe/Madrid');
    return report(db);
  };

  it('keeps what was learned from answers, and still follows a move', async () => {
    const files = (d: number) => day(at(d, 10), [30, A, 'xero', 'other']);
    const db = await mirror(...receipts(1), files(2), files(3));
    await agree(db, 1);
    const moved = { orgKey: B, workflow: 'purchases' as const };
    const cell = { day: at(1, 0), orgKey: A, workflow: 'purchases' as const };
    await addFact(db, { kind: 'reassign', id: 'm', ts: NOW, cell, ...moved });
    await giveTask(db, [{ day: at(2, 0), orgKey: A, workflow: 'other' }], 'sales', at(2, 12));
    const before = await report(db);
    expect(before.filling.record).toEqual({ right: 0, tried: 1 });
    expect(before.noTask[0]?.suggestion).toBe('sales');
    const after = await madrid(db);
    expect(after.filling.record).toEqual(before.filling.record);
    expect(after.noTask[0]?.suggestion).toBe('sales');
  });

  it('still lists the tasks Mirror filled in, those on the first of the month too', async () => {
    const files = (d: number) => day(at(d, 10), [30, A, 'xero', 'other']);
    const db = await mirror(files(1), files(2));
    for (const d of [1, 2])
      await addFact(db, {
        kind: 'reassign',
        id: `f${d}`,
        ts: at(3, 9),
        cell: { day: at(d, 0), orgKey: A, workflow: 'other' },
        orgKey: A,
        workflow: 'sales',
        by: 'mirror',
      });
    const tasks = [{ provider: 'xero', workflow: 'sales', days: 2, ids: ['f1', 'f2'] }];
    expect((await report(db)).filling.tasks).toEqual(tasks);
    expect((await madrid(db)).filling.tasks).toEqual(tasks);
  });
});

describe('suggestions', () => {
  it('say what they rest on, and get their record from the answers', async () => {
    const db = await mirror(...receipts(6));
    expect((await report(db)).checks[0]).toMatchObject({
      suggestion: { orgKey: A },
      why: 'Client 001 was open before and after it.',
      sure: false,
    });
    await agree(db, 5);
    const { checks, filling } = await report(db);
    expect(checks).toHaveLength(1);
    expect(checks[0]?.why).toMatch(/Right 5 of the last 5 times\.$/);
    expect(checks[0]?.sure).toBe(true);
    expect(filling).toMatchObject({ on: false, ready: false, record: { right: 5, tried: 5 } });
  });

  it('follow a move made on the week page', async () => {
    const db = await mirror(...receipts(1));
    await agree(db, 1);
    await addFact(db, {
      kind: 'reassign',
      id: 'm',
      ts: NOW,
      cell: { day: at(1, 0), orgKey: A, workflow: 'purchases' },
      orgKey: B,
      workflow: 'purchases',
    });
    expect((await report(db)).filling.record).toEqual({ right: 0, tried: 1 });
  });
});

describe('fillIn', () => {
  it('does nothing unless asked, and offers itself once it has been right ten times', async () => {
    const db = await mirror(...receipts(12));
    await agree(db, 10);
    await fillIn(db, NOW);
    const before = await report(db);
    expect(await fillsIn(db)).toBe(false);
    expect(before.checks).toHaveLength(2);
    expect(before.filling).toMatchObject({ on: false, ready: true, ms: 0 });
  });

  it('fills in what it is sure of, marked as its own, and changes no total', async () => {
    const db = await mirror(...receipts(12), day(at(20, 9), [15, null, 'brightpay', 'payroll']));
    await agree(db, 5);
    await setFillsIn(db, true);
    const before = await report(db);
    await fillIn(db, NOW);
    await fillIn(db, NOW);
    const after = await report(db);
    expect(after.activeMs).toBe(before.activeMs);
    // Nothing says whose the time in BrightPay was, so it still waits.
    expect(after.checks.map((c) => c.provider)).toEqual(['brightpay']);
    expect(after.filling.ms).toBe(7 * 20 * MIN);
    expect(after.filling.items).toHaveLength(7);
    expect(after.confirmedMs).toBe(5 * 20 * MIN);
    // Its own answers are not evidence for the next.
    expect(after.filling.record).toEqual(before.filling.record);
    const month = await loadProfit(db, NOW, NOW);
    expect(month?.evidence).toMatchObject({ filledMs: 7 * 20 * MIN, placedByHandMs: 5 * 20 * MIN });
  });

  it('waits until a client opened soon after could no longer change the guess', async () => {
    const db = await mirror(...receipts(6));
    await agree(db, 5);
    await setFillsIn(db, true);
    const just = at(1, 10, 40);
    // Looking back from ten minutes after the first receipts, nothing has settled.
    await fillIn(db, just);
    expect((await report(db)).filling.items).toHaveLength(0);
  });

  it('learns from a fill that was changed, and stops being sure', async () => {
    const db = await mirror(...receipts(9));
    await agree(db, 5);
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    const [first, second] = (await report(db)).filling.items;
    if (!first || !second) throw new Error('nothing was filled in');
    await placeItem(db, first, B, NOW + 1);
    await takeBack(db, second, NOW + 2);
    const after = await report(db);
    expect(after.filling.items).toHaveLength(2);
    expect(after.clients.find((c) => c.orgKey === B)?.ms).toBe(20 * MIN);
    expect(after.filling.record).toEqual({ right: 5, tried: 7 });
    // Taken back stays unplaced, off the list, and is not filled in again.
    await fillIn(db, NOW + 3);
    const again = await report(db);
    expect(again.checks).toHaveLength(0);
    expect(again.filling.items).toHaveLength(2);
    expect(again.toCheckMs).toBe(20 * MIN);
  });

  it('counts the same time once when two pages fill in together', async () => {
    const db = await mirror(...receipts(8));
    await agree(db, 5);
    await setFillsIn(db, true);
    await Promise.all([fillIn(db, NOW), fillIn(db, NOW)]);
    const after = await report(db);
    expect(after.filling.items).toHaveLength(3);
    expect(after.filling.ms).toBe(3 * 20 * MIN);
  });
});

describe('what a suggestion is judged on', () => {
  it('counts one left unplaced against the suggestion', async () => {
    const db = await mirror(...receipts(20));
    await agree(db, 10);
    const { checks } = await report(db);
    for (const [k, item] of checks.entries()) await takeBack(db, item, NOW + k);
    const after = await report(db);
    expect(after.checks).toHaveLength(0);
    expect(after.filling).toMatchObject({ ready: false, record: { right: 10, tried: 20 } });
  });

  it('keeps applications apart, so that each fill can be taken back', async () => {
    const two = (d: number) =>
      day(
        at(d, 10),
        [10, A],
        [20, null, 'dext', 'purchases'],
        [15, null, 'brightpay', 'payroll'],
        [10, A],
      );
    // Nothing was open just before the time in BrightPay, so it takes longer to be sure of.
    const db = await mirror(...Array.from({ length: 14 }, (_, i) => two(i + 1)));
    await agree(db, 24);
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    const { items } = (await report(db)).filling;
    expect(items.map((i) => i.provider).sort()).toEqual(['brightpay', 'brightpay', 'dext', 'dext']);
    const pay = items.find((i) => i.provider === 'brightpay');
    if (!pay) throw new Error('nothing was filled in');
    await takeBack(db, pay, NOW + 1);
    await fillIn(db, NOW + 2);
    const after = await report(db);
    expect(after.toCheckMs).toBe(15 * MIN);
    expect(after.filling.items).toHaveLength(3);
  });
});

describe('time without a task', () => {
  const plain = (d: number, client: string) =>
    day(at(d, 10), [30, client, 'xero', 'other'], [10, client]);

  it('is asked about by application, and the answer is suggested next time', async () => {
    const db = await mirror(plain(1, A), plain(2, B));
    const [item] = (await report(db)).noTask;
    expect(item).toMatchObject({ provider: 'xero', ms: 60 * MIN, clients: 2, suggestion: null });
    await giveTask(db, item?.cells ?? [], 'payroll', NOW);
    expect((await report(db)).noTask).toHaveLength(0);
    for (const o of plain(21, A)) await record(db, o);
    expect((await report(db)).noTask[0]).toMatchObject({ ms: 30 * MIN, suggestion: 'payroll' });
    const week = await buildWeek(db, at(21, 12), NOW);
    expect(week.clients).toHaveLength(1);
  });

  it('is filled in once it is sure, and an undo is kept and learned from', async () => {
    const db = await mirror(...[1, 2, 3, 4, 5, 6].map((d) => plain(d, A)));
    const cells = (await report(db)).noTask[0]?.cells ?? [];
    for (const [k, cell] of cells.entries()) await giveTask(db, [cell], 'payroll', NOW - 1000 + k);
    for (const d of [20, 21, 22]) for (const o of plain(d, A)) await record(db, o);
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    const after = await report(db);
    // Today is left alone: more of it may come.
    expect(after.filling.tasks).toMatchObject([{ provider: 'xero', workflow: 'payroll', days: 2 }]);
    expect(after.noTask[0]?.ms).toBe(30 * MIN);
    await takeBackTasks(db, after.filling.tasks[0]?.ids ?? []);
    await fillIn(db, NOW);
    expect((await report(db)).filling.tasks).toHaveLength(0);
    expect((await allFacts(db)).filter((f) => f.kind === 'withdraw')).toHaveLength(2);
  });

  /** One answer for each of `count` days, given one at a time. */
  async function told(db: MirrorDB, count: number) {
    const cells = (await report(db)).noTask[0]?.cells ?? [];
    expect(cells).toHaveLength(count);
    for (const [k, cell] of cells.entries()) await giveTask(db, [cell], 'payroll', NOW - 1000 + k);
    await setFillsIn(db, true);
  }

  it('counts one press as one answer, however many clients it covers', async () => {
    const days = [1, 2, 3, 4, 5, 6, 7];
    const db = await mirror(...days.map((d) => plain(d, d % 2 ? A : B)));
    await giveTask(db, (await report(db)).noTask[0]?.cells ?? [], 'payroll', NOW - 1000);
    await setFillsIn(db, true);
    for (const o of plain(20, A)) await record(db, o);
    await fillIn(db, NOW);
    const after = await report(db);
    expect(after.filling.tasks).toHaveLength(0);
    expect(after.noTask[0]?.suggestion).toBe('payroll');
  });

  it('does not fill in again what the person gave and then undid', async () => {
    const db = await mirror(...[1, 2, 3, 4, 5, 6, 7, 8].map((d) => plain(d, A)));
    await told(db, 8);
    const mine = (await allFacts(db)).filter((f) => f.kind === 'reassign');
    await withdraw(db, [mine[0]?.id as string]);
    await fillIn(db, NOW);
    const after = await report(db);
    expect(after.filling.tasks).toHaveLength(0);
    expect(after.noTask[0]?.ms).toBe(30 * MIN);
  });

  it('learns the new task when the person changes their own answer', async () => {
    const days = [1, 2, 3, 4, 5, 6, 7, 8];
    const db = await mirror(...days.map((d) => plain(d, A)));
    await told(db, 8);
    for (const d of days)
      await addFact(db, {
        kind: 'reassign',
        id: `to-tax-${d}`,
        ts: NOW + d,
        cell: { day: at(d, 0), orgKey: A, workflow: 'payroll' },
        orgKey: A,
        workflow: 'tax',
      });
    for (const o of plain(20, A)) await record(db, o);
    expect((await report(db)).noTask[0]?.suggestion).toBe('tax');
  });

  it('takes the application from time that is the client’s, not only suggested for it', async () => {
    const turns = Array.from({ length: 6 }, (): Page[] => [
      [3, A, 'xero', 'other'],
      [5, null, 'dext', 'purchases'],
    ]).flat();
    const db = await mirror(day(at(3, 9), ...turns));
    expect((await report(db)).noTask).toMatchObject([{ provider: 'xero', ms: 18 * MIN }]);
  });

  const move = (d: number, from: WorkflowId, workflow: WorkflowId, id = `move-${d}`) => ({
    kind: 'reassign' as const,
    id,
    ts: NOW + d,
    cell: { day: at(d, 0), orgKey: A, workflow: from },
    orgKey: A,
    workflow,
  });

  it('does not fill in a task it could not show to be undone', async () => {
    const db = await mirror(
      ...[1, 2, 3, 4, 5, 6].map((d) => plain(d, A)),
      ...[7, 8, 9, 10, 11, 12].map((d) => plain(d, B)),
    );
    const cells = (await report(db)).noTask[0]?.cells ?? [];
    for (const [k, c] of cells.entries()) await giveTask(db, [c], 'payroll', NOW - 1000 + k);
    await setFillsIn(db, true);
    for (const o of plain(16, A)) await record(db, o);
    // Moved to a client that was not open in any application that day.
    await addFact(db, {
      kind: 'reassign',
      id: 'moved',
      ts: NOW,
      cell: { day: at(16, 0), orgKey: A, workflow: 'other' },
      orgKey: B,
      workflow: 'other',
    });
    await fillIn(db, NOW);
    const filled = (await allFacts(db)).filter((f) => f.kind === 'reassign' && f.by);
    expect(filled).toHaveLength((await report(db)).filling.tasks.length);
  });

  it('leaves alone what the person said has no task', async () => {
    const db = await mirror(...[1, 2, 3, 4, 5, 6, 7, 8].map((d) => plain(d, A)));
    await told(db, 8);
    await addFact(db, move(3, 'payroll', 'other'));
    await fillIn(db, NOW + 100);
    const after = await report(db);
    expect(after.filling.tasks).toHaveLength(0);
    expect(after.noTask[0]?.ms).toBe(30 * MIN);
  });

  it('keeps the person’s later answer when the other days are undone', async () => {
    const db = await mirror(...[1, 2, 3, 4, 5, 6].map((d) => plain(d, A)));
    await told(db, 6);
    for (const d of [15, 16, 17]) for (const o of plain(d, A)) await record(db, o);
    await fillIn(db, NOW);
    expect((await report(db)).filling.tasks).toMatchObject([{ days: 3 }]);
    await addFact(db, move(16, 'payroll', 'tax'));
    const [filled] = (await report(db)).filling.tasks;
    expect(filled?.days).toBe(2);
    await takeBackTasks(db, filled?.ids ?? []);
    const week = await buildWeek(db, at(16, 12), NOW);
    const tax = week.clients[0]?.lines.filter((l) => l.activity === 'tax');
    expect(tax?.reduce((s, l) => s + l.ms, 0)).toBe(30 * MIN);
  });

  it('needs to have learned about every application in the time', async () => {
    const db = await mirror(...[1, 2, 3, 4, 5, 6].map((d) => plain(d, A)));
    await told(db, 6);
    for (const o of day(at(15, 9), [32, A, 'xero', 'other'], [28, A, 'dext', 'other']))
      await record(db, o);
    await fillIn(db, NOW);
    const after = await report(db);
    expect(after.filling.tasks).toHaveLength(0);
    expect(after.noTask[0]?.ms).toBe(60 * MIN);
  });
});

it('does not place time again that the person placed and then undid on the week page', async () => {
  const db = await mirror(...receipts(8));
  await agree(db, 7);
  await setFillsIn(db, true);
  // The one left waiting is given to a client, then not.
  const [left] = (await report(db)).checks;
  const d = new Date(left?.start as number).getDate();
  await addFact(db, {
    kind: 'reassign',
    id: 'mine',
    ts: NOW,
    cell: { day: at(d, 0), orgKey: null, workflow: 'purchases' },
    orgKey: B,
    workflow: 'purchases',
  });
  expect((await report(db)).checks).toHaveLength(0);
  await withdraw(db, ['mine']);
  await fillIn(db, NOW);
  const after = await report(db);
  expect(after.filling.items).toHaveLength(0);
  expect(after.checks).toHaveLength(1);
});

it('leaves time alone that was split between tasks before it had a client', async () => {
  const db = await mirror(...receipts(8));
  await agree(db, 7);
  await setFillsIn(db, true);
  const [left] = (await report(db)).checks;
  const d = new Date(left?.start as number).getDate();
  await addFact(db, {
    kind: 'split',
    id: 'split',
    ts: NOW,
    cell: { day: at(d, 0), orgKey: null, workflow: 'purchases' },
    activity: 'chasing_documents',
    ms: 5 * MIN,
  });
  await fillIn(db, NOW);
  expect((await report(db)).filling.items).toHaveLength(0);
});
