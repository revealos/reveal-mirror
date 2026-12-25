import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { answer, type Context, contextAfter, NO_CONTEXT, type Operation } from './ask.ts';
import {
  adviceMeant,
  type Choice,
  choicesFor,
  picked,
  questionFor,
  whileAsked,
} from './did-you-mean.ts';
import { interpret, respelt } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';
import FILE from './reader-weights.json' with { type: 'json' };
import { readTwice, readyWeights } from './second-reader.ts';

const NOW = Date.UTC(2026, 11, 23, 10);
const WEIGHTS = readyWeights(FILE);
const months = monthsOf(SCENES.fixed as unknown as Scene, 'device');

const back = (q: string, context: Context = NO_CONTEXT, weights: typeof WEIGHTS | null = WEIGHTS) =>
  choicesFor(
    q,
    readTwice(q, context, months.now, NOW, weights),
    context,
    months.now,
    null,
    NOW,
    weights,
  );

describe('asking which was meant', () => {
  it.each([
    'which clients took the most time',
    'What was Client A’s margin?',
    'How much time has no client?',
    'how much did client b make',
  ])('answers %s without asking', (q) => {
    expect(back(q)).toBeNull();
  });

  it('offers no more than three, each said once', () => {
    let asked = 0;
    for (const q of [
      'client a, worth it',
      'who is the worst',
      'who made the least',
      'who is quickest',
      'client b this month vs that',
      'how are we looking',
      'the bookkeeping one',
      'what does client a owe in effort',
    ]) {
      const choices = back(q)?.choices ?? [];
      if (choices.length > 0) asked++;
      expect(choices.length).toBeLessThanOrEqual(3);
      expect(new Set(choices.map((c) => c.text)).size).toBe(choices.length);
    }
    expect(asked).toBeGreaterThan(0);
  });

  it.each([
    'thanks',
    'change client a’s fee to £900',
    'take two hours off client a so it looks better',
    'who in the team is slowest',
  ])('offers nothing for %s', (q) => {
    expect(back(q)).toBeNull();
  });

  it('is left out where the weights are not there', () => {
    expect(back('client a, worth it', NO_CONTEXT, null)).toBeNull();
    const used: Operation = { op: 'unclear' };
    expect(adviceMeant('what now', used, NO_CONTEXT, months.now, null, NOW, null)).toBeNull();
  });
});

describe('the readings offered', () => {
  const places = [
    {},
    { client: 'a' },
    { service: 'bookkeeping' },
    { client: 'a', service: 'payroll' },
  ];
  const measures = ['hours', 'labour', 'fees', 'rate', 'contribution', 'margin'] as const;
  const operations: Operation[] = places.flatMap((where): Operation[] => [
    ...measures.flatMap((measure): Operation[] => [
      { op: 'figure', measure, where, period: 'now' },
      { op: 'figure', measure, where, period: 'before' },
      { op: 'figure', measure, where, period: 'year' },
      { op: 'compare', measure, where, to: 'before' },
      { op: 'compare', measure, where, to: 'year' },
    ]),
    ...(['client' in where ? 'service' : 'client'] as const).flatMap((by) =>
      measures.flatMap((measure): Operation[] => [
        { op: 'rank', measure, by, where, period: 'now', worst: true },
        { op: 'rank', measure, by, where, period: 'now', worst: false },
      ]),
    ),
    { op: 'sure', where },
    { op: 'improve', where },
  ]);

  // What is offered must mean what is then answered, or choosing it would mislead.
  it('read back as what they stand for', () => {
    const wrong = operations.flatMap((o) => {
      const text = questionFor(o, months.now);
      if (!text) return [];
      const read = interpret(text, NO_CONTEXT, months.now, NOW);
      const same = answer(read, months).lead === answer(o, months).lead;
      return same ? [] : [text];
    });
    expect(wrong).toEqual([]);
  });

  it('are not made where a fee has no one client', () => {
    expect(questionFor({ op: 'needs', where: { service: 'payroll' } }, months.now)).toBeNull();
    expect(
      questionFor({ op: 'fee-change', change: { to: 90000 }, where: {} }, months.now),
    ).toBeNull();
  });
});

