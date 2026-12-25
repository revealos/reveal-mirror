/**
 * Taking part in comparisons between practices. Off until the owner of a practice presses a button
 * for it, and in released builds there is nothing to press. What is sent is a few rounded figures
 * about a whole month, under a random token that is no part of the practice's own key or of
 * anything else Mirror sends.
 *
 * Every call that changes anything carries a number that only rises, taken and saved before the
 * call is made. The service refuses one lower than it has seen, so a slow request can never put
 * back something removed after it.
 */
import {
  CONSENT_VERSION,
  type Contribution,
  isInvite,
  openPeriod,
  PURPOSES,
  type Purpose,
  periodStart,
  type Release,
} from '@mirror/core';
import type { MirrorDB } from './db.ts';
import type { Answer, BenchTransport } from './net/benchmarks.ts';
import { answerPeers, type Membership, PEER_ASKED, practiceRole } from './practice.ts';
import { TAKING_PART as KEY, leavingFrom, type Sent, type TakingPart } from './taking-part.ts';

export type { Sent, TakingPart } from './taking-part.ts';

const RELEASES = 'releases';
const SENT_KEPT = 24;
/** How long a removal is tried for: by then the service has let everything expire by itself. */
const LEAVE_FOR_MS = 400 * 86_400_000;

export async function takingPart(db: MirrorDB): Promise<TakingPart | null> {
  return ((await db.get('meta', KEY)) as TakingPart | undefined) ?? null;
}

/** Reads, changes and saves in one step, so that a stop in another window is never undone. */
async function change(
  db: MirrorDB,
  next: (now: TakingPart) => TakingPart | null,
): Promise<TakingPart | null> {
  const tx = db.transaction('meta', 'readwrite');
  const current = (await tx.store.get(KEY)) as TakingPart | undefined;
  const value = current ? next(current) : null;
  if (value) await tx.store.put(value, KEY);
  else if (current) await tx.store.delete(KEY);
  // On a Mirror that has since joined another practice, the mark is that practice's.
  const member = (await tx.store.get('practice')) as Membership | undefined;
  if (current && member?.role === 'owner') {
    // Colleagues are asked only while Reveal has accepted the practice and a part has their time in it.
    const asks =
      value?.state === 'on' &&
      !value.refused &&
      ('peer' in value.parts || 'outcome' in value.parts);
    await (asks ? tx.store.put(true, PEER_ASKED) : tx.store.delete(PEER_ASKED));
  }
  await tx.done;
  return value;
}

/** 256 random bits: nothing about the practice, the computer or the browser. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/**
 * The owner agrees to the parts named. Nothing is sent here: the next turn does that. Refused
 * while an earlier removal is unfinished, because it could take the new figures with it.
 */
export async function agree(
  db: MirrorDB,
  invite: string,
  parts: readonly Purpose[],
  now: number,
): Promise<'agreed' | 'invite' | 'leaving' | 'not-owner' | 'nothing'> {
  if ((await practiceRole(db)) !== 'owner') return 'not-owner';
  if (!isInvite(invite.trim())) return 'invite';
  const chosen = PURPOSES.filter((p) => parts.includes(p));
  if (chosen.length === 0) return 'nothing';
  const tx = db.transaction('meta', 'readwrite');
  const current = (await tx.store.get(KEY)) as TakingPart | undefined;
  if (current && (current.state === 'leaving' || !current.refused)) {
    await tx.done;
    return current.state === 'leaving' ? 'leaving' : 'agreed';
  }
  const value: TakingPart = {
    state: 'joining',
    token: newToken(),
    invite: invite.trim(),
    n: 0,
    consent: CONSENT_VERSION,
    parts: Object.fromEntries(chosen.map((p) => [p, now])),
    drops: [],
    sent: [],
  };
  await tx.store.put(value, KEY);
  await tx.done;
  await answerPeers(db, true, now);
  return 'agreed';
}

/** Turns one part on or off. Off takes effect at once, and what was sent for it is removed. */
export async function setPart(
  db: MirrorDB,
  part: Purpose,
  on: boolean,
  now: number,
): Promise<TakingPart | null> {
  return change(db, (t) => {
    if (t.state === 'leaving' || part in t.parts === on) return t;
    // Dated now, so that turning a part on again never reaches back to before it was.
    if (on) return { ...t, parts: { ...t.parts, [part]: now } };
    const { [part]: _, ...parts } = t.parts;
    return {
      ...t,
      parts,
      drops: [...new Set([...t.drops, part])],
      sent: t.sent.filter((s) => s.purpose !== part),
    };
  });
}

