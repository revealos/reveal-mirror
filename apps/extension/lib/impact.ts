/**
 * Changes the owner measures: kept with the action they belong to, on the owner's computer only.
 * The comparison itself is in the core; here are the months it needs, what was found first, and
 * the words for it.
 */
import {
  type Against,
  applyResolutions,
  buildIntervals,
  type Caveat,
  type ChangeType,
  compareImpact,
  correctedIntervals,
  type ImpactMonth,
  type ImpactPlan,
  type ImpactResult,
  type ImpactTarget,
  MAPPINGS,
  monthStart,
  type OutcomeBody,
  outcomeAbout,
  outcomeBody,
  type ProviderId,
  periodStart,
  REGISTRY_VERSION,
  readyOn,
  relativeToGrid,
  rollup,
  type Snapshot,
  type Stop,
  shiftMonth,
  type Traits,
  windowsOf,
} from '@mirror/core';
import { allFacts, clientLinks, feesByClient, type MirrorDB, observationsBetween } from './db.ts';
import { percent } from './economics.ts';
import { type Insight, matterOf, type PutAway, toShow } from './insights.ts';
import { linkIntervals, shownAs } from './linked.ts';
import { joinedClients, joinMonth, type PracticeHistory, practiceHistory } from './metrics.ts';
import { practiceKeys, practiceView } from './practice.ts';
import { type ReviewAction, reviewActions, updateAction } from './review.ts';
import { minutes, PROVIDER_LABELS } from './summary.ts';

/** The owner's own word on a result. */
export type OwnerAnswer = 'agreed' | 'dismissed' | 'nothing_changed' | { later: number };

/** What an action keeps about measuring it. */
export interface Measure extends ImpactPlan {
  v: 1;
  /** The day the owner wants to look at it. */
  reviewOn: string;
  created: number;
  baseline: Snapshot;
  /** The months after it that are over, kept like those before. Older records have none. */
  after?: ImpactMonth[];
  /** The first result there was, kept beside any worked out again after a correction. */
  first?: { at: number; result: ImpactResult };
  owner?: OwnerAnswer;
}

export interface Measurement {
  action: ReviewAction & { measure: Measure };
  result: ImpactResult;
  /** The months behind the first result are no longer all here, so this is that result. */
  kept: boolean;
  /** The first result, when working it out again gives something else. */
  first: { at: number; result: ImpactResult } | null;
}

const pick = (m: ImpactMonth): ImpactMonth => ({
  month: m.month,
  clients: m.clients,
  counts: m.counts,
  contributors: m.contributors,
  mine: m.mine,
  agreed: m.agreed,
  marked: m.marked,
});

const isMeasured = (a: ReviewAction): a is ReviewAction & { measure: Measure } =>
  a.measure?.v === 1;

/** The clients of a plan as they are shown now: some may have been linked since. */
const shownClients = (clients: ImpactPlan['clients'], history: PracticeHistory) =>
  clients === 'all' ? clients : [...new Set(clients.map((c) => history.joined.get(c) ?? c))];

/**
 * The months of one side, as this Mirror holds them now or, once they have gone, as they were last
 * kept. What it holds has any later correction in it. Every client is kept, because another entry
 * may yet be linked to one the change was for.
 */
function monthsToKeep(
  side: readonly string[],
  stored: readonly ImpactMonth[],
  history: PracticeHistory,
  /** Someone whose time is in the month has said no, as the total itself shows. */
  refused: (month: string) => boolean = () => false,
): ImpactMonth[] {
  return side.flatMap((month) => {
    const held = history.months.find((m) => m.month === month);
    const kept = stored.filter((m) => m.month === month);
    // After a new code Mirror forgets which months have its own time in them, but it is still there.
    return held
      ? [{ ...pick(held), mine: held.mine || kept.some((m) => m.mine) }]
      : kept.map((m) => (refused(month) ? { ...m, agreed: null } : m));
  });
}

/** Starts measuring an action, and keeps the months before it as they are now. */
export async function startMeasure(
  db: MirrorDB,
  actionId: string,
  plan: ImpactPlan & { reviewOn: string },
  now: number,
): Promise<void> {
  const history = await practiceHistory(db, now);
  if (!history) return;
  const clients = shownClients(plan.clients, history);
  await updateAction(db, actionId, (a) => ({
    ...a,
    measure: {
      ...plan,
      clients,
      v: 1,
      created: now,
      baseline: {
        at: now,
        registry: REGISTRY_VERSION,
        rules: MAPPINGS.current,
        months: monthsToKeep(windowsOf(plan).before, [], history),
      },
    },
  }));
}

