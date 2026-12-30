import 'fake-indexeddb/auto';
import { correctedWork, dayStart, type Observation, PROVIDERS, zoneTime } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { choiceName, clientChoices } from './choices.ts';
import { clientNamed, forgetNamed, nameAndJoin } from './clients/directory.ts';
import {
  allFacts,
  DB_NAME,
  dismiss,
  ensureClient,
  openMirrorDB,
  placeItem,
  record,
  restore,
  setLabel,
  unplace,
  withdraw,
} from './db.ts';
import { addElsewhere } from './elsewhere.ts';
import { takeBack } from './fill.ts';
import { buildReport } from './report.ts';
import { PROVIDER_LABELS, placeSitting, todaySummary } from './summary.ts';
import { buildWeek } from './week.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-working-${++n}`);
const MIN = 60_000;
const ZONE = 'Europe/London';
const NINE = zoneTime(ZONE, 2026, 11, 12, 9, 0);

const beat = (ts: number, input = true): Observation => ({ kind: 'checkpoint', ts, v: 4, input });
const context = (ts: number, tabId: number, over: Partial<Observation> = {}): Observation =>
  ({
    kind: 'context',
    ts,
    tabId,
    provider: 'taxdome',
    orgKey: null,
    workflow: 'practice',
    source: 'none',
    v: 4,
    taskSource: 'address',
    ...over,
  }) as Observation;
const SAID = {
  kind: 'working',
  ts: NINE,
  tabId: 1,
  provider: 'taxdome',
  orgKey: 'xero.a',
} as const;
const NOT_ALLOWED = { provider: null, workflow: 'other', taskSource: 'none' } as const;

/**
 * Three hours in an application that never shows the client, broken up by a page Mirror may not
 * see: five minutes there and four away, over and over.
 */
const broken = (): Observation[] => [
  { kind: 'lifecycle', ts: NINE, event: 'sw-start' },
  { kind: 'idle', ts: NINE, state: 'active' },
  context(NINE, 1),
  context(NINE, 2, NOT_ALLOWED),
  ...Array.from({ length: 20 }, (_, k): Observation[] => [
    { kind: 'activeTab', ts: NINE + k * 9 * MIN, tabId: 1 },
    { kind: 'activeTab', ts: NINE + (k * 9 + 5) * MIN, tabId: 2 },
  ]).flat(),
  ...Array.from({ length: 180 }, (_, m) => beat(NINE + (m + 1) * MIN)),
];
const NOON = NINE + 180 * MIN;
/** Just after the last checkpoint, which says whether the minute before it was in use. */
const NOW = NOON + 1;

async function withLog(log: readonly Observation[]) {
  const db = await freshDB();
  for (const o of log) await record(db, o);
  await ensureClient(db, 'xero.a', NINE);
  await setLabel(db, 'xero.a', 'Harbour Bakery');
  return db;
}

