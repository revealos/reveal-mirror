import 'fake-indexeddb/auto';
import { emptyMonth, type Observation, parseMonth, type WorkflowId } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { clientNamed, nameAndJoin } from './clients/directory.ts';
import {
  addFact,
  DB_NAME,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  record,
  setLabel,
} from './db.ts';
import {
  answerPeers,
  closePractice,
  joinPractice,
  membership,
  notePracticeClient,
  PEER_ASKED,
  type PracticeTransport,
  peersAsked,
  practiceView,
  renewPractice,
  syncPractice,
  syncStatus,
} from './practice.ts';
import { newPractice, openMonth, sealMonth } from './practice-crypto.ts';
import { buildReport } from './report.ts';
import { todaySummary } from './summary.ts';
import { TAKING_PART } from './taking-part.ts';

let n = 0;
const freshDB = () => openMirrorDB(`${DB_NAME}-practice-${++n}`);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DEC = new Date(Date.UTC(2026, 11, 7, 9)).getTime();
const NOW = new Date(Date.UTC(2026, 11, 18, 12)).getTime();

function session(
  start: number,
  minutes: number,
  orgKey: string,
  workflow: WorkflowId,
): Observation[] {
  return [
    { kind: 'lifecycle', ts: start, event: 'sw-start' },
    { kind: 'focus', ts: start, windowFocused: true },
    { kind: 'idle', ts: start, state: 'active' },
    { kind: 'activeTab', ts: start, tabId: 1 },
    { kind: 'context', ts: start, tabId: 1, provider: 'xero', orgKey, workflow, source: 'url' },
    ...Array.from(
      { length: minutes },
      (_, i): Observation => ({ kind: 'checkpoint', ts: start + (i + 1) * MIN }),
    ),
    { kind: 'focus', ts: start + minutes * MIN, windowFocused: false },
  ];
}

/** Behaves as the server does: one sealed month per practice and month, with a version. */
function fakeServer() {
  const months = new Map<string, { version: number; ciphertext: string }>();
  const tokens = new Map<string, string>();
  const closed = new Set<string>();
  let interrupt = 0;
  const allowed = (id: string, token: string) => {
    const known = tokens.get(id);
    if (known === undefined) tokens.set(id, token);
    return known === undefined || known === token;
  };
  const transport: PracticeTransport = {
    async read(id, month, token) {
      if (closed.has(id)) return { status: 'closed' };
      if (!allowed(id, token)) throw new Error('token');
      const m = months.get(`${id}/${month}`);
      return { status: 'ok', version: m?.version ?? 0, ciphertext: m?.ciphertext ?? null };
    },
    async write(id, month, token, version, ciphertext) {
      if (closed.has(id)) return { status: 'closed' };
      if (!allowed(id, token)) throw new Error('token');
      const key = `${id}/${month}`;
      if (interrupt > 0) {
        interrupt--;
        const m = months.get(key);
        months.set(key, { version: (m?.version ?? 0) + 1, ciphertext: m?.ciphertext ?? '' });
      }
      const current = months.get(key)?.version ?? 0;
      if (current !== version) return { status: 'conflict' };
      months.set(key, { version: version + 1, ciphertext });
      return { status: 'ok' };
    },
    async close(id, token) {
      if (!allowed(id, token)) return false;
      closed.add(id);
      for (const key of months.keys()) if (key.startsWith(`${id}/`)) months.delete(key);
      return true;
    },
  };
  return { transport, months, interruptNextWrite: () => interrupt++ };
}

/** An owner and a member on different devices, both working on the same Xero organisation. */
async function practice() {
  const secret = newPractice();
  const owner = await freshDB();
  const member = await freshDB();
  await joinPractice(owner, secret, 'owner', DEC - HOUR);
  await joinPractice(member, secret, 'member', DEC - HOUR);
  // The same organisation has a different key on each device.
  for (const [db, key] of [
    [owner, 'xero.ownerKey'],
    [member, 'xero.memberKey'],
  ] as const) {
    await ensureClient(db, key, DEC);
    await notePracticeClient(db, key, 'xero', '!harbour');
  }
  for (const o of session(DEC, 90, 'xero.ownerKey', 'bank_reconciliation')) await record(owner, o);
  for (const o of session(DEC + 3 * HOUR, 60, 'xero.memberKey', 'bank_reconciliation'))
    await record(member, o);
  for (const o of session(DEC + 5 * HOUR, 30, 'xero.memberKey', 'sales')) await record(member, o);
  return { secret, owner, member };
}

