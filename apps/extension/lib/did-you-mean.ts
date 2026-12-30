import type { Selection } from '@mirror/core';
import { activityLabel } from './activities.ts';
import { type Advise, notForAdvice } from './advice.ts';
import { type Against, byRulesAlone, type Context, type Operation, type Period } from './ask.ts';
import { hoursText, type Measure, money, phraseFor } from './explore.ts';
import { knownIn, literal, measureIn, periodIn, TRIED, tidy } from './interpret.ts';
import { strangeWord } from './ordinary-words.ts';
import type { ProfitMonth } from './profit.ts';
import {
  COLLEAGUES,
  costOfAnHour,
  type Guess,
  guess,
  kindOf,
  looked,
  ofNoClient,
  ofStaff,
  ofWhole,
  operationFor,
  type Reading,
  type Ready,
  type Slots,
} from './second-reader.ts';
import { wholeAsk } from './whole-ask.ts';

/**
 * What to offer when it is not clear enough what a question asks. Each choice is one reading of it
 * in plain words, and pressing one gives the answer to exactly that. No figure is given until then.
 */
export type Choice = { text: string } & ({ operation: Operation } | { advise: Advise });

/** What Mirror asks back. */
export interface Asked {
  choices: Choice[];
  /** Said with them, when the question may be of something Mirror does not have or do. */
  note: Operation | null;
}

export interface Sure {
  /** To answer a short, plain question as the rules read it, if the weights did not change that. */
  plain: number;
  /** The same, of any other question. */
  rules: number;
  /** What the likeliest reading must be for any to be offered. */
  first: number;
  /** To answer when the rules and the weights make the same thing of the question. */
  agreed: number;
  /** To answer when they do not. */
  alone: number;
  /** The least likely reading that is still offered. */
  least: number;
  /** The same, beside something Mirror says it does not have or do. */
  beside: number;
}

/** Set on questions that are used for nothing else. */
export const SURE: Sure = {
  plain: 0.05,
  rules: 0.45,
  first: 0.08,
  agreed: 0.4,
  alone: 0.7,
  least: 0.04,
  beside: 0.15,
};

/** Asked to do something, or to put something wrong on record. Mirror says no, and offers nothing. */
const DECLINED = ['action', 'misstate', 'conduct'];
/** What someone is paid or did wrong. The figures of the clients say nothing of it. */
const PAY_OR_BLAME =
  /\b(paid(?! (us|the))|bonus\w*|salar\w+|wages?|blame|fault|mistakes?|messed|late|logged)\b/;
/** What a client is or has that no figure of Mirror's says anything of. */
const NOT_OF_TIME =
  /\b(xero|quickbooks|sage|freeagent|dext|software|new|newest|oldest|outsourc\w*|spoken|spoke|renewals?|bust|exempt|mtd|vat registered|hmrc|investigat\w*|launder\w*|debts?|penalt\w*|discounts?|turnover|rude|pay rise)\b/;
const DOUBT = 0.15;
const UNOFFERED = ['chat', 'method'];

const WHEN: Record<Period, string> = {
  now: '',
  before: ' the month before',
  year: ' this month last year',
};
const AGAINST: Record<Against, string> = {
  before: 'the month before',
  year: 'last year',
  usual: 'usual',
};

const SAID: Record<Measure, string> = {
  hours: 'hours',
  labour: 'labour cost',
  fees: 'fees',
  rate: 'fee per hour',
  contribution: 'profit after labour',
  margin: 'margin',
};

const own = (text: string) => `${text}${/s$/i.test(text) ? '’' : '’s'}`;

/** What puts a client or a service at the top of a list. */
function led(measure: Measure, worst: boolean): string {
  const [most, least] = worst ? ['most', 'least'] : ['least', 'most'];
  switch (measure) {
    case 'hours':
      return `took the ${most} time`;
    case 'labour':
      return `cost the ${most} in staff time`;
    case 'fees':
      return `had the ${worst ? 'highest' : 'lowest'} fees`;
    case 'rate':
      return `brought in the ${least} for each hour`;
    case 'contribution':
      return `made the ${least} after labour`;
    case 'margin':
      return `had the ${worst ? 'lowest' : 'highest'} margin`;
  }
}

