import { type Answer, byRulesAlone, type Context, type Operation } from './ask.ts';
import type { Measure } from './explore.ts';
import { TARGET_FOR } from './interpret.ts';
import { LINKS, REPLIER } from './links.ts';
import type { ProfitMonth } from './profit.ts';
import type { SheetRequest } from './RequestSheet.tsx';
import { guess, kindOf, looked, type Ready } from './second-reader.ts';

/**
 * Answers to questions about Mirror itself: what its words mean, where things are, what it reads
 * and sends, and how to reach a person. Each is written here in full, so nothing is made up. The
 * figures are left to `ask.ts`.
 */

type Page = 'clients' | 'help' | 'report' | 'review' | 'settings' | 'week';

/** Something to press below an answer. Nothing is sent by opening any of them. */
export type Go =
  | { text: string; page: Page; at?: string }
  | { text: string; href: string }
  | { text: string; talk: SheetRequest };

export interface Help {
  id: string;
  /** The question it answers, as it is offered. */
  ask: string;
  lead: string;
  support?: string[];
  go?: Go[];
  /** Others that make sense next, by id. */
  next?: string[];
}

interface Topic extends Help {
  /** What someone types to ask it: lower case, no punctuation, `~` for a client's name. */
  when: RegExp[];
  /** Other words for it, used only to suggest it. */
  words: string;
  /** Not the answer to a question about the figures, whatever else is in it. */
  notFigures?: true;
}

const talk = (kind: SheetRequest['kind'], mode: SheetRequest['mode'], source: string) => ({
  kind,
  mode,
  source,
});

const WRITE: Go = { text: `Write to ${LINKS.email}`, href: `mailto:${LINKS.email}` };
const CALL: Go[] = [
  { text: 'Pick a time for a call', href: LINKS.call },
  {
    text: `Ask ${REPLIER.name} to get in touch`,
    talk: talk('review', 'callback', 'chat-reveal'),
  },
];

/** Asks where something is or how it is done, and does not ask for it to be done. */
const HOW =
  '(how (do|can|would|should|d) (i|we|you|one)|how to|how(s| is) (it|that) done|where (do|can|would|should) (i|we)|where(s| is| are)( the)?|can (i|we)|could (i|we)|is there (a |any )?(way|option|button)( to| for)?|is it possible to|am i able to|i (want|need|would like|d like) to know how to|show me how to|what do i (do|press|click) to)';
const how = (rest: string) => new RegExp(`\\b${HOW} (\\w+ ){0,3}?${rest}`);
/** After "a report", so that it is of everything, and not "of the clients who took longest". */
const WHOLE =
  '(?! (of|on|about|for|showing|with|that|by)\\b(?! ((the|this|my|our|a|each|last|every|all) )*(month|week|year|practice|figures|numbers|timesheet|clients?|partners?|boss|manager)$))';
/**
 * Asks what a word means. "What is margin" does; "what is the margin", "what's the margin here" and
 * "explain the margin" ask for the figure.
 */
const means = (word: string) => {
  const w = `(${word})`;
  const most = '( actually| exactly| even| really)?';
  return new RegExp(
    [
      `\\b(what(s| is| are| does| do| did)?|explain|define) (you |we |i )?(actually |exactly |really )?(the |a |an |this |that |your )?(word |term )?${w}( thing| bit)?${most} mean\\w*`,
      `\\b(what do you mean by|what is meant by|whats meant by|define|(the )?meaning of) (a |an |the |this |your )?(word |term )?${w}( thing)?( please| then| here| on here)?$`,
      `\\bexplain (a |an |(the )?(word|term) |what (a )?)?${w}( thing| is| means)?( to me)?( please| then)?$`,
      `^(what is|whats|what are(?!.*\\bcosts?$)|what the hell is|what on earth is|what exactly is) (a |an )?${w}( thing| bit)?${most}( on here| in here| when its at (home|hame))?$`,
      `^(what is|whats|what the hell is|what on earth is) (the |this |that |your )${w} (thing|bit)${most}( on here| in here| here| then| when its at (home|hame))?$`,
      `^${w} (meaning|means)( what)?( exactly)?$`,
    ].join('|'),
  );
};

/**
 * Asks about the figures, however it begins: "can I get the clients that lose money", "is there a
 * report of the least profitable". Where something is or how it is done is no answer to that.
 */
const OF_FIGURES =
  /\b(profit\w*|unprofitable|margins?|(how|too) (much|many|long)|most|mostly|least|worst|best|highest|lowest|biggest|smallest|longest|rank(ed|ing)?|(make|makes|making|made|earn\w*|save|saving|wast\w+) (us |me |them )?(any |more |enough |the |some )?(money|time)|loss(es)?|losing|lost|to pay|pay(s|ing)? (us )?(more|enough|less)|worth|overheads?|costs?|costing|break ?even|what if)\b|%|\bper ?cent\b/;

/** What a practice total shows its owner, in the same words wherever it is asked. */
const OWNER_SEES =
  'The practice owner then sees time for each client and activity, added up for the whole practice. They can still work out one person’s time in a practice of two, for a client only that person works on, or in a month only that person added to.';

