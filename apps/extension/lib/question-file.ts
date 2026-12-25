import type { Operation } from './ask.ts';
import { COMMON, clientsIn, eachClient, isWord, near } from './interpret.ts';
import { LINKS } from './links.ts';
import type { ProfitMonth } from './profit.ts';
import { kindOf } from './second-reader.ts';

/**
 * The questions of the conversation on the page, as a short text the person can read, change, and
 * save or email themselves. Mirror does not keep it or send it anywhere. It holds how each question was read
 * and whether that was put right, and none of the answers.
 */
export interface AskedOf {
  question: string;
  operation: Operation;
  /** Typed, and not one of the questions Mirror offered. */
  typed: boolean;
  /** What came of it, where that says how well it was read. */
  came: 'answered' | 'changed' | 'offered' | 'help' | 'did' | 'missed';
}

const CAME: Record<AskedOf['came'], string> = {
  answered: 'answered',
  changed: 'read wrongly at first, then put right to this',
  offered: 'offered a choice',
  help: 'answered with help',
  did: 'offered to do it',
  missed: 'not followed',
};

const PIECE = /[\p{L}\p{M}\p{N}]+/gu;
/** Lower case and without accents, so that "cafe" is found for "Café". */
const fold = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const SUFFIX = new Set(['ltd', 'limited', 'llp', 'plc']);
const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTH = new RegExp(`^(?:${MONTHS})$`);

/**
 * Every client Mirror knows, as `~`. First any word that tells a client apart, even where it would not
 * be enough to say which client was meant: it is better to take out too much than to leave a name.
 * Then as a question is read, over and over, since that finds one client at a time.
 */
