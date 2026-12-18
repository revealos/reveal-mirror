/** Messages between the popup, Xero pages and the background worker. */
export type Message =
  | { type: 'xero-org'; code: string | null }
  | { type: 'report-org' }
  | { type: 'pause' }
  | { type: 'resume' }
  /** Answered once everything is deleted and recording has started again. */
  | { type: 'delete-all' };
