/** What this Mirror keeps about taking part in comparisons between practices. See bench.ts. */
import type { Contribution, Purpose } from '@mirror/core';

/** Where it is kept in the `meta` store. */
export const TAKING_PART = 'takingPart';

export interface Sent {
  at: number;
  purpose: Purpose;
  period: string;
  body: Contribution['body'];
  /** Sent, and nothing heard back: it may be there, so it is treated as if it were. */
  unsure?: true;
}

export interface TakingPart {
  state: 'joining' | 'on' | 'leaving';
  token: string;
  /** Kept until the service has answered it. */
  invite?: string;
  /** The highest number used so far. */
  n: number;
  /** The wording agreed to. */
  consent: number;
  /** The parts agreed to, and when. Only months that begin after that can be sent. */
  parts: Partial<Record<Purpose, number>>;
  /** Parts turned off whose figures the service has not yet said it removed. */
  drops: Purpose[];
  paused?: true;
  /** The service did not know the invitation, or no longer knows this practice. */
  refused?: true;
  /** Exactly what was sent, newest first. */
  sent: Sent[];
  leavingSince?: number;
}

/**
 * What must outlive everything else: the token, and an invitation nobody has answered yet, until the
 * service has removed the figures.
 */
export const leavingFrom = (t: TakingPart, now: number): TakingPart => ({
  state: 'leaving',
  token: t.token,
  ...(t.invite ? { invite: t.invite } : {}),
  n: t.n,
  consent: t.consent,
  parts: {},
  drops: [],
  sent: [],
  leavingSince: t.leavingSince ?? now,
});
