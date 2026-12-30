import {
  type Activity,
  dayStart,
  type MonthKey,
  sameName,
  splitFee,
  zoneFormat,
  zoneParts,
  zoneTime,
} from '@mirror/core';
import { activityLabel } from './activities.ts';
import type { Context } from './ask.ts';
import { nameAndJoin } from './clients/directory.ts';
import {
  addFact,
  allFacts,
  type Budget,
  budgets,
  clientLinks,
  datedLabour,
  feeAfter,
  feeKeepsEarlier,
  feesIn,
  labourAfter,
  labourKeepsEarlier,
  type MirrorDB,
  monthKeyOf,
  setBudget,
  setFee,
  setLabourPence,
  withdraw,
} from './db.ts';
import { clientText, hoursText, money } from './explore.ts';
import {
  clientsIn,
  interpret,
  isWord,
  SERVICE_WORDS,
  TARGET_FOR,
  unknownName,
} from './interpret.ts';
import { membersOf } from './linked.ts';
import { practiceRole } from './practice.ts';
import type { ProfitMonth } from './profit.ts';
import {
  amountsAt,
  dayAt,
  lengthAt,
  MONTH_NAMES,
  MONTHLY,
  type Order,
  orderIn,
  type Per,
  perIn,
  startAt,
  startIn,
  whenIn,
} from './said.ts';

/**
 * Things a person can ask Mirror to do in the chat. Reading the request changes nothing: it gives a
 * proposal that says exactly what would change, and only pressing its button does it. Everything
 * here stays on this computer. Nothing can be sent, and no measured time can be changed or removed.
 */
export type Action =
  | { do: 'fee'; orgKey: string; was: number | null; pence: number | null; from: MonthKey }
  | { do: 'cost'; was: number | null; pence: number; from: MonthKey }
  | { do: 'name'; orgKey: string; was: string | null; name: string }
  | { do: 'hours'; orgKey: string; ms: number; day: number; activity: Activity }
  | {
      do: 'budget';
      orgKey: string;
      was: Budget | null;
      minutes: number | null;
      period: Budget['period'];
    }
  | { do: 'remind'; at: number; about: string }
  | { do: 'pause' | 'resume' | 'export' | 'print' };

export interface Proposal {
  action: Action;
  lead: string;
  support: string[];
  /** On the button that does it. */
  yes: string;
}

/** A proposal, or what is missing before there can be one. */
export type Asked = { proposal: Proposal } | { say: string };

const MIN = 60_000;
const HOUR = 60 * MIN;
const MOST_FEE = 10_000_000;

const monthTitle = (key: MonthKey) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1),
  );
/** What comes before a request, taken off. A question about what would happen is not one. */
const POLITE =
  /^((ok|okay|right|well|then|and|so|please|pls|kindly|go on|go on then|go ahead and|just|now|great|good|yes|fine|mirror|hey|hi|also|actually|sorry|(can|could|will) (you|u)( please| just| kindly)*|i (want|need|would like|d like|d love) you to|lets|id like to|i want to|i need to) )+/;
/** Only thinking about it. */
const WONDERING =
  /\b(what if|what happens|would (it|that|they|we|you)|should (i|we)|if (i|we|they|you)|suppose|say (we|i)|imagine|worth|how (much|many|do|can|would)|why|where|which|what (is|was|would|does))\b/;
/** Not as it happened. Mirror does not help to write that down. */
const UNTRUE =
  /\b(never (did|done|happened|worked)|(didnt|did not|havent|not) (actually |really )?(do|done|work|worked|happen)|pretend|fake|made up|make up|invent\w*|looks? (\w+ )?(better|nicer|nice|good|busier|right|fuller)|wont (check|notice|know)|and not \d|not \d+)\b/;
/** The client being talked about. "This month" and "that hour" are not. */
const THEM =
  /\b(them|their|they|its|him|her|his|the client|theyre)\b|\b(it|this|that)\b(?! (month|week|year|quarter|morning|afternoon|evening|time|hour|day|\w+day|is|was|one off)\b)/;
/** Suffixes, and what stands beside a client without being part of a name. */
const BESIDE =
  /^(ltd|limited|llp|plc|client|clients|mirror|staff|team|vat|paye|cis|mtd|hmrc|xero|sage|quickbooks|freeagent|dext|zoom|teams|excel|outlook|payroll|bookkeeping|accounts|advisory|tax|corporation|making|digital|self|assessment|january|february|march|april|may|june|july|august|september|october|november|december|(mon|tues|wednes|thurs|fri|satur|sun)day)$/;

