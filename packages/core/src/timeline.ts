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
   * The same for records from version 4 on. Browsers hold back a checkpoint when they are busy, so
   * one that is late, or missing, is not taken for a browser that was closed.
   */
  lateGapMs: number;
  /**
   * How long after time was last counted against an observed client that a page showing no
   * client, in any tab or application, is suggested as the same client. People move from a
   * client's ledger to its documents or payroll and back; this carries the client across.
   */
  carryMs: number;
  /**
   * How long time can go uncounted before what the person said they were working on no longer
   * holds. After a longer break it is only suggested. A silence longer than `lateGapMs` ends it
   * too where the service worker started again: the browser may have been closed in between.
   */
  saidMs: number;
}

export const DEFAULT_TIMELINE_OPTIONS: TimelineOptions = {
  maxGapMs: 90_000,
  lateGapMs: 180_000,
  carryMs: 300_000,
  saidMs: 30 * 60_000,
};

/** The first version of the records whose checkpoints may be late. */
const LATE_FROM_VERSION = 4;

type LastSeen = { provider: ProviderId; orgKey: string } | null;

/** What the person said they are working on in a tab, and when. */
interface Said {
  provider: ProviderId;
  /** The client they named or, when they gave only a task, the one the page showed. */
  orgKey: string | null;
  /** They named the client, and no page has shown one since. */
  named: boolean;
  task?: {
    is: WorkflowId;
    /** What the page gave when they said it. A page that gives another is other work. */
    not: WorkflowId;
  };
  ts: Timestamp;
}

interface TabContext {
  provider: ProviderId | null;
  orgKey: string | null;
  workflow: WorkflowId;
  taskSource: TaskSource;
  family?: FamilyId;
  /** Last organisation observed in this tab for the same provider, used for `inferred`. */
  lastSeen: LastSeen;
  said: Said | null;
}

/** What is remembered of a tab while the service worker restarts. */
type Before = Pick<TabContext, 'lastSeen' | 'said'>;

interface State {
  idle: 'active' | 'idle' | 'locked';
  paused: boolean;
  activeTabId: number | null;
  tabs: Map<number, TabContext>;
  /** What each tab last showed before the service worker restarted, until the tab is stated again. */
  before: Map<number, Before>;
}

interface SegmentKey {
  provider: ProviderId;
  orgKey: string | null;
  workflow: WorkflowId;
  attribution: Attribution;
  taskSource: TaskSource;
  family?: FamilyId;
  placedAt?: Timestamp;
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
    ((o.orgKey === null && x.orgKey !== null) ||
      (x.orgKey === o.orgKey &&
        taskOpen &&
        // Before, a page without a client kept both records. Figures from then stay as they are.
        (o.orgKey !== null || (o.v ?? 1) >= LATE_FROM_VERSION) &&
        (x.taskSource === 'model' || x.taskSource === 'layout')));
  for (let k = at - 1; ordered[k]?.ts === o.ts; k--) if (answers(ordered[k])) return true;
  for (let k = at + 1; ordered[k]?.ts === o.ts; k++) if (answers(ordered[k])) return true;
  return false;
}

function canonicalKey(o: Observation): string {
  const entries = Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}

function freshState(paused: boolean, before: Map<number, Before> = new Map()): State {
  return { idle: 'active', paused, activeTabId: null, tabs: new Map(), before };
}

