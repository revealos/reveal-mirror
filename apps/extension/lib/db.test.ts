import 'fake-indexeddb/auto';
import type { Observation } from '@mirror/core';
import { describe, expect, it, vi } from 'vitest';
import {
  DB_NAME,
  deleteEverything,
  observationReader,
  observationsBetween,
  openMirrorDB,
  record,
} from './db.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-reader-${++n}`);
const at = (ts: number, tabId = 1): Observation => ({ kind: 'activeTab', ts, tabId });

describe('observationReader', () => {
  it('answers as the database does, whatever was asked before', async () => {
    const db = await freshDB();
    for (const ts of [50, 10, 30, 30, 70]) await record(db, at(ts, ts));
    const read = observationReader();
    const ranges: [number, number][] = [
      [30, 60],
      [30, 100],
      [0, 100],
      [60, 65],
      [20, 30],
    ];
    for (const [from, to] of ranges) {
      expect(await read(db, from, to)).toEqual(await observationsBetween(db, from, to));
    }
  });

  it('includes what was added since, in the order of the log', async () => {
    const db = await freshDB();
    await record(db, at(30, 1));
    const read = observationReader();
    await read(db, 20, 100);
    // The same moment, a clock put back, one before the range read so far, and one after it all.
    for (const [ts, tab] of [
      [30, 2],
      [25, 3],
      [5, 4],
      [90, 5],
    ] as const)
      await record(db, at(ts, tab));
    expect(await read(db, 20, 100)).toEqual(await observationsBetween(db, 20, 100));
    expect(await read(db, 0, 100)).toEqual(await observationsBetween(db, 0, 100));
  });

  it('forgets everything once everything is deleted', async () => {
    const db = await freshDB();
    await record(db, at(10));
    const read = observationReader();
    expect(await read(db, 0, 100)).toHaveLength(1);
    await deleteEverything(db);
    expect(await read(db, 0, 100)).toEqual([]);
    await record(db, at(20));
    expect(await read(db, 0, 100)).toEqual([at(20)]);
  });

  it('forgets what was deleted when more was recorded before it looked again', async () => {
    const db = await freshDB();
    await record(db, at(10));
    const read = observationReader();
    await read(db, 0, 100);
    await deleteEverything(db);
    await record(db, at(20));
    expect(await read(db, 0, 100)).toEqual([at(20)]);
  });

  it('is not changed by what a caller does with its answer', async () => {
    const db = await freshDB();
    await record(db, at(10));
    const read = observationReader();
    (await read(db, 0, 100)).push(at(11));
    expect(await read(db, 0, 100)).toEqual([at(10)]);
  });

  it('reads the log once when asked several times together', async () => {
    const db = await freshDB();
    await record(db, at(10));
    const getAll = vi.spyOn(IDBIndex.prototype, 'getAll');
    const read = observationReader();
    await Promise.all([read(db, 0, 100), read(db, 0, 50), read(db, 5, 100)]);
    expect(getAll).toHaveBeenCalledTimes(1);
    getAll.mockRestore();
  });
});
