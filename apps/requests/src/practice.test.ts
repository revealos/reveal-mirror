import { mkdtemp, readdir, readFile, utimes } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkPracticeCall, practiceStore } from './practice.ts';
import { requestsServer } from './server.ts';
import { fileStore } from './store.ts';

const ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const practice = 'A'.repeat(22);
const token = 'T'.repeat(43);
const sealed = 'S'.repeat(40);
const read = { op: 'read', practice, token, month: '2026-12' };
const write = (version: number, ciphertext = sealed) => ({
  ...read,
  op: 'write',
  version,
  ciphertext,
});

describe('checkPracticeCall', () => {
  it('accepts the three calls Mirror makes and nothing else', () => {
    expect(checkPracticeCall(read)).not.toBeNull();
    expect(checkPracticeCall(write(0))).not.toBeNull();
    expect(checkPracticeCall({ op: 'close', practice, token })).not.toBeNull();
    for (const bad of [
      { ...read, device: 'x' },
      { ...read, op: 'list' },
      { ...read, practice: 'short' },
      { ...read, token: 'short' },
      { ...read, month: '2026-13' },
      { ...write(0), version: -1 },
      { ...write(0), version: 1.5 },
      write(0, 'not sealed!'),
      { op: 'close', practice, token, month: '2026-12' },
      [read],
      null,
    ]) {
      expect(checkPracticeCall(bad)).toBeNull();
    }
  });
});

describe('practice route', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  const start = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-practice-'));
    const server = requestsServer({
      store: fileStore(dir, 365),
      practices: practiceStore(dir, 400),
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => new Promise((r) => server.close(() => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (body: unknown, origin = ORIGIN) => {
      const res = await fetch(`${base}/mirror/v1/practice`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8', Origin: origin },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    return { dir, call };
  };

  it('keeps one sealed month per practice, and refuses a write made on an old version', async () => {
    const { dir, call } = await start();
    expect(await call(read)).toEqual({ status: 200, body: { version: 0, ciphertext: null } });
    expect(await call(write(0))).toEqual({ status: 200, body: { version: 1 } });
    expect(await call(write(0, 'X'.repeat(40)))).toEqual({
      status: 409,
      body: { error: 'version', version: 1 },
    });
    expect(await call(write(1, 'Y'.repeat(40)))).toEqual({ status: 200, body: { version: 2 } });
    expect(await call(read)).toEqual({
      status: 200,
      body: { version: 2, ciphertext: 'Y'.repeat(40) },
    });

    // Overwritten in place: no past versions, and nothing but the token's hash beside it.
    const files = await readdir(join(dir, 'practice', practice));
    expect(files.sort()).toEqual(['2026-12.json', 'practice.json']);
    const meta = await readFile(join(dir, 'practice', practice, 'practice.json'), 'utf8');
    expect(meta).not.toContain(token);
  });

  it('answers only the holder of the token', async () => {
    const { call } = await start();
    await call(write(0));
    const other = 'U'.repeat(43);
    expect((await call({ ...read, token: other })).status).toBe(403);
    expect((await call({ ...write(1), token: other })).status).toBe(403);
    expect((await call({ op: 'close', practice, token: other })).status).toBe(403);
  });

  it('removes the months of a closed practice and refuses anything after', async () => {
    const { dir, call } = await start();
    await call(write(0));
    expect((await call({ op: 'close', practice, token })).status).toBe(200);
    expect(await readdir(join(dir, 'practice', practice))).toEqual(['practice.json']);
    expect((await call(read)).status).toBe(410);
    expect((await call(write(0))).status).toBe(410);
  });

  it('refuses web pages and calls that are not as Mirror sends them', async () => {
    const { call } = await start();
    expect((await call(read, 'https://evil.example')).status).toBe(403);
    expect((await call({ ...read, extra: 1 })).status).toBe(400);
  });

  it('removes months no Mirror has added to for the retention period', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-practice-'));
    const store = practiceStore(dir, 400);
    await store.handle({
      op: 'write',
      practice,
      token,
      month: '2025-01',
      version: 0,
      ciphertext: sealed,
    });
    await store.handle({
      op: 'write',
      practice,
      token,
      month: '2026-12',
      version: 0,
      ciphertext: sealed,
    });
    const old = new Date('2025-02-01T00:00:00Z');
    await utimes(join(dir, 'practice', practice, '2025-01.json'), old, old);
    expect(await store.prune(new Date('2026-12-21T00:00:00Z'))).toBe(1);
    expect((await readdir(join(dir, 'practice', practice))).sort()).toEqual([
      '2026-12.json',
      'practice.json',
    ]);
  });
});
