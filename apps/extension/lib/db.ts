import {
  DEFAULT_ZONE,
  type Fact,
  isTimeZone,
  type Observation,
  type Resolution,
} from '@mirror/core';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { newDeviceKey } from './hash.ts';

/** A client as Mirror knows it: a hashed key, a short reference number and an optional label. */
export interface ClientRecord {
  orgKey: string;
  /** Shown as "Client 007". Assigned in order of first sight and never reused. */
  ref: number;
  /** A name the user typed. Stays on this device. */
  label?: string;
  /** The practice owner's name for the client, from the practice total. Own names come first. */
  sharedLabel?: string;
  firstSeen: number;
}

export interface MirrorSchema extends DBSchema {
  observations: { key: number; value: Observation; indexes: { ts: number } };
  resolutions: { key: number; value: Resolution };
  /** What the person told Mirror, kept apart from what it observed. */
  facts: { key: number; value: Fact; indexes: { ts: number } };
  clients: { key: string; value: ClientRecord; indexes: { ref: number } };
  /** Monthly fee per client in pence. */
  fees: { key: string; value: { orgKey: string; feePence: number } };
  meta: { key: string; value: unknown };
}

export const DB_NAME = 'mirror';
export const DB_VERSION = 2;

export type MirrorDB = IDBPDatabase<MirrorSchema>;

/**
 * Opens the local database, creating or upgrading it. Each version step only adds, so data
 * written by an older build is always readable by a newer one.
 */
export function openMirrorDB(name: string = DB_NAME): Promise<MirrorDB> {
  return openDB<MirrorSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const obs = db.createObjectStore('observations', { autoIncrement: true });
        obs.createIndex('ts', 'ts');
        db.createObjectStore('resolutions', { autoIncrement: true });
        const clients = db.createObjectStore('clients', { keyPath: 'orgKey' });
        clients.createIndex('ref', 'ref', { unique: true });
        db.createObjectStore('fees', { keyPath: 'orgKey' });
        db.createObjectStore('meta');
      }
      if (oldVersion < 2) {
        const facts = db.createObjectStore('facts', { autoIncrement: true });
        facts.createIndex('ts', 'ts');
      }
    },
  });
}

export async function record(db: MirrorDB, observation: Observation): Promise<void> {
  await db.add('observations', observation);
}

/** Observations with `from <= ts < to`, oldest first. */
export async function observationsBetween(
  db: MirrorDB,
  from: number,
  to: number,
): Promise<Observation[]> {
  return db.getAllFromIndex('observations', 'ts', IDBKeyRange.bound(from, to, false, true));
}

/** Reads observations with `from <= ts < to`, oldest first. */
export type ReadObservations = (db: MirrorDB, from: number, to: number) => Promise<Observation[]>;

/**
 * `observationsBetween` for a page that asks again and again. It keeps what it has read and reads
 * only what was added since: observations are only ever added, or all deleted together.
 */
export function observationReader(): ReadObservations {
  let kept: { since: number; lastKey: number; observations: Observation[] } | null = null;
  let turn: Promise<unknown> = Promise.resolve();

  const read = async (db: MirrorDB, from: number, to: number) => {
    const tx = db.transaction('observations');
    const byTime = tx.store.index('ts');
    // The newest one kept is missing only after everything was deleted.
    if (kept && (await tx.store.getKey(kept.lastKey)) === undefined) kept = null;
    const lastKey = (await tx.store.openKeyCursor(null, 'prev'))?.key;
    if (lastKey === undefined) return [];

    let { since, observations } = kept ?? { since: from, observations: [] as Observation[] };
    if (!kept) {
      observations = await byTime.getAll(IDBKeyRange.lowerBound(from));
    } else {
      if (lastKey !== kept.lastKey) {
        const start = since;
        const added = await tx.store.getAll(IDBKeyRange.lowerBound(kept.lastKey, true));
        // Sorting keeps the order of those at the same moment, so this is the order of the index.
        observations = [...observations, ...added.filter((o) => o.ts >= start)].sort(
          (a, b) => a.ts - b.ts,
        );
      }
      if (from < since) {
        const earlier = await byTime.getAll(IDBKeyRange.bound(from, since, false, true));
        observations = [...earlier, ...observations];
        since = from;
      }
    }
    kept = { since, lastKey, observations };
    return observations.filter((o) => o.ts >= from && o.ts < to);
  };

  // One at a time, so that two askers never read the same thing twice.
  return (db, from, to) => {
    const next = turn.then(() => read(db, from, to));
    turn = next.catch(() => {});
    return next;
  };
}