describe('broken-up work in an application that never shows the client', () => {
  it('accounts for all of it: what was measured, and what Mirror could not see', async () => {
    const r = await buildReport(await withLog(broken()), NOW, NOW);
    expect(r.toCheckMs / MIN).toBe(100);
    expect(r.checks).toHaveLength(1);
    expect(r.elsewhere.map((d) => [d.day, d.ms / MIN])).toEqual([[dayStart(NINE, ZONE), 80]]);
    expect(r.activeMs / MIN).toBe(100);
  });

  it('gives the client and the task in one answer, which can be undone', async () => {
    const db = await withLog(broken());
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    if (!item) throw new Error('nothing to check');
    expect(item.tasks).toEqual(['practice']);
    const keys = await placeItem(db, item, 'xero.a', NOON, 'sales');
    const after = await buildReport(db, NOW, NOW);
    expect(after.checks).toEqual([]);
    expect(after.toCheckMs).toBe(0);
    expect(after.byWorkflow).toEqual([{ workflow: 'sales', ms: 100 * MIN }]);
    expect(after.clients[0]).toMatchObject({ orgKey: 'xero.a', ms: 100 * MIN });
    // The week and the timesheet read the same answer.
    const week = await buildWeek(db, NOW, NOW);
    expect(week.clients[0]?.lines).toMatchObject([
      { workflow: 'sales', activity: 'sales', source: 'recorded', ms: 100 * MIN },
    ]);
    await unplace(db, keys);
    const back = await buildReport(db, NOW, NOW);
    expect(back.checks[0]).toMatchObject({ id: item.id, ms: item.ms });
    expect(back.byWorkflow).toEqual([{ workflow: 'practice', ms: 100 * MIN }]);
  });

  it('suggests the same task next time, for the client and in the application', async () => {
    const db = await withLog(broken());
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    if (!item) throw new Error('nothing to check');
    expect(item.taskFor('xero.a')).toBeNull();
    await placeItem(db, item, 'xero.a', NOON, 'sales');
    const next = NOON + 60 * MIN;
    for (const o of [
      { kind: 'activeTab', ts: next, tabId: 1 } as const,
      beat(next + 1),
      ...Array.from({ length: 20 }, (_, m) => beat(next + (m + 1) * MIN)),
    ])
      await record(db, o);
    const later = await buildReport(db, NOON, next + 20 * MIN);
    expect(later.checks[0]?.taskFor('xero.a')).toBe('sales');
    expect(later.checks[0]?.taskFor('xero.b')).toBe('sales');
  });

  it('keeps tasks as measured where the pages gave several', async () => {
    const log = [...broken(), context(NINE + 2 * MIN, 1, { workflow: 'settings' })];
    const db = await withLog(log);
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    if (!item) throw new Error('nothing to check');
    expect(item.tasks).toEqual(['settings', 'practice']);
    expect(item.taskFor('xero.a')).toBeNull();
    await placeItem(db, item, 'xero.a', NOON);
    const { byWorkflow } = await buildReport(db, NOW, NOW);
    expect(byWorkflow.map((w) => [w.workflow, w.ms / MIN])).toEqual([
      ['settings', 98],
      ['practice', 2],
    ]);
  });

  it('leaves an item out, and puts it back exactly as it was', async () => {
    const db = await withLog(broken());
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    if (!item) throw new Error('nothing to check');
    const keys = await takeBack(db, item, NOON);
    expect((await buildReport(db, NOW, NOW)).checks).toEqual([]);
    await unplace(db, keys);
    await restore(db, item.id);
    expect((await buildReport(db, NOW, NOW)).checks[0]?.id).toBe(item.id);
    expect(await db.count('resolutions')).toBe(0);
  });
});

