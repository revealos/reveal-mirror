import { mkdtemp, readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { requestsServer } from './server.ts';
import { fileStore, toCsv } from './store.ts';
import { checkRequest, type MirrorRequest } from './validate.ts';

const ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
const valid: MirrorRequest = {
  schema: 'mirror-request/1',
  kind: 'review',
  mode: 'video',
  source: 'help-page',
  name: 'Jane Smith',
  email: 'jane@example.com',
  topics: ['Client profitability and repricing'],
  research: false,
  mirrorVersion: '0.1.0',
};

describe('checkRequest', () => {
  it('accepts what the form sends', () => {
    expect(checkRequest(valid).ok).toBe(true);
    expect(
      checkRequest({
        ...valid,
        mode: 'callback',
        email: undefined,
        phone: '+44 7700 900123',
        bestTime: 'Mornings',
      }).ok,
    ).toBe(true);
  });

  it('refuses unknown fields, bad values and missing contact details', () => {
    const problems = (v: unknown) => {
      const r = checkRequest(v);
      return r.ok ? [] : r.problems;
    };
    expect(problems({ ...valid, clients: ['Acme'] })).toContain('unknown field clients');
    expect(problems({ ...valid, kind: 'sale' })).toContain('kind');
    expect(problems({ ...valid, email: 'not an email' })).toContain('email');
    expect(problems({ ...valid, email: undefined })).toContain('email');
    expect(problems({ ...valid, mode: 'callback' })).toContain('phone');
    expect(problems({ ...valid, name: 'a'.repeat(101) })).toContain('name');
    expect(problems({ ...valid, name: 'Jane\nSmith' })).toContain('name');
    expect(problems({ ...valid, topics: [] })).toContain('topics');
    expect(problems({ ...valid, research: 'yes' })).toContain('research');
    expect(problems([valid])).toEqual(['not an object']);
  });
});

describe('toCsv', () => {
  it('quotes and defuses cells a spreadsheet would run', () => {
    const csv = toCsv([
      { ...valid, id: '1', receivedAt: '2026-12-20T10:00:00.000Z', name: '=HYPERLINK("x")' },
    ]);
    expect(csv.split('\r\n')[1]).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('requests server', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  const start = async (limits?: { perWindow: number; windowMs: number; perDay: number }) => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-requests-'));
    const store = fileStore(dir, 365);
    const received: string[] = [];
    const server = requestsServer({
      store,
      exportToken: 'secret-token',
      onReceived: ({ kind }) => received.push(kind),
      ...(limits ? { limits } : {}),
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => new Promise((r) => server.close(() => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (body: unknown, origin = ORIGIN) =>
      fetch(`${base}/mirror/v1/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8', Origin: origin },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    return { dir, store, base, post, received };
  };

  it('keeps a valid request and lets the extension read the answer', async () => {
    const { dir, post, received } = await start();
    const res = await post(valid);
    expect(res.status).toBe(201);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(received).toEqual(['review']);
    const line = JSON.parse((await readFile(join(dir, 'requests.jsonl'), 'utf8')).trim());
    expect(line).toMatchObject({ name: 'Jane Smith', email: 'jane@example.com' });
    expect(Object.keys(line).sort()).toEqual([...Object.keys(valid), 'id', 'receivedAt'].sort());
  });

  it('refuses web pages, bad bodies and floods', async () => {
    const { post } = await start({ perWindow: 2, windowMs: 60_000, perDay: 10 });
    expect((await post(valid, 'https://evil.example')).status).toBe(403);
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ ...valid, kind: 'x' })).status).toBe(400);
    expect((await post('x'.repeat(20_000))).status).toBe(413);
    expect((await post(valid)).status).toBe(201);
    expect((await post(valid)).status).toBe(201);
    expect((await post(valid)).status).toBe(429);
  });

  it('exports only with the token', async () => {
    const { base, post } = await start();
    await post(valid);
    const csv = `${base}/mirror/v1/requests.csv`;
    expect((await fetch(csv)).status).toBe(401);
    expect((await fetch(csv, { headers: { Authorization: 'Bearer wrong' } })).status).toBe(401);
    const ok = await fetch(csv, { headers: { Authorization: 'Bearer secret-token' } });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('Jane Smith');
  });

  it('removes requests older than the retention period', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-requests-'));
    const store = fileStore(dir, 30);
    await store.add(valid, new Date('2026-01-01T00:00:00Z'));
    await store.add(valid, new Date('2026-03-01T00:00:00Z'));
    expect(await store.prune(new Date('2026-03-15T00:00:00Z'))).toBe(1);
    expect((await store.all()).map((r) => r.receivedAt)).toEqual(['2026-03-01T00:00:00.000Z']);
  });
});
