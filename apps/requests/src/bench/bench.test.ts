// The whole service over HTTP on this computer, with a clock the test moves.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Cell, checkRelease, type PeerBody } from './contract.ts';
import { operate } from './operator.ts';
import { benchServer, type Options } from './server.ts';
import { type BenchStore, FILE, openStore, Refused } from './store.ts';

const ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const PEER = '2027-02';
const JOINED = '2027-01-20';
/** In the window for February's figures, and after it. */
const OPEN = '2027-03-10';
const SHUT = '2027-03-16';

const token = (i: number | string) => `T${i}`.padEnd(43, '_');
const body = (value = 10): PeerBody => ({
  v: 1,
  traits: { mix: 'both', size: '2-5' },
  values: { 'chasing_share@1': value },
});
const put = (t: string, n: number, more: object = {}) => ({
  op: 'put',
  token: t,
  n,
  consent: 1,
  purpose: 'peer',
  period: PEER,
  body: body(),
  ...more,
});
const outcome = (change = 'process', relative = -10) => ({
  purpose: 'outcome',
  period: '2027-H1',
  body: { v: 1, change, metric: 'chasing_share@1', mix: 'both', relative },
});

const dirs: string[] = [];
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function start(options: Partial<Options> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-bench-'));
  dirs.push(dir);
  let time = Date.parse(`${JOINED}T12:00:00Z`);
  const now = () => time;
  let store: BenchStore;
  let server: Server;
  let base = '';
  const open = async () => {
    store = openStore(dir, now);
    server = benchServer({
      store,
      now,
      // Every made-up practice here calls from one address.
      limits: { perWindow: 10_000, windowMs: 60_000, perDay: 10_000 },
      ...options,
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mirror/v1`;
  };
  const close = async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
  };
  await open();
  closing.push(close);
  const ask = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${base}${path}`, init);
    const text = await res.text();
    return { status: res.status, text, headers: res.headers, json: () => JSON.parse(text) };
  };
  const post = (what: unknown, headers: Record<string, string> = {}) =>
    ask('/benchmarks/contribute', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8', Origin: ORIGIN, ...headers },
      body: typeof what === 'string' ? what : JSON.stringify(what),
    });
  const status = async (what: unknown) => (await post(what)).status;
  const enrol = async (t: string) => {
    const { ref, invite } = store.invite();
    expect(await status({ op: 'join', invite, token: t })).toBe(200);
    return { ref, invite };
  };
  return {
    dir,
    ask,
    post,
    status,
    enrol,
    /** The store as it is now: a restart opens another. */
    store: () => store,
    on: (day: string) => {
      time = Date.parse(`${day}T12:00:00Z`);
    },
    restart: async () => {
      await close();
      await open();
    },
    releases: async () => (await ask('/benchmarks/releases')).json().releases,
    file: () => readFileSync(join(dir, FILE)).toString('latin1'),
  };
}
type Service = Awaited<ReturnType<typeof start>>;

/** Enrols practices that send values close together, and leaves the window closed. */
async function contribute(s: Service, count: number) {
  const refs: string[] = [];
  s.on(JOINED);
  for (let i = 0; i < count; i++) refs.push((await s.enrol(token(i))).ref);
  s.on(OPEN);
  for (let i = 0; i < count; i++)
    expect(await s.status(put(token(i), 1, { body: body(5 + 2.5 * (i % 5)) }))).toBe(200);
  s.on(SHUT);
  return refs;
}
const publish = (s: Service) => {
  s.store().build('peer', PEER);
  s.store().publish(`peer-${PEER}`);
};

