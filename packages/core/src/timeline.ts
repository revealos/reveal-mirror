import type { FamilyId } from './bench/contract.ts';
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

type LastSeen = { provider: ProviderId; orgKey: string } | null;

interface TabContext {
  provider: ProviderId | null;
  orgKey: string | null;
  workflow: WorkflowId;
  taskSource: TaskSource;
  family?: FamilyId;
  /** Last organisation observed in this tab for the same provider, used for `inferred`. */
  lastSeen: LastSeen;
}

interface State {
  idle: 'active' | 'idle' | 'locked';
  paused: boolean;
  activeTabId: number | null;
  tabs: Map<number, TabContext>;
  /** What each tab last showed before the service worker restarted, until the tab is stated again. */
  before: Map<number, LastSeen>;
}

interface SegmentKey {
  provider: ProviderId;
  orgKey: string | null;
  workflow: WorkflowId;
  attribution: Attribution;
  taskSource: TaskSource;
  family?: FamilyId;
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
  const ordered = [...seen.entries()]
    .sort(([ka, a], [kb, b]) => a.ts - b.ts || (ka < kb ? -1 : ka > kb ? 1 : 0))
    .map(([, o]) => o);
  return ordered.filter((o, i) => !answeredAtOnce(ordered, o, i));
}

/**
 * Whether another record of the same page at the same moment says what this one leaves open: its
 * client, or the task of a page whose address does not give one. A page's own answer is written
 * at the moment the page opened, beside the record made when only its address was known.
 */
function answeredAtOnce(ordered: readonly Observation[], o: Observation, at: number): boolean {
  if (o.kind !== 'context' || o.provider === null) return false;
  const taskOpen = o.workflow === 'other' && o.taskSource === 'none';
  if (o.orgKey !== null && !taskOpen) return false;
  const answers = (x: Observation | undefined) =>
    x !== undefined &&
    x !== o &&
    x.kind === 'context' &&
    x.tabId === o.tabId &&
    x.provider === o.provider &&
    (x.workflow === o.workflow || taskOpen) &&
    (o.orgKey === null
      ? x.orgKey !== null
      : x.orgKey === o.orgKey && (x.taskSource === 'model' || x.taskSource === 'layout'));
  for (let k = at - 1; ordered[k]?.ts === o.ts; k--) if (answers(ordered[k])) return true;
  for (let k = at + 1; ordered[k]?.ts === o.ts; k++) if (answers(ordered[k])) return true;
  return false;
}

function canonicalKey(o: Observation): string {
  const entries = Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}

function freshState(paused: boolean, before: Map<number, LastSeen> = new Map()): State {
  return { idle: 'active', paused, activeTabId: null, tabs: new Map(), before };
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
        // What was open before a pause says nothing about what is open after it.
        state.before = new Map();
        for (const tab of state.tabs.values()) tab.lastSeen = null;
        return state;
      }
      if (o.event === 'resume') {
        state.paused = false;
        return state;
      }
      // A restarted service worker has lost the browser state; the runtime re-reports it. The
      // tabs are the same ones, so what each last showed is still a fair suggestion.
      return freshState(
        state.paused,
        o.event === 'sw-start'
          ? new Map([
              ...state.before,
              ...[...state.tabs].map(([id, t]) => [id, t.lastSeen] as const),
            ])
          : undefined,
      );
    case 'context': {
      const prev = state.tabs.get(o.tabId);
      let lastSeen = (prev ? prev.lastSeen : state.before.get(o.tabId)) ?? null;
      if (o.provider === null || (lastSeen && lastSeen.provider !== o.provider)) lastSeen = null;
      if (o.provider !== null && o.orgKey !== null)
        lastSeen = { provider: o.provider, orgKey: o.orgKey };
      state.tabs.set(o.tabId, {
        provider: o.provider,
        orgKey: o.orgKey,
        workflow: o.workflow,
        taskSource: o.taskSource ?? 'unknown',
        ...(o.family ? { family: o.family } : {}),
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
  const key = {
    provider: tab.provider,
    workflow: tab.workflow,
    taskSource: tab.taskSource,
    ...(tab.family ? { family: tab.family } : {}),
  };
  if (tab.orgKey !== null) return { ...key, orgKey: tab.orgKey, attribution: 'observed' };
  if (tab.lastSeen) return { ...key, orgKey: tab.lastSeen.orgKey, attribution: 'inferred' };
  return { ...key, orgKey: null, attribution: 'unknown' };
}

function sameKey(a: SegmentKey, b: SegmentKey): boolean {
  return (
    a.provider === b.provider &&
    a.orgKey === b.orgKey &&
    a.workflow === b.workflow &&
    a.attribution === b.attribution &&
    a.taskSource === b.taskSource &&
    a.family === b.family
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
    // After a silence the browser itself may have been closed, and its tabs with it.
    const previous = events[i - 1];
    if (previous && event.ts - previous.ts > options.maxGapMs) state.before = new Map();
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
