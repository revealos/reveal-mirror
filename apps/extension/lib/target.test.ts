import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { answer, type Context, checkOperation, contextAfter, NO_CONTEXT } from './ask.ts';
import { questionFor } from './did-you-mean.ts';
import { helpAsked } from './help.ts';
import { clientsIn, interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';
import weights from './reader-weights.json' with { type: 'json' };
import { readTwice, readyWeights } from './second-reader.ts';

const scenes = SCENES as unknown as Record<string, Scene>;
const months = monthsOf(scenes.fixed as Scene);
/** The same, with a target that one of its two clients does not reach. */
const at = (now: number, before = 6_000) => ({
  ...months,
  now: { ...months.now, partial: true, targetPence: now },
  before: months.before && { ...months.before, targetPence: before },
});
const ready = readyWeights(weights);
const NOW = { where: {}, period: 'now' as const };

const read = (q: string, context: Context = NO_CONTEXT) => {
  const rules = interpret(q, context, months.now);
  // What the learnt weights make of it changes nothing.
  expect([q, readTwice(q, context, months.now, undefined, ready)]).toEqual([q, rules]);
  return rules;
};

describe('questions about the target', () => {
  it.each([
    'targets?',
    'Targets?',
    'Target',
    'what is the target',
    'whats my target',
    'which clients are below target?',
    'which clients miss our target',
    'are we hitting our targets this month',
    'who is below target',
    'how many clients are under target',
    'WHATS MY TARGET',
    'What Is Our Target',
    'WHICH CLIENTS ARE BELOW TARGET?',
    'which clients are below Target',
    'which clients meet our target?',
    'do we meet our targets',
    'which clients are not meeting the target',
    'which clients exceed target',
    'which client is furthest below target',
    'targts?',
    'taget',
    'tagrets?',
    'wich clients are below taget',
    'which clients are bellow target',
    "who's on target this month?",
    'are we on target',
    'which clients are nearest target',
    'who is furthest from target',
    "who's the closest to target",
  ])('takes "%s" to be of every client', (q) => {
    expect(helpAsked(clientsIn(q, months.now).rest, NO_CONTEXT)).toBeNull();
    expect(read(q)).toEqual({ op: 'target', ...NOW });
  });

  it('can be of one client, or of the month before', () => {
    expect(read('is Client A below target?')).toEqual({
      op: 'target',
      ...NOW,
      where: { client: 'a' },
    });
    for (const q of ['is Client A below Target', 'does Client A meet the target'])
      expect([q, read(q)]).toEqual([q, { op: 'target', ...NOW, where: { client: 'a' } }]);
    expect(read('which clients were below target last month?')).toEqual({
      op: 'target',
      where: {},
      period: 'before',
    });
  });

  it('carries on from the last answer, and does not keep to a client asked about before', () => {
    const first = read('is Client A below target?');
    const context = contextAfter(first, answer(first, months), NO_CONTEXT);
    expect(read('and Client B?', context)).toMatchObject({ op: 'target', where: { client: 'b' } });
    expect(read('and last month?', context)).toEqual({
      op: 'target',
      where: { client: 'a' },
      period: 'before',
    });
    expect(read('targets?', context)).toEqual({ op: 'target', ...NOW });
  });

  it.each([
    'sales target',
    'what is our target margin',
    'hours target',
    'is payroll below target',
    'which services are below target',
  ])('still says that "%s" is not something Mirror has', (q) =>
    expect(read(q)).toEqual({ op: 'not-here', about: 'data' }),
  );
  it('is not of one service, which has no target', () => {
    const context = contextAfter(
      { op: 'target', ...NOW },
      answer({ op: 'target', ...NOW }, months),
      NO_CONTEXT,
    );
    for (const q of ['and bookkeeping?', 'is bookkeeping below target'])
      expect([q, read(q, context).op]).toEqual([q, 'not-here']);
  });
  it('names them all when asked which they are', () => {
    const o = { op: 'target', where: {}, period: 'before' } as const;
    const context = contextAfter(o, answer(o, at(9_000, 9_000)), NO_CONTEXT);
    for (const q of [
      'which are they?',
      'which ones?',
      'which clients?',
      'who are they?',
      'which is furthest below?',
    ])
      expect([q, read(q, context)]).toEqual([q, o]);
  });
  it('does not answer for one of two clients as if it were both', () => {
    for (const q of [
      'is Client A or Client B below target',
      'are Client A and Client B below target',
    ])
      expect([q, read(q)]).toMatchObject([q, { op: 'which', names: ['Client A', 'Client B'] }]);
  });
  it('says nothing of a person', () => {
    for (const q of [
      'did Sarah hit her target',
      'which staff are below target',
      'which accountant is under target',
      'who here is below target',
    ])
      expect(read(q)).toMatchObject({ op: 'refuse', about: 'person' });
  });
  it('says there is no such client', () =>
    expect(read('is Zebra Foods below target?')).toMatchObject({ op: 'no-client' }));

  it('tells how to change it when asked how', () => {
    for (const q of [
      'where do i change the target',
      'how do I set a target',
      'how do i change the target for the team',
      'how do i set a target for each hour of time',
      'what does below target mean',
    ])
      expect([q, helpAsked(q.toLowerCase(), NO_CONTEXT)?.id]).toEqual([q, 'target']);
    const after = { ...NO_CONTEXT, operation: { op: 'target', ...NOW } as const };
    expect(helpAsked('how do i change it', after)?.id).toBe('target');
    for (const q of [
      'how do i set a sales target',
      'how do i set a target margin',
      'where do i set the hours target',
    ])
      expect([q, helpAsked(q, NO_CONTEXT)?.id]).not.toEqual([q, 'target']);
  });

  it('asks a question it can read back', () => {
    for (const where of [{}, { client: 'a' }])
      for (const period of ['now', 'before', 'year'] as const) {
        const o = { op: 'target', where, period } as const;
        expect(read(questionFor(o, months.now) as string)).toEqual(o);
        expect(checkOperation(o, months.now)).toEqual(o);
      }
  });
});

describe('answers about the target', () => {
  it('gives the target, how many are below it, and which', () => {
    const a = answer({ op: 'target', ...NOW }, at(9_000));
    expect(a.kind).toBe('answer');
    expect(a.lead).toBe('Your target is £90 for each hour. 1 of 2 clients is below it.');
    expect(a.support[0]).toBe('Client A (£68.49).');
    expect(a.focus).toEqual({ client: 'a' });
    expect(answer({ op: 'target', ...NOW }, at(6_000)).lead).toBe(
      'Your target is £60 for each hour. No client is below it.',
    );
  });
  it('counts the month before against the target it had', () => {
    const then = answer({ op: 'target', where: {}, period: 'before' }, at(9_000, 1_000)).lead;
    expect(then).toContain('In October 2026 the target was £10 for each hour.');
    const { scope } = answer({ op: 'target', where: {}, period: 'before' }, at(9_000));
    expect(scope).toContain('October 2026');
  });
  it('does not call the target of a month that is over the one you have now', () => {
    const over = { ...months, now: { ...months.now, targetPence: 9_000 } };
    const { title } = months.now;
    expect(answer({ op: 'target', ...NOW }, over).lead).toBe(
      `In ${title} the target was £90 for each hour. 1 of 2 clients was below it.`,
    );
    const one = { op: 'target', where: { client: 'a' }, period: 'now' } as const;
    expect(answer(one, over).lead).toContain('Client A brought in £68.49');
  });
  it('says when it counts only the first days of the month before', () => {
    const before = months.before && { ...months.before, partial: true, range: '1–3 Oct' };
    const o = { op: 'target', where: {}, period: 'before' } as const;
    expect(answer(o, { ...at(6_000), before }).lead).toMatch(/below it, counting only 1–3 Oct\.$/);
  });
  it('says how far one client is from it', () => {
    const one = (now: number) =>
      answer({ op: 'target', where: { client: 'a' }, period: 'now' }, at(now)).lead;
    expect(one(6_000)).toBe('Client A brings in £68.49 for each hour, £8.49 above the £60 target.');
    expect(one(7_000)).toBe('Client A brings in £68.49 for each hour, £1.51 below the £70 target.');
  });
  it('says when a client could not be counted, and does not call it below', () => {
    const a = answer({ op: 'target', ...NOW }, monthsOf(scenes.missing as Scene));
    expect(a.lead).toContain('No client was below it.');
    expect(a.support[0]).toContain('1 client is not counted');
  });
});

describe('other money', () => {
  it.each([
    'What if Client A paid $500',
    'what if Client A’s fee was €500',
    'make it 480 euros',
    'what if Client A’s fee was USD 700',
    'what if Client A’s fee was 700 us dollars',
    'what if Client A paid seven hundred euros',
    'what if Client A’s fee was EUR700',
  ])('is not read as pounds in "%s"', (q) => {
    expect(read(q)).toEqual({ op: 'not-here', about: 'currency' });
    expect(answer(read(q), months).lead).toContain('in pounds');
  });
});

describe('whose clients are below target', () => {
  it.each([
    "which managers' clients are below target",
    "which director's clients are under target",
  ])('is about staff: "%s"', (q) =>
    expect(read(q)).toMatchObject({ op: 'refuse', about: 'person' }),
  );
});

describe('clients whose names have such words in them', () => {
  const named = (label: string) => {
    const names = new Map(months.now.names);
    names.set('a', { ...(names.get('a') as NonNullable<ReturnType<typeof names.get>>), label });
    return { ...months.now, names };
  };
  it.each([
    ['Target Furniture', 'How much time went on Target'],
    ['Target Furniture', 'what is Target’s margin'],
    ['Target Furniture', 'how did Target Furniture do'],
    ['Target Ltd', 'time on target'],
    ['24 Euro Ltd', 'margin for 24 Euro Ltd'],
    ['2 Euro Cars', 'What if 2 Euro Cars paid £500'],
  ])('knows %s in "%s"', (label, q) => {
    expect(interpret(q, NO_CONTEXT, named(label))).toMatchObject({ where: { client: 'a' } });
  });
  it('still takes the target for the target', () => {
    for (const label of ['Target Furniture', 'Target Ltd'])
      for (const q of ['targets?', 'what is our target', 'which clients are below target?'])
        expect([label, q, interpret(q, NO_CONTEXT, named(label))]).toEqual([
          label,
          q,
          { op: 'target', ...NOW },
        ]);
  });
  it.each(['How much time went on Reach', 'fees for Hit', 'time on Below', 'fees for Achieve'])(
    'does not answer "%s" with the whole practice, when there is no such client',
    (q) =>
      expect(['no-client', 'unclear', 'refuse']).toContain(interpret(q, NO_CONTEXT, months.now).op),
  );
});
