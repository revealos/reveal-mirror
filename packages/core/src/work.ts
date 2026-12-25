import type { Correction } from './corrections.ts';
import { normalise } from './normalise.ts';
import type { PlanFact } from './plan.ts';
import type { LearningFact } from './predict/rules.ts';
import type { Interval, Observation, ProviderId, Timestamp, WorkflowId } from './types.ts';

/**
 * States a person can give a piece of work. Mirror never sets one itself: a state is something the
 * person said, at a time, about one client's task.
 */
export type JobState =
  | 'in_progress'
  | 'done'
  | 'waiting_client'
  | 'waiting_documents'
  | 'waiting_review'
  | 'waiting_third_party'
  | 'blocked'
  | 'paused'
  | 'later'
  | 'other';

export const JOB_STATES: readonly JobState[] = [
  'in_progress',
  'done',
  'waiting_client',
  'waiting_documents',
  'waiting_review',
  'waiting_third_party',
  'blocked',
  'paused',
  'later',
  'other',
];

/**
 * Something the person told Mirror. Facts are kept apart from observations and never change them:
 * every figure is worked out from both, so a fact can be withdrawn and the figures follow.
 */
export interface StateFact {
  kind: 'state';
  ts: Timestamp;
  orgKey: string;
  workflow: WorkflowId;
  state: JobState;
  /**
   * The last activity of the run it was given to, where the person picked one. Without it the state
   * is about the work in front of them at `ts`.
   */
  at?: Timestamp;
}

/** The person confirmed that a pause in a client's task was spent waiting on the client. */
export interface WaitFact {
  kind: 'wait';
  ts: Timestamp;
  orgKey: string;
  workflow: WorkflowId;
  /** The pause, from the last activity before it to the first after it. */
  start: Timestamp;
  end: Timestamp;
}

/** The person said no to one of Mirror's questions, so it is not asked again. */
export interface DismissFact {
  kind: 'dismiss';
  ts: Timestamp;
  orgKey: string;
  workflow: WorkflowId;
  question: QuestionKind;
  /** What the question was about: the pause's start, or the run's last activity. */
  at: Timestamp;
}

export type Fact = StateFact | WaitFact | DismissFact | Correction | PlanFact | LearningFact;

/**
 * Questions Mirror may ask about a run of work. They come from when work happened, never from
 * what a page said, and nothing changes until the person answers.
 *
 * - `waiting`: work paused for days and then carried on. Was it waiting on the client?
 * - `done`: nothing has happened on the task for a while. Is it finished?
 */
export type QuestionKind = 'waiting' | 'done';

export interface Question {
  kind: QuestionKind;
  /** The pause's start, or the run's last activity. */
  at: Timestamp;
  /** The pause, for `waiting`. */
  start: Timestamp;
  end: Timestamp;
}

export interface WorkOptions {
  /** Activity closer together than this is one sitting. */
  sittingGapMs: number;
  /**
   * A longer pause than this starts a new episode of the same client's task: by then the work is
   * usually a new period's, not the same job resumed.
   */
  episodeGapMs: number;
}

export const DEFAULT_WORK_OPTIONS: WorkOptions = {
  sittingGapMs: 30 * 60_000,
  episodeGapMs: 14 * 86_400_000,
};

/**
 * A run of work on one client's task: first and last activity, the time it took, and how many
 * separate sittings it was spread over. Built from placed time only.
 */
export interface Episode {
  orgKey: string;
  workflow: WorkflowId;
  /** First and last observed activity. */
  start: Timestamp;
  end: Timestamp;
  activeMs: number;
  /** Separate sittings; more than one means the work was returned to. */
  sittings: number;
  providers: ProviderId[];
  /** The latest state the person gave it, if any. */
  state: JobState | null;
  stateTs: Timestamp | null;
  /** Pauses between sittings, oldest first. */
  gaps: { start: Timestamp; end: Timestamp }[];
  /** Time between sittings the person confirmed was waiting on the client. */
  waitingMs: number;
}