export async function setPartPaused(db: MirrorDB, paused: boolean): Promise<TakingPart | null> {
  return change(db, ({ paused: _, ...t }) => (paused ? { ...t, paused } : t));
}

/** Agrees to newer wording, after it has been shown. */
export async function agreeAgain(db: MirrorDB, now: number): Promise<TakingPart | null> {
  return change(db, (t) => ({
    ...t,
    consent: CONSENT_VERSION,
    parts: Object.fromEntries(Object.keys(t.parts).map((p) => [p, now])),
  }));
}

/**
 * Stops taking part and asks for everything sent to be removed. From this moment nothing else is
 * sent, on this computer or offline; the removal itself is tried until it is answered.
 */
export async function leave(db: MirrorDB, now: number): Promise<void> {
  await change(db, (t) => leavingFrom(t, now));
}

/**
 * Works out what there is to send for a purpose and period, from what was agreed at `since`. None
 * means that anything sent for it has to go. Null means that it cannot be told yet.
 */
export type BodiesFor = (
  purpose: Purpose,
  period: string,
  since: number,
) => Promise<Contribution['body'][] | null>;

/** The period taken this month, or `ago` months before, whether or not in its days for sending. */
function periodThisMonth(purpose: Purpose, now: number, ago = 0): string | null {
  const d = new Date(now);
  return openPeriod(purpose, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - ago, 10));
}

/** What a contribution replaces when it is sent again: for changes, the one of the same kind. */
const slotOf = (s: Pick<Sent, 'purpose' | 'period' | 'body'>) =>
  [s.purpose, s.period, 'change' in s.body ? s.body.change : ''].join('|');

/** One turn at a time across Mirror's worker and pages. */
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? (locks.request('mirror-taking-part', task) as Promise<T>) : task();
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Finishes any removal, then sends what is due. Makes no call at all for a Mirror that never
 * agreed. Throws when the service could not be reached; the next turn carries on.
 */
