import type { Selection } from '@mirror/core';
import type { Advise } from './advice.ts';
import { answer, byRulesAlone, type Context, type Months, type Operation } from './ask.ts';
import {
  type Asked,
  adviceText,
  type Choice,
  isAside,
  namesNobody,
  nextAdvice,
  questionFor,
} from './did-you-mean.ts';
import { clientsIn } from './interpret.ts';
import type { ProfitMonth } from './profit.ts';
import {
  type About,
  aboutOf,
  inOp,
  kindOf,
  looked,
  operationFor,
  type Reading,
  type Slots,
} from './second-reader.ts';

/**
 * A third opinion on what a question asks, from a small language model inside Mirror.
 *
 * It is given the question, the one before it and what was made of that, and says how likely each
 * kind of question is and each of its details. Like the weights, it only ever chooses among the
 * operations Mirror has: it writes nothing, and every figure is worked out from the records as
 * before. The names of clients Mirror recognises are replaced before it sees a question. It runs in Mirror's own hidden
 * page (`entrypoints/offscreen`), and what it reads is neither kept nor sent.
 */

/** What each output of the model stands for, in its order. */
export const VALUES = {
  op: [
    'action',
    'advice',
    'average',
    'both',
    'chat',
    'compare',
    'conduct',
    'data',
    'decision',
    'drivers',
    'fee-change',
    'figure',
    'improve',
    'less-time',
    'method',
    'misstate',
    'needs',
    'no-fees',
    'other-period',
    'pairs',
    'part',
    'person',
    'rank',
    'sure',
    'time-change',
    'unplaced',
    'why',
  ],
  measure: ['contribution', 'fees', 'hours', 'labour', 'margin', 'rate'],
  by: ['activity', 'client', 'service'],
  period: ['before', 'now', 'year'],
  to: ['before', 'usual', 'year'],
  about: ['added', 'everything', 'named', 'same'],
} as const;

type Field = keyof typeof VALUES;
/** What the model gives back: a number for each value of each field. */
export type Raw = Record<Field, readonly number[]>;

/** Whether what came back from the model page is what it should be. */
export const isRaw = (raw: unknown): raw is Raw =>
  typeof raw === 'object' &&
  raw !== null &&
  (Object.keys(VALUES) as Field[]).every((f) => {
    const l = (raw as Partial<Raw>)[f];
    return Array.isArray(l) && l.length === VALUES[f].length && l.every(Number.isFinite);
  });

/** The details each kind of question has. */
const DETAILS: Record<string, readonly Exclude<Field, 'op'>[]> = {
  figure: ['measure', 'period', 'about'],
  rank: ['measure', 'by', 'period', 'about'],
  compare: ['measure', 'to', 'about'],
  part: ['measure', 'to', 'about'],
  both: ['measure', 'period'],
  pairs: ['measure', 'period'],
  drivers: ['measure', 'to', 'about'],
  why: ['about'],
  sure: ['about'],
  improve: ['about'],
  'less-time': ['about'],
  'time-change': ['about'],
  'fee-change': ['about'],
  needs: ['about'],
  unplaced: ['period'],
  advice: ['about'],
};

/** Everything a question is read with. */
export interface Asking {
  /** As typed. */
  typed: string;
  /** With its commonest slips put right. */
  question: string;
  /** The question before it, as typed. */
  before: string | null;
  context: Context;
  last: Advise | null;
  months: Months;
  now: number;
}

/** What stands between the names in a list of them. */
const BETWEEN = /(\s*,\s*(?:and\s+)?|\s+(?:and|&|or|vs|versus|against)\s+)/i;

/**
 * Texts with "Client A", "Client B" for the clients in them, in the order they come up. The model
 * learnt from such names, and has no use for the real ones.
 */
