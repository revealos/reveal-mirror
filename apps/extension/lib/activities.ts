import type { Activity, LineSource, Reason } from '@mirror/core';
import { WORKFLOW_LABELS } from './summary.ts';

/** Activities a person can give time to. Only these, never anything typed. */
export const NAMED_ACTIVITY_LABELS: Record<string, string> = {
  finding_invoices: 'Finding invoices',
  chasing_documents: 'Chasing documents',
  correcting_errors: 'Correcting errors',
  review: 'Review',
  client_contact: 'Calls and emails with the client',
  unspecified: 'Not sure',
};

export function activityLabel(activity: Activity): string {
  return NAMED_ACTIVITY_LABELS[activity] ?? WORKFLOW_LABELS[activity] ?? activity;
}

export const REASON_LABELS: Record<Reason, string> = {
  missing_paperwork: 'Missing paperwork',
  client_query: 'A question from the client',
  extra_scope: 'Work outside the usual job',
  correction: 'Putting something right',
  other: 'Other',
};

/** How a line of time came to be, in the words the timesheet uses. */
export const SOURCE_LABELS: Record<LineSource, string> = {
  recorded: 'Measured',
  allocated: 'Split by you',
  manual: 'Entered by you',
};
