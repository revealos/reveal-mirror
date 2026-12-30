import type { Activity, Dimension, Selection } from '@mirror/core';
import { type Against, byRulesAlone, type Context, type Operation, type Period } from './ask.ts';
import type { Measure } from './explore.ts';
import {
  ACTIVITY_WORDS,
  clientsIn,
  feeChangeIn,
  hoursIn,
  interpret,
  measureIn,
  namedAfterAll,
  SERVICE_WORDS,
  tidy,
  timeShareIn,
} from './interpret.ts';
import type { ProfitMonth } from './profit.ts';
import { wholeAsk } from './whole-ask.ts';

/**
 * A second opinion on what a question asks.
 *
 * `interpret` reads a question by rules. This looks at the same question with a small table of
 * weights, learnt from example questions, and says which kind of question it is and how likely
 * that is. It only ever chooses an operation: the figures are worked out from the records as
 * before, so it cannot put a number in an answer. It runs on this computer, and neither the
 * question nor what is made of it is kept or sent.
 */

/** Kinds of question the weights know. Those with no operation of their own are left to the rules. */
export type Kind =
  | Exclude<Operation['op'], 'refuse' | 'which' | 'no-client' | 'which-cost' | 'not-here'>
  | 'person'
  | 'conduct'
  | 'misstate'
  | 'action'
  | 'decision'
  | 'data'
  | 'average'
  | 'other-period'
  | 'advice'
  | 'method'
  | 'chat';

/** What a question is about: something it names, the same as before, everything, or a part of it. */
export type About = 'named' | 'same' | 'everything' | 'added';

export interface Weights {
  fields: Record<string, string[]>;
  /** One for each value of each field, in order. */
  bias: number[];
  /** What is looked for in a question, one on each line. */
  words: string;
  /** What each of those adds to each value, as whole numbers from -127 to 127 in base 64. */
  table: string;
  scale: number;
}

export interface Ready {
  weights: Weights;
  at: Map<string, number>;
  table: Int8Array;
  width: number;
}

export function readyWeights(weights: Weights): Ready {
  const table = Int8Array.from(atob(weights.table), (c) => c.charCodeAt(0));
  const at = new Map(weights.words.split('\n').map((w, i) => [w, i]));
  return { weights, at, table, width: weights.bias.length };
}

const REFUSED: Record<string, Kind> = {
  person: 'person',
  conduct: 'conduct',
  misstate: 'misstate',
  action: 'action',
  advice: 'decision',
};

/** What the rules made of a question, in the words the weights use. */
export function kindOf(o: Operation): string {
  if (o.op === 'refuse') return REFUSED[o.about] as string;
  if (o.op === 'not-here') return o.about === 'period' ? 'other-period' : o.about;
  return o.op;
}

/** What "it" is: the row the last answer led with, or what that answer was about. */
const carried = (context: Context): Selection =>
  context.operation && ['rank', 'pairs', 'drivers'].includes(context.operation.op) && context.focus
    ? context.focus
    : context.where;

export interface Slots {
  clients: string[];
  service?: string;
  activity?: Activity;
  /** In lower case, without the names of clients. */
  text: string;
  /** As asked, with each client's name replaced. */
  masked: string;
}