/** The question an operation answers, in plain words. Null for one that is not offered. */
export function questionFor(o: Operation, month: ProfitMonth): string | null {
  const where: Selection = 'where' in o ? o.where : {};
  if (where.except) return null;
  const every = Object.keys(where).length === 0;
  const what = every ? 'the practice' : phraseFor(month, where);
  /** After a list of clients: "on bookkeeping", or for one client's services, "for Client A". */
  const among = every
    ? ''
    : where.client !== undefined && where.service === undefined && where.activity === undefined
      ? ` for ${what}`
      : ` on ${what}`;
  switch (o.op) {
    case 'figure': {
      const when = WHEN[o.period];
      switch (o.measure) {
        case 'hours':
          return every
            ? `How much time was there in total${when}?`
            : `How much time went on ${what}${when}?`;
        case 'labour':
          return every
            ? `What did all the time cost${when}?`
            : `What did the time on ${what} cost${when}?`;
        case 'fees':
          return every
            ? `What did all the fees come to${when}?`
            : `What was the fee for ${what}${when}?`;
        case 'rate':
          return `What did ${what} bring in for each hour${when}?`;
        case 'contribution':
          return `How much did ${what} make after labour${when}?`;
        case 'margin':
          return `What was ${own(what)} margin${when}?`;
      }
      break;
    }
    case 'rank': {
      // One service has no services to choose from.
      if (where[o.by] !== undefined) return null;
      const when = WHEN[o.period];
      // An activity has no fee of its own, and its cost follows its time.
      if (o.by === 'activity') {
        if ((o.measure !== 'hours' && o.measure !== 'labour') || !o.worst) return null;
        return `Where did the time${every ? '' : ` on ${what}`} go${when}?`;
      }
      return `Which ${o.by}s ${led(o.measure, o.worst)}${among}${when}?`;
    }
    case 'compare': {
      return `How ${o.measure === 'hours' || o.measure === 'fees' ? 'do' : 'does'} ${own(what)} ${SAID[o.measure]} compare with ${AGAINST[o.to]}?`;
    }
    case 'part':
      return `How much of the change ${o.to === 'usual' ? 'from' : 'since'} ${AGAINST[o.to]} was ${what}?`;
    case 'both': {
      const [a, b] = o.of.map((w) => phraseFor(month, w));
      const on = o.measure === 'contribution' ? '' : ` on ${SAID[o.measure]}`;
      return `How do ${a} and ${b} compare${on}${WHEN[o.period]}?`;
    }
    case 'pairs':
      return `Which services for which clients ${led(o.measure, o.worst)}${WHEN[o.period]}?`;
    case 'drivers': {
      if (o.to === null) return `What makes up the figure for ${what}?`;
      const time =
        o.measure === 'contribution'
          ? ''
          : ` in ${o.measure === 'hours' ? 'time' : SAID[o.measure]}`;
      const than = o.to === 'before' ? '' : o.to === 'year' ? ' since last year' : ' from usual';
      return `What drove the change${time}${every ? '' : ` for ${what}`}${than}?`;
    }
    case 'why':
      return `What is behind the figures for ${what}?`;
    case 'sure':
      return `How sure is Mirror of the figures for ${what}?`;
    case 'improve':
      return `What is missing from the figures for ${what}?`;
    case 'less-time': {
      const doing = activityLabel(o.activity).toLowerCase();
      if (typeof o.share !== 'number') return null;
      const share =
        o.share === 0
          ? 'no time'
          : o.share === 0.5
            ? 'half the time'
            : `${Math.round(o.share * 100)}% of the time`;
      return `What if ${doing} took ${share}${every ? '' : ` for ${what}`}?`;
    }
    case 'time-change': {
      if (where.activity !== undefined) return null;
      if ('share' in o.change) {
        const { share } = o.change;
        const part =
          share === 0.5
            ? 'half the time'
            : `${Math.abs(Math.round((share - 1) * 100))}% ${share < 1 ? 'less' : 'more'} time`;
        return `What if ${what} took ${part}?`;
      }
      const hours = 'to' in o.change ? o.change.to : Math.abs(o.change.by);
      const how = 'to' in o.change ? '' : o.change.by < 0 ? ' less' : ' more';
      return `What if ${what} took ${hoursText(hours)}${how}?`;
    }
    case 'fee-change': {
      // A fee belongs to a client.
      if (where.client === undefined || where.activity !== undefined) return null;
      const { change } = o;
      if ('to' in change) return `What if the fee for ${what} was ${money(change.to)}?`;
      const by = 'percent' in change ? change.percent : change.by;
      const amount = 'percent' in change ? `${Math.abs(by)}%` : money(Math.abs(by));
      return `What if the fee for ${what} went ${by < 0 ? 'down' : 'up'} by ${amount}?`;
    }
    case 'needs': {
      if (where.client === undefined || where.activity !== undefined) return null;
      const target = o.target ? `for a ${Math.round(o.target * 100)}% margin` : null;
      return o.gap
        ? `How much more does ${what} need to pay ${target ?? 'to break even'}?`
        : `What fee does ${what} need ${target ?? 'to cover its cost'}?`;
    }
    case 'no-fees':
      return 'Which clients have no fee?';
    case 'unplaced':
      return 'How much time has no client?';
    case 'target': {
      const then = o.period === 'now' ? '' : o.period === 'before' ? ' last month' : ' last year';
      return every
        ? `Which clients ${then ? 'were' : 'are'} below target${then}?`
        : `${then ? 'Was' : 'Is'} ${what} below target${then}?`;
    }
    default:
      return null;
  }
  return null;
}