/** Whether the person says that the page is not for the client they had named there. */
const tookBack = (state: State, o: Observation) => {
  if (o.kind !== 'working' || o.orgKey !== null) return false;
  const tab = state.tabs.get(o.tabId);
  return tab?.orgKey === null && tab.said?.named === true;
};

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
        for (const tab of state.tabs.values()) Object.assign(tab, { lastSeen: null, said: null });
        return state;
      }
      if (o.event === 'resume') {
        state.paused = false;
        return state;
      }
      // A restarted service worker has lost the browser state; the runtime re-reports it. The
      // tabs are the same ones, so what each last showed is still a fair suggestion.
      // An update keeps only what the person said, which holds as it would have without one.
      if (o.event === 'update') {
        const said = [...state.before, ...state.tabs].flatMap(([id, { said }]) =>
          said
            ? [
                [
                  id,
                  {
                    said,
                    lastSeen: said.named
                      ? { provider: said.provider, orgKey: said.orgKey as string }
                      : null,
                  },
                ] as const,
              ]
            : [],
        );
        return freshState(state.paused, new Map(said));
      }
      return freshState(
        state.paused,
        o.event === 'sw-start'
          ? new Map([
              ...state.before,
              ...[...state.tabs].map(
                ([id, { lastSeen, said }]) => [id, { lastSeen, said }] as const,
              ),
            ])
          : undefined,
      );
    case 'working': {
      const tab = state.tabs.get(o.tabId);
      // Said of a page that has gone.
      if (!tab || tab.provider !== o.provider) return state;
      const { ts, provider, workflow } = o;
      // A page that shows a client speaks for itself.
      const named = tab.orgKey === null && o.orgKey !== null;
      const task = workflow ? { task: { is: workflow, not: tab.workflow } } : {};
      const nothing = !named && !workflow;
      const back = tookBack(state, o);
      tab.said = nothing ? null : { provider, orgKey: tab.orgKey ?? o.orgKey, named, ts, ...task };
      if (named) tab.lastSeen = { provider, orgKey: o.orgKey as string };
      else if ((nothing || back) && tab.orgKey === null) tab.lastSeen = null;
      return state;
    }
    case 'context': {
      const prev = state.tabs.get(o.tabId) ?? state.before.get(o.tabId);
      let lastSeen = prev?.lastSeen ?? null;
      let said = prev?.said?.provider === o.provider ? prev.said : null;
      // A page that shows a client speaks for itself, and for the pages after it.
      if (said && o.orgKey !== null)
        said =
          said.task && (said.orgKey ?? o.orgKey) === o.orgKey
            ? { ...said, orgKey: o.orgKey, named: false }
            : null;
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
        said,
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
  const { said } = tab;
  const page = {
    provider: tab.provider,
    workflow: tab.workflow,
    taskSource: tab.taskSource,
    ...(tab.family ? { family: tab.family } : {}),
  };
  const key = said?.task?.not === tab.workflow ? withTask(page, said.task.is) : page;
  if (tab.orgKey !== null) return { ...key, orgKey: tab.orgKey, attribution: 'observed' };
  if (said?.named)
    return { ...key, orgKey: said.orgKey, attribution: 'confirmed', placedAt: said.ts };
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
    a.family === b.family &&
    a.placedAt === b.placedAt
  );
}

/**
 * `time` with the task the person gave it. The kind of page goes too: what they said is about this
 * time, and is no answer about pages like it.
 */
export function withTask<T extends Pick<Interval, 'workflow' | 'taskSource' | 'family'>>(
  time: T,
  workflow: WorkflowId,
): T {
  if (time.workflow === workflow) return time;
  const { family: _, ...rest } = time;
  return { ...rest, workflow, taskSource: 'person' } as T;
}

export function intervalId(start: Timestamp): string {
  return `i${start.toString(36)}`;
}