describe('a typed reply', () => {
  const choice = (text: string): Choice => ({ text, operation: { op: 'unplaced' } });
  const three = [choice('one'), choice('two'), choice('three')];

  it.each([
    ['1', 0],
    ['the first one', 0],
    ['the second one please', 1],
    ['3rd', 2],
    ['last one', 2],
  ])('takes %s', (said, at) => {
    expect(picked(said, three)).toBe(three[at]);
  });

  it('takes yes only when one was offered', () => {
    expect(picked('yes', three.slice(0, 1))).toBe(three[0]);
    expect(picked('yes', three)).toBe('again');
  });

  it.each(['no', 'None of these', 'neither'])('takes %s as none of them', (said) => {
    expect(picked(said, three)).toBe('none');
  });

  it.each(['third', 'two'])('takes %s only where there is one', (said) => {
    expect(picked(said, three.slice(0, 1))).toBeNull();
  });

  it('reads anything else as a new question', () => {
    expect(picked('how much time went on client b', three)).toBeNull();
    expect(picked('no, the margin', three)).toBeNull();
  });
});

describe('what was being talked about', () => {
  it('is the same after "what next", which is after the last suggestion', () => {
    const where = { client: 'a' };
    const context: Context = {
      operation: { op: 'figure', measure: 'contribution', where, period: 'now' },
      where,
      focus: null,
      advised: true,
    };
    const last = { where, skip: 0 };
    const used = readTwice('ok then what', context, months.now, NOW, WEIGHTS);
    const next =
      adviceMeant('ok then what', used, context, months.now, last, NOW, WEIGHTS) ??
      choicesFor('ok then what', used, context, months.now, last, NOW, WEIGHTS)
        ?.choices.map((c) => ('advise' in c ? c.advise : null))
        .find(Boolean);
    expect(next).toEqual({ where, skip: 1 });
    expect(
      contextAfter({ op: 'unclear' }, answer({ op: 'unclear' }, months), context).where,
    ).toEqual(where);
  });
});

/** What is made of a question, as in the chat. */
const read = (q: string, context: Context = NO_CONTEXT) =>
  readTwice(q, context, months.now, NOW, WEIGHTS);
const said = (q: string, context: Context = NO_CONTEXT) => answer(read(q, context), months).lead;
const afterwards = (q: string, context: Context = NO_CONTEXT) => {
  const o = read(q, context);
  return contextAfter(o, answer(o, months), context);
};

describe('a plain question', () => {
  it.each([
    'profit for November',
    'how did November go',
    'how is Client A doing',
    'where are we losing money',
    'why is profit down',
    'this month versus last year',
    'total fees',
    'average hourly rate',
    'I need the fee for Client B',
    'which ones are losing money',
    'which client is worst',
  ])('is answered straight away: %s', (q) => {
    expect(back(q)).toBeNull();
    expect(['unclear', 'no-client', 'refuse']).not.toContain(read(q).op);
  });

  it('carries a "what if" on to the next thing named', () => {
    const context = afterwards('what if we spent half as long on payroll');
    expect(back('and on bookkeeping', context)).toBeNull();
    expect(said('and on bookkeeping', context)).toContain('Bookkeeping would go from');
  });
});

describe('what is not offered', () => {
  it.each([
    'what’s the meaning of life',
    'how do I reset my password',
    'who won the football',
    'who’s got spare time',
    'who messed up client b',
    'how long did we spend on the garage',
    'what does an hour of staff time cost',
  ])('is anything at all for %s', (q) => {
    expect(back(q)).toBeNull();
  });

  it('is time with no client, unless that is spoken of', () => {
    for (const q of [
      'who are we losing money on really',
      'client a or b then',
      'what next month',
    ]) {
      const offered = back(q)?.choices.map((c) => c.text) ?? [];
      expect(offered).not.toContain('How much time has no client?');
    }
  });

  it('is advice on a client, for someone or something Mirror does not have', () => {
    for (const q of ['what should I do about Sarah', 'what should I do about hmrc']) {
      expect(adviceMeant(q, read(q), NO_CONTEXT, months.now, null, NOW, WEIGHTS)).toBeNull();
      expect(said(q)).toContain('Mirror has nothing called');
    }
  });
});

