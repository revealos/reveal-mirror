import {
  addDays,
  applyResolutions,
  buildIntervals,
  type CellRef,
  type ConfirmTaskFact,
  correctedIntervals,
  correctedWork,
  dated,
  dayStart,
  type FamilyId,
  type Interval,
  isCorrection,
  ledgerOf,
  MAPPINGS,
  type Resolution,
  type TaskRuleFact,
  type TaskRules,
  type WorkflowId,
} from '@mirror/core';
import {
  allFacts,
  dismiss,
  dismissed,
  type MirrorDB,
  observationsBetween,
  placeItem,
  practiceZone,
  type ReadObservations,
  withdraw,
} from './db.ts';
import { AFTER_MS, declinedAt, type Learning, learnFromAnswers, readPages } from './learn.ts';
import { linkIntervals, linksIn, shownAs } from './linked.ts';
import { checkItems, LOOKBACK_MS, MONTHS_SHOWN, monthStart } from './report.ts';

const FILL_IN = 'fillIn';

/** The person asked Mirror to fill in what it is sure of. */
export async function fillsIn(db: MirrorDB): Promise<boolean> {
  return (await db.get('meta', FILL_IN)) === true;
}

export async function setFillsIn(db: MirrorDB, on: boolean): Promise<void> {
  await db.put('meta', on, FILL_IN);
}

/** One page at a time: two that filled in together would each write the same answers. */
async function alone(work: () => Promise<void>): Promise<void> {
  // Absent only where the tests run.
  const locks: LockManager | undefined = globalThis.navigator?.locks;
  await (locks ? locks.request('mirror-fill-in', work) : work());
}

/**
 * The task a stretch without one is surely for, or null. Time the person was asked about and named
 * no task for is left alone. What they asked Mirror to remember about the kind of page is used unless
 * their answers for the client say otherwise, which leaves it to them. Without that, it is what they
 * usually say for the client, or of the application.
 */
function sureTask(
  { tasks }: Learning,
  rules: TaskRules,
  declined: ReadonlyMap<FamilyId, number>,
  i: Interval,
  client: string,
): WorkflowId | null {
  if (i.family && i.start < (declined.get(i.family) ?? Number.NEGATIVE_INFINITY)) return null;
  const guess = tasks.guess({ provider: i.provider, client });
  const rule = rules.about(i);
  if (!rule) return guess?.sure && !(i.family && rules.unfit.has(i.family)) ? guess.value : null;
  if (rule.asks || (guess?.cue === 'client' && guess.value !== rule.to)) return null;
  return rule.to;
}

/**
 * Fills in the clients and tasks that earlier answers leave no doubt about, for a person who asked
 * for that. Only time in this month and the last is filled in, and only once it is over: a client
 * opened soon after can still change the guess. What is filled in is marked as Mirror's.
 */
