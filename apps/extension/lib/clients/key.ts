import type { MirrorDB } from '../db.ts';
import { type ImportSource, SODIUM_ORIGIN } from './found.ts';

/**
 * The key a practice made in its own software. It is kept until the browser closes or, if the
 * owner asks, on this computer until they disconnect. It is then stored sealed, so that it cannot
 * be read as it is in a file or an export. What unseals it is in the same browser profile, so
 * someone who can copy the whole profile, or use this computer as the owner, could use the key.
 */
const STORED = 'importKeys';
const LOCK = 'importLock';
const session = (source: string) => `importKey:${source}`;

interface Sealed {
  iv: Uint8Array;
  data: ArrayBuffer;
}

async function lock(db: MirrorDB): Promise<CryptoKey> {
  const kept = await db.get('meta', LOCK);
  if (kept instanceof CryptoKey) return kept;
  const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  await db.put('meta', made, LOCK);
  return made;
}

const stored = async (db: MirrorDB) =>
  ((await db.get('meta', STORED)) as Record<string, Sealed> | undefined) ?? {};

export async function keepKey(
  db: MirrorDB,
  source: string,
  key: string,
  onThisComputer: boolean,
): Promise<void> {
  await browser.storage.session.set({ [session(source)]: key });
  const { [source]: _, ...others } = await stored(db);
  if (onThisComputer) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await lock(db),
      new TextEncoder().encode(key),
    );
    await db.put('meta', { ...others, [source]: { iv, data } }, STORED);
  } else await db.put('meta', others, STORED);
}

/** The key for a source, and whether it stays after the browser closes. Null when there is none. */
export async function keptKey(
  db: MirrorDB,
  source: string,
): Promise<{ key: string; onThisComputer: boolean } | null> {
  const sealed = (await stored(db))[source];
  const name = session(source);
  const open = (await browser.storage.session.get(name))[name];
  if (typeof open === 'string') return { key: open, onThisComputer: sealed !== undefined };
  if (!sealed) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: sealed.iv as BufferSource },
      await lock(db),
      sealed.data,
    );
    return { key: new TextDecoder().decode(plain), onThisComputer: true };
  } catch {
    // The browser's own store was changed or copied from another computer.
    await forgetKey(db, source);
    return null;
  }
}

/** Every source that has this same key. One key can read several practices. */
async function sharing(
  db: MirrorDB,
  source: string,
): Promise<{ key: string; all: string[] } | null> {
  const own = await keptKey(db, source);
  if (!own) return null;
  const open = Object.keys(await browser.storage.session.get(null)).flatMap((k) =>
    k.startsWith(session('')) ? [k.slice(session('').length)] : [],
  );
  const all: string[] = [];
  for (const s of new Set([source, ...open, ...Object.keys(await stored(db))]))
    if ((await keptKey(db, s))?.key === own.key) all.push(s);
  return { key: own.key, all };
}

const dropStored = async (db: MirrorDB, sources: readonly string[]) => {
  const others = Object.entries(await stored(db)).filter(([s]) => !sources.includes(s));
  await db.put('meta', Object.fromEntries(others), STORED);
};

/** Forgets the copies that outlast the browser. The key still works until the browser closes. */
export async function forgetStored(db: MirrorDB, source: string): Promise<void> {
  const shared = await sharing(db, source);
  for (const s of shared?.all ?? [])
    await browser.storage.session.set({ [session(s)]: shared?.key });
  await dropStored(db, shared?.all ?? [source]);
}

/** Forgets the key of one source, and leaves it with any other that uses it. */
export async function forgetKey(db: MirrorDB, source: string): Promise<void> {
  await browser.storage.session.remove(session(source));
  await dropStored(db, [source]);
}

/** Forgets a key wherever it is kept, and says which other sources had it. */
export async function forgetEverywhere(db: MirrorDB, source: string): Promise<string[]> {
  const all = (await sharing(db, source))?.all ?? [];
  for (const s of new Set([source, ...all])) await forgetKey(db, s);
  return all.filter((s) => s !== source);
}

/**
 * Gives up access to Sodium's address once a Sodium source has lost its key and no other has one.
 * Any other source going says nothing about Sodium.
 */
export async function giveUpAccess(
  db: MirrorDB,
  gone: ImportSource,
  sources: readonly ImportSource[],
): Promise<void> {
  if (gone.source !== 'sodium') return;
  for (const s of sources) if (s.source === 'sodium' && (await keptKey(db, s.id))) return;
  await browser.permissions.remove({ origins: [SODIUM_ORIGIN] }).catch(() => false);
}
