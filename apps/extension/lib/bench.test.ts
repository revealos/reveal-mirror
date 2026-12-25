import 'fake-indexeddb/auto';
import {
  type Call,
  checkCall,
  checkRelease,
  type OutcomeBody,
  type PeerBody,
  type Release,
} from '@mirror/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  agree,
  agreeAgain,
  type BodiesFor,
  contributeTurn,
  keptReleases,
  leave,
  readReleases,
  setPart,
  setPartPaused,
  takingPart,
} from './bench.ts';
import { DB_NAME, deleteEverything, type MirrorDB, openMirrorDB } from './db.ts';
import type { Answer, BenchTransport } from './net/benchmarks.ts';
import { closePractice, joinPractice, PEER_ASKED, peerAnswer, peersAsked } from './practice.ts';
import { newPractice } from './practice-crypto.ts';

const DAY = 86_400_000;
/** Agreed in January, so February is the first month, sent from 8 to 15 March. */
const JANUARY = Date.UTC(2027, 0, 20, 10);
const MARCH = Date.UTC(2027, 2, 10, 10);
const INVITE = 'i'.repeat(43);

const PEER: PeerBody = {
  v: 1,
  traits: { mix: 'bookkeeping', size: '2-5' },
  values: { 'chasing_share@1': 15 },
};
const february: BodiesFor = async (purpose, period) =>
  purpose === 'peer' && period === '2027-02' ? [PEER] : [];

/** Behaves as the service does towards one practice, and keeps every call it was sent. */
function service() {
  const calls: Call[] = [];
  let token: string | null = null;
  let lastN = 0;
  const rows = new Map<string, unknown>();
  const handle = (call: Call): Answer => {
    if (!checkCall(JSON.parse(JSON.stringify(call)))) return 'invalid';
    if (call.op === 'join') {
      if (token && token !== call.token) return 'unknown';
      token = call.token;
      return 'ok';
    }
    if (call.token !== token) return call.op === 'leave' ? 'ok' : 'unknown';
    if (call.op === 'leave') {
      token = null;
      rows.clear();
      return 'ok';
    }
    if (call.n <= lastN) return 'late';
    lastN = call.n;
    if (call.op === 'drop') {
      const gone = [call.purpose, call.period, call.change].filter(Boolean).join('|');
      for (const key of rows.keys()) if (key.startsWith(gone)) rows.delete(key);
    } else {
      const kind = 'change' in call.body ? `|${call.body.change}` : '';
      rows.set(`${call.purpose}|${call.period}${kind}`, call.body);
    }
    return 'ok';
  };
  const transport: BenchTransport = {
    async contribute(call) {
      calls.push(call);
      return handle(call);
    },
    async releases() {
      return [];
    },
  };
  return { transport, calls, rows, handle };
}
const offline: BenchTransport = {
  contribute: () => Promise.reject(new Error('offline')),
  releases: () => Promise.reject(new Error('offline')),
};

let n = 0;
let db: MirrorDB;
beforeEach(async () => {
  db = await openMirrorDB(`${DB_NAME}-bench-${++n}`);
  await joinPractice(db, newPractice(), 'owner', JANUARY - 60 * DAY);
});

describe('a Mirror that has not agreed', () => {
  it('makes no call', async () => {
    const { transport, calls } = service();
    expect(await contributeTurn(db, transport, february, MARCH)).toEqual({ calls: 0 });
    expect(calls).toEqual([]);
  });

  it('is not signed up by what an earlier version kept', async () => {
    await db.put('meta', { on: true, id: 'old', sent: ['2026-10'] }, 'sharing');
    const { transport, calls } = service();
    await contributeTurn(db, transport, february, MARCH);
    expect(calls).toEqual([]);
    expect(await takingPart(db)).toBeNull();
    expect(await peersAsked(db)).toBe(false);
  });

  it('cannot agree for a practice it only belongs to, with a wrong invitation or with no part', async () => {
    const member = await openMirrorDB(`${DB_NAME}-bench-${++n}`);
    await joinPractice(member, newPractice(), 'member', JANUARY);
    expect(await agree(member, INVITE, ['peer'], JANUARY)).toBe('not-owner');
    expect(await agree(db, 'mirror:abc', ['peer'], JANUARY)).toBe('invite');
    expect(await agree(db, INVITE, [], JANUARY)).toBe('nothing');
    expect(await takingPart(member)).toBeNull();
    expect(await takingPart(db)).toBeNull();
  });
});