describe('from contributions to what everyone can read', () => {
  it('shows nothing from 19, a median from 20, and a middle half only from 50', async () => {
    const cells: Record<number, Cell[]> = {};
    for (const count of [19, 20, 49, 50]) {
      const s = await start();
      await contribute(s, count);
      publish(s);
      const [release] = await s.releases();
      expect(checkRelease(release)).not.toBeNull();
      cells[count] = release.cells;
    }
    expect(cells[19]).toEqual([]);
    const both = { metric: 'chasing_share@1', median: 10 };
    const small = [
      { ...both, path: ['both'], practices: '20-49' },
      { ...both, path: ['both', '2-5'], practices: '20-49' },
    ];
    expect(cells[20]).toEqual(small);
    expect(cells[49]).toEqual(small);
    expect(cells[50]?.[0]).toEqual({
      ...both,
      path: ['both'],
      practices: '50-99',
      middle: [7.5, 12.5],
    });
  }, 30_000);

  it('is not brought to 20 by retries, extra devices, forged calls or a new invite', async () => {
    const s = await start();
    const refs = await contribute(s, 19);
    s.on(OPEN);
    // The same call again, and a later one that replaces it.
    expect(await s.status(put(token(0), 1, { body: body(5) }))).toBe(200);
    expect(await s.status(put(token(0), 2, { body: body(15) }))).toBe(200);
    // A second Mirror in the same practice, a made-up token, and none.
    s.on(JOINED);
    const { invite } = s.store().reissue(refs[1] as string);
    expect(await s.status({ op: 'join', invite, token: token('new') })).toBe(200);
    expect(await s.status({ op: 'join', invite, token: token('second') })).toBe(403);
    expect(await s.status({ op: 'join', invite: token('guess'), token: token('x') })).toBe(403);
    s.on(OPEN);
    expect(await s.status(put(token('new'), 1))).toBe(200);
    for (const forged of ['second', 'x', 1])
      expect(await s.status(put(token(forged), 9))).toBe(403);
    const { token: _, ...none } = put('', 9);
    expect(await s.status(none)).toBe(400);
    s.on(SHUT);
    const built = s.store().build('peer', PEER);
    expect(built.practices).toBe(19);
    expect(built.release.cells).toEqual([]);
  });

  it('gives nobody an unpublished release, and everybody the same published one', async () => {
    const s = await start();
    await contribute(s, 20);
    s.store().build('peer', PEER);
    expect(await s.releases()).toEqual([]);
    s.store().publish(`peer-${PEER}`);
    const first = await s.ask('/benchmarks/releases');
    const other = await s.ask('/benchmarks/releases', {
      headers: { Origin: ORIGIN, Authorization: `Bearer ${token(0)}`, Cookie: 'cohort=both' },
    });
    expect(other.text).toBe(first.text);
    expect(other.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('gives the latest six of each kind', async () => {
    const s = await start();
    s.on('2028-01-16');
    for (let m = 1; m <= 8; m++) {
      s.store().build('peer', `2027-0${m}`);
      s.store().publish(`peer-2027-0${m}`);
    }
    s.store().build('outcome', '2027-H1');
    s.store().publish('outcome-2027-H1');
    expect((await s.releases()).map((r: { period: string }) => r.period)).toEqual([
      '2027-08',
      '2027-07',
      '2027-06',
      '2027-05',
      '2027-04',
      '2027-03',
      '2027-H1',
    ]);
  });
});

describe('joining', () => {
  it('answers a repeated join the same, so that a lost answer is safe', async () => {
    const s = await start();
    const { invite } = await s.enrol(token(1));
    expect(await s.status({ op: 'join', invite, token: token(1) })).toBe(200);
    s.on('2027-04-20');
    expect(await s.status({ op: 'join', invite, token: token(1) })).toBe(200);
    expect(await s.status({ op: 'join', invite, token: token(2) })).toBe(403);
  });

  it('takes an invite for 30 days', async () => {
    const s = await start();
    const [a, b] = [s.store().invite(), s.store().invite()];
    s.on('2027-02-19');
    expect(await s.status({ op: 'join', invite: a.invite, token: token(1) })).toBe(200);
    s.on('2027-02-20');
    expect(await s.status({ op: 'join', invite: b.invite, token: token(2) })).toBe(403);
  });

  it('gives one Mirror one place, even with a second invite', async () => {
    const s = await start();
    await s.enrol(token(1));
    const { invite } = s.store().invite();
    expect(await s.status({ op: 'join', invite, token: token(1) })).toBe(403);
  });

  it('moves a practice to a new invite: same place, old token ended, old figures gone', async () => {
    const s = await start();
    const { ref, invite: old } = await s.enrol(token(1));
    s.on(OPEN);
    expect(await s.status(put(token(1), 1))).toBe(200);
    const again = s.store().reissue(ref);
    expect(again.ref).toBe(ref);
    expect(await s.status(put(token(1), 2))).toBe(403);
    expect(await s.status({ op: 'join', invite: old, token: token(1) })).toBe(403);
    expect(await s.status({ op: 'join', invite: again.invite, token: token(2) })).toBe(200);
    // It starts afresh, so February had begun before it joined.
    expect((await s.post(put(token(2), 1))).json()).toEqual({ error: 'early' });
    s.on(SHUT);
    expect(s.store().build('peer', PEER).practices).toBe(0);
  });
});

describe('sending figures', () => {
  it('keeps one set for a purpose and period, and one for each kind of change', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    expect(await s.status(put(token(1), 1, { body: body(5) }))).toBe(200);
    expect(await s.status(put(token(1), 2, { body: body(47.5) }))).toBe(200);
    expect(s.file()).toContain('47.5');
    expect(s.file().split('"chasing_share@1"').length - 1).toBe(1);

    const other = await start();
    // Before the half-year began.
    other.on('2026-12-20');
    await other.enrol(token(1));
    other.on('2027-07-10');
    let n = 0;
    for (const [change, relative] of [
      ['process', -10],
      ['process', -35],
      ['fee', 5],
    ] as const)
      expect(await other.status(put(token(1), ++n, outcome(change, relative)))).toBe(200);
    expect(other.file().split('"relative"').length - 1).toBe(2);
    expect(other.file()).not.toContain('"relative":-10');
  });

  it('takes a period only while its window is open by its own clock', async () => {
    const s = await start();
    await s.enrol(token(1));
    let n = 1;
    for (const [day, error] of [
      ['2027-03-07', 'window'],
      ['2027-03-16', 'window'],
      ['2027-04-10', 'window'],
    ]) {
      s.on(day as string);
      expect((await s.post(put(token(1), n++))).json()).toEqual({ error });
    }
    s.on('2027-03-15');
    expect(await s.status(put(token(1), n))).toBe(200);
  });

  it('refuses a period that began before the practice joined, or on the day it did', async () => {
    for (const [joined, answer] of [
      ['2027-01-31', 200],
      ['2027-02-01', 409],
      ['2027-02-14', 409],
    ] as const) {
      const s = await start();
      s.on(joined);
      await s.enrol(token(1));
      s.on(OPEN);
      expect(await s.status(put(token(1), 1)), joined).toBe(answer);
    }
  });

  it('refuses figures sent under other wording than the one now agreed to', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    expect((await s.post(put(token(1), 1, { consent: 2 }))).json()).toEqual({ error: 'consent' });
  });

  it('refuses a call number used before, unless it is the last call again', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    const [first, second] = [put(token(1), 5, { body: body(5) }), put(token(1), 6)];
    expect(await s.status(first)).toBe(200);
    expect(await s.status(first)).toBe(200);
    expect(await s.status({ ...first, body: body(50) })).toBe(409);
    expect(await s.status(second)).toBe(200);
    expect((await s.post(first)).json()).toEqual({ error: 'old' });
    // An answer lost at the very end of the window can still be asked for.
    s.on(SHUT);
    expect(await s.status(second)).toBe(200);
  });
});

