import { addDays, dayStart, type MonthKey, weekday, zoneParts } from '@mirror/core';

/**
 * How much, how long and when, as a request to change something says it. A question can be read
 * loosely, since a wrong answer is seen and passed over. A request writes to the records, so here
 * every word has to be accounted for. Anything left over, or that can be read in two ways, gives
 * `null`, and Mirror asks.
 */

export const MONTH_NAMES =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const DAYS = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');
/** A number was said, but not one that can be read in only one way. */
const UNCLEAR = '#';

const ONES: Record<string, number> = Object.fromEntries(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
    .split(' ')
    .map((w, i) => [w, i]),
);
const TENS: Record<string, number> = Object.fromEntries(
  'twenty thirty forty fifty sixty seventy eighty ninety'
    .split(' ')
    .map((w, i) => [w, (i + 2) * 10]),
);
const TIMES: Record<string, number> = { hundred: 100, thousand: 1000, grand: 1000, k: 1000 };
const DIGIT = [...Object.keys(ONES), ...Object.keys(TENS)].join('|');
const NUMBER_WORD = `${DIGIT}|hundred|thousand|grand`;

/** "two hundred and fifty" is 250. "Five fifty" could be £5.50 or £550, so it is neither. */
function inFigures(words: string[]): number | null {
  let total = 0;
  let part = 0;
  let last: 'none' | 'unit' | 'teen' | 'ten' | 'hundred' = 'none';
  for (const w of words) {
    if (w === 'and') continue;
    const n = ONES[w];
    if (w === 'hundred') {
      if (last === 'ten' || last === 'hundred') return null;
      part = (last === 'none' ? 1 : part) * 100;
      last = 'hundred';
    } else if (w === 'thousand' || w === 'grand') {
      if (total) return null;
      total = (last === 'none' ? 1 : part) * 1000;
      part = 0;
      last = 'none';
    } else if (n !== undefined && n > 0 && n < 10) {
      if (last === 'unit' || last === 'teen') return null;
      part += n;
      last = 'unit';
    } else {
      if (last !== 'none' && last !== 'hundred') return null;
      part += n ?? (TENS[w] as number);
      last = n === undefined ? 'ten' : 'teen';
    }
  }
  // "Two thousand five" may be meant as 2,500.
  return total && part > 0 && part < 10 ? null : total + part;
}

/** Numbers in words, fractions and thousands, as figures. */
export function figures(text: string): string {
  const run = new RegExp(
    `(?<![\\w£.])(?:(?:a|an) (?=hundred|thousand|grand))?(?:${NUMBER_WORD})(?:(?: and)? (?:${NUMBER_WORD}))*\\b`,
    'g',
  );
  const FRACTION = '(?:a half|half|a quarter|a 1/4|3 quarters|1/2|1/4|3/4|½|¼|¾)';
  const size = (w: string) => (/^(3|¾)/.test(w) ? 0.75 : /half|1\/2|½/.test(w) ? 0.5 : 0.25);
  return (
    text
      .replace(/(?<=[a-z\d])-(?=[a-z\d])/g, ' ')
      .replace(/\b(?:a )?couple of\b/g, 'two')
      .replace(run, (at, i: number, whole: string) => {
        // "That one", "one off".
        if (
          at === 'one' &&
          !/^ (hours?|hrs?|h|min\w*|pounds?|quid|day|week|month|and a)\b/.test(whole.slice(i + 3))
        )
          return at;
        const n = inFigures(at.replace(/^an? /, '').split(' '));
        return n === null ? UNCLEAR : String(n);
      })
      .replace(/(?<![\w.])(\d+(?:\.\d+)?) ?(k|grand|thousand|hundred)\b/g, (_, n, w) =>
        String(Math.round(Number(n) * (TIMES[w] as number) * 100) / 100),
      )
      .replace(
        /£ ?(\d+(?:\.\d+)?) ?(k|grand|thousand|hundred)\b/g,
        (_, n, w) => `£${Math.round(Number(n) * (TIMES[w] as number) * 100) / 100}`,
      )
      // "2 and a half hours", "2 1/2 hours", "2½ hours".
      .replace(
        // "Three half hour calls" is not three and a half hours.
        new RegExp(
          `(?<![\\w./£])(\\d+)(?: and (${FRACTION})| ?(1/2|1/4|3/4|½|¼|¾))(?= ?(?:hours?|hrs?|h)\\b)`,
          'g',
        ),
        (_, n, f, g) => String(Number(n) + size(f ?? g)),
      )
      // "2 hours and a half".
      .replace(
        new RegExp(`(?<![\\w./£])(\\d+|an) (hours?|hrs?) and (${FRACTION})\\b`, 'g'),
        (_, n, h, f) => `${(n === 'an' ? 1 : Number(n)) + size(f)} ${h}`,
      )
      .replace(
        new RegExp(
          `(?<![\\w./£])(?:(\\d+) )?(${FRACTION})(?: of)?(?: an?)? (?=(?:hours?|hrs?)\\b)`,
          'g',
        ),
        (_, n, f) => `${n ? UNCLEAR : ''}${size(f)} `,
      )
  );
}

