import 'fake-indexeddb/auto';
import {
  type FamilyId,
  type MappedTask,
  type MappingList,
  type Observation,
  type WorkflowId,
  zoneTime,
} from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { resolvePage } from './context.ts';
import {
  addFact,
  allFacts,
  DB_NAME,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  record,
  setPracticeZone,
  withdraw,
} from './db.ts';
import { answerFact, fillIn, giveTask, rememberFact, setFillsIn, takeBackTasks } from './fill.ts';
import { mappedUnlessRemembered, readPages, whyTask } from './learn.ts';
import { buildReport } from './report.ts';
import { buildWeek } from './week.ts';

let n = 0;
const MIN = 60_000;
const at = (day: number, hour = 0, minute = 0) =>
  zoneTime('Europe/London', 2026, 12, day, hour, minute);
const NOW = at(22, 18);
const [A, B] = ['xero.a', 'xero.b'];

type Page = [minutes: number, client: string | null, family?: FamilyId, workflow?: WorkflowId];
/** Xero pages open one after another, from ten in the morning. */
const day = (d: number, ...pages: Page[]) => pagesFrom(at(d, 10), ...pages);
function pagesFrom(start: number, ...pages: Page[]): Observation[] {
  let ts = start;
  const out: Observation[] = [
    { kind: 'lifecycle', ts, event: 'sw-start' },
    { kind: 'idle', ts, state: 'active' },
    { kind: 'activeTab', ts, tabId: 1 },
  ];
  for (const [minutes, orgKey, family, workflow = 'other'] of pages) {
    out.push({
      kind: 'context',
      ts,
      tabId: 1,
      provider: family ? (family.split('_')[0] as 'xero') : 'xero',
      orgKey,
      workflow,
      source: orgKey ? 'url' : 'none',
      v: 3,
      taskSource: workflow === 'other' ? 'none' : 'model',
      ...(family ? { family } : {}),
    });
    for (let m = 1; m <= minutes; m++) out.push({ kind: 'checkpoint', ts: ts + m * MIN });
    ts += minutes * MIN;
  }
  out.push({ kind: 'activeTab', ts, tabId: 2 });
  return out;
}

async function mirror(...days: Observation[][]): Promise<MirrorDB> {
  const db = await openMirrorDB(`${DB_NAME}-learn-${++n}`);
  await ensureClient(db, A, 0);
  await ensureClient(db, B, 0);
  await see(db, ...days);
  return db;
}
const see = async (db: MirrorDB, ...days: Observation[][]) => {
  for (const o of days.flat()) await record(db, o);
};
const cell = (d: number, orgKey: string | null, workflow: WorkflowId = 'other') => ({
  day: at(d),
  orgKey,
  workflow,
});
const pages = (db: MirrorDB) => readPages(db, at(1), NOW);
const taskOn = async (db: MirrorDB, d: number, client = A, now = NOW) =>
  (await buildWeek(db, at(d, 12), now)).clients
    .find((c) => c.orgKey === client)
    ?.lines.filter((l) => l.day === at(d))
    .map((l) => l.activity);

/** Time of client A on one day moved from one task to another. */
const move = (
  id: string,
  ts: number,
  d: number,
  from: WorkflowId,
  workflow: WorkflowId,
  by?: 'mirror',
) => ({
  kind: 'reassign' as const,
  id,
  ts,
  cell: cell(d, A, from),
  orgKey: A,
  workflow,
  ...(by ? { by } : {}),
});
const undo = (target: string, ts: number) => ({
  kind: 'withdraw' as const,
  id: `undo-${target}`,
  ts,
  target,
});

/** Files for client A on the first, said to be purchases and remembered. */
async function taught() {
  const db = await mirror(day(1, [30, A, 'xero_files']));
  await giveTask(db, [cell(1, A)], 'purchases', at(1, 12), 'xero_files');
  return db;
}