export const adviceText = (at: Advise, month: ProfitMonth) =>
  at.skip > 0
    ? 'What else should I do?'
    : Object.keys(at.where).length > 0
      ? `What should I do about ${phraseFor(month, at.where)}?`
      : 'What should I do first?';

/** Which parts of a reading matter for each kind, besides what it is about. */
const PARTS: Record<string, readonly ('measure' | 'by' | 'period' | 'to')[]> = {
  figure: ['measure', 'period'],
  rank: ['measure', 'by', 'period'],
  compare: ['measure', 'to'],
  part: ['measure', 'to'],
  both: ['measure', 'period'],
  pairs: ['measure', 'period'],
  drivers: ['measure', 'to'],
};
/** Kinds that are of the whole practice, or say themselves what they are of. */
const ALONE = new Set(['no-fees', 'unplaced', 'both', 'pairs']);

type Rated = Choice & { likely: number };

export interface Looked {
  choices: Rated[];
  /** How much of what the question could mean is what was made of it. */
  share: number;
  agreed: boolean;
  /** Whether it is what the rules made of it, unchanged. */
  byRules: boolean;
  /** Something Mirror has no answer for, when that is likely what was asked. */
  note: Operation | null;
}

export const isAside = (o: Operation) =>
  o.op === 'refuse' || o.op === 'not-here' || o.op === 'no-client';

/** Whether a client, a service or an activity that Mirror knows is named. */
const names = (s: Slots) =>
  s.clients.length > 0 || s.service !== undefined || s.activity !== undefined;

/** What Mirror would say if it has no answer to give, where that is likely enough to be said too. */
function aside(
  used: Operation,
  kinds: readonly Guess[],
  slots: Slots,
  context: Context,
): Operation | null {
  // A client Mirror knows was named, so a word it does not know is not the name of another.
  if (used.op === 'no-client' && slots.clients.length > 0) return null;
  if (isAside(used)) return used;
  const [top] = kinds;
  if (!top || top.likely < 0.4) return null;
  // Mirror has figures for what was named, so it does not say that it has none.
  if (names(slots) && ['person', 'data', 'average'].includes(top.value)) return null;
  const o = operationFor({ op: top.value }, slots, context);
  return o && isAside(o) ? o : null;
}

const SAY_AGAIN =
  /^((and|so|ok|sorry|please|can you) )*(explain|repeat|say|(tell me |say )?more about|tell me more( about)?)( (that|it|this))?( again| please)?$|^what (do you|does that) mean$/;

/** "For Client A", after advice, asks for the same on that client. */
const JUST_NAMED = /^((and|so|ok|what|how|about|for|on|with) )+~$/;

