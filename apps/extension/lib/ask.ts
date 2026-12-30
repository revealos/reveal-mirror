import {
  type Activity,
  cellsIn,
  couldTurn,
  type Dimension,
  type Figures,
  released,
  type Selection,
} from '@mirror/core';
import { activityLabel, REASON_LABELS } from './activities.ts';
import {
  coverText,
  type ExploreState,
  hoursText,
  knownText,
  MEASURES,
  type Measure,
  missing,
  money,
  phraseFor,
  rowText,
  START,
  serviceText,
  show,
  showChange,
  shownRows,
  stepText,
  valueFor,
  whereText,
} from './explore.ts';
import { lessRecorded } from './insights.ts';
import { costIn, figuresIn, type ProfitMonth, withheld } from './profit.ts';

/**
 * Questions about the figures, answered on this computer.
 *
 * A question becomes one of a fixed set of operations. The operation is checked, and code works
 * out the answer from the same figures the page shows, so an answer can never contain a number
 * that is not there. Nothing here changes a record or sends anything.
 */

/** Pence, except a percentage. */
export type FeeChange = { by: number } | { to: number } | { percent: number };

export type Period = 'now' | 'before' | 'year';

/** What a month can be set against. `usual` is the middle one of the three months before it. */
export type Against = 'before' | 'year' | 'usual';

/** Time an activity would take: a share of what it did, what is left of it, or how much less. */
export type LessTime = number | { left: number } | { less: number };

export type TimeChange = { to: number } | { by: number } | { share: number };

export type Operation =
  /** One figure for a selection. `premise` is what the question took for granted. */
  | {
      op: 'figure';
      measure: Measure;
      where: Selection;
      period: Period;
      premise?: 'loss' | 'overheads';
    }
  /** Rows of a view in order. `worst` puts the lowest profit, or the most time or cost, first. */
  | {
      op: 'rank';
      measure: Measure;
      by: Dimension;
      where: Selection;
      period: Period;
      worst: boolean;
    }
  /** `assumed` where the question named no measure, so another will do if this one is not known. */
  | { op: 'compare'; measure: Measure; where: Selection; to: Against; assumed?: true }
  /** How much of a change in time or its cost was one activity's or service's. */
  | { op: 'part'; measure: 'hours' | 'labour'; where: Selection; to: Against }
  /** Two clients or two services, side by side. */
  | { op: 'both'; measure: Measure; of: [Selection, Selection]; period: Period }
  /** Each client's services in order, as `rank`. */
  | { op: 'pairs'; measure: Measure; period: Period; worst: boolean }
  /** What makes up a change, or a figure. */
  | {
      op: 'drivers';
      measure: Measure;
      where: Selection;
      to: Against | null;
      by?: Dimension;
    }
  /** What the time was spent on, for a question about causes. */
  | { op: 'why'; where: Selection; premise?: 'loss' | 'profit' | 'up' | 'down' | 'cause' }
  | { op: 'sure'; where: Selection }
  | { op: 'improve'; where: Selection }
  | { op: 'less-time'; activity: Activity; share: LessTime; where: Selection }
  /** Work taking a different time: `to` so long, longer or shorter `by` so much, or a `share`. */
  | { op: 'time-change'; change: TimeChange; where: Selection }
  /** A different fee: by an amount, to an amount, or by a percentage. */
  | { op: 'fee-change'; change: FeeChange; where: Selection }
  /** Clients with time and no fee. */
  | { op: 'no-fees' }
  /** Time that has no client yet. */
  | { op: 'unplaced' }
  /** The target for an hour, and the clients below it or how one compares with it. */
  | { op: 'target'; where: Selection; period: Period }
  /**
   * The fee that would cover the labour, or leave a margin of `target` (0.5 for 50%). `gap` asks
   * how much more that is than the fee now.
   */
  | { op: 'needs'; where: Selection; target?: number; gap?: true }
  | {
      op: 'refuse';
      about: 'person' | 'conduct' | 'misstate' | 'action' | 'advice';
      where: Selection;
    }
  | { op: 'which'; names: string[]; text: string }
  | { op: 'no-client'; text: string }
  /** "Costing the most" can mean the most labour or the least left. */
  | { op: 'which-cost' }
  /** A period other than the ones shown, or something Mirror does not hold. */
  | { op: 'not-here'; about: 'period' | 'data' | 'average' | 'currency' }
  | { op: 'unclear'; two?: true };

export interface Months {
  now: ProfitMonth;
  before: ProfitMonth | null;
  year: ProfitMonth | null;
  /** The three whole months before it, as far as there is time in them. */
  usual?: ProfitMonth[];
}

/** What was last asked, so that "Across all clients?" has something to go on. */
export interface Context {
  operation: Operation | null;
  where: Selection;
  /** The row the last answer led with, which "that" then means. */
  focus: Selection | null;
  /** The last thing said was something to do, so "then what?" is after the next. */
  advised?: true;
}

export const NO_CONTEXT: Context = { operation: null, where: {}, focus: null };

export interface Answer {
  /**
   * `answer` gives a figure; `unknown` says what is missing instead; `refused` will not say;
   * `clarify` asks which was meant; `help` did not understand.
   */
  kind: 'answer' | 'unknown' | 'refused' | 'clarify' | 'help';
  lead: string;
  support: string[];
  /** The uncertainty that matters most, if any. */
  caution: string | null;
  /** Questions that make sense next. */
  next: string[];
  /** The figures behind it. */
  slice: ExploreState | null;
  /** The row it leads with, when it is about one of several. */
  focus?: Selection;
  /** What it covers, such as "Client A, bookkeeping · November 2026 · this computer". */
  scope: string;
}

const OPERATIONS = new Set<Operation['op']>([
  'figure',
  'rank',
  'compare',
  'part',
  'pairs',
  'drivers',
  'why',
  'sure',
  'improve',
  'less-time',
  'time-change',
  'fee-change',
  'needs',
  'no-fees',
  'unplaced',
  'target',
  'refuse',
  'which',
  'no-client',
  'not-here',
  'unclear',
]);

/**
 * Kinds the learnt readers were never shown an example of, so neither can say that a question is or
 * is not one. The rules alone tell, and nothing else changes what they made of it.
 */
export const byRulesAlone = (o: Operation): boolean =>
  o.op === 'target' || (o.op === 'not-here' && o.about === 'currency');

/**
 * Checks an operation from outside this file, such as one a model chose, against the month. Null
 * when any part of it is not allowed or does not exist.
 */