export function fillIn(
  db: MirrorDB,
  now: number,
  read: ReadObservations = observationsBetween,
): Promise<void> {
  return alone(async () => {
    if (!(await fillsIn(db))) return;
    const zone = await practiceZone(db);
    const from = monthStart(now, -1, zone);
    const settled = now - AFTER_MS;
    const raw = buildIntervals(
      await read(db, monthStart(now, 1 - MONTHS_SHOWN, zone) - LOOKBACK_MS, now),
    );
    const resolutions = await db.getAll('resolutions');
    const facts = await allFacts(db);
    const links = linksIn(facts);
    const measured = applyResolutions(raw, resolutions);
    const learned = learnFromAnswers(raw, measured, resolutions, facts, links, zone);
    // Read apart, as an answer about time from before `raw` can have ended a rule.
    const { rules } = await readPages(db, now, now);
    const declined = declinedAt(facts);
    const clients = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));

    // What the person undid, or said has no task or client, is theirs to answer, not Mirror's.
    // Under the days of the time zone in use now, as the time itself is.
    const corrections = facts.filter(isCorrection).map((c) => dated(c, zone));
    const withdrawn = new Set(
      corrections.flatMap((f) => (f.kind === 'withdraw' ? [f.target] : [])),
    );
    const keyOf = (c: { day: number; orgKey: string | null }) => `${c.day}|${c.orgKey}`;
    const unplacedAgain = new Set<string>();
    const undone = new Set<string>();
    for (const f of corrections) {
      // Time split between tasks before it had a client: placing it would lose the split.
      if (f.kind === 'split' && f.cell.orgKey === null && !withdrawn.has(f.id))
        unplacedAgain.add(`${f.cell.day}|${f.cell.workflow}`);
      if (f.kind !== 'reassign') continue;
      const gone = withdrawn.has(f.id);
      if (gone && f.cell.orgKey === null) unplacedAgain.add(`${f.cell.day}|${f.cell.workflow}`);
      if (f.cell.workflow === 'other') {
        if (f.by || gone) undone.add(keyOf(f.cell));
      } else if (f.workflow === 'other' && !gone)
        undone.add(keyOf({ ...f.cell, orgKey: f.orgKey }));
    }

    const corrected = correctedIntervals(measured, facts, zone);
    const placedYet = (i: Interval) => i.orgKey !== null && i.attribution !== 'inferred';
    const items = checkItems(
      linkIntervals(
        corrected.filter(
          (i) => placedYet(i) || !unplacedAgain.has(`${dayStart(i.start, zone)}|${i.workflow}`),
        ),
        links,
      ),
      from,
      now,
      clients,
      await dismissed(db),
      learned,
    );
    const placed: Resolution[] = items.flatMap((item) =>
      item.sure && item.suggestion && item.end <= settled
        ? item.stretches.map(({ start, end }) => ({
            start,
            end,
            orgKey: item.suggestion?.orgKey ?? null,
            ts: now,
            by: 'mirror' as const,
          }))
        : [],
    );

    /** Each client's time without a task, each day. */
    const noTask = new Map<string, Interval[]>();
    for (const i of corrected) {
      if (i.workflow !== 'other' || !placedYet(i) || i.end <= from) continue;
      // Under each day it touches: work past midnight is part of the next day's time too.
      for (let day = dayStart(i.start, zone); day < i.end; day = addDays(day, 1, zone)) {
        const key = keyOf({ day, orgKey: i.orgKey });
        const list = noTask.get(key);
        if (list) list.push(i);
        else noTask.set(key, [i]);
      }
    }
    const today = dayStart(now, zone);
    const cells = correctedWork(measured, facts, from, today, zone).lines.flatMap((l) => {
      if (l.source !== 'recorded' || l.activity !== 'other' || l.orgKey === null) return [];
      const cell = { day: l.day, orgKey: l.orgKey, workflow: 'other' as const };
      // Without an application the dashboard could not list it to be undone.
      if (undone.has(keyOf(cell)) || !learned.appOf(l.day, l.orgKey)) return [];
      // The whole cell gets one task, so what was learned of each part of it must agree.
      const client = shownAs(links, l.orgKey);
      const tasks = (noTask.get(keyOf(cell)) ?? []).map((i) =>
        sureTask(learned, rules, declined, i, client),
      );
      const [workflow] = tasks;
      return workflow && tasks.every((t) => t === workflow)
        ? [{ cell, orgKey: l.orgKey, workflow }]
        : [];
    });
    if (placed.length === 0 && cells.length === 0) return;

    const tx = db.transaction(['resolutions', 'facts'], 'readwrite');
    await Promise.all([
      ...placed.map((r) => tx.objectStore('resolutions').add(r)),
      ...cells.map((c) =>
        tx.objectStore('facts').add({
          kind: 'reassign',
          id: crypto.randomUUID(),
          ts: now,
          ...c,
          by: 'mirror',
        }),
      ),
      tx.done,
    ]);
  });
}

/** Says that time Mirror filled in belongs to no client Mirror can name, and leaves it unplaced. */
export async function takeBack(
  db: MirrorDB,
  item: { id: string; end: number; stretches: readonly { start: number; end: number }[] },
  now: number,
): Promise<number[]> {
  const keys = await placeItem(db, item, null, now);
  await dismiss(db, item);
  return keys;
}

/** Undoes tasks Mirror filled in. */
export const takeBackTasks = (db: MirrorDB, ids: readonly string[]) => withdraw(db, ids);

/** The fact that remembers a task for later time on a kind of page. It holds no client. */
export const rememberFact = (family: FamilyId, to: WorkflowId, ts: number): TaskRuleFact => ({
  kind: 'task-rule',
  id: crypto.randomUUID(),
  ts,
  provider: ledgerOf(family),
  family,
  from: 'other',
  to,
  mapping: MAPPINGS.current,
});

/** An answer about the task Mirror gave a kind of page, where the person names no other. */
export const answerFact = (
  family: FamilyId,
  suggested: WorkflowId,
  answer: ConfirmTaskFact['answer'],
  ts: number,
): ConfirmTaskFact => ({
  kind: 'confirm-task',
  id: crypto.randomUUID(),
  ts,
  provider: ledgerOf(family),
  family,
  suggested,
  answer,
});

/**
 * Gives the time without a task in these cells to one, and remembers it for later time on the same
 * kind of page when the person asked for that.
 */
export async function giveTask(
  db: MirrorDB,
  cells: readonly CellRef[],
  workflow: WorkflowId,
  now: number,
  remember: FamilyId | null = null,
): Promise<void> {
  const tx = db.transaction('facts', 'readwrite');
  await Promise.all([
    ...cells.flatMap((cell) =>
      cell.orgKey === null
        ? []
        : [
            tx.store.add({
              kind: 'reassign',
              id: crypto.randomUUID(),
              ts: now,
              cell,
              orgKey: cell.orgKey,
              workflow,
            }),
          ],
    ),
    ...(remember ? [tx.store.add(rememberFact(remember, workflow, now))] : []),
    tx.done,
  ]);
}
