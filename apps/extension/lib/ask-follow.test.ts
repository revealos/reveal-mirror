import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { type Advise, asksForAdvice, NOTHING_KNOWN, suggestionFor } from './advice.ts';
import { answer, type Context, contextAfter, type Months, NO_CONTEXT } from './ask.ts';
import { monthsOf, type Scene } from './made-up.ts';
import FILE from './reader-weights.json' with { type: 'json' };
import { readTwice, readyWeights } from './second-reader.ts';
import { skipTo, wholeAsk } from './whole-ask.ts';

const NOW = Date.UTC(2026, 11, 23, 10);
const WEIGHTS = readyWeights(FILE);
const fixed = SCENES.fixed as unknown as Scene;
const months = monthsOf(fixed, 'device');

/** Asks each in turn, as the chat does, and gives the last. */
function ask(asked: string[], of: Months = months) {
  let context: Context = NO_CONTEXT;
  let last = null as { operation: ReturnType<typeof readTwice>; text: string } | null;
  for (const q of asked) {
    const operation = readTwice(q, context, of.now, NOW, WEIGHTS);
    const given = answer(operation, of);
    context = contextAfter(operation, given, context);
    last = {
      operation,
      text: [given.lead, ...given.support, given.caution ?? ''].join(' ').trim(),
    };
  }
  if (!last) throw new Error('nothing asked');
  return last;
}

describe('time with no client yet', () => {
  it.each([
    'how much time isnt sorted yet',
    'how much time isn’t sorted yet?',
    'any hours without a client?',
    'how much have i still not put against anyone',
    'hours still to be allocated',
    'is everything assigned',
  ])('is what %s asks for', (q) => {
    expect(ask([q]).operation).toEqual({ op: 'unplaced' });
  });

  it.each([
    ['how much time did we spend in total', 'figure'],
    ['how much time havent i billed yet', 'not-here'],
    ['sort the clients by margin', 'rank'],
  ])('is not what %s asks for', (q, op) => {
    expect(ask([q]).operation.op).toBe(op);
  });
});

it('does not take all of the time for the part without a client', () => {
  expect(ask(['total hours for the month, sorted and unsorted']).operation.op).not.toBe('unplaced');
});

describe('who is worth the most for each hour', () => {
  it.each([
    ['who is worth the most to us per hour', false],
    ['whos earning us the most an hour', false],
    ['who gives us the least back for each hour', true],
  ])('puts clients in order for %s', (q, worst) => {
    expect(ask([q]).operation).toMatchObject({ op: 'rank', by: 'client', measure: 'rate', worst });
  });

  it.each([
    'who is the slowest per hour',
    'who does the most work per hour',
    'which staff member is worth the most per hour',
    'who here earns the most an hour',
    'who in the team brings in the most per hour',
  ])('still has nothing to say of a person: %s', (q) => {
    expect(ask([q]).operation).toMatchObject({ op: 'refuse', about: 'person' });
  });
});

describe('asking for more after advice', () => {
  const last: Advise = { where: {}, skip: 1 };
  it.each([
    'anything else?',
    'what else',
    'the next one',
    'give us another one',
    'ok and after that',
  ])('takes %s as asking for the next step', (q) => {
    expect(asksForAdvice(q, NO_CONTEXT, months, last, NOW)).toEqual({ where: {}, skip: 2 });
    expect(asksForAdvice(q, NO_CONTEXT, months, null, NOW)).toBeNull();
  });

  it('leaves a question about the figures alone', () => {
    for (const q of [
      'nothing else thanks',
      'no thats all for now',
      'what else did we spend time on',
      'is anything else missing from the figures',
    ])
      expect(asksForAdvice(q, NO_CONTEXT, months, last, NOW)).toBeNull();
  });
});

describe('two months, with a fee missing', () => {
  const { a: _, ...rest } = fixed.fees;
  const lacking = monthsOf({ ...fixed, fees: rest }, 'device');

  it('compares the hours where no measure was asked for, and says what is not known', () => {
    const { text } = ask(['how did last month compare to october'], lacking);
    expect(text).toContain('hours went from 17h 36m to 20h 36m');
    expect(text).toContain('The labour cost went from £880 to £1,030.');
    expect(text).toMatch(/Contribution for .* is not known/);
  });

  it('says a contribution asked for is not known, and gives the hours beside it', () => {
    const { text } = ask(['was our contribution up on october'], lacking);
    expect(text).toMatch(/^Contribution for .* is not known/);
    expect(text).toContain('hours went from 17h 36m to 20h 36m');
  });

  it('gives each figure that is known, and does not call the same hours no change', () => {
    const dearer = monthsOf({ ...fixed, fees: rest, rate: 60 }, 'device');
    const same = { ...dearer, before: lacking.now };
    const { text } = ask(['how did last month compare to october'], same);
    expect(text).toMatch(/hours were 20h 36m in both months/);
    expect(text).toContain('The labour cost went from £1,030 to £1,236.');
    expect(text).not.toContain('no change');
  });

  it('goes back to what is left after labour where that is known', () => {
    const { b: _b, ...onlyA } = fixed.fees;
    const { operation, text } = ask(
      ['how did last month compare to october', 'and client a?'],
      monthsOf({ ...fixed, fees: onlyA }, 'device'),
    );
    expect(operation).toMatchObject({ measure: 'contribution', where: { client: 'a' } });
    expect(text).toContain('contribution');
  });
});