describe('time outside the allowed applications', () => {
  const first = async (db: Awaited<ReturnType<typeof withLog>>, now = NOW) =>
    (await buildReport(db, now, now)).elsewhere[0];

  it('is added as work once, without touching what was measured, and can be undone', async () => {
    const db = await withLog(broken());
    const item = await first(db);
    if (!item) throw new Error('nothing elsewhere');
    const id = await addElsewhere(db, item, { orgKey: 'xero.a', activity: 'sales' }, NOON);
    const after = await buildReport(db, NOW, NOW);
    expect(after.elsewhere).toEqual([]);
    expect(after.activeMs / MIN).toBe(180);
    expect(after.manualMs / MIN).toBe(80);
    expect(after.toCheckMs / MIN).toBe(100);
    const week = await buildWeek(db, NOW, NOW);
    expect([week.ms / MIN, week.replacedMs]).toEqual([180, 0]);
    await withdraw(db, [id]);
    expect((await first(db))?.ms).toBe(item.ms);
  });

  it('can be added in part, and is not asked about again', async () => {
    const db = await withLog(broken());
    const item = await first(db);
    if (!item) throw new Error('nothing elsewhere');
    await addElsewhere(db, item, { orgKey: null, activity: 'review', ms: 30 * MIN }, NOON);
    const after = await buildReport(db, NOW, NOW);
    expect(after.elsewhere).toEqual([]);
    expect(after.internalMs / MIN).toBe(30);
  });

  it('stays left out, while what comes later that day is asked about', async () => {
    const db = await withLog(broken());
    const item = await first(db);
    if (!item) throw new Error('nothing elsewhere');
    await dismiss(db, item);
    expect(await first(db)).toBeUndefined();
    for (let m = 1; m <= 40; m++) await record(db, beat(NOON + m * MIN));
    const later = await first(db, NOW + 40 * MIN);
    expect(later).toMatchObject({ day: item.day, ms: 40 * MIN, spans: [{ start: NOON }] });
  });

  it('puts back only what was last left out that day', async () => {
    const db = await withLog(broken());
    const morning = await first(db);
    if (!morning) throw new Error('nothing elsewhere');
    expect(await dismiss(db, morning)).toBeUndefined();
    for (let m = 1; m <= 40; m++) await record(db, beat(NOON + m * MIN));
    const now = NOW + 40 * MIN;
    const later = await first(db, now);
    if (!later) throw new Error('nothing later');
    const before = await dismiss(db, later);
    expect(await first(db, now)).toBeUndefined();
    await restore(db, later.id, before);
    expect((await first(db, now))?.ms).toBe(40 * MIN);
  });

  it('is counted once with a call entered afterwards for the same times', async () => {
    const db = await withLog(broken());
    const item = await first(db);
    if (!item) throw new Error('nothing elsewhere');
    const call = { kind: 'manual' as const, id: 'call', ts: NOON + 1, day: item.day };
    const at = { start: NINE + 5 * MIN, ms: 4 * MIN, activity: 'client_contact' as const };
    const total = async () => {
      const work = correctedWork([], await allFacts(db), item.day, NOW, ZONE);
      return [work.lines.reduce((s, l) => s + l.ms, 0) / MIN, work.overlapMs / MIN];
    };
    const id = await addElsewhere(db, item, { orgKey: 'xero.a', activity: 'sales' }, NOON);
    await db.add('facts', { ...call, ...at, orgKey: 'xero.b' });
    expect(await total()).toEqual([80, 4]);
    await withdraw(db, [id]);
    // Half of it added leaves room for the call beside it.
    await addElsewhere(db, item, { orgKey: 'xero.a', activity: 'sales', ms: 40 * MIN }, NOON);
    expect(await total()).toEqual([44, 0]);
  });

  it('leaves out what the person already entered for those times', async () => {
    const db = await withLog(broken());
    const start = NINE + 30 * MIN;
    await db.add('facts', {
      kind: 'manual',
      id: 'call',
      ts: NOON,
      day: dayStart(NINE, ZONE),
      start,
      ms: 60 * MIN,
      orgKey: 'xero.a',
      activity: 'client_contact',
    });
    expect((await first(db))?.ms).toBe(52 * MIN);
  });

  it('is not worth a word under a quarter of an hour, and splits at midnight', async () => {
    const eleven = zoneTime(ZONE, 2026, 11, 12, 23, 30);
    const log: Observation[] = [
      context(eleven, 2, NOT_ALLOWED),
      { kind: 'activeTab', ts: eleven, tabId: 2 },
      ...Array.from({ length: 41 }, (_, m) => beat(eleven + m * MIN)),
    ];
    const db = await withLog(log);
    const now = eleven + 40 * MIN + 1;
    const { elsewhere } = await buildReport(db, now, now);
    expect(elsewhere.map((d) => d.ms / MIN)).toEqual([30]);
    expect((await todaySummary(db, now)).elsewhereMs).toBe(0);
  });
});

describe('saying who and what from the panel', () => {
  const opening = (minutes: number): Observation[] => [
    { kind: 'activeTab', ts: NINE, tabId: 1 },
    context(NINE, 1),
    ...Array.from({ length: minutes }, (_, m) => beat(NINE + (m + 1) * MIN)),
  ];
  const at = (m: number) => NINE + m * MIN;

  it('asks while no client is shown, and says how much time came before', async () => {
    const db = await withLog(opening(40));
    expect((await todaySummary(db, at(40))).current).toMatchObject({
      clientRef: null,
      shown: false,
      suggested: null,
      beforeMs: 40 * MIN,
    });
  });

  it('places the time before and after, for that client and task', async () => {
    const db = await withLog(opening(40));
    await placeSitting(db, 'xero.a', { page: 'practice', said: 'sales' }, at(40));
    await record(db, {
      kind: 'working',
      ts: at(40),
      tabId: 1,
      provider: 'taxdome',
      orgKey: 'xero.a',
      workflow: 'sales',
    });
    for (let m = 41; m <= 60; m++) await record(db, beat(at(m)));
    const s = await todaySummary(db, at(60));
    expect(s.current).toMatchObject({
      clientLabel: 'Harbour Bakery',
      workflow: 'sales',
      shown: false,
      usualTask: 'sales',
      beforeMs: 0,
      msOnClientToday: 60 * MIN,
    });
    expect(s.toCheckMs).toBe(0);
    const r = await buildReport(db, at(60), at(60));
    expect(r.checks).toEqual([]);
    expect(r.byWorkflow).toEqual([{ workflow: 'sales', ms: 60 * MIN }]);
  });

  it('leaves earlier time alone where another client’s work came in between', async () => {
    const db = await withLog([
      ...opening(60),
      context(at(20), 1, { orgKey: 'xero.b', source: 'url' }),
      context(at(30), 1),
    ]);
    const s = await todaySummary(db, at(60));
    expect(s.current?.beforeMs).toBe(30 * MIN);
    await placeSitting(db, 'xero.a', { page: 'practice', said: 'practice' }, at(60));
    const r = await buildReport(db, at(60), at(60));
    expect(r.toCheckMs).toBe(20 * MIN);
  });
});