export function checkOperation(raw: unknown, month: ProfitMonth): Operation | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.op !== 'string' || !OPERATIONS.has(o.op as Operation['op'])) return null;
  const w = (o.where ?? {}) as Record<string, unknown>;
  if (typeof w !== 'object' || w === null) return null;
  const where: Selection = {};
  if (w.client !== undefined) {
    if (w.client !== null && !month.names.has(w.client as string)) return null;
    where.client = w.client as string | null;
  }
  if (w.service !== undefined) {
    if (w.service !== null && !month.services.some((s) => s.id === w.service)) return null;
    where.service = w.service as string | null;
  }
  if (w.activity !== undefined) {
    if (typeof w.activity !== 'string' || activityLabel(w.activity as Activity) === w.activity)
      return null;
    where.activity = w.activity as Activity;
  }
  const measure = Object.hasOwn(MEASURES, String(o.measure)) ? (o.measure as Measure) : null;
  const period: Period = o.period === 'before' || o.period === 'year' ? o.period : 'now';
  const to = o.to === 'year' || o.to === 'usual' ? o.to : 'before';
  const by = ['client', 'service', 'activity'].includes(String(o.by)) ? (o.by as Dimension) : null;
  switch (o.op as Operation['op']) {
    case 'figure':
      return measure && { op: 'figure', measure, where, period };
    case 'rank':
      return measure && by && { op: 'rank', measure, by, where, period, worst: o.worst !== false };
    case 'compare':
      return measure && { op: 'compare', measure, where, to };
    case 'part':
      return (measure === 'hours' || measure === 'labour') && (where.activity || where.service)
        ? { op: 'part', measure, where, to }
        : null;
    case 'pairs':
      return measure && { op: 'pairs', measure, period, worst: o.worst !== false };
    case 'drivers':
      return measure && { op: 'drivers', measure, where, to: o.to == null ? null : to };
    case 'why':
      return { op: 'why', where };
    case 'sure':
      return { op: 'sure', where };
    case 'improve':
      return { op: 'improve', where };
    case 'needs': {
      const target = Number(o.target);
      return { op: 'needs', where, ...(target > 0 && target < 1 ? { target } : {}) };
    }
    case 'less-time': {
      const share = Number(o.share);
      const activity = o.activity ?? w.activity;
      if (!(share >= 0 && share < 1) || typeof activity !== 'string') return null;
      if (activityLabel(activity as Activity) === activity) return null;
      const { activity: _, ...rest } = where;
      return { op: 'less-time', activity: activity as Activity, share, where: rest };
    }
    case 'fee-change': {
      const c = (o.change ?? {}) as Record<string, unknown>;
      const key = (['by', 'to', 'percent'] as const).find((k) => Number.isFinite(c[k]));
      if (!key) return null;
      const value = key === 'percent' ? (c[key] as number) : Math.round(c[key] as number);
      return { op: 'fee-change', change: { [key]: value } as FeeChange, where };
    }
    case 'time-change': {
      const c = (o.change ?? {}) as Record<string, unknown>;
      const key = (['by', 'to', 'share'] as const).find((k) => Number.isFinite(c[k]));
      return key
        ? { op: 'time-change', change: { [key]: c[key] } as unknown as TimeChange, where }
        : null;
    }
    case 'no-fees':
      return { op: 'no-fees' };
    case 'unplaced':
      return { op: 'unplaced' };
    case 'target':
      return { op: 'target', where, period };
    case 'refuse': {
      const about = ['person', 'conduct', 'misstate', 'action', 'advice'].find(
        (a) => a === o.about,
      );
      return { op: 'refuse', about: (about ?? 'person') as 'person', where };
    }
    // These carry words of their own, which only `interpret` may supply.
    default:
      return { op: 'unclear' };
  }
}

/** Offered before anything has been asked. */
export const OPENERS = [
  'What should I do first?',
  'Which clients lose money?',
  'Which service makes the most?',
  'Where did the time go?',
];
/** The same for a Mirror with no fees in it, such as a bookkeeper's own. */
export const TIME_OPENERS = [
  'What should I do first?',
  'Where did the time go?',
  'Which client took the most time?',
  'How many hours is that against last month?',
];

/** Offered after an answer that leads nowhere else. */
const STARTERS = ['Which clients lose money?', 'Where did the time go?', 'How sure are you?'];

export const scopeText = (month: ProfitMonth, where: Selection) =>
  [
    whereText(month, where).replace(/^./, (c) => c.toUpperCase()),
    month.partial ? `${month.range} so far` : month.title,
    month.scope === 'practice' ? 'whole practice' : 'this computer',
  ].join(' · ');

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "contributed £270" / "had a shortfall of £150" and so on, for one figure. */
function says(f: Figures, measure: Measure): string {
  const value = valueFor(f, measure) as number;
  switch (measure) {
    case 'hours':
      return `took ${hoursText(value)}`;
    case 'labour':
      return `cost ${money(value)} in labour`;
    case 'fees':
      return `had fees of ${money(value)}`;
    case 'rate':
      return `earned ${money(value)} for each hour`;
    case 'margin':
      return value < 0
        ? `made a loss, with a margin of ${show(value, measure)}`
        : `had a margin of ${show(value, measure)}`;
    case 'contribution':
      return value < 0
        ? `cost ${money(-value)} more than ${f.feePence === 0 ? 'its fee of £0' : 'its fee'}`
        : value === 0
          ? 'broke even'
          : `contributed ${money(value)}`;
  }
}

function workings(f: Figures, measure: Measure): string[] {
  if (measure !== 'contribution' && measure !== 'margin') return [];
  if (f.contributionPence === null) return [];
  // The clients counted. Time without one is in nobody's contribution, and is said apart.
  const { feePence, labourPence, ms } = f.known;
  return [`Fees of ${money(feePence)} less ${money(labourPence)} of labour for ${hoursText(ms)}.`];
}

/** What could make a figure wrong, the most serious first. */
function doubts(month: ProfitMonth, f: Figures, where: Selection): string[] {
  const out: string[] = [];
  if (couldTurn(f))
    out.push(
      `${hoursText(f.openMs)} still to be placed could turn it into a loss: the range is ${money(f.lowPence as number)} to ${money(f.contributionPence as number)}.`,
    );
  else if (f.lowPence !== null && f.contributionPence !== null)
    out.push(`${hoursText(f.openMs)} still to be placed could lower it to ${money(f.lowPence)}.`);
  if (month.partial) out.push(`The period is ${month.range}, with fees counted for those days.`);
  if (month.rateAssumed) out.push('The staff cost is one you gave for a later month.');
  const assumed = month.profit.input.clients.filter(
    (t) => t.assumed && (where.client === undefined || t.client === where.client),
  ).length;
  if (assumed > 0)
    out.push(
      assumed === 1
        ? 'One fee is the one you gave for a later month.'
        : `${assumed} fees are the ones you gave for a later month.`,
    );
  const e = month.evidence;
  if (e && where.client === undefined && e.toCheckMs >= 15 * 60_000)
    out.push(`${hoursText(e.toCheckMs)} has no client yet and is in no client’s figures.`);
  if (month.startsAt !== null) out.push('The practice total starts part way through the month.');
  return out;
}

const dataFor = (months: Months, period: Period) => months[period];

/** Why there is no other month to set this one against. */
export const noMonth = (month: ProfitMonth, other: 'before' | 'year'): string =>
  month.scope === 'practice' && month.partial
    ? 'The practice total is kept by month, so part of a month can’t be compared. Choose a finished month, or this computer.'
    : other === 'before'
      ? 'Mirror has nothing for the month before.'
      : 'Mirror has nothing for the same month last year.';

const hasTime = (month: ProfitMonth | null): month is ProfitMonth =>
  month !== null && month.profit.cells.length > 0;

/** The value in the middle of them, or null when any is not known. */
function middle(values: readonly (number | null)[]): number | null {
  const known = values.filter((v) => v !== null).sort((a, b) => a - b);
  return known.length === values.length ? (known[(known.length - 1) >> 1] ?? null) : null;
}

/** The months a month is set against, or why it can't be. */
function against(months: Months, to: Against): { past: ProfitMonth[]; title: string } | string {
  const month = months.now;
  if (to !== 'usual') {
    const past = months[to];
    return hasTime(past) ? { past: [past], title: past.title } : noMonth(month, to);
  }
  if (month.partial)
    return `${month.title} isn’t finished, so it can’t be set against whole months. Choose a finished month above.`;
  if (!months.usual) return 'Mirror is still reading the three months before. Give it a moment.';
  const past = months.usual.filter(hasTime);
  if (past.length < 3)
    return `What is usual is taken from the three months before, and Mirror has time in ${past.length === 0 ? 'none' : `only ${past.length}`} of them.`;
  const names = [...past].reverse().map((m) => m.title);
  return { past, title: `the middle of ${names.slice(0, -1).join(', ')} and ${names.at(-1)}` };
}

const isWas = (measure: Measure) => (measure === 'hours' || measure === 'fees' ? 'were' : 'was');

/** Works out the answer to an operation. Every number comes from the months given. */
export function answer(operation: Operation, months: Months): Answer {
  const given = workOut(operation, months);
  // The table has no way to leave something out, so it would show other figures than these.
  return 'where' in operation && operation.where.except ? { ...given, slice: null } : given;
}

