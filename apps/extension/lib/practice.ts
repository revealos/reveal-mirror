/**
 * A practice: Mirrors that add their time to one shared, encrypted total per month. Each Mirror
 * keeps what it has added so far on its own device and, once a day, adds only the difference, so
 * the total holds the practice's time without any one person's figure in it.
 */
import {
  addDifference,
  applyResolutions,
  buildIntervals,
  type ClientTotals,
  correctedWork,
  difference,
  emptyMonth,
  isEmptyTotals,
  monthStart,
  type PracticeMonth,
  parseMonth,
  practiceCounts,
  practiceTotals,
  visitsIn,
  zoneParts,
} from '@mirror/core';
import { allFacts, type MirrorDB, observationsBetween, practiceZone } from './db.ts';
import {
  newPractice,
  openMonth,
  type PracticeSecret,
  practiceOrg,
  sealMonth,
  writeToken,
} from './practice-crypto.ts';

const LOOKBACK_MS = 24 * 3_600_000;
const LOOKAHEAD_MS = 2 * 60_000;
const ATTEMPTS = 4;
const VIEW_MONTHS = 6;

export interface Membership extends PracticeSecret {
  role: 'owner' | 'member';
  /** Only time recorded from here on counts towards the practice. */
  joinedAt: number;
  /** The owner closed the practice or gave it a new code: nothing more is added until a new code. */
  closed?: boolean;
  /** The person has read the notice shown when this Mirror joined. */
  noticeSeen?: boolean;
}

export interface SyncStatus {
  at: number;
  ok: boolean;
}

/** What the server is asked to do. The month is sealed before it leaves the device. */
export interface PracticeTransport {
  read(id: string, month: string, token: string): Promise<ReadResult>;
  write(
    id: string,
    month: string,
    token: string,
    version: number,
    ciphertext: string,
  ): Promise<WriteResult>;
  close(id: string, token: string): Promise<boolean>;
}
export type ReadResult =
  { status: 'ok'; version: number; ciphertext: string | null } | { status: 'closed' };
export type WriteResult = { status: 'ok' } | { status: 'conflict' } | { status: 'closed' };

export async function membership(db: MirrorDB): Promise<Membership | null> {
  return ((await db.get('meta', 'practice')) as Membership | undefined) ?? null;
}

async function setMembership(db: MirrorDB, value: Membership): Promise<void> {
  await db.put('meta', value, 'practice');
}

/** Device client key → practice client key, filled in as clients are seen after joining. */
export async function practiceKeys(db: MirrorDB): Promise<Map<string, string>> {
  const value = (await db.get('meta', 'practiceOrgs')) as Record<string, string> | undefined;
  return new Map(Object.entries(value ?? {}));
}

/** Called when a client's code is read, so its time can count towards the practice. */
export async function notePracticeClient(
  db: MirrorDB,
  orgKey: string,
  provider: string,
  orgCode: string,
): Promise<void> {
  const member = await membership(db);
  if (!member) return;
  const keys = await practiceKeys(db);
  if (keys.has(orgKey)) return;
  keys.set(orgKey, await practiceOrg(member, provider, orgCode));
  await db.put('meta', Object.fromEntries(keys), 'practiceOrgs');
}

/**
 * Joins a practice. The owner's Mirror joins the practice it has just made. A new code for the
 * practice this Mirror is already in carries on from where it was: it keeps its join date and
 * client keys, and adds its time to the new code's months afresh.
 */
export async function joinPractice(
  db: MirrorDB,
  secret: PracticeSecret,
  role: Membership['role'],
  now: number,
): Promise<'joined' | 'continued' | 'already'> {
  const { id, key, salt } = secret;
  const current = await membership(db);
  const sameKey = current?.id === id && current.key === key;
  // Pasting the same code again changes nothing: starting over would add the same time twice.
  if (sameKey) return 'already';
  const continued = current?.salt === salt;
  const tx = db.transaction('meta', 'readwrite');
  const writes: Promise<unknown>[] = [
    tx.store.delete('practiceAdded'),
    tx.store.delete('practiceSync'),
  ];
  if (continued && current) {
    writes.push(tx.store.put({ ...current, id, key, salt, closed: false }, 'practice'));
  } else {
    writes.push(
      tx.store.put(
        { id, key, salt, role, joinedAt: now, noticeSeen: role === 'owner' },
        'practice',
      ),
      tx.store.delete('practiceOrgs'),
      tx.store.delete('practiceView'),
    );
  }
  await Promise.all([...writes, tx.done]);
  return continued ? 'continued' : 'joined';
}