/** Changes what the owner said about a measurement. */
export async function changeMeasure(
  db: MirrorDB,
  actionId: string,
  change: (m: Measure) => Measure | null,
): Promise<void> {
  await updateAction(db, actionId, ({ measure, ...a }) => {
    const next = measure ? change(measure) : null;
    return next ? { ...a, measure: next } : a;
  });
}

const sameResult = (a: ImpactResult, b: ImpactResult) => {
  // A second of time, or less than the one decimal that visits are shown with.
  const least = a.unit === 'visits_per_client' ? 0.05 : 1_000;
  const near = (x: number | null, y: number | null) =>
    x === null || y === null ? x === y : Math.abs(x - y) < least;
  return a.verdict === b.verdict && near(a.before, b.before) && near(a.after, b.after);
};

const usable = (r: ImpactResult) => r.verdict !== 'insufficient';

/** Whether a client the change was for pays something else after it than before. */
async function feeChanged(db: MirrorDB, m: Measure, history: PracticeHistory): Promise<boolean> {
  const { before, after } = windowsOf(m);
  const [then, since] = [
    await feesByClient(db, before[0] as string),
    await feesByClient(db, after.at(-1) as string),
  ];
  for (const [own, key] of await practiceKeys(db)) {
    const client = history.joined.get(key) ?? key;
    if (m.clients !== 'all' && !m.clients.includes(client)) continue;
    if (then.has(own) && then.get(own) !== since.get(own)) return true;
  }
  return false;
}

/**
 * Every measured action with its result as of now. Keeps the first result there is, and the months
 * on both sides as they stand while this Mirror still holds them.
 */
export async function measurements(
  db: MirrorDB,
  history: PracticeHistory,
  now: number,
): Promise<Measurement[]> {
  const actions = (await reviewActions(db)).filter(isMeasured);
  const view = await practiceView(db);
  const refused = (month: string) => {
    const total = view[month];
    return total !== undefined && total.contributors > (total.agreed ?? 0);
  };
  const out: Measurement[] = [];
  for (const action of actions) {
    const stored = action.measure;
    const windows = windowsOf(stored);
    const before = monthsToKeep(windows.before, stored.baseline.months, history, refused);
    const after = monthsToKeep(windows.after, stored.after ?? [], history, refused);
    const measure: Measure = {
      ...stored,
      clients: shownClients(stored.clients, history),
      baseline: { ...stored.baseline, months: before },
      ...(after.length ? { after } : {}),
    };
    const held = new Map(
      [...before, ...after].map((m): [string, ImpactMonth] => [
        m.month,
        { ...joinMonth(m, history.joined), marked: history.marked[m.month] ?? m.marked },
      ]),
    );
    const result = compareImpact(measure, held, {
      until: history.until,
      others: actions
        .filter((a) => a.id !== action.id)
        .map(({ measure: o }) => ({ ...o, clients: shownClients(o.clients, history) })),
      feeChanged: await feeChanged(db, measure, history),
      rulesChanged:
        measure.baseline.registry !== REGISTRY_VERSION ||
        measure.baseline.rules !== MAPPINGS.current,
    });
    // On the first of a month colleagues' last days may not be in, so a first result waits.
    const settled = now >= Date.parse(readyOn(measure));
    const first = stored.first ?? (settled && usable(result) ? { at: now, result } : undefined);
    const changed =
      JSON.stringify([before, after]) !==
      JSON.stringify([stored.baseline.months, stored.after ?? []]);
    if (changed || (first && !stored.first))
      await changeMeasure(db, action.id, (m) => ({
        ...m,
        baseline: measure.baseline,
        ...(after.length ? { after } : {}),
        ...(first && !m.first ? { first } : {}),
      }));
    const gone = result.stops.some((s) => s === 'before_missing' || s === 'after_missing');
    const kept = first !== undefined && gone;
    out.push({
      action: { ...action, measure: { ...measure, ...(first ? { first } : {}) } },
      result: kept ? first.result : result,
      kept,
      first: first && !kept && !sameResult(first.result, result) ? first : null,
    });
  }
  return out.sort((a, b) => b.action.measure.startedOn.localeCompare(a.action.measure.startedOn));
}

// ---- One reminder.

/** Whether the owner should look at a result now. */
function due({ action, result }: Measurement, now: number): boolean {
  const { owner, reviewOn } = action.measure;
  if (!usable(result) || Date.parse(reviewOn) > now) return false;
  return owner === undefined || (typeof owner === 'object' && owner.later <= now);
}

/**
 * The one measured change that is ready to look at, or null. It is put away like any other matter
 * on the dashboard, and goes by itself once the owner has answered it in the review.
 */
export async function followUp(db: MirrorDB, away: PutAway, now: number): Promise<Insight | null> {
  if (!(await reviewActions(db)).some(isMeasured)) return null;
  const history = await practiceHistory(db, now);
  if (!history) return null;
  const ready = (await measurements(db, history, now)).filter((m) => due(m, now));
  const matters = ready.map((m) =>
    matterOf(m.action.id, m.action.decision, impactLine(m.action.measure, m.result)),
  );
  return toShow(matters, away, now)[0] ?? null;
}

