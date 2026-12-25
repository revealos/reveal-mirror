/**
 * What Mirror suggests doing next. Every suggestion comes from a finding in the month's figures and
 * is something to check, fill in or try. It never says what to charge, whether to keep a client, or
 * anything about a member of staff.
 */
import { type Activity, type Selection, zoneParts } from '@mirror/core';
import {
  type Answer,
  answer,
  type Context,
  type Months,
  type Operation,
  scopeText,
} from './ask.ts';
import { clientText, type ExploreState, hoursText, money, phraseFor, stepText } from './explore.ts';
import {
  DOCUMENTS,
  type Insight,
  insightsIn,
  notPutAway,
  type PutAway,
  whatIfText,
} from './insights.ts';
import {
  ACTIVITY_WORDS,
  clientsIn,
  eachClient,
  interpret,
  knownIn,
  periodIn,
  SERVICE_WORDS,
  tidy,
  unknownName,
} from './interpret.ts';
import { strangeWord } from './ordinary-words.ts';
import { figuresIn, type ProfitMonth, rowsIn, withheld } from './profit.ts';
import { skipTo } from './whole-ask.ts';

export interface Suggestion {
  kind: Insight['kind'];
  /** What to do. */
  step: string;
  /** What it rests on. */
  why: string;
  slice: ExploreState;
}

/** What a suggestion may take into account besides the figures. */
export interface Known {
  /** Findings put away on this computer. "Yes, that's usual" is an answer, so it is not said again. */
  away: PutAway;
  /** A practice owner can also measure what a change did. */
  owner: boolean;
}

export const NOTHING_KNOWN: Known = { away: {}, owner: false };

const MEASURE_IT =
  'Write it down as an action in the practice review first, so that Mirror can measure what happens.';

/** The step a finding leads to. Null for one that is itself an answer. */
export function stepFor(month: ProfitMonth, i: Insight, owner: boolean): string | null {
  const { where } = i.slice;
  const what = phraseFor(month, where);
  const f = figuresIn(month, where);
  const measure = owner ? ` ${MEASURE_IT}` : '';
  switch (i.kind) {
    case 'staff-cost':
      return 'Give what an hour of staff time costs. A rough figure is enough to start.';
    case 'could-turn':
      return `Say where the ${hoursText(f?.openMs ?? 0)} that may belong to ${what} should go, before relying on its profit.`;
    case 'check-entries':
      return 'Check those entries on the timesheet before relying on these figures.';
    case 'loss':
      if (i.whatIf && DOCUMENTS.includes(i.whatIf.activity))
        return `Try one change to how papers for ${what} reach you, such as one request on a set day.${measure}`;
      return i.whatIf
        ? `Look at which mistakes on ${what} keep coming back, and where they start.${measure}`
        : `Check whether ${hoursText(f?.ms ?? 0)} is usual for ${what}. If it is, look at what was agreed for the fee.`;
    case 'over-fee':
      return `Check whether ${hoursText(f?.ms ?? 0)} is usual for ${what}. If it is, look at what was agreed for the fee.`;
    case 'split':
      return `Say how much of the fee for ${what} is for each service, so that Mirror can show which one makes money.`;
    case 'fees':
      return 'Add the missing fees, starting with the client that took the most time.';
    case 'more-time':
      return `Look at what the extra time on ${what} went on before changing anything.`;
    case 'documents':
      return `Pick the client that takes the most chasing and try one request on a set day.${measure}`;
    case 'less-recorded':
      return 'Check that Mirror is on for all the days you work, or the months can’t be compared.';
    case 'measured':
      return null;
  }
}

const suggestion = (month: ProfitMonth, i: Insight, owner: boolean): Suggestion[] => {
  const step = stepFor(month, i, owner);
  // What halving the work would free, where that can be worked out.
  const [effect] = i.whatIf ? whatIfText(month, i) : [];
  return step
    ? [
        {
          kind: i.kind,
          step,
          why: [...(i.kind === 'split' ? [`${i.title}.`] : []), ...i.facts, effect]
            .filter(Boolean)
            .join(' '),
          slice: i.slice,
        },
      ]
    : [];
};