/**
 * Owner only: gives the practice a new code, for when the old one has reached someone it should
 * not have. The old code's months are removed from the server, so nobody with it can read or add
 * any more. Clients keep their keys, so the owner's earlier months still match. Each other Mirror
 * stops at its next turn and carries on once given the new code; until then its time is missing
 * from the total.
 */
export async function renewPractice(db: MirrorDB, transport: PracticeTransport): Promise<boolean> {
  const member = await membership(db);
  if (member?.role !== 'owner' || member.closed) return false;
  if (!(await transport.close(member.id, await writeToken(member)))) return false;
  const fresh = newPractice(member.salt);
  const tx = db.transaction('meta', 'readwrite');
  await Promise.all([
    tx.store.put({ ...member, id: fresh.id, key: fresh.key }, 'practice'),
    tx.store.delete('practiceAdded'),
    tx.store.delete('practiceSync'),
    tx.done,
  ]);
  return true;
}

export async function markNoticeSeen(db: MirrorDB): Promise<void> {
  const member = await membership(db);
  if (member) await setMembership(db, { ...member, noticeSeen: true });
}

/**
 * Owner only: closes the practice on the server, so nothing more can be added, and forgets it
 * here. The other Mirrors stop adding at their next daily turn.
 */
export async function closePractice(db: MirrorDB, transport: PracticeTransport): Promise<boolean> {
  const member = await membership(db);
  if (member?.role !== 'owner') return false;
  if (!(await transport.close(member.id, await writeToken(member)))) return false;
  const tx = db.transaction('meta', 'readwrite');
  await Promise.all(
    ['practice', 'practiceOrgs', 'practiceAdded', 'practiceView', 'practiceSync'].map((k) =>
      tx.store.delete(k),
    ),
  );
  await tx.done;
  return true;
}

/** The practice's months as last read, for the owner's view. */
export async function practiceView(db: MirrorDB): Promise<Record<string, PracticeMonth>> {
  return ((await db.get('meta', 'practiceView')) as Record<string, PracticeMonth>) ?? {};
}

export async function syncStatus(db: MirrorDB): Promise<SyncStatus | null> {
  return ((await db.get('meta', 'practiceSync')) as SyncStatus | undefined) ?? null;
}

export function monthKeyOf(ts: number, zone: string): string {
  const p = zoneParts(ts, zone);
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

/** This Mirror's corrected client time in [from, to), with its sittings and reasons given. */
async function work(db: MirrorDB, from: number, to: number, now: number, zone: string) {
  const end = Math.min(to, now);
  if (end <= from) return { lines: [], visits: new Map<string, number>(), reasons: [] };
  const observations = await observationsBetween(
    db,
    from - LOOKBACK_MS,
    Math.min(now, to + LOOKAHEAD_MS),
  );
  if (now < to) observations.push({ kind: 'checkpoint', ts: now });
  const intervals = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));
  const corrected = correctedWork(intervals, await allFacts(db), from, end, zone);
  return {
    lines: corrected.lines,
    visits: visitsIn(intervals, from, end),
    reasons: corrected.reasons,
  };
}

interface Added {
  clients: ClientTotals;
  /** Return visits and reasons given, added so far. Missing for months added before counts. */
  counts?: ClientTotals;
  counted: boolean;
}

