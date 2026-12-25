import 'fake-indexeddb/auto';
import {
  checkCall,
  type FamilyId,
  MAPPINGS,
  type Observation,
  type WorkflowId,
  zoneTime,
} from '@mirror/core';
import { expect, it } from 'vitest';
import { answersKept, correctionBody } from './answers.ts';
import {
  addFact,
  DB_NAME,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  record,
  setLabel,
  withdraw,
} from './db.ts';
import { answerFact, fillIn, giveTask, rememberFact, setFillsIn } from './fill.ts';

let n = 0;
const MIN = 60_000;
const ZONE = 'Europe/London';
const at = (day: number, hour = 0) => zoneTime(ZONE, 2026, 12, day, hour);
const CLIENT = 'xero.planted-key';
const NAME = 'Planted Client A';

/** Half an hour a day on one kind of page. */
function visit(d: number, family?: FamilyId, workflow: WorkflowId = 'other'): Observation[] {
  const ts = at(d, 10);
  return [
    { kind: 'lifecycle', ts, event: 'sw-start' },
    { kind: 'activeTab', ts, tabId: 1 },
    {
      kind: 'context',
      ts,
      tabId: 1,
      provider: 'xero',
      orgKey: CLIENT,
      workflow,
      source: 'url',
      v: 3,
      taskSource: workflow === 'other' ? 'none' : 'model',
      ...(family ? { family } : {}),
    },
    ...Array.from({ length: 30 }, (_, m) => ({
      kind: 'checkpoint' as const,
      ts: ts + (m + 1) * MIN,
    })),
    { kind: 'activeTab', ts: ts + 30 * MIN, tabId: 2 },
  ];
}
async function mirror(...visits: Observation[][]): Promise<MirrorDB> {
  const db = await openMirrorDB(`${DB_NAME}-answers-${++n}`);
  await ensureClient(db, CLIENT, 0);
  await setLabel(db, CLIENT, NAME);
  for (const o of visits.flat()) await record(db, o);
  return db;
}
const cell = (d: number, workflow: WorkflowId = 'other') => ({
  day: at(d),
  orgKey: CLIENT,
  workflow,
});
const body = (db: MirrorDB, period = '2026-12') => correctionBody(db, period, ZONE);
const days = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

it('counts tasks given on one kind of page, and the service would take it as it is', async () => {
  const db = await mirror(...days(1, 4).map((d) => visit(d, 'xero_files')));
  for (const d of days(1, 4)) await giveTask(db, [cell(d)], 'purchases', at(d, 12));
  const sent = await body(db);
  expect(sent).toEqual({
    v: 1,
    rows: [
      {
        provider: 'xero',
        family: 'xero_files',
        mapping: 1,
        suggested: 'other',
        confirmed: 'purchases',
        band: 'none',
        reason: 'wrong',
        n: 4,
      },
    ],
  });
  const token = 'a'.repeat(43);
  const call = { op: 'put', token, n: 1, consent: 1, purpose: 'correction', period: '2026-12' };
  expect(checkCall({ ...call, body: sent })).not.toBeNull();
  for (const secret of [CLIENT, 'planted', NAME, `${at(1)}`, 'http', '/'])
    expect(JSON.stringify(sent)).not.toContain(secret);
});

it('says nothing without an answer, and never counts silence or what was filled in', async () => {
  const db = await mirror(...days(1, 9).map((d) => visit(d, 'xero_files')));
  expect(await body(db)).toBeNull();
  await giveTask(db, [cell(1)], 'purchases', at(1, 12), 'xero_files');
  await setFillsIn(db, true);
  await fillIn(db, at(12));
  // Eight days filled in by Mirror and left as they are: one answer was given.
  expect(await body(db)).toBeNull();
  expect(await answersKept(db, '2026-12')).toEqual({ counted: 0, few: 1, over: 0, elsewhere: 0 });
});

it('holds back what is too rare, undone, forgotten or about other pages, and says how many', async () => {
  const db = await mirror(
    ...days(1, 3).map((d) => visit(d, 'xero_files')),
    ...days(4, 5).map((d) => visit(d, 'xero_home')),
    ...days(6, 9).map((d) => visit(d)),
  );
  for (const d of days(1, 3)) await giveTask(db, [cell(d)], 'purchases', at(d, 12));
  for (const d of days(4, 9)) await giveTask(db, [cell(d)], 'reporting', at(d, 12));
  expect((await body(db))?.rows.map((r) => r.family)).toEqual(['xero_files']);
  expect(await answersKept(db, '2026-12')).toEqual({ counted: 3, few: 2, over: 0, elsewhere: 4 });
  // What was remembered is not another answer.
  await addFact(db, rememberFact('xero_files', 'purchases', at(9, 13)));
  expect((await body(db))?.rows[0]?.n).toBe(3);

  const facts = await db.getAll('facts');
  await withdraw(
    db,
    facts.flatMap((f) => (f.kind === 'reassign' && f.ts === at(1, 12) ? [f.id] : [])),
  );
  expect(await body(db)).toBeNull();
  expect(await body(db, '2026-11')).toBeNull();
});

