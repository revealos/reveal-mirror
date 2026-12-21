import { mkdtemp, readdir, readFile, utimes } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { requestsServer } from './server.ts';
import { ACTIVITIES, checkSharedCall, sharedStore } from './shared.ts';
import { fileStore } from './store.ts';

const ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const share = 'A'.repeat(22);
const token = 'T'.repeat(43);
const put = { op: 'put', share, token, month: '2026-11', hours: { sales: 12.5, payroll: 3 } };

describe('checkSharedCall', () => {
  it('accepts hours per activity and removal, and nothing else', () => {
    expect(checkSharedCall(put)).not.toBeNull();
    expect(checkSharedCall({ op: 'remove', share, token })).not.toBeNull();
    for (const bad of [
      { ...put, practice: 'x' },
      { ...put, op: 'list' },
      { ...put, share: 'short' },
      { ...put, month: '2026-13' },
      { ...put, hours: { 'xero.k3Jd': 2 } },
      { ...put, hours: { sales: { client: 2 } } },
      { ...put, hours: { sales: 1.25 } },
      { ...put, hours: { sales: 0 } },
      { ...put, hours: { sales: 20_000 } },
      { ...put, hours: [] },
      { op: 'remove', share, token, month: '2026-11' },
      null,
    ]) {
      expect(checkSharedCall(bad)).toBeNull();
    }
  });

  it('knows every activity Mirror measures, and only those', async () => {
    const core = (name: string) =>
      readFile(join(__dirname, '../../../packages/core/src', name), 'utf8');
    const workflows = /export type WorkflowId =([^;]+);/.exec(await core('types.ts'))?.[1] ?? '';
    const named = /NAMED_ACTIVITIES = \[([^\]]+)\]/.exec(await core('corrections.ts'))?.[1] ?? '';
    const ids = [...`${workflows}${named}`.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(new Set(ids)).toEqual(ACTIVITIES);
  });
});

describe('shared route', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  const start = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-shared-'));
    const shared = sharedStore(dir, 400);
    const server = requestsServer({ store: fileStore(dir, 365), shared, exportToken: 'e' });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => new Promise((r) => server.close(() => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = (body: unknown, origin = ORIGIN) =>
      fetch(`${base}/mirror/v1/shared`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', Origin: origin },
        body: JSON.stringify(body),
      });
    const csv = (auth = 'Bearer e') =>
      fetch(`${base}/mirror/v1/shared.csv`, { headers: { Authorization: auth } });
    return { dir, shared, call, csv };
  };

  it('keeps one set of hours per month, replaced in place, and removes them all on request', async () => {
    const { dir, call, csv } = await start();
    expect((await call(put)).status).toBe(200);
    expect((await call({ ...put, hours: { sales: 14 } })).status).toBe(200);
    expect((await call({ ...put, month: '2026-10' })).status).toBe(200);
    expect(await readdir(join(dir, 'shared', share))).toEqual([
      '2026-10.json',
      '2026-11.json',
      'share.json',
    ]);
    expect((await csv('Bearer wrong')).status).toBe(401);
    expect(await (await csv()).text()).toBe(
      [
        'sharer,month,activity,hours',
        '1,2026-10,sales,12.5',
        '1,2026-10,payroll,3',
        '1,2026-11,sales,14',
      ].join('\r\n'),
    );
    // Only the token that first shared can replace or remove.
    expect((await call({ ...put, token: 'X'.repeat(43) })).status).toBe(403);
    expect((await call({ op: 'remove', share, token: 'X'.repeat(43) })).status).toBe(403);
    expect((await call({ op: 'remove', share, token })).status).toBe(200);
    expect(await readdir(join(dir, 'shared'))).toEqual([]);
  });

  it('refuses web pages and anything not as Mirror sends it', async () => {
    const { call } = await start();
    expect((await call(put, 'https://example.com')).status).toBe(403);
    expect((await call({ ...put, hours: { sales: 1, client: 2 } })).status).toBe(400);
  });

  it('removes months not replaced within the retention period', async () => {
    const { dir, shared, call } = await start();
    await call(put);
    const old = new Date(Date.now() - 401 * 86_400_000);
    for (const name of ['2026-11.json', 'share.json']) {
      await utimes(join(dir, 'shared', share, name), old, old);
    }
    expect(await shared.prune()).toBe(1);
    expect(await readdir(join(dir, 'shared'))).toEqual([]);
  });
});