function sameLabels(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/**
 * Adds this Mirror's new time to the practice's months: the month so far, and last month while
 * its last days may not be in yet. Returns false when the server could not be reached or the
 * practice is closed.
 */
export async function syncPractice(
  db: MirrorDB,
  transport: PracticeTransport,
  now: number,
): Promise<boolean> {
  const member = await membership(db);
  if (!member || member.closed) return false;
  const zone = await practiceZone(db);
  const token = await writeToken(member);
  const keys = await practiceKeys(db);
  const added = ((await db.get('meta', 'practiceAdded')) as Record<string, Added>) ?? {};
  const view = await practiceView(db);
  const clients = await db.getAll('clients');

  const ownerLabels: Record<string, string> = {};
  if (member.role === 'owner') {
    for (const c of clients) {
      const key = keys.get(c.orgKey);
      if (key && c.label) ownerLabels[key] = c.label;
    }
  }

  const thisMonth = monthStart(now, zone);
  const starts = [thisMonth];
  if (member.joinedAt < thisMonth) starts.unshift(monthStart(now, zone, -1));

  let ok = true;
  let labels: Record<string, string> | null = null;
  for (const start of starts) {
    const month = monthKeyOf(start, zone);
    const from = Math.max(start, member.joinedAt);
    const measured = await work(db, from, monthStart(start, zone, 1), now, zone);
    const current = practiceTotals(measured.lines, keys);
    const currentCounts = practiceCounts(measured.visits, measured.reasons, keys);
    const before = added[month] ?? { clients: {}, counted: false };
    const diff = difference(current, before.clients);
    const countDiff = difference(currentCounts, before.counts ?? {});
    const hasTime = !isEmptyTotals(current) || before.counted;

    let done = false;
    for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) {
      const read = await transport.read(member.id, month, token);
      if (read.status === 'closed') {
        await setMembership(db, { ...member, closed: true });
        return false;
      }
      const opened = read.ciphertext ? await openMonth(member, month, read.ciphertext) : null;
      const stored = read.ciphertext ? parseMonth(opened, month) : emptyMonth(month);
      if (!stored) {
        ok = false;
        break;
      }
      let next = addDifference(stored, diff, countDiff);
      if (hasTime && !before.counted) next = { ...next, contributors: next.contributors + 1 };
      if (member.role === 'owner') next = { ...next, labels: ownerLabels };
      const write =
        !isEmptyTotals(diff) ||
        !isEmptyTotals(countDiff) ||
        (hasTime && !before.counted) ||
        (member.role === 'owner' && !sameLabels(stored.labels, ownerLabels) && hasTime);
      if (write) {
        const result = await transport.write(
          member.id,
          month,
          token,
          read.version,
          await sealMonth(member, month, next),
        );
        if (result.status === 'closed') {
          await setMembership(db, { ...member, closed: true });
          return false;
        }
        if (result.status === 'conflict') continue;
      } else {
        next = stored;
      }
      added[month] = {
        clients: current,
        counts: currentCounts,
        counted: before.counted || hasTime,
      };
      if (member.role === 'owner') view[month] = next;
      if (start === thisMonth) labels = next.labels;
      done = true;
    }
    if (!done) ok = false;
  }

  // Keep only the months still being added to.
  const keep = new Set(starts.map((s) => monthKeyOf(s, zone)));
  for (const month of Object.keys(added)) if (!keep.has(month)) delete added[month];
  const recent = Object.keys(view).sort().slice(-VIEW_MONTHS);
  const tx = db.transaction(['meta', 'clients'], 'readwrite');
  const writes: Promise<unknown>[] = [
    tx.objectStore('meta').put(added, 'practiceAdded'),
    tx.objectStore('meta').put({ at: now, ok }, 'practiceSync'),
  ];
  if (member.role === 'owner') {
    writes.push(
      tx
        .objectStore('meta')
        .put(Object.fromEntries(recent.map((m) => [m, view[m]])), 'practiceView'),
    );
  } else if (labels) {
    // The owner's names for clients, shown where this person has not named the client themselves.
    for (const c of clients) {
      const key = keys.get(c.orgKey);
      const shared = key ? labels[key] : undefined;
      if (shared !== c.sharedLabel) {
        const { sharedLabel: _, ...rest } = c;
        writes.push(
          tx.objectStore('clients').put(shared ? { ...rest, sharedLabel: shared } : rest),
        );
      }
    }
  }
  await Promise.all([...writes, tx.done]);
  return ok;
}
