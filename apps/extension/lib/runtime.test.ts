import 'fake-indexeddb/auto';
import type { Observation } from '@mirror/core';
import { RECORD_VERSION } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { contextObservation, resolvePage } from './context.ts';
import {
  allFacts,
  clientRef,
  DB_NAME,
  deleteEverything,
  deviceKey,
  ensureClient,
  markState,
  nameClient,
  observationsBetween,
  openMirrorDB,
  record,
  setLabel,
  setRunState,
} from './db.ts';
import { orgKey } from './hash.ts';
import { formatDuration, todaySummary } from './summary.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-test-${++n}`);

describe('orgKey', () => {
  it('is stable for one device and differs between devices', async () => {
    const a = new Uint8Array(32).fill(1);
    const b = new Uint8Array(32).fill(2);
    const k1 = await orgKey(a, 'xero', '!K7PQ!');
    expect(k1).toMatch(/^xero\.[A-Za-z0-9_-]{16}$/);
    expect(await orgKey(a, 'xero', '!K7PQ!')).toBe(k1);
    expect(await orgKey(b, 'xero', '!K7PQ!')).not.toBe(k1);
    expect(await orgKey(a, 'xero', '!K7PR!')).not.toBe(k1);
  });

  it('never contains the original code', async () => {
    const k = await orgKey(new Uint8Array(32), 'xero', '!K7PQ!');
    expect(k).not.toContain('K7PQ');
  });
});

describe('resolvePage', () => {
  it('keeps only provider, code, area of work and a published kind of record', () => {
    expect(resolvePage('https://go.xero.com/app/!K7PQ!/bills/list/draft?x=1')).toEqual({
      provider: 'xero',
      urlCode: '!K7PQ!',
      workflow: 'purchases',
      record: null,
    });
    const id = '1f0c9d2e-4b5a-4c3d-9e8f-0a1b2c3d4e5f';
    expect(resolvePage(`https://go.xero.com/app/!K7PQ!/invoicing/view/${id}`)?.record).toEqual({
      type: 'invoice',
      code: id,
    });
  });

  it('stores a record only as its kind and a hashed key', () => {
    const page = resolvePage(
      'https://go.xero.com/app/!K7PQ!/invoicing/view/1f0c9d2e-4b5a-4c3d-9e8f-0a1b2c3d4e5f',
    );
    const o = contextObservation(1, 7, page, 'u', null, { source: 'address' }, 'xero.hashed');
    expect(o.record).toEqual({ type: 'invoice', key: 'xero.hashed' });
    expect(JSON.stringify(o)).not.toContain('1f0c9d2e');
    expect(contextObservation(1, 7, page, 'u', null).record).toBeUndefined();
  });

  it('ignores pages that are not enabled providers', () => {
    expect(resolvePage('https://example.com/app/!K7PQ!/x')).toBeNull();
    expect(resolvePage(undefined)).toBeNull();
    expect(resolvePage('chrome://newtab/')).toBeNull();
  });

  it('prefers the address, then the page, then unknown', () => {
    const page = resolvePage('https://go.xero.com/BankRec/BankRec.aspx');
    expect(contextObservation(1, 7, page, 'u', 'p')).toMatchObject({ orgKey: 'u', source: 'url' });
    expect(contextObservation(1, 7, page, null, 'p')).toMatchObject({
      orgKey: 'p',
      source: 'page',
    });
    expect(contextObservation(1, 7, page, null, null)).toMatchObject({
      orgKey: null,
      source: 'none',
    });
    expect(contextObservation(1, 7, null, null, 'p')).toMatchObject({
      provider: null,
      orgKey: null,
    });
  });

  it('keeps where the task came from, and the model only when it recognised the task', () => {
    const page = resolvePage('https://go.xero.com/app/!K7PQ!/workspace');
    expect(contextObservation(1, 7, page, null, null)).toMatchObject({
      v: RECORD_VERSION,
      taskSource: 'none',
    });
    expect(
      contextObservation(1, 7, page, null, null, { source: 'layout', model: 'm' }),
    ).not.toHaveProperty('model');
    expect(
      contextObservation(1, 7, page, null, null, { source: 'model', model: 'm' }),
    ).toMatchObject({ taskSource: 'model', model: 'm' });
    expect(
      contextObservation(1, 7, null, null, null, { source: 'model', model: 'm' }),
    ).toMatchObject({ taskSource: 'none' });
  });
});

