import { type Selection, zoneParts } from '@mirror/core';
import type { Context, Operation } from './ask.ts';
import type { Measure } from './explore.ts';
import { clientsIn, near, tidy } from './interpret.ts';
import type { ProfitMonth } from './profit.ts';

/**
 * Questions known by every word in them. The rules look for a few words and allow any others beside
 * them, so a rule wide enough for all the ways of asking these would also catch other questions.
 * Here one word that is not expected is enough to leave the question to the rules.
 */
const words = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

/** Said in any question, and changing none. */
const FILLER = words(
  `a actually all am an and any are as at be been before bet bit but by can check come
    could did do does for from get give go got had has have here hey hi how i id idea im in is it
    its ive just know let like load long looking many me much my nearly now of ok on or
    our out over please pls quick quickly quite really right roughly say see show so some sorry
    still tbh tell that thats the them then there theres these they this thismonth tho those
    though to too trust up us was we well were weve what whats when which will with would
    yet you your`,
);

const UNPLACED = {
  words: words(
    `about against allocate allocated allocating amount anybody anymore anyone anything anywhere
    arent assign assigned assigning attributed belong belongs big bits chunk client clients
    customer doesnt dont end ended everything fair feeling few filed floating getting given hasnt
    havent home hour hours hrs isnt job knocking leave left link linked loose lost lot match
    matched matching minutes missed missing name need needs never next no nobody not off orphan
    orphaned owt pile place placed placing proportion put putting recorded round sat sitting
    somewhere sort sorted sorting spare stuff tagged tied time total track unallocated unassigned
    unmatched unplaced unsorted waiting who whose without work`,
  ),
  asks: [
    /\b(unplaced|unassigned|unallocated|unsorted|unmatched)\b/,
    /\b(isnt|not|arent|hasnt|havent|dont|never|nobody)\b.*\b(placed?|assign(ed)?|allocated?|sort(ed)?|match(ed)?|attributed|tagged|linked|tied)\b/,
    /\b(not|isnt|arent|hasnt|havent|never|nobody|left|needs?|waiting)\b.*\b(put(ting)?|given|against|match(ed|ing)?|link(ed)?) (to |against |with )*(a |any |the )?(job or )?(client|clients|customer|anyone|anybody|anywhere)\b/,
    /\b(without|no|got no|missing) (a |any )?(client|customer)\b/,
    /\b(hasnt|havent|not|dont|doesnt) (got |have )?(a |any )?(client|customer)\b/,
    /\b(dont|doesnt|not) belongs? to (a |any )?(client|customer|anyone|anybody)\b/,
    /\b(left|still|needs?|waiting|yet)\b.*\bto (be )?(placed?|assign(ed)?|allocated?|sort(ed)?|match(ed)?)$/,
    /\b(is|has|have i|have we|did i|did we)\b.*\b(everything|all)\b.*\b(assigned|allocated|placed|matched|sorted|against a client)\b/,
    /\b(have|did) (i|we) (assign|allocate|place|match|sort)(ed)? everything\b/,
    /\b(time|hours|hrs|work|stuff|bits|any)\b.*\b(without|with no|has no|have no|no) (a )?(home|name (next to|on|against) (it|them))\b/,
    /\b(loose|orphan(ed)?) (time|hours|hrs|work)\b/,
    /\b(isnt|not|havent|hasnt) (yet )?(been )?filed (under|against|to) (a |any )?(client|customer)\b/,
    /\bdid all (of )?(the |thismonth )?(time|hours) end up somewhere\b/,
    /\b(not|havent|never)\b.*\bgot round to matching\b/,
  ],
  // "How many hours have clients not sorted?" is of what they did.
  not: /\b(clients?|customers?) (have|has|had|havent|hasnt|dont|not)\b|\b(sorted|placed|assigned|allocated) (and|or) (un\w+|not)\b|\bhow many clients\b|\bwho(se|s)?\b/,
  // "Is everything sorted?" is of the work, unless time or a client is mentioned.
  of: /\b(time|hours|hrs|minutes|clients?|customers?|anyone|anybody|home|un(placed|assigned|allocated|sorted|matched)|assign\w*|allocat\w*)\b/,
};

