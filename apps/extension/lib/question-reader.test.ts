import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { NO_CONTEXT, type Operation } from './ask.ts';
import { monthsOf, type Scene } from './made-up.ts';
import {
  type Asking,
  inputFor,
  isRaw,
  lettered,
  type Raw,
  settle,
  type Today,
  VALUES,
  wholeReadings,
} from './question-reader.ts';

const NOW = Date.UTC(2026, 11, 23, 10);
const scene = SCENES.fixed as unknown as Scene;
const months = monthsOf(scene, 'device');
const named = monthsOf(
  { ...scene, names: { a: 'Harbour Bakery', b: 'Kiln & Co', c: 'Harbour Bakery Leeds' } },
  'device',
);

const asking = (typed: string, more: Partial<Asking> = {}): Asking => ({
  typed,
  question: typed,
  before: null,
  context: NO_CONTEXT,
  last: null,
  months,
  now: NOW,
  ...more,
});

/** What the model would give back if it were this sure of each of these. */
const raw = (sure: Partial<Record<keyof typeof VALUES, Record<string, number>>>): Raw =>
  Object.fromEntries(
    Object.entries(VALUES).map(([f, l]) => {
      const said = sure[f as keyof typeof VALUES] ?? {};
      return [f, l.map((v) => Math.log(said[v] ?? 0.0001))];
    }),
  ) as unknown as Raw;

const figure = (measure: string, sure = 0.95): Raw =>
  raw({
    op: { figure: sure, chat: 1 - sure },
    measure: { [measure]: 1 },
    period: { now: 1 },
    about: { named: 1 },
  });

const op = (operation: Operation): Today => ({ meant: { operation }, asked: null });
const LOST = op({ op: 'unclear' });

describe('what the model is given', () => {
  it('is what was said before, what was made of it, and the question', () => {
    expect(inputFor(asking('how long did Client A take'))).toEqual([
      'last: start ; rules: figure hours now named',
      'how long did Client A take',
    ]);
    const where = { client: 'a' };
    const operation = { op: 'figure', measure: 'hours', where, period: 'now' } as const;
    expect(
      inputFor(
        asking('and the cost?', {
          before: 'how long did Client A take',
          context: { operation, where, focus: null },
        }),
      )[0],
    ).toBe(
      'before: how long did Client A take ; last: figure hours now on one client ; rules: figure labour now same',
    );
  });

  it('has no client’s name in it', () => {
    expect(
      lettered(
        [
          'Kiln & Co’s fee against Harbour Bakery Leeds: any good?',
          'and harbour bakery leeds, or kiln & co',
          'what about Harbour Bakery',
        ],
        named.now,
      ),
    ).toEqual([
      "Client A's fee against Client B: any good?",
      'and Client B, or Client A',
      'what about Client C',
    ]);
  });
});

describe('clients named by a part of their names', () => {
  const month = monthsOf(
    { ...scene, names: { a: 'Harbour Bakery Ltd', b: 'Oakwood Dental Practice', c: 'John Smith' } },
    'device',
  ).now;
  it.each([
    ['Harbour vs Oakwood', 'Client A vs Client B'],
    ['compare harbour and oakwood', 'compare Client A and Client B'],
    ['harbour, oakwood and smith fees', 'Client A, Client B and Client C fees'],
    ['oakwood’s fee', "Client A's fee"],
  ])('each have a letter: %s', (typed, given) => expect(lettered([typed], month)).toEqual([given]));
});

describe('what is made of its answer', () => {
  it('counts readings that come to the same answer as one', () => {
    const list = wholeReadings(figure('hours'), asking('time on Client A'));
    expect(list[0]).toMatchObject({
      meant: { operation: { op: 'figure', measure: 'hours', where: { client: 'a' } } },
      none: false,
    });
    expect(new Set(list.map((r) => r.lead)).size).toBe(list.length);
  });

  it('answers when it is sure, though nothing else followed the question', () => {
    expect(settle(figure('margin'), LOST, asking('Client A whats it like'))).toMatchObject({
      meant: { operation: { op: 'figure', measure: 'margin', where: { client: 'a' } } },
    });
  });

  it('says it did not follow rather than give a figure it is not sure of', () => {
    const where = { client: 'a' };
    const today = op({ op: 'figure', measure: 'hours', where, period: 'now' });
    expect(settle(figure('margin', 0.45), today, asking('Client A whats it like'))).toBe(
      'not-followed',
    );
  });

  it('offers the likeliest readings when it is torn between them', () => {
    const torn = raw({
      op: { figure: 1 },
      measure: { hours: 0.5, labour: 0.5 },
      period: { now: 1 },
      about: { named: 1 },
    });
    expect(settle(torn, LOST, asking('Client A whats it like'))).toMatchObject({
      asked: {
        choices: [
          { text: 'How much time went on Client A?' },
          { text: 'What did the time on Client A cost?' },
        ],
        note: null,
      },
    });
  });

  it('leaves a name with a capital, two clients of one name and “the other client” to the rules', () => {
    for (const operation of [
      { op: 'no-client', text: 'Oakwood' },
      { op: 'unclear', two: true },
      { op: 'which', names: ['Client A', 'Client C'], text: 'time on Oakwood' },
    ] satisfies Operation[])
      expect(settle(figure('hours'), op(operation), asking('time on Oakwood'))).toBe('as-today');
  });

  it('does not answer about one it does not have with the client spoken of before', () => {
    const where = { client: 'a' };
    const before = { op: 'figure', measure: 'hours', where, period: 'now' } as const;
    const context = { operation: before, where, focus: null };
    const same = raw({
      op: { figure: 1 },
      measure: { hours: 1 },
      period: { now: 1 },
      about: { same: 1 },
    });
    const after = (typed: string) => asking(typed, { before: 'time on Client A', context });
    const nobody = op({ op: 'no-client', text: 'zenith' });
    expect(settle(same, nobody, after('time on zenith'))).toBe('as-today');
    expect(settle(same, LOST, after('and the time'))).toMatchObject({
      meant: { operation: { op: 'figure', where } },
    });
  });

  it('does not take the other client for the one asked about before', () => {
    const where = { client: 'a' };
    const before = { op: 'figure', measure: 'hours', where, period: 'now' } as const;
    const context = { operation: before, where, focus: null };
    const other = op({ ...before, where: { client: 'b' } });
    expect(settle(figure('hours'), other, asking('what about the other client', { context }))).toBe(
      'as-today',
    );
  });

  it('does not answer about one it does not have with one that shares a word of its name', () => {
    const nobody = op({ op: 'no-client', text: 'riverside' });
    const ask = (typed: string) => asking(typed, { months: named });
    expect(settle(figure('hours'), nobody, ask('how long did riverside bakery take'))).toBe(
      'as-today',
    );
    expect(settle(figure('hours'), LOST, ask('how long did kiln take'))).toMatchObject({
      meant: { operation: { op: 'figure', where: { client: 'b' } } },
    });
  });

  it('is not used unless it has the right shape', () => {
    expect(isRaw(figure('hours'))).toBe(true);
    expect(isRaw({ ...figure('hours'), op: [1, 2] })).toBe(false);
    expect(isRaw(null)).toBe(false);
    expect(isRaw({ error: 'x' })).toBe(false);
  });
});