it('counts the last of several changes to the same time', async () => {
  const db = await mirror(...days(1, 3).map((d) => visit(d, 'xero_files')));
  const move = (d: number, hour: number, from: WorkflowId, workflow: WorkflowId) =>
    addFact(db, {
      kind: 'reassign',
      id: `m${d}-${hour}`,
      ts: at(d, hour),
      cell: cell(d, from),
      orgKey: CLIENT,
      workflow,
    });
  for (const d of days(1, 3)) {
    await move(d, 12, 'other', 'sales');
    await move(d, 13, 'sales', 'purchases');
    await move(d, 14, 'purchases', 'reporting');
  }
  expect((await body(db))?.rows).toMatchObject([
    { suggested: 'other', confirmed: 'reporting', n: 3 },
  ]);
});

it('sends an answer with the version of the mappings that made the suggestion', async () => {
  const db = await mirror();
  for (const d of days(1, 3)) {
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', at(d, 12)));
    await addFact(db, answerFact('xero_files', 'purchases', 'right', at(d, 13)));
    await addFact(db, answerFact('xero_files', 'sales', 'right', at(d, 14)));
  }
  const shipped = { ...MAPPINGS };
  const validation = { pages: 'real' as const, on: '2027-01-04', tried: 5, right: 5 };
  try {
    MAPPINGS.current = 2;
    MAPPINGS.sets = [
      ...shipped.sets,
      { version: 2, mappings: [{ family: 'xero_files', task: 'purchases', validation }] },
    ];
    const rows = (await body(db))?.rows ?? [];
    expect(rows.map((r) => [r.suggested, r.mapping, r.band]).sort()).toEqual([
      ['other', 1, 'none'],
      ['purchases', 2, 'high'],
      ['sales', 2, 'low'],
    ]);
  } finally {
    Object.assign(MAPPINGS, shipped);
  }
});

it('drops everything from before the person asked Mirror to forget', async () => {
  const db = await mirror(...days(1, 4).map((d) => visit(d, 'xero_files')));
  for (const d of days(1, 4)) await giveTask(db, [cell(d)], 'purchases', at(d, 12));
  await addFact(db, { kind: 'forget-learning', id: 'f', ts: at(5) });
  expect(await body(db)).toBeNull();
});

it('counts one press once, and no more than the most', async () => {
  const db = await mirror(...days(1, 25).map((d) => visit(d, 'xero_files')));
  await giveTask(
    db,
    days(1, 3).map((d) => cell(d)),
    'purchases',
    at(25, 12),
  );
  expect(await body(db)).toBeNull();
  for (const d of days(4, 25)) await giveTask(db, [cell(d)], 'purchases', at(25, 13) + d);
  expect((await body(db))?.rows[0]?.n).toBe(20);
  expect(await answersKept(db, '2026-12')).toEqual({ counted: 20, few: 0, over: 3, elsewhere: 0 });
});

it('keeps confirmed, unsure, unsupported and corrected answers apart', async () => {
  const db = await mirror(...days(1, 3).map((d) => visit(d, 'xero_projects', 'purchases')));
  for (const d of days(1, 3)) {
    await addFact(db, answerFact('xero_files', 'purchases', 'right', at(d, 12)));
    // Pressed twice in a day.
    await addFact(db, answerFact('xero_files', 'purchases', 'right', at(d, 13)));
    await addFact(db, answerFact('xero_files', 'other', 'unsure', at(d, 14)));
    await addFact(db, answerFact('xero_files', 'other', 'unsupported', at(d, 15)));
    await addFact(db, {
      kind: 'reassign',
      id: `m${d}`,
      ts: at(d, 16),
      cell: cell(d, 'purchases'),
      orgKey: CLIENT,
      workflow: 'filing',
    });
  }
  const rows = (await body(db))?.rows ?? [];
  expect(
    rows.map((r) => [r.family, r.suggested, r.confirmed, r.band, r.reason, r.n]).sort(),
  ).toEqual([
    ['xero_files', 'other', 'other', 'none', 'no_answer', 3],
    ['xero_files', 'other', 'other', 'none', 'unsupported', 3],
    ['xero_files', 'purchases', 'purchases', 'low', 'confirmed', 3],
    ['xero_projects', 'purchases', 'other', 'low', 'unsupported', 3],
  ]);
});