/** When Mirror first measured anything, or null before it has. */
export async function firstRecordedAt(db: MirrorDB): Promise<number | null> {
  const cursor = await db.transaction('observations').store.index('ts').openCursor();
  return cursor?.value.ts ?? null;
}

/** The device key for hashing organisation identifiers, created on first use. */
export async function deviceKey(db: MirrorDB): Promise<Uint8Array> {
  const tx = db.transaction('meta', 'readwrite');
  const existing = await tx.store.get('deviceKey');
  if (existing instanceof Uint8Array) {
    await tx.done;
    return existing;
  }
  const key = newDeviceKey();
  await tx.store.put(key, 'deviceKey');
  await tx.done;
  return key;
}

/** Adds a client the first time its key is seen, with the next free reference number. */
export async function ensureClient(
  db: MirrorDB,
  orgKey: string,
  now: number,
): Promise<ClientRecord> {
  const tx = db.transaction('clients', 'readwrite');
  const existing = await tx.store.get(orgKey);
  if (existing) {
    await tx.done;
    return existing;
  }
  const last = await tx.store.index('ref').openCursor(null, 'prev');
  const client: ClientRecord = { orgKey, ref: (last?.value.ref ?? 0) + 1, firstSeen: now };
  await tx.store.add(client);
  await tx.done;
  return client;
}

export async function setLabel(db: MirrorDB, orgKey: string, label: string): Promise<void> {
  const tx = db.transaction('clients', 'readwrite');
  const client = await tx.store.get(orgKey);
  if (client) {
    const trimmed = label.trim();
    if (trimmed) client.label = trimmed;
    else delete client.label;
    await tx.store.put(client);
  }
  await tx.done;
}

/**
 * Names the client with this number, or takes the person's own name away when `name` is blank.
 * False when there is no such client.
 */
export async function nameClient(db: MirrorDB, ref: number, name: string): Promise<boolean> {
  const client = await db.getFromIndex('clients', 'ref', ref);
  if (!client) return false;
  await setLabel(db, client.orgKey, name);
  return true;
}

/** "Client 007". */
export function clientRef(ref: number): string {
  return `Client ${String(ref).padStart(3, '0')}`;
}

/** Removes everything Mirror has stored, including the device key. */
export async function deleteEverything(db: MirrorDB): Promise<void> {
  const stores = ['observations', 'resolutions', 'facts', 'clients', 'fees', 'meta'] as const;
  const tx = db.transaction(stores, 'readwrite');
  await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
}

/** Sets a client's monthly fee in pence, or removes it when `feePence` is null. */
export async function setFee(db: MirrorDB, orgKey: string, feePence: number | null): Promise<void> {
  if (feePence === null) await db.delete('fees', orgKey);
  else await db.put('fees', { orgKey, feePence: Math.round(feePence) });
}

export async function feesByClient(db: MirrorDB): Promise<Map<string, number>> {
  return new Map((await db.getAll('fees')).map((f) => [f.orgKey, f.feePence]));
}

/** Places the time in a span that has no client with the one the user chose. */
export async function addResolution(db: MirrorDB, resolution: Resolution): Promise<void> {
  await db.add('resolutions', resolution);
}

/** Places each stretch of an item with a client, and nothing that lies between them. */
export async function placeItem(
  db: MirrorDB,
  item: { stretches: readonly { start: number; end: number }[] },
  orgKey: string,
  ts: number,
): Promise<void> {
  const tx = db.transaction('resolutions', 'readwrite');
  await Promise.all([
    ...item.stretches.map(({ start, end }) => tx.store.add({ start, end, orgKey, ts })),
    tx.done,
  ]);
}

export const DEFAULT_TARGET_PENCE = 6000;

/** The hourly rate below which a client is counted as below target, in pence. */
export async function targetPence(db: MirrorDB): Promise<number> {
  const value = await db.get('meta', 'targetPence');
  return typeof value === 'number' && value > 0 ? value : DEFAULT_TARGET_PENCE;
}