describe('a practice that has agreed', () => {
  const start = async (parts: Parameters<typeof agree>[2] = ['peer', 'outcome', 'correction']) =>
    expect(await agree(db, INVITE, parts, JANUARY)).toBe('agreed');

  it('joins with a random token, then sends one month, once', async () => {
    await start();
    expect((await peerAnswer(db))?.agreed).toBe(true);
    // Colleagues are asked once the service has taken the practice, and not before.
    expect(await peersAsked(db)).toBe(false);
    const { transport, calls, rows } = service();
    await contributeTurn(db, transport, february, JANUARY);
    expect(await peersAsked(db)).toBe(true);
    await contributeTurn(db, transport, february, MARCH);
    await contributeTurn(db, transport, february, MARCH + DAY);
    expect(calls.map((c) => c.op)).toEqual(['join', 'put']);
    expect([...rows]).toEqual([['peer|2027-02', PEER]]);
    const t = await takingPart(db);
    expect(t?.sent.map((s) => s.body)).toEqual([PEER]);
    expect(t?.invite).toBeUndefined();
  });

  it('sends nothing for a month that had begun when it agreed', async () => {
    expect(await agree(db, INVITE, ['peer'], Date.UTC(2027, 1, 2))).toBe('agreed');
    const { transport, calls } = service();
    await contributeTurn(db, transport, february, MARCH);
    expect(calls.map((c) => c.op)).toEqual(['join']);
  });

  it('sends only the parts chosen, and nothing outside the days figures are taken', async () => {
    await start(['correction']);
    const { transport, calls } = service();
    await contributeTurn(db, transport, february, MARCH);
    expect(calls.map((c) => c.op)).toEqual(['join']);
    await setPart(db, 'peer', true, JANUARY);
    await contributeTurn(db, transport, february, Date.UTC(2027, 2, 20));
    expect(calls.map((c) => c.op)).toEqual(['join']);
  });

  it('sends nothing while paused, and does not catch up afterwards', async () => {
    await start();
    await setPartPaused(db, true);
    const { transport, calls } = service();
    await contributeTurn(db, transport, february, MARCH);
    expect(calls.map((c) => c.op)).toEqual(['join']);
    await setPartPaused(db, false);
    await contributeTurn(db, transport, february, Date.UTC(2027, 3, 10));
    expect(calls.map((c) => c.op)).toEqual(['join']);
  });

  it('changes nothing when the service cannot be reached, and carries on later', async () => {
    await start();
    await expect(contributeTurn(db, offline, february, MARCH)).rejects.toThrow('offline');
    expect((await takingPart(db))?.state).toBe('joining');
    const { transport, rows } = service();
    await contributeTurn(db, transport, february, JANUARY + DAY);
    await contributeTurn(db, transport, february, MARCH);
    expect(rows.size).toBe(1);
  });

  it('counts only months that begin after the service heard, as the service does', async () => {
    await start();
    const { transport, calls } = service();
    await contributeTurn(db, transport, february, Date.UTC(2027, 1, 3));
    await contributeTurn(db, transport, february, MARCH);
    expect(calls.map((c) => c.op)).toEqual(['join']);
    expect((await takingPart(db))?.parts.peer).toBe(Date.UTC(2027, 1, 3));
  });

  it('sends the figures again when only the answer was lost', async () => {
    await start();
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    const lost: BenchTransport = {
      ...s.transport,
      async contribute(call) {
        await s.transport.contribute(call);
        throw new Error('connection');
      },
    };
    await expect(contributeTurn(db, lost, february, MARCH)).rejects.toThrow();
    expect((await takingPart(db))?.sent).toMatchObject([{ body: PEER, unsure: true }]);
    await contributeTurn(db, s.transport, february, MARCH);
    expect((await takingPart(db))?.sent[0]?.unsure).toBeUndefined();
    expect(s.rows.size).toBe(1);
    expect(s.calls.map((c) => ('n' in c ? c.n : 0))).toEqual([0, 1, 2]);
  });

  it('stops asking when the service does not know the invitation', async () => {
    await start();
    const refusing = { ...service().transport, contribute: async (): Promise<Answer> => 'unknown' };
    expect(await contributeTurn(db, refusing, february, MARCH)).toEqual({ calls: 1 });
    expect((await takingPart(db))?.refused).toBe(true);
    expect(await peersAsked(db)).toBe(false);
    expect(await contributeTurn(db, refusing, february, MARCH)).toEqual({ calls: 0 });
    // Another invitation can be used in its place.
    expect(await agree(db, 'j'.repeat(43), ['peer'], JANUARY)).toBe('agreed');
    expect((await takingPart(db))?.refused).toBeUndefined();
  });
});

