import {
  type Activity,
  cellsIn,
  couldTurn,
  type Figures,
  labourOf,
  released,
  type Selection,
} from '@mirror/core';
import type { MirrorDB } from './db.ts';
import { clientText, type ExploreState, hoursText, money, START, serviceText } from './explore.ts';
import { figuresIn, type ProfitMonth, rowsIn } from './profit.ts';

/**
 * Up to three things worth a person's attention, worked out from the month's figures. Each states
 * what was recorded, asks something only the person can answer, and leads to the figures behind it.
 * None gives a cause, and none is about a member of staff.
 */

export const DOCUMENTS: Activity[] = ['chasing_documents', 'finding_invoices'];

export type InsightKind =
  | 'staff-cost'
  | 'could-turn'
  | 'check-entries'
  | 'loss'
  | 'over-fee'
  | 'split'
  | 'fees'
  | 'more-time'
  | 'documents'
  | 'less-recorded'
  /** A change the owner measured, with its result. It is not about one month's figures. */
  | 'measured';

export interface Insight {
  /** The same matter keeps its id from month to month. */
  id: string;
  kind: InsightKind;
  title: string;
  /** What is known, sentence by sentence. */
  facts: string[];
  question: string | null;
  /** The figures behind it. */
  slice: ExploreState;
  /** An activity whose halving can be tried out. */
  whatIf: { activity: Activity; label: string } | null;
  /** Used to rank, and to tell whether the matter has changed since it was put away. */
  weight: number;
}

/** A measured change that is ready to look at, in the same form as any other matter. */
export const matterOf = (action: string, decision: string, result: string): Insight => ({
  id: `measured|${action}`,
  kind: 'measured',
  title: `“${decision}” is ready to look at`,
  facts: [result, 'The practice review has the figures behind it.'],
  question: null,
  slice: START,
  whatIf: null,
  // Always the same, so that once put away it stays away.
  weight: 1,
});

/** Hours still count for something before a staff cost is known. */
const NOMINAL_RATE = 2_000;
const MIN_WEIGHT = 2_500;
const HALF_HOUR = 30 * 60_000;
const HOUR = 3_600_000;

const slice = (month: ProfitMonth, where: Selection, more: Partial<ExploreState> = {}) => ({
  ...START,
  scope: month.scope,
  where,
  ...more,
});

const ofActivity = (month: ProfitMonth, where: Selection, activity: Activity) =>
  cellsIn(month.profit, { ...where, activity }).reduce((s, c) => s + c.ms, 0);

const CHASING: Partial<Record<Activity, string>> = {
  chasing_documents: 'chasing documents',
  finding_invoices: 'finding invoices',
  correcting_errors: 'correcting errors',
};

/** The named activity that took the most of a selection's time, when it is enough to mention. */
function stands(month: ProfitMonth, where: Selection): { activity: Activity; ms: number } | null {
  if (month.scope === 'practice') return null;
  const best = (Object.keys(CHASING) as Activity[])
    .map((activity) => ({ activity, ms: ofActivity(month, where, activity) }))
    .sort((a, b) => b.ms - a.ms)[0];
  return best && best.ms >= HALF_HOUR ? best : null;
}

/** Time spent finding and chasing documents, for any client. */
export const documentCells = (month: ProfitMonth) =>
  cellsIn(month.profit, {}).filter((c) => DOCUMENTS.includes(c.activity) && c.client !== null);