// ---- What may be shared.

/**
 * The changes that finished in a half-year, as they may be shared: one for each kind of change.
 * Where a practice made the same kind twice, it is one practice all the same, so the middle of its
 * own results stands for it. Which figure is used never depends on how it came out.
 *
 * After the days for sending nothing can be corrected, so with `sent` a kind is left out when one of
 * its changes is no longer agreed to and what is left is not what was sent.
 */
export async function finishedOutcomes(
  db: MirrorDB,
  period: string,
  since: number,
  traits: Pick<Traits, 'mix'>,
  now: number,
  sent?: readonly unknown[],
): Promise<OutcomeBody[]> {
  const history = await practiceHistory(db, now);
  if (!history) return [];
  const half = (month: string) => `${month.slice(0, 4)}-H${Number(month.slice(5, 7)) <= 6 ? 1 : 2}`;
  const mine = (await measurements(db, history, now))
    .filter(
      ({ action: { measure } }) =>
        measure.created >= since &&
        // Nothing worked out from a month that had begun when this part was agreed to.
        periodStart(windowsOf(measure).before[0] as string) > since &&
        half(windowsOf(measure).after.at(-1) as string) === period,
    )
    .sort(
      (a, b) =>
        a.action.measure.startedOn.localeCompare(b.action.measure.startedOn) ||
        a.action.measure.created - b.action.measure.created,
    );
  const about = (m: Measurement) => JSON.stringify(outcomeAbout(m.action.measure, traits.mix));
  const kinds = new Map<ChangeType, { about: string; bodies: OutcomeBody[] }>();
  const refused = new Set<ChangeType>();
  for (const m of mine) {
    const { measure } = m.action;
    const body = outcomeBody(measure, m.result, traits, measure.owner === 'dismissed');
    if (!body) {
      if (!m.result.agreed) refused.add(measure.change);
      continue;
    }
    const kind = kinds.get(measure.change) ?? { about: about(m), bodies: [] };
    if (kind.about === about(m)) kind.bodies.push(body);
    kinds.set(measure.change, kind);
  }
  const all = [...kinds.values()].map(({ bodies }) => {
    const values = bodies.flatMap((b) => b.relative ?? []).sort((a, b) => a - b);
    if (!values.length) return bodies[0] as OutcomeBody;
    const mid = Math.floor(values.length / 2);
    const middle =
      values.length % 2
        ? (values[mid] as number)
        : ((values[mid - 1] as number) + (values[mid] as number)) / 2;
    const { why: _, ...body } = bodies[0] as OutcomeBody;
    return { ...body, relative: relativeToGrid(middle) };
  });
  if (!sent) return all;
  const same = (b: OutcomeBody) => sent.some((s) => JSON.stringify(s) === JSON.stringify(b));
  return all.filter((b) => !refused.has(b.change) || same(b));
}

// ---- Time by application, on this computer only.

export interface AppTime {
  provider: ProviderId;
  name: string;
  /** A month, on average. */
  before: number;
  after: number;
}

/**
 * Where time on the change's clients was measured on this computer. The practice total has no
 * applications in it, so nothing here says what a colleague uses.
 */
export async function appTime(db: MirrorDB, m: Measure, zone: string): Promise<AppTime[]> {
  const facts = await allFacts(db);
  const links = await clientLinks(db);
  const resolutions = await db.getAll('resolutions');
  const own = await practiceKeys(db);
  const joined = await joinedClients(db);
  const inScope =
    m.clients === 'all'
      ? null
      : new Set(
          [...own].flatMap(([key, shared]) =>
            m.clients.includes(joined.get(shared) ?? shared) ? [shownAs(links, key)] : [],
          ),
        );
  const window = async (months: string[]) => {
    const middle = (month: string) => Date.parse(`${month}-15T12:00:00Z`);
    const from = monthStart(middle(months[0] as string), zone);
    const to = monthStart(middle(shiftMonth(months.at(-1) as string, 1)), zone);
    const observations = await observationsBetween(db, from - 24 * 3_600_000, to + 120_000);
    const intervals = linkIntervals(
      correctedIntervals(applyResolutions(buildIntervals(observations), resolutions), facts, zone),
      links,
    ).filter(
      (i) =>
        i.orgKey !== null &&
        (i.attribution === 'observed' || i.attribution === 'confirmed') &&
        (!inScope || inScope.has(i.orgKey)),
    );
    return rollup(intervals, from, to).byProvider;
  };
  const { before, after } = windowsOf(m);
  const [then, since] = [await window(before), await window(after)];
  return [...new Set([...then.keys(), ...since.keys()])]
    .map((provider) => ({
      provider,
      name: PROVIDER_LABELS[provider] ?? provider,
      before: (then.get(provider) ?? 0) / m.months,
      after: (since.get(provider) ?? 0) / m.months,
    }))
    .sort((a, b) => b.before + b.after - (a.before + a.after));
}