/** Findings about the records as a whole, which hold whatever is left out. */
const WHOLE = new Set<Insight['kind']>(['staff-cost', 'less-recorded']);

const covers = (at: Selection, i: Insight): boolean => {
  const { where } = i.slice;
  if (at.except && !WHOLE.has(i.kind)) {
    // A finding that counts what was left out says nothing about the rest.
    const { client, service, activity } = at.except;
    if (client !== undefined && (where.client === undefined || where.client === client))
      return false;
    if (service !== undefined && (where.service === undefined || where.service === service))
      return false;
    if (activity !== undefined) return false;
  }
  if (at.client !== undefined && where.client !== at.client) return false;
  if (at.service !== undefined && where.service !== undefined && where.service !== at.service)
    return false;
  if (at.service !== undefined && where.service === undefined && at.client === undefined)
    return false;
  if (at.activity === undefined) return true;
  return (
    i.whatIf?.activity === at.activity ||
    (i.kind === 'documents' && DOCUMENTS.some((d) => d === at.activity))
  );
};

/** Everything worth doing about part of the month, the most useful first. */
export function suggestions(
  months: Months,
  at: Selection,
  known: Known,
  /** Someone who asks also hears of what they put off until next week. */
  asked = false,
): Suggestion[] {
  const month = months.now;
  const away = asked
    ? Object.fromEntries(Object.entries(known.away).filter(([, s]) => s.until === null))
    : known.away;
  const all = notPutAway(insightsIn(month, months.before), away, Date.now()).filter((i) =>
    covers(at, i),
  );
  // Someone with no fees in Mirror at all may only be measuring time.
  const fees = month.profit.input.clients.some((c) => c.feePence !== null);
  const last = (i: Insight) => Number(!fees && i.kind === 'fees');
  return [...all]
    .sort((a, b) => last(a) - last(b))
    .flatMap((i) => suggestion(month, i, known.owner));
}

/** Answers about these can lead somewhere. The rest are guesses, or already ask for something. */
const LEADS_ON = new Set<Operation['op']>([
  'figure',
  'rank',
  'compare',
  'part',
  'pairs',
  'drivers',
  'why',
  'no-fees',
]);
/** What an answer that could not be given has asked for already. */
const FILLS_IN = new Set<Insight['kind']>(['staff-cost', 'fees', 'split']);

/** One thing to do that belongs with an answer, or null. */
export function suggestionFor(
  operation: Operation,
  given: Answer,
  months: Months,
  known: Known,
): Suggestion | null {
  const where = 'where' in operation ? operation.where : {};
  const advice = operation.op === 'refuse' && operation.about === 'advice' && where.client;
  if (!advice && (!LEADS_ON.has(operation.op) || given.kind === 'refused')) return null;
  if ('period' in operation && operation.period !== 'now') return null;
  if (where.except) return null;
  const at = given.focus ?? where;
  // Time with no client or service: the page asks about that itself.
  if (at.client === null || at.service === null) return null;
  const found = suggestions(months, at, known);
  if (operation.op === 'no-fees') return found.find((s) => s.kind === 'fees') ?? null;
  const compared = operation.op === 'compare' && operation.assumed === true;
  const whole = compared ? figuresIn(months.now, where) : null;
  const asked =
    given.caution !== null &&
    (given.kind === 'unknown' || (whole && given.caution === stepText(months.now, whole)));
  return found.find((s) => !(asked && FILLS_IN.has(s.kind))) ?? null;
}

/** Spellings of the words below that the rest of Mirror has no need of. */
const SPELT: [RegExp, string][] = [
  [/\b(shud|shld|shuld|shoud|shd)\b/g, 'should'],
  [/\b(wat|wot)\b/g, 'what'],
  [/\bowt\b/g, 'anything'],
  [/\bwd\b/g, 'would'],
  [/\bought (we|i) (to )?/g, 'should $1 '],
  [/\b(may|might) (we|i)\b/g, 'could $2'],
  [/\bwhats\b/g, 'what is'],
  [/\brec+om+[ae]?n?d(ation)?(s?)\b/g, 'recommend'],
  [/\b(sug+est\w*|sugestion\w*)\b/g, 'suggest'],
  [/\b(priorit[iy]\w*)\b/g, 'priority'],
];