const RATE = {
  words: words(
    `back basically best better biggest bottom bring bringing brings client clients comes customer
    customers divide divided dividing each earn earning earns every fee fees gives giving goes
    highest hour hourly hours if last least less lot lowest lucrative money most need once one
    ones only order ours paid pay paying pays per poorest profitable put rank rate rates return
    returns spare spend spent suspect think time top valuable value who whos work worst worth £`,
  ),
  who: /\b(who|whos|which( one)?( of (them|our clients|my clients))?|clients?|customers?|rank)\b/,
  perHour:
    /\b(per|an|each|every|by the) hour\b|\bhour for hour\b|\bhourly\b|\bdivid\w+\b.*\bfees?\b.*\b(time|hours)\b|\b(pays?|paying) (us )?(the )?(best|worst|most|least)\b.*\b(time|hours) (we|i) (put in|spend|spent)\b/,
  best: /\b(best|better|biggest|highest|most|top|valuable|profitable|lucrative)\b/,
  worst: /\b(worst|least|lowest|less|poorest|bottom)\b|\bwhos last$/,
  // Without these "who" may be a colleague, and what a colleague is paid.
  ofClients: /\b(us|me|we|pays|paying|fees?|£|clients?|customers?)\b/,
  // "Who has us paid", "what each client's hours are paid at".
  not: /\bpaid\b|\bwho(s| is| are)? (we|i)\b|\bfor (me|us)\b|\bwho works?\b|\bthey\b|\bof us\b|\bwith us\b|\b(is|are|got) on\b|\bwho have we\b|\bnot\b/,
};

const WORK = {
  words: words(
    `client doing done exactly going gone hours into involve involved job jobs kind kinds list made
    mainly month mostly often one related remind sort sorts spend spending spent stuff task tasks
    thing things time type types where work working`,
  ),
  asks: [
    /\bwhat (did|do|were|was|are|have) (we|i) (actually |really |mostly |mainly )*(doing|do|done|been doing|working on)\b.*\b(for|with|on) (~|(them|that client|it)\b)/,
    /\bwhat (did|do|were|have) (we|i) (actually |really )*(spend|spent|been spending|spending) (it|that|(the|that|our|all|all the|all that|so much|so long) ?(time|hours)?) on\b/,
    /\bwhat (was|were|is) (all )?(it|that|this|those|(the|that|this|those) (time|hours|work)) ((all|mostly|mainly) )?((spent )?on|for)$/,
    /\bwhat did (it|that|(the|that|all the|all that) (time|hours)) (all )?((on|for) (~|them|that client) )?(all )?go (on|into)$/,
    /\bwhere did (it|that|(the|that|all the|all that) (time|hours)) (all )?go on (~|them|that one|that client)$/,
    /\bwhat (was|were) (the|that|those|all that|all the) (time|hours) (on|for) (~|them|that client) (mostly |mainly |all )?(for|on)$/,
    /\bwhat (it|that) was (all )?made up of$/,
    /\bwhat (sorts?|kinds?|types?) of (work|jobs?|tasks?|things?) (do|did) (we|i) do\b/,
    /\blist (of )?(the )?(tasks|jobs|work)\b.*(for|on) (~|them\b)/,
    /\bwhat (kinds?|sorts?|types?) of (work|jobs?|tasks?|things?|stuff) (was|were|is|did) (that|it|this|we|i)\b/,
    /\bwhat (jobs?|tasks?|work) (was|were|is|did) (that|it|this|we|i)\b/,
    /\bwhat (work|jobs|tasks) (that|it|this) (was|involved)\b|^(and |so |ok )*doing what$/,
    /\b(which|what) (jobs|tasks|work) made up (that|the|all that) (time|hours)\b/,
    /\b(list|show me|tell me)\b.*\b(jobs|tasks|work) (we|i) (did|do|have done|were doing)\b/,
  ],
  // What is not the work itself: how much more, or what for in money.
  not: /\bhow (much|many)\b|\bmore\b|\bto do\b/,
};