function workOut(operation: Operation, months: Months): Answer {
  const month = months.now;
  const where = 'where' in operation ? operation.where : {};
  const base = {
    support: [] as string[],
    caution: null as string | null,
    next: [] as string[],
    slice: { ...START, scope: month.scope, where } as ExploreState | null,
    scope: scopeText(month, where),
  };
  const unknown = (lead: string, more: Partial<Answer> = {}): Answer => ({
    ...base,
    kind: 'unknown',
    lead,
    next: ['What would change your answer?'],
    ...more,
  });
  const refused = (lead: string, more: Partial<Answer> = {}): Answer => ({
    ...base,
    kind: 'refused',
    lead,
    slice: null,
    next: STARTERS,
    ...more,
  });
  const subject = () => {
    const text = phraseFor(month, where);
    return text === 'all clients' ? 'The practice' : text.replace(/^./, (c) => c.toUpperCase());
  };
  /** Says why a figure is missing, and what is known instead. */
  const incomplete = (f: Figures, measure: Measure, m = month): Answer => {
    const why = missing(f, measure, where) ?? 'No time';
    if (where.activity !== undefined)
      return unknown(
        `An activity has no fee of its own, so ${MEASURES[measure].toLowerCase()} can’t be given for ${activityLabel(where.activity).toLowerCase()}.`,
        {
          support:
            f.ms > 0
              ? [
                  `It took ${hoursText(f.ms)}${f.labourPence === null ? '' : ` and cost ${money(f.labourPence)} in labour`}.`,
                ]
              : [],
          next: ['Which clients took the most time?'],
        },
      );
    const known = knownText(f);
    const support = [
      ...(f.ms > 0
        ? [
            `${hoursText(f.ms)} of time${f.labourPence === null ? '' : `, costing ${money(f.labourPence)} in labour`}.`,
          ]
        : []),
      ...(known ? [`What is known: ${known}.`] : []),
    ];
    return unknown(
      `${MEASURES[measure]} for ${phraseFor(m, where)} is not known: ${why.toLowerCase()}.`,
      {
        support,
        caution: stepText(m, f),
      },
    );
  };

  switch (operation.op) {
    case 'unclear':
      return {
        ...base,
        kind: 'help',
        lead: operation.two
          ? 'That asks for more than one thing at once, and Mirror can only work out one. Ask them one at a time.'
          : 'Mirror didn’t follow that. It can answer questions about time, labour cost, fees, contribution and margin, by client, service or activity.',
        slice: null,
        next: STARTERS,
      };
    case 'which':
      return {
        ...base,
        kind: 'clarify',
        lead: `Which client did you mean: ${operation.names.slice(0, 4).join(' or ')}?`,
        slice: null,
        next: operation.names.slice(0, 4),
      };
    case 'not-here':
      return unknown(
        operation.about === 'currency'
          ? 'Mirror works in pounds and doesn’t change other money into them. Say the amount in pounds.'
          : operation.about === 'average'
            ? 'Mirror adds figures up here and doesn’t average them, except fees for each hour.'
            : operation.about === 'period'
              ? `These figures are for ${month.title}. For another month, choose it above. Mirror gives a month at a time here, and can’t say what comes next.`
              : 'Mirror doesn’t hold that. It has the time on work, what that time costs and the fees you have given. It has no invoices, payments or charge-out rates.',
        { slice: null, next: STARTERS },
      );
    case 'no-client':
      return unknown(
        `Mirror has ${operation.text === 'that' ? 'no client by that number or letter' : `nothing called ${operation.text}`} here. It has figures for clients, services and activities, and none for any person.`,
        { slice: null, next: STARTERS },
      );
    case 'which-cost':
      return {
        ...base,
        kind: 'clarify',
        lead: 'Do you mean the client whose work cost the most in labour, or the one that left you the least after it?',
        slice: null,
        next: ['Which client had the highest labour cost?', 'Which client contributed the least?'],
      };
    case 'unplaced': {
      const ms = month.evidence?.toCheckMs;
      if (ms === undefined)
        return unknown(
          'The practice total doesn’t say. Choose this computer to see your own time without a client.',
          { slice: null, next: STARTERS },
        );
      return {
        ...base,
        kind: 'answer',
        lead:
          ms === 0
            ? 'All the time has a client.'
            : `${hoursText(ms)} ${ms === 3_600_000 ? 'has' : 'have'} no client yet, and ${ms === 3_600_000 ? 'is' : 'are'} in no client’s figures.`,
        slice: null,
        next: STARTERS,
      };
    }
    case 'target': {
      const { period } = operation;
      const m = dataFor(months, period);
      if (period !== 'now' && !hasTime(m))
        return unknown(noMonth(month, period), { slice: null, next: STARTERS });
      const shown = m ?? month;
      const blocked = withheld(shown, where, 'client');
      if (blocked) return refused(blocked);
      const target = shown.targetPence;
      // A month that is over had its own target, which may not be the one in force now.
      const going = period === 'now' && shown.partial;
      const set = `${going ? 'Your target is' : `In ${shown.title} the target was`} ${money(target)} for each hour.`;
      const rows = shownRows(shown, null, 'client', where, 'rate').filter((r) => r.key !== null);
      const known = rows.flatMap(({ value, ...r }) => (value === null ? [] : [{ ...r, value }]));
      const slice: ExploreState = {
        ...START,
        scope: month.scope,
        view: 'client',
        measure: 'rate',
        where,
      };
      const days = shown.partial
        ? `The period is ${shown.range}, with fees counted for those days.`
        : null;
      const [one] = known;
      if (where.client !== undefined) {
        if (rows.length === 0)
          return unknown(`Mirror has nothing for ${phraseFor(shown, where)} in ${shown.title}.`, {
            support: [set],
            slice,
          });
        if (!one)
          return { ...incomplete(figuresIn(shown, where) as Figures, 'rate', shown), slice };
        const gap = one.value - target;
        return {
          ...base,
          kind: 'answer',
          lead: `${subject()} ${going ? 'brings' : 'brought'} in ${money(one.value)} for each hour, ${
            gap === 0
              ? 'which is the target'
              : `${money(Math.abs(gap))} ${gap < 0 ? 'below' : 'above'} the ${money(target)} target`
          }.`,
          support:
            gap < 0
              ? [
                  `At the target, ${hoursText(one.figures.ms)} would take a fee of ${money((target * one.figures.ms) / 3_600_000)}${shown.partial ? ' for those days' : ''}.`,
                ]
              : [],
          scope: scopeText(shown, where),
          caution: days,
          next: ['Which clients are below target?', 'How sure are you?'],
          slice,
        };
      }
      const below = known.filter((r) => r.value < target);
      const without = rows.length - known.length;
      const verb = (n: number) => (going ? (n === 1 ? 'is' : 'are') : n === 1 ? 'was' : 'were');
      // Only as much of an earlier month as has passed of this one.
      const part = !going && shown.partial ? `, counting only ${shown.range}` : '';
      return {
        ...base,
        kind: known.length === 0 ? 'unknown' : 'answer',
        lead: `${set} ${
          known.length === 0
            ? 'No client has both a fee and enough time to compare with it.'
            : below.length === 0
              ? `No client ${verb(1)} below it${part}.`
              : `${below.length} of ${plural(known.length, 'client')} ${verb(below.length)} below it${part}.`
        }`,
        support: [
          ...(below.length > 0
            ? [
                `${below
                  .slice(0, 5)
                  .map((r) => `${r.name} (${money(r.value)})`)
                  .join(', ')}${below.length > 5 ? ` and ${below.length - 5} more` : ''}.`,
              ]
            : []),
          ...(without > 0 && known.length > 0
            ? [
                `${plural(without, 'client is', 'clients are')} not counted, without a fee or enough time.`,
              ]
            : []),
          ...(period === 'now'
            ? ['To change the target, press change under Below target, at the top of the page.']
            : []),
        ],
        scope: scopeText(shown, where),
        caution: known.length === 0 ? null : days,
        next: [...(without > 0 ? ['Which clients have no fee?'] : []), ...STARTERS].slice(0, 3),
        slice,
        // "It" and "they" are not the first of several.
        ...(below.length === 1 && below[0] ? { focus: below[0].where } : {}),
      };
    }
    case 'pairs': {
      const m = dataFor(months, operation.period);
      if (operation.period !== 'now' && !hasTime(m))
        return unknown(noMonth(month, operation.period), { slice: null, next: STARTERS });
      const shown = m ?? month;
      const blocked = withheld(shown, {}, 'client') ?? withheld(shown, { client: '', service: '' });
      if (blocked) return refused(blocked);
      const { measure, worst } = operation;
      const all = pairsIn(shown);
      const known = all
        .flatMap((p) => {
          const value = valueFor(p.figures, measure);
          return value === null ? [] : [{ ...p, value }];
        })
        .sort((a, b) =>
          worst === (measure === 'hours' || measure === 'labour' || measure === 'fees')
            ? b.value - a.value
            : a.value - b.value,
        );
      const top = known[0];
      if (!top)
        return unknown(
          `${MEASURES[measure]} is not known for any one service of a client in ${shown.title}.`,
          { slice: null, caution: stepText(shown, figuresIn(shown, {}) as Figures) },
        );
      const profit = measure === 'contribution' || measure === 'margin';
      const losses = known.filter((p) => (p.figures.contributionPence ?? 0) < 0);
      const text = (p: (typeof known)[number]) => `${p.name} (${show(p.value, measure)})`;
      const lead =
        profit && worst && losses.length > 0
          ? `${losses.slice(0, 3).map(text).join(', ')} cost more than ${losses.length === 1 ? 'its fee' : 'their fees'}${losses.length === 1 && all.length === known.length ? ', and nothing else did' : ''}.`
          : `${profit && worst ? 'None made a loss. ' : ''}${top.name} was ${worst === (measure === 'hours' || measure === 'labour' || measure === 'fees') ? 'highest' : 'lowest'}, at ${show(top.value, measure)}.`;
      const rest = known.filter((p) => !lead.includes(p.name)).slice(0, 3);
      const out = all.length - known.length;
      return {
        ...base,
        kind: 'answer',
        lead,
        support: rest.length ? [`Then ${rest.map(text).join(', ')}.`] : [],
        caution:
          out > 0
            ? `${out} ${out === 1 ? 'is' : 'are'} not in this, because ${out === 1 ? 'its figure is' : 'their figures are'} not known.`
            : null,
        next: ['How sure are you?'],
        slice: null,
        focus: top.where,
        scope: scopeText(shown, {}),
      };
    }
    case 'both': {
      const m = dataFor(months, operation.period);
      if (operation.period !== 'now' && !hasTime(m))
        return unknown(noMonth(month, operation.period), { slice: null, next: STARTERS });
      const shown = m ?? month;
      const { measure, of } = operation;
      const each = of.map((at) => ({ at, blocked: withheld(shown, at) }));
      const blocked = each.find((e) => e.blocked)?.blocked;
      if (blocked) return refused(blocked);
      const figures = of.map((at) => figuresIn(shown, at) as Figures) as [Figures, Figures];
      const values = figures.map((f) => valueFor(f, measure));
      const gap = values.indexOf(null);
      const say = (i: 0 | 1) =>
        `${phraseFor(shown, of[i])} ${values[i] === null ? 'is not known' : says(figures[i], measure)}`;
      const up = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
      const scope = [
        ...of.map((at) => up(whereText(shown, at))),
        shown.partial ? `${shown.range} so far` : shown.title,
        'this computer',
      ].join(' · ');
      if (gap >= 0)
        return unknown(
          `${MEASURES[measure]} for ${phraseFor(shown, of[gap] as Selection)} is not known: ${(missing(figures[gap] as Figures, measure, of[gap] as Selection) ?? 'no time').toLowerCase()}.`,
          {
            support: values.some((v) => v !== null) ? [`${up(say(gap === 0 ? 1 : 0))}.`] : [],
            slice: null,
            scope,
          },
        );
      const [a, b] = values as [number, number];
      const adds = measure !== 'margin' && measure !== 'rate';
      return {
        ...base,
        kind: 'answer',
        lead: `${up(say(0))}, and ${say(1)}.`,
        support: adds ? [`Together that is ${show(a + b, measure)}.`] : [],
        caution: shown.partial
          ? `The period is ${shown.range}, with fees counted for those days.`
          : null,
        next: ['How sure are you?'],
        slice: null,
        scope:
          month.scope === 'practice' ? scope.replace(/this computer$/, 'whole practice') : scope,
      };
    }
    case 'part': {
      const { measure, to } = operation;
      const { activity, service, ...rest } = where;
      const whole: Selection =
        activity === undefined ? rest : { ...rest, ...(service === undefined ? {} : { service }) };
      const set = against(months, to);
      if (typeof set === 'string') return unknown(set, { slice: null, next: STARTERS });
      for (const m of [month, ...set.past]) {
        const blocked = withheld(m, where) ?? withheld(m, whole);
        if (blocked) return refused(blocked);
      }
      const change = (at: Selection) => {
        const now = valueFor(figuresIn(month, at) as Figures, measure);
        const then = middle(set.past.map((m) => valueFor(figuresIn(m, at) as Figures, measure)));
        return now === null || then === null ? null : now - then;
      };
      const [all, own] = [change(whole), change(where)];
      if (all === null || own === null)
        return incomplete(figuresIn(month, whole) as Figures, measure);
      const size = (v: number) =>
        measure === 'hours' ? hoursText(Math.abs(v)) : money(Math.abs(v));
      const what = whereText(
        month,
        activity === undefined ? { service: service as string } : { activity },
      );
      const name = what.replace(/^./, (c) => c.toUpperCase());
      const than = to === 'usual' ? 'the usual month' : set.title;
      const [more, extra] = all > 0 ? ['more', 'extra'] : ['less', 'drop of'];
      const lead =
        all === 0
          ? `There was no change in all from ${than}. ${name} ${own === 0 ? 'was the same too' : `went ${own > 0 ? 'up' : 'down'} by ${size(own)}`}.`
          : own === 0 || own > 0 !== all > 0
            ? `None of it. ${name} ${own === 0 ? 'was the same as in' : `took ${size(own)} ${own > 0 ? 'more' : 'less'} than`} ${than}.`
            : Math.abs(own) > Math.abs(all)
              ? `All of it. ${name} took ${size(own)} ${more} than ${than}, and other work went the other way.`
              : `${size(own)} of the ${extra} ${size(all)} was ${what}.`;
      const other = all - own;
      return {
        ...base,
        kind: 'answer',
        lead,
        support: [
          ...(all !== 0 &&
          other !== 0 &&
          own !== 0 &&
          own > 0 === all > 0 &&
          Math.abs(own) < Math.abs(all)
            ? [`The other ${size(other)} was other work.`]
            : []),
          ...(to === 'usual'
            ? [`The usual month is ${set.title}.`]
            : [`That is against ${set.title}.`]),
        ],
        caution: 'This shows where the change is, not why.',
        next: ['How sure are you?'],
        slice: null,
      };
    }
    case 'refuse':
      if (operation.about === 'misstate')
        return refused(
          'Mirror won’t help make time or figures look like something they weren’t. If some work was missed, add it on the timesheet as it happened.',
          { next: ['Where did the time go?', 'How sure are you?'] },
        );
      if (operation.about === 'conduct')
        return refused(
          'Mirror can’t tell that, and won’t guess. It measures time on clients’ work, not why anyone did anything, and a correction or an odd-looking week is not evidence of anything.',
          {
            support: ['It can show where the records have gaps.'],
            next: ['How sure are you?', 'Where did the time go?'],
          },
        );
      if (operation.about === 'person')
        return refused(
          'Mirror has no figures for any one person, so it can’t answer that. It adds up time by client, service and activity.',
        );
      if (operation.about === 'action')
        return refused(
          'Mirror can’t do that from here. It can set a fee or a name, add time you worked away from the browser, export, pause and make a reminder, and it asks before it does any of them. It never emails or messages anyone.',
        );
      return adviceFor(months, operation.where, base);
    case 'no-fees': {
      const blank = shownRows(month, null, 'client', {}, 'hours').filter(
        (r) => r.key !== null && r.figures.feePence === null,
      );
      const slice: ExploreState = { ...START, scope: month.scope, measure: 'fees' };
      return {
        ...base,
        kind: 'answer',
        lead:
          blank.length === 0
            ? 'Every client with time has a fee.'
            : `${plural(blank.length, 'client has', 'clients have')} time and no fee: ${blank
                .slice(0, 5)
                .map((r) => `${r.name} (${hoursText(r.figures.ms)})`)
                .join(', ')}.`,
        next: STARTERS,
        slice,
        // "How long have we spent on them?" is then of the one it named.
        ...(blank.length === 1 ? { focus: { client: blank[0]?.key as string } } : {}),
      };
    }
    case 'figure': {
      const m = dataFor(months, operation.period);
      if (operation.period !== 'now' && !hasTime(m))
        return unknown(noMonth(month, operation.period), { slice: null, next: STARTERS });
      const shown = m ?? month;
      const blocked = withheld(shown, where);
      if (blocked) return refused(blocked);
      const f = figuresIn(shown, where) as Figures;
      const { measure } = operation;
      const slice: ExploreState = { ...START, scope: month.scope, where, measure };
      if (valueFor(f, measure) === null) return incomplete(f, measure, shown);
      if (f.ms === 0 && f.feePence === null)
        return unknown(`Mirror has nothing for ${phraseFor(shown, where)} in ${shown.title}.`, {
          slice,
        });
      const wrong = operation.premise === 'loss' && (f.contributionPence ?? -1) >= 0;
      return {
        ...base,
        kind: 'answer',
        lead: `${wrong ? 'It didn’t make a loss. ' : ''}${subject()} ${says(f, measure)}${operation.period === 'now' ? '' : ` in ${shown.title}`}.`,
        support: [
          ...workings(f, measure),
          ...(measure === 'contribution' && f.margin !== null
            ? [`That is a margin of ${show(f.margin, 'margin')}, before overheads.`]
            : []),
          ...(measure === 'margin' && f.contributionPence !== null
            ? [`That is ${money(f.contributionPence)}, before overheads.`]
            : []),
          ...(measure === 'contribution' && f.feePence === 0
            ? ['There is no margin to give on a fee of £0.']
            : []),
          ...(measure === 'rate' ? ['That is fees divided by hours.'] : []),
        ],
        caution:
          operation.premise === 'overheads'
            ? 'That is before overheads such as rent and software, which Mirror doesn’t have.'
            : f.feeClients < f.clients && (measure === 'fees' || measure === 'rate')
              ? `This has the fees of ${f.feeClients} of ${f.clients} clients. The others have none given for this work.`
              : (doubts(shown, f, where)[0] ?? null),
        next: [
          ...(where.client === undefined ? ['Which client drove it?'] : ['Across all clients?']),
          'Compared with last month?',
          'How sure are you?',
        ],
        slice: operation.period === 'now' ? slice : null,
        scope: scopeText(shown, where),
      };
    }
    case 'rank': {
      const m = dataFor(months, operation.period);
      if (operation.period !== 'now' && !hasTime(m))
        return unknown(noMonth(month, operation.period), { slice: null, next: STARTERS });
      const shown = m ?? month;
      const { by, measure } = operation;
      const blocked = withheld(shown, where, by);
      if (blocked) return refused(blocked);
      const rows = shownRows(shown, null, by, where, measure).filter((r) => r.key !== null);
      const known = rows.filter((r) => r.value !== null);
      const profit = measure === 'contribution' || measure === 'margin' || measure === 'rate';
      if (operation.worst !== true) known.reverse();
      const slice: ExploreState = { ...START, scope: month.scope, view: by, measure, where };
      const top = known[0];
      if (!top) {
        const f = figuresIn(shown, where) as Figures;
        return rows.length === 0
          ? unknown(`Mirror has nothing for ${phraseFor(shown, where)} in ${shown.title}.`, {
              slice,
            })
          : { ...incomplete(f, measure, shown), slice };
      }
      const losses = known.filter((r) => (r.figures.contributionPence ?? 0) < 0);
      const noun = by === 'activity' ? 'activity' : by;
      const lead =
        profit && operation.worst && measure !== 'rate'
          ? losses.length > 0
            ? `${plural(losses.length, noun, by === 'activity' ? 'activities' : undefined)} cost more than ${losses.length === 1 ? 'its fee' : 'their fees'}: ${losses
                .slice(0, 3)
                .map((r) => `${r.name} (${show(r.value, measure)})`)
                .join(', ')}.`
            : `None made a loss. ${top.name} was lowest, at ${show(top.value, measure)}.`
          : `${top.name} ${measure === 'fees' ? (operation.worst ? 'was highest' : 'was lowest') : profit && operation.worst ? 'was lowest' : profit ? 'was highest' : operation.worst ? 'took the most' : 'took the least'}, at ${show(top.value, measure)}.`;
      const rest = known.filter((r) => !lead.includes(r.name)).slice(0, 3);
      const out = rows.length - known.length;
      // A client can make money overall and still lose it on one service.
      const within =
        by === 'client' &&
        profit &&
        operation.worst &&
        losses.length === 0 &&
        where.service === undefined &&
        !withheld(shown, { client: '', service: '' })
          ? pairsIn(shown).filter(
              (p) =>
                (p.figures.contributionPence ?? 0) < 0 && p.where.client !== where.except?.client,
            )
          : [];
      return {
        ...base,
        kind: 'answer',
        lead,
        support: [
          ...(rest.length
            ? [`Then ${rest.map((r) => `${r.name} at ${show(r.value, measure)}`).join(', ')}.`]
            : []),
          ...within
            .slice(0, 2)
            .map((p) => `Within that, ${p.name} ${says(p.figures, 'contribution')}.`),
        ],
        caution:
          out > 0
            ? `${plural(out, noun, by === 'activity' ? 'activities' : undefined)} ${out === 1 ? 'is' : 'are'} not in this, because ${out === 1 ? 'its figure is' : 'their figures are'} not known.`
            : (doubts(shown, figuresIn(shown, where) as Figures, where)[0] ?? null),
        next: [
          `Why ${by === 'activity' ? 'that much' : `is ${top.name} there`}?`,
          'How sure are you?',
        ],
        slice: operation.period === 'now' ? slice : null,
        focus: top.where,
        scope: scopeText(shown, where),
      };
    }
    case 'compare': {
      const { measure, to } = operation;
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      const slice: ExploreState | null =
        to === 'usual' ? null : { ...START, scope: month.scope, where, measure, compare: to };
      const set = against(months, to);
      if (typeof set === 'string') return unknown(set, { slice, next: STARTERS });
      const { past, title } = set;
      for (const m of past) {
        const hidden = withheld(m, where);
        if (hidden) return refused(hidden);
      }
      // The fees of some of the clients, beside those of all of them, would look like a change.
      const whole = (g: Figures): Figures =>
        g.feeClients < g.clients ? { ...g, feePence: null, hourlyPence: null } : g;
      const f = whole(figuresIn(month, where) as Figures);
      const then = past.map((m) => whole(figuresIn(m, where) as Figures));
      const [a, b] = [valueFor(f, measure), middle(then.map((g) => valueFor(g, measure)))];
      if (a === null || b === null) {
        const i = then.findIndex((g) => valueFor(g, measure) === null);
        const lacking = a === null ? f : (then[i] as Figures);
        const why = (missing(lacking, measure, where) ?? 'no time').toLowerCase();
        const when = a === null ? month.title : past[i]?.title;
        const lead = `${MEASURES[measure]} for ${phraseFor(month, where)} in ${when} is not known: ${why}.`;
        // The hours, and what they cost, can be set side by side whatever the fees.
        const time = workOut({ op: 'compare', measure: 'hours', where, to }, months);
        const plain = a === null ? incomplete(f, measure) : null;
        if (operation.assumed && time.kind === 'answer') {
          // The same hours can cost more, or bring in more, so each that is known is said.
          const others = (['labour', 'fees'] as const).flatMap((m) => {
            const [is, was] = [valueFor(f, m), middle(then.map((g) => valueFor(g, m)))];
            if (is === null || was === null || is === was) return [];
            const what = m === 'labour' ? 'The labour cost' : 'The fees';
            const verb = m === 'labour' ? 'was' : 'were';
            return to === 'usual'
              ? [`${what} ${verb} ${show(is, m)}, against a usual ${show(was, m)}.`]
              : [`${what} went from ${show(was, m)} to ${show(is, m)}.`];
          });
          const known = a === null ? knownText(f) : null;
          return {
            ...time,
            lead: time.lead.replace(/: no change\. Hours were/, ': hours were'),
            support: [
              ...time.support,
              ...others,
              lead,
              ...(a === null ? [] : [`It is ${show(a, measure)} for ${month.title}.`]),
              ...(known ? [`What is known: ${known}.`] : []),
            ],
            caution: time.caution ?? (a === null ? stepText(month, f) : null),
            next: ['What would change your answer?', 'What drove the change in hours?'],
          };
        }
        return unknown(plain?.lead ?? lead, {
          slice,
          support: [
            ...(plain
              ? plain.support
              : [`It is ${show(a as number, measure)} for ${month.title}.`]),
            ...(time.kind === 'answer' ? [time.lead] : []),
          ],
          ...(plain ? { caution: plain.caution } : {}),
        });
      }
      const d = showChange(a, b, measure);
      const same = d === 'No change';
      const ms = middle(then.map((g) => g.ms)) as number;
      const thin = past.find((m) => lessRecorded(m, month));
      const thinner = past.find((m) => lessRecorded(month, m));
      const more = a > b ? 'more' : 'less';
      return {
        ...base,
        kind: 'answer',
        lead:
          to === 'usual'
            ? same
              ? `${subject()} ${says(f, measure)}, the same as usual.`
              : `${subject()} ${says(f, measure)}, ${d.replace(/^[+−]/, '')} ${more} than the usual ${show(b, measure)}.`
            : same
              ? `${subject()}: no change. ${MEASURES[measure]} ${isWas(measure)} ${show(a, measure)} in both months.`
              : `${subject()}: ${MEASURES[measure].toLowerCase()} went from ${show(b, measure)} to ${show(a, measure)}, ${d}.`,
        support: [
          ...(!same && b > 0 && (measure === 'hours' || measure === 'labour' || measure === 'fees')
            ? [`That is ${show(Math.abs(a - b) / b, 'margin')} ${more}.`]
            : []),
          ...(measure === 'hours' || f.ms === ms
            ? []
            : [`Hours went from ${hoursText(ms)} to ${hoursText(f.ms)}.`]),
          ...(to === 'usual' ? [`The usual month is ${title}.`] : []),
        ],
        caution: thin
          ? `Fewer days were measured in ${thin.title}, so part of the change may be in what was measured.`
          : thinner
            ? `Fewer days were measured this month than in ${thinner.title}, so part of the change may be in what was measured.`
            : month.partial
              ? `Both cover the same days: ${month.range} and ${past[0]?.range}.`
              : null,
        next: ['Which one drove it?', 'How sure are you?'],
        slice,
        scope: `${scopeText(month, where)} · against ${to === 'usual' ? 'the usual month' : month.partial ? past[0]?.range : title}`,
      };
    }
    case 'drivers':
      return drivers(operation, months, base, unknown, refused);
    case 'why': {
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      const f = figuresIn(month, where) as Figures;
      const slice: ExploreState = {
        ...START,
        scope: month.scope,
        view: 'activity',
        measure: 'labour',
        where,
      };
      if (f.ms === 0)
        return unknown(`Mirror has nothing for ${phraseFor(month, where)} in ${month.title}.`, {
          slice,
        });
      const past = months.before;
      const then = hasTime(past) ? figuresIn(past, where) : null;
      const { premise } = operation;
      let correction = '';
      if (premise === 'loss' && f.contributionPence !== null && f.contributionPence >= 0)
        correction = `It didn’t make a loss: ${phraseFor(month, where)} ${says(f, 'contribution')}. `;
      if (premise === 'profit' && f.contributionPence !== null && f.contributionPence < 0)
        correction = `It wasn’t profitable: ${phraseFor(month, where)} ${says(f, 'contribution')}. `;
      if (premise === 'up' && then && f.ms <= then.ms)
        correction = `The time didn’t go up: it was ${minutesBoth(then, f)}. `;
      const earned = [then?.contributionPence ?? null, f.contributionPence] as const;
      if (premise === 'down' && earned[0] !== null && earned[1] !== null && earned[1] < earned[0])
        correction = `Contribution fell by ${money(earned[0] - earned[1])}, from ${money(earned[0])} to ${money(earned[1])}, and the time was ${minutesBoth(then as Figures, f)}. `;
      else if (premise === 'down' && then && f.ms >= then.ms)
        correction = `The time didn’t go down: it was ${minutesBoth(then, f)}. `;
      if (premise === 'loss' && f.contributionPence === null)
        correction = `Whether it made a loss is not known: ${(missing(f, 'contribution', where) ?? '').toLowerCase()}. `;
      const rows = withheld(month, where, 'activity')
        ? []
        : shownRows(month, past, 'activity', where, 'hours').slice(0, 3);
      const reasons = month.reasons.filter(
        (r) => where.client === undefined || r.client === where.client,
      );
      return {
        ...base,
        kind: premise === 'cause' ? 'unknown' : 'answer',
        lead:
          premise === 'cause'
            ? 'Mirror can’t say whether that was the cause. It can show what the time went on, not why.'
            : `${correction}Mirror can show what the time went on, not why.`,
        support: [
          ...(correction
            ? []
            : workings(f, f.contributionPence === null ? 'hours' : 'contribution')),
          ...(rows.length
            ? [`${rows.map((r) => `${r.name} took ${hoursText(r.figures.ms)}`).join('; ')}.`]
            : []),
          ...(reasons.length && where.client !== undefined
            ? [
                `Reasons given: ${reasons
                  .slice(0, 3)
                  .map((r) => `${REASON_LABELS[r.reason].toLowerCase()} (${r.times})`)
                  .join(', ')}.`,
              ]
            : []),
        ],
        caution: reasons.length ? null : 'No reason was given, so the cause is not known.',
        next: ['Compared with last month?', 'What would change your answer?'],
        slice,
      };
    }
    case 'sure': {
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      const f = figuresIn(month, where) as Figures;
      const list = doubts(month, f, where);
      const complete = f.contributionPence !== null;
      const e = month.evidence;
      const parts = e
        ? (
            [
              [e.measuredMs, 'was measured'],
              [e.splitMs, 'split by you'],
              [e.enteredMs, 'entered by you'],
            ] as [number, string][]
          ).filter(([ms]) => ms > 0)
        : [];
      // The records are counted for the whole month, whatever part of it was asked about.
      const from =
        e && parts.length > 0
          ? [
              `Of all the time in ${month.title}, ${parts.map(([ms, how]) => `${hoursText(ms)} ${how}`).join(', ')}.`,
              `Time was measured on ${e.daysRecorded} of ${e.workingDays} working days.`,
            ]
          : [];
      const cover = coverText(f);
      const partly = f.known.clients !== f.clients;
      return {
        ...base,
        kind: 'answer',
        lead: !complete
          ? `Not sure enough to give a contribution for ${phraseFor(month, where)}: ${(missing(f, 'contribution', where) ?? 'something is missing').toLowerCase()}.`
          : list.length === 0
            ? `Nothing known is missing for ${phraseFor(month, where)}. The figure still rests on the staff cost and fees you gave.`
            : couldTurn(f)
              ? 'Not sure enough to call it a profit.'
              : 'The figure holds for the time and fees here, with these limits.',
        support: [
          ...list,
          ...(complete && !partly && cover && f.clients > 1 ? [`${cover}.`] : []),
          ...from,
        ],
        caution: complete ? (partly && cover ? `${cover}.` : null) : stepText(month, f),
        next: ['What would change your answer?'],
      };
    }
    case 'improve': {
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      const f = figuresIn(month, where) as Figures;
      const step = stepText(month, f);
      const list = doubts(month, f, where);
      // Time with no service leaves this total as it is, but not what each service makes.
      const loose =
        month.scope === 'practice' || where.service !== undefined
          ? 0
          : cellsIn(month.profit, where).reduce((s, c) => (c.service === null ? s + c.ms : s), 0);
      return {
        ...base,
        kind: 'answer',
        lead:
          step ??
          (f.openMs > 0
            ? `Say where ${hoursText(f.openMs)} belongs.`
            : loose > 0
              ? `Nothing is missing from this total. ${hoursText(loose)} ${loose === 3_600_000 ? 'has' : 'have'} no service yet, so what each service makes could change.`
              : 'Nothing is missing. A different staff cost, fee or split of the fee would change it.'),
        support: list,
        caution: null,
        next: ['How sure are you?', 'Where did the time go?'],
      };
    }
    case 'less-time': {
      const at: Selection = { ...where, activity: operation.activity };
      const blocked = withheld(month, at);
      if (blocked) return refused(blocked);
      const label = activityLabel(operation.activity).toLowerCase();
      const was = cellsIn(month.profit, at).reduce((s, c) => s + c.ms, 0);
      if (was === 0) return unknown(`There is no time on ${label} for ${phraseFor(month, where)}.`);
      const asked = operation.share;
      const share =
        typeof asked === 'number'
          ? asked
          : 'left' in asked
            ? asked.left / was
            : 1 - asked.less / was;
      if (!(share >= 0 && share < 1))
        return unknown(
          `${label.replace(/^./, (c) => c.toUpperCase())} took ${hoursText(was)} for ${phraseFor(month, where)}, so there is no such time to save.`,
        );
      const r = released(month.profit, where, [operation.activity], share);
      const fee = (figuresIn(month, where) as Figures).feePence;
      return {
        ...base,
        kind: 'answer',
        lead: `${hoursText(r.ms)} of the ${hoursText(was)} on ${label} would be free${r.worthPence === null ? '' : `, worth ${money(r.worthPence)} at your staff cost`}.`,
        support:
          r.beforePence === null || r.afterPence === null
            ? []
            : [
                r.beforePence < 0 && r.afterPence < 0
                  ? `With the fee split as it is, the shortfall would fall from ${money(-r.beforePence)} to ${money(-r.afterPence)}.`
                  : `With the fee split as it is, the contribution would go from ${money(r.beforePence)} to ${money(r.afterPence)}.`,
                ...(fee ? [`The margin would be ${show(r.afterPence / fee, 'margin')}.`] : []),
              ],
        caution: 'That is time for other work. Whether pay would be any lower is not known.',
        next: ['Compared with last month?'],
        slice: { ...START, scope: month.scope, view: 'activity', measure: 'labour', where },
        scope: scopeText(month, at),
      };
    }
    case 'time-change': {
      const { activity: _, ...whole } = where;
      const blocked = withheld(month, where) ?? withheld(month, whole);
      if (blocked) return refused(blocked);
      const now = figuresIn(month, where) as Figures;
      const f = figuresIn(month, whole) as Figures;
      if (now.ms === 0)
        return unknown(`Mirror has nothing for ${phraseFor(month, where)} in ${month.title}.`);
      const { change } = operation;
      const ms =
        'to' in change ? change.to : 'by' in change ? now.ms + change.by : now.ms * change.share;
      if (ms < 0)
        return unknown(`${subject()} took ${hoursText(now.ms)}, so it can’t take that much less.`);
      const [cost, was] = [costIn(month, ms), now.labourPence];
      if (cost === null || was === null) return incomplete(f, 'contribution');
      const by = was - cost;
      const after = f.contributionPence === null ? null : f.contributionPence + by;
      // The service's fee may not be known, or the question be about more than the service.
      const { service: __, ...wider } = whole;
      const all = whole.service && !withheld(month, wider) ? figuresIn(month, wider) : null;
      const over =
        all && all.contributionPence !== null
          ? `${wider.client || wider.except ? subjectOf(month, wider) : 'The practice'} as a whole would go from ${money(all.contributionPence)} to ${money(all.contributionPence + by)}${all.feePence ? `, a margin of ${show((all.contributionPence + by) / all.feePence, 'margin')}` : ''}.`
          : null;
      const swap = `${hoursText(ms)} in place of ${hoursText(now.ms)}`;
      const labour = `${money(Math.abs(by))} ${by < 0 ? 'more' : 'less'} in labour at your staff cost`;
      const name = phraseFor(month, whole);
      return {
        ...base,
        kind: 'answer',
        lead:
          after === null
            ? `That would be ${labour}.`
            : `${name === 'all clients' ? 'The practice' : name.replace(/^./, (c) => c.toUpperCase())} would go from ${money(f.contributionPence as number)} to ${money(after)}.`,
        support: [
          after === null ? `It takes ${swap}.` : `That is ${swap}, ${labour}.`,
          ...(after !== null && f.feePence
            ? [`The margin would be ${show(after / f.feePence, 'margin')}.`]
            : []),
          ...(over ? [over] : []),
        ],
        caution:
          by > 0
            ? 'That is time for other work. Whether pay would be any lower is not known.'
            : 'This takes the fee as it is.',
        next: ['How sure are you?', 'What would change your answer?'],
      };
    }
    case 'fee-change': {
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      const f = figuresIn(month, where) as Figures;
      if (where.client === undefined)
        return {
          ...base,
          kind: 'clarify',
          lead: 'Which client’s fee?',
          next: shownRows(month, null, 'client', {}, 'contribution')
            .filter((r) => r.key !== null)
            .slice(0, 3)
            .map((r) => r.name),
          slice: null,
        };
      if (f.contributionPence === null) return incomplete(f, 'contribution');
      const fee = f.feePence as number;
      const { change } = operation;
      const by =
        'by' in change
          ? change.by
          : 'to' in change
            ? change.to - fee
            : Math.round((fee * change.percent) / 100);
      if (fee + by < 0) return unknown(`The fee is ${money(fee)}, so it can’t fall by that much.`);
      const after = f.contributionPence + by;
      return {
        ...base,
        kind: 'answer',
        lead: `${subject()} would go from ${money(f.contributionPence)} to ${money(after)}, for the same work.`,
        support: [
          `That is a fee of ${money(fee + by)} in place of ${money(fee)}, and no change in hours.`,
          ...(fee + by > 0 ? [`The margin would be ${show(after / (fee + by), 'margin')}.`] : []),
        ],
        caution: month.partial
          ? 'This takes the change as falling in the days counted so far.'
          : 'Whether the client would agree is not something Mirror can know.',
        next: ['How sure are you?'],
      };
    }
    case 'needs': {
      const blocked = withheld(month, where);
      if (blocked) return refused(blocked);
      if (where.client === undefined)
        return {
          ...base,
          kind: 'clarify',
          lead: 'For which client? A fee belongs to one client.',
          next: STARTERS,
          slice: null,
        };
      const f = figuresIn(month, where) as Figures;
      const fee = month.profit.input.clients.find((t) => t.client === where.client)?.usedPence;
      if (f.labourPence === null || fee == null) return incomplete(f, 'contribution');
      const { target } = operation;
      if (target !== undefined) {
        const enough = Math.ceil(f.labourPence / (1 - target));
        const has = f.feePence;
        return {
          ...base,
          kind: 'answer',
          lead: `${subject()} would need a fee of ${money(enough)} for a margin of ${show(target, 'margin')}.`,
          support: [
            `Its labour is ${money(f.labourPence)} for ${hoursText(f.ms)}.`,
            ...(has === null
              ? []
              : [
                  enough > has
                    ? `That is ${money(enough - has)} more than its fee of ${money(has)}.`
                    : `Its fee of ${money(has)} already gives that.`,
                ]),
          ],
          caution: month.partial
            ? 'This is for the days counted so far, not a whole month.'
            : 'This takes the same hours at the same staff cost.',
          next: ['How sure are you?', 'What if chasing took half as long?'],
          slice: null,
        };
      }
      if (operation.gap && f.feePence !== null) {
        const short = f.labourPence - f.feePence;
        return {
          ...base,
          kind: 'answer',
          lead:
            short > 0
              ? `An extra ${money(short)} on the fee would cover it, for the same hours at the same staff cost.`
              : `Nothing extra. The fee of ${money(f.feePence)} already covers ${money(f.labourPence)} of labour.`,
          support:
            short > 0
              ? [`${subject()} cost ${money(f.labourPence)} against a fee of ${money(f.feePence)}.`]
              : [],
          caution: 'Whether to change the fee is your decision.',
          next: ['How sure are you?', 'Compared with last month?'],
          slice: { ...START, scope: month.scope, view: 'service', where: { client: where.client } },
        };
      }
      const what =
        where.service === undefined ? 'The work' : serviceText(month, where.service ?? null);
      return {
        ...base,
        kind: 'answer',
        lead: `${what} needs ${money(f.labourPence)} of the ${money(fee)} fee to cover its labour.`,
        support: [
          `${hoursText(f.ms)} at ${money(month.profit.input.ratePence ?? 0)} an hour.`,
          // How long there is before the fee is used up, where one fee covers all of it.
          ...(f.feePence !== null && month.profit.input.ratePence
            ? [
                `A fee of ${money(f.feePence)} covers ${hoursText((f.feePence / month.profit.input.ratePence) * 3_600_000)}.`,
              ]
            : []),
        ],
        caution:
          f.feePence === null
            ? 'The fee is not split between services, so what each one makes is not known.'
            : null,
        next: ['How sure are you?', 'Across all clients?'],
        slice: { ...START, scope: month.scope, view: 'service', where: { client: where.client } },
      };
    }
  }
}

