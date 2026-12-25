import 'fake-indexeddb/auto';
import { type Contribution, checkCall, type PracticeMonth } from '@mirror/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agree, contributeTurn, takingPart } from './bench.ts';
import { DB_NAME, type MirrorDB, openMirrorDB } from './db.ts';
import { setMarked, setPracticeTraits } from './metrics.ts';
import type { BenchTransport } from './net/benchmarks.ts';
import { joinPractice } from './practice.ts';
import { newPractice } from './practice-crypto.ts';
import { bodiesFor, nextToSend, periodText } from './take-part.ts';

// The address is set by the build, and there is none in a released one.
vi.mock('./net/benchmarks.ts', () => ({ benchServer: null, benchHost: () => '' }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const JANUARY = Date.UTC(2027, 0, 20, 10);
const MARCH = Date.UTC(2027, 2, 10, 10);
const INVITE = 'i'.repeat(43);
const PLANTED = ['Harbour Cafe', 'xero.harbour'];

/** 40 hours on six clients in a practice of three, 6 of them chasing. */
const month = (key: string, agreed = 3): PracticeMonth => ({
  v: 1,
  month: key,
  clients: Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `xero.harbour${i}`,
      {
        chasing_documents: HOUR,
        bank_reconciliation: 2 * HOUR,
        purchases: (i < 4 ? 4 : 3) * HOUR,
      },
    ]),
  ),
  counts: Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [`xero.harbour${i}`, { revisits: 3 }]),
  ),
  labels: { 'xero.harbour0': 'Harbour Cafe' },
  contributors: 3,
  asks: true,
  agreed,
});

let n = 0;
let db: MirrorDB;
const total = async (agreed: number, readAt: number) => {
  await db.put('meta', { '2027-02': month('2027-02', agreed) }, 'practiceView');
  await db.put('meta', { '2027-02': { counted: true } }, 'practiceAdded');
  await db.put('meta', { at: readAt, ok: true, okAt: readAt }, 'practiceSync');
};
const taken: Contribution[] = [];
const service: BenchTransport = {
  async contribute(call) {
    expect(checkCall(JSON.parse(JSON.stringify(call)))).not.toBeNull();
    if (call.op === 'put') {
      const { purpose, period, body } = call;
      taken.push({ purpose, period, body } as Contribution);
    }
    return 'ok';
  },
  releases: async () => [],
};
const turn = (now: number) =>
  contributeTurn(db, service, (...of) => bodiesFor(db, ...of, now), now);

beforeEach(async () => {
  taken.length = 0;
  db = await openMirrorDB(`${DB_NAME}-take-part-${++n}`);
  await joinPractice(db, newPractice(), 'owner', JANUARY - 200 * DAY);
  await setPracticeTraits(db, { mix: 'bookkeeping', size: '2-5' });
  await setMarked(db, '2027-02', 'all');
});