/** How long, and where in the text it says so. Null when unclear, or said more than once. */
export function lengthAt(text: string): { ms: number; rest: string } | null {
  const t = figures(text)
    .replace(/(?<!£ ?[\d.]* ?)\ban(other)? (?=hour\b)/g, (_, more) => `${more ? 'another ' : ''}1 `)
    // "2 more hours", "an extra hour".
    .replace(/\b(?:an|one|1) (?:extra|additional|more) (?=hours?\b)/g, '1 ')
    .replace(
      /\b(\d+(?:\.\d+)?) (?:more|extra|further|additional) (?=(?:hours?|hrs?|min\w*)\b)/g,
      '$1 ',
    );
  const all = [
    ...t.matchAll(
      /(?<![£\w.−-])(\d+(?:\.\d+)?) ?(?:hours?|hrs?|h)(?:(?: and)? ?(\d{1,2})(?: ?(?:minutes?|mins?|m)\b|(?= ?$| ~| (?:for|on|to|with|at|today|yesterday|this|last|doing|please)\b))|(?<=\dh)(\d{2})\b|\b)/g,
    ),
  ];
  const minutes = [...t.matchAll(/(?<![£\w.−-])(\d+(?:\.\d+)?) ?(?:minutes?|mins?|m)\b/g)];
  const [h] = all;
  // The minutes of "1 hour 30 minutes" are found by both.
  const others = minutes.filter((m) => !h || m.index < h.index || m.index >= h.index + h[0].length);
  if (all.length + others.length !== 1) return null;
  const only = (h ?? others[0]) as RegExpExecArray;
  // "2 or 3 hours", "2-3 hours", "1/2/3 hours": which of them is not known.
  if (/[\d#/](?: (?:and|or|to))? ?$/.test(t.slice(0, only.index))) return null;
  // "1.30 hours" may be an hour and a half, or 18 minutes over the hour.
  if (/\.(?!00|25|50|75)\d\d$/.test(only[1] ?? '')) return null;
  const mins = h ? Number(h[1]) * 60 + Number(h[2] ?? h[3] ?? 0) : Number(only[1]);
  if (!(mins > 0)) return null;
  return {
    ms: Math.round(mins) * 60_000,
    rest: `${t.slice(0, only.index)}@0${t.slice(only.index + only[0].length)}`,
  };
}

/** How long, as in "2 hours", "an hour and a half", "1h30" or "2 hours 30". Null when unclear. */
export const lengthIn = (text: string): number | null => lengthAt(text)?.ms ?? null;

interface Said {
  day: number | null;
  month: number;
  year: number | null;
  /** "April 26" may be a day of April, or April 2026. */
  orYear?: true;
  /** Where in the text it is. */
  at: number;
  length: number;
}

/** A date or a month with a name or a slash. "May" and "march" are words too, so need more. */
function datesIn(text: string): Said[] {
  const found: Said[] = [];
  const monthOf = (w: string) => MONTHS.indexOf(w.slice(0, 3)) + 1;
  const t = text.replace(/\bfirst of\b/g, (w) => w.replace('first', '1st ').replace('  ', ' '));
  const named = new RegExp(
    `(?:(?<![\\d£./])(\\d{1,2})(?:st|nd|rd|th)?(?: of)? )?\\b(${MONTH_NAMES})\\b(?: (\\d{1,2})(?:st|nd|rd|th)?(?![\\w.%/]))?(?: (20\\d\\d)\\b)?`,
    'g',
  );
  for (const m of t.matchAll(named)) {
    const word = m[2] as string;
    const before = t.slice(0, m.index);
    if (
      /^(may|march|mar)$/.test(word) &&
      !m[1] &&
      !m[4] &&
      !/\b(from|in|since|for|starting|as of|of|on|by|until|till|next|last|the) $/.test(before)
    )
      continue;
    // "Friday 1 January 5" says two days.
    const day = m[1] ?? m[3];
    found.push({
      day: day ? (m[1] && m[3] ? 99 : Number(day)) : null,
      month: monthOf(word),
      year: m[4] ? Number(m[4]) : null,
      ...(!m[1] && !m[4] && /^(2[4-9]|3[01])$/.test(m[3] ?? '') && !/\d(st|nd|rd|th)$/.test(m[0])
        ? { orYear: true as const }
        : {}),
      at: m.index,
      length: m[0].length,
    });
  }
  for (const m of t.matchAll(/(?<![\w./£])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\w/])/g))
    found.push({
      day: Number(m[1]),
      month: Number(m[2]),
      year: m[3] ? (m[3].length === 2 ? 2000 : 0) + Number(m[3]) : null,
      at: m.index,
      length: m[0].length,
    });
  return found;
}