function withoutClients(question: string, month: ProfitMonth): string {
  let text = eachClient(question);
  const at = [...text.matchAll(PIECE)].map((m) => ({
    word: fold(m[0]),
    // A capital inside a sentence says that an ordinary word is there as a name.
    named: /^\p{Lu}/u.test(m[0]) && /[^\s.?!]\s*$/.test(text.slice(0, m.index)),
    from: m.index,
    to: m.index + m[0].length,
  }));
  const gone = new Set<number>();
  for (const { label } of month.names.values()) {
    const all = (label?.match(PIECE) ?? []).map(fold);
    const own = all.filter((w) => w.length > 1 && !COMMON.has(w));
    // "O'Brien" is also written "Obrien".
    for (const [w] of (label ?? '').replace(/(?<=\p{L})['’](?=\p{L}{2})/gu, '').matchAll(PIECE))
      if (w.length > 1 && !COMMON.has(fold(w)) && !own.includes(fold(w))) own.push(fold(w));
    // "J.P. Morgan" is also written "JP Morgan", and "Kingston Joinery Services" "kingstonjoinery".
    for (const [run] of all
      .map((w) => (w.length === 1 ? w : ' '))
      .join('')
      .matchAll(/\S{2,}/g))
      own.push(run);
    for (let n = 2; n < all.length; n++) {
      const start = all.slice(0, n).join('');
      if (start.length > 7) own.push(start);
    }
    if (own.length === 0) continue;
    const joined = all.filter((w) => !SUFFIX.has(w)).join('');
    const beside = new Set([...all, ...SUFFIX, ...(label?.includes('&') ? ['and'] : [])]);
    const goes = (i: number) => beside.has(at[i]?.word ?? '');
    // "Obriens fee" is O'Brien's.
    const is = (word: string, o: string) => word === o || word === `${o}s`;
    at.forEach(({ word, named }, i) => {
      const tells = isWord(word)
        ? named && !MONTH.test(word) && own.some((o) => is(word, o))
        : is(word, joined) || own.some((o) => is(word, o) || (word.length > 4 && near(word, o)));
      if (!tells) return;
      // The rest of the name on either side goes with it, but not an "and" that ends it.
      let first = i;
      let last = i;
      while (goes(first - 1)) first--;
      while (goes(last + 1)) last++;
      while (at[first]?.word === 'and') first++;
      while (at[last]?.word === 'and') last--;
      for (let k = first; k <= last; k++) gone.add(k);
    });
  }
  // From the end, so that what comes before keeps its place.
  for (let last = at.length - 1; last >= 0; last--) {
    if (!gone.has(last)) continue;
    const to = at[last]?.to;
    // Two names with a comma between them are two clients.
    while (gone.has(last - 1) && !/[,;/]/.test(text.slice(at[last - 1]?.to, at[last]?.from)))
      last--;
    text = `${text.slice(0, at[last]?.from)} ~ ${text.slice(to).replace(/^['’]s\b/, '')}`;
  }
  for (let before = ''; before !== text; ) {
    before = text;
    text = clientsIn(text, month).rest;
  }
  return text;
}

const SMALL = 'one|two|three|four|five|six|seven|eight|nine';
const TENS =
  'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const LARGE = 'hundred|thousand|grand|million|fiver|tenner';
/** A number in digits or in words, with a sign before it or what it is counted in after it. */
const NUMBER = new RegExp(
  [
    '(?<![\\p{L}\\p{N}])',
    '(?<sign>[£$€] ?|gbp ?)?',
    '(?:',
    `(?<digits>\\d{1,2}[:/]\\d{1,2}(?:/\\d{2,4})?(?!\\d)|\\d{1,3}(?: \\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)*)(?<more> ?(?:${LARGE})(?!\\p{L}))?(?<suffix>\\p{L}*)`,
    `|(?<words>(?:(?:an?|half an?|(?:a )?few|(?:a )?couple of) )?(?:${SMALL}|${TENS}|${LARGE})(?:(?: and a | and | a |[ -])(?:half|${SMALL}|${TENS}|${LARGE}))*)(?!\\p{L})`,
    ')',
    '(?<unit> ?(?:quid|pounds?|gbp|sterling|pence|euros?|dollars?)(?!\\p{L}))?',
  ].join(''),
  'giu',
);
const PAID =
  /\b(fees?|pric\w+|charg\w*|pay\w*|paid|bill\w*|cost\w*|rates?|worth|quot\w+|invoic\w+)\b/i;
/** What a number counts, when that is not money. */
const COUNTED =
  /^ ?(%|(per ?cent|hours?|hrs?|minutes?|mins?|days?|weeks?|months?|mths?|years?|yrs?|times|points?|clients?|customers?|services?|people)(?!\p{L}))/iu;

const YEAR_NEXT = new RegExp(`\\b(?:in|since|during|year|${MONTHS})\\W*$`, 'i');
const MONTH_NEXT = new RegExp(`^ (?:${MONTHS})\\b`, 'i');

/** Money, however it is written: "£450", "1.2k", "five hundred quid", "a fee of 450". */
function withoutMoney(text: string): string {
  const paid = PAID.test(text);
  return text.replace(NUMBER, (said, ...rest) => {
    const { sign, digits, more, suffix, words, unit } = rest.at(-1) as Record<string, string>;
    const before = text.slice(0, rest.at(-3) as number);
    const after = text.slice(before.length + said.length);
    if (sign || more || unit || /^(k|m|p|pm|pcm|pa)$/i.test(suffix ?? '')) {
      // "10pm" is a time.
      if (!sign && /^pm$/i.test(suffix ?? '') && Number.parseFloat(digits ?? '') <= 12) return said;
      return MONEY;
    }
    if (/^(st|nd|rd|th|am|h|hrs?|hours?|mins?|minutes?|x)$/i.test(suffix ?? '')) return said;
    // "They paid 450 month" is not a count of months.
    if (
      paid &&
      digits &&
      !/^1$/.test(digits) &&
      /^ ?(month|mth|year|yr|hour|hr|week|day)(?!\p{L})/iu.test(after)
    )
      return MONEY;
    if (COUNTED.test(after)) return said;
    const at = /\b(to|at|by|of|from|was|were|is|or|fees?|price|pay|paid|charged?)\W*$/i.test(
      before,
    );
    if (words) {
      const single = !/[ -]/.test(words);
      if (new RegExp(LARGE, 'i').test(words)) return MONEY;
      if (!single && (at || /^ (a|per) (month|week|year|quarter)\b/i.test(after))) return MONEY;
      return paid && (!single || at || new RegExp(TENS, 'i').test(words)) ? MONEY : said;
    }
    if (/[:/]/.test(digits ?? '')) return paid ? MONEY : said;
    // "In 2025", "November 2025" and "3 November" are dates.
    if (/^(19|20)\d\d$/.test(digits ?? '') && YEAR_NEXT.test(before)) return said;
    if (/^[1-3]?\d$/.test(digits ?? '') && MONTH_NEXT.test(after)) return said;
    if (
      /\b(top|bottom|first|last|past|next|previous)\W*$/i.test(before) &&
      (digits ?? '').length < 3
    )
      return said;
    return (digits ?? '').length > 1 || (paid && at) ? MONEY : said;
  });
}

/** Stand where something was taken out, so that no later step reads it as a word or a number. */
const MONEY = '\uE000';
const EMAIL = '\uE001';
const LONG = '\uE002';
const SITE = '\uE003';
const HELD: [RegExp, string][] = [
  [/~/g, '[client]'],
  [new RegExp(MONEY, 'g'), '[amount]'],
  [new RegExp(EMAIL, 'g'), '[email]'],
  [new RegExp(LONG, 'g'), '[number]'],
  [new RegExp(SITE, 'g'), '[website]'],
];

/** Without the names Mirror knows, amounts of money, email or web addresses, or long numbers. */
export function withoutNames(question: string, month: ProfitMonth): string {
  // An address first, while a name in it is still part of it.
  const known = withoutClients(
    question
      .replace(/\S+@[^\s,;?!)]+/g, ` ${EMAIL} `)
      .replace(
        /(?:https?:\/\/|\bwww\.)\S+|(?<![\w.-])[\w-]+(?:\.[\w-]+)*\.(?:com|uk|net|org|io|co|biz|info|ltd|london|scot|wales)\b(?:\/\S*)?/gi,
        ` ${SITE} `,
      ),
    month,
  )
    // What someone asked to be called is a name Mirror may not know, and nor may it know the last one.
    .replace(
      /^(\W*(?:please |can you |could you )?(?:re)?(?:name|label) )(?:(?!~).)+?( (?:to|as) .+)$/i,
      '$1~$2',
    )
    .replace(/\b((?:re)?name|label|call)\b(.*?)\b(to|as)\b .+/i, '$1$2$3 [name]')
    .replace(/\b(called|named)\b .+/i, '$1 [name]')
    // Not "400-450", which is more likely two amounts.
    .replace(
      /(?<![\p{L}\p{N}])(?!\d{1,6}-\d{1,6}(?!\d|-| \d))[a-z]{0,2}\+?\(?\d[\d ()-]{5,}\d[a-z]?(?![\p{L}\p{N}])/giu,
      LONG,
    )
    // A client's number by itself: "004 and 007".
    .replace(/(?<![\p{L}\p{N}.,£])0\d\d(?![\p{L}\p{N}]|[.,]\d)/gu, ' ~ ');
  return HELD.reduce((text, [mark, said]) => text.replace(mark, ` ${said} `), withoutMoney(known))
    .replace(/\s+/g, ' ')
    .replace(/ (?=[?!.,;:)](?:\s|$))/g, '')
    .replace(/\( /g, '(')
    .trim();
}

/** How it was read, in the words the reader uses, with no client in it. */
function reading(o: Operation): string {
  const parts = [kindOf(o)];
  const own = o as unknown as Record<string, unknown>;
  for (const key of ['measure', 'by', 'period', 'to'])
    if (typeof own[key] === 'string') parts.push(`${key} ${own[key]}`);
  const where = 'where' in o ? o.where : null;
  if (where) {
    const of = [
      where.client && 'one client',
      where.service && 'one service',
      where.activity && 'one activity',
    ];
    parts.push(`about ${of.filter(Boolean).join(' and ') || 'everything'}`);
  }
  return parts.join(', ');
}

/** `former`: names clients had when a question was asked, which may since have been changed. */
export function questionFile(
  asked: readonly AskedOf[],
  now: ProfitMonth,
  former: Iterable<string> = [],
): string {
  const names = new Map(now.names);
  for (const label of former) names.set(`former ${label}`, { orgKey: label, name: '', label });
  const month = { ...now, names };
  return asked
    .filter((a) => a.question)
    .map((a, i) =>
      [
        `${i + 1}. ${withoutNames(a.question, month)}`,
        `   ${a.typed ? 'Typed' : 'Pressed'}. ${
          a.came === 'answered' || a.came === 'changed' ? `Read as: ${reading(a.operation)}. ` : ''
        }Result: ${CAME[a.came]}.`,
      ].join('\n'),
    )
    .join('\n');
}

/** Longer addresses than this are cut short by some email programs. */
const LETTER = 1900;

/** An email with these questions in it, for the person to send or not. Null if it would be too long. */
export function letterOf(file: string): string | null {
  const body = encodeURIComponent(file.trim().replace(/\r?\n/g, '\r\n'));
  const href = `mailto:${LINKS.email}?subject=${encodeURIComponent('Questions for Mirror')}&body=${body}`;
  return file.trim() && href.length <= LETTER ? href : null;
}