const IMPROVE =
  'fix|sort|improve|cut|reduce|lower|trim|shrink|speed|boost|turn|stop|bring|handle|deal|tackle|change|make|get|save|help|build|grow|win|claw|start|begin|run';
/** Ways of asking what to do. A question has only to contain one. */
const ASKS = [
  // "What should I do", "which should we look at first", "how can we cut", "what would you do".
  '\\b(what|where|which|how|anything|something)\\b.*\\b(should|shall|can|could|must|need to|ought to) (i|we)\\b(?! (see|find|tell|know|say|read|understand|use|enter)\\b)',
  '\\b(what|where|which|how|anything|something)\\b.*\\b(i|we) (should|can|could|must|need to|ought to|would)( be)? (do|doing|\\w+ing|look|start|change|fix|sort|raise|focus)\\b',
  '\\b(what|where|which|how)\\b.*\\b(would|do|should|can|could) (you|mirror) (do|start|look|suggest|recommend|advise|tackle|fix|change|sort|focus|raise|deal|propose|put forward|prioriti[sz]e|begin|handle)\\b',
  `\\bhow (do|would) (i|we) (go about |best |actually |properly )?(${IMPROVE})\\b`,
  '\\bwhat (do|would) (i|we) (do|change|fix|sort|tackle) (about|next|now|first|with|then|here|to (fix|improve|sort|cut))\\b',
  '\\bwhere (do|would|should) (i|we|you|it) (start|begin|go from here|be best)\\b',
  '\\b(can|could|should|must) (i|we) (do|be doing|be looking at|try|change) (anything|something|more|less|differently)\\b',
  '\\b(can|could|should|must) (anything|something) be done\\b|\\bshould (i|we) (be )?(putting|spending|pushing|put|spend|push) (more|less)\\b',
  '\\b(take|taking) (any |some )?(action|steps)\\b|\\b(sensible|useful|practical|recommended) (\\w+ )?(steps?|actions?|thing)\\b',
  // Said outright.
  '\\b(recommend|advise|advice|pointers)\\b|\\b(any|some|your|good|got|more|give me( \\w+)*) (tips?|suggest)\\b|\\b(tips?|ideas?|suggest) (for|on|about|to)\\b|\\bsuggest (some|something|a|an|what|how)\\b|\\b(suggest|ideas?|tips?)$|^(suggest|tips?|ideas?)\\b',
  '\\bnext steps?\\b|\\baction plan\\b|\\bto do list\\b|\\bpriority\\b|\\b(quick|quickest|easy|easiest|biggest) wins?\\b|\\bbest way to\\b|\\bhow to (fix|improve|cut|reduce|speed|sort|stop|save)\\b',
  '\\b(what now|now what)$|^(and |ok |so |right )*then what$|\\b(what is|whats) the plan\\b|\\b(where to (start|begin)|what to (do|fix|change|sort|tackle)|things? to (do|fix|change|sort|improve|look at)|thing worth)\\b',
  '\\bwhat( is)? next( (for|with) .*)?$|\\bwhat (do|would) you (reckon|think)$|\\bif you were (me|us)\\b|\\bhow you would (suggest|advise|recommend|handle)\\b',
  '\\bneeds? ((my|our|some|the most|most|any) )*(attention|fixing|sorting|looking at|changing|improving|help|doing)\\b',
  '\\b(what|anything|something|thing)\\b.*\\bworth (doing|fixing|a look|looking (at|into)|sorting|changing|tackling|raising|discussing|pushing|bringing up)\\b|\\bworth (pushing|doing) more\\b',
].map((p) => new RegExp(p));

