import type { FamilyId, Ledger } from '../bench/contract.ts';
import { isCorrection } from '../corrections.ts';
import { MAPPINGS, type MappingList, mappedTask } from '../providers/mappings.ts';
import type { ProviderId, Timestamp, WorkflowId } from '../types.ts';

/**
 * What a person asked Mirror to remember about a kind of page. It suggests a task for later time
 * on the same kind of page in the same application, and says why. Time already measured is never
 * changed by it, and undoing it is withdrawing the fact.
 */

/**
 * "Remember this for similar pages." There is no field for a client, so a rule can never carry one
 * client's answer, or a client's identity, to another.
 */
export interface TaskRuleFact {
  kind: 'task-rule';
  id: string;
  ts: Timestamp;
  provider: Ledger;
  family: FamilyId;
  /** What Mirror had said the time was for. */
  from: WorkflowId;
  to: WorkflowId;
  /** The version of Mirror's own mappings when this was said. */
  mapping: number;
}

/** An answer about Mirror's task for a kind of page that gives no other task. */
export interface ConfirmTaskFact {
  kind: 'confirm-task';
  id: string;
  ts: Timestamp;
  provider: Ledger;
  family: FamilyId;
  suggested: WorkflowId;
  /** `unsupported`: none of Mirror's tasks fits. */
  answer: 'right' | 'unsure' | 'unsupported';
}

/** Mirror forgets what it learned from every answer up to this. The answers themselves stay. */
export interface ForgetFact {
  kind: 'forget-learning';
  id: string;
  ts: Timestamp;
}

export type LearningFact = TaskRuleFact | ConfirmTaskFact | ForgetFact;

const LEARNING_KINDS = new Set(['task-rule', 'confirm-task', 'forget-learning']);
const isLearning = (f: { kind: string }): f is LearningFact => LEARNING_KINDS.has(f.kind);

/** Facts about learning still in force, oldest first. */
export function liveLearning(facts: readonly { kind: string }[]): LearningFact[] {
  const withdrawn = new Set(
    facts.flatMap((f) => (f.kind === 'withdraw' ? [(f as { target?: string }).target] : [])),
  );
  return facts
    .filter(isLearning)
    .filter((f) => !withdrawn.has(f.id))
    .sort((a, b) => a.ts - b.ts);
}

/** Answers up to this moment teach nothing. */
export const forgottenAt = (live: readonly LearningFact[]): Timestamp =>
  live.reduce((t, f) => (f.kind === 'forget-learning' ? f.ts : t), Number.NEGATIVE_INFINITY);

/** A task a person gave to time that was all on one kind of page. Null when they said none fits. */
export interface FamilyAnswer {
  ts: Timestamp;
  family: FamilyId;
  task: WorkflowId | null;
  /** They undid this task, which Mirror had filled in, without saying what it was instead. */
  rejected?: WorkflowId;
}

/** What is remembered of one kind of page. */
export interface Remembered {
  provider: Ledger;
  family: FamilyId;
  from: WorkflowId;
  /** What the person said last. */
  to: WorkflowId;
  /**
   * Why Mirror asks instead of suggesting. `disagree`: they have said two different things.
   * `changed`: Mirror's own mapping for these pages has changed since.
   */
  asks: 'disagree' | 'changed' | null;
  /** It says nothing about time before this. */
  since: Timestamp;
  /** Everything said to remember about these pages. Withdrawing it all forgets them. */
  ids: string[];
}

export interface TaskRules {
  /** What is remembered about time without a task, or null. */
  about(time: {
    provider: ProviderId;
    family?: FamilyId;
    workflow: WorkflowId;
    start: Timestamp;
  }): Remembered | null;
  all: readonly Remembered[];
  /** Kinds of page of which the last thing they said is that no task fits. */
  unfit: ReadonlySet<FamilyId>;
}

/** Answers after a rule that contradict it before it is no longer used. */
const RETIRED_AFTER = 2;

/** Undoing a task Mirror filled in speaks only against that task. */
const contradicts = (a: FamilyAnswer, rule: TaskRuleFact) =>
  a.ts > rule.ts && (a.rejected ? a.rejected === rule.to : a.task !== rule.to);