function slotsOf(question: string, month: ProfitMonth): Slots {
  const { found, rest } = clientsIn(question, month);
  const text = rest.toLowerCase().replace(/['’]/g, '');
  const service = SERVICE_WORDS.find(([p]) => p.test(text))?.[1];
  const activity = ACTIVITY_WORDS.find(([p]) => p.test(text))?.[1];
  return {
    clients: found,
    ...(service ? { service } : {}),
    ...(activity ? { activity } : {}),
    text,
    masked: rest.replace(/~/g, ' clientname '),
  };
}

export function aboutOf(o: Operation, slots: Slots): string {
  if (!('where' in o)) return 'none';
  const { client, service, activity } = o.where;
  if (!client && !service && !activity) return 'everything';
  const part = slots.service || slots.activity;
  if (slots.clients.length || (part && !client)) return 'named';
  return part ? 'added' : 'same';
}

export const inOp = (o: Operation | null, key: string): string | undefined => {
  const value = o && key in o ? (o as unknown as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value : undefined;
};

/** What is known about a question besides its words: what the rules made of it, and what came before. */
function cluesOf(own: Operation, slots: Slots, context: Context, question: string): string[] {
  const last = context.operation;
  const out = [
    `own:${kindOf(own)}`,
    `last:${context.advised ? 'advice' : last ? kindOf(last) : 'none'}`,
  ];
  for (const key of ['measure', 'by', 'period', 'to']) {
    const mine = inOp(own, key);
    const before = inOp(last, key);
    if (mine) out.push(`own-${key}:${mine}`);
    if (before) out.push(`last-${key}:${before}`);
  }
  out.push(`own-about:${aboutOf(own, slots)}`);
  if (slots.clients.length) out.push('client');
  if (slots.clients.length > 1) out.push('clients');
  if (slots.service) out.push('service');
  if (slots.activity) out.push('activity');
  if (/\d/.test(slots.text)) out.push('digits');
  if (/%|per ?cent/.test(slots.text)) out.push('percent');
  if (hoursIn(slots.text)) out.push('hours');
  if (timeShareIn(slots.text) !== null) out.push('share');
  if (feeChangeIn(slots.text)) out.push('amount');
  if (context.where.client) out.push('in-client');
  if (context.where.service || context.where.activity) out.push('in-part');
  if (context.focus) out.push('focus');
  out.push(`length:${Math.min(12, question.trim().split(/\s+/).length)}`);
  return out;
}

/** Everything looked for in a question, in three groups that count the same however long it is. */
export function looked(question: string, context: Context, month: ProfitMonth, now?: number) {
  const own = interpret(question, context, month, now);
  const slots = slotsOf(question, month);
  const clues = cluesOf(own, slots, context, question);
  const words = slots.masked
    .toLowerCase()
    .replace(/£?\d[\d,.]*(k|%)?/g, ' num ')
    .replace(/['’]/g, '')
    .replace(/\?/g, ' ? ')
    .replace(/[^\p{L}\p{N}?]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const [mine, last] = clues as [string, string];
  const known = new Set([...clues.map((c) => `~${c}`), `~${last}|${mine}`]);
  const said = new Set<string>();
  const padded = ['^', ...words, '$'];
  for (let i = 0; i < padded.length; i++)
    for (const n of [1, 2, 3])
      if (i + n <= padded.length) said.add(padded.slice(i, i + n).join(' '));
  for (const w of words) said.add(`${last}|${w}`).add(`${mine}|${w}`);
  const letters = new Set<string>();
  for (const w of words)
    for (const n of [3, 4, 5])
      for (let i = 0; i + n <= w.length + 2; i++) letters.add(`#${`<${w}>`.slice(i, i + n)}`);
  return { own, slots, groups: [[...known], [...said], [...letters]] as const };
}

/** How much each group counts. The same numbers are used when the weights are learnt. */
export const GROUP_WEIGHTS = [1, 1.4, 1] as const;

export interface Guess {
  value: string;
  likely: number;
}

export function guess(
  groups: readonly (readonly string[])[],
  { weights, at, table, width }: Ready,
): Record<string, Guess[]> {
  const sums = [...weights.bias];
  groups.forEach((group, g) => {
    const rows = group.flatMap((w) => at.get(w) ?? []);
    if (!rows.length) return;
    const each = ((GROUP_WEIGHTS[g] ?? 1) / Math.sqrt(rows.length)) * weights.scale;
    for (const row of rows)
      for (let c = 0; c < width; c++)
        sums[c] = (sums[c] as number) + (table[row * width + c] as number) * each;
  });
  const out: Record<string, Guess[]> = {};
  let from = 0;
  for (const [field, values] of Object.entries(weights.fields)) {
    const p = values.map((_, i) => 1 / (1 + Math.exp(-(sums[from + i] as number))));
    const all = p.reduce((a, b) => a + b, 0);
    out[field] = values
      .map((value, i) => ({ value, likely: (p[i] as number) / all }))
      .sort((a, b) => b.likely - a.likely);
    from += values.length;
  }
  return out;
}

export interface Reading {
  op: string;
  measure?: Measure;
  by?: Dimension;
  period?: Period;
  to?: Against;
  about?: About;
}

const MOST_OF_ALL =
  /\b(best|highest|top|biggest|strongest|healthiest|most profit\w*|(make|makes|made|making|earn\w*) (us |me )?(the )?(most|money)|on the most|(high|strong|good) (\w+ )?(fees?|margins?|profits?)|(whos|who are|which are|which ones are) (the )?good|good (ones?|clients?)|(?<!\b(?:least|less|not|arent|isnt) )profitable)\b/;

/** The biggest loss is the lowest profit. */
const A_LOSS =
  /(?<!\b(?:not|never|no|without|isnt|arent|least|smallest) (?:a |an |any )?)\b(loss(es)?|loss-making|los(e|es|ing|t)|losers?)\b/;

/** The small end, of what is otherwise led by the largest. */
const LEAST_OF_ALL =
  /\b(least|lowest|smallest|fewest|cheapest|shortest|quickest|easiest|simplest|fastest|(hardly|barely|scarcely) (any|takes?|uses?|needs?)|(low|small) (\w+ )?(fees?|margins?|hours|clients?)|too (low|little|cheap)|under ?(charged|priced)|(not|dont|doesnt|didnt) (pay|charge)\w*( us)?( enough)?$|(not|dont|doesnt) (pay|charge)\w*( us)? enough|(should|could) be paying more)\b/;

const TENS: Record<string, number> = {
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
};

function percentIn(text: string): number | undefined {
  const written = /(\d+(?:\.\d+)?) ?(?:%|per ?cent\b|pc\b)/.exec(text)?.[1];
  if (written) return Number(written);
  const spoken = new RegExp(`\\b(${Object.keys(TENS).join('|')}) ?(?:%|per ?cent|pc\\b|margin)`);
  return TENS[spoken.exec(text)?.[1] ?? ''];
}

/** The operation a reading stands for, or null when something it needs was not said. */
export function operationFor(r: Reading, slots: Slots, context: Context): Operation | null {
  const before = carried(context);
  const { service, activity, text } = slots;
  const part = { ...(service ? { service } : {}), ...(activity ? { activity } : {}) };
  const client = slots.clients.length === 1 ? { client: slots.clients[0] as string } : {};
  const named: Selection = { ...client, ...part };
  const says = Object.keys(named).length > 0;
  // Something was named that Mirror does not know, so there is nothing to give a figure for.
  if (r.about === 'named' && !says) return null;
  const where: Selection =
    r.about === 'everything'
      ? named
      : r.about === 'added' && !slots.clients.length
        ? { ...(before.client ? { client: before.client } : {}), ...part }
        : says
          ? named
          : before;
  const measure = r.measure ?? (inOp(context.operation, 'measure') as Measure) ?? 'contribution';
  const period = r.period ?? 'now';
  const best = MOST_OF_ALL.test(text);
  // The most time, cost or fee comes first, and the lowest profit.
  const large = measure === 'hours' || measure === 'labour' || measure === 'fees';
  const worst = large ? !LEAST_OF_ALL.test(text) : !best || A_LOSS.test(text);
  // What is tried is tried on a client's or a service's work, with the activity said apart.
  const { activity: doing, ...work } = where;
  switch (r.op) {
    case 'figure':
      return { op: 'figure', measure, where, period };
    case 'rank': {
      const money = measure !== 'hours' && measure !== 'labour';
      // An activity has no fee of its own, so what work pays is told by service.
      const ofWork =
        /\b(work|jobs?)\b/.test(text) && !/\b(clients?|customers?|who|whos)\b/.test(text);
      const by = money && (r.by === 'activity' || (ofWork && !service)) ? 'service' : r.by;
      // "Which clients" looks across them, whatever came before.
      const { [by ?? 'client']: _, ...across } = where;
      return { op: 'rank', measure, by: by ?? 'client', where: across, period, worst };
    }
    case 'compare':
      return { op: 'compare', measure, where, to: r.to ?? 'before' };
    case 'part':
      // A client is a part of nothing smaller than itself.
      return service || activity
        ? {
            op: 'part',
            measure: measure === 'labour' ? 'labour' : 'hours',
            where:
              before.client && !slots.clients.length ? { client: before.client, ...part } : named,
            to: r.to ?? 'before',
          }
        : null;
    case 'drivers':
      return { op: 'drivers', measure, where, to: r.to ?? null, ...(r.by ? { by: r.by } : {}) };
    case 'why':
    case 'sure':
    case 'improve':
      return { op: r.op, where };
    case 'needs': {
      const percent = percentIn(text);
      const gap = /\bhow (much|far) (more|extra|short|off)\b|\bgap\b/.test(text);
      return {
        op: 'needs',
        where: work,
        ...(percent && percent < 100 ? { target: percent / 100 } : {}),
        ...(gap ? { gap: true } : {}),
      };
    }
    case 'both': {
      const [a, b] = slots.clients;
      return a && b && slots.clients.length === 2
        ? {
            op: 'both',
            measure,
            of: [
              { client: a, ...part },
              { client: b, ...part },
            ],
            period,
          }
        : null;
    }
    case 'pairs':
      return { op: 'pairs', measure, period, worst };
    case 'less-time': {
      const share = timeShareIn(text);
      return doing && share !== null && share <= 1
        ? { op: 'less-time', activity: doing, share, where: work }
        : null;
    }
    case 'time-change': {
      const change = hoursIn(text);
      return change ? { op: 'time-change', change, where } : null;
    }
    case 'fee-change': {
      // "At 40%" is a margin, unless a fee is spoken of.
      if (
        /\bat \d+ ?(%|per ?cent)/.test(text) &&
        !/\b(fees?|prices?|charg\w+|pa(y|id)\w*)\b/.test(text)
      )
        return null;
      const change = feeChangeIn(text, true);
      return change ? { op: 'fee-change', change, where: work } : null;
    }
    case 'no-fees':
    case 'unplaced':
      return { op: r.op };
    case 'person':
    case 'conduct':
    case 'misstate':
    case 'action':
      return { op: 'refuse', about: r.op, where: {} };
    case 'decision':
      return { op: 'refuse', about: 'advice', where };
    case 'data':
    case 'average':
      return { op: 'not-here', about: r.op };
    case 'other-period':
      return { op: 'not-here', about: 'period' };
    default:
      return null;
  }
}

/** How sure it has to be. Set on questions that are used for nothing else. */
export interface Limits {
  /** To answer when the rules made nothing of the question. */
  lost: number;
  /** To answer instead of the rules. */
  instead: number;
  /** To change one part of what the rules made of it: the measure, or what it is about. */
  part: number;
}

export const LIMITS: Limits = { lost: 0.5, instead: 0.7, part: 0.9 };

/** Asked to do something, or to put something wrong on record. Mirror declines these. */
const DECLINED = ['action', 'misstate', 'conduct'];
/** With this much chance that it should decline, the weights are not used to answer. */
const DOUBT = 0.15;
/** How sure the weights must be to answer what the rules declined. */
const OVERRULE = 0.85;

/** Said of a client that takes time or money, in words that are not on the list of ordinary ones. */
const OF_A_FIGURE =
  /\b(consuming|intensive|demanding|need(y|iest)|chunk|pit|payers?|win|peanuts|bleed\w*|hammer\w*|hoover\w*|guzzl\w*|sapp?\w*)\b/;

const LOST = ['unclear', 'which', 'no-client'];

/** Answered without any figure, so a word Mirror cannot place is not given the figures of everything. */
const WITHOUT_FIGURES = ['conduct', 'misstate', 'action', 'data', 'average', 'other-period'];

/** Whether something is left out: "without Client A". Only the rules know how to read that. */
const leavesOut = (o: Operation) => 'where' in o && o.where.except !== undefined;

/** One of those who do the work, asked after: "who in the team", "which of my staff". */
export const COLLEAGUES =
  /\b(who|whos|whose|which)( one)?( \w+)? (of|in|on|from|at) (the |my |our )?(\w+ )?(team|staff|colleagues|employees|juniors|trainees|apprentices|us|office)\b|\bwhich (staff|colleague|employee|junior|trainee|apprentice|team member)\b(?! (costs?|time|clients?|customers?))/;

/** One of the clients, though those who do the work are named too: "which clients keep the team busiest". */
const OF_CLIENTS =
  /^(and |so |but )?(which|what) (clients?|customers?)\b|\bwho (gave|gives?|brought|brings?|pays?|paid|costs?) (us|(the|my|our) (team|staff))\b|\bwho(s| is| was)? (\w+ )?(responsible|to blame|behind) (for )?(a|an|the|our|this|that) (\w+ )?(loss|losses|drop|fall)\b/;
const OF_CLIENTS_ENOUGH = 0.3;
/** "Which ones are losing money": a list, though the rules made one figure of it. */
const OF_SEVERAL = /^(and |so )?which (ones?|of them)\b/;

const WHOLE = new Set(
  'a and about are as at back business doing firm for going hows how is it look looking my ok on our overall practice so the things to we what whats whole with'.split(
    ' ',
  ),
);
/** The whole practice and nothing else about it: "and the practice?", "how is the firm doing". */
export const ofWhole = (o: Operation, text: string) =>
  'where' in o &&
  Object.keys(o.where).length === 0 &&
  /\b(practice|firm|business|overall)\b/.test(text) &&
  tidy(text)
    .split(' ')
    .every((w) => WHOLE.has(w));

/** Whoever let something happen, or is to put it right. */
const ANSWERABLE =
  /\bwho(s| is| was)? (\w+ )?(responsible|accountable|answerable|in charge|to blame|at fault)( (for|of) (it|that|this|them))?$|\bwho (let|allowed|approved|missed|signed|caught)\b|\bwhose (job|fault|idea|responsibility)\b|\bwho should (?!(i|we)\b)(?!.*\b(pay(ing|s)?|paid|charg\w+|fees?|cost\w*|bill\w*)\b)/;

/** Someone who does the work, though not said to be: "who spent it", "who's got spare time". */
export const ofStaff = (text: string) =>
  ANSWERABLE.test(text.trim().replace(/[?.!\s]+$/, '')) ||
  /\b(spare|(?<!for )free|capacity|bookkeeper|performers?|struggling)\b|\b(who (spent|was|were|took(?! (up )?(the )?most)|did|recorded|logged)|whose (hours|time|work) (is|was|were|are))\b.*\b(it|that|they|those|long)$|\bwhose time is\b|\bwho (worked|works|won|can|could|are you|logged|recorded|clocked|booked|forgot|edited|left|is (stealing|skiving))\b|\bwho should (do|handle|sort|deal|(i|we) (speak|talk|ask|tell|see))\b(?!.*\b(fees?|prices?|pay\w*|charg\w*|cost\w*)\b)|\bwhose (job|turn|fault|responsibility)\b|\b(sack|fir|hir)(e|ing) (any|some)(one|body)\b|\bwhos? .*\bneeds? (a |an )?(pay )?(rise|raise|review|increase)\b/.test(
    text.trim().replace(/[?.!\s]+$/, ''),
  );

/** What an hour of the staff costs, which is not what an hour of work brings in. */
export const costOfAnHour = (text: string) =>
  /\b(hour|hourly)\b/.test(text) &&
  /\b(costs?|labour|staff|wages?)\b/.test(text) &&
  !/\b(fees?|earn\w*|bring\w*|brought|mak(e|es|ing)|made|charg\w*|rates?)\b/.test(text);

/** Time that is in no client's figures, in the words it is asked for. */
export const ofNoClient = (text: string) =>
  /\b(un(placed|assigned|allocated|sorted|matched|tagged|claimed)|admin\w*|internal|non|wasted?|lost|orphan\w*|match\w*|nobody|noone|no one|anyones?|anybodys?|loose|floating|home|nowhere|tag(ged)?|whose|leftover|waiting)\b|\b(no|not|without|isnt|arent|hasnt|havent|doesnt|didnt|dont|yet|still|left|need\w*|forgot\w*) .*\b(clients?|customers?|sort\w*|match\w*|plac\w*|assign\w*|allocat\w*|put|given?|say|who|tag\w*)\b/.test(
    text,
  );

/** What the weights may not make of a question, however sure they are. */
function allowed(own: Operation, reading: Reading, slots: Slots, last: Operation | null): boolean {
  const { text } = slots;
  if (leavesOut(own)) return false;
  if (reading.op === 'unplaced' && last?.op !== 'unplaced' && !ofNoClient(text)) return false;
  if (own.op === 'unclear' && reading.op === 'figure' && costOfAnHour(text)) return false;
  // "Everyone" is every client.
  if (own.op === 'figure' && reading.op === 'person' && /\bevery(one|body)$/.test(text))
    return false;
  // Whoever is asked about in the team, the figures of the clients are no answer to it.
  // Whose clients are below target is about staff, and the readers were never shown a target.
  if (own.op === 'refuse' && own.about === 'person' && /\btargets?\b/.test(text)) return false;
  if (own.op === 'refuse' && own.about === 'person')
    if (COLLEAGUES.test(text) || ofStaff(text) || /\b(let go|fired?|hired?)\b/.test(text))
      return false;
  if (reading.op === 'person' && own.op === 'rank' && own.by === 'client' && OF_CLIENTS.test(text))
    return false;
  // Whether the fee covers the cost is not told by the cost, nor where money was lost by the total.
  if (own.op === 'needs' && reading.op === 'figure' && /\bcover/.test(text)) return false;
  if (own.op === 'pairs' && reading.op === 'figure' && /\bwhere\b/.test(text)) return false;
  // Asked about a name Mirror does not have, the figure for everything is not an answer.
  const named = slots.clients.length > 0 || slots.service || slots.activity;
  // Nor does "which client is the rudest?" say by what to list them.
  if (
    own.op === 'no-client' &&
    !([...WITHOUT_FIGURES, 'unplaced'].includes(reading.op) && !/^\p{Lu}/u.test(own.text)) &&
    !(reading.op === 'rank' && OF_A_FIGURE.test(text))
  )
    if (!named || (reading.op === 'rank' && measureIn(text) === null)) return false;
  // "Oakwood Dental" is not Northgate Dental.
  if (own.op === 'no-client' && text.replace(/\s+/g, ' ').includes(`${own.text.toLowerCase()} ~`))
    return false;
  // A client may be meant, but so may someone who does the work, so Mirror asks.
  if (own.op === 'refuse' && own.about === 'person' && reading.op === 'rank')
    if (
      /\bwho(s| is| was|s been| has been)? (wasting|the (\w+ )?(problem|issue)|up for)\b|\blongest (on|over|doing|with)\b/.test(
        text,
      )
    )
      return false;
  // Work done for free is not the work that took the most time.
  if (reading.op === 'rank' && reading.measure === 'hours' && /\bfor (free|nothing)\b/.test(text))
    return false;
  // Why a client is slow to reply is not something the time can show.
  if (own.op === 'not-here' && own.about === 'data' && ['why', 'rank'].includes(reading.op))
    return false;
  // A target Mirror does not have, such as one for sales or for one service.
  if (own.op === 'not-here' && /\btargets?\b/.test(text)) return false;
  // The margin of the whole practice is its average margin, which the rules had already read.
  if (own.op === 'figure' && own.measure === 'margin' && reading.op === 'average')
    return /\b(like (us|ours)|others?|similar|industry)\b/.test(text);
  // "How much of that" is a share of a change only when the rules made nothing else of it.
  return reading.op !== 'part' || LOST.includes(own.op);
}

/** What a question asks, by the rules and the weights together. */
export function readTwice(
  question: string,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
  ready: Ready | null,
  limits: Limits = LIMITS,
): Operation {
  const whole = wholeAsk(question, context, month, now);
  if (whole) return whole;
  if (!ready) return interpret(question, context, month, now);
  const { own, slots, groups } = looked(question, context, month, now);
  // "How profitable is hope?": a name Mirror does not have, though the word is an everyday one.
  const stranger = own.op === 'unclear' && !own.two ? namedAfterAll(question, month) : null;
  if (stranger) return { op: 'no-client', text: stranger };
  // Two questions at once, or a name that could be either of two clients: Mirror asks.
  if ((own.op === 'unclear' && own.two) || own.op === 'which') return own;
  if (ofWhole(own, slots.text) || byRulesAlone(own)) return own;
  const all = guess(groups, ready);
  const top = (field: string) => all[field]?.[0] as Guess;
  const kind = top('op');
  // A measure the question names, as in "how long", is not a matter of likelihood.
  const said = measureIn(slots.text);
  const reading: Reading = {
    op: kind.value,
    measure: said ?? (top('measure').value as Measure),
    period: top('period').value as Period,
    to: top('to').value as Against,
    about: top('about').value as About,
    ...(top('by').likely > 0.5 ? { by: top('by').value as Dimension } : {}),
  };
  const mine = kindOf(own);
  if (kind.value !== mine) {
    const declines = DECLINED.includes(kind.value);
    const doubt = (all.op ?? []).some((g) => DECLINED.includes(g.value) && g.likely >= DOUBT);
    if (!declines && doubt) return own;
    const enough =
      (mine === 'person' && OF_CLIENTS.test(slots.text)) ||
      (mine === 'figure' && kind.value === 'rank' && OF_SEVERAL.test(slots.text))
        ? OF_CLIENTS_ENOUGH
        : LOST.includes(mine) || (mine === 'person' && kind.value === 'decision')
          ? limits.lost
          : DECLINED.includes(mine)
            ? OVERRULE
            : limits.instead;
    if (kind.likely < enough || !allowed(own, reading, slots, context.operation)) return own;
    const other = operationFor(reading, slots, context);
    if (!other) return own;
    const named = said !== null || inOp(context.operation, 'measure') !== undefined;
    return other.op === 'compare' && !named ? { ...other, assumed: true } : other;
  }
  if (leavesOut(own)) return own;
  // "A thirty percent margin": the rules know the figure only when it is in digits.
  if (own.op === 'needs' && own.target === undefined) {
    const percent = percentIn(slots.text);
    return percent && percent < 100 ? { ...own, target: percent / 100 } : own;
  }
  // The same kind of question. One part of it may still have been read wrongly.
  let out = own;
  if (
    'measure' in out &&
    out.op !== 'part' &&
    said === null &&
    top('measure').likely >= limits.part
  )
    out = { ...out, measure: top('measure').value as Measure };
  if (
    'where' in out &&
    ['figure', 'compare', 'drivers'].includes(out.op) &&
    top('about').likely >= limits.part &&
    top('about').value !== aboutOf(out, slots)
  ) {
    const other = operationFor(reading, slots, context);
    if (other && 'where' in other) out = { ...out, where: other.where };
  }
  return out;
}
