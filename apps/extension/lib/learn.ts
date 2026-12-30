import {
  addDays,
  applyResolutions,
  buildIntervals,
  type CellRef,
  type ClientCue,
  correctedIntervals,
  correctionsIn,
  dated,
  dayStart,
  FAMILIES,
  type FamilyAnswer,
  type FamilyId,
  forgottenAt,
  type Guess,
  type Interval,
  isCorrection,
  type Learned,
  type LearningFact,
  type Lesson,
  learnClients,
  learnTasks,
  ledgerOf,
  liveLearning,
  type MappingList,
  type NoClient,
  type NoTask,
  type ProviderId,
  type ReassignFact,
  type Remembered,
  type Resolution,
  type TaskCue,
  type TaskRules,
  taskRules,
  timeMoved,
  type WorkflowId,
} from '@mirror/core';
import { type ResolvedPage, taskByMapping } from './context.ts';
import { allFacts, type MirrorDB, observationsBetween, practiceZone } from './db.ts';
import { type Links, shownAs } from './linked.ts';
import { MERGE_GAP_MS, PROVIDER_LABELS, WORKFLOW_LABELS } from './summary.ts';

export { MERGE_GAP_MS };

/** A client opened within this after some time says something about whose time it was. */
export const AFTER_MS = 30 * 60_000;

/** What Mirror has learned from the answers given so far. */
export interface Learning {
  clients: Learned<NoClient, string, ClientCue>;
  tasks: Learned<NoTask, WorkflowId, TaskCue>;
  /** The same for time with no client, whose pages gave the task `not`. */
  given(not: WorkflowId, of: NoTask): WorkflowId | null;
  /** The client opened soon after `ts`, if one was. */
  after(ts: number): string | null;
  /** The application most of a client's time without a task was in, that day. */
  appOf(day: number, orgKey: string): ProviderId | null;
}

/** The first index whose interval ends after `ts`. */
function firstEndingAfter(intervals: readonly Interval[], ts: number): number {
  let [low, high] = [0, intervals.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((intervals[mid] as Interval).end > ts) high = mid;
    else low = mid + 1;
  }
  return low;
}

const spanOf = (r: Resolution) => `${r.start}:${r.end}`;

/** The decision in force for each span, and which of them Mirror made. */
export function decisions(resolutions: readonly Resolution[]): Resolution[] {
  return [...new Map(resolutions.map((r) => [spanOf(r), r])).values()];
}

/** The application open at the start of a decision's span. `raw` is time as measured. */
export const appAt = (raw: readonly Interval[], r: Resolution): ProviderId | undefined =>
  raw[firstEndingAfter(raw, r.start)]?.provider;

/**
 * Decisions made together about neighbouring stretches in one application: one answer, however
 * many stretches.
 */
export function together(
  resolutions: readonly Resolution[],
  raw: readonly Interval[],
): Resolution[][] {
  const groups: Resolution[][] = [];
  for (const r of [...resolutions].sort((a, b) => a.start - b.start)) {
    const last = groups[groups.length - 1];
    const end = last?.[last.length - 1];
    if (
      end &&
      end.ts === r.ts &&
      end.orgKey === r.orgKey &&
      end.by === r.by &&
      r.start - end.end <= MERGE_GAP_MS &&
      appAt(raw, end) === appAt(raw, r)
    )
      last.push(r);
    else groups.push([r]);
  }
  return groups;
}

const isReassign = (f: { kind: string }): f is ReassignFact => f.kind === 'reassign';

/** Whose time a stretch is. Time only suggested for a client is not theirs yet. */
const ownerOf = (i: Interval) => (i.attribution === 'inferred' ? null : i.orgKey);