const isDate = (y: number, m: number, d: number) => {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
};
const weekdayIn = (text: string) => {
  const all = DAYS.flatMap((d, i) =>
    new RegExp(`\\b${d}s?\\b|\\b(?:on|last|this|next) ${d.slice(0, 3)}(?:s|rs|nes)?\\b`).test(text)
      ? [i]
      : [],
  );
  return all.length > 1 ? 'several' : (all[0] ?? null);
};

const DATE = `(?:\\d{1,2}(?:st|nd|rd|th)?(?: of)? )?(?:${MONTH_NAMES})\\b(?: \\d{1,2}(?:st|nd|rd|th)?(?![\\w.%/]))?(?: 20\\d\\d\\b)?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?(?![\\w/])`;
const WEEKDAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tues?|weds?|thurs?|fri';
/** "The 22nd", and not "the 3rd quarter". */
const NTH = '\\d{1,2}(?:st|nd|rd|th)\\b(?! (?:quarter|party|year|set|draft|of|attempt|time)\\b)';
const DAY_DATE = `\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${MONTH_NAMES})\\b(?: 20\\d\\d\\b)?|(?:${MONTH_NAMES}) \\d{1,2}(?:st|nd|rd|th)?(?![\\w.%/])(?: 20\\d\\d\\b)?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?(?![\\w/])`;
const DAY_SAID = new RegExp(
  `\\b(?:(?:on|for|from|last|this) )*(?:today|yesterday|yest|yday|(?:the )?day before yesterday|this (?:morning|afternoon|evening)|(?:\\d+ days?|a week) ago|(?:(?:on|last|this) (?:sat|sun)|${WEEKDAY})\\b(?: (?:the )?(?:${DAY_DATE}|${NTH}))?|(?:on |the )*(?:${DAY_DATE})|(?:on the|on|the) ${NTH})(?![\\w/])(?: (?:morning|afternoon|evening)\\b)?`,
  'g',
);

/**
 * Takes the day out of what was said, with the words either side of it. Today when none is; null
 * when it is not one Mirror can use.
 */
export function dayAt(
  text: string,
  now: number,
  zone: string,
): { day: number | null; said: string; lead: string; next: string; rest: string } {
  const t = figures(text);
  const all = [...t.matchAll(DAY_SAID)];
  const [said] = all;
  if (!said) return { day: dayStart(now, zone), said: '', lead: '', next: '', rest: t };
  const phrase = said[0]
    .replace(/\b(yest|yday)\b/, 'yesterday')
    .replace(new RegExp(`\\b(${WEEKDAY}|sat|sun)\\b`), (w) =>
      String(DAYS.find((d) => d.startsWith(w.slice(0, 3)))),
    );
  return {
    day: all.length > 1 ? null : dayIn(phrase, now, zone),
    said: phrase,
    lead: /(\S+)\s*$/.exec(t.slice(0, said.index))?.[1] ?? '',
    next: /^\s*(\S+)/.exec(t.slice(said.index + said[0].length))?.[1] ?? '',
    rest: `${t.slice(0, said.index)} ${t.slice(said.index + said[0].length)}`,
  };
}

