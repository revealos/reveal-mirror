import 'fake-indexeddb/auto';
import { livePlan } from '@mirror/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allFacts,
  DB_NAME,
  ensureClient,
  feesIn,
  type MirrorDB,
  openMirrorDB,
  setFee,
  setFeeSplit,
  withdraw,
} from './db.ts';
import { linkClients } from './plan-entries.ts';

const [C, S, Q] = ['xero.c', 'sage.s', 'quickbooks.q'] as const;
const [OCT, NOV, DEC] = ['2026-10', '2026-11', '2026-12'] as const;
const NOW = new Date(2026, 11, 18, 12).getTime();
let n = 0;
let db: MirrorDB;

/** What each entry shown pays in October, November and December, in pounds. */
async function shown() {
  const months = await Promise.all([OCT, NOV, DEC].map((m) => feesIn(db, m, NOW)));
  const of = (key: string) =>
    months.map((m) => {
      const pence = m.get(key)?.fee?.pence;
      return pence === undefined ? null : pence / 100;
    });
  return { c: of(C), s: of(S), q: of(Q) };
}
const fee = (key: string, pounds: number | null, month: string) =>
  setFee(db, key, pounds === null ? null : pounds * 100, month);
const undo = async (which: (f: { kind: string; orgKey?: string | null }) => boolean) => {
  const last = livePlan(await allFacts(db))
    .filter(which)
    .at(-1);
  await withdraw(db, [last?.id ?? '']);
};
const none = [null, null, null];

beforeEach(async () => {
  let ts = NOW;
  vi.spyOn(Date, 'now').mockImplementation(() => ts++);
  db = await openMirrorDB(`${DB_NAME}-linked-${++n}`);
  for (const key of [C, S, Q]) await ensureClient(db, key, NOW);
});
afterEach(() => vi.restoreAllMocks());

describe('fees of linked entries', () => {
  it('counts one fee once beside another that is added', async () => {
    await fee(C, 300, OCT);
    await fee(S, 200, OCT);
    await fee(Q, 400, OCT);
    await fee(C, null, DEC);
    await linkClients(db, C, S, 'two');
    await linkClients(db, C, Q, 'one');
    expect(await shown()).toEqual({ c: [500, 500, 200], s: none, q: none });
  });

  it('uses the fee of an entry linked after the sum was cleared', async () => {
    await fee(C, 300, OCT);
    await fee(S, 200, OCT);
    await fee(Q, 500, OCT);
    await linkClients(db, C, S, 'two');
    await fee(C, null, DEC);
    await linkClients(db, C, Q, 'one');
    expect((await shown()).c).toEqual([500, 500, 500]);
  });

  it('drops a fee given for all of them once one is apart again', async () => {
    await fee(C, 300, OCT);
    await fee(S, 200, OCT);
    await fee(Q, 100, OCT);
    await linkClients(db, C, S, 'two');
    await linkClients(db, C, Q, 'two');
    await fee(C, 650, DEC);
    expect((await shown()).c).toEqual([600, 600, 650]);
    await undo((f) => f.kind === 'link' && f.orgKey === S);
    expect(await shown()).toEqual({ c: [400, 400, 400], s: [200, 200, 200], q: none });
  });

  it('does the same through a chain of links', async () => {
    await fee(C, 300, OCT);
    await fee(S, 200, OCT);
    await fee(Q, 100, OCT);
    await linkClients(db, S, Q, 'two');
    await linkClients(db, C, S, 'two');
    await fee(C, 650, DEC);
    await undo((f) => f.kind === 'link' && f.orgKey === Q);
    expect(await shown()).toEqual({ c: [500, 500, 500], s: none, q: [100, 100, 100] });
  });

  it('gives a changed fee back to neither when it came from a linked entry', async () => {
    await fee(S, 500, OCT);
    await linkClients(db, C, S, 'one');
    await fee(C, 600, DEC);
    expect((await shown()).c).toEqual([500, 500, 600]);
    await undo((f) => f.kind === 'link');
    expect(await shown()).toEqual({ c: none, s: [500, 500, 500], q: none });
  });

  it('stays cleared when another entry’s fee changes later, and one undo brings it back', async () => {
    await fee(C, 300, OCT);
    await fee(S, 500, OCT);
    await fee(S, 600, DEC);
    await linkClients(db, C, S, 'one');
    await fee(C, null, NOV);
    expect((await shown()).c).toEqual([300, null, null]);
    await undo((f) => f.kind === 'fee');
    expect((await shown()).c).toEqual([300, 300, 300]);
  });

  it('can be cleared after a fee was given for two of them', async () => {
    await fee(S, 300, OCT);
    await fee(Q, 200, OCT);
    await linkClients(db, S, Q, 'two');
    await fee(S, 700, DEC);
    await fee(C, 900, OCT);
    await linkClients(db, C, S, 'one');
    await fee(C, null, DEC);
    expect((await shown()).c).toEqual([900, 900, null]);
  });

  it('keeps a later division when an earlier month is divided', async () => {
    await fee(S, 500, OCT);
    await setFeeSplit(db, S, [{ service: 'payroll', pence: 20_000 }], DEC);
    await linkClients(db, C, S, 'one');
    await setFeeSplit(db, C, [{ service: 'tax', pence: 5_000 }], NOV);
    const parts = await Promise.all(
      [NOV, DEC].map(async (m) => (await feesIn(db, m, NOW)).get(C)?.parts?.[0]?.service),
    );
    expect(parts).toEqual(['tax', 'payroll']);
  });
});