/** True for a rule whose own answer, given in the same press, has been undone for every day. */
function undoneWithAnswer(facts: readonly { kind: string }[]): (rule: TaskRuleFact) => boolean {
  const corrections = facts.filter(isCorrection);
  const withdrawn = new Set(corrections.flatMap((c) => (c.kind === 'withdraw' ? [c.target] : [])));
  return (rule) => {
    const given = corrections.filter(
      (c) => c.kind === 'reassign' && !c.by && c.ts === rule.ts && c.workflow === rule.to,
    );
    return given.length > 0 && given.every((c) => withdrawn.has(c.id));
  };
}

/**
 * The rules still in use. The newest speaks. A rule is dropped once two later answers contradict
 * it, so two rules that disagree are both still here only while the last two answers differ: then
 * Mirror asks.
 */
export function taskRules(
  facts: readonly { kind: string }[],
  answers: readonly FamilyAnswer[],
  mappings: MappingList = MAPPINGS,
): TaskRules {
  const live = liveLearning(facts);
  const forgotten = forgottenAt(live);
  const kept = live.filter((f) => f.ts > forgotten);
  const undone = undoneWithAnswer(facts);
  const rules = kept.filter((f) => f.kind === 'task-rule').filter((r) => !undone(r));

  // One press can answer for many days, and remember it as well. It is one answer.
  const said = new Map<FamilyId, Map<Timestamp, FamilyAnswer>>();
  const say = (a: FamilyAnswer) =>
    said.set(a.family, (said.get(a.family) ?? new Map<Timestamp, FamilyAnswer>()).set(a.ts, a));
  for (const a of answers) if (a.ts > forgotten) say(a);
  for (const f of kept)
    if (f.kind === 'confirm-task' && f.answer === 'unsupported')
      say({ family: f.family, ts: f.ts, task: null });
  for (const { family, ts, to } of rules) say({ family, ts, task: to });

  /** The last thing said of a kind of page. An undone task speaks only against that task. */
  const lastOf = (family: FamilyId, to?: WorkflowId) =>
    [...(said.get(family)?.values() ?? [])]
      .filter((a) => !a.rejected || a.rejected === to)
      .reduce<FamilyAnswer | null>((l, a) => (l && l.ts > a.ts ? l : a), null);
  const inUse = rules.filter(
    (r) =>
      [...(said.get(r.family)?.values() ?? [])].filter((a) => contradicts(a, r)).length <
      RETIRED_AFTER,
  );
  const sameMapping = (r: TaskRuleFact) =>
    mappings.sets.some((s) => s.version === r.mapping) &&
    mappedTask(r.family, mappings, r.mapping) === mappedTask(r.family, mappings);

  const by = new Map<string, TaskRuleFact[]>();
  for (const r of inUse) {
    const key = `${r.family}|${r.from}`;
    by.set(key, [...(by.get(key) ?? []), r]);
  }
  const all = new Map(
    [...by].map(([key, group]): [string, Remembered] => {
      const current = group.filter(sameMapping);
      // Said again since the mapping changed: what was said before it no longer matters.
      const use = current.length > 0 ? current : group;
      const newest = use[use.length - 1] as TaskRuleFact;
      const { provider, family, from, to } = newest;
      // One later answer that differs is enough to ask, whether or not it was to be remembered.
      const last = lastOf(family, to);
      const differs = use.some((r) => r.to !== to) || (last !== null && contradicts(last, newest));
      const asks = current.length === 0 ? 'changed' : differs ? 'disagree' : null;
      const since = (use[0] as TaskRuleFact).ts;
      const ids = rules.filter((r) => r.family === family && r.from === from).map((r) => r.id);
      return [key, { provider, family, from, to, asks, since, ids }];
    }),
  );
  return {
    about: ({ provider, family, workflow, start }) => {
      const known = family && all.get(`${family}|${workflow}`);
      return known && known.provider === provider && start >= known.since ? known : null;
    },
    all: [...all.values()],
    unfit: new Set([...said.keys()].filter((family) => lastOf(family)?.task === null)),
  };
}