/** The day work was done: today, or one of the seven before it. Null for any other, or unclear. */
export function dayIn(text: string, now: number, zone: string): number | null {
  const t = figures(text);
  const today = dayStart(now, zone);
  const back = (days: number) => addDays(today, -days, zone);
  const named = weekdayIn(t);
  if (named === 'several') return null;
  const dates = datesIn(t);
  if (dates.length > 1) return null;
  const [said] = dates;
  if (said) {
    const day = [0, 1, 2, 3, 4, 5, 6, 7].map(back).find((ts) => {
      const p = zoneParts(ts, zone);
      return (
        p.day === said.day && p.month === said.month && (said.year === null || p.year === said.year)
      );
    });
    return day === undefined || (named !== null && weekday(day, zone) !== named) ? null : day;
  }
  const nth = /^(?:on |for |the |\w+day )*(\d{1,2})(?:st|nd|rd|th)$/.exec(t.trim());
  if (nth) {
    const day = [0, 1, 2, 3, 4, 5, 6, 7]
      .map(back)
      .find((ts) => zoneParts(ts, zone).day === Number(nth[1]));
    return day === undefined || (named !== null && weekday(day, zone) !== named) ? null : day;
  }
  if (/\b(the )?day before yesterday\b/.test(t)) return back(2);
  const ago = /\b(\d+|a) (day|week)s? ago\b/.exec(t);
  if (ago) {
    const days = (ago[1] === 'a' ? 1 : Number(ago[1])) * (ago[2] === 'week' ? 7 : 1);
    return days <= 7 ? back(days) : null;
  }
  if (
    /\b(ago|tomorrow|next|before|after|last (week|month|night|year)|\d{1,2}(st|nd|rd|th)|20\d\d|the first|every|each)\b/.test(
      t,
    )
  )
    return null;
  if (/\byesterday\b/.test(t)) return named === null ? back(1) : null;
  if (named === null) return today;
  const is = weekday(today, zone);
  const days = (is - named + 7) % 7;
  const sooner = (named + 6) % 7 < (is + 6) % 7;
  // On a Wednesday, "last Tuesday" may be yesterday or a week before, and "this Friday" is to come.
  if (/\blast\b/.test(t)) return days === 0 ? back(7) : sooner ? null : back(days);
  if (/\bthis\b/.test(t) && days > 0 && !sooner) return null;
  return back(days);
}

