import type { JobState } from '@mirror/core';

/** How each state reads. The person sets these; Mirror never does. */
export const STATE_LABELS: Record<JobState, string> = {
  in_progress: 'In progress',
  done: 'Done',
  waiting_client: 'Waiting on client',
  waiting_documents: 'Waiting for documents',
  waiting_review: 'Waiting for review',
  waiting_third_party: 'Waiting on someone else',
  blocked: 'Stuck on a problem',
  paused: 'Paused for other work',
  later: 'Continuing later',
  other: 'Other',
};

/** The three offered first, in the panel. The rest are one step away. */
export const QUICK_STATES: readonly JobState[] = ['done', 'waiting_client', 'paused'];

/** Shorter words for the panel, where space is tight. */
export const QUICK_LABELS: Partial<Record<JobState, string>> = {
  done: 'Done',
  waiting_client: 'Waiting on client',
  paused: 'Paused',
};

const DAY_MS = 86_400_000;

/** "3 days", "1 day", "under a day". */
export function formatDays(ms: number): string {
  const days = Math.floor(ms / DAY_MS);
  if (days < 1) return 'under a day';
  return days === 1 ? '1 day' : `${days} days`;
}