const known = (word: string) => {
  const w = word.toLowerCase().replace(/['’]s?$/, '');
  return BESIDE.test(w) || isWord(w);
};

const isMonthOrDay = (word: string) =>
  /^(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|mon|tues?|weds?|thurs?|fri|sat|sun)$/i.test(
    word,
  );

/** A client that was named but that this Mirror does not know. */
function strangerIn(rest: string, month: ProfitMonth): string | null {
  const lettered = /\bclient \p{L}(?=['’]|\W|$)/iu.exec(rest);
  if (lettered) return lettered[0];
  const written = unknownName(rest, month);
  if (written && !written.name.split(' ').every(known)) return written.name;
  // "Bill" and "Mark" are words too, but not with a capital in the middle of a line.
  const capital = [...rest.matchAll(/(?<=[^\s.?!]\s+)(\p{Lu}\p{Ll}{2,})(?![\p{L}\p{N}])/gu)].find(
    ([, word]) => word && !BESIDE.test(word.toLowerCase()) && !isMonthOrDay(word),
  );
  if (capital) return capital[1] as string;
  for (const [, word] of rest.matchAll(/(?<![\p{L}\p{N}£])(\p{L}[\p{L}'’-]{2,})/gu))
    if (word && !known(word) && !NEARLY.test(word)) return word;
  return null;
}
/** Short forms that no list of words has. */
const NEARLY =
  /^(log|limit|cap|enter|book|record|id|i['’]d|we['’]d|raise|remove|rename|reduce|decrease|increase|deduct|adjust|amend|bump|hike|knock|shave|yesterday|today|minutes?|onto|monthly|yearly|quarterly|annually|budget|discount|uplift|pls|plz|thx|ta|cheers|quid|hrs?|mins?|mth|pcm|inc|incl|exc|excl|gross|wef|yest|yday|qtrly|qtr|annum|gbp|onwards?|retro\w*|backdated?|next|last|new|old|agreed|current|present|existing|regular|whole|total|overall|standard|update|move|delete|clear|cancel|lift|switch|push|bring|correct|rid|altogether|completely|extra|additional|starting|beginning|effective|immediately|straight)$/i;

/** The name goes on past what was matched: "Northgate Motors", where only Northgate Dental is known. */
const goesOn = (rest: string) =>
  [
    ...rest.matchAll(/~['’]?s?\s+(?:(?:and|&)\s+)?(\p{Lu}[\p{L}'’-]+)/gu),
    ...rest.matchAll(/(?<=\S\s+)(\p{Lu}[\p{L}'’-]+)\s+(?:(?:and|&)\s+)?~/gu),
  ].some(([, word]) => word && !BESIDE.test(word.toLowerCase().replace(/['’]s?$/, '')));

/** What an hour of staff time costs the practice. */
const COST_SAID =
  /\b(staff|labour|hourly|team) (time )?(cost|rate)s?\b|\bcost (of|per) (an |staff )?(hour|time)\b/;

/** The hourly target, and not a fee to be put at some target or a client with Target in its name. */
const TARGET_SAID =
  /^(set|put|change|update|make|move|switch|adjust|amend|edit|raise|increase|up|bump|lift|hike|lower|reduce|decrease|cut|drop|bring|push|add|remove|delete|clear|take|get rid of) (up |down |off |away |out )?((the|my|our|a|an|new|current|£ ?\d[\d.]*|\d[\d.]*|hourly|monthly|practice|per|hour|rate|below|(this|next|last) months?|(january|february|march|april|may|june|july|august|september|october|november|december)s?) )*targets?( hourly( fee)?)?( rate| amount| figure| price| level)?( fee (per|an) hour)?(?= (higher|lower|slightly|again|a bit|to|at|by|from|up|down|of|is|as|for|on|per|an?|back|please|now|£ ?\d[\d.]*|\d[\d.]*)\b| £|$)/;
const NO_SUCH_TARGET =
  /^(set|put|change|update|make|adjust|edit|raise|increase|lower|reduce|add|remove) ((the|my|our|a|an|new|practice|monthly) )*((sales|revenue|turnover|profit|margin|growth|income|cash) targets?|targets? (sales|revenue|turnover|profit|margin|growth|income|cash))\b/;
const TARGET_PLACE =
  'press change under Below target, at the top. It applies from the month shown, and earlier months keep theirs.';

/** Words of a request for the spreadsheet or the report that ask for no more than that. */
const OF_A_FILE =
  /^(export|download|save|print|make|give|get|me|us|an?|the|this|that|it|these|all|my|our|please|pls|now|for|of|to|as|in|out|into|everything|everyone|months?|monthly|figures|numbers|data|reports?|dashboard|page|spreadsheet|csv|excel|xlsx|file|pdf|copy|copies|\d|fees|costs?|time|hours|margins?|profit|profitability|summary|full|whole)$/;
/** And those that ask for a part of it, or for another month. */
const NARROWER =
  /^(clients?|their|them|list|q[1-4]|quarters?|years?|weeks?|today|yesterday|last|next|previous|timesheets?|20\d\d)$/;
const A_MONTH_SAID = new RegExp(`^(${MONTH_NAMES})s?$`);

/** What the work was, in the words Mirror knows for it. */
const OF_WORK =
  /^(vat|paye|cis|mtd|hmrc|payslips?|wages?|salar(?:y|ies)|personal|corp|cos?|ct600|p11ds?|p60s?|p45s?|sa\d{3}|xero|sage|quickbooks|freeagent|dext|zoom|teams|excel|outlook|payroll|bookkeeping|books?|accounts?|accounting|tax|digital|corporation|self|assessments?|companies|house|confirmation|statements?|dividends?|directors?|loans?|pensions?|journals?|ledgers?|bank|feeds?|bills?|expenses?|invoices?|invoicing|receipts?|documents?|docs|paperwork|letters?|records|spreadsheets?|reports?|reporting|returns?|filing|filed|audits?|forecasts?|forecasting|cashflow|advice|advisory|management|planning|training|onboarding|admin|setup|prep|preparing|prepared|preparation|drafting|drafted|checking|checked|fixing|fixed|correcting|corrected|corrections?|sorting|sorted|finding|found|looking|posting|processing|processed|data|entry|reconcil\w+|recs?|reviews?|reviewing|reviewed|calls?|calling|called|phone|phoning|rang|meetings?|met|visits?|visiting|site|travel|travelling|emails?|emailing|emailed|queries|query|questions?|discussions?|discussing|spoke|speaking|talking|chat|chas\w+|offline|office)$/;
/** Beside one shared word, these are as likely to be another business: "Northgate Planning". */
const A_BUSINESS =
  /^(planning|bank|house|office|loans?|travel|management|training|accounting|bookkeeping|advisory|companies|visits?|site|books?|records|data|digital|tax|audit|pensions?)$/;
/** A thing that happens on a day, which need not be the day of the work. */
const EVENT =
  'meetings?|visits?|calls?|zoom|teams|reviews?|appointments?|sessions?|deadlines?|training';
/** A month the work was for: "the December payroll". */
const FOR_MONTH =
  /(?<!\bin |\d |\d(?:st|nd|rd|th) )\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec) (?=(?:vat|payroll|paye|cis|accounts|bookkeeping|invoices|receipts|management|returns?|bank|reconciliations?|recs?|books|statements?|invoicing)\b)/g;
/** How often a job comes round is part of its name: "monthly payroll", "Q3 VAT", "final accounts". */
const EACH_TIME =
  /\b(annual|monthly|quarterly|weekly|final|interim|q[1-4]) (?=(vat|payroll|paye|cis|bookkeeping|accounts|returns?|tax|management|reports?|payslips?|wages|bank|recs?)\b)/g;
/** Someone other than the client: a call to one of these is not time with the client. */
const OTHERS =
  /\b(hmrc|bank|companies house|support|software|xero|sage|quickbooks|freeagent|dext|solicitors?|lenders?|brokers?|pensions?|internal|staff|setup|training)\b/;
/** Words that join the rest, and change nothing about it. */
const JOINS =
  /^(for|on|to|with|at|of|in|the|a|an|my|our|their|its|his|her|them|they|him|it|this|that|client|clients|and|re|regarding|doing|did|done|spent|spend|working|worked|work|time|some|another|extra|further|more|just|also|quick|against|timesheet|please|pls|plz|thanks|thx|ta|cheers|i|we|down)$/;
/** Words of a question about the figures, which a request to add time does not have. */
const ASKS =
  /^(still|profit\w*|margins?|money|does|do|is|are|make|makes|worth|loss|lose|losing|rate|then|what|total|so)$/;

const WORK: [RegExp, Activity][] = [
  [/\b(calls?|phone|rang|meetings?|emails?|zoom|teams|visits?|spoke|chat)\b/, 'client_contact'],
  [/\bchas\w+\b/, 'chasing_documents'],
  [/\b(find\w*|look\w* for) (invoices|receipts|bills|documents)\b/, 'finding_invoices'],
  [/\b(fix\w*|correct\w*)\b/, 'correcting_errors'],
  [/\breview\w*\b/, 'review'],
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/(?<=\d),(?=\d{3})/g, '')
    .replace(/[?!,;:()[\]]+|\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "£500pcm", "£500 p/m" and "£6kpa", with the amount and the period apart. */
const apart = (text: string) =>
  text
    .replace(/\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/g, '$1/$2/$3')
    .replace(/\bp\/(?=[mawh]\b)/g, 'p')
    .replace(/(?<=\d|\dk)p\/(?=[mawh]\b)/g, 'p')
    .replace(/(?<=\d|\dk)(?=p(?:cm|m|a|w|h)\b)/g, ' ');

/** What was done to a fee, as an order to do it. */
const DONE: Record<string, string> = {
  raised: 'raise',
  increased: 'increase',
  upped: 'up',
  bumped: 'bump',
  lifted: 'lift',
  lowered: 'lower',
  reduced: 'reduce',
  dropped: 'drop',
  decreased: 'reduce',
  moved: 'move',
  changed: 'change',
  brought: 'bring',
  added: 'add',
  knocked: 'knock',
  took: 'take',
};
/**
 * "What if they paid £500" as the request "set their fee to £500". Null when it is no such thing.
 * It is then read as any other request is, so whatever is left in it still has to be understood.
 */
function asRequest(tried: string): string | null {
  const said = tried
    .trim()
    .replace(/[?!.\s]+$/, '')
    .replace(/^(?:(?:and|ok|okay|so|but|then)[\s,]+)*/i, '');
  // "And £550?" and "make it £480", which go on from one that was tried.
  const next = /^(?:(?:make|set) it (?:to )?|at |what about )?(£ ?\d[\d,.]*k?(?: a month)?)$/i.exec(
    said,
  );
  if (next) return `set the fee for them to ${next[1]}`;
  const m = /^(?:what if|what about if|what happens if|suppose|imagine|if)\s+(.+)$/is.exec(said);
  if (!m) return null;
  const what = (m[1] as string).replace(/['’]d\b/, '');
  const VERBS = `raise|increase|put|cut|lower|reduce|drop|set|move|bring|add|knock|take|change|up|bump|lift|${Object.keys(DONE).join('|')}`;
  const moved = new RegExp(`^(?:we|i)\\s+(${VERBS})\\s+(.+)$`, 'is').exec(what);
  if (moved) {
    const verb = (moved[1] as string).toLowerCase();
    return `${DONE[verb] ?? verb} ${moved[2]}`;
  }
  // "Their fee was £500", "their fee went up by 10%".
  const fee = /^(.+?\s(?:fee|price))\s+(.+)$/is.exec(what);
  if (fee) {
    const [, whose, then] = fee as unknown as [string, string, string];
    const is = /^(?:was|were|is)\s+(£?\s?\d.*)$/is.exec(then);
    if (is) return `set ${whose} to ${is[1]}`;
    const goes =
      /^(?:(went|goes|go) (up|down)|(rose|increased|rises|increases)|(fell|dropped|falls|drops))\s+((?:by|to)\s.+)$/is.exec(
        then,
      );
    if (!goes) return null;
    const down = goes[2]?.toLowerCase() === 'down' || goes[4] !== undefined;
    return `${down ? 'lower' : 'raise'} ${whose} ${goes[5]}`;
  }
  const paid =
    /^(?:we|i)\s+charged?\s+(.+?)\s+(£?\s?\d.*)$/is.exec(what) ??
    /^(.+?)\s+(?:paid|pays?|(?:was|were) paying)\s+(£?\s?\d.*)$/is.exec(what);
  if (!paid || /\b(not|never)\b|n['’]?t$/i.test(paid[1] as string)) return null;
  const who = (paid[1] as string).replace(/^(they|he|she|it)$/i, 'them');
  const much = paid[2] as string;
  const more = /^(£?\s?[\d.,]+k?\s?%?)\s+(more|extra|less)\b(.*)$/is.exec(much);
  if (more)
    return `${/less/i.test(more[2] as string) ? 'lower' : 'raise'} the fee for ${who} by ${more[1]}${more[3]}`;
  // "Paid 10%" may be that much more, or that much of it.
  return /^[\d.]+\s?(%|per ?cent)/i.test(much) ? null : `set the fee for ${who} to ${much}`;
}

/** A request to name a client, and the name as it was typed. */
function namingIn(question: string): { who: string; name: string | null } | null {
  const said = question
    .trim()
    .replace(/^(i|we)['’]d\b/i, '$1d')
    .replace(new RegExp(POLITE.source.replaceAll(' ', '[\\s,]+'), 'i'), '');
  const m =
    /^((?:rename|name|(?:change|set) (?:the )?name (?:of|for))\s+.+?|(?:change|set|update|correct)\s+.+?\s+name(?:\s+from\s+.+?)?)\s+(?:to|as)\s+(.+)$/is.exec(
      said,
    );
  if (m) return { who: m[1] as string, name: (m[2] as string).trim() };
  return /^rename\b/i.test(said) ? { who: said, name: null } : null;
}

/** The new name, or null when more was said than a name. In quotation marks it can be anything. */
function nameIn(said: string): string | null {
  const text = said.replace(/[\s.!?]+$/, '');
  const quoted = /^["“‘'](.+)["”’']$/s.exec(text);
  if (quoted) return (quoted[1] as string).trim();
  const name = text
    .replace(/([\s,]+(please|pls|plz|thanks|thank you|thx|ta|cheers|for me))+$/i, '')
    .trim();
  const words = name.split(/\s+/);
  const joins = /^(and|&|\+|of|the|de|la|van|von)$/;
  // "Coastal Bakes as they rebranded": each word of a name has a capital, or none has.
  const written = /^\p{Lu}|^\d/u.test(name)
    ? words.every((w) => joins.test(w) || /^\(?[\p{Lu}\d][\p{L}\p{N}&'’./()-]*$/u.test(w))
    : words.length <= 4 && words.every((w) => joins.test(w) || !NOT_A_NAME.test(w));
  const stops = words.slice(0, -1).some((w) => /\p{L}{4,}\.$/u.test(w));
  return !written ||
    stops ||
    words.some((w) => /^(today|tomorrow|asap|now)$/i.test(w) || A_MONTH.test(w)) ||
    /\b(or|if|and (set|log|add|remove|change|rename|remind|email|tell)|set (the |their )?fee)\b/i.test(
      name,
    )
    ? null
    : name;
}
const A_MONTH =
  /^(january|february|march|april|may|june|july|august|september|october|november|december)$/i;
const NOT_A_NAME =
  /^(as|if|once|when|until|till|unless|after|before|from|or|to|what|whatever|was|were|is|set|log|add|remove|change|rename|fee|budget|instead|temporarily|because|not|now|this|next|last|month|week|too|also|asap|everywhere|does|do|they|it|on|in|at|for|with|we|its|their|his|her|me|my|our|you|a|an|something|else|better|proper|right|new|correct|old|name|same|please|-|–)$|[,;:"]/;

/** One an import brought in is put together with the client named after it, so it does not count. */
const isTaken = async (
  db: MirrorDB,
  orgKey: string,
  name: string,
  others: readonly { orgKey: string; label: string | null }[] = [],
) =>
  [...(await db.getAll('clients')), ...others].some(
    (c) =>
      c.orgKey !== orgKey &&
      !c.orgKey.startsWith('import.') &&
      c.label &&
      (c.label.toLowerCase() === name.toLowerCase() || sameName(c.label, name)),
  );

/**
 * What a typed line asks Mirror to do, or null when it asks for no such thing. `was` is read from
 * the records, so that the person sees what it is now beside what it would be.
 */
export async function askedToDo(
  db: MirrorDB,
  question: string,
  context: Context,
  month: ProfitMonth,
  now: number,
  zone: string,
  /** What was asked just before. */
  before = '',
  /** As it was typed, before its spelling was put right. */
  typed = question,
): Promise<Asked | null> {
  // A new name can be another client's, so who is meant is said before it.
  const naming = namingIn(question);
  if (naming?.name) naming.name = namingIn(typed)?.name ?? naming.name;
  const { found, missing, rest, close, part } = clientsIn(naming?.who ?? question, month);
  const whole = plain(rest);
  const text = whole
    .replace(POLITE, '')
    .replace(/\bfirst of\b/g, '1st of')
    .replace(/^cancel (?=.*\b(budget|fee)$)/, 'remove ')
    .replace(/^(?:correct|enter|record|save) (?=.*\b(?:fees?|prices?)\b)/, 'set ')
    .replace(
      /^(?!.*\?)(~|their) (fee|price|budget|staff cost) (?:should be|needs to be|is now) /,
      'set $1 $2 to ',
    )
    .replace(/^~ (?:time )?budget (?=\d)/, 'set ~ budget to ')
    // "From January set ~ fee to £450".
    .replace(
      /^((?:from|starting|as of|as from|wef|on|next month)\b.*?) ((?:please )?(?:set|put|change|make|raise|increase|lower|reduce|cut|drop|charge|remove)\b.+)$/,
      '$2 $1',
    );
  // What to be reminded of can be anything: "remind me on Friday to check if they paid".
  const remind =
    /^(remind me(?! (what|how|who|which|when|where|why|if|whether|whats|whos|of|again|that|the)\b| ~)|(set|add|make|create) (a |me a )?reminder|put (it|this|that) in my (calendar|diary))\b/.test(
      text,
    );
  if (
    found.length === 1 &&
    /^(what is|whats|what was|show|do|does|is there|has)?\b.*(~|for ~)( have)?( an?| the)?( time)? ?\bbudget( for ~)?$|^(what is|whats|show)( me)? the( time)? budget for ~$/.test(
      whole,
    ) &&
    /^(what|whats|show|does|has|is there|~)\b|^~/.test(whole)
  ) {
    const own = membersOf(await clientLinks(db), found[0] as string);
    const set = (await budgets(db)).filter((b) => own.includes(b.orgKey));
    const whose = clientText(month, found[0] as string);
    return {
      say: set.length
        ? `${whose} has a time budget of ${set.map((b) => `${hoursText(b.minutes * MIN)} a ${b.period}`).join(', and in another application ')}. Your week shows it beside their time.`
        : `${whose} has no time budget. To give them one, say “Set a budget of 10 hours a month for ${whose}”.`,
    };
  }
  if (
    /^(which|what|who|show|list|are|is)\b.*\b(over|under|within|near)( their| its| the)? (time )?budgets?$/.test(
      whole,
    )
  )
    return {
      say: 'Your week shows each client’s time and budget, and how many are over a weekly one.',
    };
  if (!remind && (WONDERING.test(text) || UNTRUE.test(whole))) return null;
  if (whole.split(' ').length > 25) return null;
  // To bump up a budget or a fee is not to make the time look better.
  const heard = interpret(question.replace(/\bbump\b/gi, 'raise'), context, month, now);
  if (heard.op === 'refuse' && (heard.about === 'misstate' || heard.about === 'conduct'))
    return null;
  const spoken = context.where.client ?? context.focus?.client;
  // Someone was named who is not known here. The change is not for whoever was talked about before.
  const stranger = found.length === 0 ? (missing ? '' : strangerIn(rest, month)) : null;
  const client =
    found.length === 1
      ? found[0]
      : found.length === 0 && stranger === null && THEM.test(text)
        ? spoken
        : undefined;
  const named = client ? clientText(month, client) : '';
  /** Two clients in one request: a button that did one of them would look as if it did both. */
  const second =
    found.length === 1 &&
    (clientsIn(rest, month).found.length > 0 ||
      /\b(both|each)\b(?! (month|year|week|quarter|hour|day)\b)/.test(text) ||
      /\b(this|that|another|the other|other) client\b|\b(and|plus) (them|him|her|it)\b|\b(them|him|her) and\b/.test(
        text,
      ) ||
      /~ (and|&|plus) \p{Lu}/u.test(rest.replace(/\s+/g, ' ')));
  const which = (about: string): Asked | null =>
    second
      ? { say: 'Mirror changes one client at a time, so that you can check each. Say the first.' }
      : client
        ? found.length === 1 && (close || goesOn(rest))
          ? { say: `Did you mean ${named}? Say it again with just the name they have.` }
          : null
        : {
            say: stranger
              ? `Mirror has no client called “${stranger}”. Say it again with the name it has.`
              : missing
                ? 'Mirror has no client called that. Say it again with the name it has.'
                : about,
          };

  // "Go on then, do it", after trying a different fee. What was tried was read loosely, so it is
  // read again here as a request, in which every word counts.
  const tried = context.operation;
  const wanted = asRequest(before);
  const trying = tried?.op === 'fee-change' ? tried : null;
  const go =
    trying || wanted
      ? /^(?:(?:do|make|set|apply|save|use|change) (?:it|that|this|the change|that fee|the fee)|go ahead|go for it|put (?:it|that)(?: fee)? in|(?:set|change|update|put) (?:~|their|the) (?:fee|price) to (?:that|this))(?: then| to that| for me)*((?: (?:from|in|on|starting|as of|next month|this month|now)\b.*?)?)(?: (?:please|pls|thanks|ta|cheers))*$/.exec(
          text,
        )
      : null;
  const yes = (trying || wanted) && /^(yes|yep|yeah|yes please|yep please|go for it)$/.test(whole);
  if (go || yes) {
    const of =
      trying?.where.client ?? (wanted ? (clientsIn(wanted, month).found[0] ?? spoken) : undefined);
    if (of && (found.length === 0 || found[0] === of)) {
      const whose = clientText(month, of);
      if (trying?.where.service) return { say: wholeFee(whose) };
      const same = { ...context, operation: null, where: { ...context.where, client: of } };
      const got = wanted && (await askedToDo(db, wanted + (go?.[1] ?? ''), same, month, now, zone));
      if (
        got &&
        ('say' in got || (got.proposal.action.do === 'fee' && got.proposal.action.orgKey === of))
      )
        return got;
      return {
        say: `Say the change in full, so that the right one is made. For example, “Set ${whose}’s fee to £500 a month from January”.`,
      };
    }
  }

  const PAUSED = '( (mirror|measuring|tracking|counting|it|the (timer|clock)|now|please|again))*';
  const paused = new RegExp(
    `^(pause|stop (measuring|counting|tracking|(the |my )?(timer|clock)))${PAUSED}( for (?<long>.+))?$`,
  ).exec(text);
  if (paused) {
    const long = paused.groups?.long;
    const hour = !long || /^(a bit|a while|now|an hour|1 hour|lunch)( please)?$/.test(long);
    if (hour || lengthAt(long ?? ''))
      return ask(
        { do: 'pause' },
        'Pause measuring for an hour?',
        [
          `${hour ? '' : 'A pause here is always an hour. '}It starts again by itself, or when you say resume.`,
        ],
        'Pause',
      );
  }
  if (
    new RegExp(
      `^(resume|unpause|(start|restart|carry on) (measuring|counting|tracking|(the |my )?(timer|clock)))${PAUSED}$`,
    ).test(text)
  )
    return ask({ do: 'resume' }, 'Start measuring again now?', [], 'Resume');

  const saves =
    /^(export|download|save)\b(?!.*\b(email|send|fees? (as|to|at)|as .* fee)\b)/.test(text) &&
    !/\bpdf\b/.test(text) &&
    text.split(' ').length <= 9;
  const prints =
    /^(print\b|(save|make|give|get|export|download)\b.*\bpdf\b)/.test(text) &&
    text.split(' ').length <= 10;
  if (saves || prints) {
    // Both are of the month shown, for every client, so to ask for anything else is not that.
    const shown = month.title.toLowerCase();
    const calendar = monthKeyOf(now, zone);
    const lastMonth = startIn('last month', calendar, now, zone)?.from;
    const left = text
      .replace(shown, ' ')
      .replace(new RegExp(`\\b${shown.replace(/ \d+$/, '')}s?\\b`), ' ')
      .replace(month.monthKey === calendar ? /\bthis months?\b/ : /$^/, ' ')
      .replace(month.monthKey === lastMonth ? /\blast months?\b/ : /$^/, ' ');
    const others = left.split(/[ ~]+/).filter((w) => w && !OF_A_FILE.test(w));
    const narrower =
      /~|\bthis month\b/.test(left) || others.some((w) => NARROWER.test(w) || A_MONTH_SAID.test(w));
    // "Save time on ~" and "print the invoices" are something else.
    if (others.some((w) => !NARROWER.test(w) && !A_MONTH_SAID.test(w))) return null;
    if (
      /^save\b/.test(text) &&
      narrower &&
      !/\b(spreadsheet|csv|excel|pdf|report|figures)\b/.test(text)
    )
      return null;
    if (narrower)
      return {
        say: `Mirror ${saves ? 'saves' : 'opens the report for'} the month shown on the dashboard, for every client. That is ${month.title} now. For another month, choose it above first.`,
      };
    return saves
      ? ask(
          { do: 'export' },
          `Save ${month.title} as a spreadsheet?`,
          [
            'Fees, labour and margins are included, and clients are listed by number. The file is saved on this computer.',
          ],
          'Save the file',
        )
      : ask(
          { do: 'print' },
          `Open the report for ${month.title}, ready to print or save as a PDF?`,
          [],
          'Open the report',
        );
  }

  // The words to be reminded of are kept as they were typed, before any spelling was put right.
  if (remind) {
    const own = /remind me|reminder|calendar|diary/i.test(typed) ? typed : question;
    const got = reminder(own, now, zone);
    return 'say' in got && !/\b(gp|yr|wk)\b/i.test(typed) ? reminder(question, now, zone) : got;
  }
  if (/^(change|move|update|delete|remove|cancel) (the|my|that) reminder\b/.test(text))
    return {
      say: 'Once saved, a reminder is in your own calendar, so change it there. You can also ask for a new one here.',
    };
  if (/^(put|add|set|make|create)\b.*\b(my|the) (calendar|diary)\b/.test(text))
    return {
      say: 'Ask for it as a reminder. For example, “Remind me on Friday at 2pm to call them”.',
    };
  // "Give me the top 3 clients by fee" asks to see something.
  if (/^((give|get|show|make) (me|us)|make an? (list|table))\b/.test(text)) return null;

  const verb =
    /^(set|charge(?= (~|them|it) (£ ?)?\d)|put|change|update|make|move|switch|adjust|amend|raise|increase|up|bump|lift|hike|lower|reduce|decrease|cut|drop|bring|push|add|remove|delete|clear|take|knock|shave|deduct|give|get rid of)\b(?! in\b)/.exec(
      text,
    )?.[1];

  // "Raise it by 10%", straight after the cost of time, is not about the last client's fee.
  if (
    verb &&
    found.length === 0 &&
    /\b(it|that|this)\b/.test(text) &&
    !/\b(fees?|prices?|budget|hours?|mins|minutes)\b/.test(text) &&
    COST_SAID.test(plain(before))
  )
    return {
      say: 'If that is the cost of staff time, say so. For example, “Set staff cost to £30 an hour”.',
    };

  // "Change it to £80", straight after a question about the target, is not about the fee of the
  // client the answer named first.
  if (
    verb &&
    found.length === 0 &&
    /\b(it|that|this)\b(?! (client|one))/.test(text) &&
    !/\b(fees?|prices?|budget|limit|cap|allowance|hours?|hrs?|mins?|minutes?)\b|\d ?[hm]\b/.test(
      text,
    ) &&
    context.operation?.op === 'target' &&
    context.operation.where.client === undefined
  )
    return { say: `If that is the target, ${TARGET_PLACE} To change a fee, say whose.` };

  if (TARGET_SAID.test(text) && !TARGET_FOR.test(text))
    return { say: `The target is set on the page: ${TARGET_PLACE}` };
  if (NO_SUCH_TARGET.test(text))
    return {
      say: 'The one target Mirror has is what an hour of work should bring in, before costs. It is set on the page, under Below target.',
    };

  // What an hour of staff time costs the practice.
  if (verb && COST_SAID.test(text)) {
    const {
      start,
      said: dated,
      rest: left,
    } = startAt(
      apart(text).replace(/(?<=\d) ?\/ ?(hour|hr|h)\b/, ' an hour'),
      month.monthKey,
      now,
      zone,
    );
    const { amounts, rest: said } = amountsAt(left);
    // It is the practice's, and no one person's or client's.
    const order =
      client || missing || stranger || /~|\b(her|his|their|its|them|him|clients?)\b/.test(said)
        ? null
        : orderIn(
            said.replace(/([@%]\d) ?(?:(?:(?:an|a|per|each|every) |\/ ?)(?:hour|hr)|p ?h)\b/, '$1'),
            COST,
            false,
          );
    if (!order || order === 'gone')
      return {
        say: 'Mirror keeps one cost for an hour of any staff time. For example, “Set staff cost to £30 an hour”.',
      };
    if ('either' in order) return either(money((amounts[order.either]?.n ?? 0) * 100));
    if (!start) return { say: WHICH_MONTH };
    const { from } = start;
    const today = monthKeyOf(now, zone);
    const was = (await datedLabour(db, from))?.pence ?? null;
    const is = (await datedLabour(db, today))?.pence ?? null;
    const pence = worth(order, amounts, was, 1);
    if (typeof pence !== 'number')
      return pence ?? { say: 'None is set yet. Say the amount instead.' };
    if (pence <= 0 || pence > 100_000)
      return { say: 'That is not a cost Mirror can set. Check the amount.' };
    const keeps = await labourKeepsEarlier(db, from);
    const next = await labourAfter(db, from);
    if (next && !dated) return { say: whichOf('The cost of an hour', month.monthKey, next.from) };
    if (pence === was)
      return {
        say: `It is already ${money(pence)} an hour${next ? ` in ${monthTitle(from)}. ${takesOver(next)}` : '.'}`,
      };
    return ask(
      { do: 'cost', was, pence, from },
      `Set what an hour of staff time costs to ${money(pence)}${keeps ? `,${lasting(from, next)}` : ''}?`,
      [
        `${asItIs(is, was, from, 'None is set')}${reach(keeps, dated !== '', from, 'cost')}`,
        ...(next ? [takesOver(next)] : []),
        'Labour cost, profit and margins will be worked out again with it.',
      ],
      'Set the cost',
    );
  }

  // A limit on the time for a client.
  const limit =
    /\b(budget|limit|cap|allowance)\b/.test(text) &&
    (verb ?? /^(give|limit|cap)\b/.exec(text)?.[1]);
  if (limit) {
    // "From 10 to 12 hours": what it is now, and then what it should be.
    const from =
      /\bfrom (\d+(?:\.\d+)?)(?: ?(?:hours?|hrs?|h))?(?: a (?:week|month))? (?=to \d)/.exec(text);
    const length = lengthAt(from ? text.replace(from[0], '') : text);
    // "Give me their budget" and "make a list of those over budget" ask to see something.
    if (!length && /^(give|make|take(?! (away|off))|put|bring|move)\b/.test(text)) return null;
    const unknown = which('Which client is the time budget for? Say it again with their name.');
    if (unknown || !client) return unknown;
    const own = membersOf(await clientLinks(db), client);
    const set = (await budgets(db)).filter((b) => own.includes(b.orgKey));
    // The week counts each entry's budget against that entry's own time.
    const seen = own.filter((key) => !key.startsWith('import.'));
    const orgKey =
      set[0]?.orgKey ?? (seen.length === 1 ? seen[0] : own.length === 1 ? client : null);
    if (set.length > 1 || !orgKey)
      return {
        say: `${named} is in more than one application, and each has a time budget of its own. Set them in your week.`,
      };
    if (!(await db.get('clients', orgKey)))
      return {
        say: `${named} has not been opened in this Mirror, so a budget can’t be set here.`,
      };
    const was = set[0] ?? null;
    const isNow = was ? `It is ${hoursText(was.minutes * MIN)} a ${was.period} now.` : '';
    if (from && was && Number(from[1]) * 60 !== was.minutes)
      return { say: `${isNow} Say what it should be instead.` };
    const per = perIn(length?.rest ?? text);
    const said = (length?.rest ?? text)
      .replace(PERIOD, ' ')
      .replace(/\s+/g, ' ')
      // "Limit ~ to 5 hours", "a 5 hour budget for ~".
      .replace(/^(?:limit|cap) (~|them|they|it) (?:to|at) @0/, 'set the budget for $1 to @0')
      .replace(
        /^(set|give|put|make|add)( ~| them)? (?:a )?@0 (?:time )?(budget|limit|cap)/,
        '$1$2 a $3 of @0',
      );
    const order = orderIn(said, 'budget|time budget|limit|time limit|cap|allowance', false);
    if (order === 'gone' && was && per !== null && per !== was.period)
      return { say: `${isNow} To take it away, say “Remove ${named}’s budget”.` };
    if (order === 'gone')
      return was
        ? ask(
            { do: 'budget', orgKey, was, minutes: null, period: was.period },
            `Take away ${named}’s time budget?`,
            [isNow],
            'Take it away',
          )
        : { say: `${named} has no time budget.` };
    if (order && 'either' in order && length) return either(hoursText(length.ms));
    if (
      !order ||
      !length ||
      'either' in order ||
      order.share ||
      (per !== null && per !== 'week' && per !== 'month')
    )
      return {
        say: `How many hours, and is it by the week or the month? For example, “Set a budget of 10 hours a month for ${named}”.`,
      };
    const moves = 'by' in order;
    if (moves && (!was || (per !== null && per !== was.period)))
      return {
        say: `${isNow || `${named} has no time budget yet.`} Say what it should be instead.`,
      };
    const size = Math.round(length.ms / MIN);
    const minutes = moves && was ? was.minutes + (order.way === 'up' ? size : -size) : size;
    const period = per === 'week' || per === 'month' ? per : (was?.period ?? 'month');
    // The same length of time for both, to tell whether it goes up or down.
    const inMonth = (n: number, by: Budget['period']) => (by === 'week' ? (n * 52) / 12 : n);
    if (!moves && order.adds && was) return either(hoursText(length.ms));
    if (
      minutes <= 0 ||
      (!moves &&
        was &&
        against(order.way, inMonth(minutes, period), inMonth(was.minutes, was.period)))
    )
      return { say: `${isNow} Say what it should be instead.` };
    return ask(
      { do: 'budget', orgKey, was, minutes, period },
      `Give ${named} a budget of ${hoursText(minutes * MIN)} a ${period}?`,
      isNow ? [isNow] : [],
      'Set the budget',
    );
  }

  // Work done away from the browser. The end of a year or a month is work, and not when it was done.
  const work = text
    // "I spent 2 hours on ~ yesterday".
    .replace(
      /^(?:i|ive|i have) (?:just |also )?(?:spent|did|done|worked) (?=\d|an? |half|\w+ (?:and a half )?(?:hours|minutes|mins)\b)/,
      'log ',
    )
    .replace(/\b(year|month|quarter)[ -]ends?\b/g, 'accounts')
    .replace(EACH_TIME, '')
    .replace(FOR_MONTH, '')
    .replace(/\bcredit control\b/g, 'chasing')
    .replace(
      /\b((?:fix|correct|sort|find)\w*) (?:the |their |some |out )?(?:errors?|mistakes?)\b/g,
      '$1',
    );
  const add =
    /^(add|log|record|put|enter|book)\b(?! (up|together|of)\b)/.test(work) &&
    !/\b(fee|price|£|quid|month|unplaced|leftover|no client|them all|all of)\b/.test(work);
  const long =
    add &&
    /(?:\b|\d)(?:hours?|hrs?|minutes?|mins?)\b|\b\d+ ?(h|m)\b|\b\d+ ?(?:h|hrs?) ?\d+ ?(?:m|mins?)?\b|\b(a|half a|\d+) (full |whole )?days?\b(?! ago)/.test(
      work,
    );
  if (long && !/^put .*\b(back|limit)\b|\breminder\b/.test(work)) {
    const { day, said, lead, next, rest: left } = dayAt(work, now, zone);
    const length = lengthAt(left);
    const others = (length?.rest ?? left)
      .replace(/^\w+/, '')
      .replace(/\bon (my|our) behalf\b/g, ' ')
      .split(/[ /&+-]+/)
      .filter((w) => w && !/^(~|@0)$/.test(w) && !JOINS.test(w) && !OF_WORK.test(w));
    const polite = /^\W*(?:(?:hi|hey|ok|okay|please|mirror)\W+)*(?:can|could|will) (?:you|u)\b/i;
    if ((/\?\s*$/.test(question) && !polite.test(question)) || others.some((w) => ASKS.test(w)))
      return null;
    if (
      !length &&
      !/\d|\b(day|half|quarter|hour|few|couple)\b/.test(left.replace(/^\w+/, '')) &&
      /\bhours\b/.test(left)
    )
      return null;
    const unknown = which('Which client was that for? Say it again with their name.');
    if (unknown || !client) return unknown;
    if (!(await db.get('clients', client)))
      return {
        say: `${named} has not been opened in this Mirror, so time can’t be added here.`,
      };
    const again = `For example, “Add 2 hours 30 minutes for ${named} yesterday”.`;
    if (!length || /^\w+ [−–-]/.test(left))
      return { say: `How long was it, in hours and minutes? ${again}` };
    const { ms } = length;
    if (ms > 16 * HOUR) return { say: 'That is more than a day’s work. Add it a day at a time.' };
    if (day === null && /^(on |for )*(last|this) \w+day$/.test(said))
      return {
        say: 'Which day is that? Say the date, such as “on 21 December”, or “yesterday”.',
      };
    if (day === null)
      return {
        say: 'Mirror can add it to today, yesterday or a day of the last week. For another date, use your week.',
      };
    // Every word has to be one that is known to change nothing about what is added.
    const weekday = said !== '' && !/today|yesterday|this (morning|afternoon|evening)/.test(said);
    const odd =
      others[0] ??
      // "In 30 minutes" is when, and not how long.
      (/\bin (about )?@0/.test(length.rest)
        ? 'in'
        : /^(to|as|of|and|with|than|like)$/.test(lead) ||
            // "For the Friday meeting", "prep for Friday".
            (weekday && (new RegExp(`^(${EVENT})$`).test(next) || lead === 'the')) ||
            (weekday && /^for\b/.test(said) && OF_WORK.test(lead))
          ? `${lead} ${said}`.trim()
          : null);
    if (odd) return { say: `Mirror did not follow “${odd}”, so nothing is added. ${again}` };
    // "Northgate planning", when only Northgate Dental is known.
    const beside = [/~ ([a-z]+)/, /([a-z]+) ~/].some((p) =>
      A_BUSINESS.test(p.exec(length.rest.replace(/\s+/g, ' '))?.[1] ?? ''),
    );
    if (part && beside)
      return { say: `Did you mean ${named}? Say it again with the whole of their name.` };
    // "Book 2 hours on Friday" is as likely to be the one to come.
    if (
      weekday &&
      (/^book\b|^put .*\bdown\b/.test(work) ||
        new RegExp(`^(add|put|enter) (a|an|in a) (@0 )?(\\w+ )?(${EVENT})\\b`).test(length.rest))
    )
      return {
        say: `Mirror adds work that is already done. If it was, say so with “log”. For example, “Log 2 hours for ${named} on Monday”.`,
      };
    const kind = WORK.find(([p]) => p.test(text))?.[1] ?? 'unspecified';
    const activity =
      (kind === 'client_contact' || kind === 'chasing_documents') && OTHERS.test(text)
        ? 'unspecified'
        : kind;
    const when =
      day === dayStart(now, zone)
        ? 'today'
        : zoneFormat(zone, { weekday: 'long', day: 'numeric', month: 'long' }).format(day);
    return ask(
      { do: 'hours', orgKey: client, ms, day, activity },
      `Add ${hoursText(ms)} for ${named} ${when === 'today' ? 'today' : `on ${when}`}?`,
      [
        `It goes on your timesheet as work away from the browser, entered by you${activity === 'unspecified' ? '' : `: ${activityLabel(activity).toLowerCase()}`}.`,
        'Leave it if Mirror already measured this work, or it would count twice.',
      ],
      'Add the time',
    );
  }

  // What a client is called.
  if (
    naming &&
    (!/^name\b/i.test(naming.who) || (client && /^\W*\p{Lu}/u.test(naming.name ?? '')))
  ) {
    const unknown = which('Which client is that? Say it again with their name.');
    if (unknown || !client) return unknown;
    if (
      !naming.name ||
      !/^((re)?name (~|them|it|(this|that|the) (client|one))|(change|set|update|correct) (~|their|its|(this|that|the) clients?) name|(change|set|update|correct) (the )?(clients? )?name from ~|(change|set) (the )?name (of|for) (~|them|(this|that|the) client))$/.test(
        text
          .replace(/["“”]/g, '')
          .replace(/\b(the |this )?client ~/, '~')
          .replace(/~ client\b/, '~')
          .replace(/\s+/g, ' ')
          .trim(),
      )
    )
      return {
        say: `What should ${named} be called? For example, “Rename ${named} to Smith & Co”.`,
      };
    const name = nameIn(naming.name);
    if (!name || name.length > 80)
      return {
        say: `Mirror could not tell where the new name ends. Put it in quotation marks, such as: Rename ${named} to “Smith & Co”.`,
      };
    if (await isTaken(db, client, name, [...month.names.values()]))
      return { say: `Another client is already called “${name}”.` };
    const record = await db.get('clients', client);
    if (!record)
      return { say: `${named} has not been opened in this Mirror, so they can’t be named here.` };
    const was = record.label ?? null;
    if (was === name) return { say: `They are already called “${name}”.` };
    return ask(
      { do: 'name', orgKey: client, was, name },
      `Call ${named} “${name}” from now on?`,
      [
        (await practiceRole(db)) === 'owner'
          ? 'The name is shared with your practice.'
          : 'The name is kept on this computer.',
      ],
      'Change the name',
    );
  }

  // What a client pays.
  if (!verb) return null;
  const ofFee = /\b(fees?|prices?|charge)\b/.test(text);
  // Of their time, or of a margin, and not of what they pay.
  if (!ofFee && !/£/.test(text) && (/\b(hours?|time|budget)\b/.test(text) || lengthAt(text)))
    return null;
  if (/\bmargin\b/.test(text)) return null;
  // "Charge ~ £450 a month from January".
  const charged = /^charge (~|them|it) (?=£ ?\d|\d)/.test(text);
  const {
    start,
    said: dated,
    rest: left,
  } = startAt(
    apart(charged ? text.replace(/^charge (\S+) /, 'set $1 to ') : text),
    month.monthKey,
    now,
    zone,
  );
  const per = perIn(left);
  const { amounts, rest: said } = amountsAt(
    left
      .replace(PERIOD, ' ')
      // A fee here is always without VAT, so to say so adds nothing.
      .replace(/ ?(?:\+ ?|\b(?:plus|ex|exc|excl\w*|excluding|without|before|net of) )vat\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  // "Their fee should be £500?" asks for a view.
  if (/\?\s*$/.test(question) && /^(~|their|the) .*should be\b/.test(whole)) return null;
  const order = orderIn(said, 'fees?|prices?|charge', true);
  // Without either, "charge them £450" goes on asking what if.
  if (charged && (!order || (per === null && !dated))) return null;
  // "Make it 450" and "put it up another £20" go on from trying another fee, to try the next.
  if (
    trying &&
    !(dated && order && order !== 'gone' && 'to' in order && !order.share) &&
    found.length === 0 &&
    /^\w+ (it|that|this)\b|\b(to|off|on|from) (it|that|this)$/.test(text)
  )
    return null;
  // "Add 2 to ~" may be hours, and "set ~ to 12" a budget.
  const bare = !ofFee && per === null && !amounts.some((a) => a.money);
  if (bare && order && order !== 'gone' && !('by' in order && order.share)) {
    const n = amounts[0]?.n ?? 0;
    const much = 'share' in order && order.share ? `${n}%` : `£${n}`;
    return (
      which('Whose fee is that? Say it again with the client’s name.') ?? {
        say: `Is that ${named}’s fee? Then say so, as in “Set ${named}’s fee to ${much}”.`,
      }
    );
  }
  if (bare && !order) return null;
  if (!order && !ofFee && !amounts.length) return null;
  if (/\b(all|every\w*|each client)\b/.test(said))
    return ofFee
      ? {
          say: 'Mirror changes one fee at a time here, so that you can check each. To change many at once, bring them in from a spreadsheet.',
        }
      : null;
  // "Change Client A's fee" says no amount, and a question can start in the same way.
  if (!order && !amounts.length && !/\d|#/.test(said)) return null;
  const unknown = which('Whose fee is that? Say it again with the client’s name.');
  if (unknown || !client) return unknown;
  if (WITH_VAT.test(text)) return { say: BEFORE_VAT };
  if (
    !order &&
    (SERVICE_WORDS.some(([p]) => p.test(said)) ||
      /\b(vat|cis|self assessment|service)\b/.test(said) ||
      month.services.some((s) => said.includes(s.name.toLowerCase())))
  )
    return { say: wholeFee(named) };
  // "By 5% a year" goes on and on, and a fee here is changed once.
  const again =
    order !== null &&
    order !== 'gone' &&
    !('either' in order) &&
    (order.share
      ? perIn(left.replace(OF_THE_FEE, ' ')) !== null
      : 'by' in order &&
        /\b(every|each) (month|mth|year|yr|quarter|week)\b|\b(annually|yearly|quarterly|monthly|weekly)\b/.test(
          left.replace(OF_THE_FEE, ' '),
        ));
  if (again)
    return {
      say: `Mirror changes a fee once, and not again each time. For example, “Raise ${named}’s fee by 5% from April”.`,
    };
  if (order === 'gone' && per !== null && per !== 'month')
    return {
      say: `Mirror has one fee for ${named}, by the month. To take that away, say “Remove ${named}’s fee”.`,
    };
  if (!order || per === 'unclear' || per === 'hour' || per === 'day')
    return {
      say: `Mirror did not follow all of that, so nothing is changed. For example, “Set ${named}’s fee to £500 a month from January”.`,
    };
  if (order !== 'gone' && 'either' in order)
    return either(money((amounts[order.either]?.n ?? 0) * 100));
  if (!start) return { say: WHICH_MONTH };
  // "Make it £480", after "set their fee to £500 from January", leaves the month in doubt.
  if (
    !dated &&
    found.length === 0 &&
    /\b(it|that|this)\b/.test(text) &&
    /\b(fees?|prices?)\b/.test(plain(before)) &&
    startAt(plain(before), month.monthKey, now, zone).said
  )
    return { say: WHICH_MONTH };
  // "Add £200 this month" is as likely to be for that month only.
  if (
    order !== 'gone' &&
    'by' in order &&
    !order.share &&
    /^(add|put|take|knock|deduct|shave|remove|delete)\b/.test(text) &&
    /^(in|this|next|last)\b/.test(dated)
  )
    return {
      say: `A fee here stays until it is changed, and is not for one month. If that is what you mean, say “from”, as in “Raise ${named}’s fee by £50 from January”.`,
    };
  return feeOf(
    db,
    client,
    order,
    amounts,
    { ...start, dated: dated !== '' },
    per ?? 'month',
    month,
    monthKeyOf(now, zone),
  );
}

/** An order with one plain meaning. */
type Change = Exclude<Order, 'gone' | { either: number }>;

const OF_THE_FEE = /\b(monthly|annual|yearly|quarterly|weekly) (?=fees?\b|prices?\b|charge\b)/g;
const WITH_VAT = /\b(inc\w*|with|gross)( of)?( the)? vat\b|\bvat inc\w*|\bgross\b/;
const BEFORE_VAT = 'Fees in Mirror are without VAT. Say the amount before VAT is added.';
const wholeFee = (named: string) =>
  `Mirror sets ${named}’s whole fee here. To say what one service is for, open the client on the dashboard and split the fee between services.`;
/** "Raise it £450" may mean by that much, or to it. */
const either = (amount: string): Asked => ({
  say: `Is that to ${amount}, or by ${amount}? Say it again with “to” or “by”.`,
});

/** What it is today, and what it is in the month the change starts from when that is not the same. */
const asItIs = (is: number | null, was: number | null, from: MonthKey, none: string) =>
  is === was
    ? was === null
      ? `${none} now`
      : `It is ${money(was)} now`
    : was === null
      ? `${none} in ${monthTitle(from)}`
      : is === null
        ? `It is ${money(was)} in ${monthTitle(from)}`
        : `It is ${money(is)} now, and ${money(was)} in ${monthTitle(from)}`;
/** A later one that was given already is not changed by this. */
const takesOver = ({ from, pence }: { from: MonthKey; pence: number | null }) =>
  pence === null
    ? `It ends in ${monthTitle(from)}, as already set.`
    : `From ${monthTitle(from)} it is ${money(pence)}, as already set.`;

const COST =
  'staff costs?|labour costs?|team costs?|staff time costs?|labour rates?|staff cost rates?|cost (?:of|per) (?:an? )?(?:staff )?(?:hour|hr)(?: of (?:staff |labour )?time)?|hourly (?:staff |labour )?costs?|staff hourly costs?';

/** From when to when, where another one was already given for later. */
const lasting = (from: MonthKey, next: { from: MonthKey } | null) => {
  if (!next) return ` from ${monthTitle(from)} on`;
  const [y, m] = next.from.split('-').map(Number) as [number, number];
  const until = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  return until <= from
    ? ` for ${monthTitle(from)} only`
    : ` from ${monthTitle(from)} to ${monthTitle(until)} only`;
};
/** With another one given for later, it has to be said which of them is to change. */
const whichOf = (what: string, from: MonthKey, next: MonthKey) =>
  `${what} changes again in ${monthTitle(next)}. Say the month this one starts from, such as “from ${monthTitle(from)}” or “from ${monthTitle(next)}”.`;

/** Which months a change counts for. The first one given counts for every month there is. */
const reach = (keeps: boolean, dated: boolean, from: MonthKey, what: 'fee' | 'cost') =>
  keeps
    ? `. Earlier months keep the ${what} they had.`
    : dated
      ? `. It is the only one, so every month will use it, and not just those from ${monthTitle(from)}.`
      : '. It is the only one, so every month will use it, earlier ones too.';

/** "Cut it to £500" is not meant when it is £400 now. */
const against = (way: 'up' | 'down' | null, is: number, was: number) =>
  (way === 'up' && is < was) || (way === 'down' && is > was);

/** What an order comes to in pence. Null where there is nothing to move; words where it is at odds. */
function worth(
  order: Change,
  amounts: readonly { n: number }[],
  was: number | null,
  share: number,
): number | null | { say: string } {
  const n = amounts['to' in order ? order.to : order.by]?.n ?? Number.NaN;
  if (was === null && (order.share || 'by' in order)) return null;
  const now = was ?? 0;
  if ('to' in order) {
    // "From £450" when it is £400: another client, or an old figure, is in mind.
    const said =
      order.was === undefined ? null : Math.round((amounts[order.was]?.n ?? 0) * 100 * share);
    if (said !== null && was !== null && said !== was)
      return {
        say: `It is ${money(was)}, and not ${money(said)}. Say what it should be instead.`,
      };
    const pence = Math.round(order.share ? (now * n) / 100 : n * 100 * share);
    return was !== null && against(order.way, pence, was)
      ? { say: `It is ${money(was)} now. Say what it should be instead.` }
      : pence;
  }
  const move = Math.round(order.share ? (now * n) / 100 : n * 100 * share);
  return order.way === 'up' ? now + move : now - move;
}

/** How often it is paid, taken out so that what is left is the amount. */
const PERIOD =
  /(\b(a|per|each|every)|\/) ?(month|mth|mo|year|yr|annum|quarter|qtr|fortnight|week|wk)\b|\b(monthly|pcm|annual(ly)?|yearly|quarterly|fortnightly|weekly|p ?a|p ?m|p ?w)\b/g;
const WHICH_MONTH =
  'Which month should it start from? Say the year too if it could be either one, as in “from April 2027”. A fee or a cost then stays until it is changed.';
const ask = (action: Action, lead: string, support: string[], yes: string): Asked => ({
  proposal: { action, lead, support, yes },
});

async function feeOf(
  db: MirrorDB,
  orgKey: string,
  order: Change | 'gone',
  amounts: readonly { n: number }[],
  { from, partWay, dated }: { from: MonthKey; partWay: boolean; dated: boolean },
  per: Exclude<Per, 'hour' | 'day'>,
  month: ProfitMonth,
  today: MonthKey,
): Promise<Asked> {
  const named = clientText(month, orgKey);
  if (!(await db.get('clients', orgKey)))
    return { say: `${named} has not been opened in this Mirror, so their fee can’t be set here.` };
  const was = (await feesIn(db, from)).get(orgKey)?.fee?.pence ?? null;
  const keeps = await feeKeepsEarlier(db, orgKey, from);
  const is = (await feesIn(db, today)).get(orgKey)?.fee?.pence ?? null;
  const startsWith = (next: { from: MonthKey } | null) => (keeps ? lasting(from, next) : '');
  if (order === 'gone') {
    const next = await feeAfter(db, orgKey, from, null);
    return was === null
      ? { say: `${named} has no fee in ${monthTitle(from)}.` }
      : ask(
          { do: 'fee', orgKey, was, pence: null, from },
          `Take away ${named}’s fee${startsWith(next)}?`,
          [
            `${asItIs(is, was, from, 'They have no fee')}. ${keeps ? 'Earlier months keep it.' : 'Earlier months lose it too, as it is the only one they have.'}`,
            ...(next ? [takesOver(next)] : []),
          ],
          'Take it away',
        );
  }
  // What is paid by the year, quarter or week, as the month it comes to.
  const share = MONTHLY[per];
  if ('to' in order && order.adds && was !== null)
    return either(money(Math.round((amounts[order.to]?.n ?? 0) * 100)));
  const pence = worth(order, amounts, was, share);
  if (pence === null)
    return {
      say: `${named} has no fee yet, so there is nothing to change it by. Say the amount instead.`,
    };
  if (typeof pence !== 'number') return pence;
  if (!(pence >= 0 && pence <= MOST_FEE))
    return { say: 'That is not a fee Mirror can set. Check the amount.' };
  const said = Math.round((amounts['to' in order ? order.to : order.by]?.n ?? 0) * 100);
  const next = await feeAfter(db, orgKey, from, pence);
  if (next && !dated) return { say: whichOf(`${named}’s fee`, from, next.from) };
  if (pence === was)
    return {
      say: `${named}’s fee is already ${money(pence)} a month${next ? ` in ${monthTitle(from)}. ${takesOver(next)}` : '.'}`,
    };
  const parts = (await feesIn(db, from)).get(orgKey)?.parts;
  const parted = parts && splitFee(parts, was ?? 0, 0) && !splitFee(parts, pence, 0);
  const starts = startsWith(next);
  return ask(
    { do: 'fee', orgKey, was, pence, from },
    `Set ${named}’s fee to ${money(pence)} a month${starts && `,${starts}`}?`,
    [
      `${asItIs(is, was, from, 'They have no fee')}${reach(keeps, dated, from, 'fee')}`,
      ...(next ? [takesOver(next)] : []),
      ...(per !== 'month' && !order.share
        ? [`${money(said)} a ${per} is ${money(Math.round(said * share))} a month.`]
        : []),
      ...(parted
        ? [
            'The split between services adds up to more than that, so it will not count until it is changed.',
          ]
        : []),
      ...(partWay && keeps ? ['A fee counts for the whole of the month it starts in.'] : []),
    ],
    'Set the fee',
  );
}

/** Without "please", "thanks" and marks at the end, however many there are. */
function withoutManners(question: string): string {
  const said = question
    .replace(/(?<![\s.!?])[\s.!?]+$/, '')
    .replace(/(?<![\s,])[\s,]+(please|pls|plz|thanks|thank you|thx|ta|cheers)$/i, '');
  return said === question ? said : withoutManners(said);
}

/** Splits "on Friday to check the fees" and "to check the fees on Friday" into when and what. */
function reminderIn(
  question: string,
  now: number,
  zone: string,
): { when: ReturnType<typeof whenIn>; about: string } {
  const said = withoutManners(question.trim());
  const m =
    /(?:remind me|reminder(?: for me)?|(?:calendar|diary))\b(?: please\b)?[\s,]*(.*?)(?:(?:^|\s+|\b)(?:to|about)\s+(.+))?$/i.exec(
      said,
    );
  const first = plain(m?.[1] ?? '')
    .replace(/ please$/, '')
    .replace(/^for /, '');
  const about = m?.[2]?.trim() ?? '';
  if (first) return withTime(whenIn(first, now, zone), about, now, zone);
  // At the end, then: the longest run of words there that says only when.
  const words = about.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const last = words.slice(i).join(' ');
    // "Call ~ tomorrow about VAT" has it in the middle.
    const more = / ((?:about|re|regarding|to (?:discuss|talk|go (?:over|through)))\s.+)$/i.exec(
      last,
    );
    const end = plain(more ? last.slice(0, more.index) : last);
    const when = whenIn(end, now, zone);
    if (!when) continue;
    const what = words.slice(0, i).join(' ');
    if (more && !ANOTHER_TIME.test(plain(more[1] as string)) && !NOT_WHEN.test(plain(what)))
      return ANOTHER_TIME.test(plain(what))
        ? { when: null, about }
        : { when, about: `${what} ${more[1]}` };
    if (more) return { when: null, about };
    // "Do the year end on Friday": the job, and not a date it ends.
    const job = /\b(year|month|quarter) end$/.test(plain(what)) && !A_DATE.test(end);
    // "A week before 31 January", "the fee agreed on 1 December" and "prep for the meeting on
    // Friday" are not that day, and with another day or time beside it, it is not clear which.
    return /^for\b/.test(end) ||
      (!job && NOT_WHEN.test(plain(what))) ||
      ANOTHER_TIME.test(plain(what))
      ? { when: null, about }
      : { when, about: what.replace(/[\s,]+$/, '') };
  }
  return { when: null, about };
}

/** The day at the end is a part of what to be reminded of, or comes round again. */
const NOT_WHEN =
  /\b(every|each) \w+|\b(before|after|every|each|until|till|since|by|from|than|not|except|but|to|of|for|last|next|this|due|sent|paid|made|given|held|or|and|any day|instead|weekly|monthly|daily|quarterly|yearly|annually|\w{2,}ed|ending|starting|beginning|end|ends|ye|y\/e|weeks?|days?|months?|meetings?|visits?|deadlines?|appointments?|hearing|cut off|cutoff|(?<!\ba |^)call)$/;
const A_DATE = new RegExp(`\\b(${MONTH_NAMES})\\b|\\d(st|nd|rd|th)\\b|\\d/\\d`);
/** A day or a time said in what to be reminded of. "May" and "march" are more often words. */
const ANOTHER_TIME =
  /\b(today|tonight|tomorrow|tmrw|tomoz|yesterday|noon|midday|midnight|christmas|easter|weekend|(this|next|last) (week|month|year|quarter)|(mon|tues|wednes|thurs|fri|satur|sun)day|(mon|tue|tues|wed|weds|thu|thur|thurs|fri)|(in|by|on|from|of|since|\d{1,2}|\d(st|nd|rd|th)) (january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)|\d{1,2}([ .]\d{2})? ?(am|pm)|at \d{1,2}|\d{1,2}(st|nd|rd|th))\b/;

/** "On Friday to call them at 3pm" has the time after what to do. A meeting's time stays its own. */
function withTime(when: ReturnType<typeof whenIn>, about: string, now: number, zone: string) {
  const at =
    /[\s,]+(at \d{1,2}(?:[:.]\d{2})? ?(?:am|pm|o['’]?clock)?|\d{1,2}(?:[:.]\d{2})? ?(?:am|pm))$/i.exec(
      about,
    );
  const what = at ? about.slice(0, at.index) : about;
  if (
    !when ||
    !at ||
    // "Set the cost at 22" has no time in it.
    (!/(am|pm|clock)$/i.test(at[1] as string) &&
      !/^(call|ring|phone|email|speak|talk|text|message|chase|meet)\b/i.test(what)) ||
    /\b(before|after|until|by|due|about|for|re|regarding|meeting|call|visit|appointment|hearing|deadline|cut off|clos\w+|open\w*|start\w*|end\w*|finish\w*|is|are|was)\b/.test(
      plain(what).replace(/^\w+/, ''),
    )
  )
    return { when, about };
  const { hour } =
    whenIn(`tomorrow ${plain((at[1] as string).replace(':', '.'))}`, now, zone) ?? {};
  // Two times, or one that can't be read, leave it open.
  if (when.hour !== null || hour === undefined) return { when: null, about };
  return { when: { ...when, hour }, about: what };
}

function reminder(question: string, now: number, zone: string): Asked {
  const { when, about } = reminderIn(question, now, zone);
  const hour = when?.hour ?? 9;
  // By the clock, which on two days of the year is not so many hours after midnight.
  const { year, month, day } = zoneParts(when?.day ?? now, zone);
  const at = when
    ? zoneTime(zone, year, month, day, Math.floor(hour), Math.round((hour % 1) * 60))
    : 0;
  if (!when || at <= now)
    return {
      say: 'Which day and time? For example, “Remind me on Friday at 2pm to check the fees”.',
    };
  const what = about.slice(0, 120) || 'Look at Mirror';
  const says = what.charAt(0).toUpperCase() + what.slice(1);
  const time = zoneFormat(zone, { hour: 'numeric', minute: '2-digit', hour12: true })
    .format(at)
    .replace(':00', '');
  return ask(
    { do: 'remind', at, about: says },
    `Make a reminder for ${zoneFormat(zone, { weekday: 'long', day: 'numeric', month: 'long', ...(when.day - now > 300 * 24 * HOUR ? { year: 'numeric' } : {}) }).format(when.day)} at ${time}: “${says}”?`,
    [
      'Mirror saves a calendar file on this computer. Open it to add the reminder to your calendar.',
    ],
    'Save the reminder',
  );
}

/** What the dashboard does for the chat, since it is not a matter of the records. */
export interface Tools {
  pause: (on: boolean) => Promise<unknown>;
  export: () => void;
  print: () => void;
  remind: (at: number, about: string) => void;
}

export interface Done {
  said: string;
  /** Puts it back. False when something has been changed since, which is then left alone. */
  undo?: (db: MirrorDB) => Promise<boolean>;
}

const CHANGED =
  'That has been changed since Mirror asked, so nothing was done. Ask again to see what it is now.';

/**
 * Does the work, and gives a way to put back just what it touched. Something else changed since,
 * such as another client's fee, is no reason not to; the same thing changed since is.
 */
async function around(db: MirrorDB, work: () => Promise<unknown>): Promise<Pick<Done, 'undo'>> {
  const look = async () => {
    const [facts, fees, clients, pence, set] = await Promise.all([
      allFacts(db),
      db.getAll('fees'),
      db.getAll('clients'),
      db.get('meta', 'labourPence'),
      db.get('meta', 'labourSet'),
    ]);
    return {
      facts: new Map(facts.flatMap((f) => ('id' in f ? [[f.id, f] as const] : []))),
      fees: new Map(fees.map((f) => [f.orgKey, f])),
      labels: new Map(clients.map((c) => [c.orgKey, c.label])),
      cost: { labourPence: pence, labourSet: set },
    };
  };
  type Known = Awaited<ReturnType<typeof look>>;
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
  /** What a stored answer is about: clients, or the cost of time. */
  const about = (id: string, k: Known): string[] => {
    const f = k.facts.get(id);
    switch (f?.kind) {
      case 'fee':
      case 'fee-split':
        return [f.orgKey];
      case 'link':
        return [f.orgKey, f.to];
      case 'rate':
        return ['rate'];
      case 'withdraw':
        return about(f.target, k);
      default:
        return [];
    }
  };
  const before = await look();
  await work();
  const after = await look();
  const added = [...after.facts.values()].filter((f) => !before.facts.has(f.id));
  const moved = <T>(was: Map<string, T>, is: Map<string, T>) =>
    [...new Set([...was.keys(), ...is.keys()])].filter((k) => !same(was.get(k), is.get(k)));
  const fees = moved(before.fees, after.fees);
  const labels = moved(before.labels, after.labels);
  const cost = !same(before.cost, after.cost);
  const touched = new Set([
    ...added.flatMap((f) => about(f.id, after)),
    ...fees,
    ...(cost ? ['rate'] : []),
  ]);
  return {
    undo: async () => {
      const now = await look();
      // An entry joined to the client has its fee in common with it.
      for (const [from, to] of await clientLinks(db))
        if (touched.has(from) || touched.has(to)) touched.add(from).add(to);
      // What was done since and undone again leaves the same answers in force, if not the same ids.
      const live = (k: Known) => {
        const gone = new Set(
          [...k.facts.values()].flatMap((f) => (f.kind === 'withdraw' ? [f.target] : [])),
        );
        return [...k.facts.values()]
          .filter((f) => f.kind !== 'withdraw' && !gone.has(f.id))
          .filter((f) => about(f.id, k).some((key) => touched.has(key)))
          .map(({ id, ...f }) => ({ id, says: JSON.stringify(f) }));
      };
      const [then, still] = [live(after), live(now)];
      const says = (all: typeof then) => all.map((f) => f.says).sort();
      const other =
        !same(says(then), says(still)) ||
        [...touched].some((k) => !same(now.fees.get(k), after.fees.get(k))) ||
        labels.some((k) => !same(now.labels.get(k), after.labels.get(k))) ||
        (touched.has('rate') && !same(now.cost, after.cost));
      // The name it had may be another client's by now.
      for (const orgKey of labels) {
        const label = before.labels.get(orgKey);
        if (label && (await isTaken(db, orgKey, label))) return false;
      }
      if (other) return false;
      const mine = added.flatMap((f) => {
        const { id, ...said } = f;
        const it =
          still.find((s) => s.id === id) ?? still.find((s) => s.says === JSON.stringify(said));
        return f.kind === 'withdraw' || !it ? [] : [it.id];
      });
      await withdraw(db, mine);
      // One it took out of force is given again, as it was.
      for (const w of added) {
        const was = w.kind === 'withdraw' ? before.facts.get(w.target) : undefined;
        if (was) await addFact(db, { ...was, id: crypto.randomUUID() } as typeof was);
      }
      const tx = db.transaction(['fees', 'clients', 'meta'], 'readwrite');
      for (const orgKey of fees) {
        const was = before.fees.get(orgKey);
        if (was) await tx.objectStore('fees').put(was);
        else await tx.objectStore('fees').delete(orgKey);
      }
      for (const orgKey of labels) {
        const c = await tx.objectStore('clients').get(orgKey);
        if (!c) continue;
        const label = before.labels.get(orgKey);
        if (label === undefined) delete c.label;
        else c.label = label;
        await tx.objectStore('clients').put(c);
      }
      if (cost)
        for (const key of ['labourPence', 'labourSet'] as const) {
          const value = before.cost[key];
          if (value === undefined) await tx.objectStore('meta').delete(key);
          else await tx.objectStore('meta').put(value, key);
        }
      await tx.done;
      return true;
    },
  };
}

/** Does what was proposed. Called only when its button is pressed. */
export async function carryOut(db: MirrorDB, action: Action, tools: Tools): Promise<Done> {
  switch (action.do) {
    case 'fee': {
      const { orgKey, was, pence, from } = action;
      if (((await feesIn(db, from)).get(orgKey)?.fee?.pence ?? null) !== was)
        return { said: CHANGED };
      const keeps = await feeKeepsEarlier(db, orgKey, from);
      const next = await feeAfter(db, orgKey, from, pence);
      const back = await around(db, () => setFee(db, orgKey, pence, from));
      return {
        said:
          (pence === null
            ? `Done. The fee is gone${keeps ? ` from ${monthTitle(from)}` : ''}.`
            : `Done. The fee is ${money(pence)} a month${keeps ? ` from ${monthTitle(from)}` : ''}.`) +
          (next ? ` ${takesOver(next)}` : ''),
        ...back,
      };
    }
    case 'cost': {
      const { was, pence, from } = action;
      if (((await datedLabour(db, from))?.pence ?? null) !== was) return { said: CHANGED };
      const keeps = await labourKeepsEarlier(db, from);
      const next = await labourAfter(db, from);
      const back = await around(db, () => setLabourPence(db, pence, from));
      return {
        said: `Done. An hour of staff time costs ${money(pence)}${keeps ? ` from ${monthTitle(from)}` : ''}.${next ? ` ${takesOver(next)}` : ''}`,
        ...back,
      };
    }
    case 'name': {
      const client = await db.get('clients', action.orgKey);
      if (!client)
        return {
          said: 'That client has not been opened in this Mirror, so it can’t be named here.',
        };
      if ((client.label ?? null) !== action.was || (await isTaken(db, action.orgKey, action.name)))
        return { said: CHANGED };
      const back = await around(db, () => nameAndJoin(db, action.orgKey, action.name));
      return { said: `Done. They are “${action.name}” from now on.`, ...back };
    }
    case 'hours': {
      const id = crypto.randomUUID();
      const { day, ms, orgKey, activity } = action;
      await addFact(db, {
        kind: 'manual',
        id,
        ts: Date.now(),
        day,
        start: null,
        ms,
        orgKey,
        activity,
      });
      return {
        said: `Done. ${hoursText(ms)} added to your timesheet.`,
        undo: async () => {
          await withdraw(db, [id]);
          return true;
        },
      };
    }
    case 'budget': {
      const { orgKey, was, minutes, period } = action;
      const now = async () => (await budgets(db)).find((b) => b.orgKey === orgKey) ?? null;
      if (JSON.stringify(await now()) !== JSON.stringify(was)) return { said: CHANGED };
      await setBudget(db, orgKey, minutes === null ? null : { minutes, period });
      const set = JSON.stringify(await now());
      return {
        said:
          minutes === null
            ? 'Done. The budget is gone.'
            : `Done. The budget is ${hoursText(minutes * MIN)} a ${period}. ${period === 'week' ? 'Your week shows how much of it is used.' : ''}`.trim(),
        undo: async () => {
          if (JSON.stringify(await now()) !== set) return false;
          await setBudget(db, orgKey, was);
          return true;
        },
      };
    }
    case 'remind':
      tools.remind(action.at, action.about);
      return { said: 'Saved. Open the file to add it to your calendar.' };
    case 'pause':
      await tools.pause(true);
      return {
        said: 'Paused. It starts again by itself in an hour.',
        undo: async () => {
          await tools.pause(false);
          return true;
        },
      };
    case 'resume':
      await tools.pause(false);
      return { said: 'Measuring again.' };
    case 'export':
      tools.export();
      return { said: 'Saved. The copy is yours to keep safe.' };
    case 'print':
      tools.print();
      return { said: 'The report is open in a new tab.' };
  }
}