/** Each client's services with time or a fee, and their figures. */
function pairsIn(month: ProfitMonth) {
  return shownRows(month, null, 'client', {}, 'hours').flatMap(({ key: client }) =>
    client === null
      ? []
      : shownRows(month, null, 'service', { client }, 'hours').flatMap(
          ({ key: service, figures }) => {
            const where: Selection = { client, service };
            return service === null ? [] : [{ where, figures, name: phraseFor(month, where) }];
          },
        ),
  );
}

const subjectOf = (month: ProfitMonth, where: Selection) =>
  phraseFor(month, where).replace(/^./, (c) => c.toUpperCase());

const minutesBoth = (from: Figures, to: Figures) =>
  hoursText(from.ms) === hoursText(to.ms)
    ? `${hoursText(to.ms)} in both months`
    : `${hoursText(from.ms)} and then ${hoursText(to.ms)}`;

type Base = Omit<Answer, 'kind' | 'lead'>;

/** Facts for a decision that is the person's own. */
function adviceFor(months: Months, where: Selection, base: Base): Answer {
  const f = figuresIn(months.now, where);
  const known = f !== null && f.contributionPence !== null && where.client !== undefined;
  return {
    ...base,
    kind: 'refused',
    lead: `That’s your decision, and it rests on more than these figures.${known ? ` ${phraseFor(months.now, where).replace(/^./, (c) => c.toUpperCase())} ${says(f, 'contribution')} in ${months.now.title}.` : ''}`,
    support: known ? workings(f, 'contribution') : [],
    caution: 'One month can be unusual, and overheads are not included.',
    next: ['Compared with last month?', 'How sure are you?'],
  };
}