const keyOf = (year: number, month: number): MonthKey => {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** The month a change starts from: the one said, or `shown` when none is. Null when unclear. */
export function startIn(
  text: string,
  shown: MonthKey,
  now: number,
  zone: string,
): { from: MonthKey; partWay: boolean } | null {
  const t = figures(text);
  const p = zoneParts(now, zone);
  const whole = (from: MonthKey) => ({ from, partWay: false });
  // It would have an end, or start again and again, which a fee here does not.
  if (/\b(until|till|for (the next )?\d+ (month|week|year)s?|between|backdat\w*)\b/.test(t))
    return null;
  const dates = datesIn(t);
  if (dates.length > 1) return null;
  const [said] = dates;
  if (said) {
    if (said.month < 1 || said.month > 12) return null;
    if (said.orYear) return null;
    const past = /\b(since|last)\b/.test(t);
    // In January, "from December" is the month just gone.
    const ahead = said.month - p.month;
    const gone = (p.month - said.month + 12) % 12;
    const last = ahead > 0 ? -1 : 0;
    const from = keyOf(p.year + last, said.month);
    // In October, "from June" may be the one gone or the one to come.
    if (said.year === null && !past && from !== shown && gone > 1 && gone < 6) return null;
    const near = past || gone < 6 ? last : last + 1;
    const year = said.year ?? p.year + near;
    if (said.day !== null && !isDate(year, said.month, said.day)) return null;
    return { from: keyOf(year, said.month), partWay: (said.day ?? 1) > 1 };
  }
  if (/\bnext month\b/.test(t)) return whole(keyOf(p.year, p.month + 1));
  if (/\blast month\b/.test(t)) return whole(keyOf(p.year, p.month - 1));
  if (/\b(this month|today|now|immediately|straight away)\b/.test(t))
    return whole(keyOf(p.year, p.month));
  if (
    /\b(starting|as of|as from|since|effective|with effect|beginning|tomorrow|yesterday|ago|(next|last|this) (week|year|quarter|\w+day)|\d{1,2}(st|nd|rd|th)|in \d+ (day|week|month)s?|in 20\d\d)\b/.test(
      t,
    ) ||
    /\bfrom (?![£#~]|\d+(\.\d+)?%? |what\b|its?\b|their\b|the (current|present|old)\b)/.test(t) ||
    /\bfrom (the )?20\d\d$/.test(t)
  )
    return null;
  return whole(shown);
}

const START_SAID = new RegExp(
  ` (?:(?:(?:starting|beginning|effective|with effect|wef) )?(?:from|in|as of|as from|since|on)|starting|beginning|effective|wef) (?:the )?(?:(?:start|beginning) of )?(?:${DATE}|(?:next|this|last) month\\b|now\\b|today\\b)(?: on(?:wards?)?\\b(?! ~))?| (?:next|this|last) month\\b|(?<!\\b(?:is|are|pay)) (?:now|today|immediately|straight away)(?= |$)`,
  'g',
);

/** Takes the month it starts from out of what was said. */
export function startAt(
  text: string,
  shown: MonthKey,
  now: number,
  zone: string,
): { start: ReturnType<typeof startIn>; said: string; rest: string } {
  const t = figures(text).replace(/\bfirst of\b/g, '1st of');
  const all = [...t.matchAll(START_SAID)];
  return {
    said: all[0]?.[0].trim() ?? '',
    start: all.length > 1 ? null : startIn(all[0]?.[0] ?? '', shown, now, zone),
    rest: t.replace(START_SAID, ' ').replace(/\s+/g, ' ').trim(),
  };
}

export type Per = 'month' | 'year' | 'quarter' | 'week' | 'fortnight' | 'hour' | 'day';

/** How often an amount is paid, when that is said. */
export function perIn(text: string): Per | 'unclear' | null {
  const each = '(?:(?:a|an|per|each|every|\\/) ?)';
  const found = (
    [
      ['month', `${each}(?:month|mth|mo)\\b|\\bmonthly\\b|\\bpcm\\b|\\bp ?m\\b`],
      ['year', `${each}(?:year|yr|annum)\\b|\\b(?:annual(?:ly)?|yearly|p ?a)\\b`],
      ['quarter', `${each}(?:quarter|qtr)\\b(?! of)|\\b(?:quarterly|qtrly)\\b`],
      ['fortnight', `${each}(?:fortnight|2 weeks|two weeks)\\b|\\bfortnightly\\b`],
      ['week', `${each}(?:week|wk)\\b|\\bweekly\\b|\\bp ?w\\b`],
      ['hour', `${each}(?:hour|hr)\\b|\\bhourly\\b|\\bp ?h\\b`],
      ['day', `${each}day\\b|\\bdaily\\b`],
    ] as const
  ).flatMap(([per, pattern]) => (new RegExp(pattern).test(text) ? [per] : []));
  return found.length > 1 ? 'unclear' : (found[0] ?? null);
}

/** What an amount paid that often comes to in a month. */
export const MONTHLY: Record<Exclude<Per, 'hour' | 'day'>, number> = {
  month: 1,
  year: 1 / 12,
  quarter: 1 / 3,
  fortnight: 26 / 12,
  week: 52 / 12,
};

/** An amount in what was said, in its place as `@0`, `@1` or, for a percentage, `%0`. */
export interface Amount {
  n: number;
  /** It has a pound sign, or says pounds. */
  money: boolean;
}

/** Puts the amounts apart. One that is not plainly an amount stays, and so matches no order. */
export function amountsAt(text: string): { amounts: Amount[]; rest: string } {
  const amounts: Amount[] = [];
  const rest = figures(text).replace(
    /(?<![\w.£-])(£ ?)?(\d+(?:\.\d+)?)(?![\w.]*\d)(?:( ?%| per ?cent\b)| (?:quid|pounds|gbp)\b)?(?![\w%/])/g,
    (at, sign, n, percent) => {
      if ((sign && percent) || (!percent && !/^\d+(\.\d{1,2})?$/.test(n))) return at;
      amounts.push({ n: Number(n), money: Boolean(sign) || /[a-z]$/.test(at) });
      return `${percent ? '%' : '@'}${amounts.length - 1}`;
    },
  );
  return { amounts, rest };
}

/**
 * What is to be done with an amount. The numbers say which of the amounts it is. `was` is what it
 * is said to be now, `adds` that it may come on top of that, and `either` is one that may be a new
 * amount or a difference.
 */
export type Order =
  | { to: number; was?: number; share: boolean; way: 'up' | 'down' | null; adds?: true }
  | { by: number; share: boolean; way: 'up' | 'down' }
  | { either: number }
  | 'gone';

const CLIENT = '(?:~|them|they|it|(?:this|that|the) (?:client|one)|him|her|this|that)';
const OWN = '(?:(?:the )?~|their|its|his|her|(?:this|that|the) clients?)';
const KIND =
  '(?:(?:current|present|existing|agreed|regular|new|whole|total|overall|full|standard|time) )*';
const MORE = '(?:another|a further|an extra|an additional) ';
const EXTRA = `(?:${MORE})?`;
const RAISE = '(?:raise|increase|up|bump|lift|hike)';
const LOWER = '(?:lower|reduce|cut|drop|decrease)';
const OF_NOW =
  '(?: of (?:what (?:it|they|its) (?:is|pay|now)(?: now)?|(?:the|their) (?:current|present) (?:fee|price)|it|now))?';

/**
 * Reads an order to change something called `noun`: "set ~ fee to @0", "knock @0 off the fee for ~".
 * It has to be one of these from its first word to its last. `bare` lets the client stand for it,
 * as in "put ~ up to @0".
 */
export function orderIn(text: string, noun: string, bare: boolean): Order | null {
  const t = text
    .replace(/( (please|pls|thanks|thank you|cheers|ta|then|for me|instead|ok))+$/, '')
    .trim();
  const thing = `(?:${OWN} ${KIND}(?:${noun})|(?:(?:the|a|an|our|my) )?${KIND}(?:${noun})(?: (?:for|of|on) ${CLIENT})?${bare ? `|${CLIENT}` : ''})`;
  const after = `(?: (?:for|on|to) ${CLIENT})?`;
  const is = (pattern: string) => new RegExp(`^${pattern}$`).exec(t)?.groups;
  const some = `(?<kind>[@%])(?<n>\\d)`;
  const was = `(?: from @(?<was>\\d))?`;
  type Parts = Record<string, string | undefined>;
  const to = (m: Parts, way: 'up' | 'down' | null): Order => ({
    to: Number(m.n),
    ...(m.was ? { was: Number(m.was) } : {}),
    share: m.kind === '%',
    way,
  });
  const by = (m: Parts, way: 'up' | 'down'): Order => ({
    by: Number(m.n),
    share: m.kind === '%',
    way,
  });
  let m = is(
    `(?:set|put|change|update|make|move|switch|adjust|amend) ${thing}(?<at> (?:up |down )?from @(?<was>\\d) (?:to|at)| (?:to|at|as|on|up to|down to|back to|back up to|back down to|to be))? ${some}${OF_NOW}${after}`,
  );
  if (m && (m.kind === '@' || / to$/.test(m.at ?? '')))
    return to(m, / up/.test(m.at ?? '') ? 'up' : / down/.test(m.at ?? '') ? 'down' : null);
  m = is(
    `(?:set|give|add|make|put)(?: ${CLIENT})? (?:a |the )?${KIND}(?:${noun})(?: (?:for|on) ${CLIENT})? (?:of|at) (?<kind>@)(?<n>\\d)${after}`,
  );
  if (m)
    return {
      to: Number(m.n),
      share: false,
      way: null,
      ...(/^(add|put)/.test(t) ? { adds: true as const } : {}),
    };
  for (const [verb, way] of [
    [RAISE, 'up'],
    [LOWER, 'down'],
  ] as const) {
    const on = `(?: (?:back )?${way})?`;
    const move = '(?:put|move|push|bring|take)';
    // "Raise ~ fee", "put ~ fee up" and "put up ~ fee" are followed by the same things.
    for (const start of [
      `${verb}${on} ${thing}${on}`,
      `${move} ${way} ${thing}`,
      `${move} ${thing} (?:back )?${way}`,
    ]) {
      m = is(`${start}${was} to ${some}${OF_NOW}${after}`);
      if (m) return to(m, way);
      m = is(`${start} by ${EXTRA}${some}${after}`) ?? is(`${start} ${MORE}${some}${after}`);
      if (m) return by(m, way);
      m = is(`${start} ${some}${after}`);
      if (m) return m.kind === '%' ? by(m, way) : { either: Number(m.n) };
    }
  }
  m = is(`put ${some} (?:on|onto|on to|to) ${CLIENT}`);
  if (m && bare) return m.kind === '%' ? by(m, 'up') : { either: Number(m.n) };
  m = is(`(?:add|put) ${EXTRA}${some}(?: more| extra)? (?:on|onto|on to|to) ${thing}`);
  if (m) return by(m, 'up');
  m = is(`(?:take|knock|remove|delete|cut|drop|shave|deduct) ${some} (?:off|from|off of) ${thing}`);
  if (m) return by(m, 'down');
  const whole = thing.replace(`|${CLIENT})`, ')');
  const gone = `^(?:remove|delete|clear|take away|take off|get rid of) ${whole}(?: altogether| completely)?$`;
  return new RegExp(gone).test(t) ? 'gone' : null;
}

/** The day a reminder is for, when `phrase` is only about when. Never one that has gone. */
export function whenIn(
  phrase: string,
  now: number,
  zone: string,
): { day: number; hour: number | null } | null {
  let t = figures(phrase)
    .replace(/\bfirst\b/g, '1st')
    .replace(/\b(tmrw|tmrow|tomoz|tomorow|tommorow|tommorrow)\b/g, 'tomorrow')
    .trim();
  // "In 2 hours", by the clock.
  const wait = /^in (?:about )?(\d+(?:\.\d+)?|an?) (hours?|hrs?|minutes?|mins?)( time)?$/.exec(t);
  if (wait) {
    const n = /^a/.test(wait[1] as string) ? 1 : Number(wait[1]);
    const at = now + n * (/^h/.test(wait[2] as string) ? 60 : 1) * 60_000;
    if (!(n > 0) || at - now > 24 * 3_600_000) return null;
    const p = zoneParts(at, zone);
    return { day: dayStart(at, zone), hour: p.hour + p.minute / 60 };
  }
  // Said after nine, that is tomorrow's.
  if (t === 'in the morning' && zoneParts(now, zone).hour >= 9) t = 'tomorrow morning';
  // "At 3pm on Friday" and "10am tomorrow" have the time first.
  t = t.replace(
    /^((?:at )?\d{1,2}(?:[ .]\d{2})? ?(?:am|pm)|at \d{1,2}(?:[ .]\d{2})? ?(?:oclock)?) (?!in the |this \w+(?:ing|noon)$|am\b|pm\b|oclock\b|\d)(?:on )?(.+)$/,
    '$2 $1',
  );
  let hour: number | null = null;
  const part = /\b(morning|afternoon|evening)\b/.exec(t)?.[1];
  const clock =
    /(?:\bat |^| )(\d{1,2})(?:[ .](\d{2}))? ?(am|pm|oclock)?(?= |$)(?! ?(?:st|nd|rd|th|day|week|month))(?: (?:in the |this )?(?:morning|afternoon|evening))?$/.exec(
      t,
    );
  if (clock && (clock[3] || /^at /.test(clock[0]))) {
    const h = Number(clock[1]);
    const half = clock[3] === 'am' || clock[3] === 'pm' ? clock[3] : null;
    if (h > 23 || Number(clock[2] ?? 0) > 59 || (half && (h > 12 || h < 1))) return null;
    // "At 6 in the morning" is said to be the morning, and "at 5" is not.
    const by = half ?? (part === 'morning' ? 'am' : part ? 'pm' : h < 7 ? 'pm' : null);
    hour = by === 'pm' && h < 12 ? h + 12 : by === 'am' && h === 12 ? 0 : h;
    if (part && (part === 'morning') !== hour < 12) return null;
    // "Tomorrow afternoon at 9".
    if (part === 'afternoon' && hour > 18) return null;
    hour += Number(clock[2] ?? 0) / 60;
    t = t.slice(0, clock.index).trim() || (part ? 'today' : '');
  }
  if (/\bmorning$/.test(t)) hour ??= 9;
  if (/\bafternoon$/.test(t)) hour ??= 14;
  if (/\bevening$/.test(t) && hour === null) return null;
  t = t
    .replace(/^(this|in the) (morning|afternoon|evening)$/, 'today')
    .replace(/ (in the )?(morning|afternoon|evening)$/, '');
  t = t.replace(/^(on|by|for|at) /, '');
  const today = dayStart(now, zone);
  const on = (days: number) => ({ day: addDays(today, days, zone), hour });
  const p = zoneParts(now, zone);
  if (t === '' && hour !== null) return on(0);
  if (t === 'today') return on(0);
  if (t === 'tomorrow') return on(1);
  if (/^(the )?day after tomorrow$/.test(t)) return on(2);
  if (t === 'next week') return on(7);
  const at = (y: number, m: number, d: number) =>
    isDate(y, m, d) ? { day: dayStart(Date.UTC(y, m - 1, d, 12), zone), hour } : null;
  if (/^(the )?(1st of |start of |beginning of )?next month$/.test(t)) {
    const next = new Date(Date.UTC(p.year, p.month, 1));
    return at(next.getUTCFullYear(), next.getUTCMonth() + 1, 1);
  }
  const later = /^in (\d+|a) (day|week|month)s?( time)?$/.exec(t);
  if (later) {
    const n = later[1] === 'a' ? 1 : Number(later[1]);
    if (n < 1 || n > 366) return null;
    if (later[2] !== 'month') return on(n * (later[2] === 'week' ? 7 : 1));
    const to = new Date(Date.UTC(p.year, p.month - 1 + n, 1));
    const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
    return at(to.getUTCFullYear(), to.getUTCMonth() + 1, Math.min(p.day, last));
  }
  const day = new RegExp(
    `^(?:(?:this|next|on|coming) )?(?:the )?(${DAYS.map((d) => `${d}|${d.slice(0, 3)}(?:s|rs|nes)?`).join('|')})\\b,? ?(?:the )?`,
  ).exec(t);
  const named = day ? DAYS.findIndex((d) => d.startsWith((day[1] as string).slice(0, 3))) : null;
  const rest = (day ? t.slice(day[0].length) : t).replace(/^the /, '');
  if (named !== null && rest === '') {
    const is = weekday(today, zone);
    const ahead = (named - is + 7) % 7;
    // On a Wednesday, "next Thursday" is tomorrow to some and a week on to others.
    if (/^next /.test(t) && (named + 6) % 7 > (is + 6) % 7) return null;
    if (ahead > 0 || /^next /.test(t)) return on(ahead || 7);
    // Said on the day itself, it is that day only when a time still to come is given.
    const soon = hour !== null && today + hour * 3_600_000 > now;
    if (/^this /.test(t)) return soon ? on(0) : null;
    return soon ? null : on(7);
  }
  const fits = (got: { day: number; hour: number | null } | null) =>
    got && got.day >= today && (named === null || weekday(got.day, zone) === named) ? got : null;
  const nth = /^(\d{1,2})(st|nd|rd|th)$/.exec(rest);
  if (nth) {
    // The next month that has such a day.
    for (let i = 0; i < 3; i++) {
      const m = new Date(Date.UTC(p.year, p.month - 1 + i, 1));
      const got = at(m.getUTCFullYear(), m.getUTCMonth() + 1, Number(nth[1]));
      if (got && got.day > today) return fits(got);
    }
    return null;
  }
  const [said] = datesIn(rest);
  if (!said || said.day === null || said.at !== 0 || said.length !== rest.length) return null;
  if (said.year !== null) return fits(at(said.year, said.month, said.day));
  const year = at(p.year, said.month, said.day);
  return fits(year && year.day >= today ? year : at(p.year + 1, said.month, said.day));
}
