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
  | 'payroll'
  | 'contacts'
  | 'settings'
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
      /** Null when the tab is not on an enabled provider. */
      provider: ProviderId | null;
      /** Keyed hash of the provider's organisation identifier; null when it cannot be determined. */
      orgKey: string | null;
      workflow: WorkflowId;
      /** Where the organisation identifier was read from. */
      source: 'url' | 'page' | 'none';
    }
  | { kind: 'focus'; ts: Timestamp; windowFocused: boolean }
  | { kind: 'activeTab'; ts: Timestamp; tabId: number }
  | { kind: 'idle'; ts: Timestamp; state: IdleState }
  | { kind: 'checkpoint'; ts: Timestamp }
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
}

/** A user's decision to assign a span of time to an organisation. */
export interface Resolution {
  start: Timestamp;
  end: Timestamp;
  orgKey: string;
}
