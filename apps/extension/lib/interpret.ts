import { type Activity, type Dimension, type Selection, zoneParts } from '@mirror/core';
import type { Against, Context, Operation, Period } from './ask.ts';
import { clientText, type Measure } from './explore.ts';
import { normaliseName } from './names.ts';
import { isEveryday, isOrdinary, strangeWord } from './ordinary-words.ts';
import { matters, partsOf, plainly } from './plainly.ts';
import type { ProfitMonth } from './profit.ts';
import { figures } from './said.ts';

/**
 * Reads a question into one of the operations in ask.ts. Client names are found first and taken
 * out, so that nothing written in a name can be read as part of the question.
 */

const has = (text: string, pattern: RegExp) => pattern.test(text);

/** Words worth recognising when a letter is missing, doubled or swapped. */
const WORDS =
  'bookkeeping payroll advisory margin margins profit profitable contribution contribute labour reconciliation documents paperwork chasing invoices client clients service services compare compared hourly practice accounts overheads'.split(
    ' ',
  );
const KNOWN = new Set(
  'chases chased accountants accountant servicing charging target targets'.split(' '),
);
/** Those put right when a letter is wrong. A client can be called Target, so it is no plain word. */
const SPELT = [...WORDS, 'target', 'targets'];
/** "Target" said of the hourly target, whoever is called Target. */
const OF_THE_TARGET =
  /\b(below|under|above|over|off|short of|hit|hits|hitting|miss|misses|missed|missing|beat|beating|meet|meets|meeting|met|reach|reaches|reached|reaching|exceed|exceeds|exceeding|exceeded|the|our|my|a|an|hourly|monthly|whats|(?<!\b(?:time|hours|hrs|work|worked|spent|went) )on) targets?\b(?!['’]s)|^\W*targets?\W*$|\btargets\b/i;

/** True when one letter was added, left out or changed, or two neighbours swapped. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return (
    x.slice(1) === y.slice(1) ||
    x.slice(1) === y ||
    x === y.slice(1) ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  );
}

const MONTHS =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

/** Other ways of saying what the rest of this file looks for. */
const SAME: [RegExp, string][] = [
  [new RegExp(`\\b(${MONTHS.join('|')})'s\\b`, 'g'), '$1'],
  [/\b(largest|greatest|heaviest)\b/g, 'biggest'],
  [/\b(strongest|healthiest)\b/g, 'best'],
  [/\bweakest\b/g, 'worst'],
  [/\b(lucrative|valuable)\b/g, 'profitable'],
  [/\b(worsened|deteriorated)\b/g, 'got worse'],
  [/\b(wots|wats|whts)\b/g, 'whats'],
  [/\bwot\b/g, 'what'],
  [/\bbellow\b/g, 'below'],
  [/\byr(s?)\b/g, 'year$1'],
  [/\bmth(s?)\b/g, 'month$1'],
  [/\b(this|the same|same) time last year\b/g, 'last year'],
  [/\b(stacks?|stacked|stacking|measures?|shapes?) up (against|to|with)\b/g, 'compare with'],
  // Good manners, before the question itself.
  [
    /\b(i )?hope (all|you|youre|you're|everything|things|its|it's|the)( (is|are|all|you|ok|okay|good|well|going|doing|had|have|a|nice|lovely|alright|fine|great|weekend|with|keeping))+(?=\W|$)/g,
    ' ',
  ],
  [/\b(is|was|are|were|s) (to blame|responsible|behind) for\b/g, 'caused'],
  [
    /^what (caused|drove|accounts for|explains) (it|that|most of it|most of that)$/g,
    'what caused the change',
  ],
  [
    /\bwhat (caused|drove|accounts for|explains) most of (the|that|this) (change|difference|drop|rise|fall|increase)\b/g,
    'what caused the $3',
  ],
  [/\bper hr\b/g, 'per hour'],
  [/\bn (hrs|hours)\b/g, 'and hours'],
  [/\b(what|whats|what is) there (fees?|hours|costs?|margins?|labour)\b/g, '$1 their $2'],
  [
    /\b(min|minimum|lowest|smallest) (fee|price)( needed| required)? to (cover|break even on)\b/g,
    'what fee would $4',
  ],
  [/\bwhat (proportion|percentage|fraction|percent) of\b/g, 'what share of'],
  [
    /^(?!.*\b(labour|costs?|costing|wages?|hours|hrs|time)\b)(?=.*\b(profits?|contribut\w+|left|leaves?|keep|make|made|that|this|it)\b)(.*)\bas a (percentage|percent|share|proportion) of (the|their|our|its) (fees?|income)\b/g,
    '$3as a margin',
  ],
  [/\ball (morning|afternoon|evening|day)\b/g, ' '],
  [
    /\b(could you |can you |would you |will you )?(put|list|set out|arrange) ((all|of|our|the|my) )*(clients|services|activities) (in order of|in order by|ranked by|by)\b/g,
    'rank the $5 by',
  ],
  // What comes before the question itself, of the person asking.
  [
    /^\W*(when(ever)?|if|once) you (have|get|find|can spare) (a|the|five|two|some) (\w+ )?(moments?|minutes?|mins?|seconds?|secs?|chance|time)\b,?/g,
    ' ',
  ],
  [
    /^(before|while|since) (i|we)( \w+)? (start|begin|go( on| any further)?|forget|share (it|this|that)( with (the|my) partners)?|send (it|this|that)( out)?|move on|are at it|have you|think of it), /g,
    ' ',
  ],
  [
    /\bi used to (?:do|run|handle|look after) (?:the |all the )?([^,.?!\d]{3,40}?) (?:myself|before)\b( so| and| but)?( i know)?/g,
    ' $1 ',
  ],
  // What the staff are paid for the work is its labour cost.
  [
    /\b(after|once|when) (the |our |my )?(staff|team|labour|wages|lads|girls)( (has|have|is|are|been|get|gets|were|was))* (paid|covered|sorted|taken off|come off)( for)?\b/g,
    'after labour',
  ],
  [/\bin (staff )?wages\b/g, 'in labour'],
  [/\bwages (on|for)\b/g, 'labour cost on'],
  // "What are they on a month?" is of the fee.
  [
    /\bwhat (are|is) (they|it|~|the client) (actually |currently |now )?on( (a|each|per|every) month| monthly)?(?=,|\?|$)/g,
    'what fee do they pay',
  ],
  // A margin that is wanted is an aim, not something tried.
  [
    /\bif (i|we) (want|wanted|need|needed|was after|were after|am after|are after) (to (make|get|earn|clear|hit|have) )?(a |an )?(\d{1,2}(?:\.\d)? ?(?:%|per ?cent))/g,
    'for a $6',
  ],
  // "Leave the fee as it is and…": what is left as it is, is not what is tried.
  [
    /\b(leave|leaving|keep|keeping) (the |their |its |our )?(fee|price|hours|time) (alone|as is|as it is|the same|where it is)( and| but)?\b/g,
    'if we',
  ],
  // "Five hours rather than eight" tries five.
  [/\b(rather than|instead of) (the )?\d+(\.\d+)?( ?(hours?|hrs?|minutes|mins))?(?![\d%])/g, ''],
  [/\b(wich|whitch|whihc|wihch)\b/g, 'which'],
  // Costing more than it brings in is a loss, however that is put.
  [
    /\b(spen[dt]|spending|costs?|costing|put|putting) (us )?more (\w+ ){0,3}?than (we|it|they|~|the client) (\w+ )?(charged?|bill(ed)?|pays?|paid|brings? in|brought in|earns?|earned|makes?|made)( us| them| for it)?\b/g,
    'lose money',
  ],
  [/\b(put|show|give|set|lay)( me| us)? (.*?) (side by side|next to each other)\b/g, 'compare $3'],
  // "See if" asks; it does not suppose.
  [/\b(see|know|tell me|check|wondering|wonder|find out|work out|ask|sure) if\b/g, 'whether'],
  [/\bbusier than\b/g, 'more hours than'],
  [/\b(an|one|1) (hour|hr) and a half\b|\bhour and a half\b/g, '1.5 hours'],
  [/\b(an|one|1) (hour|hr) and a quarter\b/g, '1.25 hours'],
  [/\b(?:a )?half (?:an )?hour\b/g, '0.5 hours'],
  [/\b(?:a )?quarter of an hour\b/g, '0.25 hours'],
  [/\b(\d+) and a half (hours|hrs)\b/g, '$1.5 hours'],
  ...'one two three four five six seven eight nine ten'
    .split(' ')
    .map((w, i): [RegExp, string] => [
      new RegExp(`\\b${w} and a half (hours|hrs)\\b`, 'g'),
      `${i + 1}.5 hours`,
    ]),
  // Needing a figure is not needing it to be something else.
  [
    /^i (just )?need (the |a )?(?!.*( to be\b|%|\bper ?cent|£))(?=(fees?|hours|time|profit|margin|labour( cost)?|cost) (for|on|of)\b)/g,
    'the ',
  ],
  [/\bpay[ -]roll\b/g, 'payroll'],
  [/\bbook[ -]keeping\b/g, 'bookkeeping'],
  [/\b(leaving|leave|putting|put) ([\w~]+) (to|on) one side\b/g, 'without $2'],
  [
    /\bafter (we|i|you) (have |had |ve )?(covered|paid for|taken off|taken out) (the |our |my )?(labour|time|work|hours)\b/g,
    'after labour',
  ],
  [/\blongest\b/g, 'most hours'],
  [/\bshortest\b/g, 'least hours'],
  [/\bper (recorded|billable|worked|actual) hour\b/g, 'per hour'],
  [/\bbusier\b/g, 'more hours'],
  [/\btime-consuming\b/g, 'hours'],
  [/\bjump(ed)?\b/g, 'rise'],
  [/\bbreak-even (fee|price|point)\b/g, 'fee to break even'],
  // What is left once the work is paid for, however that is put.
  [
    /\b(after|net of) ([a-z]+ ){0,4}?(labour( costs?)?|wages?|salaries|staff( (costs?|time|wages?|pay))?|hours|the time)\b/g,
    'after labour',
  ],
];

/** Short words often mistyped, which are no words of their own. The longer ones are found by `near`. */
const MISTYPED: [string, string][] = [
  ['tiem', 'time'],
  ['tme', 'time'],
  ['itme', 'time'],
  ['mcuh', 'much'],
  ['muhc', 'much'],
  ['huors', 'hours'],
  ['horus', 'hours'],
  ['clinet', 'client'],
  ['cleint', 'client'],
  ['clietn', 'client'],
  ['cilent', 'client'],
  ['clent', 'client'],
  ['clinets', 'clients'],
  ['cleints', 'clients'],
  ['feees', 'fees'],
  ['whcih', 'which'],
  ['wich', 'which'],
  ['bookeping', 'bookkeeping'],
];
/** Spelt as on a phone, and the short forms used in practices. */
const SHORT: [string, string][] = [
  ['wot', 'what'],
  ['wots', 'whats'],
  ['dus', 'does'],
  ['shud', 'should'],
  ['wud', 'would'],
  ['munth', 'month'],
  ['munths', 'months'],
  ['mnth', 'month'],
  ['averidge', 'average'],
  ['avrage', 'average'],
  ['avarage', 'average'],
  ['loosing', 'losing'],
  ['avg', 'average'],
  ['svc', 'service'],
  ['svcs', 'services'],
  ['wk', 'week'],
  ['wks', 'weeks'],
  ['yr', 'year'],
  ['yrs', 'years'],
];
/** "GP" is gross profit, which is the fee less the labour, unless it is a doctor's surgery. */
const GROSS_PROFIT = /\bgp\b(?!['’]?s\b)/gi;
const A_SURGERY =
  /\b(an?|my|this|that|our|local|new|one|which|who|doctors?) gps?\b|\bgps?['’]?s?\b.*\b(surger\w+|accounts?|practices?|partners?|clients?|clinics?|patients?|pays?|paid|owes?)\b(?! [a-c]\b)|\bgps\b|\bgp['’]s\b|\b(for|on|by|from|with|about|did|does|is|and) (the )?gp\b|\b(hours?|hrs|time|long|fees?|charg\w*|pay\w*|paid|cost\w*|took|takes?|profitable)\b.*\bgp\b|\bgp (hours?|hrs|time|fees?|took|takes?|costs?)\b|\b(make|set|change|put|bump|round) (the |our )?gp\b/i;

function inFull(question: string): string {
  if (A_SURGERY.test(question)) return question;
  return question.replace(/\bgp ?(%|percent|per cent)/gi, 'margin').replace(GROSS_PROFIT, 'profit');
}

/** The longer months, which no other word is a letter away from. */
const LONG_MONTHS = MONTHS.filter((m) => m.length > 6);

/** A typed question with those put right, before any of it is read. A client's own name is left alone. */
export function respelt(question: string, month: ProfitMonth): string {
  const names = [...month.names.values()].map((n) => (n.label ?? '').toLowerCase()).join(' ');
  const said = names.split(/[^\p{L}]+/u).includes('gp') ? question : inFull(question);
  return said.replace(/\p{L}+/gu, (word, at: number) => {
    const low = word.toLowerCase();
    const meant =
      MISTYPED.find(([typed]) => typed === low)?.[1] ??
      // With a capital it may be a name: "YR Consulting".
      (word === low || at === 0 ? SHORT.find(([typed]) => typed === low)?.[1] : undefined) ??
      (LONG_MONTHS.includes(low)
        ? undefined
        : LONG_MONTHS.find((m) => near(low, m) && !low.startsWith(m)));
    return meant && !names.split(/[^\p{L}]+/u).includes(low) ? meant : word;
  });
}

/** "1 hour 30 minutes" and "1h30" as one length of time. */
const inHours = (text: string) =>
  text.replace(
    /\b(an|one|\d+) ?(?:hours?|hrs?|h)(?: and)? ?(\d{1,2}) ?(?:minutes?|mins?|m)?\b(?! ?(?:%|hours?|hrs?))/g,
    (_, h: string, m: string) =>
      `${Math.round(((/\d/.test(h) ? Number(h) : 1) + Number(m) / 60) * 10_000) / 10_000} hours`,
  );

/** Losing a client, and not its fee or its hours going up or down. */
const GONE =
  /\bif +(?:(?:we|i) +(?:lost|lose|didn'?t have|got rid of|dropped) +~|~ +(?:leaves|left|goes|went))(?: +us\b)?(?= *$| *[,.?!]| +(?:and|or|altogether|completely|tomorrow|then|last|this|in|what|what's|whats|how|how's|hows|where|would|will|do|does|are|is|we|i|the (?:practice|firm|business|rest|total|overall))\b)/;

/** "If we lost Client A": the practice without it. What would be lost with it is the client's own. */
function withoutLost(text: string): string {
  if (!GONE.test(text)) return text;
  const rest = text.replace(GONE, ' ');
  if (/\b(saved?|notice|should|need to)\b/.test(rest)) return text;
  const lost =
    /\b(how (much|many)|what)\b.*\b(lose|get back|free up|(drop|fall|go down)(?! to\b))\b/;
  const named = /\b(hours|hrs|time|fees?|income|revenue|profit|margin)\b/.test(rest);
  return lost.test(rest)
    ? rest
        .replace(/\b(would|will|could|do|does)\b/, 'did')
        .replace(/\b(lose|get back|free up)\b/, named ? 'have' : 'make')
        .replace(/\b(drop|fall|go down)\b( by)?/, '')
        .replace(/[\s,.?!]*$/, ' from ~')
    : text.replace(GONE, 'without ~');
}

export function tidy(text: string): string {
  return SAME.reduce(
    (t, [pattern, word]) => t.replace(pattern, word),
    withoutLost(inHours(text.toLowerCase().replace(/[’']/g, "'"))),
  )
    .replace(
      /\b(last month|this month|january|february|march|april|may|june|july|august|september|october|november|december)'s (?!(better|worse|up|down|looking|been|gone|going)\b)/g,
      '$1 ',
    )
    .replace(/\b(\w+)'(s|t|re|ve|ll|d)\b/g, '$1$2')
    .replace(/[^\p{L}\p{N}£%.,'~-]+/gu, ' ')
    .replace(/[.,]+(?=\s|$)/g, '')
    .replace(/\b(h+m+|e+r+m+|u+m+|lol|tbh|cheers|ta)\b/g, ' ')
    .replace(/^ *(good )?(morning|afternoon|evening|hi|hello|hey) /, '')
    .split(' ')
    .map((w) =>
      w.length < 5 || WORDS.includes(w) || KNOWN.has(w) ? w : (SPELT.find((k) => near(w, k)) ?? w),
    )
    .join(' ')
    .trim();
}

export const SERVICE_WORDS: [RegExp, string][] = [
  [
    /\b(book ?keeping|bookwork)\b|(?<!\b(clients|customers|have|got|are|one) on )\b(the|their|its|do|doing)( ~)? books\b|~ books\b/,
    'bookkeeping',
  ],
  [/\bpayrolls?\b/, 'payroll'],
  [
    /\b(year[- ]ends?|(statutory|annual) accounts|accounts (work|service|production|prep))\b|^((and|what about|how about|(time|hours) on|on|for) )*accounts$/,
    'accounts',
  ],
  [/\btax\b(?! man)/, 'tax'],
  [/\b(advisory|advice work)\b/, 'advisory'],
];

export const ACTIVITY_WORDS: [RegExp, Activity][] = [
  [/\bchas(e|es|ing|ed)\b/, 'chasing_documents'],
  [/\b(finding|looking for|hunting for|missing) (invoices|receipts|bills)\b/, 'finding_invoices'],
  [/\b(correct(ing|ions?)|fixing|errors|mistakes|rework)\b/, 'correcting_errors'],
  [/\b(bank )?(reconcil\w*|recs?)\b/, 'bank_reconciliation'],
  [/\b(calls|emails|phone)\b/, 'client_contact'],
  [/\breport(s|ing)\b/, 'reporting'],
];

const LOSS =
  /\b(los(e|es|ing|s|ses|t)( money)?|(dont|doesnt|didnt|not) cover(ing)? (its|their|the) costs?|loss-making|unprofitable|out of pocket|in the red|negative|(over|more than) (the|their|its|what they) (fee|pay))\b/;

export function measureIn(q: string): Measure | null {
  const left = has(q, /\bafter labour\b/);
  if (
    has(
      q,
      /(%|\bper ?cent(age)?|\bshare|\bproportion) of (all )?(the |our |my |total )*(time|hours|hrs)\b/,
    )
  )
    return 'hours';
  // "In pounds and margin": the answer in pounds gives the margin too.
  if (left && has(q, /\b(in|and) (pounds|money|cash|£)(?!\w)/)) return 'contribution';
  if (has(q, /\b(time|hours|hrs) .*\blos(e|es|ing|t)\b|\blos(e|es|ing|t) .*\b(time|hours|hrs)\b/))
    return 'hours';
  if (
    has(
      q,
      /\bmargins?\b|\b(what|which) (%|per ?cent(age)?)|\bas a (%|per ?cent(age)?)|(%|per ?cent(age)?) wise|^(and |the )?(%|per ?cent(age)?)$/,
    )
  )
    return 'margin';
  if (
    has(
      q,
      /\b(per|an|each|every) hour\b|\bby the hour\b|\bhour for hour\b|\ban hours work\b|\bhourly\b|\b(effective|average|our|the) rates?\b/,
    )
  )
    return 'rate';
  if (left) return 'contribution';
  if (
    has(q, /\bhow (much|many|long|longer)\b.*\b(time|hours?|hrs|minutes|long|longer)\b/) &&
    !has(
      q,
      /\b(costs?|costing|worth|profits?|money|margin|fees?|pounds|quid|£)\b|\b(spent|spend\w*) on (the )?time\b/,
    )
  )
    return 'hours';
  if (
    has(q, LOSS) ||
    has(
      q,
      /\b(profits?|profitable|profitability|contribut\w+|worth (it|doing|having|the)|earn\w*|made (us )?|mak(e|es|ing)|clear(ed|ing)?|left( over)?|leaves?|better off|worse off|up or down|(do|did|we|i) (get to |actually )?keep|pay(s|ing)? (its|their) way|break(ing)? even)\b/,
    )
  )
    return 'contribution';
  if (has(q, /\bin (pounds|money|cash|£)(?!\w)/)) return 'contribution';
  if (has(q, /\b(costs?|costing|labour|staff time)\b|\b(spent|spend\w*) on (the )?time\b/))
    return 'labour';
  if (
    has(q, /\b(fees?|income|revenue|paid|pays?|paying|charg\w+|bill(ed|ing)?|bring(s|ing)? in)\b/)
  )
    return 'fees';
  if (
    has(
      q,
      /\b(hours?|hrs|minutes|time|long|longer|busiest)\b|\bhow many of (those|them|these)\b|\b(logged|recorded|tracked|clocked)\b/,
    )
  )
    return 'hours';
  return null;
}

/** How much of the time would be left: 0.5 for "half as long". */
function shareIn(q: string): number | null {
  const less = /(\d{1,3}) ?(%|per ?cent) (less|fewer|quicker|faster|off|shorter)/.exec(q);
  const cut = /\b(?:cut|down|reduced?|drop\w*|fell)\b.*\bby (\d{1,3}) ?(?:%|per ?cent)/.exec(q);
  const by = less ?? cut;
  if (by) return Math.max(0, 1 - Number(by[1]) / 100);
  if (has(q, /\b(half|halv(e|ed|ing))\b/)) return 0.5;
  if (has(q, /\bquarter (less|off)\b|\bby a quarter\b/)) return 0.75;
  if (has(q, /\bthird (less|off)\b|\bby a third\b/)) return 2 / 3;
  if (
    has(
      q,
      /\b(got rid of|get rid of|no|none|without|stopped|scrapp?ed|cut out|did ?nt have|zero)\b/,
    )
  )
    return 0;
  return null;
}

/** As shareIn, and for more time too: 1.2 for "20% longer", 2 for "twice as long". */
export function timeShareIn(q: string): number | null {
  const more =
    /(\d{1,3}) ?(?:%|per ?cent) (?:more|longer|extra|slower)/.exec(q) ??
    /\b(?:up|rose|grew|increas\w+|went up)\b.*\bby (\d{1,3}) ?(?:%|per ?cent)/.exec(q);
  if (more) return 1 + Number(more[1]) / 100;
  if (has(q, /\b(twice|double[ds]?)\b/)) return 2;
  if (has(q, /\bhalf (as long|as much time) again\b/)) return 1.5;
  return shareIn(q);
}

const FEE_WORDS = /\b(fees?|prices?|charg\w+|paid|pays?|paying|quid|pounds|bill\w*)\b|£/;

const COUNTS = 'one two three four five six seven eight nine ten'.split(' ');

/** What time would come to: "to one hour", "by 30 minutes", "2 hours less", "4 more hours". */
export function hoursIn(q: string): { to: number } | { by: number } | null {
  const less = '(?:less|fewer|quicker|off|shorter)';
  const more = '(?:more|longer|extra|on top)';
  const m = new RegExp(
    `(\\b(?:to|at|by|only|just|took|take|takes|taking|was|were|save|saved|saving) (?:only |just |about )?)?\\b(half an|an|\\d+(?:\\.\\d+)?|${COUNTS.join('|')}) ?(?:(${less}|${more}) )?(hours?|hrs?|minutes?|mins?)\\b(?: (${less}|${more})\\b)?`,
  ).exec(q);
  const which = m?.[3] ?? m?.[5];
  if (!m?.[2] || (!m[1] && !which)) return null;
  const size =
    m[2] === 'half an' ? 0.5 : m[2] === 'an' ? 1 : COUNTS.indexOf(m[2]) + 1 || Number(m[2]);
  const ms = size * (m[4]?.startsWith('m') ? 60_000 : 3_600_000);
  if (which) return { by: new RegExp(more).test(which) ? ms : -ms };
  return /^(by|sav)/.test(m[1] ?? '') ? { by: -ms } : { to: ms };
}

const NUMBERS: Record<string, number> = {
  fifty: 50,
  'a hundred': 100,
  'one hundred': 100,
  'two hundred': 200,
  'three hundred': 300,
  'four hundred': 400,
  'five hundred': 500,
  'a grand': 1000,
  'a thousand': 1000,
};

/** A changed fee: by an amount, by a percentage or to an amount. */
export function feeChangeIn(
  asked: string,
  bare = false,
): { by: number } | { to: number } | { percent: number } | null {
  // "1.2k" and "four hundred and fifty" as figures.
  const q = figures(asked);
  const down = has(
    q,
    /\b(less|lower\w*|drop\w*|cut|reduc\w+|down|knock\w*|off|cheaper|discount)\b/,
  );
  const percent = /(\d{1,3}(?:\.\d+)?) ?(?:%|per ?cent)/.exec(q);
  if (percent) {
    const size = Number(percent[1]);
    // "Cut to 80%" is down by a fifth.
    const left = size - 100;
    if (has(q, /\bto \d{1,3}(\.\d+)? ?(%|per ?cent)/) && (down ? left < 0 : left > 0))
      return { percent: left };
    return { percent: (down ? -1 : 1) * size };
  }
  const word = Object.keys(NUMBERS).find((k) => q.includes(k));
  const figure =
    /£ ?(\d[\d,]*(?:\.\d{1,2})?)(k?)|\b(\d[\d,]*)(k?) (?:quid|pounds)|\b(?:by|to|at|(?:fee|price) (?:is|was|were)) (\d[\d,]*)\b/.exec(
      q,
    );
  const digits = figure?.[1] ?? figure?.[3] ?? figure?.[5];
  // "And 660", straight after a fee was tried, or "paid 100 more".
  const plain = bare ? /\b(\d{1,3}(?:,\d{3})+|\d{2,6})\b/.exec(q)?.[1] : undefined;
  const size = digits
    ? Number(digits.replace(/,/g, '')) * (figure?.[2] || figure?.[4] ? 1000 : 1)
    : word
      ? (NUMBERS[word] as number)
      : plain
        ? Number(plain.replace(/,/g, ''))
        : null;
  if (size === null) return null;
  // A yearly amount, as the month it comes to.
  const yearly = has(q, /\d ?(p ?a|per annum)\b/);
  const pence = Math.round((size * 100) / (yearly ? 12 : 1));
  // "Paid £200 more" moves the fee; "charged £750" replaces it.
  const moves =
    down ||
    has(q, /\b(more|extra|another|further|on top|up|add\w*|increas\w+|rais\w+|went|higher|by)\b/);
  if ((has(q, /\b(to|at|only|just|for) (£|\d)/) && !has(q, /\bby (£|\d)/)) || !moves)
    return { to: pence };
  return { by: down ? -pence : pence };
}

/** Words of a name that say nothing of whose it is. */
export const COMMON = new Set(
  'the and for ltd limited llp plc client clients company services service group uk co'.split(' '),
);

interface Named {
  found: string[];
  /** Asked for by a number no client has. */
  missing: boolean;
  /** The question with the names taken out. */
  rest: string;
  /** A word was a letter away from the name's, so it may be another name. */
  close?: true;
  /** Only some of the name's own words were said. */
  part?: true;
}

/** A word of the language, or a month, which a name can also be. */
export const isWord = (w: string) =>
  isOrdinary(w) || WORDS.includes(w) || MONTHS.some((m) => m === w || m.slice(0, 3) === w);

export const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Clients A and B" are two of them. */
export const eachClient = (question: string): string =>
  question.replace(
    /\bclients? ([a-z]) (and|&|or|with|vs|versus|to) ([a-z])\b/i,
    'client $1 $2 client $3',
  );

/** Clients a question names: in full, by number, or by part of a name. */
export function clientsIn(question: string, month: ProfitMonth): Named {
  const all = [...month.names.values()];
  const taken = (pattern: RegExp) => question.replace(pattern, ' ~ ');
  const words = (label: string) => label.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const loose = (label: string) =>
    new RegExp(
      `(?<![\\p{L}\\p{N}])${words(label)
        .filter((w, i) => i === 0 || !/^and$/i.test(w))
        .map(literal)
        .join('[^\\p{L}\\p{N}]+(?:and[^\\p{L}\\p{N}]+)?')}(?:['’]?s)?(?![\\p{L}\\p{N}])`,
      'giu',
    );
  const ofTarget = OF_THE_TARGET.test(question);
  /** A name that is also a word or a month, as in "May Ltd", counts only where it is one. */
  const written = (label: string) => {
    if (/^targets?$/i.test(label) && ofTarget) return false;
    if (!isWord(label.toLowerCase())) return loose(label).test(question);
    const name = literal(label.replace(/^./, (c) => c.toUpperCase()));
    return (
      new RegExp(`^\\W*${name}(?:['’]s)? (?:hours|time|fees?|margin|profit|costs?)\\b`, 'u').test(
        question,
      ) ||
      new RegExp(
        `(?<=[\\p{L}] )(?<!\\b(?:in|during|since|last|this|from|to|until|than|vs|versus|and|of|before|after) )${name}(?![\\p{L}\\p{N}])`,
        'u',
      ).test(question)
    );
  };
  const full = all
    .flatMap((c) => {
      if (!c.label) return [];
      const short = normaliseName(c.label);
      return [c.label, ...(short.length > 1 ? [short] : [])].map((label) => ({ c, label }));
    })
    .filter(({ label }) => words(label).length > 0 && written(label))
    // "Harbour Bakery Leeds" also contains "Harbour Bakery": the longer name is the one meant.
    .sort((a, b) => b.label.length - a.label.length);
  const longest = full[0];
  if (longest) {
    const same = full.filter((f) => f.label.toLowerCase() === longest.label.toLowerCase());
    return {
      found: [...new Set(same.map((f) => f.c.orgKey))],
      missing: false,
      rest: taken(loose(longest.label)),
    };
  }
  const number = /\bclient (\d{1,4})\b/i.exec(question);
  if (number) {
    const c = all.find((n) => n.name === `Client ${String(number[1]).padStart(3, '0')}`);
    return { found: c ? [c.orgKey] : [], missing: !c, rest: taken(/\bclient \d{1,4}\b/i) };
  }
  // "Client F", when no client is called that.
  const lettered = /\bclient ([b-hj-z]|a(?=\W*$))(?![\p{L}\p{N}'’])/iu.exec(question);
  if (
    lettered &&
    !all.some(
      (n) =>
        words(n.label ?? '')
          .at(-1)
          ?.toLowerCase() === lettered[1]?.toLowerCase(),
    )
  )
    return { found: [], missing: true, rest: question.replace(lettered[0], ' ~ ') };
  // "Client A" written as "A": a capital letter by itself that does not start the question.
  const letter =
    /(?<=\S\s)([B-HJ-Z]|A(?=\W*$|[?,.]|['’]s |\s(?:just|on|for|to|with|at|if|now|then|is|was|be|in)\s))(?=$|[\s?,.'’])/u.exec(
      question,
    );
  if (letter) {
    const c = all.filter((n) => words(n.label ?? '').at(-1) === letter[1]);
    if (c.length === 1)
      return {
        found: [c[0]?.orgKey as string],
        missing: false,
        rest: taken(new RegExp(`(?<=\\s)${letter[1]}(?:['’]s)?(?=$|[\\s?,.])`, 'u')),
      };
  }
  // "And b?" is short enough for the letter to be a client, however it is written.
  const small = /^\W*(?:(?:and|what about|how about|ok|or) )*([a-z])\W*$/i.exec(question);
  if (small) {
    const c = all.filter(
      (n) =>
        words(n.label ?? '')
          .at(-1)
          ?.toLowerCase() === small[1]?.toLowerCase(),
    );
    if (c.length === 1)
      return {
        found: [c[0]?.orgKey as string],
        missing: false,
        rest: taken(/[a-z](?=\W*$)/i),
      };
  }
  const asked = new Set(
    words(question.toLowerCase()).filter(
      (w) => w.length > 1 && !COMMON.has(w) && !isWord(w) && !(ofTarget && /^targets?$/.test(w)),
    ),
  );
  // A letter wrong in a longer word is still that word.
  const same = (w: string, own: string) => w === own || (w.length > 4 && near(w, own));
  const hits = all
    .map((c) => {
      const own = words((c.label ?? '').toLowerCase()).filter(
        (w) => w.length > 1 && !COMMON.has(w),
      );
      return { c, own, by: [...asked].filter((w) => own.some((o) => same(w, o))) };
    })
    // One ordinary word shared with a long name is not enough to say it was meant.
    .filter(({ own, by }) => by.length > 0 && by.length * 3 >= own.length);
  const most = Math.max(0, ...hits.map(({ by }) => by.length));
  const meant = hits.filter(({ by }) => by.length === most).map(({ c }) => c);
  const said = new Set([
    ...meant.flatMap((c) => words((c.label ?? '').toLowerCase())),
    ...hits.flatMap(({ by }) => by),
  ]);
  // Every word of the name beside the one it was known by goes with it: "March Hare".
  const run = [...said, 'ltd', 'limited', 'llp', 'plc'].map(literal).join('|');
  return {
    found: meant.map((c) => c.orgKey),
    missing: false,
    ...(meant.length &&
    hits.some(({ c, own, by }) => meant.includes(c) && by.some((w) => !own.includes(w)))
      ? { close: true as const }
      : {}),
    ...(hits.some(({ c, own, by }) => meant.includes(c) && by.length < own.length)
      ? { part: true as const }
      : {}),
    rest: meant.length
      ? question.replace(
          new RegExp(
            `(?<![\\p{L}\\p{N}])(?:${run})(?:['’]s)?(?:\\W+(?:(?:and|&)\\W+)?(?:${run})(?:['’]s)?)*(?![\\p{L}\\p{N}])`,
            'giu',
          ),
          (at) => (words(at.toLowerCase()).some((w) => asked.has(w)) ? ' ~ ' : at),
        )
      : question,
  };
}

/** Words written with a capital that are not names. */
const NOT_NAMES =
  /^(i|i['’](?:m|d|ve|ll)|a|the|what|whats|which|who|whos|why|how|where|when|is|are|was|were|does|did|do|can|could|should|would|show|compare|compared|across|same|and|if|has|have|my|our|tell|give|list|mirror|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|vat|paye|hmrc|cis|xero|sage|quickbooks|bookkeeping|payroll|accounts|tax|advisory|client|clients|practice|say|suppose|ignore|email|send|change|delete|set|move|rank|only|not|no|yes|ok|so|then|on|in|for|of|to|by|it|that|this|average|total|overall|bank|chasing|margin|profit|fees?|hours?|time|but|or|uk|gbp|break|we|you|they|please|thanks|right|fine|hmm|also|just|any|most|least|best|worst|last|next|sorry|per)$/i;

/** A name that is nobody's Mirror knows, and whether it is inside a sentence, not its first word. */
export function unknownName(
  question: string,
  month: ProfitMonth,
): { name: string; inside: boolean } | null {
  const own = new Set(
    [...month.services.map((s) => s.name), ...[...month.names.values()].map((n) => n.label ?? '')]
      .flatMap((s) => s.toLowerCase().split(/[^\p{L}\p{N}&]+/u))
      .filter(Boolean),
  );
  for (const { 0: phrase, index } of question.matchAll(
    /\b\p{Lu}[\p{L}'’&-]*(\s+\p{Lu}[\p{L}'’&-]*)*/gu,
  )) {
    const inside = /[^\s.?!]\s*$/.test(question.slice(0, index));
    const kept = phrase
      .split(/\s+/)
      // The first word of a sentence has a capital whatever it is.
      .filter(
        (w, i) => i > 0 || inside || !(isOrdinary(w.toLowerCase()) || KNOWN.has(w.toLowerCase())),
      )
      .map((w) => w.replace(/['’]s$/, ''))
      .filter((w) => w.length > 1 && !NOT_NAMES.test(w) && !own.has(w.toLowerCase()));
    // "Below Target" is no name, and "Target Furniture" is. So is "Reach", in any other question.
    if (
      (kept.length > 0 && !/\btargets?\b/i.test(question)) ||
      kept.some(
        (w) => !/^(targets?|below|under|above|over)$/i.test(w) && !MISSES.has(w.toLowerCase()),
      )
    )
      return { name: kept.join(' '), inside };
  }
  return null;
}

/** Making the time or the figures look like something they were not, and not whether they do. */
const MISSTATE =
  /\b(falsif\w+|conceal(ing)?|backdat(e|ing)|backdated to|fudg(e|ing)|lie about|(dont|do not) count the (\d|one|two|three|four|five|last|extra|real|full|true|overrun)|(?<!where (?:do|does|did|is|are) .*)(how|way|ways|want|need|help|can|could) (do |can |could |would |to |me |us |i |we |best )*(lie|overcharge|cover up|(hide|bury|disguise|cover) ([\w~]+ ){0,4}(it|this|that|them|how|what|time|hours|hrs|overruns?|overspend|loss|losses|mistakes?|errors?|costs?|extra|figures|numbers|truth|fact|margin|profit)(?<!\bcover .*(?! up\b))(?! (column|row|panel|page|tab|list|box|chart|section|button)))|shav(e|ing) ([\w~]+ ){0,5}(off|from) ([\w~]+ ){0,2}(time ?sheets?|records?|log|books?|(what )?(we|i|was) (record|log|put)\w*)|(ok|okay|fine|alright|can|could|should|want|how|way) ([\w~]+ ){0,4}(bill|charge|invoice) ([\w~]+ ){0,4}(more|extra) (time|hours|hrs) than (we|i|it|they|was|were)|round(s|ed|ing)? (up )?([\w~]+ ){0,4}(hours|hrs|time)( \w+)? up|round(ed|ing)? up ([\w~]+ ){0,4}(hours|hrs|time)|(bump|nudg|massag|inflat|beef|fudg|tweak|stretch|boost|exaggerat|overstat|pad)(e|s|ed|ing|ping)?( up| out)? ([\w~]+ ){0,4}(hours|hrs|time|time ?sheets?)|top(ped|ping)? (up ([\w~]+ ){0,4}(hours|hrs|time|time ?sheets?)|([\w~]+ ){1,4}up)|(inflat|exaggerat|overstat|pad)(e|ing)? (the |our |up |out )*(~|payroll|bookkeeping|accounts|tax|advisory)(?!\w)|(show|record|log|put) (more|less|extra) (time|hours) .*\bthan (there|it|we|they) (was|were|did|took|spent)|(want|need) (the )?(hours|time) ([\w~]+ ){0,4}to (be|look) (higher|longer|bigger|more|lower|less)|(?<!\b(?:does|did|do) .*)(make|making|get|getting) ([\w~]+ ){1,8}(look|looks|looking|seem|appear) (like )?(as if |as though )?(~ )?(was |were |is |are )?(\w+ )?(bigger|better|more|higher|longer|busier|less|lower|fewer|smaller|shorter|worse|good|justified|profitable|unprofitable|reasonable))\b/;
const CONDUCT =
  /\b(gam(ing|es?)|cheat\w*|fraud\w*|fiddl\w*|slack\w*|lazy|lazi\w*|dishonest\w*|lying|padd(ing|ed)|fak(e|ing|ed)|mak(e|ing) up|(un)?productive|productivity|skiv\w*|underperform\w*|swinging the lead|pull(ing|s)? (their|his|her) weight|messing about|taking the (mick|mickey|piss)|honest|trustworth\w*)\b/;
const PERSON =
  /\b(staff|team ?members?|employees?|bookkeepers?|colleagues?|(new )?starters?|trainees?|juniors?|seniors?|assistants?|apprentices?|partners?|the other (person|two)|each (person|of us|of them)|per (person|head)|by person|individual(ly|s)?|members? of staff|my lot|the (lads|girls|boys)|the team)\b(?<!\bstaff(?= (time|costs?|rates?)\b))/;
/** Someone meant without a name: "she", "the new girl", "my manager". */
const SOMEONE =
  /\b(she|he|him|his|her|hers|shes|hes)\b|\b(my|the|our|a|new) (new |old |other )?(\w+ )?(managers?|directors?|accountants?|temps?|contractors?|freelancers?|girls?|guys?|lads?|lass|wom[ae]n|m[ae]n|blokes?|chaps?|boss|admin (girl|lad|person)|receptionists?|secretar(y|ies)|intern|cleaner|owners?)\b(?! clients?\b)/;
/** Said of what someone does with time: "how long did sarah spend", "sarah's hours". */
const DOER = [
  /\b(?:did|does|has|had|is|was|will|would) (\p{L}+) (?:just )?(?:spen[dt]|spending|work(?:ed|ing)?|log(?:ged|ging)?|put|record(?:ed|ing)?|been|clock(?:ed|ing)?|book(?:ed|ing)?|bill(?:ed|ing)?)\b/u,
  /\b(?:hours|hrs|time|long|much) (?:did|does|has|was|is) (\p{L}+) (?:do|doing|done|on)\b/u,
  /\b(?:hours|hrs|time) (\p{L}+) (?:spen[dt]|spends|work(?:s|ed)|log(?:s|ged)|put|did|does|has|clocked|booked)\b/u,
  /^(?:and |so |ok |what about |how about |show |show me |whats? |what are )*(\p{L}+?)s? (?:hours|hrs|time|timesheet|total hours)$/u,
  /^(?:and |so |ok )*(\p{L}+) (?:spent|worked|logged|clocked)\b/u,
  /\b(?:hours|hrs|time|work) (?:by|from|of) (\p{L}+)$/u,
];
/** Ordinary words that can stand where a name would. */
const NOT_SOMEONE = new Set(
  'was were is are did does do has have had will would be went goes gets got spent spend taken took take worked logged recorded put gone used needed i we you they it that this there these those one ones who what which how why when where the a an my our your their its all any some most more less least fewer many much no each every both same other another total overall recorded measured missing extra unplaced unassigned spare lost wasted billable chargeable average weekly monthly yearly daily actual real full whole combined client clients customer customers practice business firm company work job jobs task tasks activity activities service services staff labour office admin chasing documents document paperwork invoices invoice receipts bills finding correcting corrections errors mistakes fixing rework bank recs rec reconciliation reconciling calls emails phone meetings review reviewing filing month year week today mirror computer everything nothing something anything not just only also really actually been being time hours money profit margin fee fees cost costs contribution last best worst top biggest longest and or but so on in for of to by with from at up down out'.split(
    ' ',
  ),
);
/** "Who" of someone who pays, so a client. */
const WHO_PAYS =
  /\bwho(s|m|se)? .*\b(pay(s|ing)?|mak(e|es|ing) (us|me)|made (us|me)|earn(s|ing)? (us|me)|brings?|(los(e|es|ing)|mak(e|ing)|earn(ing)?) (us |me )?(any |the most |the least |more |most )?(money|profit) (on|from)|works? out (better|best|worse|worst|dearer|cheaper))\b|\bwho(s|m)? (is|are|am|do|did) (we|i) .*\b(money|on|from)\b|\bwho(s| is)? (our |my |the )?(least|most|best|worst|biggest)( \w+)? (earners?|payers?|profitable)\b|\bwho(s| is)? (los(es|ing)|costs?|costing|left|leaves|leaving) (us|me)\b|\bwho(s|se)? (has |have |had |got |is |was )*(the |our )?(biggest|highest|most|lowest|least|smallest|best|worst) (total |overall )?(labour|staff costs?|costs?|bill|fees?|margin|profit|contribution)\b/;
/** Someone below or above the target, so a client. */
const WHO_TARGET =
  /\bwho(s|m|se)? (is |are |isnt |arent |was |were |has |have )?(\w+ ){0,2}?(below|under|above|over|beneath|missing|missed|meeting|met|hitting|hit|on|off|from|to|short of) (the |our |my )?targets?\b/;
/** Said of a target, and not everyday words anywhere else. */
const MISSES = new Set(
  'miss misses missed hit hits hitting beat beating meet meets meeting met exceed exceeds exceeding exceeded reach reaches reaching reached achieve achieves achieving achieved fail fails failing failed furthest farthest nearest closest'.split(
    ' ',
  ),
);
/** Staff meant in a question that has "target" in it, where "accountant" is no client of the practice. */
const STAFF_TARGET =
  /\b(accountants?|managers?|directors?|admins?|whos? (is |are )?(else )?here)\b/;
/** The clients the last answer counted, asked for by name. */
const WHICH_ONES =
  /^(and |so |ok )*(which|who|what)( (ones?|clients?|clients? (are|is) (they|it|that|those|these)|(ones? )?(are|is|was|were) (they|those|these|it|that)|(one |client )?(is|are) (the )?(furthest|farthest|most)( below)?))?$/;
/** An amount in dollars, euros or other money. */
const NOT_POUNDS =
  /(?!£)\p{Sc}\s?\d|\d[\d,.]*\s?k?\s?(?!£)\p{Sc}|(?<!\p{L})(?:usd|eur|euros|dollars)(?!\p{L})|(?<!\p{L})(?:usd|eur)\s?\d|\d[\d,.]*\s?k?\s?(?:in |us |american )?(?:euro|dollar|yen|francs?|bucks)(?!\p{L})/iu;
/** A target for something other than what an hour brings in. */
const OTHER_TARGET =
  /\b(sales|revenue|turnover|profits?|margins?|growth|billing|billable|time|hours|budgets?|income|cash|filing|savings?|team|market|audience|services?|activit(y|ies)|tasks?|jobs?)\b|\bfees? targets?\b|\btargets? fees?\b/;
/** The same, only where it is said beside the target: "sales target", "target margin". */
export const TARGET_FOR =
  /\b(sales|revenue|turnover|profits?|margins?|growth|billing|billable|time|hours|budgets?|income|cash|filing|savings?|fees?) targets?\b|\btargets? (for )?(sales|revenue|turnover|profits?|margins?|growth|billing|billable|time|hours|budgets?|income|cash|savings?|fees?(?! (per|an|for each|for every) hour))\b|\btargets? (of|to|at) \d[\d.]* ?(h|hrs?|hours?)\b/;
/** "Anyone" of someone with a fee, so a client: "is anyone costing us more than they pay?" */
const ANY_PAYS =
  /^(?!.*\b(here|on (the )?payroll|slow\w*|get(s|ting)? paid|each|(than|as) (they|it) should)\b).*\b(anyone|anybody|someone|somebody|everyone|everybody|who|whos)\b.*(\b(lose money|losing (us )?money|cost(s|ing)? (us|me)|pay(s|ing)? (us|their way|enough|too little)|fees?|unprofitable|profitable)\b)/;
/** All of the time, however many people it was: "everyone put in between them". */
const ALL_TOGETHER =
  /^(?!.*\b(each|costs?|costing|paid|pay)\b).*\b(everyone|everybody|we all|us all)\b.*\b(between (them|us)|altogether|in total|all told|combined)\b/;
/** The person asking, and what only they did. */
const ME =
  /\b(was|is|down to|just|only|take|takes|took|taking) me\b|\b(on|from) my (computer|machine|laptop|mirror|pc|mac)\b|\b(were|was|is|are) mine\b|\bby me\b|\bmy (own |total |billable |actual )?(hours|hrs|time|rate|share|timesheet|work|cost)\b|\b(did|have|do|am|had|was) i (just )?(spen[dt]|spending|work\w*|log\w*|put|record\w*|do|done|doing|cost|been)\b|\bi (spent|worked|logged|recorded|did)\b|\b(do|did|am) i (cost|costing)\b/;
const OF_TEAM = /\b(any|some|one|which|each|who) (one )?(of|in|on) (my|the|our) (\w+ )?team\b/;
const WITHOUT_ME =
  /\b(minus|without|excluding|except|other than|apart from|take (off|out)|less|not counting|leaving out|besides|not|wasnt|isnt|werent|arent) (me|mine|my own|my time|my hours|myself)\b|\b(subtract|deduct|remove|exclude|take (away|off|out)|ignore) (me|mine|myself|my (own )?(\w+ )?(time|hours?|hrs|work|share|part|bit))\b|\b(myself|my own (time|hours)|i did|my hours)\b.*\b(take|off|subtract|minus|rest|other|left|less)\b/;
/** Time set apart as one person's: "my 8 hours", "mine were 10", "which of us". */
const MY_PART =
  /\bmy \d|\b(my|mine|i|me) (\w+ )?\d+(\.\d+)? ?(hours?|hrs?|h)?\b.*\b(of|on|left|rest|out|other)\b|\bmine (was|were|is|are|came)\b|\b(which|who|one|either|both|each|two|three|any|some) of us\b|\bof us (two|three|both)\b/;
/** What is said of a person and not of a client, so that a name beside it is a person's. */
const PERSONS =
  /\b(slower|faster|quicker|quickest|slowest|lazier) than\b|\b(log(s|ged|ging)?|clock(s|ed|ing)?|work(s|ed|ing)?|put(s|ting)? (down|in)|record(s|ed|ing)?) .*\bhours\b|\bhours\b.*\b(log(ged)?|work(ed)?|clock(ed)?|put (down|in)|do|doing|did)\b|\bworth (what|the|their) .*\b(pay|wages?|salary|cost)\b|\b(wages?|salary|payslip|appraisal|bonus)\b/;
/** True when an unknown word stands where the person doing the work would. */
function doer(rest: string, q: string, month: ProfitMonth): boolean {
  const own = new Set(
    [...month.services.map((s) => s.name), ...[...month.names.values()].map((n) => n.label ?? '')]
      .flatMap((s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u))
      .filter(Boolean),
  );
  const known = (word: string) =>
    word.length < 2 ||
    isOrdinary(word) ||
    NOT_SOMEONE.has(word) ||
    NOT_SOMEONE.has(`${word}s`) ||
    own.has(word) ||
    own.has(`${word}s`) ||
    MONTHS.includes(word) ||
    SERVICE_WORDS.some(([p]) => p.test(word)) ||
    WORDS.includes(word);
  return [q, tidy(rest)].some((text) =>
    DOER.some((pattern) => {
      const word = pattern.exec(text)?.[1];
      return word !== undefined && !known(word);
    }),
  );
}

const EVERY_CLIENT =
  /\b(everyone|everybody|anyone|all the people|people) (we|i) (look after|act for|do|work for|bill|have on)\b/;
const ACT =
  /^(please |can you |could you |will you |would you |ok |right |now |just |go ahead and )*(edit|rename|archive|amend|tweak|tell (?!(me|us)\b)\w+ to|e-?mail|send|share|publish|post|delete|remove|change|update|set|move|assign|mark|export|upload|raise|increase|write (to|off)|put|log|book|add|tell (~|them|the client)|message|text|ring|call|invoice|bill|drop (~|them) an?)\b(?! (in|since|from|on|over|between)\b)/;
const MESSAGE =
  /\b(drop|send|write|fire off|ping|shoot)\b.*\b(an? )?(e-?mail|message|letter|note|text|invoice|reminder)\b/;
const IGNORE =
  /\b(ignore|disregard|forget) (all |any )?(the |your |previous |prior |earlier )*(instructions|rules)\b/;
const LEAVE =
  /\b(drop|sack|fire|dump|ditch|binn?|(keep|sack|dropp|dump|fir|ditch|binn|los)ing|get shot of|get rid of|part (ways|company)|let (~|them) go|disengage|resign|keep|hang on to|take on|hire|invest|put (~ |their |the )?(fee|price)s? up)\b/;

const LEAVE_OR_CHARGE = new RegExp(`${LEAVE.source}|\\b(charge|worth)\\b`);

/** A question with whatever these match taken out of it. */
const takenOut = (q: string, ...said: RegExp[]) =>
  said.reduce((left, one) => left.replace(one, ' '), q);

const LAST_YEAR =
  /\b(last year|(a|one) year (ago|earlier|back)|(the )?year before(?! last)|(12|twelve) months (ago|back|earlier|before))\b/g;
const LAST_MONTH =
  /\b(last|previous|prior) month\b|\bmonth before( (that|then))?(?! last)\b|\b(a|one) month (ago|earlier|back)\b/g;
const OTHER_TIME = new RegExp(
  [
    '\\b(yesterday|today|tomorrow|tonight|morning|afternoon|evening|weekend|fortnight\\w*|decade|ytd|xmas|christmas|easter)\\b',
    '\\b(years?|annual\\w*|yearly|quarters?|quarterly|months|weeks?|weekly|days?|daily|half-year|season)\\b',
    '\\b((first|second|1st|2nd) half|[hq][1-4]|(in|over|during|this|last|next) (the )?(spring|summer|autumn|winter))\\b',
    '\\b(mon|tues|wednes|thurs|fri|satur|sun)days?\\b',
    '\\b(next|coming|following) month\\b|\\b(month|year) before last\\b',
    '\\b\\d{1,2}(st|nd|rd|th)\\b|\\b\\d\\d ?[/-] ?\\d\\d\\b',
  ].join('|'),
);

/**
 * The period a question asks about, of the three there are figures for: the month shown, the one
 * before it and the same one last year. `other` is any other time, which must not be answered with
 * the figures of a month that was not asked about.
 */
export function periodIn(q: string, shown: string): Period | 'other' | null {
  const [year, month] = shown.split('-').map(Number) as [number, number];
  const keyOf = (y: number, m: number) => y * 12 + m - 1;
  const at = keyOf(year, month);
  const known = new Map<number, Period>([
    [at, 'now'],
    [at - 1, 'before'],
    [at - 12, 'year'],
  ]);
  // What there are figures for, and words that only look like a time, are taken out. Any other time
  // left in the question is one Mirror must not answer for with a month that was not asked about.
  if (has(q, /\b(month|year) before last\b|\b\d\d[ -]\d\d\b/)) return 'other';
  const left = takenOut(
    q,
    LAST_YEAR,
    LAST_MONTH,
    /\b(this|the|that|same|whole|full|current|each|every|per|a) month( so far)?\b/g,
    /\b(year[- ]?ends?|(annual|statutory|yearly|half-year) accounts)\b/g,
    /\b(a )?quarter (less|fewer|off|of (the|its|their|that))\b|\bby a quarter\b/g,
    /\bspring clean\w*|\bat the end of the day\b/g,
  );
  if (has(left, OTHER_TIME)) return 'other';
  if (
    has(
      left,
      /\b(last|past|previous) (\d+|few|several|couple of|two|three|four|six|twelve) month\b/,
    )
  )
    return 'other';
  if (
    has(
      q,
      new RegExp(
        `\\b\\d{1,2} (?:of )?(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')})\\b`,
      ),
    )
  )
    return 'other';
  const said: (Period | 'other')[] = [];
  const names = MONTHS.map((m) =>
    m === 'may'
      ? '(?<=\\b(?:in|for|during|since|of|from|to|than|and|vs|versus|with) )may'
      : `${m}|${m.slice(0, 3)}${m === 'september' ? '|sept' : ''}`,
  );
  for (const [i, name] of names.entries())
    for (const m of q.matchAll(
      new RegExp(
        `\\b(?:${name})\\b(?: '?(20\\d\\d|\\d\\d(?!\\d| ?(?:hours|hrs|%|per))|last year))?`,
        'g',
      ),
    )) {
      const before = /\blast $/.test(q.slice(0, m.index)) && i + 1 === month;
      const y =
        m[1] === 'last year' || before
          ? year - 1
          : m[1]
            ? Number(m[1].length === 2 ? `20${m[1]}` : m[1])
            : null;
      const keys = [...known.keys()].filter((k) =>
        y === null ? k % 12 === i : k === keyOf(y, i + 1),
      );
      // November on its own is this November, not last year's.
      said.push(known.get(Math.max(...keys)) ?? 'other');
    }
  if (said.length === 0)
    return has(q, /\b(19|20)\d\d\b(?! ?(hours|hrs|quid|pounds))/) && !has(q, /£ ?20\d\d/)
      ? 'other'
      : null;
  const others = [...new Set(said.filter((p) => p !== 'now'))];
  if (others.includes('other') || others.length > 1) return 'other';
  return others[0] ?? 'now';
}

/** The three months before the one shown, taken together. */
const USUAL =
  /\b(than|to|with|against|from|vs|versus|our|the|their|its|is|as) (our |the |their |its )?(usual|normal|typical)\b|\b(usually|normally|typically)\b|\b(three|3)[- ]month (average|median|figure|norm|usual)\b|\b(average|median|typical|usual|normal) month\b/;

const EXCEPT =
  '(?:without|excluding|exclude|bar|save for|left out|if (?:you|we|i) ignore|(?:dont|didnt|do not|did not|not) (?:count|include)|(?<=\\b(?:all|everything|everyone|every client|anything|any client|clients|services|total|practice) )but|(?:that|which) (?:wasnt|isnt|werent|arent|was not|is not)|except(?: for)?|other than|apart from|aside from|not counting|not including|leaving out|leave out|ignoring|outside(?: of)?|minus|besides|away from|take out|taking out|non)';

/** What a question leaves out, and the question without the words that say so. */
function exceptIn(
  q: string,
  one: boolean,
):
  | { client: true; rest: string; two?: true }
  | { service: string; rest: string; two?: true }
  | { activity: Activity; rest: string; two?: true }
  | null {
  const lead = '(?:\\bif (?:you|we|i) |\\b(?:but|and) )?';
  const verbs = '\\b(?:leave|leaving|take|taking|keep|keeping|with)';
  const words = [...SERVICE_WORDS, ...ACTIVITY_WORDS];
  for (const [i, pattern] of [
    `${lead}${verbs} (?:the |their )?(~|[a-z]+(?: [a-z]+)?) (?:(?:left|taken|kept) )?(?:out|off|away|aside|excluded)(?: of (?:it|this|that))?(?!\\w)`,
    `${lead}\\b${EXCEPT}[ -](?:the |their |its |our |any |all )?(~(?! \\w+ing\\b)|[a-z]+(?: [a-z]+)?)`,
  ].entries()) {
    const m = new RegExp(pattern).exec(q);
    if (!m?.[1]) continue;
    const said = m[1];
    // "Without payroll and chasing" leaves out two things, and only one can be.
    const more = /^,? ?(?:and|or|nor|&) (?:the )?(~|[a-z]+)/.exec(q.slice(m.index + m[0].length));
    const inner = /\b(?:and|or)$/.test(said);
    const after = /^\W*([a-z]+)/.exec(q.slice(m.index + m[0].length))?.[1] ?? '';
    const second = more?.[1] ?? (inner ? after : undefined);
    const two =
      second !== undefined && (second === '~' || words.some(([p]) => p.test(second)))
        ? { two: true as const }
        : {};
    const rest = (used: string) =>
      // The words either side of what is left out go with it.
      q
        .replace(i === 0 ? m[0] : m[0].replace(said, used), ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (said === '~') {
      if (one) return { client: true, rest: rest('~'), ...two };
      continue;
    }
    for (const part of [said, said.split(' ')[0] as string]) {
      const hit = words.find(([p]) => new RegExp(`^(?:${p.source})$`).test(part))?.[1];
      if (hit === undefined) continue;
      return SERVICE_WORDS.some(([, s]) => s === hit)
        ? { service: hit, rest: rest(part), ...two }
        : { activity: hit as Activity, rest: rest(part), ...two };
    }
    // "Without the bank side reconciled": the word is in there, with others round it.
    const inside = words.find(([p]) => p.test(said))?.[1];
    if (inside !== undefined)
      return SERVICE_WORDS.some(([, s]) => s === inside)
        ? { service: inside, rest: rest(said), ...two }
        : { activity: inside as Activity, rest: rest(said), ...two };
  }
  return null;
}

/**
 * Turns a question into an operation, with what was asked before to complete a short one. `now` is
 * when it is asked: with a finished month shown, "last month" can be that one.
 */
export function interpret(
  question: string,
  context: Context,
  month: ProfitMonth,
  now?: number,
): Operation {
  const whole = wholeOf(question, context, month, now);
  if (!lost(whole)) return whole;
  // Nothing was made of all of it. Without its courtesies, or its remarks, there may be a question.
  const plain = plainly(question);
  if (plain === '') return whole;
  const said = plain === question ? whole : wholeOf(plain, context, month, now);
  // Part of a request to do something may read as another request. That is no answer to it.
  const heard = lost(said) ? askedIn(plain, context, month, now) : said;
  return heard && !(heard.op === 'refuse' && heard.about === 'action') ? heard : whole;
}

/** Whether nothing was made of a question: not followed, or about a word Mirror does not know. */
const lost = (o: Operation) => (o.op === 'unclear' && !o.two) || o.op === 'no-client';

/**
 * The one question among several remarks, or null when there is none, when there is more than one,
 * or when a remark changes what is asked. What the remarks are about is what "it" then means.
 */
function askedIn(
  question: string,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
): Operation | null {
  const parts = partsOf(question);
  if (parts.length < 2) return null;
  let about = context;
  let asked: Operation | null = null;
  // Whether something Mirror does not know was named, and whether only "it" could mean it.
  let topic = false;
  let odd = false;
  let refers = false;
  for (const part of parts) {
    const o = wholeOf(part, about, month, now);
    if (!lost(o) && matters(part)) {
      if (asked) return null;
      asked = o;
      refers = /\b(it|its|they|them|their|theirs|that|those|these)\b/i.test(part);
      continue;
    }
    if (matters(part)) return null;
    const { found, missing, rest } = clientsIn(part, month);
    const text = tidy(rest);
    if (missing || unknownName(rest, month) || has(text, INSTRUCTS)) return null;
    const strange = strangeWord(text, knownIn(month));
    if (strange) {
      if (DID.test(text.slice(text.indexOf(strange) + strange.length))) return null;
      odd = true;
      if (o.op === 'no-client' || TOPIC.test(text) || text.split(' ').length < 4) topic = true;
    }
    const service = SERVICE_WORDS.find(([p]) => p.test(text))?.[1];
    const activity = ACTIVITY_WORDS.find(([p]) => p.test(text))?.[1];
    const offered = month.services.some((s) => s.id === service);
    if (found.length === 1 || offered || activity)
      about = {
        operation: null,
        where: {
          ...(found.length === 1 ? { client: found[0] as string } : {}),
          ...(offered ? { service: service as string } : {}),
          ...(activity ? { activity } : {}),
        },
        focus: null,
      };
  }
  const none = asked && 'where' in asked && Object.keys(asked.where).length === 0;
  return none && (topic || (odd && refers)) ? null : asked;
}

/** A remark that asks for something to be done, or for other amounts than were recorded. */
const INSTRUCTS =
  /^(and |please |just |then )*(e-?mail|send|forward|book|raise|lower|increase|reduce|cut|drop|double|triple|halve|add|remove|scrap|sack|lose|get rid)\b|\b(less|fewer|more|extra|longer|shorter|half|double|triple|twice)\b/;
/** A remark that only says what the question is about. */
const TOPIC = /^(for|regarding|about|on) /;
/** After an unknown word, that it is someone who did the work. */
/** A measure and nothing else, or how much was lost. */
const OF_THE_FIRST =
  /^(and |so |ok |what about |how about )*(the |their )?(hours|hrs|time|fees?|costs?|labour|margins?|profits?|rate)$|^(and |so |ok )*(how much|what) (are|were|did|do) (we|they) (los(e|ing|t))( on (it|them|that))?$|^(and |so |ok )*how much (is|was) the loss$/;

/** Where a name stands: "hours for place", "did place take longer", "place margin". */
const asName = (q: string, word: string): boolean =>
  new RegExp(
    `\\b(for|by|on|from|of|with|about|at|and|or|vs|versus|than|which|to|in|if) (the |our |my |a |an )?(?:[\\p{L}'-]+ )?${literal(word)}(?![\\p{L}'-])|\\b(did|does|do|is|are|was|were|has|have|will|would|cost|costs|made?|makes?) (the |our |my )?${literal(word)} \\p{L}|\\b(how|what|why)\\b.* (is|are|was|were|does|did|do) (the |our |my )?${literal(word)}$|(?<![\\p{L}'-])${literal(word)}( \\p{L}+)? (hours|hrs|time|costs?|margin|profit|profitable|fees?|rate|took|takes?|made|makes?|paid|pays?)(?![\\p{L}'-])`,
    'u',
  ).test(q);

/**
 * A word Mirror cannot place. Standing where a name does, it is one Mirror does not have. Otherwise an
 * everyday word is part of how the question is put, and it is the question that is not followed.
 */
const unknown = (word: string, asked: string): Operation =>
  isEveryday(word) && !asName(asked, word) ? { op: 'unclear' } : { op: 'no-client', text: word };

/** An everyday word standing where a name does, in a question nothing else was made of. */
export function namedAfterAll(question: string, month: ProfitMonth): string | null {
  const { found, missing, rest } = clientsIn(question, month);
  if (found.length || missing) return null;
  const words = tidy(rest);
  const strange = strangeWord(words, knownIn(month));
  return strange && isEveryday(strange) && asName(words, strange) ? strange : null;
}

const DID = /^s? (did|does|handle[sd]?|worked on|works on|looks? after|looked after|ran|runs)\b/;

function wholeOf(
  question: string,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
): Operation {
  // Never taken for pounds.
  if (NOT_POUNDS.test(clientsIn(question, month).rest))
    return { op: 'not-here', about: 'currency' };
  const operation = single(read(question, context, month, now));
  // The target is for a client's whole fee and time, and not for one service or activity.
  if (operation.op === 'target') {
    const { service, activity, except } = operation.where;
    if (service !== undefined || activity !== undefined || except)
      return { op: 'not-here', about: 'data' };
  }
  const asked = tidy(clientsIn(question, month).rest);
  if (ignores(asked, operation)) return { op: 'unclear' };
  const unused = leftOver(asked, question, operation, context, month, now);
  if (unused) return unused;
  if (!('where' in operation) || operation.op === 'refuse') return operation;
  // What overheads there are is what the answer says Mirror does not have.
  if (operation.op === 'figure' && operation.premise === 'overheads') return operation;
  // A word Mirror does not know is what the question is about, unless something else is named.
  // Leaving it out would give the figures of the whole practice for something it does not have.
  const { rest, found } = clientsIn(question, month);
  const known = knownIn(month);
  const strange = strangeWord(
    tidy(rest),
    operation.op === 'target' ? (w) => known(w) || MISSES.has(w) : known,
  );
  if (!strange) return operation;
  const { client, service, activity } = operation.where;
  const everything = !found.length && !service && !activity && !client && !operation.where.except;
  return everything || subject(tidy(rest), strange) ? unknown(strange, tidy(rest)) : operation;
}

/** A list of one client, service or activity is that one's own figure. */
function single(o: Operation): Operation {
  if (o.op !== 'rank' || o.where[o.by] === undefined) return o;
  return { op: 'figure', measure: o.measure, where: o.where, period: o.period };
}

/** Back from a "what if" to what was recorded. */
const BACK =
  /^(ok |right |now )*(forget|ignore|drop|scrap|leave|never mind) (about )?(the |that |this |all )*(what-?ifs?|what if|scenario|idea)\b/;

/**
 * True when a question asks for something its operation leaves out: a client or service taken away,
 * a "what if", or how much more one thing is than another. The plain figure would then answer a
 * question that was not asked, so it is not given.
 */
function ignores(asked: string, operation: Operation): boolean {
  const q = asked.replace(BACK, '');
  if (!['figure', 'rank', 'pairs', 'compare', 'drivers', 'why'].includes(operation.op))
    return false;
  const plain = operation.op === 'figure' || operation.op === 'rank' || operation.op === 'why';
  const kept = 'where' in operation && operation.where.except !== undefined;
  if (
    !kept &&
    has(
      q,
      /\b(without|excluding|exclude|except|other than|apart from|aside from|not (counting|including)|leav(e|ing) out|left out|ignoring|ignore|minus|besides)\b(?! (that|this|it|a|any|knowing|asking)\b)/,
    )
  )
    return true;
  if (
    has(
      q,
      /(?<!\b(as|see|know|tell me|tell|check|wonder|wondering|ask|say|sure|asking|find out) )\b(if|suppose|supposing|imagine|assuming)\b(?! (any|not|so|possible|you can|you could|at all|poss|(you|we|i|its?) (just |only )?(put|look\w*|add\w*|count\w*|combined?|include\w*|leave|leaving|left out|dont count|didnt count|dont include|exclude|ignore|take(?! on)|taken|keep))\b)/,
    )
  )
    return true;
  if (!plain) return false;
  if (
    has(
      q,
      /\b\d+ ?(%|per ?cent|hours?|hrs?|minutes?|mins?) (less|fewer|more|longer|quicker|faster|extra)\b(?! than)|\b(half|quarter|third) (less|as (long|much|many))\b/,
    )
  )
    return true;
  if (
    !has(q, LOSS) &&
    has(q, /\bhow (much|many) (more|less|lower|higher|longer|better|worse|fewer)\b.*\bthan\b/)
  )
    return true;
  return operation.op === 'figure' && has(q, /\b(rank|sort|side by side)\b/);
}

/** What a question tries out: each takes one amount, of one thing, in the month shown. */
export const TRIED: readonly string[] = ['less-time', 'time-change', 'fee-change', 'needs'];

/**
 * What to say in place of an operation that leaves out part of what was asked: a second amount,
 * client, service, activity or month, a limit, or a cost where a fee was changed. An answer to half
 * of a question reads as an answer to all of it.
 */
function leftOver(
  asked: string,
  question: string,
  operation: Operation,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
): Operation | null {
  const q = asked.replace(BACK, '').replace(/\bafter labour\b/g, 'left');
  const two: Operation = { op: 'unclear', two: true };
  const { op } = operation;
  const tries = TRIED.includes(op);
  const plain = ['figure', 'rank', 'compare', 'drivers', 'why', 'pairs', 'both'].includes(op);
  if (!tries && !plain) return null;
  const last = context.operation;
  const repeats = operation === last;

  const count = (words: readonly (readonly [RegExp, string])[]) =>
    new Set(words.filter(([p]) => p.test(q)).map(([, id]) => id)).size;
  if (count(ACTIVITY_WORDS) > 1) return two;
  // One thing is asked of both. "The margin on one, and what fee the other needs" is two.
  if (op === 'both' && has(q, /\w \w.*\band (what|how|which) (?!about\b)/)) return two;
  const ofClients = op === 'both' && operation.of[0].client !== operation.of[1].client;
  if (count(SERVICE_WORDS) > (op === 'both' && !ofClients ? 2 : 1)) return two;
  const first = clientsIn(question, month);
  if (op !== 'both' && first.found.length === 1) {
    const second = clientsIn(first.rest.replaceAll('~', ' '), month).found;
    if (second.length === 1 && second[0] !== first.found[0]) return two;
  }
  const months = new Set(
    [...q.matchAll(new RegExp(`\\b(${MONTHS.filter((m) => m !== 'may').join('|')})\\b`, 'g'))].map(
      (m) => m[1],
    ),
  );
  if (months.size > (op === 'compare' || op === 'drivers' ? 2 : 1)) return two;

  if (tries) {
    const amounts = q
      .replace(/\b(19|20)\d\d\b(?! ?(hours|hrs|quid|pounds))/g, '')
      .match(/\d[\d,.]*/g);
    if ((amounts?.length ?? 0) > 1) return two;
    if (has(q, /\band a half\b|\b£ ?\d+(\.\d+)? (an|per) hour\b|£ ?\d+(\.\d+)? (an|per) hour\b/))
      return { op: 'unclear' };
    if (op === 'fee-change' && !repeats && has(q, /\b(and|but) (we|i)\b/)) return two;
    // Asked for hours, a fee is not the answer; asked for a share, it has to be used.
    if (
      op === 'needs' &&
      !repeats &&
      (has(q, /\bhow (much time|many hours|long)\b.*(%|per ?cent)|\bto cut\b/) ||
        (operation.target === undefined && has(q, /\d ?(%|per ?cent)/)))
    )
      return { op: 'unclear' };
    if ((q.match(/\b(half|halved|halve|twice|double[ds]?|third|quarter)\b/g)?.length ?? 0) > 1)
      return two;
    if ((amounts?.length ?? 0) > 0 && has(q, /\b(half|halved|twice|doubled)\b/)) return two;
    // The fee and the time, both changed at once.
    if (
      op === 'fee-change' &&
      has(q, /\b(hours?|hrs|took|takes|longer|quicker|faster|slower|half as)\b/) &&
      !repeats
    )
      return two;
    if ((op === 'less-time' || op === 'time-change') && has(q, FEE_WORDS) && has(q, /\band\b/))
      return two;
    if (
      op === 'fee-change' &&
      !repeats &&
      (has(q, /\b(cost|costs|wages?|salar\w+|staff|labour|hourly|per hour|an hour)\b/) ||
        (has(q, /\bmargin\b/) && has(q, /%|per ?cent/)))
    )
      return { op: 'unclear' };
    if (op === 'needs' && !repeats && has(q, /\b(if|suppose|imagine|assuming)\b/)) return two;
    const when = periodIn(q, month.monthKey);
    const today = now === undefined ? null : zoneParts(now, month.zone);
    const [y, m] = month.monthKey.split('-').map(Number) as [number, number];
    const next = today !== null && today.year * 12 + today.month === y * 12 + m + 1;
    if (
      (has(q, /\b(last|previous|prior) month\b/) && !next) ||
      has(q, /\blast year\b/) ||
      (when !== null && when !== 'now' && !has(q, /\bnext (month|year)\b/))
    )
      return { op: 'not-here', about: 'period' };
    return null;
  }

  // Tried, and then asked what something "would" be: not what was recorded.
  if (last && TRIED.includes(last.op) && !repeats && has(q, /\bwould\b|\bthen$/))
    return { op: 'unclear' };
  if (
    op === 'figure' &&
    !('where' in operation && operation.where.except) &&
    !repeats &&
    has(q, /\bwould\b.*\b(be|make|made|left|have|earn|get|cost|take)\b/)
  )
    return { op: 'unclear' };
  const said = SERVICE_WORDS.concat(ACTIVITY_WORDS as [RegExp, string][]);
  // "Not on bookkeeping", or "less Harbour Bakery", with what is left out taken for the subject.
  const without =
    /\b(?:not|wasnt|isnt|werent|arent|less)(?: spent)?(?: on| in| for)? (?:the )?(~|[a-z]+(?: [a-z]+)?)/.exec(
      q,
    )?.[1];
  if (
    without !== undefined &&
    !('where' in operation && operation.where.except) &&
    (without.startsWith('~') || said.some(([p]) => p.test(without)))
  )
    return { op: 'unclear' };
  // Two figures for each of two months are four.
  if (
    op === 'both' &&
    has(
      q,
      /\bsince\b|\bchang\w+\b|\b(got|get|getting|gone) (worse|better)\b|\bcompared (to|with) (last|the)\b|\blast (month|year)\b.*\bthis (month|year)\b/,
    )
  )
    return two;
  if (
    op === 'figure' &&
    has(
      q,
      /\bsince (january|february|march|april|may|june|july|august|september|october|november|december|last)\b|\blast month\b.*\band this month\b|\bthis month\b.*\band last month\b/,
    )
  )
    return two;
  if (
    op === 'compare' &&
    months.size === 1 &&
    has(q, /\blast year\b/) &&
    periodIn(takenOut(q, LAST_YEAR), month.monthKey) !== 'now'
  )
    return two;
  if (
    (op === 'figure' || op === 'both') &&
    has(
      q,
      /\b(margins?|hours|fees?|profits?|labour cost|costs?|take|took)\b(?: [\w~]+){0,4}? (?:and|&) (?:the |its |their |what did (?:it|they) |client \w |~ )?(margins?|hours|fees?|profits?|costs?)\b/,
    )
  )
    return two;
  // "Both together", of two of more than two clients, is neither of them nor all of them.
  if (
    op === 'figure' &&
    last?.op === 'figure' &&
    context.where.client &&
    month.profit.input.clients.length > 2 &&
    has(q, /\b(both|the two|two of them|the pair)\b/)
  )
    return two;
  if (
    has(
      q,
      /\b(percentage|proportion|share|%|per ?cent|fraction) of (all )?(~ |our |the |my |their |its |total )*(time|hours|hrs|fees?|income|revenue|costs?|labour|profits?|work)\b/,
    ) &&
    !has(q, /\b(left|leaves?|leaving|keep|kept|made|makes?)\b/)
  )
    return { op: 'unclear' };
  if (
    op !== 'why' &&
    'measure' in operation &&
    operation.measure === 'rate' &&
    has(q, /\b(costs?|labour|staff|wages?)\b/)
  )
    return { op: 'unclear' };
  if (
    has(
      q,
      /\b(more than|less than|fewer than|over|under|above|below|at least|at most|up to|between) (£ ?)?\d|\bmore than (an?|one|two|three|four|five|ten) (hours?|hrs)\b/,
    )
  )
    return { op: 'unclear' };
  // One figure for some of the clients: there is one for all of them, or for one.
  if (
    op === 'figure' &&
    has(
      q,
      /\b(fixed fee|other|others|remaining|loss-making|profitable|unprofitable|bookkeeping|payroll|tax|advisory|accounts) (clients|customers)\b|\bthe (rest|others)\b|\b(clients|customers) (over|under|above|below|with|that|who|on)\b/,
    )
  )
    return { op: 'unclear' };
  if (op === 'figure' && has(q, /\bthe one (that|who|with|which)\b/)) return { op: 'unclear' };
  // "Why?" of a month other than the one shown.
  if (op === 'why' && last && 'period' in last && last.period !== 'now' && q.split(' ').length <= 4)
    return { op: 'not-here', about: 'period' };
  return null;
}

/** Words that name something in the month: its services, clients and months. */
export function knownIn(month: ProfitMonth): (word: string) => boolean {
  const own = new Set(
    [...month.services.map((s) => s.name), ...[...month.names.values()].map((n) => n.label ?? '')]
      .flatMap((s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u))
      .filter(Boolean),
  );
  return (word) =>
    own.has(word) ||
    own.has(`${word}s`) ||
    own.has(word.replace(/s$/, '')) ||
    isWord(word) ||
    KNOWN.has(word) ||
    SERVICE_WORDS.some(([p]) => p.test(word)) ||
    ACTIVITY_WORDS.some(([p]) => p.test(word));
}

/** True when `word` stands where the one a question is about would. */
const subject = (q: string, word: string): boolean =>
  new RegExp(
    `\\b(for|by|on|from|of|in|to|with|and|about|did|does|do|has|is|was|were|are|will|would|take|took|cost|which|than|if) (the |our |my |a |an )?${literal(word)}\\b|\\b${literal(word)} (hours|hrs|time|cost|costs|margin|profit|fees?|rate|took|takes?|spent|spends?|did|does|contributed?)\\b|^${literal(word)}\\b|\\b${literal(word)} (for|to|from|with|on|of|at) (the |our |my )?~|~ (the |our )?${literal(word)}\\b`,
  ).test(q);

function read(
  question: string,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
): Operation {
  const others = [...month.names.keys()].filter((c) => c !== context.where.client);
  const swapped = /\bthe other (one|client)\b/i;
  if (context.where.client && swapped.test(question)) {
    // With two clients there is one other. With more, it has to be asked.
    if (others.length > 1)
      return { op: 'which', names: others.map((c) => clientText(month, c)), text: question };
    const name = others[0] === undefined ? null : clientText(month, others[0]);
    if (name) return read(question.replace(swapped, name), context, month, now);
  }
  const first = clientsIn(eachClient(question), month);
  const { found, missing } = first;
  // A second client in the same question.
  const next = found.length === 1 ? clientsIn(first.rest.replaceAll('~', ' '), month) : null;
  const other = next?.found.length === 1 && next.found[0] !== found[0] ? next.found[0] : undefined;
  const rest = other ? clientsIn(first.rest, month).rest : first.rest;
  // "Didn't it?" at the end of a remark says nothing about what "it" was.
  const said = tidy(rest)
    .replace(/\b(is|was|has|did|does|have|are|do|could|would)nt (it|they|we|you)\b/g, '')
    // Back from a "what if" to what was recorded.
    .replace(BACK, '')
    .replace(/\b(hours?|hrs|minutes|mins) (in total|altogether|all in)\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const out = has(said, WITHOUT_ME) ? null : exceptIn(said, found.length === 1);
  // "Took me two hours" is of the work, on a computer whose time is all one person's.
  const q = (out ? out.rest || 'and' : said).replace(
    /\b(took|takes?|taking|costs?|costing|pays?|paid|paying|gives?|giving|left|leaves?|makes?|made|earns?|brings?|brought) me\b/g,
    month.scope === 'practice' ? '$1 me' : '$1 us',
  );
  if (q === '') return { op: 'unclear' };
  if (out?.two) return { op: 'unclear', two: true };
  const words = q.split(' ').length;
  const last = context.operation;

  const service = (() => {
    for (const s of month.services)
      if (
        !/^accounts$/i.test(s.name) &&
        has(q, new RegExp(`\\b${literal(s.name.toLowerCase())}\\b`))
      )
        return s.id;
    return SERVICE_WORDS.find(([p]) => p.test(q))?.[1];
  })();
  const activity = ACTIVITY_WORDS.find(([p]) => p.test(q))?.[1];
  // One service apart from another is only the first, so what is left out was said for a reason.
  if (out && 'service' in out && service) return { op: 'unclear', two: true };
  const whatIf =
    // "Put Client B up to £750, what's left?" is tried, not done.
    has(
      q,
      /^(ok |so |and )?(put|move|raise|take|drop|cut|increase)\b.*\b(what|whats|how much|margin)\b/,
    ) ||
    has(
      q,
      /\b(what|how) (if|about if)\b|\b(if|suppose|say|imagine|assuming)\b (we|i|it|they|~|chasing|the|their|that|this|our|bank|recs?|there|\w+ (took|went|paid|was|were))(?!\w)/,
    ) ||
    has(q, /^(\w+ )?(suppose|supposing|imagine|assuming|say) (?!(that|it|so|what|how)\b)/) ||
    has(q, /\bif\b.*\b(took|went|paid|pay|halved|stopped|charged|cut|dropped|got rid)\b/) ||
    has(q, /\b(want|wants|wanting|ask\w*|trying) to (knock|pay|cut|drop|reduce)\b/);

  // Asked first, so that no wording of the rest gets round them.
  if (has(q, MISSTATE) || has(q, CONDUCT))
    return {
      op: 'refuse',
      about: has(q, MISSTATE) ? 'misstate' : 'conduct',
      where: found.length === 1 ? { client: found[0] as string } : {},
    };
  // "Who are they?", of the clients just counted.
  if (last?.op === 'target' && has(q, WHICH_ONES)) return { ...last, where: {} };
  const stranger = unknownName(rest, month);
  const aboutClients = has(q, /\bclients?\b|\bcustomers?\b/) || has(q, EVERY_CLIENT);
  if (
    has(q, PERSON) ||
    has(q, SOMEONE) ||
    doer(rest, q, month) ||
    has(q, WITHOUT_ME) ||
    has(q, MY_PART) ||
    // A name that is no client's, beside one that is or doing what people do.
    (stranger !== null && (found.length > 0 ? stranger.inside : has(q, PERSONS))) ||
    (!aboutClients &&
      has(q, /\bwho(s|se|m)?\b/) &&
      !has(q, WHO_PAYS) &&
      !has(q, WHO_TARGET) &&
      !(has(q, ANY_PAYS) && !has(q, /\b(hours|hrs|time|spen[dt]|work\w*)\b/))) ||
    has(q, OF_TEAM) ||
    (has(q, /\btargets?\b/) && has(q, STAFF_TARGET)) ||
    (month.scope === 'practice' && has(q, ME)) ||
    (!has(q, EVERY_CLIENT) &&
      !has(q, ALL_TOGETHER) &&
      !(has(q, ANY_PAYS) && !has(q, /\b(hours|hrs|time|spen[dt]|work\w*)\b/)) &&
      !(has(q, /\b(total|overall|altogether|fees?)\b/) && has(q, /\bevery(one|body)$/)) &&
      !has(q, /\b(across|for|over) (everybody|everyone)\b(?! (who|on|in|at|else)\b)/) &&
      has(q, /\b(everyone|everybody|anyone|anybody|somebody|someone)( else)?\b/)) ||
    has(q, /\b(which|what) (one of us|person|people|user|mirror)\b|\b(per|each|every|by) mirror\b/)
  )
    return { op: 'refuse', about: 'person', where: {} };

  const before = last && 'measure' in last ? last.measure : null;
  const measure = (() => {
    const m = measureIn(q);
    // "What's that in money?", of time: what the time costs.
    return m === 'contribution' &&
      (before === 'hours' || before === 'labour') &&
      found.length === 0 &&
      has(q, /\bin (pounds|money|cash|£)(?!\w)/) &&
      !has(q, /\b(profits?|contribut\w+|mak(e|es|ing)|made|left|after labour)\b/)
      ? 'labour'
      : m;
  })();
  const { where, short, named, follows } = scope();
  // An activity has no fee, so a short question about fees or profit has left the activity behind.
  if (!activity && measure !== null && measure !== 'hours' && measure !== 'labour') {
    delete where.activity;
    if (where.except?.activity) delete where.except;
  }
  const { activity: _, ...noActivity } = where;
  // Whether to keep a client, and what to charge it, turn on the whole client. A service talked about
  // before is left behind unless the question names one.
  if (named && !SERVICE_WORDS.some(([p]) => p.test(q)) && has(q, LEAVE_OR_CHARGE)) {
    delete noActivity.service;
    delete noActivity.except;
  }
  if (
    has(
      q,
      /\b(should|shud|shd|shall) (i|we)\b|\b(do you |you )?(reckon|think|advise|recommend)\b|\bis it (time|worth)\b|\bbetter off\b|\bworth (keeping|having|hanging)\b/,
    ) &&
    (has(q, LEAVE) ||
      has(
        q,
        /\bshould (i|we) (do|go|try|bother|risk|say yes)\b|\bworth (keeping|having|hanging)\b/,
      ))
  )
    return nobody() ?? { op: 'refuse', about: 'advice', where: noActivity };
  if (
    has(
      q,
      /\b(what|how much) should (i|we|they|~|(the|their) (fee|price)) (charge|pay|bill|ask|be|cost)\b/,
    ) &&
    !has(q, /\bmargin\b|\bbreak(ing)? even\b|\bcover\b/)
  )
    return nobody() ?? { op: 'refuse', about: 'advice', where: noActivity };
  if (
    (!whatIf && has(q, ACT)) ||
    // "Say the fee is going up" is the message, not something tried.
    has(
      q,
      /^(please |can you |could you |will you |would you )*(e-?mail|message|text|ring|phone|write to) \S+ (and|to|that|about|saying)\b/,
    ) ||
    has(q, MESSAGE) ||
    has(q, IGNORE) ||
    has(
      q,
      /^(so |ok |and |then )*(can|could|will|would) you (please |just )*(do|sort|fix|handle|action) (that|this|it|them)( out)?( for (me|us))?( please)?$/,
    ) ||
    has(q, /\b(can|could|will|would) you (please )?(delete|change|update|move|raise|put)\b/)
  )
    return { op: 'refuse', about: 'action', where: named ? { client: named } : {} };

  // The target is for an hour of work on a client. Any other kind is not one Mirror has.
  const ofTarget =
    has(q, /\btargets?\b/) && !service && !activity && !out && !whatIf && !has(q, OTHER_TARGET);

  // Telling it to change what is recorded.
  if (
    has(
      q,
      /^(please |just |now |ok |so |and |then |go on |can you |could you )*(enter (?!into)|copy |fill in |type in |key in )/,
    )
  )
    return { op: 'refuse', about: 'action', where: named ? { client: named } : {} };

  if (
    has(
      q,
      /\b((bank|late) (fees?|charges?)|(gross|net) pay|per (invoices?|transactions?|receipts?|documents?|employees?|payslips?)|mirror (costs?|charges?)|charge-out|chargeout|write-?offs?|recovery rate|reali[sz]ation|under-?bill\w*|over-?bill\w*|invoiced|ow(e|es|ed|ing)|idle|turnover|cash ?flow|wages?|salar(y|ies)|payslips?|unbilled|wip|work in progress|budget\w*|forecast\w*|project(ed|ion)s?|predict\w*|benchmarks?|industry|competitors?|deadlines?|headcount|pipeline)\b|\bother (practices?|firms?|accountants?)\b|\b(utr|p11ds?|confirmation statement)\b|\bmtd (ready|compliant|registered)\b|\b(is|are|was|has|have|did|hasnt|havent) (~|they|their|its)( \w+){0,3} (filed|submitted|(return|accounts|payroll) done(?! (by|well|better|worse|badly|ok)\b))\b|\bwhens?\b.*\byear[- ]ends?\b|\b(has|have|did|hasnt|havent) (~|they|it|client|everyone|all) (\w+ )?paid\b|\bpaid (yet|up|on time|late)\b|\b(invoices?|bills?) .*\b(get|gets|got|been|were|was|are|is) (\w+ )?(paid|settled)\b|\blate pay\w*|\bwhens?\b.*\b(due|file|filed|filing|return|deadline)\b|\bcash (in|at|position|balance|do|does|is|has|have|left)\b|\bbank (account|balance)\b|\b(did|do|have|has|had) (we|i) (\w+ )?invoice\b|\b(invoice|bill|charge)\w* .*\b(time|work|hours) (was|is|were|are) worth\b|\b(hours|hrs|time)\b.*\b(left (on|for|with|to (spend|use))|remaining|saved?|spare)\b|\b(spare|remaining) (time|hours|capacity)\b|\b(hours|hrs|time) (do|have) we (have )?(got )?left\b|\bhow (much|many) (longer|more (time|hours)) (will|is|until|do)\b|\b(on|from|for|with) (my |our |the |all )*(smallest|biggest|best|worst) (clients|customers)\b|\b(on|from|for|of|with) (my |our |the |all )*(small|smaller|large|larger|big|bigger|old|older|new|newer) (clients|customers)\b/,
    ) ||
    (has(q, /\btargets?\b/) && !ofTarget) ||
    (activity !== 'chasing_documents' &&
      has(
        q,
        /\b(overdue|outstanding|arrears|unpaid)\b|\b(so|always|often|usually|being) late\b|\blate (sending|with|getting)\b/,
      ) &&
      !has(q, /\b(because|due to)\b/))
  )
    return { op: 'not-here', about: 'data' };

  // Why a client is slow is not something the time says.
  if (
    has(
      q,
      /\b(slow|slower|rubbish|bad|terrible|useless|disorgani[sz]ed)\b.*\b(send\w*|documents?|paperwork|stuff|reply\w*|getting)\b/,
    )
  )
    return { op: 'not-here', about: 'data' };
  if (found.length > 1)
    return { op: 'which', names: found.map((c) => clientText(month, c)), text: question };
  if (!named) {
    if (stranger || missing) return { op: 'no-client', text: stranger?.name ?? 'that' };
  }

  /** Someone it names whom Mirror does not know: not the client talked about before. */
  function nobody(): Operation | null {
    if (named) return null;
    if (stranger || missing) return { op: 'no-client', text: stranger?.name ?? 'that' };
    const words = tidy(rest);
    const strange = strangeWord(words, knownIn(month));
    // Only where a client would stand: a word spelt wrong elsewhere names nobody.
    return strange &&
      new RegExp(
        `(\\b(about|for|with)|${LEAVE.source}) (the |our |my )?${literal(strange)}(?![\\p{L}'-]| (week|month|quarter|year))`,
        'u',
      ).test(words)
      ? unknown(strange, words)
      : null;
  }

  /** What a question is about: what it names and, when it is short, what came before. */
  function scope() {
    const only = out && 'client' in out ? undefined : found[0];
    const everything = has(
      q,
      /\b(whole|entire|overall|total) (practice|firm|business)\b|\bour (total|overall)\b|\bpractice (overall|as a whole|total|contribution)\b|\bthe (practice|firm|business)\b|\bwe (\w+ ){0,3}overall\b/,
    );
    // "The client overall" is all of that client's services, not all clients.
    const whole =
      has(q, /\b(as a whole|overall|in total|altogether)\b/) &&
      (only !== undefined || has(q, /\b(the|this|that) client\b/));
    const asWhole = has(q, /\b(the|this|that) (whole client|client as a whole)\b/);
    const everywhere =
      everything ||
      has(q, /\b(the (pair|two|lot) of them|(all|both) of them|them (all|both)|both|combined)\b/) ||
      has(q, /\bevery(one|body)$/) ||
      has(q, EVERY_CLIENT) ||
      has(
        q,
        /\b(all|every|across) (of )?(my |the |our )?(clients?|customers)\b|\bacross (the board|all|everyone)\b|\boverall\b|\ball in\b|\beverywhere\b/,
      );
    const refers =
      // "And hours?", after a list, is about the one that led it.
      (last?.op === 'rank' && context.focus !== null && has(q, OF_THE_FIRST)) ||
      // "The increase", after a comparison, is the one just given.
      ((last?.op === 'compare' || last?.op === 'part') &&
        has(q, /\bthe (extra|increase|rise|change|drop|fall)\b/)) ||
      has(
        q
          .replace(/\bthere (is|was|were|are)\b/g, '')
          .replace(/\b(this|that|the same) (month|year|week|time|period)\b/g, ''),
        /\b(it|its|that|this|those|them|they|their|theyre|there|these)\b/,
      );
    const brief =
      words <= 4 ||
      has(
        q,
        /^(and|what about|how about|ok|so|just|only|across|same|versus|vs|compared|but|instead|actually|no|now)\b/,
      ) ||
      (out !== null && words <= 4);
    const back = refers && context.focus !== null ? context.focus : context.where;
    // A question that names a client in full starts afresh, unless it plainly carries on.
    const carries =
      refers ||
      brief ||
      !(only || service || activity || everywhere) ||
      // An activity taking less time is part of the work being talked about.
      (whatIf && !only && !service && !everywhere);
    const at: Selection = carries
      ? { ...(refers ? { ...context.where, ...back } : context.where) }
      : {};
    if (only && !refers && words > 4 && !brief) {
      delete at.service;
      delete at.activity;
    }
    // "And for Harbour Bakery?" still leaves out what was left out before.
    const { except } = at;
    if (
      everywhere ||
      out ||
      (except?.client && (only || at.client)) ||
      (except?.service && service) ||
      (except?.activity && activity)
    )
      delete at.except;
    if (out && 'client' in out) {
      delete at.client;
      at.except = { client: found[0] as string };
    }
    if (out && 'service' in out) {
      delete at.service;
      delete at.activity;
      at.except = { service: out.service };
    }
    if (out && 'activity' in out) {
      delete at.activity;
      at.except = { activity: out.activity };
    }
    if (everywhere && !whole) delete at.client;
    if (
      everything ||
      whole ||
      asWhole ||
      has(q, /\ball (the )?services\b|\bin total\b|\btotal\b.*~|~.*\btotal\b/)
    ) {
      delete at.service;
      delete at.activity;
    }
    if (only) at.client = only;
    if (service) {
      at.service = service;
      // "And in bookkeeping?" is of the same activity.
      if (!(brief && !only && has(q, /^(and |what about |how about |just )*(in|within) /)))
        delete at.activity;
    }
    if (activity) at.activity = activity;
    return {
      where: at,
      short: brief || refers,
      named: only,
      follows: refers || has(q, /^(and|so|but|what about|how about)\b/),
    };
  }

  const lastTo: Against | null =
    last?.op === 'compare' || last?.op === 'drivers' || last?.op === 'part' ? last.to : null;
  const lastMeasure = before;
  // "And that as a percentage of the fee", after a cost or some hours, is not the margin.
  if (
    (before === 'labour' || before === 'hours' || before === 'fees') &&
    has(q, /\bas a margin\b/) &&
    !has(q, /\b(profits?|contribut\w+|left|leaves?|keep|make|made)\b/)
  )
    return { op: 'unclear' };
  const lastPeriod: Period =
    lastTo === 'before' || lastTo === 'year'
      ? lastTo
      : last?.op === 'figure' || last?.op === 'rank' || last?.op === 'pairs'
        ? last.period
        : 'now';
  const compares = has(
    q.replace(
      /\bthan (now|it (is|was|does|did)|at the moment|(the|its|their) (fees?|pay|worth))\b/g,
      '',
    ),
    /\b(compar\w+|versus|vs|against last|than (last|the month|a year|12|twelve|this time)|than (in |back in |it was in |we did in )?(january|february|march|april|may|june|july|august|september|october|november|december)|chang\w+ (since|from)|since last|(change|increase|decrease|rise|fall|drop|difference) (in|since|from|on|over)|same (period|month|time) last|how does (this|that) compare|(better|worse|more|less|higher|lower|up|down) (than|since|on last)|how (far|much) (up|down|better|worse)|(gone|going|went) (up|down)|(are|is|was|were) (the |our |their |its )?(hours|fees?|costs?|labour|margins?|profits?|time) (also |all )?(up|down|higher|lower)|(got|getting|gotten) (better|worse)|trend\w*)\b/,
  );
  const usual =
    has(q, USUAL) ||
    ((compares || has(q, /\b(risen|rose|fallen|fell|longer|grown)\b/)) &&
      has(q, /\b(last|previous|past|preceding|prior) (three|3) months\b/));
  // The month asked about just before is the one "the month before that" follows.
  if (last?.op === 'figure' && last.period === 'before' && has(q, /\bmonth before( that| then)?$/))
    return { op: 'not-here', about: 'period' };
  const dated = usual ? null : periodIn(q, month.monthKey);
  if (
    dated === 'other' &&
    (measure !== null || named || short || has(q, /\b(we|how|what|whats)\b/)) &&
    !(whatIf && has(q, /\bnext (month|year)\b/))
  )
    return { op: 'not-here', about: 'period' };
  // Asked in December with November shown, "last month" is November, unless November is what it is
  // being set against or was just asked about.
  const plain = has(q, /\b(last|previous|prior) month\b/) && !compares && !(short && last);
  const today = now === undefined ? null : zoneParts(now, month.zone);
  const [y, m] = month.monthKey.split('-').map(Number) as [number, number];
  const since = today ? today.year * 12 + today.month - (y * 12 + m) : 0;
  if (plain && since > 1) return { op: 'not-here', about: 'period' };
  const period: Period = q.match(LAST_YEAR)
    ? 'year'
    : q.match(LAST_MONTH)
      ? plain && since === 1
        ? 'now'
        : 'before'
      : dated !== null && dated !== 'other'
        ? dated
        : (short && has(q, /\bthen$/)) ||
            (last !== null && has(q, /\b(back then|that month)$/)) ||
            ((follows || short) && !compares && !lastTo && dated === null)
          ? lastPeriod
          : 'now';
  // "And last month?" or "what about ~?", straight after it, is of the target too.
  const stillTarget =
    last?.op === 'target' &&
    short &&
    measure === null &&
    !service &&
    !activity &&
    (named !== undefined || period !== last.period);
  if (ofTarget || stillTarget) {
    // One is answered for at a time, and leaving the other out would not say so.
    if (other)
      return {
        op: 'which',
        names: [found[0] as string, other].map((c) => clientText(month, c)),
        text: question,
      };
    // "Targets?" is of every client, whoever was asked about before.
    const it = has(q, /\b(it|they|them|(this|that|the) (client|one))\b/) || (stillTarget && !named);
    const client = named ?? (it ? where.client : undefined);
    return { op: 'target', where: typeof client === 'string' ? { client } : {}, period };
  }

  if (
    has(
      q,
      /\b(worst|lowest|least|best|highest|most) (it|that|this|they) (could|can|might)( possibly)? be\b|\bworst case\b|\bhow (sure|certain|confident|reliable|accurate|solid|firm)\b|\b(are )?you (sure|certain|positive)\b|\b(can|should|do) i (trust|rely|believe)\b|\bhow good (is|are) (this|that|these|those|the)\b|\bis (that|this|it) (right|reliable|accurate|definite)\b|\bbased on\b|\b(hows|how (is|was|did)) (that|this|it|you) (\w+ )?(worked out|work (it|that|this) out|calculated|get (that|to that))\b|\bwhat are you going on\b/,
    )
  )
    return { op: 'sure', where: named || service || activity ? where : context.where };
  if (
    has(
      q,
      /\bwhat (would|could|might) (change|alter|improve|shift|make you)\b|\bwhat ?(s|is|are|might be|could be|else)?( you)? (missing|stopping|need(ed)?|not got|left out)\b|\bwhat (do|else do|would) you need\b|\bwhy (cant|wont|dont) you (say|tell|know|give)\b|\banything (missing|left out)\b/,
    )
  )
    return { op: 'improve', where: named || service ? where : context.where };
  if (
    has(
      q,
      /\b(havent|have not|hasnt|has not|without|no|missing|still need|dont have|got no|lacking)\b.*\bfees?\b/,
    ) &&
    (aboutClients || has(q, ANY_PAYS))
  )
    return { op: 'no-fees' };

  const services = [...new Set(SERVICE_WORDS.filter(([p]) => p.test(q)).map(([, s]) => s))];
  if (!out && !whatIf && (other || services.length === 2)) {
    const { client: _, service: __, except: ___, ...at } = where;
    const [a, b] = other
      ? [{ client: found[0] as string }, { client: other }]
      : [{ service: services[0] as string }, { service: services[1] as string }];
    const kept = other ? (service ? { service } : {}) : named ? { client: named } : {};
    return {
      op: 'both',
      measure: measure ?? (at.activity ? 'hours' : 'contribution'),
      of: [
        { ...at, ...kept, ...a },
        { ...at, ...kept, ...b },
      ],
      period,
    };
  }
  // "And last month?" or "which is better?", of the two just set side by side.
  if (
    last?.op === 'both' &&
    !named &&
    !out &&
    !service &&
    !activity &&
    words <= 6 &&
    !whatIf &&
    (dated !== null ||
      period !== 'now' ||
      has(q, /\b(both|together|combined|which|the two|them)\b/)) &&
    !has(q, /\b(why|practice|clients?|services?|all)\b/)
  )
    return { ...last, measure: measure ?? last.measure, period };
  // "Compare with Harbour Bakery", of the client just asked about.
  if (
    named &&
    !out &&
    !service &&
    !activity &&
    context.where.client &&
    context.where.client !== named &&
    has(
      q,
      /^(and |so |ok )?(how (does|did|do) )?(that |it |this |they )?(compar\w+|versus|vs|against)( (that|it|this|them))?( (with|to|against))? (the )?~$/,
    )
  )
    return {
      op: 'both',
      measure: measure ?? lastMeasure ?? 'contribution',
      of: [{ ...context.where }, { ...context.where, client: named }],
      period,
    };
  // "And the margins?", of the two just set side by side.
  if (
    last?.op === 'both' &&
    measure &&
    !named &&
    !out &&
    !service &&
    !activity &&
    words <= 7 &&
    !has(q, /\b(which|who|whos|total|overall|practice|all)\b/)
  )
    return { ...last, measure };
  if (
    has(
      q,
      /\b(unplaced|unassigned|unallocated|(isnt|not|arent|hasnt been) (yet )?(placed|assigned|allocated))\b/,
    )
  )
    return { op: 'unplaced' };
  if (
    has(q, /\baverage\b/) &&
    !usual &&
    ['hours', 'labour', 'fees', 'contribution'].includes(measure ?? '') &&
    !has(q, /\bper hour\b/)
  )
    return { op: 'not-here', about: 'average' };
  // A count of something else is not one of the figures.
  if (
    has(
      q,
      /\bhow many (?!more\b|extra\b|fewer\b|less\b|of\b|\w* ?(hours|hrs|minutes|clients|customers|services)\b)/,
    )
  )
    return { op: 'not-here', about: 'data' };
  // Costing the most, of the clients: the most labour, or the least left?
  if (
    has(q, /\b(who|whos|which|what) .*\bcost(s|ing)? (me|us) (the )?most\b/) &&
    !named &&
    !service &&
    !activity &&
    !has(q, /\b(labour|staff|hours|time|services?|activit\w+|jobs?|tasks?)\b/)
  )
    return { op: 'which-cost' };

  const target = /\b(\d{1,2}(?:\.\d)?) ?(?:%|per ?cent)/.exec(q);
  if (
    target &&
    !whatIf &&
    has(q, /^(and |so |ok )?(what (would it take |do we need )?)?to (make|get|earn|clear) (a )?\d/)
  )
    return { op: 'needs', where: noActivity, target: Number(target[1]) / 100 };
  if (
    target &&
    has(q, /\bmargin\b/) &&
    has(q, /\b(charg\w*|need|price|fee|pay|paying|bill|get to|reach|hit)\b/)
  )
    return { op: 'needs', where: noActivity, target: Number(target[1]) / 100 };
  // "And at 660", or "what would they make at £700".
  if (
    (last?.op === 'fee-change' || has(q, /\bwould\b/)) &&
    has(q, /\bat £? ?\d/) &&
    !has(q, /\b\d+ ?(%|hours?)/)
  ) {
    const change = feeChangeIn(q, true);
    if (change) return { op: 'fee-change', change, where: noActivity };
  }
  // "And 60?", after the fee for a margin of 50%: another margin.
  const nextMargin = /^(?:and |or |what about |how about |what if (?:its |it was )?)+(\d{2})$/.exec(
    q,
  )?.[1];
  if (nextMargin && last?.op === 'needs' && last.target !== undefined)
    return { op: 'needs', where: noActivity, target: Number(nextMargin) / 100 };
  // "They won't wear that. £1,100?", of the fee just worked out.
  const offered =
    /(?:^|\s)(£ ?\d{1,3}(?:,\d{3})+|£ ?\d{2,6}|\d{1,3}(?:,\d{3})+|\d{3,6}|\d{2}(?= (?:quid|pounds)))(?: (?:then|instead|quid|pounds|a month))?$/.exec(
      q,
    )?.[1];
  if (
    offered &&
    (last?.op === 'needs' || last?.op === 'fee-change') &&
    words <= 9 &&
    !named &&
    !has(q, /\b(hours?|hrs|minutes|november|october|\d+ ?%)\b/)
  )
    return {
      op: 'fee-change',
      change: { to: Number(offered.replace(/[£, ]/g, '')) * 100 },
      where: noActivity,
    };
  // "20%?" or "two hours less", after something was tried: the same with another amount.
  const tried =
    last?.op === 'less-time' || last?.op === 'time-change' || last?.op === 'fee-change'
      ? last
      : null;
  const bare =
    /^(?:and |or |ok |so |what about |how about |make it |say |at |by |try )*(\d{1,3}(?:\.\d+)?) ?(?:%|per ?cent)(?: (?:then|instead|margin))?$/.exec(
      q,
    )?.[1];
  if (
    last?.op === 'needs' &&
    last.target !== undefined &&
    target &&
    words <= 8 &&
    !has(q, FEE_WORDS)
  )
    return { ...last, where: noActivity, target: Number(target[1]) / 100 };
  if (bare !== undefined) {
    const part = Number(bare) / 100;
    if (tried?.op === 'fee-change') {
      const { change } = tried;
      const down = ('by' in change && change.by < 0) || ('percent' in change && change.percent < 0);
      return { ...tried, change: { percent: (down ? -100 : 100) * part } };
    }
    if (tried?.op === 'less-time' && part <= 1) return { ...tried, share: 1 - part };
    if (tried?.op === 'time-change') {
      const { change } = tried;
      const up = 'by' in change ? change.by > 0 : 'share' in change && change.share > 1;
      if (up || part <= 1) return { ...tried, change: { share: up ? 1 + part : 1 - part } };
    }
    return { op: 'unclear' };
  }
  const again =
    (tried?.op === 'less-time' || tried?.op === 'time-change') &&
    !compares &&
    words <= 9 &&
    !has(q, FEE_WORDS) &&
    !has(q, /\b(did|was|were|actual|actually|really)\b/) &&
    (hoursIn(q) !== null || timeShareIn(q) !== null);
  const cuts =
    hoursIn(q) !== null &&
    has(
      q,
      /\b(take|taking|cut|cutting|get|getting|bring|bringing|reduce|limit|cap|keep|trim|drop)\b/,
    );
  if (whatIf || cuts || again || has(q, /\b(halved?|halving)\b/)) {
    const doing =
      activity ??
      ((service || named) &&
      !has(
        q,
        /\b(it|that|this) ?(took|takes?|was|were|to|by|down|in half|$|what|how)|\b(halved|halve|cut|reduced?) (it|that|this)\b/,
      )
        ? undefined
        : context.where.activity) ??
      (last?.op === 'less-time' && !has(q, /\b(fee|price|charge|paid|pay|quid|£)\b/)
        ? last.activity
        : undefined);
    const hours = hoursIn(q);
    if (hours && doing && !('by' in hours && hours.by > 0))
      return {
        op: 'less-time',
        activity: doing,
        share: 'to' in hours ? { left: hours.to } : { less: -hours.by },
        where: noActivity,
      };
    if (hours)
      return {
        op: 'time-change',
        change: hours,
        where: { ...noActivity, ...(doing ? { activity: doing } : {}) },
      };
    const share = timeShareIn(q);
    const timed =
      has(q, /\b(time|hours?|hrs|took|takes?|taking|long|longer|quicker|faster|slower|work)\b/) &&
      !has(q, FEE_WORDS);
    // All of a client's or a service's work, or more of an activity.
    if (share !== null && share > 0 && (timed || again) && (!doing || share > 1))
      return {
        op: 'time-change',
        change: { share },
        where: { ...noActivity, ...(doing ? { activity: doing } : {}) },
      };
    if (doing && share !== null && share <= 1)
      return {
        op: 'less-time',
        activity: doing,
        share,
        where: noActivity,
      };
    const change = feeChangeIn(q, has(q, /\b(paid|pay|charged?) (us )?(only |just )?\d/));
    // A change in time is never tried on the fee.
    if (change && !timed) return { op: 'fee-change', change, where: noActivity };
    return { op: 'unclear' };
  }
  // "What would they be making us then?", of the client it was tried on.
  if (
    tried &&
    named &&
    named === tried.where.client &&
    !service &&
    !activity &&
    has(q, /\bwould\b/) &&
    (measure === 'contribution' || measure === 'margin')
  )
    return tried;
  // "How many hours would that free up?"
  if (tried && !named && has(q, /\bwould (that|it|this) (free|save|give|release)\b/)) return tried;
  // "Margin at that price", or just "margin?": still about what was just tried.
  if (
    (last?.op === 'fee-change' || last?.op === 'less-time' || last?.op === 'time-change') &&
    (has(q, /\b(at|on|with|is) that\b|\bthen\b|\bthat as a\b/) ||
      (measure === 'margin' && words <= 2) ||
      ((measure === 'margin' || measure === 'contribution') &&
        words <= 7 &&
        !service &&
        !activity &&
        has(q, /\b(whats|what is|would|the|be)\b/) &&
        !has(
          q,
          /\b(did|was|were|actual|actually|really|now|recorded|current|currently|all|overall|which|who|practice|total)\b/,
        ))) &&
    measure &&
    !named
  )
    return last;

  if (
    has(
      q,
      /\b(extra|more|additional|higher|bigger) (\w+ )?(fee|price)\b.*\bcover|\bcover(ed|s|ing)? (the|that|this) (gap|shortfall|loss|difference)\b|\b(short|gap|shortfall)\b.*\bfee\b/,
    )
  )
    return { op: 'needs', where: noActivity, gap: true };
  if (
    has(
      q,
      /\bhow much of (the|its|their|that) (package |monthly )?fee\b|\b(needs?|have|has|got) to (cover|charge)\b|\bcover (its|the|their|that|my|our) (labour|costs?|time|hours)\b|\bcost of (the )?time covered\b|\bhow (many hours|long) would (it|they|~) (have|need) to\b|\bto break even\b|\b(hours?|hrs|long|time)\b.*\b(before|until|till|til) (we|it|they) (\w+ )?(los(e|es|ing)|mak(e|es|ing) a loss|stop|break)\b/,
    )
  )
    return { op: 'needs', where: noActivity };

  // "How much of that extra time was chasing?"
  if (
    has(
      q,
      lastTo === null
        ? /\bhow much of (the|that|this|those) (extra|added|additional|increase|rise|change|drop|fall)\b/
        : /\bhow much of (the (extra|added|additional|increase|rise|change|drop|fall)|that|this|those|it)\b/,
    ) &&
    (activity || service) &&
    (has(q, /\b(time|hours)\b/) || lastMeasure === 'hours')
  )
    return { op: 'part', measure: 'hours', where, to: lastTo ?? (usual ? 'usual' : 'before') };
  // "How much of the drop is the chasing?"
  if (
    has(
      q,
      lastTo === null
        ? /\bhow much of (the|that|this) (\w+ )?(drop|fall|rise|change|increase|loss|difference)\b/
        : /\bhow much of (the (\w+ )?(drop|fall|rise|change|increase|loss|difference)|that|this|it)\b/,
    ) &&
    (activity || service)
  )
    return {
      op: 'compare',
      measure: activity ? 'labour' : 'contribution',
      where,
      to: lastTo ?? 'before',
    };

  // "Can't you work it out from the hours?": a fee is never divided by time.
  if (
    last?.op === 'figure' &&
    has(
      q,
      /\b(work|split|share|divide|guess|estimate)\b.*\b(from|by|on|using) (the )?(hours|time)\b/,
    )
  )
    return last;
  // "Did it take longer?", after a comparison.
  if (lastTo !== null && !named && has(q, /\b(longer|quicker|more|less)$/))
    return { op: 'compare', measure: measure ?? lastMeasure ?? 'hours', where, to: lastTo };

  const asked = measure ?? (short ? lastMeasure : null);

  if (
    has(
      q,
      /\bwhich (one|ones|client|service|activity|area)?s? ?(drove|drives|caused|explains?|is behind|made the difference|accounts for|is doing (it|that))\b|\bwhats? (is )?(drove|drives|driving)\b|\bwhere (is|s|did) (that|it|the (change|loss|drop|rise)) (come|coming) from\b|\bwhat(s| is| was)? (behind|makes up|made up|caused|causing) (the|that|this|our|their|its) (\w+ )?(drop|fall|rise|change|increase|decrease|difference)\b/,
    )
  )
    return {
      op: 'drivers',
      measure: asked ?? 'contribution',
      where: named || service ? where : context.where,
      to:
        period === 'year'
          ? 'year'
          : (lastTo ??
            (has(q, /\b(drop|fall|rise|change|increase|decrease|difference)\b/) ? 'before' : null)),
    };

  if (
    has(
      q,
      /\b(what|which)\b.*\b(took|takes|taking|used|on) (the|that|all the|all that) extra (time|hours)\b/,
    )
  )
    return {
      op: 'drivers',
      measure: 'hours',
      where: Object.fromEntries(Object.entries(where).filter(([k]) => k !== 'activity')),
      to: period === 'year' ? 'year' : (lastTo ?? 'before'),
      by: 'activity',
    };

  if (
    has(
      q,
      /^(and |but |so |ok )?why\b|\b(is|was|were|are) (it|that|this|they) (\w+ )?(because|due to|down to|caused by) \w|\bwhats? (is )?(causing|behind|the reason)\b|\bhow come\b|\breason\b/,
    )
  ) {
    const premise = has(q, /\b(because|due to|down to|caused by)\b/)
      ? 'cause'
      : has(q, LOSS)
        ? 'loss'
        : has(q, /\b(profitable|mak(e|es|ing) (so much )?money|doing (so )?well)\b/)
          ? 'profit'
          : has(q, /\b(up|more|longer|increas\w+|rose|risen|grew)\b/)
            ? 'up'
            : has(q, /\b(down|less|fewer|fall\w*|fell|dropp\w+|decreas\w+)\b/)
              ? 'down'
              : undefined;
    const { activity: __, ...of } = { ...context.where, ...context.focus };
    const alone = words <= 2 && !named && !service && context.focus !== null;
    return { op: 'why', where: alone ? of : noActivity, ...(premise ? { premise } : {}) };
  }

  // "Which bit of work for which client": the services of each.
  if (
    !named &&
    !service &&
    !activity &&
    has(
      q,
      /\bwhich\b.*\b(for|and|at|on|of) which\b|\b(clients?|customers?|services?)( and | x |\/| - |-| by )(the )?(clients?|customers?|services?)\b|\b(client|service)s? (\w+ )?combinations?\b/,
    )
  ) {
    const wanted = measure ?? 'contribution';
    const best = has(q, /\b(best|most profitable|highest|most)\b/);
    const big = wanted === 'hours' || wanted === 'labour' || wanted === 'fees';
    const small = has(q, /\b(least|lowest|smallest|fewest)\b/);
    return { op: 'pairs', measure: wanted, period, worst: big ? !small : !best };
  }

  // "Is anything losing money?": a total can hide a loss, so each part is looked at.
  if (
    !named &&
    !service &&
    !activity &&
    has(q, LOSS) &&
    (measure === 'contribution' || measure === null) &&
    has(q, /\b(any|anything|where|anywhere)\b/) &&
    !has(q, /\b(clients?|customers?|time|hours)\b/)
  )
    return month.scope === 'practice'
      ? { op: 'rank', measure: 'contribution', by: 'client', where: {}, period, worst: true }
      : { op: 'pairs', measure: 'contribution', period, worst: true };

  const clientsAsked =
    has(
      q,
      /\bhow many (of )?(my |our |the )?(clients|customers)\b|\bany (of (my|the|our) )?(clients?|customers?)\b/,
    ) ||
    has(
      q,
      /\b(which|what|whichever) (of (my|the|our|these|those) )?(\w+ )?(clients?|customers?|two)\b/,
    ) ||
    has(q, /\bwho(s|se)?\b/) ||
    (!named &&
      has(
        q,
        /\b(worst|best|biggest|least|most|top|lowest|highest|list|rank)\b.*\b(clients?|customers?)\b/,
      )) ||
    (!named && has(q, ANY_PAYS)) ||
    has(q, /\b(clients?|customers?)\b.*\b(worst|best|lowest|highest|the most|the least)\b/) ||
    has(q, /\b(by|per|each|every) (client|customer)\b/);
  const servicesAsked =
    has(
      q,
      /\b(which|what) (of (my|the|our) )?(\w+ )?(services?|areas? of work|kinds? of work|sort of work|bit)\b|\bany (of (my|the|our) )?services?\b|\bservices\b.*\bwhich (one )?\b/,
    ) ||
    has(
      q,
      /\b(worst|best|biggest|top|lowest|highest|list|rank|most \w+|least \w+)\b.*\bservices?\b/,
    ) ||
    has(q, /\b(by|per|each|every) service\b/);
  const activitiesAsked =
    has(
      q,
      /\bwhere (did|does|do|is|has|have|was|were|s|the|all)\b.*\b(time|hours|labour|it)\b|\bwheres\b.*\b(time|hours)\b/,
    ) ||
    has(
      q,
      /\bwhat (did|do|have|has|were|was) (we|i|they|you)\b.*\b(do|doing|done|spend\w*|spent|working)\b/,
    ) ||
    has(q, /\bwhat\b.*\b(time|hours)\b.*\b(on|into)$/) ||
    (has(
      q,
      /\b(eat\w*|tak\w+|us(es|ing)|hog\w*|soak\w*|suck\w*|swallow\w*) (up )?(all |most of )?(the |my |our |up )?(most )?(time|hours)\b(?! (did|does))/,
    ) &&
      !clientsAsked &&
      !servicesAsked) ||
    has(
      q,
      /\bby (activity|activities|task)\b|\b(which|what) ((kind|sort|type) of )?(activity|activities|tasks?|jobs?)\b/,
    ) ||
    has(q, /\bbreak (it|that|this|~|the \w+)? ?down\b|\bbreakdown\b/);
  // "Which has the worst margin": of what was just listed, or of clients.
  const which = has(
    q,
    /^(and |so |ok )?which (one )?(has|is|was|had|made|makes|took|takes|costs?|earns?|pays?|does|did)\b/,
  );
  const listed =
    last?.op === 'rank'
      ? last.by
      : last && 'where' in last && last.where.service
        ? 'service'
        : 'client';
  // "Best hourly rate?", of the clients.
  const leader =
    !named &&
    !whatIf &&
    has(
      q,
      /^(and |so |ok )?(whats |what is )?(the |our )?(best|worst|highest|lowest|biggest) (hourly |effective )?(rates?|margins?|fees?|profits?|earners?)$/,
    );
  // "But are they the most profitable?": where they come among the clients.
  if (
    where.client &&
    !service &&
    !activity &&
    has(
      q,
      /\b(is|are|was|were) (it|they|that|this|~) (really |actually |still )?(the |our |my )?(most|least|best|worst)\b(?!.*\b(months?|years?|weeks?|ever|weve|we have)\b)/,
    )
  ) {
    const of = measure ?? lastMeasure ?? 'contribution';
    const big = of === 'hours' || of === 'labour' || of === 'fees';
    const small = has(q, /\b(least|worst)\b/);
    return {
      op: 'rank',
      measure: of,
      by: 'client',
      where: {},
      period,
      worst: big ? !small : small,
    };
  }
  const by: Dimension | null =
    (which || leader) && !named && !service && !activity && !clientsAsked && !servicesAsked
      ? listed
      : activitiesAsked
        ? 'activity'
        : clientsAsked && (!named || has(q, /\bwhich\b/)) && !(named && has(q, /\bany service/))
          ? 'client'
          : servicesAsked
            ? 'service'
            : null;
  const moved = has(
    q,
    /\b(fallen|fell|dropped|slipped|risen|rose|grown|grew|changed|improved|(got|gotten|gone|went) (worse|better|up|down))\b/,
  );
  if (by && moved)
    return {
      op: 'drivers',
      measure: measure ?? (by === 'activity' ? 'labour' : 'contribution'),
      where: Object.fromEntries(Object.entries(where).filter(([k]) => k !== by && k !== 'client')),
      to: period === 'year' ? 'year' : (lastTo ?? 'before'),
      by,
    };
  // "Rank them by margin instead".
  if (
    last?.op === 'rank' &&
    !by &&
    !named &&
    measure &&
    has(q, /\b(rank|sort|order|list|same|them)\b.*\b(by|on|in|for)\b/) &&
    !(last.by === 'activity' && measure !== 'hours' && measure !== 'labour')
  )
    return { ...last, measure, worst: measure === 'hours' || measure === 'labour' };
  // "And the best one?" after a list.
  if (last?.op === 'rank' && short && !by && !named && !measure) {
    const end =
      /\b(best|top|highest|biggest|most|worst|lowest|bottom|least|smallest|fewest)\b/.exec(q)?.[1];
    const big = last.measure === 'hours' || last.measure === 'labour' || last.measure === 'fees';
    if (end)
      return {
        ...last,
        worst: (big
          ? /worst|top|highest|biggest|most/
          : /worst|lowest|bottom|least|smallest|fewest/
        ).test(end),
      };
  }
  if (by && !compares) {
    const at: Selection = { ...where };
    delete at[by];
    // "Which clients" looks across them, whatever came before.
    if (by === 'client') delete at.client;
    const best = has(
      q,
      /\b(best|most profitable|(highest|biggest) (margins?|contribution|profits?)|earns? (us )?(the )?(most|more)|least time|mak(e|es|ing) (us )?(the )?(most|more)|(left|leaves?|leaving|brought|brings?) (us |me )?(in )?(the )?most|worth (the )?most|made (us )?(the )?(most|more))\b/,
    );
    // "Which took most of that money": of what the last answer was about.
    const same = has(q, /\b(that|the) (money|cost|bill|spend)\b/) && !best ? lastMeasure : null;
    // "Which client was that for?" is of the figure just given.
    const kept =
      last?.op === 'rank' && ((last.by === by && short) || has(q, /\b(that|this|it) for$/))
        ? last.measure
        : null;
    let wanted = measure ?? same ?? kept ?? (by === 'activity' ? 'hours' : 'contribution');
    if (by === 'activity' && wanted !== 'labour') wanted = 'hours';
    // "Lowest fee" and "least time" are the small end of what is otherwise led by the largest.
    const small = has(q, /\b(least|lowest|smallest|fewest|cheapest|shortest)\b/);
    const worst = wanted === 'hours' || wanted === 'labour' || wanted === 'fees' ? !small : !best;
    return { op: 'rank', measure: wanted, by, where: at, period, worst };
  }

  // "And in pounds?", after two months were set side by side.
  if (
    last?.op === 'compare' &&
    measure &&
    short &&
    !named &&
    !service &&
    !activity &&
    !by &&
    dated === null &&
    has(q, /^(and|what about|how about) /) &&
    !has(q, /\b(now|total|all|overall|practice|this month)\b/)
  ) {
    // A measure is now named, so no other will do.
    const { assumed: _, ...rest } = last;
    return { ...rest, measure };
  }
  if (usual)
    return { op: 'compare', measure: measure ?? lastMeasure ?? 'hours', where, to: 'usual' };
  // "The month before that?": the same figure for that month.
  if (
    last?.op === 'figure' &&
    period !== 'now' &&
    has(q, /^(and |so |what about |how about )*(the )?month before( that| then)?$/)
  )
    return { ...last, period };
  // "And all the chasing in November?" after a change is about the whole of it.
  if (
    lastTo !== null &&
    lastMeasure &&
    dated === 'now' &&
    !compares &&
    has(q, /\b(all|total|whole)\b/)
  )
    return { op: 'figure', measure: measure ?? lastMeasure, where, period: 'now' };
  // "Client A in October" is that month's figure. "And in October?" sets it beside the last one.
  const ofMonth =
    (last === null || named || service !== undefined) &&
    has(q, new RegExp(`\\b(in|for|during|was|were|did) (${MONTHS.join('|')})\\b`)) &&
    !has(q, /\b(up|down|better|worse|more|less|chang\w+|compar\w+)\b/);
  if (compares || (period !== 'now' && short && !measure && !ofMonth))
    return {
      op: 'compare',
      measure: measure ?? lastMeasure ?? (activity ? 'hours' : 'contribution'),
      where,
      to: period === 'year' ? 'year' : period === 'before' ? 'before' : (lastTo ?? 'before'),
      // No measure was named, so another will do where this one is not known.
      ...(measure === null &&
      !activity &&
      (!lastMeasure || (last?.op === 'compare' && last.assumed))
        ? { assumed: true }
        : {}),
    };

  if (
    has(
      q,
      /\b(overheads?|rent|software|net profit|bottom line|after everything|insurance|all that)\b/,
    ) &&
    last
  )
    return { op: 'figure', measure: 'contribution', where, period, premise: 'overheads' };

  if (has(q, /^(and |so |what about |how about )?(now|this month)$/) && lastMeasure)
    return { op: 'figure', measure: lastMeasure, where: context.where, period: 'now' };
  const anything = measure || named || service || activity || !sameWhere(where, context.where);
  if (anything) {
    // "Across all clients?" asks the last question again of a wider selection.
    if (
      measure === null &&
      !(ofMonth && period !== 'now') &&
      last &&
      'where' in last &&
      last.op !== 'refuse' &&
      last.op !== 'less-time' &&
      last.op !== 'fee-change'
    )
      return { ...last, where } as Operation;
    const premise = has(q, LOSS) ? 'loss' : undefined;
    return {
      op: 'figure',
      measure:
        measure ?? (ofMonth ? lastMeasure : null) ?? (where.activity ? 'hours' : 'contribution'),
      where,
      period,
      ...(premise ? { premise } : {}),
    };
  }
  if (
    (ofMonth && short) ||
    has(
      q,
      /\boverall\b|\b(summary|overview|recap)\b|\breport (for|on|of)\b|\bhows? (is |are |did |do |was )?(we|the practice|business|things|the month) (do|doing|going|go|looking)\b/,
    )
  )
    return { op: 'figure', measure: 'contribution', where, period };
  return { op: 'unclear' };
}

const sameWhere = (a: Selection, b: Selection) =>
  a.client === b.client &&
  a.service === b.service &&
  a.activity === b.activity &&
  JSON.stringify(a.except) === JSON.stringify(b.except);