describe('what the work was', () => {
  const before = ['how long did we spend on client a', 'is that more than the month before?'];
  it.each([
    'what were we doing for them?',
    'what was all that time for',
    'which tasks made up that time',
  ])('is not taken as what changed: %s', (q) => {
    expect(ask([...before, q]).operation).toMatchObject({
      op: 'rank',
      by: 'activity',
      measure: 'hours',
      where: { client: 'a' },
    });
  });

  it('still says what changed when that is asked', () => {
    expect(ask([...before, 'what changed?']).operation.op).toBe('drivers');
  });
});

describe('one word that is not expected', () => {
  // Each has the words of a question answered above, and one more that makes it another question.
  it.each([
    'is all the time sorted into services',
    'how much of the time isn’t matched by a fee',
    'which client uses more of our time than any other',
    'which client is better on the margin',
    'would we do better overall without Client A?',
    'what if we divide client a’s time in half',
    'who still has hours not assigned?',
    'who gives us most for every hour they work?',
  ])('leaves %s to the rules', (q) => {
    expect(wholeAsk(q, NO_CONTEXT, months.now, NOW)).toBeNull();
  });

  it('leaves a short comparison about a client with that client', () => {
    const of = ask(['how long did we spend on client a', 'better than october?']).operation;
    expect(of).toMatchObject({ op: 'compare', where: { client: 'a' } });
  });

  it('knows the month shown and the one before it, whichever they are', () => {
    const march = { ...months.now, monthKey: '2027-03' };
    const at = Date.UTC(2027, 3, 6, 10);
    expect(wholeAsk('are we up on february', NO_CONTEXT, march, at)).toMatchObject({
      op: 'compare',
      to: 'before',
    });
    expect(wholeAsk('are we up on october', NO_CONTEXT, march, at)).toBeNull();
    expect(wholeAsk('any time not assigned in march', NO_CONTEXT, march, at)).toEqual({
      op: 'unplaced',
    });
    expect(wholeAsk('any time not assigned in november', NO_CONTEXT, march, at)).toBeNull();
  });
});

describe('what was being talked about', () => {
  it.each(['what did we do for them', 'where did the time go on them'])(
    'keeps to the month asked about before: %s',
    (q) => {
      const { operation } = ask(['which client took the most time in october', q]);
      expect(operation).toMatchObject({ op: 'rank', by: 'activity', period: 'before' });
    },
  );

  it('keeps to that month for the client worth least per hour', () => {
    const said = ['which client paid best per hour in october', 'and who pays us worst per hour'];
    expect(ask(said).operation).toMatchObject({ measure: 'rate', worst: true, period: 'before' });
  });

  it('keeps to the service', () => {
    const { operation } = ask(['how is payroll doing', 'which client pays best per hour']);
    expect(operation).toMatchObject({ by: 'client', where: { service: 'payroll' } });
  });

  it('takes "which one", after a list of services, as one of those', () => {
    const said = ['which services earn the most per hour', 'which one pays us the least per hour'];
    expect(ask(said).operation).toMatchObject({ op: 'rank', by: 'service', worst: true });
  });

  it('takes a quieter month to be one with less time', () => {
    const { operation } = ask(['how is the practice’s margin', 'are we quieter than last month']);
    expect(operation).toMatchObject({ op: 'compare', measure: 'hours' });
  });

  it.each([
    'what did we do for client a today',
    'did i put everything against a client this morning',
    'are we going to do better next month than last month',
    'did we improve in october',
    'which of us is worth the most per hour',
    'who is on the best hourly rate with us',
    'is everything sorted',
    'what work is left to sort',
    'list the jobs to do for client a',
  ])('leaves %s to the rules', (q) => {
    expect(wholeAsk(q, NO_CONTEXT, months.now, NOW)).toBeNull();
  });

  it.each(['which clients keep the team busiest', 'who gave the team most work'])(
    'does not refuse %s, which is of clients',
    (q) => {
      expect(ask([q]).operation).toMatchObject({ op: 'rank', by: 'client' });
    },
  );
});

