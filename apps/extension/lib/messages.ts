/** Messages between the popup, Xero pages and the background worker. */
export type Message =
  | { type: 'xero-org'; code: string | null }
  | { type: 'report-org' }
  | { type: 'pause' }
  | { type: 'resume' };
