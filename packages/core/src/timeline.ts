import type {
  Attribution,
  Interval,
  Observation,
  ProviderId,
  TaskSource,
  Timestamp,
  WorkflowId,
} from './types.ts';

export interface TimelineOptions {
  /**
   * Longest gap between two consecutive observations that is still counted. The runtime writes
   * a checkpoint at least once a minute while measuring, so a longer gap means the browser or
   * the service worker was not running and nothing is known about that time.
   */
  maxGapMs: number;
  /**
   * How long after time was last counted against an observed client that a page showing no
   * client, in any tab or application, is suggested as the same client. People move from a
   * client's ledger to its documents or payroll and back; this carries the client across.
   */
  carryMs: number;
}

export const DEFAULT_TIMELINE_OPTIONS: TimelineOptions = { maxGapMs: 90_000, carryMs: 300_000 };

interface TabContext {
  provider: ProviderId | null;
  orgKey: string | null;
  workflow: WorkflowId;
  taskSource: TaskSource;
  /** Last organisation observed in this tab for the same provider, used for `inferred`. */
  lastSeen: { provider: ProviderId; orgKey: string } | null;
}

interface State {
  idle: 'active' | 'idle' | 'locked';
  paused: boolean;
  activeTabId: number | null;
  tabs: Map<number, TabContext>;
}

interface SegmentKey {
  provider: ProviderId;
  orgKey: string | null;
  workflow: WorkflowId;
  attribution: Attribution;
  taskSource: TaskSource;
}

/**
 * Orders observations deterministically and drops exact duplicates, so that replaying the same
 * events twice, or in a different order, yields the same timeline.
 */
export function canonicalise(observations: readonly Observation[]): Observation[] {
  const seen = new Map<string, Observation>();
  for (const o of observations) {
    const key = canonicalKey(o);
    if (!seen.has(key)) seen.set(key, o);
  }
  return [...seen.entries()]
    .sort(([ka, a], [kb, b]) => a.ts - b.ts || (ka < kb ? -1 : ka > kb ? 1 : 0))
    .map(([, o]) => o);
}

function canonicalKey(o: Observation): string {
  const entries = Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}

function freshState(paused: boolean): State {
  return { idle: 'active', paused, activeTabId: null, tabs: new Map() };
}

function apply(state: State, o: Observation): State {
  switch (o.kind) {
    case 'focus':
      // Kept in the log, but whether the browser is in front does not stop the clock: people work
      // in Xero alongside a spreadsheet or an email. Idle detection and screen lock do that.
      return state;
    case 'activeTab':
      state.activeTabId = o.tabId;
      return state;
    case 'idle':
      state.idle = o.state;
      return state;
    case 'checkpoint':
      return state;
    case 'lifecycle':
      if (o.event === 'pause') {
        state.paused = true;
        return state;
      }
      if (o.event === 'resume') {
        state.paused = false;
        return state;
      }
      // A restarted service worker has lost the browser state; the runtime re-reports it.
      return freshState(state.paused);
    case 'context': {
      const prev = state.tabs.get(o.tabId);
      let lastSeen = prev?.lastSeen ?? null;
      if (o.provider === null || (lastSeen && lastSeen.provider !== o.provider)) lastSeen = null;
      if (o.provider !== null && o.orgKey !== null)
        lastSeen = { provider: o.provider, orgKey: o.orgKey };
      state.tabs.set(o.tabId, {
        provider: o.provider,
        orgKey: o.orgKey,
        workflow: o.workflow,
        taskSource: o.taskSource ?? 'unknown',
        lastSeen,
      });
      return state;
    }
  }
}

/** The key time is counted under right now, or null when the time is not counted. */
function currentKey(state: State): SegmentKey | null {
  if (state.idle !== 'active' || state.paused || state.activeTabId === null) {
    return null;
  }
  const tab = state.tabs.get(state.activeTabId);
  if (!tab || tab.provider === null) return null;
  if (tab.orgKey !== null) {
    return {
      provider: tab.provider,
      orgKey: tab.orgKey,
      workflow: tab.workflow,
      taskSource: tab.taskSource,
      attribution: 'observed',
    };
  }
  if (tab.lastSeen) {
    return {
      provider: tab.provider,
      orgKey: tab.lastSeen.orgKey,
      workflow: tab.workflow,
      taskSource: tab.taskSource,
      attribution: 'inferred',
    };
  }
  return {
    provider: tab.provider,
    orgKey: null,
    workflow: tab.workflow,
    taskSource: tab.taskSource,
    attribution: 'unknown',
  };
}

function sameKey(a: SegmentKey, b: SegmentKey): boolean {
  return (
    a.provider === b.provider &&
    a.orgKey === b.orgKey &&
    a.workflow === b.workflow &&
    a.attribution === b.attribution &&
    a.taskSource === b.taskSource
  );
}

export function intervalId(start: Timestamp): string {
  return `i${start.toString(36)}`;
}

/**
 * Turns a log of observations into intervals of active time.
 *
 * Time counts only while all of these hold: the system reports the user as active (whether or
 * not the browser is in front), measuring is not paused, and the active tab is on an enabled provider.
 * Time after the last observation, or across a gap longer than `maxGapMs`, is never counted.
 *
 * A page that shows no client is suggested as the last observed client: first the one last
 * seen in the same tab, otherwise, within `carryMs`, the one time was last counted against in
 * any tab or application, unless Mirror was paused in between. Suggested time is marked `inferred` and waits for confirmation.
 *
 * The result is sorted, non-overlapping, and contiguous runs with the same key are merged.
 */
export function buildIntervals(
  observations: readonly Observation[],
  options: TimelineOptions = DEFAULT_TIMELINE_OPTIONS,
): Interval[] {
  const events = canonicalise(observations);
  const out: Interval[] = [];
  let state = freshState(false);
  // The client time was last counted against, and until when it may be carried to pages that
  // show no client. Kept outside `state`, which a service worker restart resets.
  let carry: { orgKey: string; until: Timestamp } | null = null;

  const emit = (start: Timestamp, end: Timestamp, key: SegmentKey) => {
    if (end <= start) return;
    const last = out[out.length - 1];
    if (last && last.end === start && sameKey(last, key)) {
      last.end = end;
    } else {
      out.push({ id: intervalId(start), start, end, ...key });
    }
  };

  for (let i = 0; i < events.length; i++) {
    const event = events[i] as Observation;
    state = apply(state, event);
    // What was open before a pause says nothing about what is open after it.
    if (event.kind === 'lifecycle' && event.event === 'pause') carry = null;
    const next = events[i + 1];
    if (!next || next.ts === event.ts) continue;
    if (next.ts - event.ts > options.maxGapMs) continue;
    const key = currentKey(state);
    if (!key) continue;

    if (key.attribution === 'unknown' && carry && event.ts < carry.until) {
      const split = Math.min(next.ts, carry.until);
      emit(event.ts, split, { ...key, orgKey: carry.orgKey, attribution: 'inferred' });
      emit(split, next.ts, key);
      continue;
    }
    emit(event.ts, next.ts, key);
    if (key.attribution === 'observed' && key.orgKey !== null) {
      carry = { orgKey: key.orgKey, until: next.ts + options.carryMs };
    }
  }
  return out;
}