describe('the time just before', () => {
  const run = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, m) => beat(NINE + (from + m + 1) * MIN));
  const at = (m: number) => NINE + m * MIN;
  const start = (): Observation[] => [
    { kind: 'activeTab', ts: NINE, tabId: 1 },
    context(NINE, 1),
    ...run(0, 30),
  ];
  const before = async (db: Awaited<ReturnType<typeof withLog>>, now: number) =>
    (await todaySummary(db, now)).current?.beforeMs;
  const give = (db: Awaited<ReturnType<typeof withLog>>, now: number) =>
    placeSitting(db, 'xero.a', { page: 'practice', said: 'practice' }, now);

  it('is not what the person moved to another client on the week page', async () => {
    const db = await withLog([...start(), ...run(30, 45)]);
    await ensureClient(db, 'xero.b', NINE);
    await db.add('facts', {
      kind: 'reassign',
      id: 'move',
      ts: at(30),
      cell: { day: dayStart(NINE, ZONE), orgKey: null, workflow: 'practice' },
      orgKey: 'xero.b',
      workflow: 'practice',
    });
    expect(await before(db, at(45))).toBe(15 * MIN);
    await give(db, at(45));
    const { clients } = await buildReport(db, at(45), at(45));
    expect(clients.map((c) => [c.orgKey, c.ms / MIN]).sort()).toEqual([
      ['xero.a', 15],
      ['xero.b', 30],
    ]);
  });

  it('is not what the person left out', async () => {
    const db = await withLog(start());
    const [item] = (await buildReport(db, at(30), at(30))).checks;
    if (!item) throw new Error('nothing to check');
    await takeBack(db, item, at(30));
    for (const o of run(30, 45)) await record(db, o);
    expect(await before(db, at(45))).toBe(15 * MIN);
    await give(db, at(45));
    expect((await buildReport(db, at(45), at(45))).clients[0]?.ms).toBe(15 * MIN);
  });

  it('starts at midnight, as it says', async () => {
    const eleven = zoneTime(ZONE, 2026, 11, 12, 23, 0);
    const db = await withLog([
      { kind: 'activeTab', ts: eleven, tabId: 1 },
      context(eleven, 1),
      ...Array.from({ length: 90 }, (_, m) => beat(eleven + (m + 1) * MIN)),
    ]);
    const now = eleven + 90 * MIN;
    expect(await before(db, now)).toBe(30 * MIN);
    await give(db, now);
    const placed = await db.getAll('resolutions');
    expect(placed.map((p) => [p.start, p.end])).toEqual([[eleven + 60 * MIN, now]]);
  });

  it('suggests the client by its number in the list, where it is joined to one there', async () => {
    const db = await withLog([]);
    const oak = (await clientNamed(db, 'Oak Ltd', NINE))?.client;
    await ensureClient(db, 'xero.oak', NINE);
    await nameAndJoin(db, 'xero.oak', 'Oak Ltd', NINE);
    const inXero = { provider: 'xero', orgKey: 'xero.oak', source: 'url' } as const;
    for (const o of [
      { kind: 'activeTab', ts: NINE, tabId: 1 } as const,
      context(NINE, 1, inXero),
      ...run(0, 5),
      context(at(5) + 1, 1),
      ...run(5, 7),
    ])
      await record(db, o);
    const { current } = await todaySummary(db, at(7));
    expect(current).toMatchObject({ clientRef: null, suggested: oak?.ref });
    expect((await clientChoices(db)).map((c) => c.client)).toContain(current?.suggested);
  });
});