export function lettered(texts: readonly string[], month: ProfitMonth): string[] {
  const letters = new Map<string, string>();
  const letter = (key: string) => {
    if (!letters.has(key)) letters.set(key, String.fromCharCode(65 + (letters.size % 26)));
    return `Client ${letters.get(key)}`;
  };
  return texts.map((text) => {
    let out = text;
    const keys: string[] = [];
    // One is found at a time, the longest name first.
    for (let n = 0; n < 6; n++) {
      const { found, rest } = clientsIn(out, month);
      const pieces = rest.split(/ ?~ ?/);
      if (found.length === 0 || pieces.length < 2) break;
      const hold = (name: string, key: string) =>
        `\uE000${keys.push(key) - 1}\uE001${/['’]s\s*$/i.test(name) ? "'s" : ''}${/\s$/.test(name) ? ' ' : ''}`;
      // Several can be found at once, each by a part of its name, and each has a letter of its own.
      const held = (name: string) =>
        found.length === 1
          ? hold(name, found[0] as string)
          : name
              .split(BETWEEN)
              .map((part, i) => {
                if (i % 2 === 1 || !part.trim()) return part;
                const own = clientsIn(part, month).found;
                return hold(part, (own.length > 0 ? own : found).join());
              })
              .join('');
      const text = out;
      // Each piece is found again in the text, so that what stood between them is known.
      let at = pieces[0]?.length ?? 0;
      out = pieces.reduce((made, piece) => {
        const next = piece ? text.indexOf(piece, at) : -1;
        const from = next < 0 ? text.length : next;
        const name = text.slice(at, from);
        at = from + piece.length;
        return `${made}${held(name)}${piece}`;
      });
    }
    return out
      .replace(/\uE000(\d+)\uE001/g, (_, i: string) => letter(keys[Number(i)] as string))
      .replace(/’/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  });
}

const words = (o: Operation) =>
  [kindOf(o), ...['measure', 'by', 'period', 'to'].map((k) => inOp(o, k))]
    .filter(Boolean)
    .join(' ');

const over = (where: Selection) =>
  Object.keys(where).length === 0
    ? 'everything'
    : [where.service ?? where.activity?.replace(/_/g, ' '), where.client && 'one client']
        .filter(Boolean)
        .join(' of ');

function lastSaid({ advised, operation, where, focus }: Context): string {
  if (advised) return `advice on ${over(where)}`;
  if (!operation) return Object.keys(where).length > 0 ? `on ${over(where)}` : 'start';
  const of = operation.op === 'both' ? 'two' : over(where);
  return `${words(operation)} on ${of}${focus ? ` led by ${over(focus)}` : ''}`;
}

/** The two texts the model is given: what is known, and the question. */
export function inputFor({
  typed,
  question,
  before,
  context,
  months,
  now,
}: Asking): [string, string] {
  const month = months.now;
  const { own, slots } = looked(question, context, month, now);
  const about = aboutOf(own, slots);
  const [known, asked] = lettered([before ?? '', typed], month) as [string, string];
  return [
    [
      known && `before: ${known}`,
      `last: ${lastSaid(context)}`,
      `rules: ${words(own)}${about === 'none' ? '' : ` ${about}`}`,
    ]
      .filter(Boolean)
      .join(' ; '),
    asked,
  ];
}

/** What was made of a question: something to work out, or something to advise on. */
export type Meant = { operation: Operation } | { advise: Advise };

interface Whole {
  meant: Meant;
  /** The kind the model gave it. */
  kind: string;
  /** What Mirror would answer. Readings with the same answer count as one. */
  lead: string;
  /** Whether that is that it has no answer. */
  none: boolean;
  likely: number;
}

const NO_ANSWER = ['refused', 'unknown', 'help', 'clarify'];
const NOT_FOLLOWED = 'unclear';

/** How Mirror would answer, in short, for telling whether two readings come to the same. */
function leadOf(meant: Meant, months: Months): { lead: string; none: boolean } {
  if ('advise' in meant) return { lead: 'advice', none: false };
  if (meant.operation.op === 'unclear') return { lead: NOT_FOLLOWED, none: true };
  const { lead, kind } = answer(meant.operation, months);
  return { lead, none: NO_ANSWER.includes(kind) };
}

interface Rated {
  value: string;
  likely: number;
}

function chances(raw: Raw): Record<Field, Rated[]> {
  const of = (field: Field) => {
    const top = Math.max(...raw[field]);
    const each = raw[field].map((x) => Math.exp(x - top));
    const all = each.reduce((a, b) => a + b, 0);
    return each
      .map((x, i) => ({ value: VALUES[field][i] as string, likely: x / all }))
      .sort((a, b) => b.likely - a.likely);
  };
  return Object.fromEntries((Object.keys(VALUES) as Field[]).map((f) => [f, of(f)])) as Record<
    Field,
    Rated[]
  >;
}

/**
 * Whether a reading would answer about someone Mirror does not have with somebody else's figures: the
 * client asked about before, or one that shares a word with the name.
 */
function ofOthers(own: Operation, slots: Slots, today?: Today) {
  const said = today && 'operation' in today.meant ? today.meant.operation : own;
  const missing = [own, said].find((o) => o.op === 'no-client');
  const name = missing && 'text' in missing ? missing.text : null;
  if (!name) return () => false;
  const named = slots.clients.length > 0;
  // "Oakwood Dental" is not Northgate Dental.
  const beside = ` ${slots.text.replace(/\s+/g, ' ')} `.includes(` ${name.toLowerCase()} ~`);
  if (named && !beside) return () => false;
  return (meant: Meant): boolean => {
    const o = 'advise' in meant ? meant.advise : meant.operation;
    return 'where' in o && o.where?.client !== undefined;
  };
}

/** Whole readings of a question, the likeliest first. Those that cannot be answered are left out. */
export function wholeReadings(raw: Raw, asking: Asking, today?: Today): Whole[] {
  const { question, context, last, months, now } = asking;
  const { own, slots } = looked(question, context, months.now, now);
  const others = ofOthers(own, slots, today);
  const all = chances(raw);
  const found = new Map<string, Whole & { top: number }>();
  for (const { value: op, likely } of all.op.slice(0, 6)) {
    if (likely < 0.01) break;
    let made: { r: Reading; p: number }[] = [{ r: { op }, p: likely }];
    for (const part of DETAILS[op] ?? [])
      made = made.flatMap(({ r, p }) =>
        all[part]
          .slice(0, part === 'about' ? 4 : 3)
          .map((x) => ({ r: { ...r, [part]: x.value } as Reading, p: p * x.likely })),
      );
    for (const { r, p } of made) {
      if (p < 0.003) continue;
      const meant = meantBy(r);
      if (!meant || others(meant)) continue;
      const { lead, none } = leadOf(meant, months);
      const same = found.get(lead);
      if (!same) found.set(lead, { meant, kind: op, lead, none, likely: p, top: p });
      else {
        same.likely += p;
        if (p > same.top) Object.assign(same, { meant, kind: op, top: p });
      }
    }
  }
  return [...found.values()].sort((a, b) => b.likely - a.likely).slice(0, 8);

  function meantBy(r: Reading): Meant | null {
    if (r.op === 'advice')
      return { advise: nextAdvice((r.about ?? 'everything') as About, slots, context, last) };
    if (r.op === 'chat' || r.op === 'method') return { operation: { op: 'unclear' } };
    const operation = operationFor(r, slots, context) ?? (kindOf(own) === r.op ? own : null);
    return operation && { operation };
  }
}

/** How sure the model has to be. Set on questions that are used for nothing else. */
export interface Need {
  /** To answer when the rules and the weights come to the same answer. */
  agree: number;
  /** To answer when they do not. */
  alone: number;
  /** What the readings offered must come to together. */
  floor: number;
  /** How many are offered at most, and the least likely of them. */
  most: number;
  each: number;
}

export const NEED: Need = { agree: 0.6, alone: 0.6, floor: 0.4, most: 3, each: 0.03 };

/** What the rules and the weights made of a question, by themselves. */
export interface Today {
  meant: Meant;
  asked: Asked | null;
}

export type Verdict = { meant: Meant } | { asked: Asked } | 'as-today' | 'not-followed';

/** Readings that only the rules know how to tell, whatever the model thinks likely. */
function onlyRules({ question, context, months, now }: Asking, today: Today): boolean {
  if ('advise' in today.meant) return false;
  const o = today.meant.operation;
  const where = 'where' in o ? o.where : undefined;
  // "The other client" is one the question does not name, and not the one asked about before.
  const other =
    typeof where?.client === 'string' &&
    where.client !== context.where.client &&
    !looked(question, context, months.now, now).slots.clients.includes(where.client);
  return (
    other ||
    o.op === 'which' ||
    (o.op === 'unclear' && o.two === true) ||
    namesNobody(o) ||
    byRulesAlone(o) ||
    ('where' in o && o.where.except !== undefined)
  );
}

/** One reading as a choice, in plain words. Null when there are none for it. */
function choiceOf({ meant }: Whole, month: ProfitMonth): Choice | null {
  if ('advise' in meant) return { text: adviceText(meant.advise, month), advise: meant.advise };
  const text = questionFor(meant.operation, month);
  return text ? { text, operation: meant.operation } : null;
}

/** What to do with a question, by the rules, the weights and the model together. */
export function settle(raw: Raw, today: Today, asking: Asking, need: Need = NEED): Verdict {
  if (onlyRules(asking, today)) return 'as-today';
  const { months } = asking;
  const readings = wholeReadings(raw, asking, today);
  const [first] = readings;
  const now = leadOf(today.meant, months);
  const fallBack = today.asked || (now.none && now.lead !== NOT_FOLLOWED);
  if (!first) return fallBack ? 'as-today' : 'not-followed';
  const sameKind =
    'operation' in today.meant &&
    'operation' in first.meant &&
    today.meant.operation.op === first.meant.operation.op;
  const same = first.lead === now.lead || (now.none && first.none && sameKind);
  if (first.likely >= (same ? need.agree : need.alone)) {
    if (first.lead === NOT_FOLLOWED) return 'not-followed';
    return { meant: first.lead === now.lead ? today.meant : first.meant };
  }
  const likely = readings
    .filter((r) => r.lead !== NOT_FOLLOWED && r.likely >= need.each)
    .slice(0, need.most);
  if (likely.length > 1 && likely.reduce((a, r) => a + r.likely, 0) >= need.floor) {
    const choices = likely.flatMap((r) => choiceOf(r, months.now) ?? []);
    const aside = likely.find((r) => 'operation' in r.meant && isAside(r.meant.operation));
    const note = aside && 'operation' in aside.meant ? aside.meant.operation : null;
    if (choices.length > 0 && choices.length + (note ? 1 : 0) > 1)
      return { asked: { choices, note } };
  }
  return fallBack ? 'as-today' : 'not-followed';
}
