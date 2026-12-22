import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB_NAME, openMirrorDB } from '../db.ts';
import { pruneLog, REQUESTS_URL, type RequestBody, requestLog, sendRequest } from './requests.ts';

const body: RequestBody = {
  schema: 'mirror-request/1',
  kind: 'review',
  mode: 'video',
  source: 'review-invite',
  name: 'Jane Smith',
  email: 'jane@smithandco.co.uk',
  research: false,
  mirrorVersion: '0.0.0',
};

afterEach(() => vi.unstubAllGlobals());

describe('sendRequest', () => {
  it('posts exactly the body, without credentials, and logs it', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetch);
    const db = await openMirrorDB(`${DB_NAME}-requests-1`);
    expect(await sendRequest(db, body, 'Your request for a review (video call)')).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(REQUESTS_URL);
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    expect(JSON.parse(init.body as string)).toEqual(body);
    const log = await requestLog(db);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ host: 'api.revealos.com', result: 'Sent' });
  });

  it('reports and logs a failure without throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    const db = await openMirrorDB(`${DB_NAME}-requests-2`);
    expect(await sendRequest(db, body, 'Your request for a review (video call)')).toBe(false);
    expect((await requestLog(db))[0]?.result).toBe('Not sent');
  });

  it('keeps the log for 90 days', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 500 })),
    );
    const db = await openMirrorDB(`${DB_NAME}-requests-3`);
    await sendRequest(db, body, 'Old request');
    expect(await requestLog(db, Date.now() + 91 * 86_400_000)).toEqual([]);
    expect(await db.get('meta', 'requestLog')).toHaveLength(1);
    await pruneLog(db, Date.now() + 91 * 86_400_000);
    expect(await db.get('meta', 'requestLog')).toEqual([]);
  });
});