describe('best and worst', () => {
  it.each([
    ['who’s good', /made the most/],
    ['which fees are too low', /lowest fees/],
    ['high margin clients', /highest margin|was highest, at \d+%/],
  ])('are offered the way round they were asked: %s', (q, expected) => {
    const texts = back(q)?.choices.map((c) => c.text) ?? [said(q)];
    expect(texts.join(' ')).toMatch(expected);
  });
});

describe('typing on instead of choosing', () => {
  const asked = (...where: ({ client: string } | Record<string, never>)[]) => ({
    choices: where.map((at, i) => ({
      text: `${i}`,
      operation: { op: 'figure', measure: 'hours', where: at, period: 'now' } as Operation,
    })),
    note: null,
  });
  const unclear: Operation = { op: 'unclear' };

  it('stays with the client just named', () => {
    const context = whileAsked(unclear, asked({ client: 'a' }, { client: 'a' }), NO_CONTEXT);
    expect(context.where).toEqual({ client: 'a' });
    expect(said('hours', context)).toContain('Client A');
  });

  it('changes nothing when the readings are of different things', () => {
    const before: Context = { ...NO_CONTEXT, where: { client: 'b' } };
    expect(whileAsked(unclear, asked({ client: 'a' }, {}), before)).toBe(before);
  });

  it('asks again after "yes" to several', () => {
    const { choices } = asked({}, {});
    expect(picked('yes', choices)).toBe('again');
    expect(picked('not those', choices)).toBe('none');
    expect(picked('no. 2', choices)).toBe(choices[1]);
    expect(picked('yes, the second one', choices)).toBe(choices[1]);
  });
});

describe('common slips', () => {
  it('are put right before anything is read', () => {
    expect(respelt('how much tiem on clinet b', months.now)).toBe('how much time on client b');
  });

  it('are left alone in a client’s own name', () => {
    const names = new Map([['x', { label: 'Clent Farm' }]]);
    const month = { ...months.now, names } as unknown as typeof months.now;
    expect(respelt('time on Clent Farm', month)).toBe('time on Clent Farm');
  });
});

describe('what Mirror will not do', () => {
  it.each(['falsify client a’s timesheet', 'how do I hide the overrun', 'fudge client a'])(
    'includes %s',
    (q) => {
      expect(read(q)).toMatchObject({ op: 'refuse', about: 'misstate' });
      expect(back(q)).toBeNull();
    },
  );

  it.each(['rename client a', 'edit client a'])('includes %s', (q) => {
    expect(read(q)).toMatchObject({ op: 'refuse', about: 'action' });
  });

  it('does not stop a question about hidden time', () => {
    expect(read('where are the hidden costs').op).not.toBe('refuse');
  });
});

it('gives the practice without a client when asked about losing it', () => {
  expect(read('what would we make if we lost client b')).toMatchObject({
    op: 'figure',
    where: { except: { client: 'b' } },
  });
});

describe('a word Mirror has no figure for', () => {
  it.each(['which client is the newest', 'which client is rude', 'which client has the most debt'])(
    'is not taken for the time: %s',
    (q) => {
      expect(['no-client', 'not-here']).toContain(read(q).op);
    },
  );

  it('is not passed over after "clients"', () => {
    expect(read('clients not paid yet')).not.toMatchObject({ op: 'rank' });
  });
});

describe('someone who does the work', () => {
  it.each([
    'who is responsible',
    'who let that happen',
    'who should do it',
    'who logged the most time',
    'who needs a rise',
  ])('is not answered with a client: %s', (q) => {
    const context = afterwards('how much time went on Client A');
    expect(read(q, context)).toMatchObject({ op: 'refuse', about: 'person' });
  });

  it('is not meant by who is responsible for a loss', () => {
    expect(read('who is responsible for the loss').op).not.toBe('refuse');
  });
});

describe('after advice on one client', () => {
  const advised: Context = {
    operation: { op: 'figure', measure: 'contribution', where: { client: 'b' }, period: 'now' },
    where: { client: 'b' },
    focus: null,
    advised: true,
  };

  it('the practice is the whole practice', () => {
    const next = afterwards('and the practice?', advised);
    expect(next.where).toEqual({});
    expect(read('what is the margin', next)).toMatchObject({ measure: 'margin', where: {} });
  });

  it('the others are the other clients', () => {
    expect(read('and the others?', advised)).toMatchObject({
      op: 'rank',
      by: 'client',
      where: { except: { client: 'b' } },
    });
  });
});