export async function setTargetPence(db: MirrorDB, pence: number): Promise<void> {
  await db.put('meta', Math.round(pence), 'targetPence');
}

/**
 * Items in the to-check list the user chose to leave unplaced, with where each ended then. The
 * time stays unplaced. The end is null for one kept before ends were.
 */
export async function dismissed(db: MirrorDB): Promise<Map<string, number | null>> {
  const value = await db.get('meta', 'dismissed');
  const kept = Array.isArray(value) ? (value as (string | [string, number])[]) : [];
  return new Map(kept.map((d) => (typeof d === 'string' ? [d, null] : d)));
}

export async function dismiss(db: MirrorDB, item: { id: string; end: number }): Promise<void> {
  const kept = await dismissed(db);
  kept.set(item.id, item.end);
  await db.put(
    'meta',
    [...kept].map(([id, end]) => (end === null ? id : [id, end])),
    'dismissed',
  );
}

/** Keeps something the person told Mirror. Facts are added, never edited: the latest one wins. */
export async function addFact(db: MirrorDB, fact: Fact): Promise<void> {
  await db.add('facts', fact);
}

export async function allFacts(db: MirrorDB): Promise<Fact[]> {
  return db.getAll('facts');
}

/** Hours a week the person works, if they said, for showing how much of it Mirror saw. */
export async function weeklyHours(db: MirrorDB): Promise<number | null> {
  const value = await db.get('meta', 'weeklyHours');
  return typeof value === 'number' && value > 0 ? value : null;
}

export async function setWeeklyHours(db: MirrorDB, hours: number | null): Promise<void> {
  if (hours === null || !(hours > 0)) await db.delete('meta', 'weeklyHours');
  else await db.put('meta', Math.min(100, hours), 'weeklyHours');
}

/** A time budget for a client, by week or by month, in whole minutes. */
export interface Budget {
  orgKey: string;
  period: 'week' | 'month';
  minutes: number;
}

export async function budgets(db: MirrorDB): Promise<Budget[]> {
  const value = await db.get('meta', 'budgets');
  return Array.isArray(value) ? (value as Budget[]) : [];
}

/** Sets or, with null, removes a client's budget. A client has at most one. */
export async function setBudget(
  db: MirrorDB,
  orgKey: string,
  budget: Omit<Budget, 'orgKey'> | null,
): Promise<void> {
  const rest = (await budgets(db)).filter((b) => b.orgKey !== orgKey);
  if (budget && budget.minutes > 0) {
    rest.push({ orgKey, period: budget.period, minutes: Math.round(budget.minutes) });
  }
  await db.put('meta', rest, 'budgets');
}

/** What an hour of staff time costs the practice, in pence, if the person said. */
export async function labourPence(db: MirrorDB): Promise<number | null> {
  const value = await db.get('meta', 'labourPence');
  return typeof value === 'number' && value > 0 ? value : null;
}

export async function setLabourPence(db: MirrorDB, pence: number | null): Promise<void> {
  if (pence === null || !(pence > 0)) await db.delete('meta', 'labourPence');
  else await db.put('meta', Math.round(pence), 'labourPence');
}

/**
 * Clients the person said only they work on, per month, as "orgKey|2026-12". Only then can a
 * client's whole margin be worked out from one device's time.
 */
export async function soleClients(db: MirrorDB): Promise<Set<string>> {
  const value = await db.get('meta', 'soleClients');
  return new Set(Array.isArray(value) ? (value as string[]) : []);
}

export async function setSoleClient(
  db: MirrorDB,
  orgKey: string,
  month: string,
  sole: boolean,
): Promise<void> {
  const all = await soleClients(db);
  const key = `${orgKey}|${month}`;
  if (sole) all.add(key);
  else all.delete(key);
  await db.put('meta', [...all], 'soleClients');
}

/** The time zone the practice's days, weeks and months follow. */
export async function practiceZone(db: MirrorDB): Promise<string> {
  const value = await db.get('meta', 'timeZone');
  return typeof value === 'string' && isTimeZone(value) ? value : DEFAULT_ZONE;
}

export async function setPracticeZone(db: MirrorDB, zone: string): Promise<void> {
  if (zone === DEFAULT_ZONE || !isTimeZone(zone)) await db.delete('meta', 'timeZone');
  else await db.put('meta', zone, 'timeZone');
}
