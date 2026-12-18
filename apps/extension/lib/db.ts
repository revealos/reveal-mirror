import type { Observation, Resolution } from '@mirror/core';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { newDeviceKey } from './hash.ts';

/** A client as Mirror knows it: a hashed key, a short reference number and an optional label. */
export interface ClientRecord {
  orgKey: string;
  /** Shown as "Client 007". Assigned in order of first sight and never reused. */
  ref: number;
  /** A name the user typed. Stays on this device. */
  label?: string;
  firstSeen: number;
}

export interface MirrorSchema extends DBSchema {
  observations: { key: number; value: Observation; indexes: { ts: number } };
  resolutions: { key: number; value: Resolution };
  clients: { key: string; value: ClientRecord; indexes: { ref: number } };
  /** Monthly fee per client in pence. */
  fees: { key: string; value: { orgKey: string; feePence: number } };
  meta: { key: string; value: unknown };
}

export const DB_NAME = 'mirror';
export const DB_VERSION = 1;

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

/** "Client 007". */
export function clientRef(ref: number): string {
  return `Client ${String(ref).padStart(3, '0')}`;
}

/** Removes everything Mirror has stored, including the device key. */
export async function deleteEverything(db: MirrorDB): Promise<void> {
  const stores = ['observations', 'resolutions', 'clients', 'fees', 'meta'] as const;
  const tx = db.transaction(stores, 'readwrite');
  await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
}
