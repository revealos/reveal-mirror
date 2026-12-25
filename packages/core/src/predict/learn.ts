import type { ProviderId, Timestamp, WorkflowId } from '../types.ts';

/**
 * Learns how a person fills in what Mirror could not tell, from the answers they have given, so
 * that the next guess is better. A guess rests on cues, such as the client open before the time.
 * Each cue has a record of how often it matched the person's own answer, kept for each
 * application, and the cue with the best record speaks.
 *
 * There is no model to train or store: the answers are replayed in order each time, so a changed
 * answer or a deleted record is unlearned as well.
 */

/** An answer to one case. Null when the person said that none could be given. */
export interface Lesson<C, T> {
  ts: Timestamp;
  of: C;
  answer: T | null;
}

export interface Guess<T, Q extends string = string> {
  value: T;
  /** What it rests on. */
  cue: Q;
  /** How often this cue was right in this application, of the answers it was tried against. */
  right: number;
  tried: number;
  /** Right often enough to be filled in without asking, for a person who wants that. */
  sure: boolean;
}

export interface Learned<C, T, Q extends string> {
  guess(of: C): Guess<T, Q> | null;
  /** How the latest guesses compare with the answers given, each made before its answer was known. */
  record: { right: number; tried: number };
}

/** Only the latest answers count, so that Mirror follows a change in how a practice works. */
const LATEST = 20;
/** Answers a cue needs in an application before it can be sure there. */
const SURE_AFTER = 5;
const SURE_AT = 0.9;
/** Another answer this likely means Mirror is not sure, unless it has lost to this cue before. */
const DOUBT_AT = 0.6;
const SETTLED_AFTER = 2;
/** A cue that is wrong more often than this is not worth showing. */
const SHOW_AT = 0.35;
/** How many answers a cue's starting value is worth. */
const PRIOR_WEIGHT = 2;

type Vote<T, Q extends string> = readonly [cue: Q, value: T];

function learnFrom<C, T, Q extends string>(
  lessons: readonly Lesson<C, T>[],
  groupOf: (of: C) => string,
  start: Readonly<Record<Q, number>>,
  votesFor: (of: C, past: readonly Lesson<C, T>[]) => Vote<T, Q>[],
  /** Lessons in a group at the same moment came from one answer, so they are scored once. */
  oneAnswer = false,
): Learned<C, T, Q> {
  const past = new Map<string, Lesson<C, T>[]>();
  /** For each cue, how it did against each group's latest answers. */
  const tried = new Map<Q, Map<string, boolean[]>>();
  /** How a cue did when another gave a different answer, by group. */
  const against = new Map<string, boolean[]>();
  const share = (results: readonly boolean[], prior: number) =>
    (prior * PRIOR_WEIGHT + results.filter(Boolean).length) / (PRIOR_WEIGHT + results.length);

  const guess = (of: C): Guess<T, Q> | null => {
    const group = groupOf(of);
    const scored = votesFor(of, past.get(group) ?? []).map(([cue, value]) => {
      const results = tried.get(cue);
      const here = results?.get(group) ?? [];
      // An application with few answers leans on how the cue has done in the others.
      const elsewhere = [...(results ?? [])].flatMap(([g, r]) => (g === group ? [] : r));
      return { cue, value, here, score: share(here, share(elsewhere, start[cue])) };
    });
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < SHOW_AT) return null;
    return {
      value: best.value,
      cue: best.cue,
      right: best.here.filter(Boolean).length,
      tried: best.here.length,
      sure:
        best.here.length >= SURE_AFTER &&
        best.score >= SURE_AT &&
        !scored.some((s) => {
          if (s.value === best.value || s.score < DOUBT_AT) return false;
          const met = against.get(`${group}|${best.cue}|${s.cue}`) ?? [];
          return met.length < SETTLED_AFTER || met.includes(false);
        }),
    };
  };

  const replayed: boolean[] = [];
  for (const lesson of [...lessons].sort((a, b) => a.ts - b.ts)) {
    const group = groupOf(lesson.of);
    const before = past.get(group) ?? [];
    if (oneAnswer && before[before.length - 1]?.ts === lesson.ts) {
      past.set(group, [...before, lesson].slice(-LATEST));
      continue;
    }
    const guessed = guess(lesson.of);
    if (guessed) replayed.push(guessed.value === lesson.answer);
    const votes = votesFor(lesson.of, before);
    for (const [cue, value] of votes) {
      for (const [other, said] of votes) {
        if (said === value) continue;
        const key = `${group}|${cue}|${other}`;
        against.set(key, [...(against.get(key) ?? []), value === lesson.answer].slice(-LATEST));
      }
      const results = tried.get(cue) ?? new Map<string, boolean[]>();
      results.set(group, [...(results.get(group) ?? []), value === lesson.answer].slice(-LATEST));
      tried.set(cue, results);
    }
    past.set(group, [...before, lesson].slice(-LATEST));
  }
  const last = replayed.slice(-LATEST);
  return { guess, record: { right: last.filter(Boolean).length, tried: last.length } };
}

/** The answer given most often, when it was given at least `times` and to most of the cases. */
function mostly<T>(lessons: readonly Lesson<unknown, T>[], times: number): T | null {
  const counts = new Map<T, number>();
  for (const { answer } of lessons)
    if (answer !== null) counts.set(answer, (counts.get(answer) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top && top[1] >= times && top[1] > lessons.length / 2 ? top[0] : null;
}

/** Time on a page that showed no client, with the clients open just before and after it. */
export interface NoClient {
  provider: ProviderId;
  before: string | null;
  after: string | null;
}

export type ClientCue = 'both' | 'before' | 'after' | 'usual';

export function learnClients(
  lessons: readonly Lesson<NoClient, string>[],
): Learned<NoClient, string, ClientCue> {
  return learnFrom(
    lessons,
    (of) => of.provider,
    { both: 0.9, before: 0.6, after: 0.4, usual: 0.6 },
    (of, past) => {
      const votes: Vote<string, ClientCue>[] = [];
      if (of.before && of.before === of.after) votes.push(['both', of.before]);
      else {
        if (of.before) votes.push(['before', of.before]);
        if (of.after) votes.push(['after', of.after]);
      }
      const usual = mostly(past, 3);
      if (usual) votes.push(['usual', usual]);
      return votes;
    },
  );
}

/** Time whose page did not say the task. */
export interface NoTask {
  provider: ProviderId;
  /** Null when asking about an application as a whole. */
  client: string | null;
}

export type TaskCue = 'client' | 'usual';

export function learnTasks(
  lessons: readonly Lesson<NoTask, WorkflowId>[],
): Learned<NoTask, WorkflowId, TaskCue> {
  return learnFrom(
    lessons,
    (of) => of.provider,
    { client: 0.7, usual: 0.6 },
    (of, past) => {
      const votes: Vote<WorkflowId, TaskCue>[] = [];
      const own =
        of.client === null
          ? null
          : mostly(
              past.filter((l) => l.of.client === of.client),
              1,
            );
      if (own) votes.push(['client', own]);
      const usual = mostly(past, 1);
      if (usual) votes.push(['usual', usual]);
      return votes;
    },
    true,
  );
}