describe('what is shown and what is sent', () => {
  it('are the same, and hold no name or key', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await total(3, MARCH - HOUR);
    const { items, due } = await nextToSend(db, MARCH);
    expect(due).toBe(true);
    await turn(MARCH);
    expect(taken).toEqual(items);
    expect(taken[0]?.body).toMatchObject({ values: { 'chasing_share@1': 15 } });
    for (const word of PLANTED) expect(JSON.stringify(taken)).not.toContain(word);
    expect((await nextToSend(db, MARCH)).due).toBe(false);
  });

  it('shows the month before its days for sending, and sends nothing yet', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    const early = Date.UTC(2027, 2, 3, 10);
    await total(3, early);
    const { items, notes, due } = await nextToSend(db, early);
    expect(items.map((i) => i.period)).toEqual(['2027-02']);
    expect(notes[0]).toContain('between 8 March and 15 March');
    expect(due).toBe(false);
    await turn(early);
    expect(taken).toEqual([]);
  });

  it('waits until the practice total has been read in the days for sending', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await total(3, Date.UTC(2027, 2, 3, 10));
    expect(await bodiesFor(db, 'peer', '2027-02', JANUARY, MARCH)).toBeNull();
    expect((await nextToSend(db, MARCH)).due).toBe(false);
    // A turn that failed to read a month says when it last could, not only when it tried.
    await db.put(
      'meta',
      { at: MARCH - HOUR, ok: false, okAt: Date.UTC(2027, 2, 3, 10) },
      'practiceSync',
    );
    await turn(MARCH);
    expect(taken).toEqual([]);
  });

  it('says why nothing goes while somebody has not agreed, and takes back what went', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await total(3, MARCH - HOUR);
    await turn(MARCH);
    expect((await takingPart(db))?.sent).toHaveLength(1);
    await total(2, MARCH + DAY);
    const { items, notes } = await nextToSend(db, MARCH + DAY);
    expect(items).toEqual([]);
    expect(notes.join(' ')).toContain('Not everyone whose time is in the month has agreed.');
    await turn(MARCH + DAY);
    expect((await takingPart(db))?.sent).toEqual([]);
  });

  it('acts on a colleague’s no before anything the owner has left out', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await total(3, MARCH - HOUR);
    await turn(MARCH);
    expect((await takingPart(db))?.sent).toHaveLength(1);
    await db.delete('meta', 'traits');
    await total(2, MARCH + DAY);
    await turn(MARCH + DAY);
    expect((await takingPart(db))?.sent).toEqual([]);
  });

  it('keeps what was sent when the practice has a new code, until someone says no under it', async () => {
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await total(3, MARCH - HOUR);
    await turn(MARCH);
    const member = await db.get('meta', 'practice');
    await db.put('meta', { ...(member as object), renewedAt: MARCH + DAY }, 'practice');
    await total(3, MARCH + DAY);
    expect(await bodiesFor(db, 'peer', '2027-02', JANUARY, MARCH + DAY)).toBeNull();
    await turn(MARCH + DAY);
    expect((await takingPart(db))?.sent).toHaveLength(1);
    await total(2, MARCH + 2 * DAY);
    await turn(MARCH + 2 * DAY);
    expect((await takingPart(db))?.sent).toEqual([]);
  });

  it('keeps an older month of a practice of one when a new code makes this Mirror forget it', async () => {
    const alone = async (agreed: number, readAt: number) => {
      await total(agreed, readAt);
      const months = { '2027-02': { ...month('2027-02', agreed), contributors: 1 } };
      await db.put('meta', months, 'practiceView');
    };
    await agree(db, INVITE, ['peer'], JANUARY);
    await turn(JANUARY);
    await alone(1, MARCH - HOUR);
    await turn(MARCH);
    expect((await takingPart(db))?.sent).toHaveLength(1);
    // The new code came in May, so February is not one of the months it leaves out.
    const may = Date.UTC(2027, 4, 20, 10);
    const member = await db.get('meta', 'practice');
    await db.put('meta', { ...(member as object), renewedAt: may }, 'practice');
    await alone(1, may);
    await db.delete('meta', 'practiceAdded');
    await turn(may);
    expect((await takingPart(db))?.sent).toHaveLength(1);
    // A no is still acted on.
    await alone(0, may);
    await db.delete('meta', 'practiceAdded');
    await turn(may);
    expect((await takingPart(db))?.sent).toEqual([]);
  });

  it('shows an owner who has not agreed what theirs would look like, and sends nothing', async () => {
    await total(0, MARCH - HOUR);
    const { items } = await nextToSend(db, MARCH);
    expect(items).toMatchObject([{ purpose: 'peer', period: '2027-02' }]);
    await turn(MARCH);
    expect(taken).toEqual([]);
  });
});

describe('the period that comes next', () => {
  it.each([
    // Agreed in January: February is first, whenever it is looked at before 16 March.
    [Date.UTC(2027, 0, 25), 'February 2027'],
    [Date.UTC(2027, 1, 10), 'February 2027'],
    [Date.UTC(2027, 2, 1), 'February 2027'],
    [Date.UTC(2027, 2, 12), 'February 2027'],
    [Date.UTC(2027, 2, 16), 'March 2027'],
  ])('is the right month at %d', async (now, name) => {
    await agree(db, INVITE, ['peer'], JANUARY);
    expect((await nextToSend(db, now)).notes[0]).toContain(`next for ${name}`);
  });

  it.each([
    [Date.UTC(2027, 5, 1), 'the second half of 2027'],
    [Date.UTC(2027, 6, 10), 'the second half of 2027'],
    [Date.UTC(2028, 0, 3), 'the second half of 2027'],
    [Date.UTC(2028, 0, 16), 'the first half of 2028'],
  ])('is the right half-year at %d', async (now, name) => {
    await agree(db, INVITE, ['outcome'], JANUARY);
    expect((await nextToSend(db, now)).notes[0]).toContain(`next for ${name}`);
  });

  it('is named in words', () => {
    expect(periodText('2027-H1')).toBe('the first half of 2027');
    expect(periodText('2027-02')).toBe('February 2027');
  });
});