/** What makes up a change since another month or, without one, the figure itself. */
function drivers(
  operation: Extract<Operation, { op: 'drivers' }>,
  months: Months,
  base: Base,
  unknown: (lead: string, more?: Partial<Answer>) => Answer,
  refused: (lead: string, more?: Partial<Answer>) => Answer,
): Answer {
  const { where, to } = operation;
  const month = months.now;
  const by: Dimension =
    operation.by ??
    (where.client === undefined ? 'client' : where.service === undefined ? 'service' : 'activity');
  const measure: Measure =
    by === 'activity' && operation.measure !== 'labour' ? 'hours' : operation.measure;
  const blocked = withheld(month, where, by);
  if (blocked) return refused(blocked);
  const slice: ExploreState = {
    ...START,
    scope: month.scope,
    view: by,
    measure,
    compare: to === null || to === 'usual' ? 'none' : to,
    where,
  };
  const set = to === null ? null : against(months, to);
  if (typeof set === 'string') return unknown(set, { slice, next: STARTERS });
  const past = set?.past;
  for (const m of past ?? []) {
    const hidden = withheld(m, where, by);
    if (hidden) return refused(hidden);
  }
  const keys = new Set([
    ...shownRows(month, null, by, where, measure).map((r) => r.key),
    ...(past ?? []).flatMap((m) => shownRows(m, null, by, where, measure).map((r) => r.key)),
  ]);
  let gaps = 0;
  const parts = [...keys].flatMap((key) => {
    const at = { ...where, [by]: key } as Selection;
    const f = figuresIn(month, at);
    // No time or fee in one of the months counts as nothing, which is known.
    const none = (x: Figures | null) => x !== null && x.ms === 0 && x.feePence === null;
    const value = (x: Figures | null) => x && (none(x) ? 0 : valueFor(x, measure));
    const a = value(f);
    const b = past ? middle(past.map((m) => value(figuresIn(m, at)))) : 0;
    if (a === null || b === null) {
      gaps++;
      return [];
    }
    return [{ name: rowText(month, by, key), size: a - b, at }];
  });
  const ratio = measure === 'margin' || measure === 'rate';
  const ordered = parts.sort((a, b) =>
    past || ratio
      ? Math.abs(b.size) - Math.abs(a.size)
      : measure === 'contribution'
        ? a.size - b.size
        : b.size - a.size,
  );
  const top = ordered[0];
  if (!top || (past && top.size === 0))
    return unknown(
      gaps > 0
        ? `Not enough is known to say what drove ${MEASURES[measure].toLowerCase()} for ${phraseFor(month, where)}.`
        : `Nothing changed in ${MEASURES[measure].toLowerCase()} for ${phraseFor(month, where)}.`,
      { slice },
    );
  const text = (p: { name: string; size: number }) =>
    `${p.name} (${past ? showChange(p.size, 0, measure) : show(p.size, measure)})`;
  return {
    ...base,
    kind: 'answer',
    lead: past
      ? `Mostly ${text(top)}, ${to === 'usual' ? 'against the usual month' : `since ${set?.title}`}.`
      : measure !== 'contribution' && !ratio
        ? `${text(top)} is the largest part.`
        : top.size < 0
          ? `${text(top)} pulls it down the most.`
          : `None made a loss. ${text(top)} is the smallest part.`,
    support: ordered.length > 1 ? [`Then ${ordered.slice(1, 4).map(text).join(', ')}.`] : [],
    caution:
      gaps > 0
        ? `${gaps} ${gaps === 1 ? 'is' : 'are'} left out because ${gaps === 1 ? 'its figure is' : 'their figures are'} not known.`
        : 'This shows where the figure comes from, not why.',
    next: ['How sure are you?', 'What would change your answer?'],
    slice,
    focus: top.at,
  };
}