describe('when a month no longer qualifies, such as after a colleague says no', () => {
  const nothing: BodiesFor = async () => [];
  const sent = async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(1);
    return s;
  };

  it('takes back what was sent for it, once, and nothing else', async () => {
    const s = await sent();
    s.rows.set('peer|2027-01', PEER);
    await contributeTurn(db, s.transport, nothing, MARCH + DAY);
    await contributeTurn(db, s.transport, nothing, MARCH + 2 * DAY);
    expect([...s.rows.keys()]).toEqual(['peer|2027-01']);
    expect((await takingPart(db))?.sent).toEqual([]);
    expect(s.calls.map((c) => c.op)).toEqual(['join', 'put', 'drop']);
  });

  it('takes back only the kind of change that fell away, when the rest cannot be sent again', async () => {
    const result = (change: OutcomeBody['change']): OutcomeBody => ({
      v: 1,
      change,
      metric: 'chasing_share@1',
      mix: 'bookkeeping',
      relative: -10,
    });
    const [kept, gone] = [result('process'), result('request_cadence')];
    const results =
      (...bodies: OutcomeBody[]): BodiesFor =>
      async (purpose) =>
        purpose === 'outcome' ? bodies : [];
    const december = Date.UTC(2026, 11, 20);
    await agree(db, INVITE, ['outcome'], december);
    const s = service();
    await contributeTurn(db, s.transport, results(), december);
    await contributeTurn(db, s.transport, results(kept, gone), Date.UTC(2027, 6, 10));
    expect(s.rows.size).toBe(2);
    await contributeTurn(db, s.transport, results(kept), Date.UTC(2027, 6, 20));
    expect([...s.rows.keys()]).toEqual(['outcome|2027-H1|process']);
    expect((await takingPart(db))?.sent.map((x) => x.body)).toEqual([kept]);
  });

  it('does so the month after too, for a no heard on the last day or a removal that failed', async () => {
    const s = await sent();
    await contributeTurn(db, s.transport, february, Date.UTC(2027, 2, 31, 9));
    await expect(contributeTurn(db, offline, nothing, Date.UTC(2027, 2, 31, 15))).rejects.toThrow();
    expect(s.rows.size).toBe(1);
    await contributeTurn(db, s.transport, nothing, Date.UTC(2027, 3, 1));
    expect(s.rows.size).toBe(0);
  });

  it('does so months later, where this Mirror was not opened in between', async () => {
    const s = await sent();
    // Not opened in April at all. The figures are still held in May.
    await contributeTurn(db, s.transport, february, Date.UTC(2027, 4, 4));
    expect(s.rows.size).toBe(1);
    await contributeTurn(db, s.transport, nothing, Date.UTC(2027, 4, 5));
    expect(s.rows.size).toBe(0);
    expect((await takingPart(db))?.sent).toEqual([]);
  });

  it('leaves alone the question of a practice joined since', async () => {
    const s = await sent();
    const lost = { ...s.transport, contribute: () => Promise.reject(new Error('offline')) };
    await leave(db, MARCH);
    await expect(contributeTurn(db, lost, february, MARCH)).rejects.toThrow('offline');
    await joinPractice(db, newPractice(), 'member', MARCH);
    await db.put('meta', true, PEER_ASKED);
    await contributeTurn(db, s.transport, february, MARCH + DAY);
    expect(await takingPart(db)).toBeNull();
    expect(await peersAsked(db)).toBe(true);
  });

  it('does so while paused, and after the days for sending', async () => {
    const s = await sent();
    await setPartPaused(db, true);
    await contributeTurn(db, s.transport, nothing, Date.UTC(2027, 2, 25));
    expect(s.rows.size).toBe(0);
  });

  it('does so when nobody heard whether it had arrived', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    const lost: BenchTransport = {
      ...s.transport,
      async contribute(call) {
        await s.transport.contribute(call);
        throw new Error('connection');
      },
    };
    await expect(contributeTurn(db, lost, february, MARCH)).rejects.toThrow();
    expect(s.rows.size).toBe(1);
    await contributeTurn(db, s.transport, nothing, MARCH + DAY);
    expect(s.rows.size).toBe(0);
  });

  it('does so after newer wording was agreed to, and adds nothing for that month', async () => {
    const s = await sent();
    await agreeAgain(db, MARCH);
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.calls.map((c) => c.op)).toEqual(['join', 'put']);
    await contributeTurn(db, s.transport, nothing, MARCH + DAY);
    expect(s.rows.size).toBe(0);
  });

  it('leaves it alone while the practice total has not been read', async () => {
    const s = await sent();
    await contributeTurn(db, s.transport, async () => null, MARCH + DAY);
    expect(s.rows.size).toBe(1);
  });

  it('keeps a note of what arrived while it was being paused', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    const pausing: BenchTransport = {
      ...s.transport,
      async contribute(call) {
        await setPartPaused(db, true);
        return s.transport.contribute(call);
      },
    };
    await contributeTurn(db, pausing, february, MARCH);
    expect((await takingPart(db))?.sent).toMatchObject([{ body: PEER }]);
  });
});