const COMPARE = {
  words: words(
    `against alongside altogether back backed backwards bad better busier business clients
    comparable compare compared compares comparing comparison difference different direction doing
    done down dropped easier everything feel felt figures firm forwards further generally going
    gone grim harder heading headlines higher imagining improve improved improvement improving
    kidding look looks lower meeting month myself next numbers one overall picked picture poor
    practice previous prevmonth quieter rough since slip slipped stack stronger summary taking
    than things tired together tougher versus vs way weaker went whole wondering worse year`,
  ),
  asks: [
    /\b(better|worse|harder|easier|tougher|stronger|weaker|busier|quieter|up|down|improve\w*|improving|picked up|slip|slipped|dropped|backwards|forwards)\b.*\bprevmonth\b/,
    /\b(compar\w+|against|alongside|vs|versus|difference|different|stack up|next to)\b.*\bprevmonth\b/,
    /\bprevmonth\b.*\b(compar\w+|vs|versus)\b.*\bthismonth\b/,
    /\bdifference between thismonth and prevmonth\b/,
    /\b(heading|going) (in )?the right (way|direction)\b.*\bprevmonth\b/,
    /\bprevmonth was \w+( \w+)? have we picked up$/,
    /^(have|are|did) we (gone|going|go) (backwards|forwards)( in thismonth| overall)?$/,
  ],
  // "Is that better than October?" is of what was just given.
  not: /\b(that|it|them|they|those|these|which|who|whos|how much|how many|before)\b|\byear\b|\bnext month\b|\bwill\b|\bto do\b|^(?!.*\b(than|compar\w*|against|vs|versus|differen\w*|since)\b).*\b(in|up to|during|for|of) prevmonth\b/,
};

const BILLED = {
  words: words(
    `arent billed charged done hasnt havent hours hrs invoiced isnt never not time unbilled
    uninvoiced work`,
  ),
  asks: [
    /\b(time|hours|hrs|work)\b.*\b(havent|hasnt|not|isnt|arent|never)\b.*\b(billed|invoiced)( for)?\b|\b(unbilled|uninvoiced) (time|hours|work)\b/,
  ],
};

const MONTHS =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

const known = (q: string, own: ReadonlySet<string>) =>
  q.split(' ').every((w) => w === '~' || own.has(w) || FILLER.has(w));

/** A letter wrong in a longer word is still that word. */
const spelt = (q: string, own: ReadonlySet<string>) =>
  q
    .split(' ')
    .map((w) =>
      w.length < 6 || own.has(w) || FILLER.has(w)
        ? w
        : ([...own].find((k) => k.length > 5 && near(w, k)) ?? w),
    )
    .join(' ');

/** The months said, as the one shown and the one before it. Any other month is left as it is. */
function dated(text: string, month: ProfitMonth, now: number | undefined, comparing: boolean) {
  const shown = Number(month.monthKey.slice(5)) - 1;
  const before = (shown + 11) % 12;
  const name = (i: number) => {
    const m = MONTHS[i] as string;
    const short = m === 'may' ? '' : `|${m.slice(0, 3)}`;
    // One letter wrong in a long name, as in "octobr".
    return `${m}${short}${m === 'september' ? '|sept' : ''}`;
  };
  const q = text
    .split(' ')
    .map((w) =>
      w.length > 5 && !MONTHS.includes(w)
        ? (MONTHS.find((m) => m.length > 6 && near(w, m)) ?? w)
        : w,
    )
    .join(' ')
    .replace(/\bmonth before last\b/g, 'othermonth')
    .replace(new RegExp(`\\b(${name(shown)})s?\\b(?! (last|\\d))`, 'g'), 'thismonth')
    .replace(new RegExp(`\\b(${name(before)})s?\\b(?! (last|\\d))`, 'g'), 'prevmonth')
    .replace(/\bmonth on month\b/g, 'compared prevmonth')
    .replace(/\bcompared prevmonth (.+)$/, '$1 compared prevmonth')
    .replace(
      /\b(the )?(previous|prior) (month|one)\b|\b(the )?(month|one) before( it| that)?\b/g,
      'prevmonth',
    )
    .replace(
      /\bthis month (and|to|with|against|vs|versus) last( month)?\b/g,
      'difference between thismonth and prevmonth',
    )
    .replace(/\b(this|the) month( as a whole| overall)?\b/g, 'thismonth');
  if (!/\blast month\b/.test(q)) return q;
  if (comparing && !q.includes('prevmonth')) return q.replace(/\b(the )?last month\b/, 'prevmonth');
  // Asked in December with November shown, "last month" is November.
  const at = now === undefined ? null : zoneParts(now, month.zone);
  const [y, m] = month.monthKey.split('-').map(Number) as [number, number];
  return at && at.year * 12 + at.month === y * 12 + m + 1
    ? q.replace(/\blast month\b/g, 'thismonth')
    : q;
}