/** Everything worth saying about the month, the most useful first. */
export function insightsIn(month: ProfitMonth, before: ProfitMonth | null): Insight[] {
  const out: (Insight & { first: boolean })[] = [];
  const rate = month.profit.input.ratePence;
  const worth = (ms: number) => labourOf(ms, rate ?? NOMINAL_RATE);
  const add = (i: Omit<Insight, 'whatIf'> & { whatIf?: Insight['whatIf'] }, first = false) =>
    out.push({ whatIf: null, ...i, first });
  const total = figuresIn(month, {});
  if (!total) return [];
  const clients = rowsIn(month, 'client', {}).filter((r) => r.key !== null);
  const feeMs = clients.reduce((s, r) => s + (r.figures.feePence === null ? 0 : r.figures.ms), 0);

  if (rate === null && feeMs >= HOUR) {
    add(
      {
        id: 'staff-cost',
        kind: 'staff-cost',
        title: 'Mirror can’t say what your work costs yet',
        facts: [
          `${hoursText(feeMs)} went on clients whose fee you have given.`,
          'With the cost of an hour of staff time, Mirror can set that against the fees.',
        ],
        question: 'What does an hour of staff time cost you, roughly?',
        slice: slice(month, {}, { view: 'practice', measure: 'labour' }),
        weight: worth(feeMs),
      },
      true,
    );
  }

  /** What opens a client's figures: the practice total says nothing of what was done for one. */
  const inside = month.scope === 'practice' ? 'client' : 'activity';

  /** A selection that made a loss last time too says more than one that did so once. */
  const again = (where: Selection) =>
    before !== null && (figuresIn(before, where)?.contributionPence ?? 0) < 0 ? 1.25 : 1;

  for (const c of clients) {
    const client = c.key as string;
    const name = clientText(month, client);
    const terms = month.profit.input.clients.find((t) => t.client === client);
    const services = rowsIn(month, 'service', { client }).filter((r) => r.key !== null);
    const parts: { where: Selection; what: string; f: Figures }[] = [
      { where: { client }, what: name, f: c.figures },
      ...services.map((s) => ({
        where: { client, service: s.key },
        what: `${name}’s ${serviceText(month, s.key).toLowerCase()}`,
        f: s.figures,
      })),
    ];

    const turning = parts.filter((p) => couldTurn(p.f)).at(-1);
    if (turning && turning.f.contributionPence !== null && turning.f.lowPence !== null) {
      const { f } = turning;
      add(
        {
          id: `could-turn|${client}|${turning.where.service ?? ''}`,
          kind: 'could-turn',
          title: `${turning.what} could be a loss`,
          facts: [
            `It contributed ${money(f.contributionPence as number)} on the time placed with it.`,
            `${hoursText(f.openMs)} more may belong to it. If all of it does, that becomes ${money(f.lowPence as number)}.`,
          ],
          question: 'Where does that time belong?',
          slice: slice(month, turning.where, {
            view: month.scope === 'practice' ? 'client' : 'service',
          }),
          weight: worth(f.openMs),
        },
        true,
      );
    }

    const losing = services
      .filter((s) => (s.figures.contributionPence ?? 0) < 0)
      .sort((a, b) => (a.figures.contributionPence ?? 0) - (b.figures.contributionPence ?? 0))[0];
    const whole = c.figures;
    if (losing || (whole.contributionPence ?? 0) < 0) {
      const where: Selection = losing ? { client, service: losing.key } : { client };
      const f = losing ? losing.figures : whole;
      const what = losing ? serviceText(month, losing.key).toLowerCase() : null;
      const activity = stands(month, where);
      const lost = -(f.contributionPence as number);
      add({
        id: `loss|${client}|${losing?.key ?? ''}`,
        kind: 'loss',
        title: what
          ? `${name}’s ${what} cost ${money(lost)} more than its fee`
          : `${name} cost ${money(lost)} more than its fee`,
        facts: [
          ...(what && whole.contributionPence !== null
            ? [`${name} contributed ${money(whole.contributionPence)} overall.`]
            : []),
          what
            ? `Its ${what} cost ${money(f.labourPence as number)} against ${money(f.feePence as number)} of the package fee.`
            : `The work cost ${money(f.labourPence as number)} against a fee of ${money(f.feePence as number)}.`,
          ...(activity
            ? [
                `${hoursText(activity.ms)} went on ${CHASING[activity.activity]}, costing ${money(worth(activity.ms))} in labour.`,
              ]
            : []),
          ...(terms?.assumed ? ['The fee is the one you gave later, taken to be the same.'] : []),
        ],
        question: activity
          ? `Were those hours typical for ${name}?`
          : `Is ${hoursText(f.ms)} typical for ${name}?`,
        slice: slice(month, where, { view: inside, measure: 'labour' }),
        whatIf: activity
          ? { activity: activity.activity, label: CHASING[activity.activity] as string }
          : null,
        weight: Math.round(lost * again(where)),
      });
    } else if (terms && !terms.whole && whole.labourPence !== null && terms.usedPence !== null) {
      // The rest of the work can only add to the cost, so this much is certain.
      const over = whole.labourPence - terms.usedPence;
      if (over > 0)
        add({
          id: `over-fee|${client}`,
          kind: 'over-fee',
          title: `${name} has already cost more than its fee`,
          facts: [
            `The time here cost ${money(whole.labourPence)}. The fee is ${money(terms.usedPence)}${month.partial ? ' for the days so far' : ''}.`,
            'Anyone else’s work on it would add to that.',
          ],
          question: `Is ${hoursText(whole.ms)} typical for ${name}?`,
          slice: slice(month, { client }, { view: inside, measure: 'labour' }),
          weight: over,
        });
    }

    // Without a split a service can still be shown to need most of the fee.
    const undivided = services
      .filter((s) => s.figures.gaps.some((g) => g.reason === 'split'))
      .sort((a, b) => (b.figures.labourPence ?? 0) - (a.figures.labourPence ?? 0));
    const needs = undivided[0]?.figures.labourPence ?? 0;
    if (undivided.length > 1 && terms?.usedPence && needs * 2 > terms.usedPence) {
      const what = serviceText(month, undivided[0]?.key ?? null).toLowerCase();
      add({
        id: `split|${client}`,
        kind: 'split',
        title: `${name}’s ${what} needs ${money(needs)} of the ${money(terms.usedPence)} fee`,
        facts: [
          `That is what the time on it cost.${terms.parts === null ? ' The fee is not split between services, so what each one makes is not known.' : ''}`,
        ],
        question: `How much of the fee is for ${what}?`,
        slice: slice(month, { client }, { view: 'service' }),
        weight: Math.round(needs / 2),
      });
    }

    const then = before && figuresIn(before, { client });
    const extra = c.figures.ms - (then?.ms ?? 0);
    if (then && then.ms >= HOUR && extra >= 2 * HOUR && c.figures.ms >= then.ms * 1.5) {
      const thin = lessRecorded(before, month);
      add({
        id: `more-time|${client}`,
        kind: 'more-time',
        title: `${name} took ${hoursText(extra)} more than ${before.title}`,
        facts: [
          `${hoursText(c.figures.ms)} against ${hoursText(then.ms)}${month.partial ? ' in the same days' : ''}.${rate === null ? '' : ` The difference cost ${money(worth(extra))} in labour.`}`,
          ...(thin
            ? [
                `Mirror was measuring on fewer days in ${before.title}, which may explain some of it.`,
              ]
            : []),
        ],
        question: 'Was this extra work, or work that comes round at this time?',
        slice: slice(month, { client }, { view: inside, measure: 'hours' }),
        weight: Math.round(worth(extra) * (thin ? 0.4 : 0.8)),
      });
    }
  }

  const noFee = clients.filter((c) => c.figures.feePence === null);
  const noFeeMs = noFee.reduce((s, c) => s + c.figures.ms, 0);
  const [biggest] = [...noFee].sort((a, b) => b.figures.ms - a.figures.ms);
  if (biggest && noFeeMs >= 2 * HOUR) {
    add({
      id: 'fees',
      kind: 'fees',
      title: `${noFee.length} client${noFee.length === 1 ? ' has' : 's have'} no fee`,
      facts: [
        `${hoursText(noFeeMs)} went on ${noFee.length === 1 ? 'it' : 'them'}, the most on ${clientText(month, biggest.key)}.`,
        'Until there is a fee, Mirror can show the time and nothing about profit.',
      ],
      question: `What does ${clientText(month, biggest.key)} pay a month?`,
      slice: slice(month, {}, { measure: 'hours' }),
      weight: Math.round(worth(noFeeMs) * 0.6),
    });
  }

  if (month.scope === 'device') {
    const chased = documentCells(month);
    const ms = chased.reduce((s, c) => s + c.ms, 0);
    const over = new Set(chased.map((c) => c.client)).size;
    if (over > 1 && ms >= 2 * HOUR)
      add({
        id: 'documents',
        kind: 'documents',
        title: `${hoursText(ms)} went on getting documents`,
        facts: [
          `Finding and chasing them, for ${over} clients.${rate === null ? '' : ` That cost ${money(worth(ms))} in labour.`}`,
        ],
        question: 'Is it the same few documents each time?',
        slice: slice(month, {}, { view: 'activity', measure: 'hours' }),
        weight: Math.round(worth(ms) * 0.7),
      });

    const twice = month.issues.filter((i) => i.kind === 'twice');
    const long = month.issues.filter((i) => i.kind === 'long-day');
    const doubled = twice.reduce((s, i) => s + i.ms * (i.ids.length - 1), 0);
    if (doubled > 0)
      add(
        {
          id: 'check-entries|twice',
          kind: 'check-entries',
          title: `${hoursText(doubled)} may be entered twice`,
          facts: [
            `${twice.length === 1 ? 'One entry' : `${twice.length} entries`} for work away from the browser ${twice.length === 1 ? 'matches' : 'match'} another for the same day, client and activity.`,
            rate === null
              ? 'If so, the hours here are too high.'
              : `Counted once, labour would be ${money(worth(doubled))} lower.`,
          ],
          question: 'Did both happen?',
          slice: slice(month, {}, { view: 'activity', measure: 'hours' }),
          weight: Math.max(MIN_WEIGHT, worth(doubled)),
        },
        doubled >= HALF_HOUR,
      );
    if (long.length > 0)
      add({
        id: 'check-entries|long',
        kind: 'check-entries',
        title: `${long.length === 1 ? 'One day has' : `${long.length} days have`} more than 16 hours`,
        facts: ['Something may be entered on the wrong day, or for too long.'],
        question: 'Do those entries look right?',
        slice: slice(month, {}, { view: 'activity', measure: 'hours' }),
        weight: MIN_WEIGHT * 2,
      });
    if (lessRecorded(month, before) && month.evidence && before?.evidence)
      add({
        id: 'less-recorded',
        kind: 'less-recorded',
        title: 'Fewer days were measured than the month before',
        facts: [
          `${month.evidence.daysRecorded} of ${month.evidence.workingDays} working days, against ${before.evidence.daysRecorded} of ${before.evidence.workingDays}.`,
          'Lower hours here may mean less was measured, not less work.',
        ],
        question: null,
        slice: slice(month, {}, { view: 'practice', measure: 'hours' }),
        weight: MIN_WEIGHT * 2,
      });
  }

  return out
    .filter((i) => i.first || i.weight >= MIN_WEIGHT)
    .sort((a, b) => Number(b.first) - Number(a.first) || b.weight - a.weight)
    .map(({ first: _, ...i }) => i);
}