export function contributeTurn(
  db: MirrorDB,
  transport: BenchTransport,
  bodiesFor: BodiesFor,
  now: number,
): Promise<{ calls: number }> {
  return oneAtATime(async () => {
    let calls = 0;
    const call = (c: Parameters<BenchTransport['contribute']>[0]): Promise<Answer> => {
      calls += 1;
      return transport.contribute(c);
    };
    /** Takes the next number, unless `still` says things have changed since. */
    const number = async (still: (t: TakingPart) => boolean) => {
      let taken: TakingPart | null = null;
      await change(db, (t) => {
        if (!still(t)) return t;
        taken = { ...t, n: t.n + 1 };
        return taken;
      });
      return taken as TakingPart | null;
    };
    const removed = async (t: TakingPart) => {
      if (now - (t.leavingSince ?? now) > LEAVE_FOR_MS) return true;
      const { token, invite } = t;
      return (await call({ op: 'leave', token, ...(invite ? { invite } : {}) })) === 'ok';
    };

    let t = await takingPart(db);
    if (!t) return { calls };

    // Leaving the practice, or closing it, ends taking part in its name.
    if (t.state !== 'leaving' && (await practiceRole(db)) !== 'owner') {
      await leave(db, now);
      t = await takingPart(db);
      if (!t) return { calls };
    }
    if (t.state === 'leaving') {
      if (await removed(t)) await change(db, (x) => (x.state === 'leaving' ? null : x));
      return { calls };
    }

    if (t.state === 'joining') {
      if (t.refused || !t.invite) return { calls };
      const answer = await call({ op: 'join', invite: t.invite, token: t.token });
      t = await change(db, (x) => {
        if (x.state !== 'joining' || x.token !== t?.token) return x;
        if (answer !== 'ok') return { ...x, refused: true };
        const { invite: _, ...rest } = x;
        // The service takes only periods that begin after it heard, which may be days later.
        const parts = Object.fromEntries(Object.keys(x.parts).map((p) => [p, now]));
        return { ...rest, state: 'on', parts };
      });
    }
    if (t?.state !== 'on') return { calls };

    for (const part of t.drops) {
      const taken = await number((x) => x.state === 'on' && x.drops.includes(part));
      if (!taken) continue;
      const answer = await call({ op: 'drop', token: taken.token, n: taken.n, purpose: part });
      if (answer === 'unknown') {
        await change(db, (x) => ({ ...x, refused: true }));
        break;
      }
      if (answer === 'ok')
        await change(db, (x) => ({ ...x, drops: x.drops.filter((p) => p !== part) }));
    }

    const token = t.token;
    const holds = (x: TakingPart, purpose: Purpose) =>
      x.state === 'on' &&
      x.token === token &&
      !x.refused &&
      purpose in x.parts &&
      !x.drops.includes(purpose);
    const due = (x: TakingPart, purpose: Purpose) =>
      holds(x, purpose) && !x.paused && x.consent === CONSENT_VERSION;
    // Last month's as well: a no read on its last day may still have to be acted on. So does one
    // about anything sent before that, where this Mirror was not opened for a month or more.
    const noted = t.sent;
    const looks = PURPOSES.flatMap((purpose) => {
      const recent = (purpose === 'correction' ? [0] : [1, 0]).map((ago) =>
        periodThisMonth(purpose, now, ago),
      );
      // Counts of the owner's own answers have nobody else's time in them.
      const earlier =
        purpose === 'correction'
          ? []
          : noted.flatMap((s) => (s.purpose === purpose ? [s.period] : [])).sort();
      return [...new Set([...earlier, ...recent])].map((period) => [purpose, period] as const);
    });
    for (const [purpose, period] of looks) {
      const before = await takingPart(db);
      const since = before?.parts[purpose];
      if (!period || !before || since === undefined || !holds(before, purpose)) continue;
      const here = (s: Sent) => s.purpose === purpose && s.period === period;
      // Only periods that begin after agreeing. The service refuses any other. One sent before newer
      // wording was agreed to is still looked at, because it may have to be taken back.
      const mayAdd = periodStart(period) > since;
      if (!mayAdd && !before.sent.some(here)) continue;
      const bodies = await bodiesFor(purpose, period, mayAdd ? since : 0);
      if (!bodies) continue;

      // Someone has said no since, or the time was corrected: what was sent no longer stands. This
      // is done while paused and after the days for sending too, because it only takes away.
      const slots = new Set(bodies.map((body) => slotOf({ purpose, period, body })));
      let left = false;
      for (const gone of before.sent.filter((s) => here(s) && !slots.has(slotOf(s)))) {
        left = true;
        const taken = await number((x) => holds(x, purpose));
        if (!taken) break;
        // Only the kind of change that fell away. After the days for sending, the others could not
        // be sent again.
        const kind = 'change' in gone.body ? { change: gone.body.change } : {};
        const answer = await call({ op: 'drop', token, n: taken.n, purpose, period, ...kind });
        if (answer === 'unknown') await change(db, (x) => ({ ...x, refused: true }));
        if (answer !== 'ok') break;
        const slot = slotOf(gone);
        await change(db, (x) => ({ ...x, sent: x.sent.filter((s) => slotOf(s) !== slot) }));
        left = false;
      }
      if (left) continue;

      if (!mayAdd || openPeriod(purpose, now) !== period) continue;
      const sent = (await takingPart(db))?.sent ?? [];
      for (const body of bodies) {
        const entry: Sent = { at: now, purpose, period, body };
        const slot = slotOf(entry);
        if (sent.some((s) => slotOf(s) === slot && !s.unsure && same(s.body, body))) continue;
        const taken = await number((x) => due(x, purpose));
        if (!taken) break;
        /** Noted before it goes, so that it can be taken back even if no answer is heard. */
        const note = (as: Sent | null) =>
          change(db, (x) => {
            if (!holds(x, purpose)) return x;
            const others = x.sent.filter((s) => slotOf(s) !== slot);
            return { ...x, sent: as ? [as, ...others].slice(0, SENT_KEPT) : others };
          });
        const earlier = sent.find((s) => slotOf(s) === slot) ?? null;
        await note({ ...entry, unsure: true });
        const answer = await call({
          op: 'put',
          token,
          n: taken.n,
          consent: CONSENT_VERSION,
          ...({ purpose, period, body } as Contribution),
        });
        await note(answer === 'ok' ? entry : earlier);
        // Reveal removed this practice, or gave it a new invitation on another computer.
        if (answer === 'unknown') await change(db, (x) => ({ ...x, refused: true }));
      }
    }
    return { calls };
  });
}

export interface PeerReleases {
  releases: Release[];
  fetchedAt: number;
}

export async function keptReleases(db: MirrorDB): Promise<PeerReleases | null> {
  return ((await db.get('meta', RELEASES)) as PeerReleases | undefined) ?? null;
}

/** Asked for by a person, never by itself. Nothing about the practice is in the request. */
export async function readReleases(
  db: MirrorDB,
  transport: BenchTransport,
  now: number,
): Promise<PeerReleases> {
  const value = { releases: await transport.releases(), fetchedAt: now };
  await db.put('meta', value, RELEASES);
  return value;
}