describe('stopping', () => {
  const joined = async () => {
    await agree(db, INVITE, ['peer', 'correction'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(1);
    return s;
  };

  it('removes everything, and tries until it is answered', async () => {
    const s = await joined();
    await leave(db, MARCH);
    const kept = await takingPart(db);
    expect(kept).toMatchObject({ state: 'leaving', parts: {}, sent: [] });
    expect(await peersAsked(db)).toBe(false);
    expect(await agree(db, INVITE, ['peer'], MARCH)).toBe('leaving');
    await expect(contributeTurn(db, offline, february, MARCH)).rejects.toThrow();
    expect((await takingPart(db))?.state).toBe('leaving');
    await contributeTurn(db, s.transport, february, MARCH + DAY);
    expect(s.rows.size).toBe(0);
    expect(await takingPart(db)).toBeNull();
    expect(await contributeTurn(db, s.transport, february, MARCH + DAY)).toEqual({ calls: 0 });
  });

  it('finishes when only the answer to the removal was lost', async () => {
    const s = await joined();
    await leave(db, MARCH);
    s.handle({ op: 'leave', token: (await takingPart(db))?.token ?? '' });
    await contributeTurn(db, s.transport, february, MARCH);
    expect(await takingPart(db)).toBeNull();
  });

  it('sends nothing more when it comes while figures are being worked out', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    await contributeTurn(
      db,
      s.transport,
      async (...of) => {
        await leave(db, MARCH);
        return february(...of);
      },
      MARCH,
    );
    expect(s.calls.map((c) => c.op)).toEqual(['join']);
    expect((await takingPart(db))?.state).toBe('leaving');
  });

  it('is not undone by an answer that arrives after it, or by a slow request', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    let slow: Call | null = null;
    await contributeTurn(
      db,
      {
        ...s.transport,
        async contribute(call) {
          slow = call;
          await leave(db, MARCH);
          return 'ok';
        },
      },
      february,
      MARCH,
    );
    expect(await takingPart(db)).toMatchObject({ state: 'leaving', sent: [] });
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.handle(slow as unknown as Call)).toBe('unknown');
    expect(s.rows.size).toBe(0);
  });

  it('removes one part and keeps the rest', async () => {
    const s = await joined();
    const put = s.calls.at(-1) as Call;
    await setPart(db, 'peer', false, MARCH);
    expect((await takingPart(db))?.sent).toEqual([]);
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(0);
    expect(await takingPart(db)).toMatchObject({ state: 'on', drops: [] });
    expect(s.handle(put)).toBe('late');
  });

  it('follows from starting another practice, which has agreed to nothing', async () => {
    const s = await joined();
    await joinPractice(db, newPractice(), 'owner', MARCH);
    expect(await takingPart(db)).toMatchObject({ state: 'leaving', parts: {}, sent: [] });
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(0);
    expect(await takingPart(db)).toBeNull();
    expect(await peersAsked(db)).toBe(false);
  });

  it('takes back an invitation whose answer was never heard', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await expect(contributeTurn(db, offline, february, JANUARY)).rejects.toThrow();
    await leave(db, JANUARY);
    const s = service();
    await contributeTurn(db, s.transport, february, JANUARY);
    expect(s.calls).toMatchObject([{ op: 'leave', invite: INVITE }]);
  });

  it('follows from closing the practice', async () => {
    const s = await joined();
    await closePractice(db, {
      read: async () => ({ status: 'closed' }),
      write: async () => ({ status: 'closed' }),
      close: async () => true,
    });
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(0);
    expect(await takingPart(db)).toBeNull();
  });

  it('follows from deleting everything, which keeps only what the removal needs', async () => {
    const s = await joined();
    await deleteEverything(db);
    expect(await db.getAllKeys('meta')).toEqual(['takingPart']);
    expect(await takingPart(db)).toMatchObject({ state: 'leaving', parts: {}, sent: [] });
    await contributeTurn(db, s.transport, february, MARCH);
    expect(s.rows.size).toBe(0);
    expect(await db.getAllKeys('meta')).toEqual([]);
  });

  it('ends by itself once the service must have let the figures expire', async () => {
    await joined();
    await leave(db, MARCH);
    expect(await contributeTurn(db, offline, february, MARCH + 401 * DAY)).toEqual({ calls: 0 });
    expect(await takingPart(db)).toBeNull();
  });
});

describe('reading comparisons', () => {
  const release: Release = {
    v: 1,
    kind: 'peer',
    period: '2027-02',
    built: '2027-03-16',
    rules: { leastPractices: 20, leastForMiddle: 50, leastValues: 3 },
    cells: [{ metric: 'chasing_share@1', path: ['bookkeeping'], practices: '20-49', median: 10 }],
  };

  it('needs no agreement, sends nothing about the practice and keeps what was read', async () => {
    expect(checkRelease(release)).toEqual(release);
    const { transport, calls } = service();
    await readReleases(db, { ...transport, releases: async () => [release] }, MARCH);
    expect(calls).toEqual([]);
    expect(await keptReleases(db)).toEqual({ releases: [release], fetchedAt: MARCH });
    await expect(readReleases(db, offline, MARCH)).rejects.toThrow();
    expect((await keptReleases(db))?.releases).toEqual([release]);
  });
});