describe('withdrawing', () => {
  it('takes back one period and leaves the others', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    await s.post(put(token(1), 1));
    const drop = { op: 'drop', token: token(1), n: 2, purpose: 'peer' };
    expect(await s.status({ ...drop, period: 'February' })).toBe(400);
    expect(await s.status({ ...drop, period: '2027-01' })).toBe(200);
    s.on(SHUT);
    expect(s.store().build('peer', '2027-02').practices).toBe(1);
    expect(await s.status({ ...drop, n: 3, period: '2027-02' })).toBe(200);
    expect(s.store().build('peer', '2027-02').practices).toBe(0);
  });

  it('refuses a join that arrives after the practice has left', async () => {
    const s = await start();
    const { invite } = s.store().invite();
    expect(await s.status({ op: 'leave', token: token(1), invite })).toBe(200);
    expect(await s.status({ op: 'join', token: token(1), invite })).toBe(403);
    // It says nothing about a practice that is already taking part under another token.
    const other = s.store().invite();
    expect(await s.status({ op: 'join', token: token(2), invite: other.invite })).toBe(200);
    expect(await s.status({ op: 'leave', token: token(3), invite: other.invite })).toBe(200);
    s.on(OPEN);
    expect(await s.status(put(token(2), 1))).toBe(200);
  });

  it('lets nothing sent before a removal arrive after it', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    expect(await s.status(put(token(1), 1, { body: body(47.5) }))).toBe(200);
    expect(await s.status({ op: 'drop', token: token(1), n: 3, purpose: 'peer' })).toBe(200);
    expect(await s.status(put(token(1), 2))).toBe(409);
    expect(await s.status({ op: 'drop', token: token(1), n: 3, purpose: 'peer' })).toBe(200);
    expect(s.file()).not.toContain('47.5');

    expect(await s.status(put(token(1), 4, { body: body(47.5) }))).toBe(200);
    expect(await s.status({ op: 'leave', token: token(1) })).toBe(200);
    expect(await s.status(put(token(1), 5))).toBe(403);
    // Again, because the answer was lost; and for a token never seen.
    expect(await s.status({ op: 'leave', token: token(1) })).toBe(200);
    expect(await s.status({ op: 'leave', token: token(2) })).toBe(200);
    // Overwritten in the file, not only unlisted.
    expect(s.file()).not.toContain('47.5');
    expect(s.file()).not.toContain('chasing_share');
  });

  it('does not let a late join bring a practice back', async () => {
    const s = await start();
    const { invite } = await s.enrol(token(1));
    await s.post({ op: 'leave', token: token(1) });
    expect(await s.status({ op: 'join', invite, token: token(1) })).toBe(403);
  });

  it('removes one purpose and leaves the others', async () => {
    const s = await start();
    s.on('2026-12-20');
    await s.enrol(token(1));
    s.on('2027-07-10');
    await s.post(put(token(1), 1, { period: '2027-06' }));
    await s.post(put(token(1), 2, outcome()));
    await s.post({ op: 'drop', token: token(1), n: 3, purpose: 'outcome' });
    s.on('2027-07-16');
    expect(s.store().build('peer', '2027-06').practices).toBe(1);
    expect(s.store().build('outcome', '2027-H1').practices).toBe(0);
  });

  it('takes back one kind of change after the days for sending, and leaves the others', async () => {
    const s = await start();
    s.on('2026-12-20');
    await s.enrol(token(1));
    s.on('2027-07-10');
    await s.post(put(token(1), 1, outcome('process')));
    await s.post(put(token(1), 2, outcome('request_cadence')));
    s.on('2027-07-20');
    const drop = { op: 'drop', token: token(1), purpose: 'outcome', period: '2027-H1' };
    expect(await s.status({ ...drop, n: 3, change: 'process' })).toBe(200);
    expect(s.store().build('outcome', '2027-H1').practices).toBe(1);
    expect(await s.status({ ...drop, n: 4, change: 'request_cadence' })).toBe(200);
    expect(s.store().build('outcome', '2027-H1').practices).toBe(0);
  });

  it('is seen by a release built before it, which must be built again', async () => {
    const s = await start();
    await contribute(s, 20);
    expect(s.store().build('peer', PEER).release.cells).toHaveLength(2);
    expect(await s.status({ op: 'leave', token: token(3) })).toBe(200);
    expect(() => s.store().publish(`peer-${PEER}`)).toThrow(/Build it again/);
    expect(await s.releases()).toEqual([]);
    expect(s.store().build('peer', PEER)).toMatchObject({ practices: 19, release: { cells: [] } });
    s.store().publish(`peer-${PEER}`);
  });

  it('does not change what is already published, and never publishes a period twice', async () => {
    const s = await start();
    const refs = await contribute(s, 20);
    publish(s);
    const before = await s.releases();
    s.store().remove(refs[0] as string);
    expect(await s.releases()).toEqual(before);
    expect(() => s.store().build('peer', PEER)).toThrow(/published once/);
    expect(() => s.store().publish(`peer-${PEER}`)).toThrow(/already/);
    s.store().revoke(`peer-${PEER}`);
    expect(await s.releases()).toEqual([]);
    expect(() => s.store().build('peer', PEER)).toThrow(/published once/);
    expect(() => s.store().publish(`peer-${PEER}`)).toThrow(/already/);
  });
});