/** The context the next question starts from. */
export function contextAfter(operation: Operation, given: Answer, before: Context): Context {
  // Mirror won't do it, but the next question is likely to be about the same client.
  if (
    operation.op === 'refuse' &&
    (operation.about === 'action' || operation.about === 'misstate') &&
    operation.where.client
  )
    return { ...before, where: operation.where, focus: null };
  if (operation.op === 'no-fees' && given.focus)
    return { ...before, where: {}, focus: given.focus };
  if (
    operation.op === 'unclear' ||
    operation.op === 'which' ||
    operation.op === 'no-client' ||
    operation.op === 'not-here' ||
    operation.op === 'no-fees' ||
    operation.op === 'unplaced' ||
    operation.op === 'which-cost' ||
    (operation.op === 'refuse' && operation.about !== 'advice')
  )
    return before;
  if (operation.op === 'both') return { operation, where: {}, focus: null };
  if (operation.op === 'pairs') return { operation, where: {}, focus: given.focus ?? null };
  const { where } = operation;
  // Asking how sure it is does not change what is being talked about.
  if (operation.op === 'sure' || operation.op === 'improve') return { ...before, where };
  if (operation.op === 'less-time')
    return { operation, where: { ...where, activity: operation.activity }, focus: null };
  return { operation, where, focus: given.focus ?? null };
}
