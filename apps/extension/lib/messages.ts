import type { Reading } from './shared-company.ts';
import type { TodaySummary } from './summary.ts';

/** Messages between the popup, Mirror's readers on accounting pages and the background worker. */
export type Message =
  /**
   * From a reader on an accounting page: the business the page shows, if it can tell, and the
   * moment since when the page has been for that business. The rest is given when it was read from a
   * value all tabs share: see `Reading` in shared-company.ts.
   */
  | ({ type: 'page-org'; provider: string; code: string | null; since: number } & Partial<Reading>)
  | { type: 'report-org' }
  /** To every tab: the sites Mirror's readers may still run on. A reader on any other stops. */
  | { type: 'allowed-sites'; sites: string[] }
  | { type: 'page-task'; task: string | null }
  /** From the panel: answered with a PanelState. */
  | { type: 'panel-state' }
  /** From the panel: open the page where Mirror is set up. */
  | { type: 'open-welcome' }
  | { type: 'open-dashboard' }
  | { type: 'open-week' }
  /**
   * From the panel or popup: mark a client's task. It names the client and task shown when the
   * person pressed, as another page may be open by the time this arrives.
   */
  | { type: 'mark-state'; state: string; client: number; workflow: string }
  /** From the panel or popup: name the client with this number; answered true once kept. */
  | { type: 'name-client'; client: number; name: string }
  | { type: 'pause' }
  | { type: 'resume' }
  /** From Mirror's pages: the practice was joined, made or closed, so the daily turn is set again. */
  | { type: 'practice-changed' }
  /** Answered once everything is deleted and measuring has started again. */
  | { type: 'delete-all' };

/** What the panel shows. It runs inside a web page, so it cannot read Mirror's storage itself. */
export interface PanelState {
  summary: TodaySummary;
  /** When measuring starts again by itself; null while measuring. */
  resumesAt: number | null;
  /** At least one accounting application has been allowed. */
  enabled: boolean;
}