/** The stretches of `intervals`, which are in order, that one day, client and task are made of. */
export function timeIn(
  intervals: readonly Interval[],
  cell: CellRef,
  zone: string,
  before = Number.POSITIVE_INFINITY,
): Interval[] {
  const end = Math.min(before, addDays(cell.day, 1, zone));
  const out: Interval[] = [];
  for (let k = firstEndingAfter(intervals, cell.day); k < intervals.length; k++) {
    const i = intervals[k] as Interval;
    if (i.start >= end) break;
    if (ownerOf(i) === cell.orgKey && i.workflow === cell.workflow) out.push(i);
  }
  return out;
}

/** The kind of page all of some time was on. Null when any of it was on another, or one not known. */
export function oneFamily(time: readonly Interval[]): FamilyId | null {
  const family = time[0]?.family;
  return family && time.every((i) => i.family === family) ? family : null;
}

/** What is remembered about all of some time. Null when any of it is not covered by the same rule. */
export function ruleFor(rules: TaskRules, time: readonly Interval[]): Remembered | null {
  const rule = time[0] ? rules.about(time[0]) : null;
  return rule && time.every((i) => rules.about(i) === rule) ? rule : null;
}

/** A task a person gave to time Mirror had put under another, where it was all on one kind of page. */
export interface GivenTask extends FamilyAnswer {
  /** What Mirror had said, and how it knew. */
  suggested: WorkflowId;
  source: Interval['taskSource'];
}

/**
 * Tasks given to time that was all on one kind of page. A move to another client says nothing about
 * a task, and what Mirror filled in counts only once the person changes or undoes it. Where they
 * changed their mind, the last thing they said is the answer, and none if it is what Mirror said.
 */
export function tasksGiven(
  measured: readonly Interval[],
  facts: readonly { kind: string }[],
  zone: string,
): GivenTask[] {
  const corrections = facts.filter(isCorrection).map((c) => dated(c, zone));
  const undone = new Map(
    corrections.flatMap((c) => (c.kind === 'withdraw' ? [[c.target, c.ts]] : [])),
  );
  const keyOf = (c: CellRef) => `${c.day}|${c.orgKey}|${c.workflow}`;
  /** The person's own changes of task, by the time they changed. */
  const later = new Map<string, ReassignFact[]>();
  for (const c of corrections) {
    if (c.kind !== 'reassign' || c.by || undone.has(c.id) || c.workflow === c.cell.workflow)
      continue;
    later.set(keyOf(c.cell), [...(later.get(keyOf(c.cell)) ?? []), c]);
  }
  const covered = timeMoved(measured, facts, zone);
  /** The time a change was about, where Mirror itself had put it under the task changed. */
  const timeOf = (m: ReassignFact) =>
    (covered.get(m.id) ?? []).filter((i) => i.workflow === m.cell.workflow);
  return corrections.flatMap((m): GivenTask[] => {
    if (m.kind !== 'reassign' || m.workflow === m.cell.workflow) return [];
    const takenBack = undone.get(m.id);
    if (takenBack !== undefined && !m.by) return [];
    const time = timeOf(m);
    const family = oneFamily(time);
    if (!family) return [];
    const about = {
      family,
      suggested: m.cell.workflow,
      source: time.some((i) => i.taskSource === 'model')
        ? 'model'
        : (time[0]?.taskSource ?? 'none'),
    } as const;
    if (takenBack !== undefined) {
      // They have since said what it was: that is the answer, not a second one.
      const said = later
        .get(keyOf(m.cell))
        ?.some((c) => c.ts >= takenBack && oneFamily(timeOf(c)) === family);
      return said ? [] : [{ ...about, ts: takenBack, task: null, rejected: m.workflow }];
    }
    const { day } = m.cell;
    const after = ({ ts, orgKey, workflow }: ReassignFact) =>
      later.get(keyOf({ day, orgKey, workflow }))?.find((c) => c.ts > ts);
    let last = m;
    for (let next = after(m); next; next = after(next)) last = next;
    const { ts, workflow } = last;
    if (workflow === (m.by ? m.workflow : m.cell.workflow)) return [];
    return [{ ...about, ts, task: workflow === 'other' ? null : workflow }];
  });
}