/** Not Mirror's to say, about a figure, or about how to use the page. */
const LEFT = [
  // What to charge.
  '£|%|\\b\\d+ (a|per) (month|year|hour)\\b|\\b(fees?|charge|charging|quote|pricing|prices?|rates?|pays|paying|paid)\\b|\\bpay (us |me )?more\\b|\\braise (~|clients?|the clients?)(?= |$)|\\b(raising|putting) (~|clients?) up\\b',
  // What the page shows.
  '\\bhide\\b',
  // Whom to keep.
  '\\b(drop|sack|fire|dump|ditch|bin|keep|lose|leave|dropping|sacking|dumping|ditching|binning|keeping|leaving|losing) (~|(them|her|him|this client|a client|clients?)\\b)|\\b(get|getting) (shot|rid)\\b|\\bpart(ing)? (ways|company)\\b|\\blet (~|\\w+) go\\b|\\bletting (~|\\w+) go\\b|\\bworth (keeping|having)\\b|\\b(take on|hire|hiring|recruit\\w*|disengage|resign)\\b|\\bend(ing)? (things|it)\\b|\\bstop (working|acting|dealing)\\b|\\b(which|what) clients? (should|can|could|shall|must) (i|we) (cut|stop|raise|lose|drop|sack|leave)\\b|\\bless (work|time) (for|on|with) (~|clients?)',
  // Who does the work.
  '\\b(take|put|move|swap|switch) \\w+ (off|on|onto)\\b|\\b(people|person|someone|anyone|who)\\b|\\bto work (faster|harder|quicker)\\b',
  // What someone else should do, and what was done.
  '\\bshould (~|they|the client)(?= |$)|^(and |so |ok )*(did|have|has|had)\\b|\\bdo (that|it|this) for me\\b',
  '^(ok |right |great |oh |ah )*(thanks|thank you|cheers|ta|good|great|nice)\\b(?!.*\\b(what|how|where|any|which)\\b)',
  // Figures, and what happened.
  '^(and |so |ok )*(how (much|many|long|come)|why|compare|show|list|when)\\b|\\bhow (much|many|long) (did|do|does|have|has|is|was|were|would|should|time)\\b|\\b(what|which|how|where) (\\w+ ){0,2}(did|was|were|has|have)\\b|\\b(what|how) about if\\b|\\bif (?!(you were|i were|we want|i want|it was you|possible))|\\bwhat (do|does) .*\\b(mean|cost|come to|add up)\\b|\\bdo we do (for|on)\\b|\\bhow (are|is) |\\bsuggest why\\b',
  // Not an activity Mirror tells apart, so no figure can be said to be about it.
  '\\bdata entry\\b',
  // The page itself.
  '\\b(how (do|can|could|would|should) (i|we)|what (do|should|can|must) (i|we) (do|press|click|need to do) to|way (to|of)) (add|set|export|print|download|find|see|view|use|delete|switch|connect|install|turn (on|off)|rename|share|undo|log|enter|import|filter|open|close|edit|remove|get (to|back to) the)\\b',
  '\\bhow (do|can|could|would|should) (i|we) (change|fix|stop|get|check|move|correct|improve) .*\\b(month|page|view|staff cost|entry|entries|split|mirror|recording|data|settings?|names?|client on|accuracy)\\b|\\bon here$|\\b(click|press)\\b',
].map((p) => new RegExp(p));

/** Words that say how, in a request for advice, and never what it is about. */
const PLAIN = new Set(
  'attention sorting speeding reducing improving cutting lowering streamlining boosting tackling handling trimming raising worrying recommend suggest advise advice tips tip pointers priority priorities steps step action actions plan tackle focus prioritise prioritize efficiently efficient efficiency runs sensible guidance useful win wins quick quickest improve reduce lately bit lot stuff footing sound next idea ideas meeting meetings call calls review hmm seeing closed busy slow monday tuesday wednesday thursday friday'.split(
    ' ',
  ),
);
/** Where someone or something Mirror does not know would stand: "get sarah to", "tips for lunch". */
const object = (q: string, word: string): boolean =>
  new RegExp(
    `\\b(get|getting|make|making|help|helping|let|tell|ask|about|with|for|on|near|some|any|a|an|recommend|suggest) (the |our |my |a |an |some |good |decent |better )*(payroll |bookkeeping |advisory )?${word}\\b|\\b(which|what) (\\w+ )?${word} (would|do|should|can|could)\\b`,
  ).test(q);
