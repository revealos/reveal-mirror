import type { TodaySummary } from './summary.ts';

/** Messages between the popup, Xero pages and the background worker. */
export type Message =
  | { type: 'xero-org'; code: string | null }
  | { type: 'report-org' }
  | { type: 'page-task'; task: string | null }
  /** From the panel: answered with a PanelState. */
  | { type: 'panel-state' }
  /** From the panel: open the page where Mirror is set up. */
  | { type: 'open-welcome' }
  | { type: 'open-dashboard' }
  | { type: 'pause' }
  | { type: 'resume' }
  /** Answered once everything is deleted and measuring has started again. */
  | { type: 'delete-all' };

/** What the panel shows. It runs inside a web page, so it cannot read Mirror's storage itself. */
export interface PanelState {
  summary: TodaySummary;
  paused: boolean;
  xeroEnabled: boolean;
}