/** `a` had noticeably fewer of its working days measured than `b`. */
export function lessRecorded(a: ProfitMonth | null, b: ProfitMonth | null): boolean {
  const share = (m: ProfitMonth | null) =>
    m?.evidence && m.evidence.workingDays >= 3
      ? m.evidence.daysRecorded / m.evidence.workingDays
      : null;
  const [x, y] = [share(a), share(b)];
  return x !== null && y !== null && y - x >= 0.25;
}

/** What an insight's halved activity would free, in words. */
export function whatIfText(month: ProfitMonth, i: Insight, share = 0.5): string[] {
  if (!i.whatIf) return [];
  const r = released(month.profit, i.slice.where, [i.whatIf.activity], share);
  const out = [
    `If ${i.whatIf.label} had taken ${share === 0.5 ? 'half as long' : `${Math.round(share * 100)}% of the time`}, ${hoursText(r.ms)} would be free${r.worthPence === null ? '' : `, worth ${money(r.worthPence)} at your staff cost`}.`,
  ];
  if (r.beforePence !== null && r.afterPence !== null)
    out.push(
      r.beforePence < 0 && r.afterPence < 0
        ? `With the fee split as it is, the shortfall would fall from ${money(-r.beforePence)} to ${money(-r.afterPence)}.`
        : `With the fee split as it is, the contribution would go from ${money(r.beforePence)} to ${money(r.afterPence)}.`,
    );
  out.push('That is time for other work. Whether pay would be any lower is not known.');
  return out;
}

