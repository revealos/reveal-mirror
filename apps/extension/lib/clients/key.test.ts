import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type MirrorDB, openMirrorDB } from '../db.ts';
import type { ImportSource, SourceId } from './found.ts';
import {
  forgetEverywhere,
  forgetKey,
  forgetStored,
  giveUpAccess,
  keepKey,
  keptKey,
} from './key.ts';

const KEY = 'made-up-key-1234';
let db: MirrorDB;
let session: Record<string, unknown>;
let given: string[][];
let n = 0;
beforeEach(async () => {
  db = await openMirrorDB(`key-${n++}`);
  session = {};
  given = [];
  vi.stubGlobal('browser', {
    permissions: {
      remove: async (p: { origins: string[] }) => {
        given.push(p.origins);
        return true;
      },
    },
    storage: {
      session: {
        set: async (v: object) => Object.assign(session, v),
        get: async (k: string | null) => (k === null ? { ...session } : { [k]: session[k] }),
        remove: async (k: string) => {
          delete session[k];
        },
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
const closeBrowser = () => {
  session = {};
};

it('forgets a key when the browser closes, unless asked to keep it', async () => {
  await keepKey(db, 'a', KEY, false);
  expect(await keptKey(db, 'a')).toEqual({ key: KEY, onThisComputer: false });
  closeBrowser();
  expect(await keptKey(db, 'a')).toBeNull();
});

it('keeps it sealed on this computer when asked', async () => {
  await keepKey(db, 'a', KEY, true);
  closeBrowser();
  expect(await keptKey(db, 'a')).toEqual({ key: KEY, onThisComputer: true });
  const kept = (await db.get('meta', 'importKeys')) as Record<string, { data: ArrayBuffer }>;
  expect(new TextDecoder().decode(kept.a?.data)).not.toContain(KEY);
  const lock = (await db.get('meta', 'importLock')) as CryptoKey;
  expect(lock.extractable).toBe(false);
});

it('drops the kept copy when the owner stops asking for it', async () => {
  await keepKey(db, 'a', KEY, true);
  await keepKey(db, 'a', KEY, false);
  closeBrowser();
  expect(await keptKey(db, 'a')).toBeNull();
});

it('forgets one source and leaves the others', async () => {
  await keepKey(db, 'a', KEY, true);
  await keepKey(db, 'b', 'other', true);
  await forgetKey(db, 'a');
  expect(await keptKey(db, 'a')).toBeNull();
  closeBrowser();
  expect((await keptKey(db, 'b'))?.key).toBe('other');
});

it('forgets a key that no longer opens', async () => {
  await keepKey(db, 'a', KEY, true);
  closeBrowser();
  await db.delete('meta', 'importLock');
  expect(await keptKey(db, 'a')).toBeNull();
  expect(await db.get('meta', 'importKeys')).toEqual({});
});

it('forgets a key that reads two practices for both of them', async () => {
  await keepKey(db, 'acme', KEY, true);
  await keepKey(db, 'beta', KEY, true);
  await keepKey(db, 'other', 'another-key-5678', true);
  expect(await forgetEverywhere(db, 'acme')).toEqual(['beta']);
  closeBrowser();
  expect([await keptKey(db, 'acme'), await keptKey(db, 'beta')]).toEqual([null, null]);
  expect((await keptKey(db, 'other'))?.key).toBe('another-key-5678');
});

it('leaves the key with another practice when only one is removed', async () => {
  await keepKey(db, 'acme', KEY, true);
  await keepKey(db, 'beta', KEY, true);
  await forgetKey(db, 'acme');
  expect(await keptKey(db, 'acme')).toBeNull();
  expect((await keptKey(db, 'beta'))?.key).toBe(KEY);
});

it('still has the key until the browser closes when it is no longer to be kept', async () => {
  await keepKey(db, 'acme', KEY, true);
  await keepKey(db, 'beta', KEY, true);
  closeBrowser();
  await forgetStored(db, 'acme');
  for (const s of ['acme', 'beta'])
    expect(await keptKey(db, s)).toEqual({ key: KEY, onThisComputer: false });
  closeBrowser();
  expect([await keptKey(db, 'acme'), await keptKey(db, 'beta')]).toEqual([null, null]);
});

it('gives up Sodium’s address only when the last Sodium key goes', async () => {
  const source = (id: string, of: SourceId): ImportSource => ({
    id,
    source: of,
    software: null,
    practice: null,
    first: 1,
    last: 1,
    clients: 1,
  });
  const all = [source('acme', 'sodium'), source('beta', 'sodium'), source('list', 'senta')];
  const [acme, beta, list] = all as [ImportSource, ImportSource, ImportSource];
  // The browser was restarted, so Sodium's key is gone and its address is still allowed.
  await giveUpAccess(db, list, all);
  expect(given).toEqual([]);
  await keepKey(db, 'beta', KEY, false);
  await giveUpAccess(db, acme, all);
  expect(given).toEqual([]);
  await forgetKey(db, 'beta');
  await giveUpAccess(db, beta, all);
  expect(given).toEqual([['https://api.sodiumhq.com/*']]);
});