describe('remembering a task for a kind of page', () => {
  it('corrects once, suggests with its reason on the next visit, and is undone', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']));
    const again = (await pages(db)).behind([cell(2, A)]);
    expect(again).toMatchObject({ family: 'xero_files', rule: { to: 'purchases', asks: null } });
    expect(again.rule && whyTask(again.rule)).toBe(
      'You said time on Xero’s files pages is purchases.',
    );
    // It is only a suggestion: the time itself still has no task.
    expect(await taskOn(db, 2)).toEqual(['other']);

    await withdraw(db, (await pages(db)).remembered[0]?.ids ?? []);
    expect((await pages(db)).behind([cell(2, A)]).rule).toBeNull();
    // The answer it came with is an answer of its own, and stays.
    expect(await taskOn(db, 1)).toEqual(['purchases']);
  });

  it('holds no client, and gives none to time without one, in any application or profile', async () => {
    const db = await taught();
    const [rule] = (await allFacts(db)).filter((f) => f.kind === 'task-rule');
    expect(JSON.stringify(rule)).not.toContain(A);
    await see(db, day(2, [30, null, 'xero_files']), day(3, [30, B, 'quickbooks_attachments']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect((await buildReport(db, NOW, NOW)).toCheckMs).toBe(30 * MIN);
    expect((await pages(db)).behind([cell(3, B)]).rule).toBeNull();
    expect(await taskOn(db, 3, B)).toEqual(['other']);
    // Another browser profile has a database of its own.
    const other = await mirror(day(2, [30, A, 'xero_files']));
    expect((await pages(other)).remembered).toEqual([]);
  });

  it('never makes a rule of a move to another client', async () => {
    const db = await mirror(day(1, [30, A, 'xero_files']), day(2, [30, A, 'xero_files']));
    for (const d of [1, 2])
      await addFact(db, {
        kind: 'reassign',
        id: `m${d}`,
        ts: at(d, 12),
        cell: cell(d, A),
        orgKey: B,
        workflow: 'other',
      });
    await see(db, day(3, [30, A, 'xero_files']));
    expect((await pages(db)).remembered).toEqual([]);
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 3)).toEqual(['other']);
  });

  it('is offered only for time all on one kind of page', async () => {
    const db = await mirror(
      day(1, [30, A, 'xero_files'], [1, A, 'xero_home']),
      day(2, [30, A, 'xero_files'], [1, A]),
      day(3, [30, A, 'xero_files'], [5, A, undefined, 'sales'], [5, A, 'xero_files']),
    );
    const { behind } = await pages(db);
    expect(behind([cell(1, A)]).family).toBeNull();
    expect(behind([cell(2, A)]).family).toBeNull();
    expect(behind([cell(3, A)]).family).toBe('xero_files');
    expect(behind([]).family).toBeNull();
  });

  it('asks when two answers disagree, and stops after two that contradict it', async () => {
    const db = await taught();
    await see(db, ...[2, 3, 4].map((d) => day(d, [30, A, 'xero_files'])));
    await giveTask(db, [cell(2, A)], 'sales', at(2, 12), 'xero_files');
    const asked = (await pages(db)).behind([cell(4, A)]).rule;
    expect(asked && whyTask(asked)).toMatch(/two different things.*so Mirror asks/);
    await giveTask(db, [cell(3, A)], 'sales', at(3, 12));
    expect((await pages(db)).behind([cell(4, A)]).rule).toMatchObject({ to: 'sales', asks: null });

    const once = await taught();
    await see(once, ...[2, 3, 4].map((d) => day(d, [30, A, 'xero_files'])));
    await giveTask(once, [cell(2, A)], 'sales', at(2, 12));
    expect((await pages(once)).remembered).toHaveLength(1);
    // Later than the time being looked at, and about earlier time: it still counts.
    await addFact(once, answerFact('xero_files', 'other', 'unsupported', at(3, 12)));
    expect((await readPages(once, NOW, NOW)).remembered).toEqual([]);
  });

  it('goes with the answer it was given with, once all of that is undone', async () => {
    const db = await mirror(day(1, [30, A, 'xero_files']), day(2, [30, A, 'xero_files']));
    await giveTask(db, [cell(1, A), cell(2, A)], 'purchases', at(2, 12), 'xero_files');
    const ids = (await allFacts(db)).flatMap((f) => (f.kind === 'reassign' ? [f.id] : []));
    expect(ids).toHaveLength(2);
    await withdraw(db, ids.slice(0, 1));
    expect((await pages(db)).remembered).toHaveLength(1);
    await withdraw(db, ids.slice(1));
    expect((await pages(db)).remembered).toEqual([]);
  });

  it('takes an undone fill as said against that task only, whenever it was filled in', async () => {
    const fills = async (task: WorkflowId) => {
      const db = await mirror(day(1, [30, A, 'xero_files']), day(2, [30, A, 'xero_files']));
      for (const d of [1, 2]) await addFact(db, move(`f${d}`, at(3), d, 'other', task, 'mirror'));
      await addFact(db, rememberFact('xero_files', 'purchases', at(4)));
      for (const d of [1, 2]) await addFact(db, undo(`f${d}`, at(4 + d)));
      return (await readPages(db, NOW, NOW)).remembered;
    };
    expect(await fills('sales')).toHaveLength(1);
    expect(await fills('purchases')).toEqual([]);
  });

  it('hears nothing against it when a changed task is changed back', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']));
    await addFact(db, move('fill', at(2, 12), 2, 'other', 'purchases', 'mirror'));
    await addFact(db, move('away', at(2, 13), 2, 'purchases', 'sales'));
    await addFact(db, move('back', at(2, 14), 2, 'sales', 'purchases'));
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', at(3)));
    expect((await pages(db)).remembered).toHaveLength(1);
  });

  it('forgets on request, and moves no time that was placed', async () => {
    const db = await taught();
    const before = await buildReport(db, NOW, NOW);
    await addFact(db, { kind: 'forget-learning', id: 'f', ts: at(1, 13) });
    const after = await buildReport(db, NOW, NOW);
    expect(after.byWorkflow).toEqual(before.byWorkflow);
    expect(await taskOn(db, 1)).toEqual(['purchases']);
    expect((await pages(db)).remembered).toEqual([]);
    await see(db, day(2, [30, A, 'xero_files']));
    // What it had learned of the application is forgotten as well.
    expect((await buildReport(db, NOW, NOW)).noTask[0]?.suggestion).toBeNull();
    await giveTask(db, [cell(2, A)], 'sales', at(2, 12), 'xero_files');
    expect((await pages(db)).remembered).toMatchObject([{ to: 'sales', asks: null }]);
  });
});