// ---- In words. None of them says why a figure moved.

export function targetLabel(t: ImpactTarget): string {
  if ('job' in t)
    return t.job === 'documents'
      ? 'The whole job of bills and receipts'
      : 'All the time on the clients';
  return {
    chasing_share: 'Time finding invoices and chasing documents',
    reconciliation_share: 'Time on bank reconciliation',
    repeat_visits_per_client: 'Return visits for each client',
    minutes_per_client: 'Time on client work, for each client',
  }[t.metric];
}

/** The target with this label, or the first one when the choice no longer has it. */
export const targetCalled = (targets: readonly ImpactTarget[], label: string): ImpactTarget =>
  targets.find((t) => targetLabel(t) === label) ?? (targets[0] as ImpactTarget);

export const STOP_TEXT: Record<Stop, string> = {
  not_yet: 'The months after the change are not over yet.',
  before_missing: 'Mirror does not hold every month before the change.',
  after_missing: 'Mirror does not hold every month after the change.',
  few_clients:
    'What was done for some clients is not shown from the practice total, because it could be one person’s work. All the time on them can be.',
  tagging:
    'Time finding and chasing was not marked for the whole of every month compared. If it was, say so below.',
  unknown_time: 'Over a quarter of the time has no known task.',
  no_counts: 'Mirror did not yet count return visits in one of these months.',
  people: 'A different number of people were measuring before and after.',
  clients_changed: 'Too much of the time was on clients who were not there throughout.',
  workload: 'The other work on the same clients changed a lot, so the two sides are not alike.',
  overlap: 'Another change you are measuring falls in the same months, for some of these clients.',
};

export const CAVEAT_TEXT: Record<Caveat, string> = {
  people: 'Not everyone was measuring in every month.',
  tagging: 'Finding, chasing and review may not all be marked, so the parts are not exact.',
  fee: 'A fee changed too.',
  season: 'Only one side has a January, when tax returns are due.',
  short: 'Fewer than three months on each side may miss work that comes round each quarter.',
  days: 'The two sides have a different number of working days.',
  volume: 'Mirror does not know how much work came in on each side.',
  rules: 'Mirror has changed how it recognises work since measuring started.',
};

const visits = (n: number) => String(Number(Math.abs(n).toFixed(1)));

/** One side of a result: "8h 00m" or "2.5". */
export function amountText(unit: ImpactResult['unit'], value: number): string {
  return unit === 'visits_per_client' ? visits(value) : minutes(Math.abs(value));
}

const PER: Record<ImpactResult['unit'], string> = {
  ms: 'a month',
  ms_per_client: 'a month for each client',
  visits_per_client: 'return visits a month for each client',
};

/** "25% lower", "33.3% higher" or null from zero. */
export const relativeText = (r: ImpactResult): string | null =>
  r.relative === null
    ? null
    : `${percent(Math.abs(r.relative) / 100)} ${r.relative < 0 ? 'lower' : 'higher'}`;

const AGAINST_TEXT: Record<Against, string> = {
  all: 'all the time on these clients',
  work: 'other work on the same clients',
  unnamed: 'time with no known task or on internal work',
  visits: 'return visits',
};

/** The result in one sentence, from the figures alone. */
export function impactLine(plan: ImpactPlan, r: ImpactResult): string {
  if (r.verdict === 'insufficient') {
    if (r.stops[0] === 'not_yet') return 'Too early to compare.';
    return 'These months cannot be compared fairly.';
  }
  const [was, is] = r.rate ? [r.rate.before, r.rate.after] : [r.before ?? 0, r.after ?? 0];
  // "8h 00m a month before and 6h 00m after".
  const sides = `${amountText(r.unit, was)} ${r.rate ? 'for every hundred' : PER[r.unit]} before and ${amountText(r.unit, is)} after`;
  if (r.verdict === 'unchanged')
    return `${'job' in plan.target && is >= was ? 'No overall reduction' : 'About the same'}: ${sides}.`;
  const size = `${amountText(r.unit, r.change ?? 0)} ${(r.change ?? 0) < 0 ? 'less' : 'more'}`;
  const relative = relativeText(r);
  const line = `${size}${relative ? `, ${relative}` : ''}: ${sides}.`;
  if (r.verdict !== 'mixed') return line;
  const beside = AGAINST_TEXT[r.against ?? 'work'];
  return `Mixed. ${line} But ${beside} went the other way.`;
}