/** Short questions that mean one thing, whatever was being talked about. */
const SHORT = {
  month:
    /^((so|and|ok|well) )*((hows?|how did|how was|how is|how has|show me) )?(the )?thismonth( (go|gone|going|been|looking|look|doing|pan out))?$/,
  changed:
    /^((so|and|ok) )*(whats|what( has| have)?) changed( (since|from) (the )?(last month|month before))?$/,
  losing:
    /^((so|and|ok) )*where (are|am|do|did) (we|i) (actually )?(losing|lose) (money|out)( (in )?(thismonth|prevmonth)| (this time )?last year)?( (across|in) the (practice|firm|business)| overall)?$/,
  total:
    /^((so|and|ok|the|our|my|whats) )*total (fees?|hours|time|labour|labour costs?|profit|margin)$/,
  // "Clients", after Mirror took "who" to be one of the staff.
  clients:
    /^((no|sorry|ok|and|by) )*(clients|i (mean|meant) (the |which )?clients?|(the )?clients? i (mean|meant))( not (the |my |our )?(staff|team|people|person|bookkeepers?|services?|jobs|tasks|activities|work))?$/,
  unprofitable:
    /^((so|and|ok|which|the|our|my|any) )*clients (((are|that are) )?(not|arent|that arent) (making (us )?(any |a )?(money|profit)|profitable|covering (their|the) costs?)|((that|which) )?(we|i) (dont|didnt|arent|are not|do not|did not) (make|making) (any |a )?(money|profit) (on|from))$/,
  /** The clients besides the one talked about. */
  others:
    /^((so|and|ok|what|whats|how|hows|about|for|with|on) )*((the|my|our|all the|all my|all our) )?(others|other (clients|ones)|rest( of (them|(the|my|our) clients))?)$/,
  much: /^((so|and|ok) )*how much( (is|was) (it|that))?$/,
  every:
    /^((so|and|ok|what about) )*for (all|everyone|everybody|all of them|(all|each|every)( of)?( (my|the|our))? clients?)$/,
  underpriced:
    /^((so|and|ok) )*(who|whos|which( (ones?|clients?|of (them|our clients)))?)( (is|are|do|does|most))* (under ?(priced|charged)|needs? (a |an )?((fee|price) |(?<!\bwhos?\b.*))(increase|rise|review))$/,
};
const TOTAL: Record<string, Measure> = {
  fee: 'fees',
  fees: 'fees',
  hours: 'hours',
  time: 'hours',
  profit: 'contribution',
  margin: 'margin',
};

/** What was just given for one client, for each of the others or for all of them. */
function byClient({ operation: last, where, focus }: Context, others: boolean): Operation | null {
  const { client, except, ...at } = focus?.client ? focus : where;
  if (except || (others && !client) || (last?.op === 'rank' && last.by !== 'client')) return null;
  const of = others && client ? { ...at, except: { client } } : at;
  const measure = last && 'measure' in last ? last.measure : 'contribution';
  if (last && 'to' in last && last.to)
    return { op: 'drivers', measure, where: of, to: last.to, by: 'client' };
  const period = last && 'period' in last ? last.period : 'now';
  return { op: 'rank', measure, by: 'client', where: of, period, worst: true };
}