describe('a task Mirror recognised', () => {
  it('is no longer Mirror’s once the person has given another', async () => {
    const db = await mirror(day(1, [30, A, 'xero_projects', 'sales']));
    expect((await pages(db)).behind([cell(1, A, 'sales')]).recognised).toBe(true);
    await addFact(db, move('m', at(1, 12), 1, 'sales', 'purchases'));
    expect((await pages(db)).behind([cell(1, A, 'purchases')])).toMatchObject({
      family: 'xero_projects',
      recognised: false,
    });
  });

  it('is not given by a mapping where the person asked for another', async () => {
    const validation = { pages: 'made-up' as const, on: '2026-12-01', tried: 5, right: 5 };
    const list = (task: MappedTask): MappingList => ({
      current: 2,
      sets: [
        { version: 1, mappings: [] },
        { version: 2, mappings: [{ family: 'xero_files', task, validation }] },
      ],
    });
    const files = resolvePage('https://go.xero.com/Docs/Folders');
    const [asked, never] = [await taught(), await mirror()];
    expect(await mappedUnlessRemembered(async () => asked, files, list('sales'))).toBeNull();
    expect(await mappedUnlessRemembered(async () => asked, files, list('purchases'))).toBe(
      'purchases',
    );
    expect(await mappedUnlessRemembered(async () => never, files, list('sales'))).toBe('sales');
    // The list Mirror ships has none.
    expect(await mappedUnlessRemembered(async () => never, files)).toBeNull();
  });
});

