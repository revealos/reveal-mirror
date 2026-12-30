import {
  type ClientFee,
  clientFees,
  type Dated,
  DEFAULT_ZONE,
  datedValue,
  type Fact,
  type FeePart,
  inForce,
  isTimeZone,
  type JobState,
  linkedTo,
  livePlan,
  type MonthKey,
  type Observation,
  type PlanFact,
  type Resolution,
  type WorkflowId,
  zoneParts,
} from '@mirror/core';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { DirectoryEntry } from './clients/found.ts';
import { newDeviceKey } from './hash.ts';
import { leavingFrom, TAKING_PART, type TakingPart } from './taking-part.ts';

/** A client as Mirror knows it: a hashed key, a short reference number and an optional label. */
export interface ClientRecord {
  orgKey: string;
  /** Shown as "Client 007". Assigned in order of first sight and never reused. */
  ref: number;
  /** A name the user typed. Stays on this device. */
  label?: string;
  /** The name an import gave it. While it is still the name, the person has not typed another. */
  given?: string;
  /** The practice owner's name for the client, from the practice total. Own names come first. */
  sharedLabel?: string;
  firstSeen: number;
}

export interface FeeRecord {
  orgKey: string;
  feePence: number;
  set?: MonthKey;
  /** The import it came from, unless the person gave it. */
  source?: string;
}

export interface MirrorSchema extends DBSchema {
  observations: { key: number; value: Observation; indexes: { ts: number } };
  resolutions: { key: number; value: Resolution };
  /** What the person told Mirror, kept apart from what it observed. */
  facts: { key: number; value: Fact; indexes: { ts: number } };
  clients: { key: string; value: ClientRecord; indexes: { ref: number } };
  /**
   * Monthly fee per client in pence, as first given, with the month it was given for. Fees kept
   * before Mirror noted the month have none. Later changes are facts, so earlier months keep theirs.
   */
  fees: { key: string; value: FeeRecord };
  /** Clients read from the practice's own software or a spreadsheet, as they were given. */
  directory: { key: string; value: DirectoryEntry; indexes: { source: string } };
  meta: { key: string; value: unknown };
}

export const DB_NAME = 'mirror';
export const DB_VERSION = 3;

export type MirrorDB = IDBPDatabase<MirrorSchema>;

/**
 * Opens the local database, creating or upgrading it. Each version step only adds, so data
 * written by an older build is always readable by a newer one.
 */
export function openMirrorDB(name: string = DB_NAME): Promise<MirrorDB> {
  return openDB<MirrorSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const obs = db.createObjectStore('observations', { autoIncrement: true });
        obs.createIndex('ts', 'ts');
        db.createObjectStore('resolutions', { autoIncrement: true });
        const clients = db.createObjectStore('clients', { keyPath: 'orgKey' });
        clients.createIndex('ref', 'ref', { unique: true });
        db.createObjectStore('fees', { keyPath: 'orgKey' });
        db.createObjectStore('meta');
      }
      if (oldVersion < 2) {
        const facts = db.createObjectStore('facts', { autoIncrement: true });
        facts.createIndex('ts', 'ts');
      }
      if (oldVersion < 3) {
        const directory = db.createObjectStore('directory', { keyPath: 'id' });
        directory.createIndex('source', 'source');
      }
    },
  });
}

export async function record(db: MirrorDB, observation: Observation): Promise<void> {
  await db.add('observations', observation);
}

/** Observations with `from <= ts < to`, oldest first. */
export async function observationsBetween(
  db: MirrorDB,
  from: number,
  to: number,
): Promise<Observation[]> {
  return db.getAllFromIndex('observations', 'ts', IDBKeyRange.bound(from, to, false, true));
}

/** Reads observations with `from <= ts < to`, oldest first. */
export type ReadObservations = (db: MirrorDB, from: number, to: number) => Promise<Observation[]>;

/**
 * `observationsBetween` for a page that asks again and again. It keeps what it has read and reads
 * only what was added since: observations are only ever added, or all deleted together.
 */