/** The server with one write that fails: before it is saved, after it is saved, or once it is late. */
function failing(
  server: ReturnType<typeof fakeServer>,
  at: number,
  how: 'not saved' | 'reply lost' | 'arrives late',
) {
  let writes = 0;
  let late: (() => Promise<unknown>) | null = null;
  const transport: PracticeTransport = {
    ...server.transport,
    async write(...call) {
      if (++writes !== at) return server.transport.write(...call);
      if (how === 'reply lost') await server.transport.write(...call);
      if (how === 'arrives late') late = () => server.transport.write(...call);
      throw new Error('connection');
    },
  };
  return { transport, deliver: async () => late?.() };
}

const total = async (db: Awaited<ReturnType<typeof freshDB>>) => {
  const month = (await practiceView(db))['2026-12'];
  return month && { clients: Object.values(month.clients), contributors: month.contributors };
};

describe('syncPractice', () => {
  it('adds both Mirrors into one total with no per-person figure', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    expect(await syncPractice(member, server.transport, NOW)).toBe(true);
    expect(await syncPractice(owner, server.transport, NOW)).toBe(true);
    expect(await total(owner)).toEqual({
      clients: [{ bank_reconciliation: 150 * MIN, sales: 30 * MIN }],
      contributors: 2,
    });
    // Only the owner keeps the practice's months.
    expect(await practiceView(member)).toEqual({});
    expect(await syncStatus(member)).toEqual({ at: NOW, ok: true, okAt: NOW });
  });

  it('adds time given to a client in the person’s own list, once a page’s client is joined to it', async () => {
    const { owner, member } = await practice();
    const listed = (await clientNamed(member, 'Harbour Bakery', DEC))?.client.orgKey ?? '';
    for (const o of session(DEC + 8 * HOUR, 20, listed, 'sales')) await record(member, o);
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    await syncPractice(owner, server.transport, NOW);
    const sales = async () => (await total(owner))?.clients[0]?.sales;
    expect(await sales()).toBe(30 * MIN);
    await nameAndJoin(member, 'xero.memberKey', 'Harbour Bakery', DEC);
    await syncPractice(member, server.transport, NOW + HOUR);
    await syncPractice(owner, server.transport, NOW + HOUR);
    expect(await sales()).toBe(50 * MIN);
    expect((await total(owner))?.contributors).toBe(2);
  });

  it('adds return visits and reasons given, as counts with no per-person figure', async () => {
    const { owner, member } = await practice();
    await addFact(member, {
      kind: 'reason',
      id: 'r1',
      ts: DEC + 6 * HOUR,
      day: DEC,
      orgKey: 'xero.memberKey',
      reason: 'missing_paperwork',
    });
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    await syncPractice(owner, server.transport, NOW);
    // The member came back to the client once after a two-hour break; the owner sat once.
    expect(Object.values((await practiceView(owner))['2026-12']?.counts ?? {})).toEqual([
      { revisits: 1, missing_paperwork: 1 },
    ]);
  });

  it('sends nothing the server can read', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    await syncPractice(owner, server.transport, NOW);
    const stored = JSON.stringify([...server.months]);
    for (const text of [
      'bank_reconciliation',
      'sales',
      'ownerKey',
      'memberKey',
      'contributors',
      '5400000',
    ]) {
      expect(stored).not.toContain(text);
    }
  });

  it('adds only the difference each day, and takes time away after a correction', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    await syncPractice(member, server.transport, NOW + HOUR);
    await addFact(member, {
      kind: 'exclude',
      id: 'x1',
      ts: NOW,
      cell: { day: Date.UTC(2026, 11, 7), orgKey: 'xero.memberKey', workflow: 'sales' },
      ms: null,
    });
    await syncPractice(member, server.transport, NOW + 2 * HOUR);
    await syncPractice(owner, server.transport, NOW + 3 * HOUR);
    expect(await total(owner)).toEqual({
      clients: [{ bank_reconciliation: 150 * MIN }],
      contributors: 2,
    });
  });

  it('tries again when another Mirror wrote in between', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    server.interruptNextWrite();
    expect(await syncPractice(owner, server.transport, NOW)).toBe(true);
    expect((await total(owner))?.contributors).toBe(2);
  });

  describe('when the connection fails half-way', () => {
    /** One Mirror, joined in November, with an hour in November and an hour in December. */
    async function twoMonths() {
      const secret = newPractice();
      const db = await freshDB();
      const NOV = new Date(Date.UTC(2026, 10, 24, 9)).getTime();
      await joinPractice(db, secret, 'owner', NOV - HOUR);
      await ensureClient(db, 'xero.k', NOV);
      await notePracticeClient(db, 'xero.k', 'xero', '!a');
      for (const o of session(NOV, 60, 'xero.k', 'sales')) await record(db, o);
      for (const o of session(DEC, 60, 'xero.k', 'sales')) await record(db, o);
      return { secret, db };
    }
    const month = async (db: Awaited<ReturnType<typeof freshDB>>, key: string) => {
      const m = (await practiceView(db))[key];
      return m && { clients: Object.values(m.clients), contributors: m.contributors };
    };
    const ONCE = { clients: [{ sales: 60 * MIN }], contributors: 1 };

    for (const how of ['not saved', 'reply lost', 'arrives late'] as const) {
      for (const at of [1, 2]) {
        it(`counts time once: addition ${at} ${how}`, async () => {
          const { db } = await twoMonths();
          const server = fakeServer();
          const broken = failing(server, at, how);
          await expect(syncPractice(db, broken.transport, NOW)).rejects.toThrow('connection');
          await broken.deliver();
          expect(await syncPractice(db, server.transport, NOW + HOUR)).toBe(true);
          expect(await month(db, '2026-11')).toEqual(ONCE);
          expect(await month(db, '2026-12')).toEqual(ONCE);
        });
      }
    }

    it('counts time once when a late addition arrives during the next turn', async () => {
      const { owner } = await practice();
      const server = fakeServer();
      const broken = failing(server, 1, 'arrives late');
      await expect(syncPractice(owner, broken.transport, NOW)).rejects.toThrow('connection');
      const racing: PracticeTransport = {
        ...server.transport,
        async write(...call) {
          await broken.deliver();
          return server.transport.write(...call);
        },
      };
      expect(await syncPractice(owner, racing, NOW + HOUR)).toBe(true);
      expect(await total(owner)).toEqual({
        clients: [{ bank_reconciliation: 90 * MIN }],
        contributors: 1,
      });
    });

    it('counts time once when others add before the next turn', async () => {
      const { owner, member } = await practice();
      for (const how of ['reply lost', 'not saved'] as const) {
        const server = fakeServer();
        const third = await freshDB();
        const broken = failing(server, 1, how);
        const secret = await membership(owner);
        if (!secret) throw new Error('expected a practice');
        await joinPractice(third, secret, 'member', DEC - HOUR);
        await ensureClient(third, 'xero.third', DEC);
        await notePracticeClient(third, 'xero.third', 'xero', '!harbour');
        for (const o of session(DEC, 20, 'xero.third', 'sales')) await record(third, o);
        await expect(syncPractice(third, broken.transport, NOW)).rejects.toThrow('connection');
        // More time is measured, and the others take their turns, before it tries again.
        for (const o of session(DEC + 7 * HOUR, 10, 'xero.third', 'sales')) await record(third, o);
        await owner.delete('meta', 'practiceAdded');
        await member.delete('meta', 'practiceAdded');
        await syncPractice(member, server.transport, NOW);
        await syncPractice(owner, server.transport, NOW);
        expect(await syncPractice(third, server.transport, NOW + HOUR)).toBe(true);
        await syncPractice(owner, server.transport, NOW + 2 * HOUR);
        expect(await total(owner)).toEqual({
          clients: [{ bank_reconciliation: 150 * MIN, sales: 60 * MIN }],
          contributors: 3,
        });
      }
    });

    it('counts time once when the server saves but answers that it refused', async () => {
      const { owner } = await practice();
      const server = fakeServer();
      let first = true;
      const repeated: PracticeTransport = {
        ...server.transport,
        async write(...call) {
          if (first) {
            first = false;
            await server.transport.write(...call);
          }
          return server.transport.write(...call);
        },
      };
      expect(await syncPractice(owner, repeated, NOW)).toBe(true);
      expect(await total(owner)).toEqual({
        clients: [{ bank_reconciliation: 90 * MIN }],
        contributors: 1,
      });
    });

    it("counts time once when the computer's date was wrong for a while", async () => {
      const { db } = await twoMonths();
      const server = fakeServer();
      await syncPractice(db, server.transport, NOW);
      const monthMs = 31 * 24 * HOUR;
      await syncPractice(db, server.transport, NOW - monthMs);
      await syncPractice(db, server.transport, NOW + monthMs);
      await syncPractice(db, server.transport, NOW + HOUR);
      expect(await month(db, '2026-11')).toEqual(ONCE);
      expect(await month(db, '2026-12')).toEqual(ONCE);
    });

    it('adds the other month when the server will not take one', async () => {
      const { db } = await twoMonths();
      const server = fakeServer();
      const refusing: PracticeTransport = {
        ...server.transport,
        async write(id, month, ...rest) {
          if (month === '2026-11') return { status: 'refused' };
          return server.transport.write(id, month, ...rest);
        },
      };
      expect(await syncPractice(db, refusing, NOW)).toBe(false);
      expect(await month(db, '2026-12')).toEqual(ONCE);
      expect(await syncPractice(db, server.transport, NOW + HOUR)).toBe(true);
      expect(await month(db, '2026-11')).toEqual(ONCE);
    });

    it('marks each addition with a new value, and shows none of them', async () => {
      const { secret, db } = await twoMonths();
      const server = fakeServer();
      await syncPractice(db, server.transport, NOW);
      for (const o of session(DEC + 3 * HOUR, 5, 'xero.k', 'sales')) await record(db, o);
      await syncPractice(db, server.transport, NOW + HOUR);
      const sealed = server.months.get(`${secret.id}/2026-12`)?.ciphertext ?? '';
      const marks = parseMonth(await openMonth(secret, '2026-12', sealed), '2026-12')?.marks ?? [];
      expect(new Set(marks).size).toBe(2);
      expect(JSON.stringify(await practiceView(db))).not.toContain('marks');
    });

    it('carries on with a month from a Mirror that adds no marks', async () => {
      const { owner, member } = await practice();
      const server = fakeServer();
      await syncPractice(member, server.transport, NOW);
      const secret = await membership(owner);
      const [key, value] = [...server.months][0] ?? [];
      if (!secret || !key || !value) throw new Error('expected a month');
      const { marks: _, ...old } = (await openMonth(secret, '2026-12', value.ciphertext)) as Record<
        string,
        unknown
      >;
      server.months.set(key, { ...value, ciphertext: await sealMonth(secret, '2026-12', old) });
      expect(await syncPractice(owner, server.transport, NOW)).toBe(true);
      expect((await total(owner))?.contributors).toBe(2);
    });
  });

  it('keeps nothing from a turn that ends after everything is deleted', async () => {
    const { owner } = await practice();
    const server = fakeServer();
    const slow: PracticeTransport = {
      ...server.transport,
      async write(...call) {
        await owner.clear('meta');
        return server.transport.write(...call);
      },
    };
    expect(await syncPractice(owner, slow, NOW)).toBe(false);
    expect(await owner.getAllKeys('meta')).toEqual([]);
  });

  // Node has had locks since 24.5, so an older one skips this. CI's has them.
  it.runIf(globalThis.navigator?.locks)(
    'counts time once when two turns start together',
    async () => {
      const { owner } = await practice();
      const server = fakeServer();
      await Promise.all([
        syncPractice(owner, server.transport, NOW),
        syncPractice(owner, server.transport, NOW),
      ]);
      expect(await total(owner)).toEqual({
        clients: [{ bank_reconciliation: 90 * MIN }],
        contributors: 1,
      });
    },
  );

  it('counts only time recorded after joining', async () => {
    const secret = newPractice();
    const db = await freshDB();
    await ensureClient(db, 'xero.k', DEC);
    for (const o of session(DEC, 60, 'xero.k', 'sales')) await record(db, o);
    await joinPractice(db, secret, 'owner', DEC + 2 * HOUR);
    await notePracticeClient(db, 'xero.k', 'xero', '!a');
    for (const o of session(DEC + 3 * HOUR, 20, 'xero.k', 'sales')) await record(db, o);
    await syncPractice(db, fakeServer().transport, NOW);
    expect((await total(db))?.clients).toEqual([{ sales: 20 * MIN }]);
  });

  it('tells the panel and the dashboard who is in a practice, until it closes', async () => {
    const shown = async (db: MirrorDB) => [
      (await todaySummary(db, NOW)).inPractice,
      (await buildReport(db, NOW, NOW)).practiceRole,
    ];
    const secret = newPractice();
    const [alone, owner, member] = [await freshDB(), await freshDB(), await freshDB()];
    await joinPractice(owner, secret, 'owner', DEC - HOUR);
    await joinPractice(member, secret, 'member', DEC - HOUR);
    expect(await shown(alone)).toEqual([false, null]);
    expect(await shown(owner)).toEqual([true, 'owner']);
    expect(await shown(member)).toEqual([true, 'member']);

    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    expect(await closePractice(owner, server.transport)).toBe(true);
    expect(await shown(owner)).toEqual([false, null]);
    // A member's Mirror finds out at its next turn, and keeps a note that it was closed.
    await syncPractice(member, server.transport, NOW + HOUR);
    expect((await membership(member))?.closed).toBe(true);
    expect(await shown(member)).toEqual([false, null]);
  });

  it("says a name is shared only for the owner's clients opened since the practice started", async () => {
    const secret = newPractice();
    const [owner, member] = [await freshDB(), await freshDB()];
    for (const db of [owner, member]) {
      for (const [orgKey, start] of [
        ['xero.before', DEC],
        ['xero.since', DEC + 2 * HOUR],
      ] as const) {
        await ensureClient(db, orgKey, start);
        for (const o of session(start, 30, orgKey, 'sales')) await record(db, o);
      }
      await joinPractice(db, secret, db === owner ? 'owner' : 'member', DEC + HOUR);
      await notePracticeClient(db, 'xero.since', 'xero', '!since');
    }
    const shared = async (db: MirrorDB) =>
      (await buildReport(db, NOW, NOW)).clients.filter((c) => c.nameShared).map((c) => c.orgKey);
    expect(await shared(owner)).toEqual(['xero.since']);
    expect(await shared(member)).toEqual([]);

    // The panel says the same of the client on screen.
    const onScreen = async (db: MirrorDB, at: number) =>
      (await todaySummary(db, at)).current?.nameShared;
    expect(await onScreen(owner, DEC + 10 * MIN)).toBe(false);
    expect(await onScreen(owner, DEC + 2 * HOUR + 10 * MIN)).toBe(true);
    expect(await onScreen(member, DEC + 2 * HOUR + 10 * MIN)).toBe(false);
  });

  it('leaves out a client with no time, except a name its owner gave it', async () => {
    const { secret, owner } = await practice();
    await ensureClient(owner, 'xero.noTime', DEC);
    await notePracticeClient(owner, 'xero.noTime', 'xero', '!quay');
    const server = fakeServer();
    /** Everything in the sealed month but its marks, opened with the practice's key. */
    const sealed = async () => {
      const ciphertext = server.months.get(`${secret.id}/2026-12`)?.ciphertext ?? '';
      const month = parseMonth(await openMonth(secret, '2026-12', ciphertext), '2026-12');
      if (!month) throw new Error('no month');
      const { marks: _, ...rest } = month;
      return rest;
    };
    await syncPractice(owner, server.transport, NOW);
    const [key] = Object.keys((await sealed()).clients);
    if (!key) throw new Error('no client');
    expect(await sealed()).toEqual({
      ...emptyMonth('2026-12'),
      clients: { [key]: { bank_reconciliation: 90 * MIN } },
      contributors: 1,
    });

    // Names are sent for the clients the owner has named, whether or not there is time yet.
    await setLabel(owner, 'xero.noTime', 'Quay Street Dental');
    await syncPractice(owner, server.transport, NOW + HOUR);
    const named = await sealed();
    expect(Object.keys(named.clients)).toEqual([key]);
    expect(Object.values(named.labels)).toEqual(['Quay Street Dental']);
  });

  it("shows the owner's client names on other Mirrors, after their own", async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    await setLabel(owner, 'xero.ownerKey', 'Harbour Bakery');
    await syncPractice(owner, server.transport, NOW);
    await syncPractice(member, server.transport, NOW);
    expect((await member.get('clients', 'xero.memberKey'))?.sharedLabel).toBe('Harbour Bakery');
    await setLabel(owner, 'xero.ownerKey', 'Harbour Bakery Ltd');
    await syncPractice(owner, server.transport, NOW + HOUR);
    await syncPractice(member, server.transport, NOW + HOUR);
    expect((await member.get('clients', 'xero.memberKey'))?.sharedLabel).toBe('Harbour Bakery Ltd');
  });

  it('stops adding once the owner closes the practice', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    expect(await closePractice(owner, server.transport)).toBe(true);
    expect(await membership(owner)).toBeNull();
    expect(await syncPractice(member, server.transport, NOW + HOUR)).toBe(false);
    expect((await membership(member))?.closed).toBe(true);
    expect(server.months.size).toBe(0);
  });

  it('gives the practice a new code that carries on without the old one', async () => {
    const { secret, owner, member } = await practice();
    const server = fakeServer();
    await syncPractice(member, server.transport, NOW);
    await syncPractice(owner, server.transport, NOW);
    const before = await membership(member);

    expect(await renewPractice(owner, server.transport)).toBe(true);
    const renewed = await membership(owner);
    if (!renewed) throw new Error('expected the owner to stay in the practice');
    expect(renewed.id).not.toBe(secret.id);
    expect(renewed.key).not.toBe(secret.key);
    expect(renewed.salt).toBe(secret.salt);
    // The old code's months are gone and the old code opens nothing more.
    expect([...server.months.keys()].some((k) => k.startsWith(secret.id))).toBe(false);
    expect(await syncPractice(member, server.transport, NOW + HOUR)).toBe(false);
    expect((await membership(member))?.closed).toBe(true);

    // Until the colleague has the new code, only the owner's time is in the total.
    await syncPractice(owner, server.transport, NOW + HOUR);
    expect(await total(owner)).toEqual({
      clients: [{ bank_reconciliation: 90 * MIN }],
      contributors: 1,
    });

    // Given the new code, the colleague carries on: same join date, same client, time added again.
    expect(await joinPractice(member, renewed, 'member', NOW + 2 * HOUR)).toBe('continued');
    const after = await membership(member);
    expect(after?.joinedAt).toBe(before?.joinedAt);
    expect(after?.closed).toBe(false);
    expect(after?.noticeSeen).toBe(before?.noticeSeen);
    await syncPractice(member, server.transport, NOW + 2 * HOUR);
    await syncPractice(owner, server.transport, NOW + 2 * HOUR);
    expect(await total(owner)).toEqual({
      clients: [{ bank_reconciliation: 150 * MIN, sales: 30 * MIN }],
      contributors: 2,
    });
  });

  it('treats a code for another practice as a fresh start, and the same code as no change', async () => {
    const { secret, member } = await practice();
    expect(await joinPractice(member, secret, 'member', NOW)).toBe('already');
    expect((await membership(member))?.joinedAt).toBe(DEC - HOUR);
    expect(await joinPractice(member, newPractice(), 'member', NOW)).toBe('joined');
    expect((await membership(member))?.joinedAt).toBe(NOW);
    expect(await member.get('meta', 'practiceOrgs')).toBeUndefined();
  });

  it('leaves the total alone when a month does not open with the key', async () => {
    const { owner } = await practice();
    const server = fakeServer();
    await syncPractice(owner, server.transport, NOW);
    const [key, value] = [...server.months][0] ?? [];
    if (!key || !value) throw new Error('expected a month');
    server.months.set(key, { ...value, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    expect(await syncPractice(owner, server.transport, NOW + HOUR)).toBe(false);
    expect(server.months.get(key)?.ciphertext).toBe('AAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  });

  it('does nothing outside a practice', async () => {
    expect(await syncPractice(await freshDB(), fakeServer().transport, NOW)).toBe(false);
  });
});

describe('agreeing to comparisons with other practices', () => {
  const view = async (db: MirrorDB) => {
    const month = (await practiceView(db))['2026-12'];
    return month && { contributors: month.contributors, agreed: month.agreed, asks: month.asks };
  };

  /** What taking part leaves on the owner's Mirror. */
  const asking = (of: MirrorDB, on: boolean) =>
    on ? of.put('meta', true, PEER_ASKED) : of.delete('meta', PEER_ASKED);

  it('leaves nothing in the total of a practice that takes no part', async () => {
    const { owner, member } = await practice();
    const { transport } = fakeServer();
    await syncPractice(member, transport, NOW);
    await syncPractice(owner, transport, NOW);
    expect(await view(owner)).toEqual({ contributors: 2, agreed: undefined, asks: undefined });
    expect(await peersAsked(member)).toBe(false);
  });

  it('asks each person, and counts those who agreed before the month without saying who', async () => {
    const { owner, member } = await practice();
    const { transport } = fakeServer();
    const november = DEC - 10 * 24 * HOUR;
    await asking(owner, true);
    await answerPeers(owner, true, november);
    await syncPractice(owner, transport, NOW);
    await syncPractice(member, transport, NOW);
    expect(await peersAsked(member)).toBe(true);
    await syncPractice(owner, transport, NOW);
    expect(await view(owner)).toEqual({ contributors: 2, agreed: 1, asks: true });

    // Agreeing once the month has begun counts from the next one.
    await answerPeers(member, true, DEC);
    await syncPractice(member, transport, NOW);
    await syncPractice(owner, transport, NOW);
    expect((await view(owner))?.agreed).toBe(1);

    await answerPeers(member, false, november);
    await answerPeers(member, true, november);
    await syncPractice(member, transport, NOW);
    await syncPractice(member, transport, NOW + HOUR);
    await syncPractice(owner, transport, NOW);
    expect((await view(owner))?.agreed).toBe(2);

    // Changing one's mind takes it back out, and the owner can stop asking.
    await answerPeers(member, false, NOW);
    await syncPractice(member, transport, NOW);
    await asking(owner, false);
    await syncPractice(owner, transport, NOW);
    await syncPractice(member, transport, NOW);
    expect(await view(owner)).toEqual({ contributors: 2, agreed: 1, asks: undefined });
    expect(await peersAsked(member)).toBe(false);
  });

  it('hears of a no from a month in which the owner’s Mirror was not opened', async () => {
    const { owner, member } = await practice();
    const server = fakeServer();
    const november = DEC - 10 * 24 * HOUR;
    await asking(owner, true);
    for (const db of [owner, member]) await answerPeers(db, true, november);
    const january = (day: number) => Date.UTC(2027, 0, day, 12);
    await syncPractice(owner, server.transport, NOW);
    await syncPractice(member, server.transport, january(9));
    await syncPractice(owner, server.transport, january(10));
    expect((await view(owner))?.agreed).toBe(2);
    await answerPeers(member, false, january(20));
    await syncPractice(member, server.transport, january(20));

    const march = Date.UTC(2027, 2, 3, 12);
    // Nothing was sent, so there is nothing to look at again.
    const read: string[] = [];
    const noting: PracticeTransport = {
      ...server.transport,
      read: (id, month, token) => {
        read.push(month);
        return server.transport.read(id, month, token);
      },
    };
    await syncPractice(owner, noting, march);
    expect((await view(owner))?.agreed).toBe(2);
    expect(read).not.toContain('2026-12');
    const sent = [{ at: january(10), purpose: 'peer', period: '2026-12', body: {} }];
    await owner.put('meta', { state: 'on', parts: { peer: november }, sent }, TAKING_PART);
    await syncPractice(owner, noting, march);
    expect((await view(owner))?.agreed).toBe(1);
    // A no given in time may arrive for as long as a colleague's Mirror remembers the month.
    const reads = async (at: number) => {
      read.length = 0;
      await syncPractice(owner, noting, at);
      return read.filter((month) => month === '2026-12').length;
    };
    expect(await reads(march + HOUR)).toBe(1);
    expect(await reads(Date.UTC(2027, 6, 2, 12))).toBe(1);
    // Once more after that is enough: nobody can change it any more.
    expect(await reads(Date.UTC(2027, 6, 3, 12))).toBe(0);
  });

  describe('when a no cannot be sent before the month after is over', () => {
    const november = DEC - 10 * 24 * HOUR;
    const january = (day: number, hour = 12) => Date.UTC(2027, 0, day, hour);
    const february = (day: number, hour = 12) => Date.UTC(2027, 1, day, hour);
    const offline: PracticeTransport = {
      read: async () => {
        throw new Error('connection');
      },
      write: async () => {
        throw new Error('connection');
      },
      close: async () => false,
    };

    /** Both agreed in time, December is added up, and the owner has sent its figures. */
    async function sentDecember() {
      const { secret, owner, member } = await practice();
      const server = fakeServer();
      await asking(owner, true);
      for (const db of [owner, member]) await answerPeers(db, true, november);
      await syncPractice(owner, server.transport, NOW);
      await syncPractice(member, server.transport, january(9));
      await syncPractice(owner, server.transport, january(10));
      expect(await view(owner)).toEqual({ contributors: 2, agreed: 2, asks: true });
      const sent = [{ at: january(10), purpose: 'peer', period: '2026-12', body: {} }];
      await owner.put('meta', { state: 'on', parts: { peer: november }, sent }, TAKING_PART);
      return { secret, owner, member, server };
    }

    for (const how of ['offline', 'not saved', 'reply lost'] as const) {
      it(`still arrives, and takes nothing else away: ${how}`, async () => {
        const { owner, member, server } = await sentDecember();
        const before = await total(owner);
        await answerPeers(member, false, january(31, 18));
        const broken = how === 'offline' ? offline : failing(server, 1, how).transport;
        await expect(syncPractice(member, broken, january(31, 18))).rejects.toThrow('connection');
        // The owner's Mirror reads the month after it can last be added to, and before the no.
        if (how !== 'reply lost') {
          await syncPractice(owner, server.transport, february(1, 9));
          expect((await view(owner))?.agreed).toBe(2);
        }
        expect(await syncPractice(member, server.transport, february(1, 18))).toBe(true);
        await syncPractice(owner, server.transport, february(2));
        expect((await view(owner))?.agreed).toBe(1);
        expect(await total(owner)).toEqual(before);
        // It is taken off once.
        await syncPractice(member, server.transport, february(3));
        await syncPractice(owner, server.transport, february(4));
        expect((await view(owner))?.agreed).toBe(1);
      });
    }

    it('still arrives when the person has since said yes for later months', async () => {
      const { owner, member, server } = await sentDecember();
      await answerPeers(member, false, january(31, 18));
      await answerPeers(member, true, february(3));
      await syncPractice(member, server.transport, february(4));
      await syncPractice(owner, server.transport, february(5));
      expect((await view(owner))?.agreed).toBe(1);
    });

    it('still arrives when the person has said yes and no again before it could be sent', async () => {
      const { owner, member, server } = await sentDecember();
      await answerPeers(member, false, january(31, 18));
      await answerPeers(member, true, february(3));
      await answerPeers(member, false, february(10));
      await syncPractice(member, server.transport, february(10));
      await syncPractice(owner, server.transport, february(11));
      expect((await view(owner))?.agreed).toBe(1);
    });

    it('leaves the month alone when the no came after that', async () => {
      const { owner, member, server } = await sentDecember();
      await answerPeers(member, false, february(1, 9));
      await syncPractice(member, server.transport, february(1, 9));
      await syncPractice(owner, server.transport, february(2));
      expect((await view(owner))?.agreed).toBe(2);
    });

    it('still adds new time, and reads it, when the old month cannot be reached', async () => {
      const { owner, member, server } = await sentDecember();
      await answerPeers(member, false, january(31, 18));
      const work = session(february(1, 9), 45, 'xero.memberKey', 'sales');
      for (const o of work) await record(member, o);
      const stuck: PracticeTransport = {
        ...server.transport,
        read: async (id, month, token) => {
          if (month === '2026-12') throw new Error('read 500');
          return server.transport.read(id, month, token);
        },
      };
      await expect(syncPractice(member, stuck, february(1))).rejects.toThrow('read 500');
      expect(await syncPractice(owner, stuck, february(2))).toBe(true);
      const held = await practiceView(owner);
      expect(Object.values(held['2027-02']?.clients ?? {})).toEqual([{ sales: 45 * MIN }]);
      expect(held['2026-12']?.agreed).toBe(2);
      // Once it can be reached, the no arrives and is heard.
      await syncPractice(member, server.transport, february(3));
      await syncPractice(owner, server.transport, february(4));
      expect((await view(owner))?.agreed).toBe(1);
    });

    it('writes nothing to a month the server no longer has', async () => {
      const { secret, member, server } = await sentDecember();
      server.months.clear();
      await answerPeers(member, false, january(31, 18));
      expect(await syncPractice(member, server.transport, february(1))).toBe(true);
      expect(server.months.has(`${secret.id}/2026-12`)).toBe(false);
      const added = (await member.get('meta', 'practiceAdded')) as Record<string, object>;
      expect(added['2026-12']).not.toHaveProperty('agreed');
    });

    for (const what of ['gone', 'damaged'] as const) {
      it(`asks once, long after, for a month that is ${what}, and keeps what it had`, async () => {
        const { secret, owner, server } = await sentDecember();
        const key = `${secret.id}/2026-12`;
        if (what === 'gone') server.months.delete(key);
        else server.months.set(key, { version: 9, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
        const read: string[] = [];
        const noting: PracticeTransport = {
          ...server.transport,
          read: (id, month, token) => {
            read.push(month);
            return server.transport.read(id, month, token);
          },
        };
        for (const day of [1, 2, 3]) await syncPractice(owner, noting, Date.UTC(2028, 2, day, 12));
        expect(read.filter((month) => month === '2026-12')).toHaveLength(1);
        expect(await view(owner)).toEqual({ contributors: 2, agreed: 2, asks: true });
      });
    }
  });

  it('counts nobody’s answer once the practice has stopped asking', async () => {
    const { owner, member } = await practice();
    const { transport } = fakeServer();
    const november = DEC - 10 * 24 * HOUR;
    await answerPeers(owner, true, november);
    await answerPeers(member, true, november);
    await syncPractice(owner, transport, NOW);
    await syncPractice(member, transport, NOW);
    await syncPractice(owner, transport, NOW);
    expect(await view(owner)).toEqual({ contributors: 2, agreed: undefined, asks: undefined });
  });

  it('asks even when the owner has no time of their own in the month', async () => {
    const { owner, member } = await practice();
    const { transport } = fakeServer();
    await owner.clear('observations');
    await asking(owner, true);
    await syncPractice(owner, transport, NOW);
    await syncPractice(member, transport, NOW);
    expect(await peersAsked(member)).toBe(true);
    await syncPractice(owner, transport, NOW);
    expect(await view(owner)).toMatchObject({ contributors: 1, asks: true });
  });

  it('remembers when the total was last read in full', async () => {
    const { owner } = await practice();
    const { transport } = fakeServer();
    await syncPractice(owner, transport, NOW);
    expect(await syncStatus(owner)).toEqual({ at: NOW, ok: true, okAt: NOW });
    const busy = { ...transport, write: async () => ({ status: 'refused' }) as const };
    await owner.clear('observations');
    await syncPractice(owner, busy, NOW + HOUR);
    expect(await syncStatus(owner)).toEqual({ at: NOW + HOUR, ok: false, okAt: NOW });
  });
});
