import 'fake-indexeddb/auto';
import { emptyMonth } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { DB_NAME, openMirrorDB } from './db.ts';
import { joinPractice } from './practice.ts';
import { newPractice } from './practice-crypto.ts';
import {
  monthToShare,
  type SharedTransport,
  shareTurn,
  sharing,
  startSharing,
  stopSharing,
} from './sharing.ts';

let n = 0;
const MIN = 60_000;
const DEC_3 = new Date(Date.UTC(2026, 11, 3, 12)).getTime();
const DEC_18 = new Date(Date.UTC(2026, 11, 18, 12)).getTime();

const november = {
  ...emptyMonth('2026-11'),
  clients: {
    'xero.A': { bank_reconciliation: 600 * MIN, sales: 90 * MIN },
    'xero.B': { bank_reconciliation: 30 * MIN },
  },
  contributors: 3,
  labels: { 'xero.A': 'Harbour Bakery Ltd' },
};

async function owner(role: 'owner' | 'member' = 'owner') {
  const db = await openMirrorDB(`${DB_NAME}-sharing-${++n}`);
  await joinPractice(db, newPractice(), role, DEC_3 - 40 * 24 * 60 * MIN);
  await db.put('meta', { '2026-11': november }, 'practiceView');
  return db;
}

function fakeReveal() {
  const kept = new Map<string, { token: string; months: Map<string, unknown> }>();
  let down = false;
  const transport: SharedTransport = {
    async put(share, token, month, hours) {
      if (down) return false;
      const entry = kept.get(share) ?? { token, months: new Map() };
      if (entry.token !== token) return false;
      entry.months.set(month, hours);
      kept.set(share, entry);
      return true;
    },
    async remove(share, token) {
      if (down) return false;
      if (kept.get(share)?.token !== token) return false;
      kept.delete(share);
      return true;
    },
  };
  return { transport, kept, setDown: (value: boolean) => (down = value) };
}

describe('sharing with Reveal', () => {
  it('is off until the owner switches it on, and only an owner can', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    expect(await shareTurn(db, reveal.transport, DEC_18)).toBeNull();
    const member = await owner('member');
    expect(await startSharing(member, DEC_18)).toBe(false);
    expect(await sharing(member)).toBeNull();
    expect(reveal.kept.size).toBe(0);
  });

  it('sends last month once, from the 7th, as hours per activity and nothing else', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    await startSharing(db, DEC_3);
    expect(await monthToShare(db, DEC_3)).toBeNull();
    expect(await shareTurn(db, reveal.transport, DEC_18)).toBe(true);
    const [entry] = [...reveal.kept.values()];
    expect(entry?.months.get('2026-11')).toEqual({ bank_reconciliation: 10.5, sales: 1.5 });
    const sent = JSON.stringify([...reveal.kept].map(([id, e]) => [id, [...e.months]]));
    for (const text of ['xero', 'Harbour', 'contributors', 'labels']) {
      expect(sent).not.toContain(text);
    }
    // The figures are not named by anything from the practice.
    const practice = (await db.get('meta', 'practice')) as { id: string; key: string };
    expect(sent).not.toContain(practice.id);
    expect(await shareTurn(db, reveal.transport, DEC_18 + 24 * 60 * MIN)).toBeNull();
  });

  it('removes everything shared when switched off, and keeps trying if Reveal cannot be reached', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    await startSharing(db, DEC_3);
    await shareTurn(db, reveal.transport, DEC_18);
    reveal.setDown(true);
    expect(await stopSharing(db, reveal.transport)).toBe(false);
    expect((await sharing(db))?.stopping).toBe(true);
    expect(await monthToShare(db, DEC_18)).toBeNull();
    reveal.setDown(false);
    expect(await shareTurn(db, reveal.transport, DEC_18)).toBe(true);
    expect(await sharing(db)).toBeNull();
    expect(reveal.kept.size).toBe(0);
  });

  it('cannot start again until a removal has gone through, so nothing is left behind', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    await startSharing(db, DEC_3);
    await shareTurn(db, reveal.transport, DEC_18);
    const before = await sharing(db);
    reveal.setDown(true);
    await stopSharing(db, reveal.transport);
    expect(await startSharing(db, DEC_18)).toBe(false);
    expect((await sharing(db))?.token).toBe(before?.token);
    reveal.setDown(false);
    expect(await stopSharing(db, reveal.transport)).toBe(true);
    expect(reveal.kept.size).toBe(0);
    expect(await startSharing(db, DEC_18)).toBe(true);
    expect((await sharing(db))?.share).not.toBe(before?.share);
  });

  it('removes a month whose answer was lost', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    await startSharing(db, DEC_3);
    const lost: SharedTransport = {
      ...reveal.transport,
      async put(...args) {
        await reveal.transport.put(...args);
        throw new Error('no answer');
      },
    };
    await expect(shareTurn(db, lost, DEC_18)).rejects.toThrow('no answer');
    expect(reveal.kept.size).toBe(1);
    expect((await sharing(db))?.sent).toEqual([]);
    expect(await stopSharing(db, reveal.transport)).toBe(true);
    expect(reveal.kept.size).toBe(0);
  });

  it('stays off when it is switched off while a month is on its way', async () => {
    const reveal = fakeReveal();
    const db = await owner();
    await startSharing(db, DEC_3);
    const slow: SharedTransport = {
      ...reveal.transport,
      async put(...args) {
        await stopSharing(db, { ...reveal.transport, remove: async () => true });
        return reveal.transport.put(...args);
      },
    };
    await shareTurn(db, slow, DEC_18);
    expect(await sharing(db)).toBeNull();
    expect(reveal.kept.size).toBe(0);
  });
});