describe('local database', () => {
  it('stores observations and reads them back by time', async () => {
    const db = await freshDB();
    for (const ts of [30, 10, 20]) await record(db, { kind: 'checkpoint', ts });
    expect((await observationsBetween(db, 10, 30)).map((o) => o.ts)).toEqual([10, 20]);
  });

  it('keeps one device key', async () => {
    const db = await freshDB();
    const k = await deviceKey(db);
    expect(k).toHaveLength(32);
    expect(await deviceKey(db)).toEqual(k);
  });

  it('numbers clients in order of first sight and keeps labels local', async () => {
    const db = await freshDB();
    expect((await ensureClient(db, 'xero.a', 1)).ref).toBe(1);
    expect((await ensureClient(db, 'xero.b', 2)).ref).toBe(2);
    expect((await ensureClient(db, 'xero.a', 3)).ref).toBe(1);
    await setLabel(db, 'xero.b', '  Harbour Bakery  ');
    expect((await db.get('clients', 'xero.b'))?.label).toBe('Harbour Bakery');
    await setLabel(db, 'xero.b', '');
    expect((await db.get('clients', 'xero.b'))?.label).toBeUndefined();
    expect(clientRef(7)).toBe('Client 007');
  });

  it('names a client by its number, and a blank name takes the name away', async () => {
    const db = await freshDB();
    await ensureClient(db, 'xero.a', 1);
    await ensureClient(db, 'xero.b', 2);
    expect(await nameClient(db, 2, ' Harbour Bakery ')).toBe(true);
    expect((await db.get('clients', 'xero.b'))?.label).toBe('Harbour Bakery');
    expect((await db.get('clients', 'xero.a'))?.label).toBeUndefined();
    expect(await nameClient(db, 3, 'Nobody')).toBe(false);
    // Kept whole, however long, as on the dashboard.
    await nameClient(db, 2, 'x'.repeat(500));
    expect((await db.get('clients', 'xero.b'))?.label).toHaveLength(500);
    await nameClient(db, 2, ' ');
    expect((await db.get('clients', 'xero.b'))?.label).toBeUndefined();
  });

  it('deletes everything, including the device key', async () => {
    const db = await freshDB();
    await deviceKey(db);
    await record(db, { kind: 'checkpoint', ts: 1 });
    await ensureClient(db, 'xero.a', 1);
    await deleteEverything(db);
    expect(await db.count('observations')).toBe(0);
    expect(await db.count('clients')).toBe(0);
    expect(await db.get('meta', 'deviceKey')).toBeUndefined();
  });

  it('survives being closed and reopened, as after a worker restart', async () => {
    const name = `${DB_NAME}-restart`;
    const first = await openMirrorDB(name);
    await record(first, { kind: 'checkpoint', ts: 5 });
    first.close();
    const second = await openMirrorDB(name);
    expect(await second.count('observations')).toBe(1);
  });
});

