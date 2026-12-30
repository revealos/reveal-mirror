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
  now: { ...months.now, targetPence: now },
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

  it.each(['sales target', 'what is our target margin', 'hours target', 'is payroll below target'])(
    'still says that "%s" is not something Mirror has',
    (q) => expect(read(q)).toEqual({ op: 'not-here', about: 'data' }),
  );
  it('says nothing of a person', () => {
    for (const q of ['did Sarah hit her target', 'which staff are below target'])
      expect(read(q)).toMatchObject({ op: 'refuse', about: 'person' });
  });
  it('says there is no such client', () =>
    expect(read('is Zebra Foods below target?')).toMatchObject({ op: 'no-client' }));

  it('tells how to change it when asked how', () => {
    for (const q of [
      'where do i change the target',
      'how do I set a target',
      'what does below target mean',
    ])
      expect([q, helpAsked(q.toLowerCase(), NO_CONTEXT)?.id]).toEqual([q, 'target']);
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
    expect(answer({ op: 'target', ...NOW }, months).lead).toBe(
      'Your target is £60 for each hour. No client is below it.',
    );
  });
  it('counts the month before against the target it had', () => {
    const then = answer({ op: 'target', where: {}, period: 'before' }, at(9_000, 1_000)).lead;
    expect(then).toContain('In October 2026 the target was £10 for each hour.');
  });
  it('says how far one client is from it', () => {
    const one = (now: number) =>
      answer({ op: 'target', where: { client: 'a' }, period: 'now' }, at(now)).lead;
    expect(one(6_000)).toBe('Client A brings in £68.49 for each hour, £8.49 above the £60 target.');
    expect(one(7_000)).toBe('Client A brings in £68.49 for each hour, £1.51 below the £70 target.');
  });
  it('says when a client could not be counted, and does not call it below', () => {
    const a = answer({ op: 'target', ...NOW }, monthsOf(scenes.missing as Scene));
    expect(a.lead).toContain('No client is below it.');
    expect(a.support[0]).toContain('1 client is not counted');
  });
});