export function observationReader(): ReadObservations {
  let kept: { since: number; lastKey: number; observations: Observation[] } | null = null;
  let turn: Promise<unknown> = Promise.resolve();

  const read = async (db: MirrorDB, from: number, to: number) => {
    const tx = db.transaction('observations');
    const byTime = tx.store.index('ts');
    // The newest one kept is missing only after everything was deleted.
    if (kept && (await tx.store.getKey(kept.lastKey)) === undefined) kept = null;
    const lastKey = (await tx.store.openKeyCursor(null, 'prev'))?.key;
    if (lastKey === undefined) return [];

    let { since, observations } = kept ?? { since: from, observations: [] as Observation[] };
    if (!kept) {
      observations = await byTime.getAll(IDBKeyRange.lowerBound(from));
    } else {
      if (lastKey !== kept.lastKey) {
        const start = since;
        const added = await tx.store.getAll(IDBKeyRange.lowerBound(kept.lastKey, true));
        // Sorting keeps the order of those at the same moment, so this is the order of the index.
        observations = [...observations, ...added.filter((o) => o.ts >= start)].sort(
          (a, b) => a.ts - b.ts,
        );
      }
      if (from < since) {
        const earlier = await byTime.getAll(IDBKeyRange.bound(from, since, false, true));
        observations = [...earlier, ...observations];
        since = from;
      }
    }
    kept = { since, lastKey, observations };
    return observations.filter((o) => o.ts >= from && o.ts < to);
  };

  // One at a time, so that two askers never read the same thing twice.
  return (db, from, to) => {
    const next = turn.then(() => read(db, from, to));
    turn = next.catch(() => {});
    return next;
  };
}

/** When Mirror first measured anything, or null before it has. */
export async function firstRecordedAt(db: MirrorDB): Promise<number | null> {
  const cursor = await db.transaction('observations').store.index('ts').openCursor();
  return cursor?.value.ts ?? null;
}

/** The device key for hashing organisation identifiers, created on first use. */
export async function deviceKey(db: MirrorDB): Promise<Uint8Array> {
  const tx = db.transaction('meta', 'readwrite');
  const existing = await tx.store.get('deviceKey');
  if (existing instanceof Uint8Array) {
    await tx.done;
    return existing;
  }
  const key = newDeviceKey();
  await tx.store.put(key, 'deviceKey');
  await tx.done;
  return key;
}

/** Adds a client the first time its key is seen, with the next free reference number. */
export async function ensureClient(
  db: MirrorDB,
  orgKey: string,
  now: number,
): Promise<ClientRecord> {
  const tx = db.transaction('clients', 'readwrite');
  const existing = await tx.store.get(orgKey);
  if (existing) {
    await tx.done;
    return existing;
  }
  const last = await tx.store.index('ref').openCursor(null, 'prev');
  const client: ClientRecord = { orgKey, ref: (last?.value.ref ?? 0) + 1, firstSeen: now };
  await tx.store.add(client);
  await tx.done;
  return client;
}

export async function setLabel(db: MirrorDB, orgKey: string, label: string): Promise<void> {
  const tx = db.transaction('clients', 'readwrite');
  const client = await tx.store.get(orgKey);
  if (client) {
    const trimmed = label.trim();
    if (trimmed) client.label = trimmed;
    else delete client.label;
    await tx.store.put(client);
  }
  await tx.done;
}

/**
 * Names the client with this number, or takes the person's own name away when `name` is blank.
 * False when there is no such client.
 */
export async function nameClient(
  db: MirrorDB,
  ref: number,
  name: string,
  give: (db: MirrorDB, orgKey: string, name: string) => Promise<unknown> = setLabel,
): Promise<boolean> {
  const client = await db.getFromIndex('clients', 'ref', ref);
  if (!client) return false;
  await give(db, client.orgKey, name);
  return true;
}

/**
 * Keeps a state for the client and task the person was shown when they pressed, whatever is open by
 * now. False when there is no such client.
 */
export async function markState(
  db: MirrorDB,
  shown: { client: number; workflow: WorkflowId },
  state: JobState,
  now: number,
): Promise<boolean> {
  const client = await db.getFromIndex('clients', 'ref', shown.client);
  if (!client) return false;
  const { orgKey } = client;
  await addFact(db, { kind: 'state', ts: now, orgKey, workflow: shown.workflow, state });
  return true;
}

/** Gives a run of work a state. Later runs of the same client's task keep theirs. */
export async function setRunState(
  db: MirrorDB,
  run: { orgKey: string; workflow: WorkflowId; end: number },
  state: JobState,
  now: number,
): Promise<void> {
  const { orgKey, workflow, end } = run;
  await addFact(db, { kind: 'state', ts: now, orgKey, workflow, state, at: end });
}

/** "Client 007". */
export function clientRef(ref: number): string {
  return `Client ${String(ref).padStart(3, '0')}`;
}

