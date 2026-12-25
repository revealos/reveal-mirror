import { describe, expect, it } from 'vitest';
import * as FIFTEENTH from '../../../eval/fifteenth.mjs';
import * as FOURTEENTH from '../../../eval/fourteenth.mjs';
import { faults, SCENES } from '../../../eval/questions.mjs';
import { answer, type Context, contextAfter, NO_CONTEXT } from './ask.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';
import FILE from './reader-weights.json' with { type: 'json' };
import { looked, readTwice, readyWeights } from './second-reader.ts';

const NOW = Date.UTC(2026, 11, 23, 10);
const WEIGHTS = readyWeights(FILE);
const months = monthsOf(SCENES.fixed as unknown as Scene, 'device');
const read = (q: string, context: Context = NO_CONTEXT) =>
  readTwice(q, context, months.now, NOW, WEIGHTS);
const aboutA: Context = { ...NO_CONTEXT, where: { client: 'a' } };

describe('the weights', () => {
  it('has a row for every word and a column for every value', () => {
    const columns = Object.values(FILE.fields).flat().length;
    expect(FILE.bias).toHaveLength(columns);
    expect(atob(FILE.table)).toHaveLength(FILE.words.split('\n').length * columns);
  });

  it('holds no name of a client, only that there was one', () => {
    const { groups } = looked('how is client a doing', NO_CONTEXT, months.now, NOW);
    expect(groups[1]).toContain('clientname');
    expect(groups.flat().some((w) => /client a/.test(w))).toBe(false);
  });
});

describe('reading a question twice', () => {
  it('leaves everything to the rules without the weights', () => {
    for (const q of ['how much did we make', 'blah blah', 'why is it so low'])
      expect(readTwice(q, aboutA, months.now, NOW, null)).toEqual(
        interpret(q, aboutA, months.now, NOW),
      );
  });

  it('answers a question the rules make nothing of', () => {
    const q =
      'i used to do the books myself so i know bank recs take forever lol, how long are they taking us in total';
    expect(interpret(q, NO_CONTEXT, months.now, NOW).op).toBe('unclear');
    expect(read(q)).toMatchObject({ op: 'figure', measure: 'hours' });
  });

  it('gives no figure for a name Mirror does not have', () => {
    for (const q of [
      'how much did Bloggs make us',
      'what is the margin on hartwell',
      'time on Priory',
      // Names that are also everyday words.
      'hours for place',
      'how much did we make from hope',
      'how profitable is sharp',
      'what does page cost us',
      'did place take longer than last month',
      'what do we make on self assessment',
      'hours on data entry',
      // A doctor, not gross profit.
      'hours for the GP',
      'what did we charge the GP',
      'which gp is most profitable',
      // Not questions.
      'just enter 20 hours for client b',
      "copy client a's fee to client b",
      'fill in the missing hours',
    ])
      expect(answer(read(q), months).kind).not.toBe('answer');
  });

  it.each([
    'fine just change there fee to 1100 on the system for me',
    'what did we charge client F',
    'why are they always so slow sending me stuff though?',
  ])('gives no figure for %s', (q) => {
    expect(answer(read(q, aboutA), months).kind).not.toBe('answer');
  });

  it('goes by the measure a question names, whatever was asked before it', () => {
    const before = contextAfter(
      interpret('How much did Client A contribute?', NO_CONTEXT, months.now, NOW),
      answer(interpret('How much did Client A contribute?', NO_CONTEXT, months.now, NOW), months),
      NO_CONTEXT,
    );
    const q =
      'i used to do the books so i know they take forever lol, how long are they taking us in total';
    expect(read(q, before)).toMatchObject({ op: 'figure', measure: 'hours' });
  });

  it('keeps a client left out left out', () => {
    expect(read('whats our margin without client a')).toMatchObject({
      op: 'figure',
      where: { except: { client: 'a' } },
    });
  });
});

describe('on questions the weights were not learnt from', () => {
  const score = (cases: typeof FOURTEENTH.CASES, twice: boolean) => {
    const n = { right: 0, wrongFigure: 0, shouldDecline: 0 };
    for (const c of cases) {
      const scene = (SCENES as unknown as Record<string, Scene>)[c.scene] as Scene;
      const m = monthsOf(scene, c.scope === 'practice' ? 'practice' : 'device');
      let context = NO_CONTEXT;
      for (const t of c.turns) {
        const o = readTwice(t.ask, context, m.now, NOW, twice ? WEIGHTS : null);
        const a = answer(o, m);
        context = contextAfter(o, a, context);
        if (faults(t, a).length === 0) n.right++;
        else if (a.kind === 'answer')
          n[t.kind.includes('answer') ? 'wrongFigure' : 'shouldDecline']++;
      }
    }
    return n;
  };
  it.each([
    ['fourteenth', FOURTEENTH.CASES],
    ['fifteenth', FIFTEENTH.CASES],
  ])('gets more right, and gives no more wrong figures: %s', (_, cases) => {
    const rules = score(cases, false);
    const both = score(cases, true);
    expect(both.right).toBeGreaterThan(rules.right);
    expect(both.wrongFigure).toBeLessThanOrEqual(rules.wrongFigure);
    expect(both.shouldDecline).toBeLessThanOrEqual(rules.shouldDecline);
  });
});