describe('todaySummary', () => {
  it('reports today’s time and what is happening now', async () => {
    const db = await freshDB();
    const day = new Date(2026, 11, 18, 9, 0, 0).getTime();
    const s = (sec: number) => day + sec * 1000;
    const client = await ensureClient(db, 'xero.a', day);
    await setLabel(db, client.orgKey, 'Harbour Bakery');
    const log: Observation[] = [
      { kind: 'lifecycle', ts: s(0), event: 'sw-start' },
      {
        kind: 'context',
        ts: s(0),
        tabId: 1,
        provider: 'xero',
        orgKey: 'xero.a',
        workflow: 'bank_reconciliation',
        source: 'url',
      },
      { kind: 'activeTab', ts: s(0), tabId: 1 },
      { kind: 'focus', ts: s(0), windowFocused: true },
      ...Array.from(
        { length: 10 },
        (_, i): Observation => ({ kind: 'checkpoint', ts: s(60 * (i + 1)) }),
      ),
      {
        kind: 'context',
        ts: s(600),
        tabId: 1,
        provider: 'xero',
        orgKey: null,
        workflow: 'transactions',
        source: 'none',
      },
      { kind: 'checkpoint', ts: s(660) },
    ];
    for (const o of log) await record(db, o);

    const summary = await todaySummary(db, s(670));
    expect(summary.activeMs).toBe(670_000);
    expect(summary.placedMs).toBe(600_000);
    expect(summary.toCheckMs).toBe(70_000);
    expect(summary.clientCount).toBe(1);
    expect(summary.current).toMatchObject({
      attribution: 'inferred',
      clientName: null,
      workflow: 'transactions',
    });

    const earlier = await todaySummary(db, s(590));
    expect(earlier.current).toMatchObject({
      clientName: 'Client 001',
      clientRef: 1,
      clientLabel: 'Harbour Bakery',
      ownLabel: 'Harbour Bakery',
      msOnClientToday: 590_000,
    });
    // The practice owner's name shows where the person gave none, and their own comes first.
    const stored = await db.get('clients', client.orgKey);
    if (!stored) throw new Error('no client');
    await db.put('clients', { ...stored, sharedLabel: 'Harbour Bakery Ltd' });
    expect((await todaySummary(db, s(590))).current?.clientLabel).toBe('Harbour Bakery');
    await nameClient(db, 1, '');
    expect((await todaySummary(db, s(590))).current).toMatchObject({
      clientLabel: 'Harbour Bakery Ltd',
      ownLabel: null,
    });
  });

  it('keeps a mark pressed as the page changes with the client it was pressed on', async () => {
    const db = await freshDB();
    const t = new Date(2026, 11, 18, 9, 0, 0).getTime();
    for (const key of ['xero.a', 'xero.b']) await ensureClient(db, key, t);
    const open = (ts: number, orgKey: string): Observation => ({
      kind: 'context',
      ts,
      tabId: 1,
      provider: 'xero',
      orgKey,
      workflow: 'sales',
      source: 'url',
    });
    for (const o of [
      { kind: 'lifecycle', ts: t, event: 'sw-start' },
      open(t, 'xero.a'),
      { kind: 'activeTab', ts: t, tabId: 1 },
      { kind: 'focus', ts: t, windowFocused: true },
      open(t + 60_000, 'xero.b'),
    ] as Observation[])
      await record(db, o);
    expect((await todaySummary(db, t + 59_000)).current?.clientRef).toBe(1);
    // By now the other client is open.
    const shown = { client: 1, workflow: 'sales' as const };
    expect(await markState(db, shown, 'done', t + 61_000)).toBe(true);
    expect((await todaySummary(db, t + 62_000)).current).toMatchObject({
      clientRef: 2,
      state: null,
    });
    expect(await allFacts(db)).toEqual([
      { kind: 'state', ts: t + 61_000, orgKey: 'xero.a', workflow: 'sales', state: 'done' },
    ]);
    // Dropped for a client no longer known, as after everything is deleted.
    await deleteEverything(db);
    expect(await markState(db, shown, 'done', t + 63_000)).toBe(false);
    expect(await allFacts(db)).toEqual([]);
  });

  it('shows no state given to an earlier run as the one of the work in front', async () => {
    const db = await freshDB();
    const t = new Date(2026, 11, 18, 9, 0, 0).getTime();
    await ensureClient(db, 'xero.a', t);
    for (const o of [
      { kind: 'lifecycle', ts: t, event: 'sw-start' },
      {
        kind: 'context',
        ts: t,
        tabId: 1,
        provider: 'xero',
        orgKey: 'xero.a',
        workflow: 'sales',
        source: 'url',
      },
      { kind: 'activeTab', ts: t, tabId: 1 },
      { kind: 'focus', ts: t, windowFocused: true },
      { kind: 'checkpoint', ts: t + 60_000 },
      { kind: 'checkpoint', ts: t + 120_000 },
      { kind: 'checkpoint', ts: t + 180_000 },
      { kind: 'checkpoint', ts: t + 240_000 },
    ] as Observation[])
      await record(db, o);
    const run = { orgKey: 'xero.a', workflow: 'sales' as const, end: t + 60_000 };
    await markState(db, { client: 1, workflow: 'sales' }, 'done', t + 60_000);
    await setRunState(db, run, 'waiting_client', t + 240_000);
    expect((await todaySummary(db, t + 250_000)).current?.state).toBeNull();
    await setRunState(db, { ...run, end: t + 240_000 }, 'paused', t + 245_000);
    expect((await todaySummary(db, t + 250_000)).current?.state).toBe('paused');
  });

  it('shows nothing as current once the browser has left the enabled site', async () => {
    const db = await freshDB();
    const t = new Date(2026, 11, 18, 9, 0, 0).getTime();
    for (const o of [
      { kind: 'lifecycle', ts: t, event: 'sw-start' },
      {
        kind: 'context',
        ts: t,
        tabId: 1,
        provider: 'xero',
        orgKey: 'xero.a',
        workflow: 'sales',
        source: 'url',
      },
      { kind: 'activeTab', ts: t, tabId: 1 },
      { kind: 'focus', ts: t, windowFocused: true },
      {
        kind: 'context',
        ts: t + 30_000,
        tabId: 1,
        provider: null,
        orgKey: null,
        workflow: 'other',
        source: 'none',
      },
    ] as Observation[])
      await record(db, o);
    const summary = await todaySummary(db, t + 40_000);
    expect(summary.activeMs).toBe(30_000);
    expect(summary.current).toBeNull();
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45_400)).toBe('45s');
    expect(formatDuration(225_000)).toBe('3m 45s');
    expect(formatDuration(42 * 60_000 + 5_000)).toBe('42m 05s');
    expect(formatDuration(3_599_999)).toBe('59m 59s');
    expect(formatDuration(192 * 60_000)).toBe('3h 12m');
    // From an hour up, to the nearest minute rather than always down.
    expect(formatDuration(192 * 60_000 + 40_000)).toBe('3h 13m');
    expect(formatDuration(3_600_000 + 20_000)).toBe('1h 00m');
    expect(formatDuration(-5)).toBe('0s');
  });
});