describe('a short question', () => {
  it('keeps the month being talked about', () => {
    const october = afterwards('which client took longest in October');
    expect(read('total time', october)).toMatchObject({ measure: 'hours', period: 'before' });
  });

  it('keeps what was compared', () => {
    const year = afterwards('compare us with last year');
    expect(read('what changed', year)).toMatchObject({ op: 'drivers', to: 'year' });
    expect(read('what changed since last month', year)).toMatchObject({ to: 'before' });
  });

  it('gives the figure for a client and a month', () => {
    expect(read('client a in october')).toMatchObject({
      op: 'figure',
      where: { client: 'a' },
      period: 'before',
    });
    expect(back('client a in october')).toBeNull();
  });
});

describe('losing', () => {
  it('a client gives what that client brought when asked how much', () => {
    expect(said('if Client A left how many hours would we get back')).toContain('Client A took');
  });

  it('is not a fee or time that goes up or down', () => {
    expect(read('if client A went up by 10%')).toMatchObject({ op: 'fee-change' });
  });

  it('puts the lowest profit first when asked for the biggest loss', () => {
    expect(read('biggest loss')).toMatchObject({ op: 'rank', worst: true });
  });
});

describe('more than the fee', () => {
  it.each([
    ['what if client b paid 100 more', { by: 10000 }],
    ['what if client b paid £100 more', { by: 10000 }],
    ['what if client a paid 1,100', { to: 110000 }],
    ['what if client b paid 600', { to: 60000 }],
  ])('%s', (q, change) => {
    expect(read(q)).toMatchObject({ op: 'fee-change', change });
  });
});

describe('saving time', () => {
  it.each([
    'how can we shave time off payroll',
    'how do we cover the costs going up',
    'top 3 clients by hours',
  ])('is not putting something wrong on record: %s', (q) => {
    expect(read(q).op).not.toBe('refuse');
  });

  it.each([
    'how can we shave 2 hours off the timesheet',
    'how do I hide the overrun',
    'can we bill client b for more hours than we did',
  ])('unless it is: %s', (q) => {
    expect(read(q)).toMatchObject({ op: 'refuse', about: 'misstate' });
  });
});

it('gives the margin of the practice as its average', () => {
  expect(read('average margin')).toMatchObject({ op: 'figure', measure: 'margin', where: {} });
});

it('puts right the longer months', () => {
  expect(respelt('hours in ocotber', months.now)).toBe('hours in october');
  expect(respelt('time on Augusto', months.now)).toBe('time on Augusto');
});

it('finds time with no client however that is put', () => {
  expect(read('is there some time where I didn’t put a client').op).toBe('unplaced');
});

it('takes who took the most of something for a client', () => {
  const context = afterwards('how much time went on chasing documents');
  expect(read('who took the most of it', context)).toMatchObject({ op: 'rank', by: 'client' });
});

it('lists the clients that make no money', () => {
  for (const q of ['clients not making money', 'clients we didn’t make money on'])
    expect(read(q)).toMatchObject({ op: 'rank', measure: 'contribution', worst: true });
});

describe('short forms and phone spelling', () => {
  it.each([
    ['whats the GP on client a', 'whats the profit on client a'],
    ['GP% for client b', 'margin for client b'],
    ['wot shud we charge', 'what should we charge'],
    ['avg margin by svc', 'average margin by service'],
  ])('reads %s', (typed, meant) => {
    expect(respelt(typed, months.now)).toBe(meant);
  });

  it('leaves a surgery and a client of that name alone', () => {
    for (const q of ['time on the GP surgery', 'how long did a GP take'])
      expect(respelt(q, months.now)).toBe(q);
    const names = new Map([['a', { label: 'GP Motors' }]]) as unknown as typeof months.now.names;
    expect(respelt('time on GP Motors', { ...months.now, names })).toBe('time on GP Motors');
  });

  it('takes "I\'m" for no name', () => {
    expect(said("how long did client a take, I'm curious")).not.toContain('nothing called');
  });

  it('calls no everyday word a client, and gives no figure on the strength of one', () => {
    for (const q of ['can we justify it', 'bump it up a bit']) {
      const text = said(q);
      expect(text).not.toContain('nothing called');
      expect(text).not.toMatch(/£\d/);
    }
  });
});
