/**
 * A practice: Mirrors that add their time to one shared, encrypted total per month. Each Mirror
 * keeps what it has added so far on its own device and, once a day, adds only the difference, so
 * the total holds the practice's time without any one person's figure in it.
 */
import {
  addDifference,
  addMark,
  applyResolutions,
  buildIntervals,
  type ClientTotals,
  correctedIntervals,
  correctedWork,
  difference,
  emptyMonth,
  hasMark,
  isEmptyTotals,
  monthStart,
  type PracticeMonth,
  parseMonth,
  practiceCounts,
  practiceTotals,
  visitsIn,
} from '@mirror/core';
import {
  allFacts,
  clientLinks,
  type MirrorDB,
  monthKeyOf,
  observationsBetween,
  practiceZone,
} from './db.ts';
import {
  newMark,
  newPractice,
  openMonth,
  type PracticeSecret,
  practiceOrg,
  sealMonth,
  writeToken,
} from './practice-crypto.ts';
import { leavingFrom, TAKING_PART, type TakingPart } from './taking-part.ts';

const LOOKBACK_MS = 24 * 3_600_000;
const LOOKAHEAD_MS = 2 * 60_000;
const ATTEMPTS = 4;
const VIEW_MONTHS = 6;
/**
 * How long a Mirror remembers what it added, well past the last time it could add to a month. It is
 * also how long it keeps trying to send a no that was given in time.
 */
const REMEMBER_MONTHS = 6;

export interface Membership extends PracticeSecret {
  role: 'owner' | 'member';
  /** Only time recorded from here on counts towards the practice. */
  joinedAt: number;
  /** The owner closed the practice or gave it a new code: nothing more is added until a new code. */
  closed?: boolean;
  /** When the code last changed. Colleagues' time is missing until each has the new one. */
  renewedAt?: number;
  /** The person has read the notice shown when this Mirror joined. */
  noticeSeen?: boolean;
}

/** What this person said when asked whether their time may count in comparisons, and when. */
export interface PeerAnswer {
  agreed: boolean;
  at: number;
  /** When they said no before this answer, oldest first. One of them may still have to be sent. */
  refusals?: number[];
}

const PEER_ANSWER = 'peerAnswer';
/** On an owner's Mirror, set with what the practice takes part in. On others, read from the total. */
export const PEER_ASKED = 'peerAsked';

export async function peerAnswer(db: MirrorDB): Promise<PeerAnswer | null> {
  return ((await db.get('meta', PEER_ANSWER)) as PeerAnswer | undefined) ?? null;
}

/** Takes effect at the next turn. Only months that begin after agreeing count as agreed. */
export async function answerPeers(db: MirrorDB, agreed: boolean, now: number): Promise<void> {
  const before = await peerAnswer(db);
  if (before?.agreed === agreed) return;
  const refusals = [...(before?.refusals ?? []), ...(before && !before.agreed ? [before.at] : [])];
  const answer: PeerAnswer = { agreed, at: now, ...(refusals.length ? { refusals } : {}) };
  await db.put('meta', answer, PEER_ANSWER);
}

/** The practice takes part in comparisons, so this person has a question to answer. */
export async function peersAsked(db: MirrorDB): Promise<boolean> {
  return (await db.get('meta', PEER_ASKED)) === true;
}