/** The first such word, or null. */
function stranger(q: string, month: ProfitMonth): string | null {
  const known = knownIn(month);
  return (
    q
      .split(/[^\p{L}'-]+/u)
      .find((w) => strangeWord(w, (x) => known(x) || PLAIN.has(x)) !== null && object(q, w)) ?? null
  );
}

/** Whether a question that reads like a request for advice is about something else, or the page. */
export function notForAdvice(rest: string, month: ProfitMonth): boolean {
  const q = SPELT.reduce((s, [pattern, word]) => s.replace(pattern, word), tidy(rest));
  return LEFT.some((p) => p.test(q)) || stranger(q, month) !== null;
}

const EVERYTHING =
  /\b(all|every|across|overall|whole|my|our) (?:(?:of )?(?:my|our|the) )?(clients?|practice|business|firm)\b|\boverall\b|\beverything\b/;
const SAID =
  /\b(it|them|they|that one|this one|that client|this client|the same)\b|\b(fix|sort|do|change|improve|about|with|for|on|put|tackle|stop|bring|get|turn) (that|this|these|those)\b(?! (month|week|year|quarter|figures|numbers|lot))|\bof (that|those)\b/;

/** "About October", and not "margins are down since last month". */
const OTHER_MONTH =
  /\b(about|for|in|on|with|from|during) (the )?((last|previous|prior) (month|year)|january|february|march|april|may|june|july|august|september|october|november|december)\b/;
/** "About last month", "for Q3" or "in 2025", and not "up on last month". */
const OTHER_SPAN =
  /\b(about|for|in|during) (the |all of )?((last|previous|prior) (month|quarter|year)s?|q[1-4]|(19|20)\d\d)\b(?! ?(hours|hrs|quid|pounds))/;
const LEAVING_OUT =
  /\b(other than|except( for)?|apart from|aside from|besides|excluding|without|but not|not counting) ~/;
const NO_CLIENT = /\b(no|without a|unplaced|unassigned|not given a) client\b/;
const monthBefore = (now: number, zone: string): string => {
  const { year, month } = zoneParts(now, zone);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
};

/** What a request for advice covers. */
export interface Advise {
  where: Selection;
  /** How many steps have been given already. */
  skip: number;
  /** The question named nothing: `where` is only what was being talked about. */
  carried?: true;
}

/**
 * What a "What should I do?" is about, or null when it asks something else. An answer is given
 * instead when it has to ask which client was meant. `last` is the advice just given, if any.
 */
export function asksForAdvice(
  text: string,
  context: Context,
  months: Months,
  last: Advise | null = null,
  now?: number,
): Advise | { answer: Answer } | null {
  const month = months.now;
  const { found, missing, rest } = clientsIn(eachClient(text), month);
  const q = SPELT.reduce((s, [pattern, word]) => s.replace(pattern, word), tidy(rest));
  const more = last && skipTo(text, month, last.skip);
  if (last && more !== null) return { ...last, skip: more };
  if (LEFT.some((p) => p.test(q)) || !ASKS.some((p) => p.test(q))) return null;
  // The same care over people, conduct and commands as any other question.
  const read = interpret(text, context, month);
  if (read.op === 'refuse' && read.about !== 'advice') return null;
  if (missing || unknownName(rest, month)?.inside) return null;
  // Advice on something, or someone, Mirror knows nothing of: "any tips for lunch?"
  if (stranger(q, month)) return null;

  // Asked in December with November shown, "last month" is November.
  const shown =
    now !== undefined &&
    /\blast months?\b/.test(q) &&
    monthBefore(now, month.zone) === month.monthKey;
  if (OTHER_SPAN.test(q) && !shown)
    return { answer: answer({ op: 'not-here', about: 'period' }, months) };
  if (OTHER_MONTH.test(q) && !/\bnext (month|year)\b/.test(q)) {
    const when = periodIn(q, month.monthKey);
    if (when !== null && when !== 'now' && !shown)
      return { answer: answer({ op: 'not-here', about: 'period' }, months) };
  }
  const second = found.length === 1 ? clientsIn(rest.replaceAll('~', ' '), month).found : [];
  const [one] = found;
  if (one !== undefined && second.length === 0 && LEAVING_OUT.test(q))
    return { where: { except: { client: one } }, skip: 0 };
  if ('where' in read && read.where.except) return { where: read.where, skip: 0 };
  if (NO_CLIENT.test(q)) return { answer: answer({ op: 'unplaced' }, months) };
  if (found.length > 1 || second.length > 0) {
    const names = [...found, ...second].map((c) => clientText(month, c));
    const which = answer({ op: 'which', names, text }, months);
    return { answer: { ...which, next: names.map((n) => `What should I do about ${n}?`) } };
  }
  const service = SERVICE_WORDS.find(([p]) => p.test(q))?.[1];
  // "What needs fixing" asks what to do. "Errors" and "mistakes" name the work.
  const activity: Activity | undefined = /\bpaperwork\b/.test(q)
    ? 'chasing_documents'
    : ACTIVITY_WORDS.find(([p]) => p.test(q.replace(/\bfixing\b/g, ' ')))?.[1];
  const named: Selection = {
    ...(found[0] === undefined ? {} : { client: found[0] }),
    ...(service === undefined ? {} : { service }),
    ...(activity ? { activity } : {}),
  };
  if (Object.keys(named).length > 0) return { where: named, skip: 0 };
  if (EVERYTHING.test(q)) return { where: {}, skip: 0 };
  // "Margins are thin, how do I fix it?" says itself what "it" is.
  if (/\b(margins?|profits?|hours|figures|numbers|which (one|clients?))\b.*\b(it|them)\b/.test(q))
    return { where: context.where, skip: 0 };
  if (SAID.test(q)) return { where: context.focus ?? context.where, skip: 0 };
  if (last && /\b(next|else|after (that|this)|then|other)\b(?! (week|month|year))/.test(q))
    return { ...last, skip: last.skip + 1 };
  if (last) return { where: last.where, skip: 0 };
  const { where } = context;
  return Object.keys(where).length > 0 ? { where, skip: 0, carried: true } : { where, skip: 0 };
}

/** The work in a selection that lost most, though the selection as a whole may not have. */
function worstLoss(month: ProfitMonth, where: Selection) {
  if (where.activity !== undefined || where.except?.activity !== undefined) return null;
  const { except, ...at } = where;
  return (
    rowsIn(month, 'client', where)
      .flatMap(({ key, figures }) => {
        if (key === null) return [];
        const whole = { where: { ...at, client: key }, f: figures };
        if (at.service !== undefined) return [whole];
        const parts = rowsIn(month, 'service', { ...where, client: key }).flatMap((r) =>
          r.key === null ? [] : [{ where: { client: key, service: r.key }, f: r.figures }],
        );
        return except?.service === undefined ? [...parts, whole] : parts;
      })
      .filter(({ f }) => (f.contributionPence ?? 0) < 0)
      .sort((a, b) => (a.f.contributionPence ?? 0) - (b.f.contributionPence ?? 0))[0] ?? null
  );
}

/** The answer to "What should I do first?" */
export function adviceAnswer(months: Months, advise: Advise, known: Known): Answer {
  const { where, skip } = advise;
  const month = months.now;
  const base = { scope: scopeText(month, where), support: [], caution: null, slice: null };
  // Where the figures are held back, saying that nothing stands out would be untrue.
  const blocked = withheld(month, where);
  if (blocked)
    return {
      ...base,
      kind: 'refused',
      lead: blocked,
      next: Object.keys(where).length ? ['What should I do about my clients?'] : [],
    };
  const all = suggestions(months, where, known, true);
  const [first, ...others] = all.slice(skip);
  const what = phraseFor(month, where);
  if (!first) {
    const f = figuresIn(month, where);
    const fees = month.profit.input.clients.some((c) => c.feePence !== null);
    const step = fees && f && f.ms > 0 && f.contributionPence === null ? stepText(month, f) : null;
    // The figures of a small practice for each service, which a finding would have rested on.
    const held = withheld(month, { ...where, service: month.services[0]?.id ?? 'bookkeeping' });
    const chasing = month.scope === 'practice' ? '' : ' and chasing';
    if (skip > 0)
      return {
        ...base,
        kind: 'answer',
        lead: `That is everything that stands out in ${month.title}.`,
        next: ['Where did the time go?', 'How sure are you?'],
      };
    // Without a cost and a fee there is no telling, which is not the same as nothing to do.
    if (step && where.activity === undefined)
      return {
        ...base,
        kind: 'answer',
        lead: step,
        support: [`Until then Mirror can’t tell whether ${what} makes money.`],
        next: ['What would change your answer?'],
      };
    // Mirror has just said that it loses money, so "nothing stands out" would be untrue.
    if (f && f.contributionPence !== null && f.contributionPence < 0)
      return {
        ...base,
        kind: 'answer',
        lead: `Check whether ${hoursText(f.known.ms)} is usual for ${what}. If it is, look at what was agreed for the fee.`,
        support: [`It cost ${money(-f.contributionPence)} more than was charged for it.`],
        caution: 'These are things to check or try. One month can be unusual.',
        next: ['Where did the time go?', 'How sure are you?'],
      };
    const loss = worstLoss(month, where);
    if (loss) {
      const { client, service }: Selection = loss.where;
      const lost = phraseFor(month, loss.where);
      const usual = known.away[`loss|${client}|${service ?? ''}`]?.until === null;
      const cost = `${lost} cost ${money(-(loss.f.contributionPence as number))} more than was charged for it`;
      return {
        ...base,
        kind: 'answer',
        lead: usual
          ? `Nothing else in ${month.title} stands out as needing a change${Object.keys(where).length ? ` for ${what}` : ''}.`
          : `Check whether ${hoursText(loss.f.known.ms)} is usual for ${lost}. If it is, look at what was agreed for the fee.`,
        support: [usual ? `${cost}, which you said is usual.` : `${cost}.`],
        caution: usual ? null : 'These are things to check or try. One month can be unusual.',
        next: ['Where did the time go?', 'How sure are you?'],
        focus: loss.where,
      };
    }
    if (where.activity !== undefined)
      return {
        ...base,
        kind: 'answer',
        lead: `Mirror has no suggestion about ${what} in ${month.title}.`,
        support: f && f.ms > 0 ? [`It took ${hoursText(f.ms)}.`] : [],
        next: ['Where did the time go?', 'What should I do about my clients?'],
      };
    // Still worth knowing: what stands out elsewhere.
    const wide =
      advise.carried && suggestions(months, {}, known, true).length > 0
        ? adviceAnswer(months, { where: {}, skip: 0 }, known)
        : null;
    if (wide?.kind === 'answer')
      return {
        ...wide,
        lead: `Nothing in ${month.title} stands out as needing a change for ${what}. Elsewhere: ${wide.lead}`,
      };
    return {
      ...base,
      kind: 'answer',
      lead: `Nothing in ${month.title} stands out as needing a change${Object.keys(where).length ? ` for ${what}` : ''}.`,
      support: [
        `Mirror looks at fees, labour, missing details, extra time${chasing}.`,
        ...(held ? [held] : []),
      ],
      next: ['Where did the time go?', 'How sure are you?'],
    };
  }
  const at = first.slice.where;
  return {
    ...base,
    kind: 'answer',
    lead: first.step,
    support: [
      first.why,
      ...others.slice(0, 2).map((s, i) => `${i ? 'After that' : 'Then'}: ${s.step}`),
    ],
    caution: 'These are things to check or try. One month can be unusual.',
    next: [...(others.length ? ['What should I do next?'] : []), 'How sure are you?'],
    slice: first.slice,
    ...(at.client === undefined ? {} : { focus: at }),
  };
}