/** What is remembered about kinds of page. Without any of it the answers need not be looked at. */
/** What they said of a kind of page itself: a rule, or that no task fits it. */
const aboutFamily = (f: LearningFact) =>
  f.kind === 'task-rule' || (f.kind === 'confirm-task' && f.answer === 'unsupported');

const rulesIn = (measured: readonly Interval[], facts: readonly { kind: string }[], zone: string) =>
  taskRules(facts, liveLearning(facts).some(aboutFamily) ? tasksGiven(measured, facts, zone) : []);

/**
 * Learns from every answer the person has given. What Mirror filled in itself teaches nothing
 * until the person changes it, so it can never talk itself into being sure. Answers from before
 * they asked Mirror to forget teach nothing either, though the time they placed stays placed.
 *
 * `raw` is time as measured and `measured` the same time with decisions about clients applied.
 */
export function learnFromAnswers(
  raw: readonly Interval[],
  measured: readonly Interval[],
  resolutions: readonly Resolution[],
  facts: readonly { kind: string }[],
  links: Links,
  zone: string,
): Learning {
  const seen = raw.filter((i) => i.attribution === 'observed' && i.orgKey !== null);
  const after = (ts: number) => {
    const next = seen[firstEndingAfter(seen, ts)];
    return next?.orgKey && next.start - ts <= AFTER_MS ? shownAs(links, next.orgKey) : null;
  };
  const moves = correctionsIn(facts, zone).filter(isReassign);

  const clientLessons = together(decisions(resolutions), raw).flatMap(
    (group): Lesson<NoClient, string>[] => {
      const [first, last] = [group[0] as Resolution, group[group.length - 1] as Resolution];
      const i = raw[firstEndingAfter(raw, first.start)];
      if (!i || i.start >= first.end || i.attribution === 'observed') return [];
      const day = dayStart(first.start, zone);
      // Moved to another client on the week page: that is the answer.
      const moved = moves.find(
        (m) =>
          !m.by &&
          m.cell.day === day &&
          m.cell.orgKey === first.orgKey &&
          m.cell.workflow === i.workflow &&
          m.orgKey !== first.orgKey &&
          m.ts > (first.ts ?? 0),
      );
      if (first.by && !moved) return [];
      const answer = moved?.orgKey ?? first.orgKey;
      return [
        {
          ts: moved?.ts ?? first.ts ?? first.end,
          of: {
            provider: i.provider,
            before: i.attribution === 'inferred' && i.orgKey ? shownAs(links, i.orgKey) : null,
            after: after(last.end),
          },
          answer: answer === null ? null : shownAs(links, answer),
        },
      ];
    },
  );

  type Apps = Map<string, Map<ProviderId, number>>;
  const count = (apps: Apps, key: string, provider: ProviderId, ms: number) => {
    const by = apps.get(key) ?? new Map<ProviderId, number>();
    by.set(provider, (by.get(provider) ?? 0) + ms);
    apps.set(key, by);
  };
  const apps: Apps = new Map();
  for (const i of measured) {
    // Time only suggested for a client is not theirs yet.
    if (i.workflow !== 'other' || i.orgKey === null || i.attribution === 'inferred') continue;
    // Work past midnight is part of the next day's time too.
    for (let day = dayStart(i.start, zone); day < i.end; ) {
      const next = addDays(day, 1, zone);
      count(apps, `${day}|${i.orgKey}`, i.provider, Math.min(i.end, next) - Math.max(i.start, day));
      day = next;
    }
  }
  // Time moved by hand to a client who had nothing open that day keeps the application it was in.
  const movedApps: Apps = new Map();
  const movedIn = moves.filter((m) => m.workflow === 'other');
  if (movedIn.length > 0) {
    const covered = timeMoved(measured, facts, zone);
    for (const m of movedIn)
      for (const i of covered.get(m.id) ?? [])
        count(movedApps, `${m.cell.day}|${m.orgKey}`, i.provider, i.end - i.start);
  }
  const appOf = (day: number, orgKey: string) => {
    const key = `${day}|${orgKey}`;
    return (
      [...(apps.get(key) ?? movedApps.get(key) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    );
  };

  /** Tasks given along with a client, by the task the pages had given. */
  const givenLessons = new Map<WorkflowId, Lesson<NoTask, WorkflowId>[]>();
  for (const group of together(decisions(resolutions), raw)) {
    const { start, end, orgKey, workflow, by, ts } = group[0] as Resolution;
    const i = raw[firstEndingAfter(raw, start)];
    if (!workflow || orgKey === null || by || !i || i.start >= end) continue;
    const of = { provider: i.provider, client: shownAs(links, orgKey) };
    givenLessons.set(i.workflow, [
      ...(givenLessons.get(i.workflow) ?? []),
      { ts: ts ?? end, of, answer: workflow },
    ]);
  }

  const live = new Set(moves.map((m) => m.id));
  const taskLessons = facts
    .filter(isCorrection)
    .map((c) => dated(c, zone))
    .filter(isReassign)
    .flatMap((m): Lesson<NoTask, WorkflowId>[] => {
      const { orgKey, day } = m.cell;
      if (m.cell.workflow !== 'other' || m.workflow === 'other' || orgKey === null) return [];
      const provider = appOf(day, orgKey);
      if (!provider) return [];
      const of = { provider, client: shownAs(links, orgKey) };
      if (!live.has(m.id)) return m.by ? [{ ts: m.ts, of, answer: null }] : [];
      const changed = moves.find(
        (c) =>
          !c.by &&
          c.ts > m.ts &&
          c.cell.day === day &&
          c.cell.orgKey === m.orgKey &&
          c.cell.workflow === m.workflow &&
          c.workflow !== m.workflow,
      );
      if (changed) return [{ ts: changed.ts, of, answer: changed.workflow }];
      return m.by ? [] : [{ ts: m.ts, of, answer: m.workflow }];
    });

  const forgotten = forgottenAt(liveLearning(facts));
  const since = (l: { ts: number }) => l.ts > forgotten;
  const given = new Map(
    [...givenLessons].map(([not, lessons]) => [not, learnTasks(lessons.filter(since))]),
  );
  return {
    clients: learnClients(clientLessons.filter(since)),
    tasks: learnTasks(taskLessons.filter(since)),
    given: (not, of) => given.get(not)?.guess(of)?.value ?? null,
    after,
    appOf,
  };
}

/** What a guess about a client rests on, in a few words. */
export function whyClient(
  guess: Guess<string, ClientCue>,
  provider: ProviderId,
  client: string,
): string {
  const app = PROVIDER_LABELS[provider] ?? provider;
  const because = {
    both: `${client} was open before and after it.`,
    before: `Before it: ${client}.`,
    after: `After it: ${client}.`,
    usual: `You usually place time in ${app} with ${client}.`,
  }[guess.cue];
  return guess.tried >= 3
    ? `${because} Right ${guess.right} of the last ${guess.tried} times.`
    : because;
}

/** "Xero’s files pages". */
export const familyName = (family: FamilyId): string =>
  `${PROVIDER_LABELS[ledgerOf(family)]}’s ${FAMILIES[family].name} pages`;

const taskName = (task: WorkflowId) => (WORKFLOW_LABELS[task] ?? task).toLowerCase();

/** What was remembered, in words, and why Mirror asks where it does. */
export function whyTask({ family, to, asks }: Remembered): string {
  const pages = familyName(family);
  if (asks === 'disagree')
    return `You have said two different things about time on ${pages}, so Mirror asks.`;
  if (asks === 'changed')
    return `You said time on ${pages} is ${taskName(to)}. Mirror’s own answer for them has changed since, so it asks.`;
  return `You said time on ${pages} is ${taskName(to)}.`;
}

/** When the person last said, of each kind of page, that no task fits or that they are not sure. */
export function declinedAt(facts: readonly { kind: string }[]): Map<FamilyId, number> {
  // Oldest first, so the last one stays.
  return new Map(
    liveLearning(facts).flatMap((f): [FamilyId, number][] =>
      f.kind === 'confirm-task' && f.answer !== 'right' ? [[f.family, f.ts]] : [],
    ),
  );
}

/** What is known about the pages some time was on, for a page that asks what the time was for. */
export interface PagesBehind {
  /** The one kind of page it was all on. */
  family: FamilyId | null;
  rule: Remembered | null;
  /** Mirror recognised the task it still has from the page, not from its address. */
  recognised: boolean;
  /** They were asked about all of it and gave no task, so none is chosen for them again. */
  declined: boolean;
  /** The cells with no time they were asked about and gave no task. */
  fresh: CellRef[];
}

export interface Pages {
  behind(cells: readonly CellRef[]): PagesBehind;
  /** What the person asked Mirror to remember. */
  remembered: readonly Remembered[];
  /** The same, for looking up what is remembered about some time. */
  rules: TaskRules;
}

/** Reads what is known about the pages behind the time in [from, to). */
export async function readPages(db: MirrorDB, from: number, to: number): Promise<Pages> {
  const [zone, facts] = [await practiceZone(db), await allFacts(db)];
  // Later answers and undos can end a rule, whenever the time they were about was.
  const oldest = liveLearning(facts).find(aboutFamily)?.ts;
  const undoneSince = new Set(
    facts.flatMap((f) =>
      oldest !== undefined && f.kind === 'withdraw' && f.ts > oldest ? [f.target] : [],
    ),
  );
  const answered = facts.flatMap((f) =>
    oldest !== undefined && f.kind === 'reassign' && (f.ts > oldest || undoneSince.has(f.id))
      ? [f.cell.day]
      : [],
  );
  const since = answered.reduce((a, b) => Math.min(a, b), from);
  const DAY_MS = 86_400_000;
  // From the day before, for the client and the page that were open when the first day began.
  const observations =
    from < to || answered.length > 0
      ? await observationsBetween(
          db,
          since - DAY_MS,
          Math.max(to, ...answered.map((d) => d + 2 * DAY_MS)),
        )
      : [];
  const measured = applyResolutions(buildIntervals(observations), await db.getAll('resolutions'));
  const corrected = correctedIntervals(measured, facts, zone);
  const rules = rulesIn(measured, facts, zone);
  /** A task the person gave is theirs, though Mirror had recognised another on the page. */
  const asMeasured = (i: Interval) =>
    measured[firstEndingAfter(measured, i.start)]?.workflow === i.workflow;
  const declined = declinedAt(facts);
  return {
    behind: (cells) => {
      const time = cells.flatMap((c) => timeIn(corrected, c, zone));
      const fresh = cells.filter(
        (c) =>
          !timeIn(corrected, c, zone).some(
            (i) => i.family && i.start < (declined.get(i.family) ?? Number.NEGATIVE_INFINITY),
          ),
      );
      return {
        family: oneFamily(time),
        rule: ruleFor(rules, time),
        declined: cells.length > 0 && fresh.length === 0,
        fresh,
        recognised:
          time.length > 0 &&
          time.every(
            (i) => (i.taskSource === 'model' || i.taskSource === 'layout') && asMeasured(i),
          ),
      };
    },
    remembered: rules.all,
    rules,
  };
}

/**
 * The task an approved mapping gives a page, or null. Where the person asked Mirror to remember
 * another task for pages like it, the page is left without one, so that Mirror asks.
 */
export async function mappedUnlessRemembered(
  db: () => Promise<MirrorDB>,
  page: ResolvedPage | null,
  mappings?: MappingList,
): Promise<WorkflowId | null> {
  const task = taskByMapping(page, mappings);
  if (!task) return null;
  const now = Date.now();
  const { remembered } = await readPages(await db(), now, now);
  return remembered.some((r) => r.family === page?.family && r.to !== task) ? null : task;
}