describe('time and restarts', () => {
  it('keeps everything over a restart, and still refuses what is old', async () => {
    const s = await start();
    await contribute(s, 20);
    s.on(OPEN);
    await s.post({ op: 'drop', token: token(0), n: 8, purpose: 'peer' });
    await s.restart();
    expect(await s.status(put(token(0), 7))).toBe(409);
    expect(await s.status(put(token(0), 9, { body: body(5) }))).toBe(200);
    s.on(SHUT);
    publish(s);
    await s.restart();
    expect((await s.releases())[0].cells).toHaveLength(2);
  });

  it('builds a period only once nothing more can arrive for it', async () => {
    const s = await start();
    s.on('2027-03-15');
    expect(() => s.store().build('peer', PEER)).toThrow('until 2027-03-15');
    s.on(SHUT);
    expect(s.store().build('peer', PEER).practices).toBe(0);
  });

  it('removes figures after their last day, by the day kept with them', async () => {
    const s = await start();
    s.on('2026-12-20');
    await s.enrol(token(1));
    s.on('2027-07-10');
    const row = {
      provider: 'xero',
      family: 'xero_files',
      mapping: 1,
      suggested: 'other',
      confirmed: 'purchases',
      band: 'none',
      reason: 'no_answer',
      n: 3,
    };
    await s.post(put(token(1), 1, { period: '2027-06' }));
    await s.post(put(token(1), 2, outcome()));
    const correction = { purpose: 'correction', period: '2027-06', body: { v: 1, rows: [row] } };
    expect(await s.status(put(token(1), 3, correction))).toBe(200);
    // Each ends on 30 June: 120 days after is 28 October, and 400 is 3 August the year after.
    for (const [day, kept] of [
      ['2027-10-28', ['"values"', '"relative"', '"family"']],
      ['2027-10-29', ['"relative"', '"family"']],
      ['2028-08-03', ['"relative"', '"family"']],
      ['2028-08-04', []],
    ] as const) {
      s.on(day);
      // A restart, and the file's own time, make no difference.
      await s.restart();
      s.store().prune();
      const file = s.file();
      const left = ['"values"', '"relative"', '"family"'].filter((part) => file.includes(part));
      expect(left, day).toEqual(kept);
    }
  });

  it('forgets unused invites, practices that left and old audit rows', async () => {
    const s = await start();
    const { ref: left } = await s.enrol(token(1));
    const { ref: unused } = s.store().invite();
    const { ref: active } = await s.enrol(token(2));
    await s.post({ op: 'leave', token: token(1) });
    s.on('2027-02-19');
    expect(s.store().prune()).toBe(0);
    s.on('2027-02-20');
    expect(s.store().prune()).toBe(1);
    // 400 days after 20 January 2027 is 24 February 2028.
    s.on('2028-02-24');
    expect(s.store().prune()).toBe(0);
    s.on('2028-02-25');
    // The practice that left, the one not heard from since, and the rows for three invites.
    expect(s.store().prune()).toBe(5);
    expect(() => s.store().remove(left)).toThrow(/No practice/);
    s.on('2028-03-27');
    s.store().prune();
    expect(() => s.store().remove(unused)).toThrow(/No practice/);
    expect(() => s.store().remove(active)).toThrow(/No practice/);
  });
});