/**
 * Turns a log of observations into intervals of active time.
 *
 * Time counts only while all of these hold: the system reports the user as active (whether or
 * not the browser is in front), measuring is not paused, and the active tab is on an enabled provider.
 * Time after the last observation, or across a gap longer than the options allow, is never counted.
 *
 * A page that shows no client is suggested as the last observed client: first the one last
 * seen in the same tab, otherwise, within `carryMs`, the one time was last counted against in
 * any tab or application, unless Mirror was paused in between. Suggested time is marked `inferred`
 * and waits for confirmation. Where the person has said what they are working on in the tab, the
 * time is `confirmed` for that instead.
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
  let maxGapMs = options.maxGapMs;
  /** When time last stopped being counted, while it is not. */
  let quietSince: Timestamp | null = null;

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
    if ('v' in event && event.v !== undefined)
      maxGapMs = event.v >= LATE_FROM_VERSION ? options.lateGapMs : options.maxGapMs;
    const back = tookBack(state, event);
    state = apply(state, event);
    // After a silence the browser itself may have been closed, and its tabs with it.
    const previous = events[i - 1];
    if (previous && event.ts - previous.ts > maxGapMs) state.before = new Map();
    // What was open before a pause says nothing about what is open after it. A person who took
    // back a client is not offered it again at once.
    if (
      (event.kind === 'lifecycle' && event.event === 'pause') ||
      (event.kind === 'working' && event.orgKey === null && (back || !event.workflow))
    )
      carry = null;
    const next = events[i + 1];
    if (!next || next.ts === event.ts) continue;
    if (next.ts - event.ts > maxGapMs) {
      quietSince ??= event.ts;
      continue;
    }
    let key = currentKey(state);
    if (!key) {
      quietSince ??= event.ts;
      continue;
    }
    if (quietSince !== null && event.ts - quietSince > options.saidMs) {
      for (const tab of [...state.tabs.values(), ...state.before.values()])
        if (tab.said && tab.said.ts < event.ts) tab.said = null;
      key = currentKey(state) ?? key;
    }
    quietSince = null;

    if (key.attribution === 'unknown' && carry && event.ts < carry.until) {
      const split = Math.min(next.ts, carry.until);
      emit(event.ts, split, { ...key, orgKey: carry.orgKey, attribution: 'inferred' });
      emit(split, next.ts, key);
      continue;
    }
    emit(event.ts, next.ts, key);
    const known = key.attribution === 'observed' || key.attribution === 'confirmed';
    if (known && key.orgKey !== null) {
      carry = { orgKey: key.orgKey, until: next.ts + options.carryMs };
    }
  }
  return out;
}

export interface Span {
  start: Timestamp;
  end: Timestamp;
}

/**
 * Time in [from, to) when the computer was in use and the browser's tab in front was not on an
 * allowed application. None of it is in the intervals above, and nothing here says what it was: only
 * that Mirror could not see. Minutes without keyboard or mouse use are left out, and so are pauses.
 */
export function timeElsewhere(
  observations: readonly Observation[],
  from: Timestamp,
  to: Timestamp,
  options: TimelineOptions = DEFAULT_TIMELINE_OPTIONS,
): Span[] {
  const events = canonicalise(observations);
  const out: Span[] = [];
  let state = freshState(false);
  let maxGapMs = options.maxGapMs;
  /** Time elsewhere since the last checkpoint, which the next one says was in use or not. */
  let waiting: Span[] = [];
  const add = (span: Span) => {
    const start = Math.max(span.start, from);
    const end = Math.min(span.end, to);
    const last = out[out.length - 1];
    if (end <= start) return;
    if (last?.end === start) last.end = end;
    else out.push({ start, end });
  };
  for (const [i, event] of events.entries()) {
    if ('v' in event && event.v !== undefined)
      maxGapMs = event.v >= LATE_FROM_VERSION ? options.lateGapMs : options.maxGapMs;
    if (event.kind === 'checkpoint') {
      if (event.input) waiting.forEach(add);
      waiting = [];
    }
    state = apply(state, event);
    const next = events[i + 1];
    if (!next) break;
    if (next.ts - event.ts > maxGapMs) {
      waiting = [];
      continue;
    }
    const tab = state.activeTabId === null ? undefined : state.tabs.get(state.activeTabId);
    if (state.idle === 'active' && !state.paused && tab?.provider === null)
      waiting.push({ start: event.ts, end: next.ts });
  }
  return out;
}