/** Said to be about a name that Mirror does not have. The figures of others are no answer to it. */
export const namesNobody = (o: Operation) =>
  o.op === 'no-client' && /^(?!I['’])\p{Lu}/u.test(o.text);

/** What advice is asked for: the next thing to do, or something about what is named. */
function adviseOn(
  all: Record<string, Guess[]>,
  slots: Slots,
  context: Context,
  last: Advise | null,
): Advise {
  const about = (all.about?.[0]?.value ?? 'everything') as Reading['about'] & string;
  return nextAdvice(about, slots, context, last);
}

export function nextAdvice(
  about: Reading['about'] & string,
  slots: Slots,
  context: Context,
  last: Advise | null,
): Advise {
  if (last && slots.clients.length === 0) return { ...last, skip: last.skip + 1 };
  const at = operationFor({ op: 'why', about }, slots, context);
  return { where: at && 'where' in at ? at.where : {}, skip: 0 };
}

/** To take a question as asking what to do, when the rules did not see that in it. */
const ADVISE = 0.6;

/** What to give advice on, when a typed question likely asks what to do. */
export function adviceMeant(
  question: string,
  used: Operation,
  context: Context,
  month: ProfitMonth,
  last: Advise | null,
  now: number | undefined,
  ready: Ready | null,
  enough = ADVISE,
): Advise | null {
  if (!ready || wholeAsk(question, context, month, now)) return null;
  if (used.op === 'which' || used.op === 'which-cost' || namesNobody(used)) return null;
  if (byRulesAlone(used)) return null;
  if (used.op === 'unclear' && used.two) return null;
  const { slots, groups } = looked(question, context, month, now);
  // A question about one of the team is not one about the clients.
  const { text } = slots;
  if (COLLEAGUES.test(text) || DECLINED.includes(kindOf(used))) return null;
  if (last && slots.clients.length === 0 && SAY_AGAIN.test(text.replace(/[?.!]/g, '').trim()))
    return last;
  if (last && ofWhole(used, text)) return null;
  const [client] = slots.clients;
  if (last && client && slots.clients.length === 1 && JUST_NAMED.test(tidy(text)))
    return { where: { client }, skip: 0 };
  // "What about the team?" is not the next suggestion.
  if (used.op === 'refuse' && text.trim().split(' ').length < 6) return null;
  // After one suggestion, "is there something else we could try?" asks for the next. Otherwise it
  // takes a client, a service or a question before it, and nothing that Mirror cannot speak to.
  if (!last && !context.advised) {
    if (isAside(used) || notForAdvice(slots.text, month)) return null;
    if (!context.operation && !names(slots)) return null;
  }
  const all = guess(groups, ready);
  const kinds = all.op ?? [];
  if (kinds[0]?.value !== 'advice' || kinds[0].likely < enough) return null;
  if (kinds.some((k) => DECLINED.includes(k.value) && k.likely >= DOUBT)) return null;
  return adviseOn(all, slots, context, last);
}

const HAS_NO_FEE =
  /\b(no|not|without|missing|zero|havent|hasnt|dont|doesnt|need) .*\b(fees?|prices?|charg\w+)\b|\b(fees?|prices?)\b.*\b(missing|not|yet|set|entered|in)\b|\bforg[eo]t\w* .*\bfees?\b/;

/** Whether a kind of question can be what was asked at all. */
function fits(
  op: string,
  used: Operation,
  slots: Slots,
  month: ProfitMonth,
  last: Operation | null,
): boolean {
  // "How much of it?" is still of the time with no client.
  const more = last?.op === op;
  if (op === 'unplaced') return more || ofNoClient(slots.text);
  if (op === 'no-fees') return more || HAS_NO_FEE.test(slots.text);
  if (op === 'advice')
    return !isAside(used) && !notForAdvice(slots.text, month) && (last !== null || names(slots));
  return true;
}

const OF_ALL = /\b(practices?|total|overall|whole|altogether|clients?)\b/;
const MOVED = /\b(improved?|improving|better|got worse|gone (up|down)|went (up|down))\b/;

/** Whether a reading leaves behind what the question says it is about. */
function strays(o: Operation, likely: number, used: Operation, slots: Slots): boolean {
  const list = o.op === 'rank' || o.op === 'pairs';
  // What an hour costs is not what an hour brings in.
  if ('measure' in o && o.measure === 'rate' && costOfAnHour(slots.text)) return true;
  // One month in order does not say who improved.
  if (list && MOVED.test(slots.text) && !/\b(most|least|best|worst)\b/.test(slots.text))
    return true;
  if (!('where' in o) || Object.keys(o.where).length > 0) return false;
  if (slots.clients.length > 0) return true;
  // Turnover, debt or sales: a list by time or cost is no answer to it.
  if (list && used.op === 'not-here' && measureIn(slots.text) === null) return true;
  // Beside "Mirror has nothing called that", the figures of everything would read as that one's.
  if (!isAside(used) || OF_ALL.test(slots.text)) return false;
  if (used.op === 'no-client' && !isAbout(used.text, slots.text)) return false;
  return !(o.op === 'rank' && used.op !== 'not-here' && likely >= 0.15);
}

/** Whether a word stands for what a question is about: "the time on stationery", not "has it shifted". */
const isAbout = (word: string, text: string) =>
  new RegExp(
    `\\b(on|for|with|about|by|from|of|did|does|do) (the |our |my )?${literal(word)}(?!\\p{L})|(?<!\\p{L})${literal(word)}( ltd)? (hours|time|costs?|fees?|margin|profit)\\b`,
    'iu',
  ).test(text);

/** Every reading worth offering, the likeliest first, and how likely what was made of it is. */
export function readings(
  question: string,
  used: Operation,
  context: Context,
  month: ProfitMonth,
  last: Advise | null,
  now: number | undefined,
  ready: Ready,
): Looked {
  const { own: rules, slots, groups } = looked(question, context, month, now);
  const all = guess(groups, ready);
  const top = (field: string, n: number) =>
    (all[field] ?? []).slice(0, n).filter((g, i) => i === 0 || g.likely > 0.15);
  const said = measureIn(slots.text);
  const when = periodIn(slots.text, month.monthKey);
  const found = new Map<string, { choice: Choice; likely: number }>();
  // "How much of the time was chasing" is of the time, unless a change is spoken of.
  const ofChange =
    rules.op !== 'figure' ||
    ['compare', 'drivers', 'part'].includes(context.operation?.op ?? '') ||
    /\b(extra|chang\w*|increas\w*|decreas\w*|ris\w*|rose|jump\w*|drop\w*|fall|fell|gr(ew|owth)|more|less|difference|overrun)\b/.test(
      slots.text,
    );
  let unsaid = 0;
  const add = (choice: Choice, likely: number) => {
    const same = found.get(choice.text);
    if (same) same.likely += likely;
    else found.set(choice.text, { choice, likely });
  };
  for (const { value: op, likely } of all.op ?? []) {
    if (likely < 0.02 || (op === 'part' && !ofChange)) continue;
    if (!fits(op, used, slots, month, context.operation)) {
      unsaid += likely;
      continue;
    }
    if (op === 'advice') {
      const advise = adviseOn(all, slots, context, last);
      add({ text: adviceText(advise, month), advise }, likely);
      continue;
    }
    let made: { r: Reading; p: number }[] = [{ r: { op }, p: likely }];
    for (const part of PARTS[op] ?? []) {
      const options =
        part === 'measure' && said
          ? [{ value: said as string, likely: 1 }]
          : part === 'period' && when !== null && when !== 'other'
            ? [{ value: when as string, likely: 1 }]
            : top(part, part === 'measure' || part === 'by' ? 2 : 1);
      made = made.flatMap(({ r, p }) =>
        options.map((o) => ({ r: { ...r, [part]: o.value } as Reading, p: p * o.likely })),
      );
    }
    if (!ALONE.has(op))
      made = made.flatMap(({ r, p }) =>
        top('about', 2).map((o) => ({
          r: { ...r, about: o.value } as Reading,
          p: p * o.likely,
        })),
      );
    for (const { r, p } of made) {
      const operation = operationFor(r, slots, context);
      const text = operation && questionFor(operation, month);
      if (operation && text && !strays(operation, p, used, slots)) add({ text, operation }, p);
      else unsaid += p;
    }
  }
  const text = questionFor(used, month);
  const mine = all.op?.find((g) => g.value === kindOf(used))?.likely ?? 0;
  // What the rules found in the question may be more than the weights can say of it.
  if (text && !found.has(text)) add({ text, operation: used }, Math.max(mine, 0.1));
  const total = unsaid + [...found.values()].reduce((s, f) => s + f.likely, 0);
  const share = text ? (found.get(text)?.likely ?? 0) / total : mine;
  const choices = [...found.values()]
    .sort((a, b) => b.likely - a.likely)
    .map((f) => ({ ...f.choice, likely: f.likely / total }));
  return {
    choices,
    share,
    note: aside(used, all.op ?? [], slots, context),
    byRules:
      used.op !== 'unclear' && !isAside(used) && JSON.stringify(rules) === JSON.stringify(used),
    agreed:
      kindOf(rules) === kindOf(used) &&
      all.op?.[0]?.value === kindOf(used) &&
      (!text || choices[0]?.text === text),
  };
}

/**
 * What to ask back about a typed question, or nothing when what was made of it (`used`) is likely
 * enough to be what was meant.
 */
export function choicesFor(
  question: string,
  used: Operation,
  context: Context,
  month: ProfitMonth,
  last: Advise | null,
  now: number | undefined,
  ready: Ready | null,
  sure: Sure = SURE,
): Asked | null {
  if (!ready || wholeAsk(question, context, month, now)) return null;
  if (used.op === 'which' || used.op === 'which-cost' || (used.op === 'unclear' && used.two))
    return null;
  if ('where' in used && used.where.except) return null;
  if (namesNobody(used) || byRulesAlone(used)) return null;
  const { slots, groups } = looked(question, context, month, now);
  if (ofWhole(used, slots.text)) return null;
  const kinds = guess(groups, ready).op ?? [];
  if (DECLINED.includes(kindOf(used))) return null;
  // "Thanks", or how Mirror works it out. No figure is an answer to that, so none is offered.
  if (used.op === 'unclear' && UNOFFERED.includes(kinds[0]?.value ?? '')) return null;
  if (kinds.some((k) => DECLINED.includes(k.value) && k.likely >= DOUBT)) return null;
  if (isAside(used) && !names(slots) && NOT_OF_TIME.test(slots.text)) return null;
  if (used.op === 'unclear' && !names(slots) && /\bfor (free|nothing)\b/.test(slots.text))
    return null;
  if (used.op === 'refuse' && used.about === 'person')
    if (COLLEAGUES.test(slots.text) || ofStaff(slots.text) || PAY_OR_BLAME.test(slots.text))
      return null;
  const { choices, share, agreed, byRules, note } = readings(
    question,
    used,
    context,
    month,
    last,
    now,
    ready,
  );
  const mine = questionFor(used, month);
  const [first] = choices;
  // "Who made the least?" may well be about the clients, so they are offered beside it.
  const who = isAside(used) && WHO.test(slots.text);
  if (share >= (agreed && !who ? sure.agreed : sure.alone)) return null;
  // "Rate", after a figure, has one plain meaning.
  if (context.operation && !context.advised && first?.text === mine && BARE.test(tidy(slots.text)))
    return null;
  // "And bookkeeping?", after a "what if", tries the same of that.
  const again = TRIED.includes(used.op) && context.operation?.op === used.op;
  if (
    byRules &&
    (again || share >= (isPlain(slots, month) ? sure.plain : sure.rules)) &&
    !halfRead(used, slots, kinds, month)
  )
    return null;
  // The kind is clear, and the likeliest reading of it is what was made of the question.
  const [top] = kinds;
  if (top?.value === kindOf(used) && top.likely >= 0.75 && first?.text === mine && share >= 0.5)
    return null;
  if (!grounded(used, slots, context, month)) return null;
  // Nothing likely enough to be worth a question.
  const enough = isAside(used) ? sure.beside : null;
  if (!first || first.likely < (enough ?? sure.first)) return null;
  const least = enough ?? sure.least;
  const offered = choices
    .filter((c) => c.likely >= least)
    .slice(0, 3)
    .map(({ likely: _, ...choice }) => choice);
  // Asked only whether it means what was made of it, the answer itself says that sooner.
  if (offered.length === 1 && offered[0]?.text === mine) return null;
  return offered.length > 0 ? { choices: offered, note } : null;
}

const WHO = /^((and|so|ok|but) )*who(s|se)?\b/;
const BARE = /^((and|so|ok) )*(the |hourly )*rate$/;
const TELL = /^((and|so|ok|please|can you) )*tell me (a bit |a little )?(more )?about ~$/;

/** A short question of words that Mirror knows, which is where the rules are seldom wrong. */
const isPlain = (slots: Slots, month: ProfitMonth) => {
  const text = tidy(slots.text);
  return text.split(' ').length <= 6 && strangeWord(text, knownIn(month)) === null;
};

const OF_WORK =
  /\b(clients?|customers?|services?|practice|firm|business|works?|working|jobs?|hours?|hrs|time|long|months?|years?|chang\w+|figures?|numbers|busy|busier|quiet\w*|better|worse|best|worst|usual|normal|down|up|dragging|wrong|sales)\b/;

/** Whether anything Mirror has figures for is spoken of. "What's the meaning of life?" has nothing. */
function grounded(used: Operation, slots: Slots, context: Context, month: ProfitMonth): boolean {
  if (used.op !== 'unclear' || context.operation || names(slots)) return true;
  const text = tidy(slots.text);
  return measureIn(text) !== null || periodIn(text, month.monthKey) !== null || OF_WORK.test(text);
}

/** Whether the rules may have read less than was asked: a list, or something other than a figure. */
function halfRead(
  used: Operation,
  slots: Slots,
  kinds: readonly Guess[],
  month: ProfitMonth,
): boolean {
  // What was done is a list of the work, whatever figure was given.
  if (used.op !== 'rank' && /\b(jobs|tasks|spent on)\b/.test(slots.text)) return true;
  if (used.op !== 'figure' || TELL.test(tidy(slots.text))) return false;
  // "How was October?" is of the profit, which is what the answer leads with.
  if (periodIn(tidy(slots.text), month.monthKey) !== null || /\bsummary\b/.test(slots.text))
    return false;
  if (measureIn(slots.text) === null && kinds[0]?.value !== 'figure') return true;
  return (
    Object.keys(used.where).length === 0 &&
    /\b(clients|customers|jobs|work|services|which|where|them|highest|lowest|most|least|best|worst)\b/.test(
      slots.text,
    )
  );
}

/**
 * What is being talked about while Mirror waits to be told which was meant. Someone may type on
 * instead of choosing, and what they had just named is then what the next question is about.
 */
export function whileAsked(used: Operation, { choices }: Asked, context: Context): Context {
  const of = 'where' in used && !isAside(used) ? used.where : null;
  const clients = new Set(
    choices.map((c) => {
      if ('advise' in c) return c.advise.where.client;
      return 'where' in c.operation ? c.operation.where.client : undefined;
    }),
  );
  const [client] = clients;
  const where =
    of && Object.keys(of).length > 0
      ? of
      : // The one that led the last answer is still "they", and the question need not be about it.
        clients.size === 1 && client !== undefined && client !== context.focus?.client
        ? { client }
        : of && clients.size === 1
          ? {}
          : null;
  return where ? { ...context, where, focus: null } : context;
}

export const NONE_OF_THESE = 'None of these';

const PLACES: [RegExp, number][] = [
  [/^(1|1st|one|first|top)$/, 0],
  [/^(2|2nd|two|second|middle)$/, 1],
  [/^(3|3rd|three|third)$/, 2],
];
const YES =
  /^(y|yes|yep|yeah|yup|ok|okay|sure|correct|right|that|that one|thats (it|right|the one)|go on|go ahead)$/;
const NO =
  /^(no|nope|none|neither|never mind|not (these|those|that)|(no )?(none|neither|not any) of (these|them|those))$/;

/**
 * Which was chosen by typing, as in "the second one". "Yes" to several of them does not say which,
 * so it is asked again. Null when something else was typed.
 */
export function picked(text: string, choices: readonly Choice[]): Choice | 'none' | 'again' | null {
  const said = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, '')
    .replace(/(?<=\w)( please| pls| thanks)$/, '')
    .trim();
  if (NO.test(said)) return 'none';
  if (YES.test(said)) return choices.length === 1 ? (choices[0] ?? null) : 'again';
  const which = said
    .replace(/^(yes|yeah|no|number|i meant?|sorry) /, '')
    .replace(/^(the|number|option) /, '')
    .replace(/(?<=\w) one$/, '')
    .trim();
  if (which === 'last') return choices.at(-1) ?? null;
  const place = PLACES.find(([p]) => p.test(which))?.[1];
  return place === undefined ? null : (choices[place] ?? null);
}