function shortAsk(q: string, context: Context): Operation | null {
  const last = context.operation;
  const period = last && 'period' in last ? last.period : 'now';
  const changed = SHORT.changed.exec(q);
  if (changed) {
    const since = last && 'to' in last ? last.to : period === 'year' ? 'year' : 'before';
    const to = changed[5] ? 'before' : since;
    return { op: 'drivers', measure: 'hours', where: context.where, to };
  }
  if (SHORT.unprofitable.test(q))
    return {
      op: 'rank',
      measure: 'contribution',
      by: 'client',
      where: {},
      period: 'now',
      worst: true,
    };
  // Asked after a figure or a list, it is of what that was in.
  if (SHORT.much.test(q) && !context.advised && (last?.op === 'figure' || last?.op === 'rank'))
    return {
      op: 'figure',
      measure: last.measure,
      where: context.focus ?? context.where,
      period: last.period,
    };
  if (SHORT.others.test(q) || SHORT.every.test(q)) return byClient(context, SHORT.others.test(q));
  const total = SHORT.total.exec(q)?.[3];
  if (total)
    return { op: 'figure', measure: TOTAL[total] ?? 'labour', where: context.where, period };
  if (SHORT.underpriced.test(q))
    return { op: 'rank', measure: 'margin', by: 'client', where: {}, period: 'now', worst: true };
  if (!SHORT.clients.test(q)) return null;
  const { client: _, ...where } = context.where;
  const measure = last && 'measure' in last ? last.measure : 'hours';
  return { op: 'rank', measure, by: 'client', where, period, worst: true };
}

/** What is asked, when every word of it is one of those expected. Otherwise null. */
export function wholeAsk(
  question: string,
  context: Context,
  month: ProfitMonth,
  now?: number,
): Operation | null {
  const { found, missing, rest } = clientsIn(question, month);
  if (missing || found.length > 1) return null;
  const [one] = found;
  const last = context.operation;
  // After a question about another month, "them" and "the best" are of that month.
  const elsewhere = last !== null && 'period' in last && last.period !== 'now';
  const said = tidy(rest)
    .replace(/^((good )?(morning|afternoon)|sorry|thanks|thank you)( |$)/, '')
    .replace(/£/g, ' £ ')
    .replace(/\s+/g, ' ')
    .trim();
  const fits = (own: ReadonlySet<string>, comparing = false) => {
    const q = spelt(dated(said, month, now, comparing), own);
    return known(q, own) && !(q.includes('prevmonth') && !comparing) ? q : null;
  };
  const asks = (kind: { asks: RegExp[]; not?: RegExp }, q: string) =>
    kind.asks.some((p) => p.test(q)) && !kind.not?.test(q);

  if (one === undefined) {
    const short = shortAsk(said, context);
    if (short) return short;
    const when = dated(said, month, now, false);
    if (SHORT.losing.test(when)) {
      const period = /last year/.test(when) ? 'year' : /prevmonth/.test(when) ? 'before' : 'now';
      return { op: 'pairs', measure: 'contribution', period, worst: true };
    }
    if (last === null && SHORT.month.test(when))
      return { op: 'figure', measure: 'contribution', where: context.where, period: 'now' };
    const time = fits(UNPLACED.words);
    if (time && UNPLACED.of.test(time) && asks(UNPLACED, time)) return { op: 'unplaced' };
    const billed = fits(BILLED.words);
    if (billed && asks(BILLED, billed)) return { op: 'not-here', about: 'data' };
    const rate = fits(RATE.words);
    // "The best per hour", while one service is talked about, is the best at that.
    const at = context.focus ?? context.where;
    const narrowed =
      elsewhere || at.service !== undefined || at.activity !== undefined || at.except !== undefined;
    if (
      rate &&
      !narrowed &&
      RATE.who.test(rate) &&
      RATE.perHour.test(rate) &&
      !RATE.not.test(rate)
    ) {
      const [best, worst] = [RATE.best.test(rate), RATE.worst.test(rate)];
      const ranked = last?.op === 'rank' ? last.by : null;
      // "Which one pays us best?", after a list of services, is one of those.
      const clients =
        /\b(clients?|customers?)\b/.test(rate) ||
        ranked === 'client' ||
        (RATE.ofClients.test(rate) && (ranked === null || /\bwho(s)?\b/.test(rate)));
      if (clients && best !== worst)
        return { op: 'rank', measure: 'rate', by: 'client', where: {}, period: 'now', worst };
    }
    const both = fits(COMPARE.words, true);
    // "Better than October?", after a client, is of that client, which the rules know.
    const of =
      Object.keys(context.where).length === 0 || /\b(practice|firm|business|overall|whole)\b/;
    if (both && asks(COMPARE, both) && (of === true || of.test(both))) {
      // How busy a month was is of the time, whatever was asked before.
      const measure = /\b(busier|quieter)\b/.test(both)
        ? 'hours'
        : last && 'measure' in last
          ? last.measure
          : null;
      return {
        op: 'compare',
        measure: measure ?? 'contribution',
        where: {},
        to: 'before',
        ...(measure === null || (last?.op === 'compare' && last.assumed) ? { assumed: true } : {}),
      };
    }
  }
  const client = one ?? context.focus?.client ?? context.where.client;
  const work = client === undefined || elsewhere ? null : fits(WORK.words);
  if (client !== undefined && work && asks(WORK, work)) {
    const { except: _, ...at } = one === undefined ? context.where : ({} as Selection);
    const { activity: _a, ...rest } = at;
    return {
      op: 'rank',
      measure: 'hours',
      by: 'activity',
      where: { ...rest, client },
      period: 'now',
      worst: true,
    };
  }
  return null;
}