export const MAX_INSIGHTS = 3;
const SNOOZE_MS = 7 * 24 * HOUR;

/** Matters put away: until when, or for good, and how large they were. */
export type PutAway = Record<string, { until: number | null; weight: number }>;

export async function putAway(db: MirrorDB): Promise<PutAway> {
  return ((await db.get('meta', 'putAway')) as PutAway | undefined) ?? {};
}

export async function savePutAway(db: MirrorDB, state: PutAway): Promise<void> {
  await db.put('meta', state, 'putAway');
}

export function put(state: PutAway, i: Insight, now: number, forGood: boolean): PutAway {
  return { ...state, [i.id]: { until: forGood ? null : now + SNOOZE_MS, weight: i.weight } };
}

/** Those not put away, or put away and since grown by a quarter or more. */
export function notPutAway(all: readonly Insight[], state: PutAway, now: number): Insight[] {
  return all.filter((i) => {
    const s = state[i.id];
    if (!s) return true;
    if (s.until !== null && now >= s.until) return true;
    return i.weight >= s.weight * 1.25 && i.weight - s.weight >= MIN_WEIGHT;
  });
}

/** Those to show. */
export const toShow = (all: readonly Insight[], state: PutAway, now: number): Insight[] =>
  notPutAway(all, state, now).slice(0, MAX_INSIGHTS);