const TOPICS: Topic[] = [
  // What the words mean, and how each figure is worked out.
  {
    id: 'overheads',
    ask: 'Are overheads included?',
    words: 'rent software costs drawings excluded',
    when: [
      /\b(do|does|is|are|so|has|have|was|were)\b.*\b(overheads?|rent|software costs?|office costs?)\b.*\b(in (that|there|it|this|these)|include\w*|count\w*|taken off|come off|factored|allowed for)\b/,
      /\b(include|includes|including|count|allow for|take off|factor in)\b.*\b(overheads?|rent)\b/,
      /^so no (rent|overheads?|software)\b/,
    ],
    lead: 'No. Mirror takes off the cost of staff time and nothing else, so rent, software and other overheads still have to come out of what is left.',
    next: ['contribution', 'labour'],
  },
  {
    id: 'vat',
    ask: 'Do the fees have VAT in them?',
    words: 'tax net gross',
    when: [
      // What follows "VAT" is short: "is it VAT that takes the most time" is about the work.
      /^(and |so |but )?(do|does|is|are|was|were|should|did|have|has) (the |those |these |all )?(fees?|prices?|this|that|it|these|those|figures?|numbers?|amounts?|they)( (with|without|before|after|includ(e|es|ed|ing)|exclud(e|es|ed|ing)|inc|incl|ex|excl|net|gross|plus|of|have|has|got|get|contain|count|the|any|shown|entered|quoted|already|meant|supposed|to|be|or))* (vat|(in|ex)clusive of vat|net or gross|gross or net)( (in|on|it|them|included|inclusive|exclusive|added|taken|off|on top|or not|or without|too|as well|already))*$/,
      /^(?!.*(\b(what if|time|hours?|long|took|take)\b|£)).*\b(before or after|with or without|(in|ex)clusive of|net of) (the )?vat( in it| on)?$/,
      /^(?!.*(\b(what if|time|hours?|long|took|take)\b|£)).*\bwith (the )?vat (on|in)( it)?( or (off|not|without|out))?$/,
    ],
    lead: 'Mirror uses each fee as you typed it and does not take VAT off, so type fees without VAT.',
    support: [
      'When you bring in a spreadsheet or a Senta list, Mirror asks whether its prices have VAT in them, and takes it out if you say so. Sodium does not say whether its prices have VAT in them.',
    ],
    next: ['add-fee', 'import'],
  },
  {
    id: 'margin',
    ask: 'What does margin mean?',
    words: 'percent percentage markup gross gp',
    when: [
      means('margins?'),
      /\b(contribution|profit) and margin\b(?!.*(~|\b(month|year|usual|before)\b)).*\b(different|difference|same)\b/,
      /\bmargin\b(?!.*(~|\b(month|year|usual|before)\b)).*\b(same as|different (from|to)|the difference)\b.*\b(markup|contribution|profit)\b/,
      /\b(same as|different (from|to)|same thing as) (a )?(mark ?up|gross profit|gp)\b|\bmargins?\b.* \bmark ?up\b.* \bsame\b/,
      /(\b(per ?cent|percentage)|%) of (what|which)( exactly)?$/,
      /\bis (it|that|this) on (the )?fee or (on )?(the )?cost\b/,
    ],
    lead: 'Margin is the share of the fee that is left after the cost of the time.',
    support: [
      'A £500 fee with £200 of staff time leaves £300, which is a margin of 60%. Overheads are not taken off.',
      'It is not markup, which is worked out on the cost and not on the fee.',
    ],
    next: ['contribution', 'labour'],
  },
  {
    id: 'contribution',
    ask: 'What does contribution mean?',
    words: 'profit after labour left over earn',
    when: [
      means('contribution|contributed|contributes|profit|profit after labour|after labour'),
      /\bhow (do|did|does|is|are|was|were) (you |it |we |i |mirror )?(work\w* out|calculat\w*|measure\w*) (the |that |this )?(profit|contribution)\b(?! (up|down|back|higher)\b)/,
      /\bhow (do|did|does) (you|it|mirror) (get|got|arrive at|come up with) (the |that |this )?(profit|contribution)\b(?! (up|down|back|higher)\b)/,
      /\bhow (is|are|was) (the )?(profit|contribution) (worked out|calculated|measured)\b/,
    ],
    lead: 'Contribution is what is left of a fee after the cost of the staff time spent on it.',
    support: [
      'A £500 fee with £200 of staff time contributes £300. Overheads such as rent and software are not taken off.',
    ],
    next: ['margin', 'labour', 'overheads'],
  },
  {
    id: 'labour',
    ask: 'How is labour cost worked out?',
    words: 'staff wages salary salaries hour hourly payroll rate',
    when: [
      means('labour|labour costs?|staff costs?|costs?|cost of (the )?time|cost thing'),
      /\bhow (do|did|does|are|is) (you|it|we|i|mirror)\b(?!.*\b(down|lower|less|under|cut|reduce\w*|high|so|too)\b).*\b(work\w* out|calculat\w*|get|come up with|decide\w*|arrive at)\b.*\b(what an hour costs|(labour|staff|hourly) costs?|costs? of (the |an |their |our )?(time|hour|labour|staff)|cost (per|an) hour)\b/,
      /\bhow (is|are|was) (the )?((labour|staff) costs?|costs? of (the )?(time|labour|staff))\b.*\b(worked out|calculated|done|set)\b/,
      /\b(cost of (the )?time|labour cost|staff cost)\b.*\bwhere (do|did) you get\b/,
    ],
    lead: 'It is the time spent, multiplied by what an hour of staff time costs the practice.',
    support: [
      'That hourly cost is one figure you give on the dashboard, for the whole practice. Mirror does not know what anyone is paid.',
    ],
    next: ['staff-cost', 'contribution'],
  },
  {
    id: 'rate',
    ask: 'What does the hourly rate mean?',
    words: 'effective per hour',
    when: [
      means('(effective |hourly )?rate|per hour( thing| figure| bit)?|(effective )?rate per hour'),
      /\bwhats included in the per hour\b/,
    ],
    lead: 'It is the fee divided by the hours spent: what each hour of work brings in.',
    support: ['A £500 fee for work that took 5 hours brings in £100 for each hour.'],
    next: ['target', 'time-counts'],
  },
  {
    id: 'usual',
    ask: 'What does usual mean?',
    words: 'normal typical average months',
    when: [
      means('usual|normal|typical|the usual month'),
      /\b(what|how) (do|does|are|is|did) (you|it|mirror)\b.*\b(count|decide|class|mean|work out|call|know)\b.*\b(usual|normal|typical)\b/,
      /\b(whats|what is) (normal|usual)\b.*\bhow (do|did) you\b/,
      /\b(does|is) (the )?(usual|normal)( month)? (mean|(the |an |a )?(average|median|middle))\b/,
    ],
    lead: 'Usual is the middle one of the three months before the month shown.',
    support: ['It needs time in all three of them, so it takes a few months to appear.'],
  },
  {
    id: 'no-client',
    ask: 'What is time with no client?',
    words: 'unplaced unassigned',
    when: [
      means(
        '(time with )?no client( yet)?|unplaced( time)?|no having a client|(time )?without a client|to check',
      ),
      /\bwh(at|it) (counts as|do you count as|gets counted as) (time with |having )?(no|without a|unplaced)\b.*\bclient\b/,
      /\bwhy\b.*\b(so much |any |some )?(time )?(has|have|got|with|says?) no client\b/,
    ],
    lead: 'It is time Mirror measured but could not tell which client it was for.',
    support: [
      'That happens on pages that do not say, such as a list of all clients. Mirror leaves it apart instead of guessing. You can say who it was for, and what it was, under To check on the dashboard, or in the panel while you work.',
    ],
    next: ['fix-time', 'time-counts'],
  },
  {
    id: 'which-client',
    notFigures: true,
    ask: 'How does Mirror know which client it is?',
    words: 'recognise tell identify right guess organisation tabs',
    when: [
      /\bhow (do|does|did|is|are) (you|it|mirror|this|the app)\b( \w+)? (know\w*|tell\w*|decid\w*|work\w* out|recognis\w*|pick\w*)\b.*\b(which|what|whose) (client|customer|company|business)\b/,
      /\bhow (do|does) (you|it|mirror) know\b.*\b(for|is|its) (which|what) client\b/,
    ],
    lead: 'From the business that is open in the page you are working in. Mirror turns its code into a scrambled one straight away and keeps only that.',
    support: [
      'When a page does not say, open Mirror’s panel and choose the client and the task. It holds until a page shows a client, you leave the application or you take a long break.',
      'If you do not, Mirror may suggest the client you were just working on. That time is kept apart until you confirm it.',
    ],
    next: ['no-client', 'fix-time'],
  },
  {
    id: 'months',
    notFigures: true,
    ask: 'What does a month cover?',
    words: 'calendar period yearly annual twelve 12 start end',
    when: [
      /^(is|are|does|do|which)\b(?!.*(~|\b(took|take|takes|time|hours|by month)\b)).*\b(calendar|payroll|pay) (months?|mths?)\b( or\b.*)?$/,
      /\bwhen (does|do) (a |the |each |your )?months? (start|end|close|finish|run)\b/,
      /\b(annual|yearly) fees?\b.*\b(divided|split|spread|by (twelve|12)|monthly|enter)\b/,
      /\bis (that|this|it|the fee|a fee) (for )?(a |the |per )?(month|monthly) or (for )?(a |the |per )?(year|yearly|annual)\b/,
    ],
    lead: 'Each month runs from the 1st to its last day, in the practice’s time zone.',
    support: ['Fees are for a month, so divide a yearly fee by 12 before you type it.'],
    next: ['add-fee', 'usual'],
  },
  {
    id: 'chasing',
    notFigures: true,
    ask: 'What counts as chasing documents?',
    words: 'finding receipts activity',
    when: [
      /\bwh(at|it|ats) (counts as |do you count as |does it count as |do you mean by |is |are |goes under |is included (under |in ))?(the |meant by |classed as |counted as |document |documents )*(chasing|finding)( documents| receipts| invoices)?$/,
      /\bhow (do|does|did) (you|it|mirror) know\b.*\b(chasing|finding)\b/,
    ],
    lead: 'Only time that you mark as chasing. Mirror cannot tell chasing from other work by itself.',
    support: [
      'On the weekly timesheet, use Split time on a client’s task and choose the activity.',
    ],
    go: [{ text: 'Open your week', page: 'week' }],
    next: ['reveal'],
  },
  {
    id: 'calls',
    notFigures: true,
    ask: 'Does it count phone calls and meetings?',
    words: 'phone call meeting teams paper away browser site visit advisory',
    when: [
      /\b(does|do|is|are|will|did|can|would|has|have) (it|this|that|you|mirror|the (time|timer|hours|figures?|app|extension)|my (time|hours)|time|hours)\b.*\b(count\w*|include\w*|catch\w*|measure\w*|pick\w* up|track\w*|record\w*|in (that|there|this|it)|see|know)\b.*\b(phone|phones|calls?|meetings?|paper|paperwork|site visits?|outlook desktop|desktop|excel|visits?)\b/,
      /^(are|is|do|does|did|so are|and) (the |my |our |any )*(phone calls?|calls?|meetings?|visits?|phone|desktop (excel|programs?|apps?))( (get|got|be|are|time))* (in (that|there|this|it)|count|counted|included|on (here|there))( (as well|too|or not))?$/,
      how(
        '(add|put in|enter|record|log) (\\w+ ){0,3}?(calls?|meetings?|visits?|phone|away from)\\b',
      ),
    ],
    lead: 'Not by themselves. Mirror measures only the open tab in the browser, while it is on an application you allowed.',
    support: [
      'That tab’s time keeps counting while you work in another program beside it, such as Excel, so add only work that Mirror did not already count.',
      'Add it on the weekly timesheet, under Work away from the browser. With a start time, it takes the place of any time measured then. It is shown as entered by you.',
    ],
    go: [{ text: 'Open your week', page: 'week' }],
    next: ['time-counts', 'fix-time'],
  },
  {
    id: 'time-counts',
    ask: 'How does Mirror count time?',
    words:
      'hours timer idle breaks lunch laptop closed reading measure measured captured recorded counted tabs screens rounding live holiday overtime',
    when: [
      /^(?!.*(~|\b(break ?even|fees?|giv\w+ away|going away)\b)).*\b(does|do|will|is|if|when|what if|what happens|would|has)\b.*\b(timer|clock|count\w*|measur\w*|running|stop\w*|keep\w*|in (that|there))\b.*\b(reading|idle|lunch|breaks?|away|laptop|lid|asleep|sleep|closed?|shut|locked?|background|minimised|other tab|walk away|step away|toilet|kettle|tea|coffee)\b/,
      /\b(lunch( breaks?)?|breaks?(?! ?even)|idle time|holidays?)\b.*\b(in (that|there|this)|counted|included|end up in)\b/,
      /\b(does|do) (that|it|this) (include|count) (holidays?|lunch|breaks?|idle)\b/,
      /\bhow (does|do|did|is|are) (you|it|mirror|this( thing)?|the time|time|the timer|my time|hours|the hours)( actually)? (count|measure|track|time|know how long|work out (the )?(time|hours)|counted|measured|tracked|recorded|record)( the| my| our)?( time| hours)?( in this| on here)?\b(?!.*(~|\b(up|against|compared?|versus|vs|last|usual|budget)\b))/,
      /\bwhere (does|do|did) (the |all the |this |that |your )?(time|hours|minutes)( figures?)? (come|coming) from\b/,
      /\bwhere (do|did) you get (the |my |our |these )?(time|hours)\b/,
      /\b(what happens|does it( stop| keep going| carry on)?) (when|if) (i|we) ((shut|close|leave|lock|switch|minimise) ((down|off) )?(the |my |a |this |that |our )?(laptop|lid|tab|computer|browser|screen|page|window|machine|pc|mac|desk|mirror|it (open|running|on))\b|(walk|step|go) away\b)/,
    ],
    lead: 'Time counts while the open tab is on an application you allowed.',
    support: [
      'It keeps counting while you work in another program beside that tab. It stops when you leave the tab, lock the computer, close the laptop, or do not touch the keyboard or mouse for 10 minutes. Tabs in the background are never counted.',
      'If you were active for a while outside those applications, To check on the dashboard says for how long, and you can add it. Mirror cannot see where you were.',
    ],
    next: ['calls', 'fix-time'],
  },

  // Where things are.
  {
    id: 'split-fee',
    notFigures: true,
    ask: 'How do I split a fee between services?',
    words: 'divide services package',
    when: [
      how(
        '(split|divide|share out|break down|spread) (\\w+ ){0,4}?(fees?|price|it)\\b.*\\b(services?|between|across)\\b',
      ),
      how('split (\\w+ ){0,3}?fees?\\b'),
    ],
    lead: 'In Profit and time, open the client and choose Split the fee between services.',
    support: [
      'Until a fee is split, a service shows its time and cost without a profit of its own.',
    ],
    next: ['add-fee', 'import'],
  },
  {
    id: 'add-fee',
    notFigures: true,
    ask: 'How do I add or change a fee?',
    words: 'price charge set enter type',
    when: [
      how(
        '(add|put|type|enter|set|change|edit|update|give|fix|correct|amend) (?!up )(\\w+ |~ ){0,5}?(fees?|price|prices|charge)\\b(?! (up|down)\\b)',
      ),
      /\b(under |in |on )?(which|what) (menu|page|screen|tab|place)\b.*\b(enter|add|put|type|set|change)\b.*\bfees?\b/,
      /\bwhere (do|does|did|are) (you |the |it |that |their )?(get(ting)? )?(the |that |their |its )?fees?\b.*\b(from|come from)\b/,
      /\bwhere (are|is) (you|it|mirror) getting (the|that|their) f(ee|ae)s?( from)?\b/,
    ],
    lead: 'Fees are the ones you gave Mirror. In the clients list on the dashboard, press Add fee beside a client, or press the fee to change it.',
    support: ['For many at once, bring them in from a spreadsheet or your practice software.'],
    go: [{ text: 'Bring in clients and fees', page: 'clients' }],
    next: ['split-fee', 'vat'],
  },
  {
    id: 'import',
    notFigures: true,
    ask: 'How do I bring in my clients?',
    words: 'import upload spreadsheet csv excel sodium brightmanager karbon senta engager list',
    when: [
      how(
        '(import|upload|load|sync|connect) (\\w+ ){0,5}?(clients?( list)?|customers|spreadsheet|csv|excel|sodium|brightmanager|bright manager|karbon|senta|engager|taxdome|practice (software|management))\\b(?!.*\\bname\\b)',
      ),
      how(
        '(bring|pull|get|add|link) (in |across |over |up )?((my|our|the|all|of|a|an|new|more|another|existing|other|your|list|these) )*(clients?|customers)( (list|names?|details|data))?( and (their |the )?(fees?|prices|services))?( (in|into|from|across|over|to (mirror|this|it|here)|on (here|to|mirror)|onto|at once|automatically|using|here|please)\\b.*)?$',
      ),
      how(
        '(bring|pull|get|add|link) (\\w+ ){0,5}?(spreadsheet|csv|excel|sodium|brightmanager|bright manager|karbon|senta|engager|taxdome|practice (software|management))\\b(?!.*\\bname\\b)',
      ),
      /\b(do|does|can|will|could) (you|it|mirror|this) (work with|connect to|link to|sync with|integrate with|talk to|import from|read from|support) (sodium|brightmanager|bright manager|karbon|senta|engager|taxdome|iris|my practice (software|management))\b/,
    ],
    lead: 'Use Bring in clients. Mirror reads the list, shows you what it found, and changes nothing until you confirm.',
    support: [
      'Sodium and Senta can be read directly, with a key you make there. For other software, export your client list as a spreadsheet and choose that file, which stays on this computer. In a practice, only the owner can do this.',
    ],
    go: [{ text: 'Bring in clients', page: 'clients' }],
    next: ['add-fee', 'name-client'],
  },
  {
    id: 'name-client',
    notFigures: true,
    ask: 'How do I name a client?',
    words: 'rename number label unnamed',
    when: [
      how(
        '(name|rename|label|change the name of|give a name to|put (a )?names? (on|to|in for)) (\\w+ |~ ){0,3}?(clients?|~|it|them|numbers?|names?)\\b(?! (that|who|which|with|by|we|i)\\b)',
      ),
      how('(change|edit|add|set|correct) (\\w+ |~ ){0,3}?(client |clients |~ )?names?\\b'),
      /\bwhy (is|are|does|do|has|have) (\w+ |~ ){0,4}?(just |only |showing |shown |show |called |got |as )+(a )?(numbers?|codes?)\b(?! (so|too|down|up|different)\b)/,
      /\bwhy (is|are) (my |the |all |these |our )*(clients?|it|they|~) (a )?(numbers?|codes?)\b/,
      /\b(numbers?|codes?) (and not|instead of|not|rather than) (the |a |their )?names?\b/,
    ],
    lead: 'Press the client’s name or number in the clients list on the dashboard and type the name you want.',
    support: [
      'Mirror shows numbers until you name them, because it does not take or keep client names from pages. If you run a practice, the names are shared with its other Mirrors, sealed.',
    ],
    go: [{ text: 'Bring in names from a list', page: 'clients' }],
    next: ['import'],
  },
  {
    id: 'staff-cost',
    ask: 'Where do I set what staff time costs?',
    words: 'wages hourly cost salary rate',
    when: [
      how(
        '(put|set|enter|change|add|edit|update|type|give) (?!up )(\\w+ ){0,4}?(right rates?|staff costs?|hourly costs?|labour costs?|cost (of|per) (an |staff )?(hour|time)|cost an hour|wages|salar(y|ies)|what an hour costs)\\b',
      ),
    ],
    lead: 'In Profit and time on the dashboard, beside the staff cost: press Add what an hour of staff time costs, or change.',
    support: ['It is one figure for the practice and is never tied to a person.'],
    next: ['labour'],
  },
  {
    id: 'target',
    ask: 'Where do I change the target?',
    words: 'goal below per hour rate',
    when: [
      how('(put|set|enter|change|add|edit|update|raise|lower|adjust) (\\w+ ){0,3}?targets?\\b'),
      means('below target|hourly target|targets?'),
      /\b(what|how) (does|is|do) (below )?targets? (mean|for|work(ed)?( out)?)\b/,
      /\b(what|whats) (is )?(the |a |my |our )?targets? for$/,
    ],
    lead: 'Press change under Below target, at the top of the dashboard.',
    support: [
      'It is what you want each hour of work to bring in. A client whose fee, divided by the hours spent, comes to less is counted as below target.',
      'A new target applies from the month shown. Earlier months keep the one they had.',
    ],
    next: ['rate', 'add-fee'],
  },
  {
    id: 'fix-time',
    notFigures: true,
    ask: 'How do I correct time that is wrong?',
    words:
      'wrong client move edit edited timesheet entries typed hand missing assign rectify mistake',
    when: [
      how(
        '(fix|correct|move|change|edit|amend|reassign|assign|place|adjust|take (off|out)|leave out|add|put in|enter|remove|delete) (?!up )(\\w+ |~ ){0,4}?(time|hours|timesheet|entry|entries|minutes)\\b(?!.*\\b(took|takes?|cost|less|more|half|spen[dt]|save[ds]?|wast\\w+)\\b)',
      ),
      /\b(this|that|the|my|some|its|some of the) (time|hours|timesheet)?\s?(is|are|was|has|went|gone|got|been)? ?(on|against|to|under|with|given to) the wrong client\b/,
      /\bwhat (do|should|can) i do (if|when|about) (\w+ ){0,3}?(time|hours) (is|are) wrong\b/,
    ],
    lead: 'Open your week. On any client’s task you can move the time to another client, split it, or leave it out.',
    support: ['What Mirror measured is kept as it was, and every change can be undone there.'],
    go: [{ text: 'Open your week', page: 'week' }],
    next: ['calls', 'no-client'],
  },
  {
    id: 'export',
    notFigures: true,
    ask: 'How do I export or print these figures?',
    words: 'csv excel spreadsheet pdf report download save timesheet',
    when: [
      how(
        `(export|print|download|save (a copy|(it|this|these|the|my)( (figures|numbers|report|page|table|list|sheet|data|week|month|timesheet))?( (as|to|in|into|onto|somewhere|for later|for my records)\\b.*)?$)|extract|(get|make) (a |the )?(csv|pdf|report|spreadsheet|copy)${WHOLE})\\b`,
      ),
      new RegExp(
        `\\b(is|are) there (a |an |any )?(reports?|export|pdf|csv|spreadsheet)(?! by )${WHOLE}`,
      ),
      /\bcan (this|it|that|these) be (printed|exported|downloaded|saved)\b/,
    ],
    lead: 'Export CSV at the top of the dashboard saves a spreadsheet. The monthly report can be printed or saved as a PDF, and so can your week.',
    support: ['Clients are listed by number unless you choose to include their names.'],
    go: [
      { text: 'Open your week', page: 'week' },
      { text: 'Open the report', page: 'report' },
    ],
    next: ['sent'],
  },
  {
    id: 'pause',
    notFigures: true,
    ask: 'How do I pause Mirror?',
    words: 'stop turn off resume switch',
    when: [
      how(
        '(pause|stop|turn off|switch off|resume|restart|disable|turn on|switch on) ((it|you|this|mirror) )?(mirror|measuring|measurement|tracking|recording|counting|the timer|the clock|this thing)( for (a|an|the|my) \\w+)?$',
      ),
      how(
        '(pause|resume|restart|turn off|switch off|turn on|switch on) (it|this)( for (a|an|the|my) \\w+)?$',
      ),
      how('turn (it|this|mirror) (off|on)( for (a|an|the|my) \\w+)?$'),
    ],
    lead: 'Press Mirror’s button in the browser toolbar, then Pause. It starts again by itself after an hour, or when you press Resume.',
    support: ['While it is paused it notes nothing about your work.'],
    next: ['apps', 'delete'],
  },
  {
    id: 'update',
    notFigures: true,
    ask: 'How do I get the newest version of Mirror?',
    words: 'update upgrade version latest newest automatic',
    when: [
      how('(update|upgrade) (mirror|the extension|this extension|the plugin)$'),
      how(
        '(get|install|have) (the |a )?(latest|newest|new|updated) (version|update)( of (mirror|this|the extension))?$',
      ),
      /\b(does|will|do|is) (mirror|it|this|you) (auto ?|automatically |self )?(updates?|updated)( (itself|yourself|by itself|automatically|on its own))?$/,
      /\b(what|which) version (of mirror |of this )?(is this|am i (on|using)|do i have|is it)$/,
    ],
    lead: 'Your browser updates Mirror by itself, usually within a few hours of a new version.',
    support: [
      'When one is waiting, Mirror shows Update now. Your time, clients and settings stay as they are.',
      'Settings shows the version you have and can check for a newer one.',
    ],
    go: [{ text: 'Open Settings', page: 'settings', at: 'version' }],
    next: ['apps', 'broken'],
  },
  {
    id: 'apps',
    notFigures: true,
    ask: 'How do I add or remove an application?',
    words: 'software allow xero quickbooks sage freeagent dext permission site program supported',
    when: [
      how(
        '(add|allow|remove|enable|disable|connect|include|turn on|turn off|switch on) (\\w+ ){0,3}?(apps?|applications?|software|programs?|sites?|websites?|xero|quickbooks|sage|freeagent|dext|hubdoc|gmail|outlook)\\b(?! (fees?|subscriptions?|bills?|licen[cs]es?|charges?|time|hours|work)\\b)',
      ),
      /\b(what|which) (apps?|applications?|software|programs?|sites?|websites?)( \w+)? ((does|do|can|will|is|are) (it|you|mirror|supported|allowed)|(does|can|will) this (work|support|read|do|measure|see)|(can|do|should) i (add|allow|choose|use (it|this|mirror)))\b/,
      /\b(does|do|can|will) (it|you|mirror|this) (work (with|on|in)|support|read|see|measure) (xero|quickbooks|sage|freeagent|dext|hubdoc|gmail|outlook|other software)\b/,
    ],
    lead: 'In Settings, under Your software. Mirror reads nothing in an application until you allow it.',
    support: [
      'It tells clients and tasks apart in Xero, QuickBooks Online, FreeAgent and Sage Accounting, and can count time in many others.',
    ],
    go: [{ text: 'Open your software', page: 'settings', at: 'software' }],
    next: ['screens', 'time-counts'],
  },
  {
    id: 'delete',
    notFigures: true,
    ask: 'How do I delete my data?',
    words: 'remove erase uninstall wipe clear',
    when: [
      how(
        '(delete|erase|wipe|clear|remove|get rid of) (\\w+ ){0,3}?(data|everything|records|it all|history|mirror)\\b',
      ),
      how('uninstall\\b'),
      /\bwhat happens\b.*\b(uninstall|delete (mirror|it all|everything))\b/,
    ],
    lead: 'At the foot of the dashboard, Delete all data removes everything Mirror holds on this computer. It cannot be undone.',
    support: [
      'Removing Mirror from the browser deletes it too. Time already added to a practice total stays there. If you run the practice, close it in Settings first, because nobody can afterwards.',
      'To have a request you sent to Reveal deleted, write to us.',
    ],
    go: [{ text: 'Open practice settings', page: 'settings', at: 'practice' }, WRITE],
    next: ['sent', 'export'],
  },
  {
    id: 'team',
    notFigures: true,
    ask: 'How do I add my team?',
    words: 'staff colleagues practice join invite code multiple computers',
    when: [
      how(
        '(add|invite|include|bring in|set up|connect|join|share (it|this|mirror) with|roll (it|this|mirror) out to|get) (my |the |our |all |a |another |rest of |of )*(team|staff|colleagues?|practice|everyone|other computers?|partners?|second computer)( to (mirror|this|it)| on (mirror|this|it|here)| up| in| (using|onto) (mirror|this|it))*$',
      ),
      /\b(can|does) (it|mirror|this) (work|run) (for|across|with) (a |the |my |our |whole )*(team|practice|staff|firm)\b/,
    ],
    lead: 'In Settings, under Practice, the owner presses Start a practice and gives the code to the other computers. Each one pastes it in to join.',
    support: [`${OWNER_SEES} It is sealed before it is sent, and Reveal cannot open it.`],
    go: [
      { text: 'Open practice settings', page: 'settings', at: 'practice' },
      { text: 'Get free help setting up', talk: talk('setup', 'video', 'chat-setup') },
    ],
    next: ['who-sees', 'sent'],
  },

  // What it reads, keeps and sends.
  {
    id: 'who-sees',
    notFigures: true,
    ask: 'Who can see my time?',
    words: 'boss manager owner private spying colleagues everyone mine own',
    when: [
      /\bwho( else)? (can |could |will |gets to |is able to )?(see|sees|look at|read|access|view)s? (my |our |all )?(time|data|figures|screen|work|hours|this|these|it|me|what i)\b/,
      /\b(can|does|do|will|could) (the |my |our )?(boss|manager|owner|partners?|staff|team|anyone|anybody|colleagues?|others|other people|anyone else|everyone)( else)? (see|sees|look at|read|access|view|get at) (my |our |any of |all of )?(time|data|figures|screen|work|hours|this|these|it|me|what i)\b/,
      /\b(can|do|does|will|could) (you|reveal) (see|access|view|read|get at) (any of |all of )?(my|our|this|these) ?(time|data|figures|screen|work|hours|clients|numbers)?$/,
      /\b(spying|spy|watching) (on )?(me|us|my|our|staff)\b/,
      /\bis (this|it|mirror) (private|spyware)\b|\bis mirror safe\b/,
    ],
    lead: 'Only someone using this browser can see your figures, unless your practice brings its time together.',
    support: [`${OWNER_SEES} Your day-by-day timesheet stays on this computer.`],
    next: ['sent', 'screens'],
  },
  {
    id: 'screens',
    notFigures: true,
    ask: 'Does it read my screen or what I type?',
    words: 'screenshots keystrokes passwords record spying watch content',
    when: [
      /\b(does|do|is|are|can|will|did) (you|it|this|mirror|the (app|extension)|that) ((also|really|actually|ever|just) )*(record\w*|read\w*|see|sees|watch\w*|captur\w*|log|logs|logging|track\w*)\b.*\b(screens?|screenshots?|keystrokes?|passwords?|what i type|typing|emails?|browsing|(browser|web|search) history|bank details)\b/,
      /\b(does|do|is|are|can|will|did) (you|it|this|mirror|the (app|extension)|that) (\w+ )?(take|takes|taking) (\w+ ){0,3}?(screenshots?|pictures? of my screen)\b/,
      /\b(what|which) (data |information |stuff )?(does|do) (it|you|mirror|this) ((actually|really) )?(collect|read|store|keep|see|record|look at)( (about|on|from|of) (me|us|pages?|the pages?|a page|my (screen|computer|browser|pages?)))?$/,
      /\bwhat (does|do) (it|you|mirror|this) know about me\b/,
    ],
    lead: 'Mirror takes no screenshots and does not read what you type. On some pages it reads headings, menus and button labels to recognise the task.',
    support: [
      'It does that on this computer and keeps only the task, and never in email, files or government services. You can turn it off in Settings, under Recognising pages.',
      'It notes which allowed application is open, which client and task it is for, for how long, and whether the keyboard or mouse was in use. Other websites are never identified.',
    ],
    go: [
      { text: 'Open Settings', page: 'settings', at: 'smart' },
      { text: 'Read the privacy model', href: LINKS.privacyModel },
    ],
    next: ['sent', 'who-sees'],
  },
  {
    id: 'sent',
    ask: 'Is anything sent anywhere?',
    words: 'privacy private data cloud server upload share gdpr secure safe internet reveal',
    when: [
      /\b(is|are|does|do|will|has|have|did)\b.*\b(anything|data|this|it|figures|information|names?|questions?|mirror|you)\b.*\b(sent|send|sends|upload\w*|shared?|sold|sell|stored?|kept)\b.*\b(anywhere|anyone|online|(to|with) (you|reveal|others|other (people|firms|practices)|third parties)|(to|in|on) (the |a |your )?(cloud|servers?))\b(?!.*\binvoice\b)/,
      /\b(is|are|does|do) (this|it|mirror|my data|everything|the data) (in|on|use|go to|go in) (the |a )?(cloud|servers?)\b/,
      /\b(anything|data|this|it|figures|information|names?|questions?|everything)( ever)? (leaves?|stays? on) (my|this|the|our) (computer|machine|laptop|browser|pc|mac|device)\b/,
      /\b(do|does|will) (you|it|mirror|reveal) (send|upload|share|sell|store|keep) ((any|my|our|the|all|of) )*(data|information|figures|names|questions)\b/,
      /\bwhere (is|are) (\w+ ){0,3}?(stored|kept|held)\b/,
      /\b(wheres|where is|where do you (keep|store)|where does) (\w+ ){0,3}?(data|information)\b(?!.*\b(come|coming|from)\b)/,
      /\b(gdpr|data protection|privacy policy)\b/,
      /\bis (my|our|the|client|this) (data|information|stuff) (safe|secure|private)\b/,
    ],
    lead: 'Your fees and the questions you type here stay on this computer. So do your time and clients, unless your practice brings its time together.',
    support: [
      'Mirror sends something only if you press Send on a form to Reveal, if your practice has a shared total, which is sealed so that Reveal cannot open it, or if you ask it to read your clients from Sodium or Senta.',
    ],
    go: [{ text: 'Read the privacy model', href: LINKS.privacyModel }],
    next: ['screens', 'who-sees', 'delete'],
  },
  {
    id: 'model',
    ask: 'Is this AI?',
    words: 'artificial intelligence chatgpt robot bot person real human',
    when: [
      /\b(are|r) (you|u) (a |an )?(real )?(person|human|robot|bot|ai|machine|real|chatgpt)\b/,
      /\b(is|does) (this|it|mirror|that)( chat)? (use |using |an? )?(ai|chatgpt|robot|bot|artificial intelligence|llm|language model)\b/,
      /^(what|wat) (are|r) (you|u)$/,
    ],
    lead: 'Not a person. Mirror works out which of its calculations you are asking for, then does the sum from your own records on this computer.',
    support: [
      'It can misread a question, so it says what it took you to mean. It never makes up a figure, and your question is not sent anywhere.',
      'It uses two small language models, both inside Mirror and run on this computer: one helps read your questions, and one recognises some pages. You can turn off the second in Settings, under Recognising pages.',
    ],
    next: ['can-ask', 'sent'],
  },

  // Mirror and Reveal.
  {
    id: 'mirror-cost',
    ask: 'What does Mirror cost?',
    words: 'free price pay subscription catch',
    when: [
      /\b(is|does) (mirror|this (tool|app|extension|thing))( really| actually)? (free|cost( (me|us))?( anything| money)?|paid)$|^is (it|this) (really |actually )?free$/,
      /\bhow much (is|does) (mirror|this (app|tool|extension|thing))\b/,
      /\bwhat does mirror cost\b|\b(do|will) (i|we) have to pay for (this|mirror|it)$|\bwhats the catch\b/,
    ],
    lead: 'Nothing. Mirror is free and open source, and stays useful whether or not you ever use Reveal.',
    go: [{ text: 'See the source code', href: LINKS.source }],
    next: ['reveal', 'sent'],
  },
  {
    id: 'book-call',
    ask: 'Can I book a call?',
    words: 'speak talk demo meeting miles appointment phone someone sales',
    when: [
      /^(?!.*\bhow (much|many|long)\b).*\b(book|arrange|schedule|set up|have|get|request|organise|fancy) (me |us )?(a |an |in a |another )?(quick |free |short |video |phone )*(call|demo|meeting|appointment|callback|call back|walkthrough)\b(?!.*\b(~|clients?|them|him|her|they)\b)/,
      /\b(speak|talk|chat) (to|with) (someone|somebody|a (person|human)|miles|sales|you guys|the team at reveal|reveal|your team)\b/,
      /\b(can|could|will) (someone|somebody|miles|you) (call|ring|phone) (me|us)\b/,
      /\b(id|i would|we would|wed|im|we are|i am) (like|love|be|interested|keen)\b(?!.*~).*\b(demo|reveal(?! (which|who|what|how|the|any|our|my)\b)|trying it|a call)\b/,
    ],
    lead: `Yes. ${REPLIER.name}, the ${REPLIER.role}, takes these calls. Pick a time yourself, or leave your details and ${REPLIER.name} will get in touch.`,
    support: [
      'The calendar opens in a new tab, on cal.com. Mirror sends nothing with it, and none of your figures are shared either way.',
    ],
    go: CALL,
    next: ['reveal'],
  },
  {
    id: 'reveal-price',
    ask: 'What does Reveal cost?',
    words: 'price pricing plans pay',
    when: [
      // "What does this reveal about the cost" is not about Reveal.
      /\b(how much|what)\b.*\b(is|does|for|would|do|are|will)\b(?=.*\b(cost|charge|price|pricing|prices|how much|(a|per|each) month)\b|(?<=\bhow much\b.*)).*(?<!\b(this|that|it|they|these|those|figures|numbers|to) )\breveal\b(?! (the|my|our|which|who|how|what|any|about|that|a|in)\b)/,
      /(?<!\b(this|that|it|they|these|those|figures|numbers|to|does|do) )\breveals? (price|prices|pricing|cost|costs|plans?)\b/,
    ],
    lead: 'Reveal’s prices are on its website. Mirror itself is free.',
    go: [{ text: 'See Reveal’s prices', href: LINKS.pricing }, ...CALL],
    next: ['reveal'],
  },
  {
    id: 'reveal',
    ask: 'What does Reveal do?',
    words: 'chase chasing missing invoices receipts documents paperwork collect retrieve automate',
    when: [
      /\b(whats|what is|what does|who is|who are|who makes|tell me about|more about|about|how does|how is|is|does|can|could|would|try|use|using|start with|sign up (to|for)|get) reveal\b(?! (the|my|our|which|who|how|what|any)\b)/,
      /^reveal$/,
      /\b(can|could|is there|does) (you|mirror|something|anything|anyone|it|a tool|someone)\b(?!.*\b(time|hours|long|much|cost\w*)\b).*\b(chase|chasing|collect|retrieve|fetch|get)\b.*\b(documents|receipts|invoices|paperwork|bills)\b.*\b(for (me|us)|automatically|instead)\b/,
      /\bwho (made|makes|built|owns|runs) (this|mirror|it)( (app|tool|extension|thing))?$/,
    ],
    lead: 'Reveal retrieves missing invoices and receipts on your clients’ behalf, from the places they already live, so your practice can close month-end sooner.',
    support: [
      'It is a separate product by the same team. Mirror is free and does not need it, and Reveal cannot see your figures here.',
    ],
    go: [...CALL, { text: 'About Reveal', href: LINKS.reveal }],
    next: ['reveal-price', 'sent'],
  },

  // Help from a person.
  {
    id: 'broken',
    ask: 'Something is not working',
    words: 'bug broken error problem issue wrong support fault crash',
    when: [
      // Something has to have gone wrong: "this work" and "leave it open" are neither.
      /\b(mirror|it|this|the (app|extension|panel|dashboard|page|button|chat)|something|its|thats) ?(is|was|has|just|still|keeps?)?( (just|still|completely))? ?(isnt|is not|not|wont|will not|doesnt|does not|didnt|cant|stopped|never)( (just|even|properly|really))? (be )?(working|work|load|loading|open|opening|measuring|counting|recording|showing up)\b(?! out\b)/,
      /\b(mirror|it|this|the (app|extension|panel|dashboard|page|button|chat)|something|its|thats) ?(is|was|has|just|keeps?|keeps on|seems|got|gone)?( (just|completely|gone|be|to be|got|totally))* ?(broken|crash(es|ed|ing)?|freez(es|ing)|frozen|stuck|buggy|bugged)$/,
      /\bnothing( is|s)?( \w+)? (work(s|ing)?|load(s|ing)?|open(s|ing)?|measuring|counting|recording|showing up|happening|happens)\b(?! out\b)/,
      /\b(found|report|reporting|got|theres) (a |an )?(bug|fault|error|problem with mirror|issue with mirror)( (in|with|on) (mirror|this|it|the (page|app|dashboard|chat|panel)))?( here| message)?$/,
      /\bwhy (is|isnt|has|does|doesnt) (mirror|it|nothing|this) (not )?(measuring|counting|recording|working|stopped|showing anything)\b(?! out\b)/,
      /\b(youve|you have|this is|thats|its) (a bug|broken)$/,
    ],
    lead: 'First check that the application is allowed in Settings and that Mirror is not paused. Reloading the page you work in often helps too.',
    support: [
      `If it still is not right, write and say what you saw. ${REPLIER.name} reads every message. Please leave out client names.`,
    ],
    go: [
      { text: 'Check your software', page: 'settings', at: 'software' },
      { text: 'Ask by email', talk: talk('setup', 'email', 'chat-help') },
    ],
    next: ['apps', 'time-counts'],
  },
  {
    id: 'support',
    notFigures: true,
    ask: 'How do I get help from a person?',
    words: 'support contact email human setup setting up',
    when: [
      /\b(contact|email|reach|write to|get hold of|get in touch with|speak to|talk to) (you|support|reveal|customer (service|support)|help|the (makers|developers|team))\b(?!.*~)/,
      /^(?!.*\b(time|hours|spen[dt])\b).*\b(help|support) (line|desk|team|email|number|page)\b/,
      /\b(need|want|get|some|can i have|can you give me) (some |a bit of |any )?(help|support|assistance)( with| in| to)? (setting (it |this |mirror )?up|getting started|(using )?mirror|using (this|it)|installing|please|this( (app|tool|extension|thing))?$)/,
      how('(set (it |this |mirror )up|get started( with mirror)?$|start with mirror)'),
      /^((i|we) need |get )?(support|technical support|customer service)$/,
    ],
    lead: `${REPLIER.name}, the ${REPLIER.role}, answers these directly and will help you set up for free.`,
    support: [
      'The form says exactly what it sends before you press Send. None of your figures are in it.',
    ],
    go: [
      { text: 'Ask by email', talk: talk('setup', 'email', 'chat-help') },
      { text: 'Request a callback', talk: talk('setup', 'callback', 'chat-help') },
      { text: 'Arrange a 20-minute session', talk: talk('setup', 'video', 'chat-help') },
    ],
    next: ['broken', 'can-ask'],
  },
  {
    id: 'can-ask',
    notFigures: true,
    ask: 'What can I ask?',
    words: 'help questions examples start options',
    when: [
      /\bwhat (else )?(can|could|should|do) (i|we) (actually )?ask( you| here| this| it| about| for)*$|\bwhat (else )?(can|do|could) (you|u|it|this|mirror) (actually )?(do|answer|help( me| us)?( with)?|know|tell me)( here| about)*$/,
      /^(help|help me|menu|options|examples|commands|how does this work|how do i use (this|you)|what is this( for)?|what does this do|what does mirror do|what is mirror|whats mirror)$/,
      /\b(give|show) me (some )?(examples?|ideas) (of )?(what|questions)\b/,
    ],
    lead: 'Mirror measures the time each client takes and sets it against their fee. Ask about time, cost, fees or profit, for a client, a service or the whole practice.',
    support: [
      'You can compare months, ask what drove a change, try a different fee, or ask what to do first. You can also ask how Mirror works, or for help from a person.',
    ],
    next: ['time-counts', 'add-fee', 'support'],
  },
  {
    id: 'recommend',
    notFigures: true,
    ask: 'How do I recommend Mirror to someone?',
    words: 'share friend colleague link tell',
    when: [
      how(
        '(recommend|share|tell (someone|a friend|people) about|send) (mirror|(this|it) (with|to) (a |an |another |my |other |some )?(friends?|firms?|practices?|accountants?|bookkeepers?|colleagues?|someone|people))\\b',
      ),
    ],
    lead: 'Help has a short message and a link you can copy, share or send from your own email.',
    support: ['Mirror sends nothing itself, and none of your figures are in the message.'],
    go: [{ text: 'Recommend Mirror', page: 'help', at: 'recommend' }],
  },
];

