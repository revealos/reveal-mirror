/**
 * People wrap a question in courtesy and thinking aloud: "Sorry, one more if you have a moment.
 * Could I trouble you for…". This takes the wrapping off, so that what is left can be read.
 */

/** Said around a question and never part of it. */
const COURTESY: readonly RegExp[] = [
  /\b(if|when|whenever) (you (have|get|are able|can)|youre able|its (possible|not too much)|that is (possible|something)|thats (possible|something|ok|okay|alright|all right)|i may|i might|possible|poss|you (dont|wouldnt) mind)( (a|the|to|that|this|it|you|me|for|can|could|work|out|tell|spare|moment|minute|second|sec|chance|time|trouble|bother|do|help|ask|is|with|free|of|say|see|find))*(?=[,.?!]|$)/g,
  /\bwhen you (have|get) (a|the) (\w+ )?(moment|minute|second|sec|chance|time)\b/g,
  /\b(could|can|may|might|would) (i|you|we) (please |kindly |possibly |just |perhaps |also |then |instead )*(be able to|trouble you (for|to)|bother you (for|to)|ask (you )?(for|to|about)|have|get|see|know|tell (me|us)|let (me|us) (know|have)|give (me|us)|show (me|us)|remind (me|us)( of)?|say|confirm|work out|find( out)?|help (me|us)( with)?( understand)?|explain|(just )?ask|check|clarify|look (at|up))\b/g,
  /\b(i|we) (was|were|am|are|have been|would|should|d|m|ve been|just|really|do) ?(just |also |really |rather |quite )*(wondering|hoping|curious|keen|interested|trying|looking|like|love|want|wanted|need|needed|after)( to)?( (know|see|understand|find out|work out|check|ask|hear|get|have|learn))?( about)?( (whether|if|how))?\b/g,
  /\b(please|kindly|thank you|thanks|many thanks|much appreciated|cheers|sorry|apologies|my apologies|pardon|excuse me|good (morning|afternoon|evening)|hello|hiya|hi|hey|dear)\b( (again|so much|very much|for (that|this|your help|the help)|in advance|there|all|about that|to (bother|trouble) you))?/g,
  /\b(tell|show|give|remind) (me|us)( (instead|again|then|please|also|first|now|at least))*\b/g,
  /\b(do you (know|happen to know|have any idea|think|reckon)|any (idea|chance|clue)( of)?|i dont suppose( you know)?|would you say|what would you say)\b/g,
  /\b(of course|i see|i understand|i quite understand|understood|noted|fair enough|fair do|no worries|no problem|never mind|not to worry|got it|makes sense|good to know|that (is|was|s) (helpful|useful|great|interesting|clear)|thats (helpful|useful|great|interesting|clear)|joking|only joking|just kidding|kidding|mostly|in that case|different question|another question|next question|quick (one|question)|one more( thing)?|last (one|question)|for the record|out of interest|to be (honest|fair)|if im honest|not gonna lie|you know|i mean|i guess|i suppose|i think|i feel like|it feels like|by the way|btw|actually|basically|literally|honestly|anyway|right then|or is it just me|or am i (just )?(imagining|dreaming|seeing) (it|things)|am i (right|wrong)|at (a|one) glance|at least|as well|itself|overall then|will do|for now|leave (that|it)|forget (that|it))\b/g,
  /\b(ill|i will|i can|ive|i have|let me) (sort|come back|look|deal|think|leave|park|get|pick|do) ?(to|at|with|about|on|up|back)? ?(that|it|this|those|them)?( (later|tomorrow|another time|next|back|up))*\b/g,
];

/** Shortened words, as typed on a phone. */
const SHORT: readonly (readonly [RegExp, string])[] = [
  [/^\W*n (?=\S)/g, 'and '],
  [/ n (?=\S)/g, ' and '],
  [/\bthere (fees?|hours|costs?|margins?|profits?|labour|time|bookkeeping|payroll)\b/g, 'their $1'],
  [
    /\b(tho|though|innit|like|m8|mate|bruv|pls|plz|ty|thx|k|okay|ok|right|so|well|oh|ah)\b(?=\W*$)/g,
    '',
  ],
  [/^\W*((ok|okay|right|so|well|oh|ah|now|then|but|and) )+(?=\S)/g, 'and '],
  [/\bper hr\b/g, 'per hour'],
  [/\bin it\b(?=\W*$)/g, ''],
  [/\b(makin|doin|gettin|chargin|payin|losin|goin|spendin|takin)\b/g, '$1g'],
  [/\b(sixty)\b/g, '60'],
  [/\b(fifty)\b/g, '50'],
  [/\b(forty)\b/g, '40'],
  [/\b(thirty)\b/g, '30'],
  [/\b(seventy)\b/g, '70'],
  [
    /\b(starting|beginning|going) (with|from) the (best|worst|highest|lowest|top|bottom|biggest|smallest)( (first|one|down|up))?\b/g,
    '',
  ],
  [/\bin order of\b/g, 'ranked by'],
  [
    /\b(put|list|rank|sort|line up|order) (our|the|my|all|all our|all the) (clients|services|activities) ranked by\b/g,
    'rank $3 by',
  ],
];

/** The question without its wrapping. */
export function plainly(question: string): string {
  let t = ` ${question.replace(/[’']/g, '')} `;
  // Case is kept for names, so each pattern is looked for whatever its case.
  for (const p of COURTESY) t = t.replace(new RegExp(p.source, 'gi'), ' ');
  for (const [p, word] of SHORT) t = t.trim().replace(new RegExp(p.source, 'gi'), word);
  return t
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/^[\s,.;!?-]+/, '')
    .replace(/[\s,.;!]+\?/g, '?')
    .replace(/([,.;!?])[\s,.;!]+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The parts of a question that could each be asked by themselves, in order. */
export const partsOf = (question: string): string[] =>
  question
    .split(/[.?!;\n]+(?=\s|$)|,\s|\s[-–]\s|\s(?:but|so)\s/i)
    .map((p) => p.trim())
    .filter((p) => /[\p{L}\p{N}]/u.test(p));

/**
 * True when a part changes what is asked beside it: an amount, a condition, a time, something left
 * out, or a question of its own. Leaving it out would then answer something else.
 */
export const matters = (part: string): boolean =>
  /\d|%|£|\b(if|suppose|supposing|say|imagine|assum\w+|unless|without|except|excluding|only|just for|not|dont|didnt|wasnt|isnt|minus|rather|instead|versus|vs|compared?|than|how|what|whats|which|who|whos|whose|why|when|where|month|months|year|years|week|weeks|quarter|january|february|march|april|june|july|august|september|october|november|december)\b/i.test(
    part,
  );