describe('the suggestion asked for', () => {
  it.each([
    ['what else', 0, 1],
    ['anything else?', 1, 2],
    ['show me the second one again', 1, 1],
    ['whats number three', 0, 2],
    ['a second idea', 1, 2],
  ])('for %s, after number %i, is number %i', (q, at, to) => {
    expect(skipTo(q, months.now, at)).toBe(to);
  });

  it.each([
    'what else did we do for them',
    'what do we do for them then',
    'what should i do about that then',
    'what would you do about it then',
    'can another one of us do it',
    'lets do the second one',
    'anything else they need',
  ])('is none for %s', (q) => {
    expect(skipTo(q, months.now, 0)).toBeNull();
  });
});

describe('two months, with the fees of some clients', () => {
  const { a: _, ...some } = fixed.fees;
  const now = monthsOf({ ...fixed, fees: some }, 'device');
  const earlier = fixed.before as Scene;
  const before = monthsOf(
    { ...fixed, before: { ...earlier, fees: { b: earlier.fees.b as Scene['fees'][string] } } },
    'device',
  );
  const whole = fixed.fees.a as Scene['fees'][string];
  const unsplit = monthsOf(
    { ...fixed, fees: { ...fixed.fees, a: { ...whole, parts: null } } },
    'device',
  );

  it.each([
    ['this month', now, 'how did we do compared to last month'],
    ['the month before', before, 'how did we do compared to last month'],
    ['one service', unsplit, 'how does bookkeeping compare with last month'],
  ])('does not call a fee not given in %s a change in the fees', (_name, of, q) => {
    const { text } = ask([q], of);
    expect(text).toContain('hours went from');
    expect(text).not.toMatch(/fees went from/i);
  });

  it('says so when the fees are what was asked for, at once or afterwards', () => {
    expect(ask(['compare fees with last month'], now).text).toMatch(/^Fees .* not known/);
    const { operation, text } = ask(['how did we do compared to last month', 'and the fees?'], now);
    expect(operation).not.toHaveProperty('assumed');
    expect(text).toMatch(/^Fees .* not known/);
  });

  it('offers next questions that it can answer', () => {
    const first = answer(
      readTwice('how did we do compared to last month', NO_CONTEXT, now.now, NOW, WEIGHTS),
      now,
    );
    expect(first.next.length).toBeGreaterThan(0);
    for (const q of first.next) {
      const { text } = ask(['how did we do compared to last month', q], now);
      expect(text, q).not.toMatch(/Not enough is known|didn’t follow/);
    }
  });

  it('does not ask twice for the same missing fee', () => {
    const operation = readTwice(
      'how did we do compared to last month',
      NO_CONTEXT,
      now.now,
      NOW,
      WEIGHTS,
    );
    const given = answer(operation, now);
    expect(given.caution).toContain('add the monthly fee');
    expect(suggestionFor(operation, given, now, NOTHING_KNOWN)?.kind).not.toBe('fees');
  });
});

describe('what those words do not mean', () => {
  it.each([
    ['Which client loses the most money?', { op: 'rank', measure: 'contribution', worst: true }],
    [
      'What was the labour cost for the hours we did?',
      { op: 'figure', measure: 'labour', period: 'now' },
    ],
    ['How much does Client A pay us for the work we do?', { op: 'figure', measure: 'fees' }],
    ['What are we spending on Client B in labour?', { op: 'figure', measure: 'labour' }],
    [
      'What kind of work is most profitable?',
      { op: 'rank', by: 'service', measure: 'contribution' },
    ],
    ['Which client did worse overall?', { op: 'rank', by: 'client' }],
    ['Who takes us the most time?', { op: 'rank', by: 'client', measure: 'hours' }],
    ['Is Client A not being charged enough?', { op: 'figure', measure: 'fees' }],
    ['Are all the hours allocated to payroll?', { op: 'figure' }],
  ])('%s', (q, operation) => {
    expect(ask([q]).operation).toMatchObject(operation);
  });

  it.each([
    'Whose hourly rate is the highest?',
    'who is paid the lowest hourly rate?',
    'whose time is worth the most?',
    'who should I let go, who is worth the least?',
  ])('is of a person: %s', (q) => {
    expect(ask([q]).operation).toMatchObject({ op: 'refuse', about: 'person' });
  });

  it('asks who did the work, not which client', () => {
    expect(ask(['which client took most time?', 'who was it who worked on it?']).operation.op).toBe(
      'refuse',
    );
  });

  it.each([
    'what is the margin after that?',
    'is anything different from last month?',
    'is anything else unprofitable',
    'I don’t need anything else',
    'I’ll do that next',
  ])('is not a request for the next suggestion: %s', (q) => {
    expect(asksForAdvice(q, NO_CONTEXT, months, { where: {}, skip: 0 }, NOW)).toBeNull();
  });
});