/**
 * Removes everything Mirror has stored, including the device key. A practice that takes part in
 * comparisons keeps the token that has its figures removed, until they are.
 */
export async function deleteEverything(db: MirrorDB): Promise<void> {
  const stores = [
    'observations',
    'resolutions',
    'facts',
    'clients',
    'fees',
    'directory',
    'meta',
  ] as const;
  const tx = db.transaction(stores, 'readwrite');
  const part = (await tx.objectStore('meta').get(TAKING_PART)) as TakingPart | undefined;
  await Promise.all([
    ...stores.map((s) => tx.objectStore(s).clear()),
    // Figures this practice sent to be compared are to go too, and only this can ask for that. It
    // holds nothing else, and is deleted as soon as they are gone.
    ...(part ? [tx.objectStore('meta').put(leavingFrom(part, Date.now()), TAKING_PART)] : []),
    tx.done,
  ]);
}

/** "2026-12" for the month `ts` falls in. */
export function monthKeyOf(ts: number, zone: string): MonthKey {
  const p = zoneParts(ts, zone);
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

/** What makes a fact one that can be withdrawn. */
const made = () => ({ id: crypto.randomUUID(), ts: Date.now() });

/** Undoes an earlier correction, fee, split, service or link. */
export async function withdraw(db: MirrorDB, targets: readonly string[]): Promise<void> {
  // One moment for them all: undoing several at once is one answer.
  const { ts } = made();
  const tx = db.transaction('facts', 'readwrite');
  await Promise.all([
    ...targets.map((target) => tx.store.add({ kind: 'withdraw', ...made(), ts, target })),
    tx.done,
  ]);
}

/** What setting a fee writes: answers taken back and given, and a first fee where there is none. */
async function feeWrites(
  db: MirrorDB,
  client: string,
  feePence: number | null,
  month: MonthKey,
): Promise<{ orgKey: string; later: string[]; add: PlanFact[]; first?: FeeRecord | null }> {
  const pence = feePence === null ? null : Math.round(feePence);
  const { orgKey, later, until, dated } = await feeFrom(db, client, month);
  if (!dated)
    return {
      orgKey,
      later,
      add: [],
      first: pence === null ? null : { orgKey, feePence: pence, set: month },
    };
  // With other entries, what each had is kept, so that this can be undone or they can be parted.
  const covers = (await feesIn(db, month)).get(orgKey)?.entries ?? [];
  const add = (until ? [month, until] : [month]).map((from) => ({
    kind: 'fee' as const,
    ...made(),
    orgKey,
    feePence: pence,
    from,
    ...(covers.length ? { covers } : {}),
  }));
  return { orgKey, later, add };
}

/**
 * Sets a client's monthly fee in pence from `month` on, or removes it when `feePence` is null.
 * Earlier months keep the fee they had. The first fee given has nothing earlier to keep.
 */
export async function setFee(
  db: MirrorDB,
  client: string,
  feePence: number | null,
  month: MonthKey,
): Promise<void> {
  const { orgKey, later, add, first } = await feeWrites(db, client, feePence, month);
  // A later price from an import must not take the place of one the person has now given.
  if (later.length) await withdraw(db, later);
  for (const fact of add) await addFact(db, fact as Fact);
  if (first === null) await db.delete('fees', orgKey);
  else if (first) await db.put('fees', first);
}

/** What a fee set from `month` on would leave as it is, and what it would take the place of. */
async function feeFrom(db: MirrorDB, client: string, month: MonthKey) {
  const plan = livePlan(await allFacts(db));
  const links = linkedTo(plan);
  const orgKey = links.get(client) ?? client;
  const entries = [orgKey, ...[...links].flatMap(([key, to]) => (to === orgKey ? [key] : []))];
  const first = await Promise.all(entries.map((key) => db.get('fees', key)));
  const own = plan.flatMap((f) => (f.kind === 'fee' && entries.includes(f.orgKey) ? [f] : []));
  const later = own.filter((f) => f.source && f.from > month).map((f) => f.id);
  // The first price an import gave is no fact, and it can be a later one just the same.
  const until = first
    .flatMap((f) => (f?.source && f.set && f.set > month ? [f.set] : []))
    // Unless the person has since given one for then, which stays.
    .filter((set) => !own.some((f) => !f.source && f.from > month && f.from <= set))
    .sort()
    .at(-1);
  const dated =
    own.length > later.length ||
    first.some((f) => f && (entries.length > 1 || (f.set !== month && f.set !== until)));
  return { orgKey, later, until, dated };
}

/**
 * The first month after `month` in which the fee would be another one, were it set to `pence` now:
 * one was already given for then, and stays.
 */
export async function feeAfter(
  db: MirrorDB,
  client: string,
  month: MonthKey,
  pence: number | null,
): Promise<{ from: MonthKey; pence: number | null } | null> {
  const { orgKey, later, add, first } = await feeWrites(db, client, pence, month);
  const facts = [
    ...(await allFacts(db)),
    ...later.map((target) => ({ kind: 'withdraw' as const, ...made(), target })),
    ...add,
  ];
  const fees = (await db.getAll('fees')).filter((f) => first === undefined || f.orgKey !== orgKey);
  const undated = undatedFees(first ? [...fees, first] : fees);
  const plan = livePlan(facts);
  const today = monthKeyOf(Date.now(), await practiceZone(db));
  const then = (m: MonthKey) => clientFees(plan, undated, m, today).get(orgKey)?.fee?.pence ?? null;
  const months = [
    ...plan.flatMap((f) => (f.kind === 'fee' ? [f.from] : [])),
    ...[...undated.values()].flatMap((f) => (f.set ? [f.set] : [])),
  ];
  const from = [...new Set(months)].sort().find((m) => m > month && then(m) !== then(month));
  return from ? { from, pence: then(from) } : null;
}

/** The first of them after `month`, and the last said where two are for one month. */
const next = <T extends { from: MonthKey; ts: number }>(all: T[], month: MonthKey): T | null =>
  all
    .filter((f) => f.from > month)
    .sort((a, b) => (a.from === b.from ? b.ts - a.ts : a.from < b.from ? -1 : 1))[0] ?? null;

/** A cost of time already given for a later month. */
export async function labourAfter(
  db: MirrorDB,
  month: MonthKey,
): Promise<{ from: MonthKey; pence: number | null } | null> {
  const first = await db.get('meta', 'labourPence');
  const set = await db.get('meta', 'labourSet');
  return next(
    [
      ...livePlan(await allFacts(db)).flatMap((f) =>
        f.kind === 'rate' ? [{ from: f.from, pence: f.ratePence, ts: f.ts }] : [],
      ),
      ...(typeof first === 'number' && typeof set === 'string'
        ? [{ from: set as MonthKey, pence: first, ts: 0 }]
        : []),
    ],
    month,
  );
}

/** Whether months before `month` keep their fee when it is changed. The first one given counts for them too. */
export const feeKeepsEarlier = async (db: MirrorDB, client: string, month: MonthKey) =>
  (await feeFrom(db, client, month)).dated;

const undatedFees = (fees: readonly FeeRecord[]) =>
  new Map(
    fees.map(
      (f) =>
        [
          f.orgKey,
          { pence: f.feePence, set: f.set ?? null, ...(f.source ? { source: f.source } : {}) },
        ] as const,
    ),
  );

/** What each client shown pays in `month`, and how it divides. */
export async function feesIn(
  db: MirrorDB,
  month: MonthKey,
  now = Date.now(),
): Promise<Map<string, ClientFee>> {
  const today = monthKeyOf(now, await practiceZone(db));
  return clientFees(
    livePlan(await allFacts(db)),
    undatedFees(await db.getAll('fees')),
    month,
    today,
  );
}

/** Each client's monthly fee in `month`, and whether it is only assumed to have been the same. */
export async function datedFees(
  db: MirrorDB,
  month: MonthKey,
  now = Date.now(),
): Promise<Map<string, Dated>> {
  return new Map(
    [...(await feesIn(db, month, now))].flatMap(([key, { fee }]) => (fee ? [[key, fee]] : [])),
  );
}

/** Each client's monthly fee in pence in `month`. */
export async function feesByClient(
  db: MirrorDB,
  month: MonthKey,
  now = Date.now(),
): Promise<Map<string, number>> {
  return new Map([...(await datedFees(db, month, now))].map(([k, v]) => [k, v.pence]));
}

/** Divides a client's fee between services from `month` on. Null ends the division. */
export async function setFeeSplit(
  db: MirrorDB,
  client: string,
  parts: FeePart[] | null,
  month: MonthKey,
): Promise<void> {
  const orgKey = (await clientLinks(db)).get(client) ?? client;
  const covers = (await feesIn(db, month)).get(orgKey)?.entries ?? [];
  await addFact(db, {
    kind: 'fee-split',
    ...made(),
    orgKey,
    parts,
    from: month,
    ...(covers.length ? { covers } : {}),
  });
}

/** Where each client linked to another is shown. */
export async function clientLinks(db: MirrorDB): Promise<Map<string, string>> {
  return linkedTo(livePlan(await allFacts(db)));
}

/** Places the time in a span that has no client with the one the user chose. */
export async function addResolution(db: MirrorDB, resolution: Resolution): Promise<void> {
  await db.add('resolutions', resolution);
}

/**
 * Places each stretch of an item with a client, and nothing that lies between them, and gives it a
 * task if one is said. Null takes back an earlier placing, task and all. Returns what `unplace` needs.
 */
export async function placeItem(
  db: MirrorDB,
  item: { stretches: readonly { start: number; end: number }[] },
  orgKey: string | null,
  ts: number,
  workflow?: WorkflowId,
): Promise<number[]> {
  const tx = db.transaction('resolutions', 'readwrite');
  const said = { orgKey, ts, ...(workflow ? { workflow } : {}) };
  const keys = await Promise.all(
    item.stretches.map(({ start, end }) => tx.store.add({ start, end, ...said })),
  );
  await tx.done;
  return keys;
}

/** Undoes a placing as if it had not been made, so that nothing is learned from it either. */
export async function unplace(db: MirrorDB, keys: readonly number[]): Promise<void> {
  const tx = db.transaction('resolutions', 'readwrite');
  await Promise.all([...keys.map((key) => tx.store.delete(key)), tx.done]);
}

export const DEFAULT_TARGET_PENCE = 6000;

/** A target and the month it applies from. */
interface TargetChange {
  from: MonthKey;
  pence: number;
  ts: number;
}

/**
 * The hourly rate below which a client is counted as below target in `month`, in pence. Until its
 * first change it is the one kept before Mirror noted when it changes or, without that, the default.
 */
export async function targetPence(db: MirrorDB, month: MonthKey): Promise<number> {
  const changes = (await db.get('meta', 'targets')) as TargetChange[] | undefined;
  const first = await db.get('meta', 'targetPence');
  return (
    inForce(changes ?? [], month)?.pence ??
    (typeof first === 'number' && first > 0 ? first : DEFAULT_TARGET_PENCE)
  );
}

/**
 * Sets the target from `month` on. Earlier months keep the one they were counted against. Giving the
 * one already in force keeps nothing, so a change made later to an earlier month still carries on.
 */
export async function setTargetPence(db: MirrorDB, pence: number, month: MonthKey): Promise<void> {
  if (Math.round(pence) === (await targetPence(db, month))) return;
  const tx = db.transaction('meta', 'readwrite');
  const changes = ((await tx.store.get('targets')) as TargetChange[] | undefined) ?? [];
  const kept = changes.filter((c) => c.from !== month);
  await tx.store.put(
    [...kept, { from: month, pence: Math.round(pence), ts: Date.now() }],
    'targets',
  );
  await tx.done;
}

/**
 * Items in the to-check list the user chose to leave unplaced, with where each ended then. The
 * time stays unplaced. The end is null for one kept before ends were.
 */
export async function dismissed(db: MirrorDB): Promise<Map<string, number | null>> {
  const value = await db.get('meta', 'dismissed');
  const kept = Array.isArray(value) ? (value as (string | [string, number])[]) : [];
  return new Map(kept.map((d) => (typeof d === 'string' ? [d, null] : d)));
}

/** Puts an item back on the list it was left out of, or as it was with what `dismiss` returned. */
export async function restore(
  db: MirrorDB,
  id: string,
  before?: number | null | undefined,
): Promise<void> {
  const kept = await dismissed(db);
  if (before === undefined) kept.delete(id);
  else kept.set(id, before);
  await keepDismissed(db, kept);
}

/** Leaves an item out. Returns where one with its id ended before, if it was left out already. */
export async function dismiss(
  db: MirrorDB,
  item: { id: string; end: number },
): Promise<number | null | undefined> {
  const kept = await dismissed(db);
  const before = kept.get(item.id);
  kept.set(item.id, item.end);
  await keepDismissed(db, kept);
  return before;
}

const keepDismissed = (db: MirrorDB, kept: Map<string, number | null>) =>
  db.put(
    'meta',
    [...kept].map(([id, end]) => (end === null ? id : [id, end])),
    'dismissed',
  );

/** Keeps something the person told Mirror. Facts are added, never edited: the latest one wins. */
export async function addFact(db: MirrorDB, fact: Fact): Promise<void> {
  await db.add('facts', fact);
}

export async function allFacts(db: MirrorDB): Promise<Fact[]> {
  return db.getAll('facts');
}

/** Hours a week the person works, if they said, for showing how much of it Mirror saw. */
export async function weeklyHours(db: MirrorDB): Promise<number | null> {
  const value = await db.get('meta', 'weeklyHours');
  return typeof value === 'number' && value > 0 ? value : null;
}

export async function setWeeklyHours(db: MirrorDB, hours: number | null): Promise<void> {
  if (hours === null || !(hours > 0)) await db.delete('meta', 'weeklyHours');
  else await db.put('meta', Math.min(100, hours), 'weeklyHours');
}

/** A time budget for a client, by week or by month, in whole minutes. */
export interface Budget {
  orgKey: string;
  period: 'week' | 'month';
  minutes: number;
}

export async function budgets(db: MirrorDB): Promise<Budget[]> {
  const value = await db.get('meta', 'budgets');
  return Array.isArray(value) ? (value as Budget[]) : [];
}

/** Sets or, with null, removes a client's budget. A client has at most one. */
export async function setBudget(
  db: MirrorDB,
  orgKey: string,
  budget: Omit<Budget, 'orgKey'> | null,
): Promise<void> {
  const rest = (await budgets(db)).filter((b) => b.orgKey !== orgKey);
  if (budget && budget.minutes > 0) {
    rest.push({ orgKey, period: budget.period, minutes: Math.round(budget.minutes) });
  }
  await db.put('meta', rest, 'budgets');
}

/** What an hour of staff time cost the practice in `month`, if the person said. */
export async function datedLabour(
  db: MirrorDB,
  month: MonthKey,
  now = Date.now(),
): Promise<Dated | null> {
  const pence = await db.get('meta', 'labourPence');
  const set = await db.get('meta', 'labourSet');
  const changes = livePlan(await allFacts(db)).flatMap((f) =>
    f.kind === 'rate' ? [{ ...f, pence: f.ratePence }] : [],
  );
  return datedValue(
    changes,
    typeof pence === 'number' && pence > 0
      ? { pence, set: typeof set === 'string' ? set : null }
      : null,
    month,
    monthKeyOf(now, await practiceZone(db)),
  );
}

/** As for a fee: whether months before `month` keep what staff time cost when it is changed. */
export async function labourKeepsEarlier(db: MirrorDB, month: MonthKey): Promise<boolean> {
  if (livePlan(await allFacts(db)).some((f) => f.kind === 'rate')) return true;
  const first = await db.get('meta', 'labourPence');
  return first !== undefined && (await db.get('meta', 'labourSet')) !== month;
}

/** Sets what an hour of staff time costs from `month` on. Earlier months keep the cost they had. */
export async function setLabourPence(
  db: MirrorDB,
  pence: number | null,
  month: MonthKey,
): Promise<void> {
  const value = pence === null || !(pence > 0) ? null : Math.round(pence);
  if (!(await labourKeepsEarlier(db, month))) {
    if (value === null) {
      await db.delete('meta', 'labourPence');
      await db.delete('meta', 'labourSet');
    } else {
      await db.put('meta', value, 'labourPence');
      await db.put('meta', month, 'labourSet');
    }
    return;
  }
  await addFact(db, { kind: 'rate', ...made(), ratePence: value, from: month });
}

/**
 * Clients the person said only they work on, per month, as "orgKey|2026-12". Only then can a
 * client's whole margin be worked out from one device's time.
 */
export async function soleClients(db: MirrorDB): Promise<Set<string>> {
  const value = await db.get('meta', 'soleClients');
  return new Set(Array.isArray(value) ? (value as string[]) : []);
}

export async function setSoleClient(
  db: MirrorDB,
  orgKey: string,
  month: string,
  sole: boolean,
): Promise<void> {
  const all = await soleClients(db);
  const key = `${orgKey}|${month}`;
  if (sole) all.add(key);
  else all.delete(key);
  await db.put('meta', [...all], 'soleClients');
}

/** The time zone the practice's days, weeks and months follow. */
export async function practiceZone(db: MirrorDB): Promise<string> {
  const value = await db.get('meta', 'timeZone');
  return typeof value === 'string' && isTimeZone(value) ? value : DEFAULT_ZONE;
}

export async function setPracticeZone(db: MirrorDB, zone: string): Promise<void> {
  if (zone === DEFAULT_ZONE || !isTimeZone(zone)) await db.delete('meta', 'timeZone');
  else await db.put('meta', zone, 'timeZone');
}
