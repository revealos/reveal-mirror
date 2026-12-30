import type { FamilyId } from './bench/contract.ts';
import type { HostToolId } from './providers/byhost.ts';

/** Applications Mirror can observe: those with their own address rules, then those read by host. */
export type ProviderId =
  | 'xero'
  | 'freeagent'
  | 'sage'
  | 'quickbooks'
  | 'companies_house'
  | 'ignition'
  | 'senta'
  | 'xpm'
  | 'karbon'
  | HostToolId;

/** Coarse category of accounting work, derived from where the user is in a provider. */
export type WorkflowId =
  | 'bank_reconciliation'
  | 'transactions'
  | 'sales'
  | 'purchases'
  | 'reporting'
  | 'tax'
  | 'payroll'
  | 'contacts'
  | 'settings'
  /** Statutory filings for a company, such as accounts and confirmation statements. */
  | 'filing'
  /** The practice's own work about a client: jobs, deadlines, proposals, time and billing. */
  | 'practice'
  /** Anti-money-laundering and identity checks on a client. */
  | 'compliance'
  /** Email, chat and calls. */
  | 'communication'
  /** Spreadsheets, documents and files outside the accounting applications. */
  | 'documents'
  | 'other';

/**
 * How a client was assigned to a span of time.
 *
 * - `observed`: the provider showed which organisation was open.
 * - `inferred`: the page did not show it, so the last organisation seen in the same tab is
 *   suggested. Inferred time is kept out of client figures until the user confirms it.
 * - `confirmed`: the user assigned the time.
 * - `unknown`: no organisation could be determined. Never attributed to a guessed client.
 */
export type Attribution = 'observed' | 'inferred' | 'confirmed' | 'unknown';

/**
 * Where a page's task came from. Kept on every record so that guessed tasks can always be shown
 * apart, reviewed or left out.
 *
 * - `address`: the page's address said it.
 * - `layout`: the page matched a known page layout, or an approved mapping for its kind of page.
 * - `model`: smart mode's on-device model recognised it from the page's labels.
 * - `person`: the person said what they were doing.
 * - `none`: nothing said; the task is `other`.
 * - `unknown`: recorded before Mirror kept this.
 */
export type TaskSource = 'address' | 'layout' | 'model' | 'person' | 'none' | 'unknown';

/**
 * Format of the records Mirror writes. Records without a version were written by version 1, which
 * kept neither the task source nor whether there was input each minute. Version 3 added the kind of
 * page (`family`). Since version 4 one late checkpoint no longer loses the time around it. Older
 * records are read as they always were.
 */
export const RECORD_VERSION = 4;

/** Milliseconds since the Unix epoch. */
export type Timestamp = number;

export type IdleState = 'active' | 'idle' | 'locked';

/** `sw-start` also follows `resume`: the browser's state is forgotten and stated again after it. */
export type LifecycleEvent = 'sw-start' | 'install' | 'update' | 'pause' | 'resume';

/**
 * A single timestamped signal from the browser, already reduced to the minimum Mirror keeps.
 * Observations never carry URLs, page titles or client names. Organisation and record
 * identifiers appear only as keyed hashes, and records only of the published kinds (RECORD_TYPES).
 */
export type Observation =
  | {
      kind: 'context';
      ts: Timestamp;
      tabId: number;
      /** Null when the tab is not on an enabled provider. */
      provider: ProviderId | null;
      /** Keyed hash of the provider's organisation identifier; null when it cannot be determined. */
      orgKey: string | null;
      workflow: WorkflowId;
      /** Where the organisation identifier was read from. */
      source: 'url' | 'page' | 'none';
      v?: number;
      /** Where the task came from; absent on version 1 records. */
      taskSource?: TaskSource;
      /** The smart-mode model and reference set that recognised the task, when it was `model`. */
      model?: string;
      /**
       * The record open in the tab, when it is one of the published kinds (RECORD_TYPES): its kind
       * and a keyed hash of its identifier, never the identifier itself.
       */
      record?: { type: string; key: string };
      /**
       * The kind of page, when its address gives no task and it is one of the few in PAGE_FAMILIES.
       * Only this name is kept, never the address it came from.
       */
      family?: FamilyId;
    }
  /**
   * What the person said they are working on in a tab. The client holds until a page there shows
   * one, and the task while the pages give the same task they gave when it was said. Both end when
   * the tab leaves the application. With neither, they took back what they had said.
   */
  | {
      kind: 'working';
      ts: Timestamp;
      tabId: number;
      provider: ProviderId;
      orgKey: string | null;
      workflow?: WorkflowId;
    }
  | { kind: 'focus'; ts: Timestamp; windowFocused: boolean }
  | { kind: 'activeTab'; ts: Timestamp; tabId: number }
  | { kind: 'idle'; ts: Timestamp; state: IdleState }
  | {
      kind: 'checkpoint';
      ts: Timestamp;
      v?: number;
      /**
       * Whether there was keyboard or mouse input anywhere on the computer in the minute before.
       * Absent on version 1 records and on checkpoints Mirror adds when reading.
       */
      input?: boolean;
    }
  | { kind: 'lifecycle'; ts: Timestamp; event: LifecycleEvent };

/** A span of active working time in one provider. `end` is exclusive. */
export interface Interval {
  id: string;
  start: Timestamp;
  end: Timestamp;
  provider: ProviderId;
  /** For `inferred` intervals this is the suggested organisation, not a placement. */
  orgKey: string | null;
  workflow: WorkflowId;
  attribution: Attribution;
  taskSource: TaskSource;
  /** The kind of page, where its address gave no task and Mirror knows the kind. */
  family?: FamilyId;
  /** When the person placed this time with its client, where they did and it is known. */
  placedAt?: Timestamp;
  /** Mirror filled in the client or the task from the person's earlier answers, as they asked. */
  filled?: true;
}

/** A decision to assign the unplaced time in a span to an organisation. */
export interface Resolution {
  start: Timestamp;
  end: Timestamp;
  /** Null takes back an earlier decision about the same time. */
  orgKey: string | null;
  /** The task the person gave the time along with its client. Absent when they left it as it was. */
  workflow?: WorkflowId;
  /** Filled in by Mirror from earlier answers. Absent on the person's own decisions. */
  by?: 'mirror';
  /** When it was decided. Absent on decisions kept before this was. */
  ts?: Timestamp;
}