describe('a client the person names', () => {
  it('is added once, and is the one that has the name already', async () => {
    const db = await withLog([]);
    expect((await clientNamed(db, ' harbour  bakery '))?.client.orgKey).toBe('xero.a');
    // Pressed twice at once, it is still one client.
    const [oak, again] = await Promise.all([
      clientNamed(db, 'Oak Ltd', NINE),
      clientNamed(db, 'Oak Ltd', NINE),
    ]);
    expect(oak).toMatchObject({ client: { label: 'Oak Ltd', ref: 2 }, added: true });
    expect(again).toEqual({ ...oak, added: false });
    expect(await clientNamed(db, '  ')).toBeNull();
    expect(await clientChoices(db)).toEqual([
      { client: 1, name: 'Harbour Bakery' },
      { client: 2, name: 'Oak Ltd' },
    ]);
  });

  it('goes again when the answer it was added for is undone, unless something is about it', async () => {
    const db = await withLog(broken());
    const add = async (name: string) => (await clientNamed(db, name, NINE))?.client.orgKey ?? '';
    const [typo, placed, said, entered, withdrawn] = [
      await add('Oka Ltd'),
      await add('Elm Ltd'),
      await add('Ash Ltd'),
      await add('Fir Ltd'),
      await add('Yew Ltd'),
    ];
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    const away = (await buildReport(db, NOW, NOW)).elsewhere[0];
    if (!item || !away) throw new Error('missing');
    await placeItem(db, item, placed, NOON);
    await record(db, { ...SAID, ts: NOON, orgKey: said });
    await addElsewhere(db, away, { orgKey: entered, activity: 'sales' }, NOON);
    const id = await addElsewhere(db, away, { orgKey: withdrawn, activity: 'sales' }, NOON);
    await withdraw(db, [id]);
    for (const key of [typo, placed, said, entered, withdrawn, 'xero.a'])
      await forgetNamed(db, key);
    expect((await db.getAll('clients')).map((c) => c.label).sort()).toEqual([
      'Ash Ltd',
      'Elm Ltd',
      'Fir Ltd',
      'Harbour Bakery',
    ]);
  });

  it('is joined to a page given the same name later, so its time is counted together', async () => {
    const db = await withLog(broken());
    const oak = (await clientNamed(db, 'Oak Ltd', NINE))?.client;
    const [item] = (await buildReport(db, NOW, NOW)).checks;
    if (!item || !oak) throw new Error('missing');
    await placeItem(db, item, oak.orgKey, NOON, 'sales');
    expect((await buildReport(db, NOW, NOW)).clients[0]).toMatchObject({
      label: 'Oak Ltd',
      provider: 'taxdome',
    });
    await ensureClient(db, 'xero.oak', NOON);
    expect(await nameAndJoin(db, 'xero.oak', 'Oak Ltd', NOON)).toBe(true);
    const { clients, allClients } = await buildReport(db, NOW, NOW);
    expect(clients.map((c) => [c.label, c.ms / MIN])).toEqual([['Oak Ltd', 100]]);
    expect(allClients.map(choiceName)).toEqual(['Harbour Bakery', 'Oak Ltd']);
  });
});

it('a covered entry adds only its own time to the figures', async () => {
  const facts = [
    {
      kind: 'manual',
      id: 'x',
      ts: 1,
      day: dayStart(NINE, ZONE),
      start: null,
      ms: 10 * MIN,
      orgKey: null,
      activity: 'review',
      covers: [{ start: NINE, end: NINE + 90 * MIN }],
    },
  ];
  const work = correctedWork([], facts, dayStart(NINE, ZONE), NOON, ZONE);
  expect(work.lines.map((l) => l.ms / MIN)).toEqual([10]);
  expect(await allFacts(await freshDB())).toEqual([]);
});

describe('every application Mirror supports', () => {
  const apps = PROVIDERS.map((p) => p.id);

  it.each(apps)(
    '%s: a client and a task can be given, while working and afterwards',
    async (id) => {
      const page = { provider: id } as Partial<Observation>;
      const db = await withLog([
        { kind: 'activeTab', ts: NINE, tabId: 1 },
        context(NINE, 1, page),
        ...Array.from({ length: 30 }, (_, m) => beat(NINE + (m + 1) * MIN)),
      ]);
      const now = NINE + 30 * MIN;
      const [item] = (await buildReport(db, now, now)).checks;
      expect(item).toMatchObject({ provider: id, ms: 30 * MIN });
      if (!item) return;
      expect(PROVIDER_LABELS[id]).toBeTruthy();
      const keys = await placeItem(db, item, 'xero.a', now, 'tax');
      const row = { workflow: 'tax', ms: 30 * MIN };
      expect((await buildReport(db, now, now)).byWorkflow).toEqual([row]);
      await unplace(db, keys);
      await record(db, {
        kind: 'working',
        ts: NINE,
        tabId: 1,
        provider: id,
        orgKey: 'xero.a',
        workflow: 'tax',
      });
      const said = await buildReport(db, now, now);
      expect(said.checks).toEqual([]);
      expect(said.byWorkflow).toEqual([row]);
    },
  );
});