describe('what cannot be asked for', () => {
  it('has three addresses, and an answer of its own for everything else', async () => {
    const s = await start();
    await contribute(s, 20);
    expect(await s.ask('/health')).toMatchObject({ status: 200, text: '{"ok":true}' });
    for (const path of [
      '/benchmarks',
      '/benchmarks/',
      '/benchmarks/contributions',
      '/benchmarks/export',
      '/benchmarks/releases/peer-2027-02',
      '/benchmarks/invite',
      '/operator',
      '/practice',
      '/requests.csv',
    ])
      for (const method of ['GET', 'POST'])
        expect((await s.ask(path, { method })).status, path).toBe(404);
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH'])
      expect((await s.ask('/benchmarks/contribute', { method })).status).toBe(405);
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS'])
      expect((await s.ask('/benchmarks/releases', { method })).status).toBe(405);
    for (const query of ['?period=2027-02', '?mix=both&size=1'])
      expect((await s.ask(`/benchmarks/releases${query}`)).status).toBe(400);
  });

  it('never gives a contribution back, even to the practice that sent it', async () => {
    const s = await start();
    await s.enrol(token(1));
    s.on(OPEN);
    const answers = [
      await s.post(put(token(1), 1, { body: body(47.5) })),
      await s.post({ op: 'read', token: token(1) }),
      await s.post({ op: 'export', token: token(1), n: 2, purpose: 'peer' }),
      await s.ask('/benchmarks/releases', { headers: { Authorization: `Bearer ${token(1)}` } }),
    ];
    expect(answers.map((a) => a.text)).toEqual([
      '{"ok":true}',
      '{"error":"invalid"}',
      '{"error":"invalid"}',
      '{"releases":[]}',
    ]);
  });

  it('refuses web pages, long bodies and floods', async () => {
    const s = await start({ limits: { perWindow: 4, windowMs: 60_000, perDay: 10 } });
    const leave = { op: 'leave', token: token(1) };
    expect((await s.post(leave, { Origin: 'https://page.example' })).status).toBe(403);
    expect(await s.status('x'.repeat(8 * 1024 + 1))).toBe(413);
    for (const bad of ['', '{nope', '[]']) expect(await s.status(bad)).toBe(400);
    expect(await s.status(leave)).toBe(429);
    // Reading is counted on its own.
    expect(await s.releases()).toEqual([]);
  });

  it('counts the address its proxy gives, not one the caller wrote', async () => {
    const limits = { perWindow: 1, windowMs: 60_000, perDay: 10 };
    const leave = { op: 'leave', token: token(1) };
    const from = async (s: Service, real: string, forwarded: string) =>
      (await s.post(leave, { 'X-Real-IP': real, 'X-Forwarded-For': forwarded })).status;
    const proxied = await start({ limits, addressHeader: 'X-Real-IP' });
    // The proxy's own machines come and go in the forwarded list. The caller is the same.
    expect(await from(proxied, '198.51.100.7', '198.51.100.7, 192.0.2.1')).toBe(200);
    expect(await from(proxied, '198.51.100.7', '198.51.100.7, 192.0.2.2')).toBe(429);
    expect(await from(proxied, '198.51.100.8', '198.51.100.8, 192.0.2.1')).toBe(200);
    // With no proxy either header is only something the caller wrote.
    const direct = await start({ limits });
    expect(await from(direct, '192.0.2.1', '192.0.2.1')).toBe(200);
    expect(await from(direct, '192.0.2.2', '192.0.2.2')).toBe(429);
  });

  it('repeats and keeps nothing of what it refuses', async () => {
    const printed: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
      vi.spyOn(console, method).mockImplementation((...args) => void printed.push(...args));
    for (const stream of [process.stdout, process.stderr])
      vi.spyOn(stream, 'write').mockImplementation((text) => printed.push(text) > 0);

    const s = await start();
    const { invite } = await s.enrol(token(1));
    s.on(OPEN);
    expect(await s.status(put(token(1), 1))).toBe(200);
    const planted = [
      'Client A Limited',
      'owner@practice.example',
      'go.xero.example',
      'sk_test_000',
    ];
    const answers = [];
    for (const [i, text] of planted.entries()) {
      for (const bad of [
        text,
        { ...put(token(1), 10 + i), note: text },
        put(token(1), 10 + i, { body: { ...body(), client: text } }),
        put(token(1), 10 + i, { period: text }),
        { op: text, token: token(1) },
      ])
        answers.push(await s.post(bad, { 'User-Agent': text, Referer: `https://${text}/` }));
      answers.push(await s.ask(`/benchmarks/releases?q=${encodeURIComponent(text)}`));
      answers.push(await s.ask(`/${encodeURIComponent(text)}`));
      expect(() => operate(s.store(), ['remove', text])).toThrow(Refused);
      expect(() => operate(s.store(), ['build', text, text])).toThrow(Refused);
    }
    expect(answers.every((a) => a.status === 400 || a.status === 404)).toBe(true);
    const output = `${printed.join('\n')}\n${answers.map((a) => a.text).join('\n')}`;
    vi.restoreAllMocks();
    const kept = s.file();
    for (const secret of [...planted, token(1), invite, '127.0.0.1']) {
      expect(output, secret).not.toContain(secret);
      expect(kept, secret).not.toContain(secret);
    }
    // Days only: nothing in the file says at what time anything arrived.
    expect(kept).toContain('2027-01-20');
    expect(kept).not.toMatch(/T\d{2}:\d{2}/);
    expect(kept).not.toContain(String(Date.parse(`${OPEN}T12:00:00Z`)));
  });

  it('will not open in the folder of the requests service, and starts empty in its own', async () => {
    for (const name of ['requests.jsonl', 'practice']) {
      const dir = mkdtempSync(join(tmpdir(), 'mirror-bench-'));
      dirs.push(dir);
      if (name === 'practice') mkdirSync(join(dir, name));
      else writeFileSync(join(dir, name), '');
      expect(() => openStore(dir)).toThrow(/its own/);
    }
    const s = await start();
    expect(await s.releases()).toEqual([]);
    expect(s.store().audit()).toEqual([]);
  });
});

