/**
 * Sharing the practice's monthly hours per activity with Reveal. Only a practice owner can switch
 * it on, and it is off until they do. What is sent is the practice-wide hours per activity for a
 * finished month, with no clients, names, people or counts in it, under a random id that has
 * nothing to do with the practice key, so that a month can be replaced and everything removed.
 */
import { activityHours, monthStart, zoneParts } from '@mirror/core';
import { type MirrorDB, practiceZone } from './db.ts';
import { membership, monthKeyOf, practiceView } from './practice.ts';
import { toBase64url } from './practice-crypto.ts';

/** Last month is sent once this many days of the new month have passed, so its last days are in. */
export const SEND_FROM_DAY = 7;
const KEEP_SENT = 24;

export interface Sharing {
  /** Random, 128 bits. Names these figures to Reveal and nothing else. */
  share: string;
  /** Random, 256 bits. Lets only this Mirror replace or remove them. */
  token: string;
  since: number;
  /** Months already sent. */
  sent: string[];
  /** A month was being sent and no answer has come, so Reveal may hold more than `sent` lists. */
  unsure?: boolean;
  /** The owner switched sharing off and removing what was sent has not gone through yet. */
  stopping?: boolean;
}

export interface SharedTransport {
  put(share: string, token: string, month: string, hours: Record<string, number>): Promise<boolean>;
  remove(share: string, token: string): Promise<boolean>;
}

const random = (bytes: number) => toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sharing(db: MirrorDB): Promise<Sharing | null> {
  return ((await db.get('meta', 'sharing')) as Sharing | undefined) ?? null;
}

/**
 * Owner only. Nothing is sent until the next turn after a month has finished. Refused while a
 * removal is outstanding: starting again would lose the only token that can finish it.
 */
export async function startSharing(db: MirrorDB, now: number): Promise<boolean> {
  const member = await membership(db);
  if (member?.role !== 'owner' || member.closed) return false;
  const current = await sharing(db);
  if (current) return !current.stopping;
  await db.put(
    'meta',
    { share: random(16), token: random(32), since: now, sent: [] } satisfies Sharing,
    'sharing',
  );
  return true;
}

/** Whether Reveal has, or may have, anything to remove. */
export const mayHoldHours = (s: Sharing): boolean => s.sent.length > 0 || Boolean(s.unsure);

/**
 * Stops sharing and asks Reveal to remove everything shared. Nothing more is sent either way; if
 * the removal does not go through, it is tried again at the next turn.
 */
export async function stopSharing(db: MirrorDB, transport: SharedTransport): Promise<boolean> {
  const current = await sharing(db);
  if (!current) return true;
  if (!current.stopping) await db.put('meta', { ...current, stopping: true }, 'sharing');
  if (mayHoldHours(current) && !(await transport.remove(current.share, current.token)))
    return false;
  await db.delete('meta', 'sharing');
  return true;
}

/** The month that would be sent now, and its hours, or null when there is none to send. */
export async function monthToShare(
  db: MirrorDB,
  now: number,
): Promise<{ month: string; hours: Record<string, number> } | null> {
  const current = await sharing(db);
  const member = await membership(db);
  if (!current || current.stopping || member?.role !== 'owner') return null;
  const zone = await practiceZone(db);
  if (zoneParts(now, zone).day < SEND_FROM_DAY) return null;
  const month = monthKeyOf(monthStart(now, zone, -1), zone);
  if (current.sent.includes(month)) return null;
  const total = (await practiceView(db))[month];
  if (!total) return null;
  const hours = activityHours(total);
  return Object.keys(hours).length ? { month, hours } : null;
}

/**
 * The daily turn: finishes a removal that did not go through, or sends last month once it is in.
 * Returns null when there was nothing to do.
 */
export async function shareTurn(
  db: MirrorDB,
  transport: SharedTransport,
  now: number,
): Promise<boolean | null> {
  const current = await sharing(db);
  if (!current) return null;
  if (current.stopping) return stopSharing(db, transport);
  const next = await monthToShare(db, now);
  if (!next) return null;
  await db.put('meta', { ...current, unsure: true }, 'sharing');
  if (!(await transport.put(current.share, current.token, next.month, next.hours))) return false;
  const after = await sharing(db);
  if (!after || after.stopping) {
    // Switched off while the month was on its way, so it may have arrived after the removal.
    await db.put('meta', { ...current, unsure: true, stopping: true }, 'sharing');
    return stopSharing(db, transport);
  }
  const { unsure: _, ...known } = current;
  await db.put(
    'meta',
    { ...known, sent: [...current.sent, next.month].slice(-KEEP_SENT) },
    'sharing',
  );
  return true;
}