const placed = (i: Interval): i is Interval & { orgKey: string } =>
  (i.attribution === 'observed' || i.attribution === 'confirmed') && i.orgKey !== null;

/** Time on a task this soon after it was marked done is finishing it, not starting again. */
export const DONE_GRACE_MS = 60_000;

/**
 * Groups placed time into episodes per client and task. An episode ends at a long pause, or when
 * the person marked it done: activity on that task beyond DONE_GRACE_MS starts a new one. Gaps inside an
 * episode are not waiting time; Mirror does not know why work paused unless the person says.
 */
export function episodes(
  intervals: readonly Interval[],
  facts: readonly Fact[] = [],
  options: WorkOptions = DEFAULT_WORK_OPTIONS,
): Episode[] {
  const groups = new Map<string, (Interval & { orgKey: string })[]>();
  for (const i of normalise(intervals)) {
    if (!placed(i)) continue;
    const key = `${i.orgKey}|${i.workflow}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }
  const statesFor = new Map<string, StateFact[]>();
  for (const f of [...facts].sort((a, b) => a.ts - b.ts)) {
    if (f.kind !== 'state') continue;
    const key = `${f.orgKey}|${f.workflow}`;
    const list = statesFor.get(key);
    if (list) list.push(f);
    else statesFor.set(key, [f]);
  }

  const out: Episode[] = [];
  for (const [key, list] of groups) {
    const states = statesFor.get(key) ?? [];
    let current: (Episode & { providerSet: Set<ProviderId> }) | null = null;
    const close = () => {
      if (!current) return;
      const { providerSet, ...episode } = current;
      out.push({ ...episode, providers: [...providerSet].sort() });
      current = null;
    };
    for (const i of list) {
      const open = current as (Episode & { providerSet: Set<ProviderId> }) | null;
      const doneBetween =
        open !== null &&
        states.some(
          (s) =>
            s.state === 'done' &&
            s.ts >= open.start &&
            s.ts <= i.start &&
            // Said of an earlier run, it does not end this one.
            (s.at === undefined || s.at > open.start) &&
            i.end > s.ts + DONE_GRACE_MS,
        );
      if (open && (i.start - open.end > options.episodeGapMs || doneBetween)) close();
      const cur = current as (Episode & { providerSet: Set<ProviderId> }) | null;
      if (!cur) {
        current = {
          orgKey: i.orgKey,
          workflow: i.workflow,
          start: i.start,
          end: i.end,
          activeMs: i.end - i.start,
          sittings: 1,
          providers: [],
          providerSet: new Set([i.provider]),
          state: null,
          stateTs: null,
          gaps: [],
          waitingMs: 0,
        };
        continue;
      }
      if (i.start - cur.end > options.sittingGapMs) {
        cur.sittings++;
        cur.gaps.push({ start: cur.end, end: i.start });
      }
      cur.end = Math.max(cur.end, i.end);
      cur.activeMs += i.end - i.start;
      cur.providerSet.add(i.provider);
    }
    close();
  }

  // A state belongs to the episode it was given to, or otherwise the one it was given during or
  // after, up to the next one's start.
  out.sort((a, b) => a.start - b.start);
  for (const [key, states] of statesFor) {
    const mine = out.filter((e) => `${e.orgKey}|${e.workflow}` === key);
    for (const s of states) {
      const target = [...mine]
        .reverse()
        .find((e) => (s.at === undefined ? e.start <= s.ts : e.start < s.at));
      if (target && (target.stateTs === null || s.ts >= target.stateTs)) {
        target.state = s.state;
        target.stateTs = s.ts;
      }
    }
  }
  for (const f of facts) {
    if (f.kind !== 'wait') continue;
    for (const e of out) {
      if (e.orgKey !== f.orgKey || e.workflow !== f.workflow) continue;
      for (const g of e.gaps) {
        const ms = Math.min(g.end, f.end) - Math.max(g.start, f.start);
        if (ms > 0) e.waitingMs += ms;
      }
    }
  }
  return out;
}

export interface QuestionOptions {
  /** A pause at least this long, followed by more work, may be asked about. */
  waitingAfterMs: number;
  /** Ask whether a task is finished once nothing has happened on it for this long. */
  doneAfterMs: number;
}

export const DEFAULT_QUESTION_OPTIONS: QuestionOptions = {
  waitingAfterMs: 3 * 86_400_000,
  doneAfterMs: 7 * 86_400_000,
};

/**
 * The one question worth asking about a run of work, if any. A run the person has given a state
 * is not asked about, nor is anything they already answered or said no to.
 */
export function questionFor(
  episode: Episode,
  facts: readonly Fact[],
  now: Timestamp,
  options: QuestionOptions = DEFAULT_QUESTION_OPTIONS,
): Question | null {
  if (episode.state !== null) return null;
  const mine = facts.filter(
    (f): f is StateFact | WaitFact | DismissFact =>
      (f.kind === 'state' || f.kind === 'wait' || f.kind === 'dismiss') &&
      f.orgKey === episode.orgKey &&
      f.workflow === episode.workflow,
  );
  const dismissed = (kind: QuestionKind, at: Timestamp) =>
    mine.some((f) => f.kind === 'dismiss' && f.question === kind && f.at === at);

  if (now - episode.end >= options.doneAfterMs && !dismissed('done', episode.end)) {
    return { kind: 'done', at: episode.end, start: episode.end, end: now };
  }
  const answered = (g: { start: Timestamp; end: Timestamp }) =>
    mine.some((f) => f.kind === 'wait' && f.start < g.end && f.end > g.start);
  const gap = [...episode.gaps]
    .reverse()
    .find(
      (g) =>
        g.end - g.start >= options.waitingAfterMs && !answered(g) && !dismissed('waiting', g.start),
    );
  return gap ? { kind: 'waiting', at: gap.start, start: gap.start, end: gap.end } : null;
}

/**
 * How often placed work moved from one client to another without a break of more than `gapMs`.
 * A pattern to look at, not a fault: some work is naturally done across clients.
 */
export function clientSwitches(
  intervals: readonly Interval[],
  from: Timestamp,
  to: Timestamp,
  gapMs = 5 * 60_000,
): number {
  let switches = 0;
  let last: { orgKey: string; end: Timestamp } | null = null;
  for (const i of normalise(intervals)) {
    if (!placed(i) || i.end <= from || i.start >= to) continue;
    if (last && last.orgKey !== i.orgKey && i.start - last.end <= gapMs) switches++;
    last = { orgKey: i.orgKey, end: i.end };
  }
  return switches;
}

/**
 * Time without keyboard or mouse input, within counted time. Mirror notes each minute whether there
 * was input; a minute without any is quiet. Quiet time may be reading or thinking, or the person
 * may have stepped away: Mirror reports it apart and does not decide which.
 */
export function quietTime(
  intervals: readonly Interval[],
  observations: readonly Observation[],
  from: Timestamp,
  to: Timestamp,
): { quietMs: number; byClient: Map<string, number> } {
  const windows: [number, number][] = [];
  for (const o of observations) {
    if (o.kind === 'checkpoint' && o.input === false) windows.push([o.ts - 60_000, o.ts]);
  }
  windows.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else merged.push([w[0], w[1]]);
  }
  let quietMs = 0;
  const byClient = new Map<string, number>();
  let k = 0;
  for (const i of normalise(intervals)) {
    const start = Math.max(i.start, from);
    const end = Math.min(i.end, to);
    if (end <= start) continue;
    while (k < merged.length && (merged[k] as [number, number])[1] <= start) k++;
    for (let j = k; j < merged.length; j++) {
      const [ws, we] = merged[j] as [number, number];
      if (ws >= end) break;
      const ms = Math.min(we, end) - Math.max(ws, start);
      if (ms <= 0) continue;
      quietMs += ms;
      if (placed(i)) byClient.set(i.orgKey, (byClient.get(i.orgKey) ?? 0) + ms);
    }
  }
  return { quietMs, byClient };
}