const MORE = {
  words: words(
    `about after afterwards again already another anything attention biggest carry cheers cool
    different doing done else enough fair fancy finished first fix fixing friday further great
    half helpful helping hmm hour ideas important instead keen keep lets list look lot monday more
    most move must nah need next nice nope not number once one option options other priority
    recommend second should something someting sorted step steps suggest suggestion suggestions
    thank thanks thing things think thinking third three thursday tip tips tried try tuesday turn
    two useful very wednesday week where while worry worth yeah yes youd`,
  ),
  asks: [
    /\b(anything|something|what) (else|more|other|different|next|further)\b/,
    /\b(another|one more)( (one|thing|idea|suggestion|tip|step))?( (please|pls|then|for next week))?$|\banother (one|thing|idea|suggestion|tip|step)\b/,
    /\b(other|more|different|further) (ideas?|suggestions?|tips?|things?|steps?|options?|ones?)\b/,
    /\b(first|second|next|third) (one|thing|step|idea|priority|most important|biggest)\b|\bnumber (one|two|three)\b/,
    /^(and |ok |so |right |then |yes |yeah |cool |great |done |that |thats |well |fair enough |tried )*(whats |what is |what )?(next|more|then|after (that|this))( (then|please|pls))?$/,
    /\b(is|was) (that|this) (it|all|everything|the lot)\b( or\b|$)/,
    /\b(what|anything) (further|more)\b.*\b(recommend|suggest|do)\b/,
    /\bwhats (second|third)( on the list)?$|^give (me|us) another$/,
    /\b(what|where) (would|should|do) (you|i|we)\b.*\b(then|next|after (that|this)|once (that|thats|its|this) (is )?(done|sorted|finished))$/,
    /^once (that|thats|its|this) (is )?(done|sorted|finished) (what|where) (would|should|do|can) (you|i|we)\b/,
  ],
  number: /\bthe (first|second|third)\b|\bnumber (one|two|three)\b|\bwhats (second|third)\b/,
  // Ending the chat, doing what was suggested, or asking of the work or of what was just said.
  not: /\b(about|for|do) (that|this|it|them|those)\b|\bdo with\b|\b(did|were|are) (we|i)\b|\b(have|do) (we|i) (done|been|do)\b|\b(would|do) (i|we) have\b|\bthey\b|\bof us\b|\blets do\b|\b(nothing|dont|didnt|no)\b|\bin (it|there|that|this)\b|\bwas\b|\belse is$|\bhas come\b|\bcome up\b|\bto go\b|\bgive you\b|\bhave you got (else|more)\b|\bnot another\b|\bthats (it|all|everything|enough)\b|\b(ill|i will)\b|\bi (need|have) (to )?(think|look|move)\b|\b(it|they|them) (all )?(any )?(different|more)\b/,
};

/** Which suggestion is asked for after the one `at`, counted from none, when all of it asks for that. */
export function skipTo(question: string, month: ProfitMonth, at: number): number | null {
  if (clientsIn(question, month).found.length > 0) return null;
  const q = spelt(tidy(question), MORE.words);
  if (!known(q, MORE.words) || !MORE.asks.some((p) => p.test(q)) || MORE.not.test(q)) return null;
  const number = MORE.number.exec(q);
  // "The second one" is the second, whichever was given last.
  return number
    ? /first|one/.test(number[0])
      ? 0
      : /second|two/.test(number[0])
        ? 1
        : 2
    : /\bagain\b/.test(q)
      ? null
      : at + 1;
}