describe('the operator’s commands', () => {
  it('run from another process’s connection while the service is up', async () => {
    const s = await start();
    const host = openStore(s.dir, () => Date.parse(`${JOINED}T12:00:00Z`));
    const invite = operate(host, ['invite']).split('\n').at(-1);
    expect(await s.status({ op: 'join', invite, token: token(1) })).toBe(200);
    host.close();
  });

  it('go from building to publishing and back, noting each by day, action and count', async () => {
    const s = await start();
    const [ref] = await contribute(s, 20);
    const run = (...args: string[]) => operate(s.store(), args);
    expect(run('build', 'peer', PEER)).toContain('20 practices contributed, 2 groups can be shown');
    expect(run('publish', `peer-${PEER}`)).toBe(`Published peer-${PEER}.`);
    expect(run('revoke', `peer-${PEER}`)).toContain('cannot be recalled');
    expect(run('remove', ref as string)).toContain('Removed');
    expect(() => run('publish', 'peer-2020-01')).toThrow(/Build it first/);
    expect(() => run('export')).toThrow(/invite/);
    expect(run('audit').split('\n').slice(-5)).toEqual([
      `${SHUT}  build  2  ok`,
      `${SHUT}  publish  2  ok`,
      `${SHUT}  revoke  1  ok`,
      `${SHUT}  remove  1  ok`,
      `${SHUT}  publish  0  refused`,
    ]);
    expect(run('prune')).toBe('Removed 0 rows.');
  });

  it('print no practice’s figures', async () => {
    const s = await start();
    const { ref } = await s.enrol(token(1));
    s.on(OPEN);
    await s.post(put(token(1), 1, { body: body(47.5) }));
    s.on(SHUT);
    const run = (...args: string[]) => operate(s.store(), args);
    const output = [
      run('build', 'peer', PEER),
      run('publish', `peer-${PEER}`),
      run('signals', PEER),
      run('audit'),
      run('remove', ref),
    ].join('\n');
    expect(output).not.toContain('47.5');
    expect(output).not.toContain('2-5');
  });

  it('list what practices’ corrections agree on, from what arrived over HTTP', async () => {
    const s = await start();
    const row = {
      provider: 'xero',
      family: 'xero_files',
      mapping: 1,
      suggested: 'other',
      confirmed: 'purchases',
      band: 'high',
      reason: 'wrong',
      n: 4,
    };
    const correction = { purpose: 'correction', body: { v: 1, rows: [row] } };
    const refs: string[] = [];
    for (let i = 0; i < 5; i++) refs.push((await s.enrol(token(i))).ref);
    s.on(OPEN);
    for (let i = 0; i < 4; i++) expect(await s.status(put(token(i), 1, correction))).toBe(200);
    expect(operate(s.store(), ['signals', PEER])).toBe('Nothing that 5 practices answered.');
    expect(await s.status(put(token(4), 1, correction))).toBe(200);
    const output = operate(s.store(), ['signals', PEER]);
    expect(output).toBe(
      'agreed  xero_files (mapping 1)  suggested other, answered purchases  5 practices, 100% agree',
    );
    for (const ref of refs) expect(output).not.toContain(ref);
  });
});