export interface SyncStatus {
  at: number;
  ok: boolean;
  /** The last time every month was read and added to. */
  okAt?: number;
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
export type WriteResult =
  | { status: 'ok' }
  | { status: 'conflict' }
  | { status: 'closed' }
  /** The server will never take this, for example because it is too large. Nothing was saved. */
  | { status: 'refused' };

export async function membership(db: MirrorDB): Promise<Membership | null> {
  return ((await db.get('meta', 'practice')) as Membership | undefined) ?? null;
}

/** This Mirror's part in a practice, or null when it adds nothing to one. */
export async function practiceRole(db: MirrorDB): Promise<Membership['role'] | null> {
  const member = await membership(db);
  return member && !member.closed ? member.role : null;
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
    // What was agreed to for another practice ends here, and what it sent is still to be removed.
    const part = (await tx.store.get(TAKING_PART)) as TakingPart | undefined;
    if (part) writes.push(tx.store.put(leavingFrom(part, now), TAKING_PART));
    writes.push(
      tx.store.put(
        { id, key, salt, role, joinedAt: now, noticeSeen: role === 'owner' },
        'practice',
      ),
      ...['practiceOrgs', 'practiceView', PEER_ANSWER, PEER_ASKED].map((k) => tx.store.delete(k)),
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
export async function renewPractice(
  db: MirrorDB,
  transport: PracticeTransport,
  now = Date.now(),
): Promise<boolean> {
  const member = await membership(db);
  if (member?.role !== 'owner' || member.closed) return false;
  if (!(await transport.close(member.id, await writeToken(member)))) return false;
  const fresh = newPractice(member.salt);
  const tx = db.transaction('meta', 'readwrite');
  await Promise.all([
    tx.store.put({ ...member, id: fresh.id, key: fresh.key, renewedAt: now }, 'practice'),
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
    [
      'practice',
      'practiceOrgs',
      'practiceAdded',
      'practiceView',
      'practiceSync',
      PEER_ANSWER,
      PEER_ASKED,
    ].map((k) => tx.store.delete(k)),
  );
  await tx.done;
  return true;
}

/** A month of the practice's total, and when this Mirror last read it. */
export type ViewedMonth = PracticeMonth & { readAt?: number };

/** The practice's months as last read, for the owner's view. */
export async function practiceView(db: MirrorDB): Promise<Record<string, ViewedMonth>> {
  return ((await db.get('meta', 'practiceView')) as Record<string, ViewedMonth>) ?? {};
}

export async function syncStatus(db: MirrorDB): Promise<SyncStatus | null> {
  return ((await db.get('meta', 'practiceSync')) as SyncStatus | undefined) ?? null;
}

export { monthKeyOf };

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
  const facts = await allFacts(db);
  const corrected = correctedWork(intervals, facts, from, end, zone);
  return {
    lines: corrected.lines,
    visits: visitsIn(correctedIntervals(intervals, facts, zone, { sittings: true }), from, end),
    reasons: corrected.reasons,
  };
}

interface Counted {
  clients: ClientTotals;
  /** Return visits and reasons given, added so far. Missing for months added before counts. */
  counts?: ClientTotals;
  counted: boolean;
  /** Counted as having agreed to comparisons before the month began. */
  agreed?: boolean;
}

/** What this Mirror has added to a month so far. */
interface Added extends Counted {
  /**
   * An addition that was sent and not yet answered. It is kept before sending, because when the
   * connection fails there is no telling whether the server had already saved it.
   */
  sent?: { mark: string; version: number; ciphertext: string; then: Counted };
}

function sameLabels(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** The middle of a month such as "2026-12", which falls in that month in any time zone. */
function middleOf(month: string): number {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return Date.UTC(year, mon - 1, 15, 12);
}

/**
 * The months, oldest first, that this person said no to in time and that still count them as
 * agreeing, because the no could not be sent before the month after was over.
 */
function lateRefusals(
  added: Record<string, Added>,
  answer: PeerAnswer | null,
  before: string,
  zone: string,
): number[] {
  const refusals = [...(answer?.refusals ?? []), ...(answer && !answer.agreed ? [answer.at] : [])];
  return Object.keys(added)
    .sort()
    .filter((month) => {
      const { agreed, sent } = added[month] as Added;
      const middle = middleOf(month);
      const [from, to] = [monthStart(middle, zone), monthStart(middle, zone, 2)];
      return (
        month < before &&
        (agreed || sent?.then.agreed) &&
        refusals.some((at) => at >= from && at < to)
      );
    })
    .map((month) => monthStart(middleOf(month), zone));
}

function withoutSent({ sent: _, ...counted }: Added): Counted {
  return counted;
}

/** One turn at a time across Mirror's worker and pages, so two cannot both add the same time. */
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? (locks.request('mirror-practice', task) as Promise<T>) : task();
}

/**
 * Adds this Mirror's new time to the practice's months: the month so far, and last month while
 * its last days may not be in yet. An older month is visited only to take back an agreement, when
 * the person's no could not be sent in time. Returns false when a month could not be added to or the
 * practice is closed, and throws when the server could not be reached. Either way the next turn
 * carries on from what did arrive.
 */
export function syncPractice(
  db: MirrorDB,
  transport: PracticeTransport,
  now: number,
): Promise<boolean> {
  return oneAtATime(() => addMonths(db, transport, now));
}

async function addMonths(
  db: MirrorDB,
  transport: PracticeTransport,
  now: number,
): Promise<boolean> {
  const member = await membership(db);
  if (!member || member.closed) return false;
  const zone = await practiceZone(db);
  const token = await writeToken(member);
  const keys = await practiceKeys(db);
  // Time given to a client in the person's list is for the page's client joined to it, by whose
  // key the practice knows it.
  for (const [own, shown] of await clientLinks(db)) {
    const key = keys.get(own);
    if (key && !keys.has(shown)) keys.set(shown, key);
  }
  const added = ((await db.get('meta', 'practiceAdded')) as Record<string, Added>) ?? {};
  const view = await practiceView(db);
  const clients = await db.getAll('clients');
  const answered = await peerAnswer(db);
  const asks = await peersAsked(db);
  const asking = member.role === 'owner' && asks;

  /**
   * Saves while this Mirror is still in the same practice under the same code. Time added to one
   * practice must not be taken as added to another, nor come back after everything is deleted.
   */
  const save = async (values: Record<string, unknown>): Promise<boolean> => {
    const tx = db.transaction('meta', 'readwrite');
    const current = (await tx.store.get('practice')) as Membership | undefined;
    const same =
      current?.id === member.id &&
      current.key === member.key &&
      current.joinedAt === member.joinedAt;
    if (same) await Promise.all(Object.entries(values).map(([k, v]) => tx.store.put(v, k)));
    await tx.done;
    return same;
  };
  const close = async () => {
    const current = await membership(db);
    if (current) await save({ practice: { ...current, closed: true } });
    return false;
  };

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
  // Months ahead of today are kept: if the computer's date is wrong for a while, forgetting what was
  // added to a month would add it all again once the date is right.
  const oldest = monthKeyOf(monthStart(now, zone, -REMEMBER_MONTHS), zone);
  for (const month of Object.keys(added)) if (month < oldest) delete added[month];

  // The first month that time is added to. Any before it is over and added up.
  const usual = monthKeyOf(starts[0] as number, zone);

  let ok = true;
  let labels: Record<string, string> | null = null;
  let asked = false;
  // New time goes first, so that an older month that cannot be reached never holds it up.
  for (const start of [...starts, ...lateRefusals(added, answered, usual, zone)]) {
    const month = monthKeyOf(start, zone);
    // Its time is not measured again: only the agreement goes.
    const late = month < usual;
    const from = Math.max(start, member.joinedAt);
    const measured = late ? null : await work(db, from, monthStart(start, zone, 1), now, zone);

    /** Notes what the server has from this Mirror. */
    const settle = (value: Added) => {
      added[month] = value;
      return save({ practiceAdded: added });
    };

    let done = false;
    for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) {
      const read = await transport.read(member.id, month, token);
      if (read.status === 'closed') return close();
      const opened = read.ciphertext ? await openMonth(member, month, read.ciphertext) : null;
      const stored = read.ciphertext ? parseMonth(opened, month) : emptyMonth(month);
      if (late && !(read.ciphertext && stored)) {
        // The server no longer has the month, so there is nothing left to take back.
        const { agreed: _, ...rest } = withoutSent(added[month] as Added);
        if (!(await settle(rest))) return false;
        done = true;
        break;
      }
      if (!stored) {
        ok = false;
        break;
      }

      let before: Added = added[month] ?? { clients: {}, counted: false };
      const sent = before.sent;
      if (sent && !hasMark(stored, sent.mark) && read.version === sent.version) {
        // It has not arrived, but a slow connection could still deliver it. Sending the very same
        // addition again settles it: whichever copy comes second is refused.
        const result = await transport.write(
          member.id,
          month,
          token,
          sent.version,
          sent.ciphertext,
        );
        if (result.status === 'closed') return close();
        if (result.status === 'ok' && !(await settle(sent.then))) return false;
        if (result.status === 'refused' && !(await settle(withoutSent(before)))) return false;
        continue;
      }
      if (sent) {
        // Either it arrived, or the month has moved on without it and it never can.
        before = hasMark(stored, sent.mark) ? sent.then : withoutSent(before);
        if (!(await settle(before))) return false;
      }

      const current = measured ? practiceTotals(measured.lines, keys) : before.clients;
      const currentCounts = measured
        ? practiceCounts(measured.visits, measured.reasons, keys)
        : (before.counts ?? {});
      const diff = difference(current, before.clients);
      const countDiff = difference(currentCounts, before.counts ?? {});
      const hasTime = !isEmptyTotals(current) || before.counted;
      const counted = before.counted || hasTime;
      // Never part of a month, and never for a month that had begun when the person agreed.
      // Counted only while the practice asks. A month counted before it stopped stays as it is.
      const agreed =
        !late &&
        counted &&
        answered?.agreed === true &&
        answered.at < start &&
        (before.agreed === true || asks || stored.asks === true);
      const then: Counted = {
        clients: current,
        counts: currentCounts,
        counted,
        ...(agreed ? { agreed } : {}),
      };

      let next = addDifference(stored, diff, countDiff);
      if (hasTime && !before.counted) next = { ...next, contributors: next.contributors + 1 };
      if (agreed !== (before.agreed ?? false))
        next = { ...next, agreed: Math.max(0, (next.agreed ?? 0) + (agreed ? 1 : -1)) };
      if (member.role === 'owner') {
        const { asks: _, ...rest } = next;
        next = { ...rest, labels: ownerLabels, ...(asking ? { asks: true as const } : {}) };
      }
      const write =
        !isEmptyTotals(diff) ||
        !isEmptyTotals(countDiff) ||
        (hasTime && !before.counted) ||
        agreed !== (before.agreed ?? false) ||
        // Also from an owner with no time in the month, or nobody would ever be asked.
        (member.role === 'owner' && asking !== (stored.asks ?? false)) ||
        (member.role === 'owner' && !sameLabels(stored.labels, ownerLabels) && hasTime);
      if (write) {
        const mark = newMark();
        next = addMark(next, mark);
        const ciphertext = await sealMonth(member, month, next);
        const { version } = read;
        if (!(await settle({ ...before, sent: { mark, version, ciphertext, then } }))) return false;
        const result = await transport.write(member.id, month, token, version, ciphertext);
        if (result.status === 'closed') return close();
        // Refused, most likely because another Mirror added first. A browser may also repeat a
        // request whose answer it lost, so what was sent is kept until the month is read again.
        if (result.status === 'conflict') continue;
        if (result.status === 'refused') {
          // Left for a later turn, without holding up the other month.
          if (!(await settle(withoutSent(before)))) return false;
          break;
        }
      } else {
        next = stored;
      }
      if (!(await settle(then))) return false;
      if (member.role === 'owner') {
        const { marks: _, ...shown } = next;
        view[month] = { ...shown, readAt: now };
      }
      if (start === thisMonth) labels = next.labels;
      if (!late) asked ||= next.asks === true;
      done = true;
    }
    if (!done) ok = false;
  }

  // What was sent to be compared stands only while everyone in the month agrees. A colleague's no
  // may arrive long after it was given, so a month something was sent for is read at every turn while
  // it is held here, or once if that is after their Mirror has forgotten it. Under a new code the
  // total has only those who have it.
  const part = (await db.get('meta', TAKING_PART)) as TakingPart | undefined;
  const sent = member.role === 'owner' ? (part?.sent ?? []) : [];
  const months = new Set(sent.flatMap((s) => (s.purpose === 'peer' ? [s.period] : [])));
  // A result rests on months both sides of the change, so for one all of them are read.
  const results = sent.some((s) => s.purpose === 'outcome');
  for (const [month, shown] of Object.entries(view)) {
    if (!results && !months.has(month)) continue;
    const { readAt = 0 } = shown;
    const middle = middleOf(month);
    const forgotten = monthStart(middle, zone, REMEMBER_MONTHS + 1);
    if (month >= usual || readAt < monthStart(middle, zone, 1) || readAt >= forgotten) continue;
    if (member.renewedAt !== undefined && member.renewedAt > readAt) continue;
    // One that cannot be reached is left for the next turn: the months above are in all the same.
    const read = await transport.read(member.id, month, token).catch(() => null);
    if (!read) continue;
    if (read.status === 'closed') return close();
    const total =
      read.ciphertext && parseMonth(await openMonth(member, month, read.ciphertext), month);
    // Noted as read even when the server no longer has it, or it would be asked for without end.
    const { marks: _, ...latest } = total || shown;
    view[month] = { ...latest, readAt: now };
  }

  const last = await syncStatus(db);
  const okAt = ok ? now : (last?.okAt ?? (last?.ok ? last.at : undefined));
  const recent = Object.keys(view).sort().slice(-VIEW_MONTHS);
  const finished = await save({
    practiceSync: { at: now, ok, ...(okAt === undefined ? {} : { okAt }) },
    ...(member.role === 'owner'
      ? { practiceView: Object.fromEntries(recent.map((m) => [m, view[m]])) }
      : // Said only once the owner's Mirror has: a practice that takes no part leaves nothing here.
        asked || (await peersAsked(db))
        ? { [PEER_ASKED]: asked }
        : {}),
  });
  if (!finished) return false;
  if (member.role === 'member' && labels) {
    // The owner's names for clients, shown where this person has not named the client themselves.
    const tx = db.transaction('clients', 'readwrite');
    const writes: Promise<unknown>[] = [];
    for (const c of await tx.store.getAll()) {
      const key = keys.get(c.orgKey);
      const shared = key ? labels[key] : undefined;
      if (shared !== c.sharedLabel) {
        const { sharedLabel: _, ...rest } = c;
        writes.push(tx.store.put(shared ? { ...rest, sharedLabel: shared } : rest));
      }
    }
    await Promise.all([...writes, tx.done]);
  }
  return ok;
}