describe('filling in from what was remembered', () => {
  it('does not bring back a rule that was overruled long ago', async () => {
    // Day 252 from the start of December is in the August after.
    const later = at(254, 18);
    const filled = async (overruled: boolean) => {
      const db = await taught();
      await see(db, ...[2, 3, 252].map((d) => day(d, [30, A, 'xero_files'])));
      for (const d of overruled ? [2, 3] : []) await giveTask(db, [cell(d, A)], 'sales', at(d, 12));
      await setFillsIn(db, true);
      await fillIn(db, later);
      return taskOn(db, 252, A, later);
    };
    expect(await filled(false)).toEqual(['purchases']);
    expect(await filled(true)).toEqual(['other']);
  });

  it('leaves alone time the person was asked about and gave no task', async () => {
    for (const said of ['unsure', 'unsupported'] as const) {
      const db = await taught();
      await see(db, day(2, [30, A, 'xero_files']), day(3, [30, A, 'xero_files']));
      await addFact(db, answerFact('xero_files', 'other', said, at(2, 12)));
      await setFillsIn(db, true);
      await fillIn(db, NOW);
      expect(await taskOn(db, 2)).toEqual(['other']);
      // Not being sure says nothing against the task. "None of these" does, so Mirror asks.
      expect(await taskOn(db, 3)).toEqual([said === 'unsure' ? 'purchases' : 'other']);
    }
    // Also where the person's answers for the client would have been enough.
    const days = Array.from({ length: 10 }, (_, k) => k + 1);
    const db = await mirror(...days.map((d) => day(d, [30, A, 'xero_files'])));
    for (const d of days.slice(0, 8)) await giveTask(db, [cell(d, A)], 'purchases', at(d, 12));
    await addFact(db, answerFact('xero_files', 'other', 'unsure', at(9, 12)));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 9)).toEqual(['other']);
    expect(await taskOn(db, 10)).toEqual(['purchases']);
  });

  it('waits to be asked, marks it as Mirror’s, and leaves earlier time alone', async () => {
    const db = await mirror(day(1, [30, A, 'xero_files']), day(2, [30, B, 'xero_files']));
    await giveTask(db, [cell(2, B)], 'purchases', at(2, 12), 'xero_files');
    await see(db, day(3, [30, B, 'xero_files']), day(4, [30, A, 'xero_files'], [2, A]));
    await fillIn(db, NOW);
    expect(await taskOn(db, 3, B)).toEqual(['other']);
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 3, B)).toEqual(['purchases']);
    const filled = (await allFacts(db)).filter((f) => f.kind === 'reassign' && f.by === 'mirror');
    expect(filled).toHaveLength(1);
    // Before it was said, and a day partly on a page nobody has named.
    expect(await taskOn(db, 1)).toEqual(['other']);
    expect(await taskOn(db, 4)).toEqual(['other']);
  });

  it('gives way to what the person said of this client, and never fills in a question', async () => {
    const db = await taught();
    await see(db, day(2, [30, B, 'xero_projects']));
    await giveTask(db, [cell(2, B)], 'payroll', at(2, 12));
    await see(db, day(3, [30, B, 'xero_files']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 3, B)).toEqual(['other']);

    await addFact(db, rememberFact('xero_files', 'sales', at(4)));
    await see(db, day(5, [30, A, 'xero_files']));
    await fillIn(db, NOW);
    expect(await taskOn(db, 5)).toEqual(['other']);
  });

  it('counts one press of undo as one answer against it, and a second ends it', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']), day(3, [30, A, 'xero_files']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    const ids = (await buildReport(db, NOW, NOW)).filling.tasks.flatMap((t) => t.ids);
    expect(ids).toHaveLength(2);
    await takeBackTasks(db, ids);
    expect((await pages(db)).remembered).toHaveLength(1);
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', Date.now() + 1000));
    expect((await pages(db)).remembered).toEqual([]);
  });

  it('asks after one later answer that differs, though it was not to be remembered', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']), day(3, [30, A, 'xero_files']));
    await giveTask(db, [cell(2, A)], 'sales', at(2, 12));
    expect((await pages(db)).behind([cell(3, A)]).rule).toMatchObject({ asks: 'disagree' });
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 3)).toEqual(['other']);
  });

  it('is left to the person where the client and the kind of page point two ways', async () => {
    const days = Array.from({ length: 8 }, (_, k) => k + 1);
    const db = await mirror(...days.map((d) => day(d, [30, A, 'xero_projects'])));
    for (const d of days) await giveTask(db, [cell(d, A)], 'payroll', at(d, 12));
    await see(db, day(9, [30, B, 'xero_files']));
    await giveTask(db, [cell(9, B)], 'purchases', at(9, 12), 'xero_files');
    await see(db, day(10, [30, A, 'xero_files']), day(11, [30, A, 'xero_projects']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 10)).toEqual(['other']);
    expect(await taskOn(db, 11)).toEqual(['payroll']);
  });

  it('chooses no task again for time the person gave none', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']), day(5, [30, A, 'xero_files']));
    await addFact(db, answerFact('xero_files', 'other', 'unsure', at(3)));
    const { behind } = await pages(db);
    expect(behind([cell(2, A)]).declined).toBe(true);
    expect(behind([cell(5, A)]).declined).toBe(false);
  });

  it('fills in nothing on pages they said no task fits, until they name one', async () => {
    // Usual enough in Xero as a whole for Mirror to be sure of it.
    const days = Array.from({ length: 8 }, (_, k) => k + 1);
    const db = await mirror(...days.map((d) => day(d, [30, d % 2 ? A : B, 'xero_projects'])));
    for (const d of days) await giveTask(db, [cell(d, d % 2 ? A : B)], 'purchases', at(d, 12));
    await see(db, day(10, [30, A, 'xero_files']), day(11, [30, 'xero.c', 'xero_files']));
    await ensureClient(db, 'xero.c', 0);
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', at(10, 12)));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 10)).toEqual(['other']);
    expect(await taskOn(db, 11, 'xero.c')).toEqual(['other']);
    // Said twice it ends a rule, and must not start Mirror guessing again.
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', at(11, 12)));
    await see(db, day(12, [30, 'xero.c', 'xero_files']));
    await fillIn(db, NOW);
    expect(await taskOn(db, 12, 'xero.c')).toEqual(['other']);
  });

  it('counts an answer about time beside other time that had one already', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_projects'], [30, A, 'xero_files']));
    // Only the first half hour had been when this was said.
    await giveTask(db, [cell(2, A)], 'payroll', at(2, 10, 30));
    await giveTask(db, [cell(2, A)], 'sales', at(2, 12));
    await see(db, day(3, [30, B, 'xero_files']));
    expect((await pages(db)).behind([cell(3, B)]).rule).toMatchObject({ asks: 'disagree' });
  });

  it('takes an undo and the right task after it as one answer', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']), day(3, [30, A, 'xero_files']));
    await setFillsIn(db, true);
    await fillIn(db, at(3, 9));
    const ids = (await buildReport(db, at(3, 9), at(3, 9))).filling.tasks.flatMap((t) => t.ids);
    expect(ids).toHaveLength(1);
    await takeBackTasks(db, ids);
    await giveTask(db, [cell(2, A)], 'sales', Date.now() + 1000);
    expect((await pages(db)).remembered).toMatchObject([{ to: 'purchases', asks: 'disagree' }]);
  });

  it('fills in work that ran past midnight on both days', async () => {
    const db = await taught();
    await see(db, pagesFrom(at(2, 23), [90, A, 'xero_files']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    expect(await taskOn(db, 2)).toEqual(['purchases']);
    expect(await taskOn(db, 3)).toEqual(['purchases']);
    expect((await buildReport(db, NOW, NOW)).noTask).toEqual([]);
  });

  it('still suggests for later days what one day was declined', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']), day(5, [30, A, 'xero_files']));
    await addFact(db, answerFact('xero_files', 'other', 'unsure', at(3)));
    const cells = [cell(2, A), cell(5, A)];
    const behind = (await pages(db)).behind(cells);
    expect(behind).toMatchObject({ declined: false, rule: { to: 'purchases', asks: null } });
    expect(behind.fresh).toEqual([cells[1]]);
  });

  it('leaves alone what was undone after the time zone changes', async () => {
    const db = await taught();
    await see(db, day(2, [30, A, 'xero_files']));
    await setFillsIn(db, true);
    await fillIn(db, NOW);
    const ids = (await buildReport(db, NOW, NOW)).filling.tasks.flatMap((t) => t.ids);
    await takeBackTasks(db, ids);
    const fills = async () =>
      (await allFacts(db)).filter((f) => f.kind === 'reassign' && f.by === 'mirror').length;
    await fillIn(db, NOW);
    expect(await fills()).toBe(1);
    await setPracticeZone(db, 'Europe/Paris');
    await fillIn(db, NOW);
    expect(await fills()).toBe(1);
  });
});
