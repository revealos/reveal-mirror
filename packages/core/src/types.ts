/** Accounting applications Mirror can observe. */
export type ProviderId = 'xero' | 'freeagent' | 'sage' | 'quickbooks' | 'briefcase';

/** Coarse category of accounting work, derived from where the user is in a provider. */
export type WorkflowId =
  | 'bank_reconciliation'
  | 'transactions'
  | 'sales'
  | 'purchases'
  | 'reporting'
  | 'tax'
  | 'contacts'
  | 'settings'
  | 'other'
  | 'unknown';

/**
 * How a client was assigned to a span of time.
 * `unknown` is a first-class outcome: ambiguous time is never attributed to a guessed client.
 */
export type Attribution = 'observed' | 'inferred' | 'confirmed' | 'unknown';

/** Milliseconds since the Unix epoch. */
export type Timestamp = number;

export type IdleState = 'active' | 'idle' | 'locked';

export type LifecycleEvent = 'sw-start' | 'install' | 'update' | 'pause' | 'resume';

/**
 * A single timestamped signal from the browser, already reduced to the minimum Mirror keeps.
 * Observations never carry URLs, page titles, record identifiers or client names.
 */
export type Observation =
  | {
      kind: 'context';
      ts: Timestamp;
      tabId: number;
      provider: ProviderId | null;
      /** Keyed hash of the provider's organisation identifier; null when it cannot be determined. */
      orgKey: string | null;
      workflow: WorkflowId;
      source: 'url' | 'page' | 'carry';
    }
  | { kind: 'focus'; ts: Timestamp; windowFocused: boolean }
  | { kind: 'activeTab'; ts: Timestamp; tabId: number }
  | { kind: 'idle'; ts: Timestamp; state: IdleState; thresholdSec: number }
  | { kind: 'checkpoint'; ts: Timestamp }
  | { kind: 'lifecycle'; ts: Timestamp; event: LifecycleEvent };

/** A span of active, attributed working time. `end` is exclusive. */
export interface Interval {
  id: string;
  start: Timestamp;
  end: Timestamp;
  provider: ProviderId;
  orgKey: string | null;
  workflow: WorkflowId;
  attribution: Attribution;
}
