import type { Selection } from '@mirror/core';
import type { Context, Months, Operation } from './ask.ts';
import { questionFor } from './did-you-mean.ts';
import { clientText, type Measure } from './explore.ts';
import { HELP_WORDS, type Help, telling } from './help.ts';

/**
 * Questions Mirror is sure of, suggested while someone types. One that is picked is not read at
 * all: it already stands for one calculation, so it cannot be misread.
 */
export type Idea = { text: string } & ({ operation: Operation } | { help: Help });

const MOST = 4;

/** Other words for each measure, besides those in the question itself. */
const ALSO: Record<Measure, string> = {
  hours: 'time hours long spent spend took busy work',
  labour: 'cost costs costing staff wages labour time spend',
  fees: 'fee fees pay pays paying charge price bill income',
  rate: 'rate hourly hour earn effective worth',
  contribution:
    'profit profitable profitability money make making made earn contribution left worth loss losing',
  margin: 'margin margins percent percentage profitable',
};
const MEASURES = Object.keys(ALSO) as Measure[];

/**
 * Lists that are offered, with the words that say which end comes first. `worst` puts the most time
 * or cost first, but the lowest profit, margin or rate.
 */
const HIGH = 'highest biggest greatest top most best';
const LOW = 'lowest smallest bottom least worst unprofitable';
const RANKED: [Measure, boolean, string][] = [
  ['contribution', true, `${ALSO.contribution} ${LOW}`],
  // The biggest loss is the lowest profit.
  ['contribution', true, `loss losses losing lose unprofitable ${HIGH}`],
  ['contribution', false, `profit profitable profitability money earn contribution worth ${HIGH}`],
  ['hours', true, `${ALSO.hours} ${HIGH}`],
  // Not "profitable", so that the highest profit is not the highest margin.
  ['margin', true, `margin margins percent percentage ${LOW}`],
  ['margin', false, `margin margins percent percentage ${HIGH}`],
  ['rate', true, `${ALSO.rate} ${LOW}`],
  ['rate', false, `${ALSO.rate} ${HIGH}`],
  ['labour', true, `${ALSO.labour} ${HIGH}`],
];

interface Known {
  idea: Idea;
  words: string[];
  /** Asked more often, so offered first where two fit as well. */
  rank: number;
}

const split = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]s?\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

function about(where: Selection, months: Months): [Operation, string][] {
  const one = where.client !== undefined;
  const all = Object.keys(where).length === 0;
  const figures = MEASURES.map((measure): [Operation, string] => [
    { op: 'figure', measure, where, period: 'now' },
    ALSO[measure],
  ]);
  const out = [...figures];
  if (months.before) {
    for (const measure of ['contribution', 'hours'] as const) {
      out.push([
        { op: 'drivers', measure, where, to: 'before' },
        `${ALSO[measure]} why change changed more less`,
      ]);
      out.push([
        { op: 'compare', measure, where, to: 'before' },
        `${ALSO[measure]} last month before change more less up down`,
      ]);
      out.push([{ op: 'figure', measure, where, period: 'before' }, `${ALSO[measure]} last month`]);
    }
  }
  if (all || one)
    for (const [measure, worst, words] of RANKED)
      out.push([
        { op: 'rank', measure, by: one ? 'service' : 'client', where, period: 'now', worst },
        words,
      ]);
  if (all)
    out.push(
      [
        { op: 'rank', measure: 'hours', by: 'activity', where, period: 'now', worst: true },
        'time go spent activity chasing doing',
      ],
      [
        { op: 'pairs', measure: 'contribution', period: 'now', worst: true },
        'losing money worst work',
      ],
      [{ op: 'no-fees' }, 'missing without fee price'],
      [{ op: 'unplaced' }, 'unplaced missing no client'],
    );
  if (one)
    out.push([{ op: 'needs', where }, 'break even charge raise increase price cover should']);
  out.push([{ op: 'sure', where }, 'accurate reliable trust right certain confident']);
  return out;
}

/** Clients whose name has a word that begins with one of those typed, the closest first. */
function clientsLike(said: readonly string[], months: Months): string[] {
  const month = months.now;
  return (
    month.profit.input.clients
      .flatMap(({ client: orgKey }) => {
        const words = split(clientText(month, orgKey));
        const hits = said.filter((w) => w.length > 1 || /\d/.test(w) || words.includes(w));
        const score = hits.filter((w) => words.some((x) => x.startsWith(w))).length;
        return score > 0 ? [{ orgKey, score: score / Math.sqrt(words.length), score2: score }] : [];
      })
      .sort((a, b) => b.score2 - a.score2 || b.score - a.score)
      // One that more of the words name leaves the others out.
      .filter((c, _, all) => c.score2 === all[0]?.score2)
      .slice(0, 2)
      .map((c) => c.orgKey)
  );
}

function known(where: Selection, months: Months): Known[] {
  return about(where, months).flatMap(([operation, also], rank) => {
    const text = questionFor(operation, months.now);
    return text
      ? [{ idea: { text, operation }, words: [...split(text), ...split(also)], rank }]
      : [];
  });
}

/** Every question Mirror could suggest: about the clients named, the practice, and Mirror itself. */
function everyIdea(typed: string, months: Months): Known[] {
  const clients = clientsLike(split(typed), months);
  return [
    ...clients.flatMap((client) => known({ client }, months)),
    ...known({}, months),
    ...HELP_WORDS.map(({ help, words }, i) => ({
      idea: { text: help.ask, help },
      words: split(words),
      rank: i,
    })),
  ];
}

/** Up to four questions that fit what is typed so far. None until there is enough to go on. */
export function ideas(typed: string, months: Months): Idea[] {
  const said = telling(typed);
  if (typed.trim().length < 3 || said.length === 0 || said.length > 8) return [];
  const seen = new Set<string>();
  return everyIdea(typed, months)
    .map((k) => {
      const missed = said.filter((w) => !k.words.some((x) => x.startsWith(w))).length;
      // Words of the question itself count for more than others for the same thing.
      const own = split(k.idea.text);
      const close = said.filter((w) => own.some((x) => x.startsWith(w))).length;
      return { ...k, missed, close };
    })
    .filter((k) => k.missed === 0)
    .sort((a, b) => b.close - a.close || a.rank - b.rank)
    .filter((k) => !seen.has(k.idea.text) && seen.add(k.idea.text))
    .slice(0, MOST)
    .map((k) => k.idea);
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}£%\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether two questions are the same words, whatever their case and marks. */
export const sameWords = (a: string, b: string): boolean => plain(a) === plain(b);

/**
 * The question Mirror would suggest in exactly these words, if there is one. One about the whole
 * practice may be meant of what was just talked about, so then it is left to be read.
 */
export function ideaOf(typed: string, months: Months, { where, focus }: Context): Idea | null {
  const idea = everyIdea(typed, months).find((k) => sameWords(k.idea.text, typed))?.idea;
  if (!idea) return null;
  const wide = 'operation' in idea && !('where' in idea.operation && idea.operation.where.client);
  const started = Object.keys({ ...where, ...focus }).length > 0;
  return wide && started ? null : idea;
}
