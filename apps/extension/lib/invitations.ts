import { DEFAULT_ZONE, daysApart } from '@mirror/core';
import type { MirrorDB } from './db.ts';

const DAY = 86_400_000;
/** No invitation in the first three days of measuring. */
const QUIET_START_DAYS = 3;
/** At least a week between invitations. */
const GAP_MS = 7 * DAY;
/** Closing the review invitation once hides it for 30 days; a second time ends it. */
const SNOOZE_MS = 30 * DAY;
/** The review invitation stops after this many days shown without a reply either way. */
const REVIEW_MAX_DAYS = 3;
/** The reminder is offered from this day of measuring. */
const REMINDER_FROM_DAY = 4;

export type Invitation = 'reminder' | 'review';

/** What Mirror remembers about invitations on this computer. */
export interface InvitationState {
  /** Off when the person turned invitations off in Settings. */
  on: boolean;
  /** The Reveal band at the foot of the dashboard. */
  bandHidden: boolean;
  /** The invitation shown today, kept so a reload shows the same one. */
  current: { kind: Invitation; at: number } | null;
  lastShownAt: number | null;
  /** First day the dashboard showed findings. No invitation is shown that day. */
  findingsFirstSeenAt: number | null;
  reminder: 'open' | 'shown' | 'saved' | 'ended';
  review: { snoozedUntil: number | null; closed: number; shownDays: number; ended: boolean };
}

export const INITIAL_STATE: InvitationState = {
  on: true,
  bandHidden: false,
  current: null,
  lastShownAt: null,
  findingsFirstSeenAt: null,
  reminder: 'open',
  review: { snoozedUntil: null, closed: 0, shownDays: 0, ended: false },
};

/** What the dashboard knows about the data at the time of a visit. */
export interface VisitFacts {
  now: number;
  /** When Mirror first measured time, or null before any. */
  firstRecordedAt: number | null;
  /** Per-hour figures are not yet reliable. */
  figuresEarly: boolean;
  findingsReady: boolean;
  hasClientData: boolean;
  /** The practice's time zone, which days follow. */
  zone?: string;
}

const sameDay = (a: number, b: number, zone: string) => daysApart(a, b, zone) === 0;

/** 1 on the day measuring started. */
export function dayOfRecording(
  firstRecordedAt: number | null,
  now: number,
  zone = DEFAULT_ZONE,
): number {
  if (firstRecordedAt === null) return 0;
  return daysApart(firstRecordedAt, now, zone) + 1;
}

/** `today` is true for the invitation already shown today, which stays for the rest of the day. */
function eligible(kind: Invitation, s: InvitationState, f: VisitFacts, today = false): boolean {
  if (kind === 'reminder') {
    return (
      (s.reminder === 'open' || (today && s.reminder === 'shown')) &&
      f.figuresEarly &&
      dayOfRecording(f.firstRecordedAt, f.now, f.zone) >= REMINDER_FROM_DAY
    );
  }
  const r = s.review;
  return (
    f.findingsReady &&
    s.findingsFirstSeenAt !== null &&
    !sameDay(s.findingsFirstSeenAt, f.now, f.zone ?? DEFAULT_ZONE) &&
    !r.ended &&
    (r.snoozedUntil === null || r.snoozedUntil <= f.now) &&
    (today || r.shownDays < REVIEW_MAX_DAYS)
  );
}

/** The one invitation to show on this visit, if any. The reminder comes before the review. */
export function chooseInvitation(s: InvitationState, f: VisitFacts): Invitation | null {
  if (!s.on || f.firstRecordedAt === null) return null;
  if (s.current && sameDay(s.current.at, f.now, f.zone ?? DEFAULT_ZONE)) {
    return eligible(s.current.kind, s, f, true) ? s.current.kind : null;
  }
  if (dayOfRecording(f.firstRecordedAt, f.now, f.zone) <= QUIET_START_DAYS) return null;
  if (s.lastShownAt !== null && f.now - s.lastShownAt < GAP_MS) return null;
  for (const kind of ['reminder', 'review'] as const) if (eligible(kind, s, f)) return kind;
  return null;
}

/** The Reveal band shows once there is client data, and never beside an invitation. */
export function showBand(s: InvitationState, f: VisitFacts, invitation: Invitation | null) {
  return !s.bandHidden && f.hasClientData && invitation === null;
}

/**
 * Whether an answer in the chat may offer a question about Reveal. That is an invitation too, so it
 * keeps to the same limits, and it stops for good when the review invitation has.
 */
export function mayMention(
  s: InvitationState,
  f: Pick<VisitFacts, 'now' | 'firstRecordedAt' | 'zone'>,
) {
  return (
    s.on &&
    !s.bandHidden &&
    !s.review.ended &&
    dayOfRecording(f.firstRecordedAt, f.now, f.zone) > QUIET_START_DAYS &&
    (s.review.snoozedUntil === null || s.review.snoozedUntil <= f.now) &&
    (s.lastShownAt === null || f.now - s.lastShownAt >= GAP_MS)
  );
}

/** The state after the chat offered it, which the next invitation waits a week from. */
export const afterMention = (s: InvitationState, now: number): InvitationState => ({
  ...s,
  lastShownAt: now,
});

/** The state after a visit that showed `invitation`. */
export function afterVisit(
  s: InvitationState,
  f: VisitFacts,
  invitation: Invitation | null,
): InvitationState {
  const next: InvitationState = { ...s, review: { ...s.review } };
  if (f.findingsReady && next.findingsFirstSeenAt === null) next.findingsFirstSeenAt = f.now;
  if (
    invitation &&
    !(s.current?.kind === invitation && sameDay(s.current.at, f.now, f.zone ?? DEFAULT_ZONE))
  ) {
    next.current = { kind: invitation, at: f.now };
    next.lastShownAt = f.now;
    if (invitation === 'reminder') next.reminder = 'shown';
    else next.review.shownDays += 1;
  }
  return next;
}

/** Closing the reminder ends it; saving it to a calendar completes it. */
export function closeReminder(s: InvitationState, saved: boolean): InvitationState {
  return { ...s, reminder: saved ? 'saved' : 'ended' };
}

export function closeReview(s: InvitationState, now: number): InvitationState {
  const closed = s.review.closed + 1;
  return {
    ...s,
    current: null,
    review: {
      ...s.review,
      closed,
      ended: closed >= 2,
      snoozedUntil: closed >= 2 ? null : now + SNOOZE_MS,
    },
  };
}

/** Undo for a close made by mistake, straight after it. */
export function reopenReview(s: InvitationState, before: InvitationState): InvitationState {
  return { ...s, current: before.current, review: before.review };
}

/** Once a person has asked to talk, the review invitation has done its job. */
export function reviewRequested(s: InvitationState): InvitationState {
  return { ...s, current: null, review: { ...s.review, ended: true } };
}

const KEY = 'invitations';

export async function loadInvitations(db: MirrorDB): Promise<InvitationState> {
  const value = (await db.get('meta', KEY)) as Partial<InvitationState> | undefined;
  return { ...INITIAL_STATE, ...value, review: { ...INITIAL_STATE.review, ...value?.review } };
}

export async function saveInvitations(db: MirrorDB, s: InvitationState): Promise<void> {
  await db.put('meta', s, KEY);
}