/** Said for thanks and greetings, so that manners are not met with "didn't follow". */
const MANNERS: [RegExp, string][] = [
  [
    /^((ok|okay|right|great|perfect|brilliant|lovely|cool|nice one|noted|got it|haha|ah|oh|fair enough|no|yes|thats (great|all|useful|helpful|it)) )*(thanks|thank you|thankyou|ta|thx|cheers|many thanks)( (very much|so much|a lot|a million|mirror|for that|again|all good|then|bye|thats (all|useful|great)( for (today|now))?|got it|will do))*$/,
    'You’re welcome.',
  ],
  [
    /^(hi|hiya|hello|hey|morning|good (morning|afternoon|evening)|alright)( (there|mirror|all))?( hope youre well)?$/,
    'Hello. What would you like to know?',
  ],
  [/^(bye|goodbye|night|good night|speak (later|soon)|see you|bye for now)$/, 'Bye for now.'],
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\bu\b/g, 'you')
    .replace(/[^\p{L}\p{N}~%£ ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Before the question itself: "sorry, quick one, where do I…" */
const OPENING =
  /^((and|so|ok|okay|right|sorry|please|hi|hiya|hello|hey|but|also|quick (one|question)|just|um|er|oh|well|fair enough|btw|by the way|can you tell me|could you tell me|tell me|i was wondering|do you know|remind me|actually) )+(?=\w)/;
const CLOSING = /( (please|pls|thanks|ta|cheers|btw|by the way|though|tho|then|again|mate))+$/;

const BY_ID = new Map(TOPICS.map((t) => [t.id, t]));
const BY_ASK = new Map(TOPICS.map((t) => [plain(t.ask), t]));

const only = ({ when: _, words: __, notFigures: ___, ...help }: Topic): Help => help;

export const helpFor = (id: string): Help | null => {
  const topic = BY_ID.get(id);
  return topic ? only(topic) : null;
};

/** How the last figure was worked out, by what it was a figure of. */
const HOW_WORKED: Record<Measure, string> = {
  hours: 'time-counts',
  labour: 'labour',
  fees: 'add-fee',
  rate: 'rate',
  contribution: 'contribution',
  margin: 'margin',
};
const IT =
  '(that|this|it|there|those|these|them|((the|that|this|those|these) )?(figure|number|total)s?)';
/** Says "how did you get that". "How did they do" and "how are the numbers" ask for figures. */
const WORKED_OUT = new RegExp(
  [
    `how (did|do|does|have|has) (you|mirror) ?(get|got|gotten|work\\w*|calculat\\w*|come|arrive|made|make|add|added|figure\\w*|do|done|reach\\w*)( (to|at|by|up|out|with))*( ${IT})*( out| up)?`,
    `how (did|does) it (get|got|work|calculate|come|arrive|make|reach)( (to|at|by|up|out|with))* ${IT}( out| up)?`,
    `how (did|do|does|is|are|was|were|has|have) ${IT} (been )?(get|worked out|calculated|made up|added up|arrived at|reached|measured|come about)( (at|to|there))*`,
    `(whats|what is|what are) ${IT} based on`,
    `where (do|did|does|are|is) (you|${IT})( (get|getting|come|coming))+( ${IT})?( from)?`,
    '(show|explain) (me )?(your|the) (working|workings|maths|sums|calculation)',
  ]
    .map((p) => `^${p}$`)
    .join('|'),
);

const measureOf = (context: Context | null): Measure => {
  const last = context?.operation;
  return last && 'measure' in last ? last.measure : last ? 'contribution' : 'hours';
};

/** The answer to a question about Mirror itself, or null when it is about something else. */
export function helpAsked(question: string, context: Context | null = null): Help | null {
  const whole = plain(question);
  const same = BY_ASK.get(whole);
  if (same) return only(same);
  for (const [said, lead] of MANNERS)
    if (said.test(whole)) return { id: 'manners', ask: question, lead };
  // Several sentences are a story, and seldom about Mirror.
  if (whole.split(' ').length > 22) return null;
  const text = whole.replace(OPENING, '').replace(CLOSING, '');
  if (WORKED_OUT.test(text)) {
    return helpFor(HOW_WORKED[measureOf(context)]);
  }
  const figures = OF_FIGURES.test(text);
  // "How do I change it?", straight after a question about the target.
  if (
    context?.operation?.op === 'target' &&
    /^((how|where) (do|can|would)|can|could) (i|we|you) (change|set|edit|raise|lower|update) (it|that|this)$/.test(
      text,
    )
  )
    return helpFor('target');
  // Mirror has no target for sales, margin or hours, so where to change its own is no answer.
  const otherTarget = TARGET_FOR.test(text);
  const topic = TOPICS.find(
    (t) =>
      !(figures && t.notFigures) &&
      !(otherTarget && t.id === 'target') &&
      t.when.some((w) => w.test(text)),
  );
  return topic ? only(topic) : null;
}

const SMALL = new Set(
  'a an the and or of to in on for with from by at is are was do does did it its this that these those i we you me my our your us can could how what whats where when who why which be have has get so if any there they them not no about much many'.split(
    ' ',
  ),
);
export const telling = (text: string): string[] =>
  plain(text)
    .split(' ')
    .filter((w) => w.length > 1 && !SMALL.has(w));

/** The word without its commonest endings, so that "chasing" finds "chase". */
const stem = (w: string) => w.replace(/(ings?|ed|es|s|e)$/, '');

/** Topics that share words with what was typed, the closest first. */
export function helpNear(question: string): { help: Help; score: number }[] {
  const said = telling(question);
  if (said.length === 0) return [];
  return TOPICS.map((t) => {
    const own = new Set(telling(t.ask).map(stem));
    const more = new Set(telling(t.words).map(stem));
    const score = said.reduce((sum, w) => {
      const s = stem(w);
      return sum + (own.has(s) ? 2 : more.has(s) ? 1.5 : 0);
    }, 0);
    return { help: only(t), score: score / Math.sqrt(said.length) };
  })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
}

/** How likely a question must be of how Mirror works before help is given, or offered. */
const LIKELY = { given: 0.7, offered: 0.4 };
/** The same, where nothing at all was made of the question. */
const POSSIBLE = 0.12;
/** Read as a figure, so it takes more to say that it was not one. */
const OVER_A_FIGURE = 0.9;

/**
 * Help for a question that is likely about how Mirror works though no answer names it: the one
 * that fits, or a few to choose from.
 */
export function helpMeant(
  question: string,
  used: Operation,
  context: Context,
  month: ProfitMonth,
  now: number | undefined,
  ready: Ready | null,
): { help: Help } | { offer: Help[] } | null {
  const lost = used.op === 'unclear' || used.op === 'not-here' || used.op === 'no-client';
  if (!ready || kindOf(used) === 'conduct' || kindOf(used) === 'misstate') return null;
  if (byRulesAlone(used)) return null;
  const { slots, groups } = looked(question, context, month, now);
  const kinds = guess(groups, ready).op ?? [];
  const likely = kinds.find((k) => k.value === 'method')?.likely ?? 0;
  const near = helpNear(slots.text);
  const [first, second] = near;
  if (kinds[0]?.value !== 'method' || likely < (lost ? LIKELY.offered : OVER_A_FIGURE)) {
    // Not one of those, but nothing else was made of it either.
    const some = likely < POSSIBLE ? [] : near.filter((n) => n.score >= 1.4).slice(0, 3);
    return used.op === 'unclear' && !used.two && slots.clients.length === 0 && some.length > 0
      ? { offer: some.map((n) => n.help) }
      : null;
  }
  if (
    first &&
    likely >= LIKELY.given &&
    first.score >= 1 &&
    first.score >= 1.3 * (second?.score ?? 0)
  )
    return { help: first.help };
  const offer = near.slice(0, 3).map((n) => n.help);
  const last = context.operation ? helpFor(HOW_WORKED[measureOf(context)]) : null;
  if (last && offer.length < 3 && !offer.some((h) => h.id === last.id)) offer.push(last);
  if (offer.length === 0)
    offer.push(...['time-counts', 'labour', 'contribution'].flatMap((id) => helpFor(id) ?? []));
  return { offer };
}

/** The words a topic is found by while someone types. */
export const HELP_WORDS: readonly { help: Help; words: string }[] = TOPICS.map((t) => ({
  help: only(t),
  words: `${t.ask} ${t.words}`,
}));

export function helpAnswer(help: Help): Answer {
  return {
    kind: 'help',
    lead: help.lead,
    support: help.support ?? [],
    caution: null,
    slice: null,
    scope: '',
    next: (help.next ?? []).flatMap((id) => helpFor(id)?.ask ?? []),
  };
}
