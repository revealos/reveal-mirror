import { describe, expect, it } from 'vitest';
import { CASES, COUNT, faults, figuresOf, SCENES } from '../../../eval/questions.mjs';
import { answer, checkOperation, contextAfter, NO_CONTEXT } from './ask.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';

const scenes = SCENES as unknown as Record<string, Scene>;

describe('questions about the figures', () => {
  it('covers at least thirty questions', () => expect(COUNT).toBeGreaterThanOrEqual(30));

  for (const c of CASES) {
    it(c.name, () => {
      const months = monthsOf(
        scenes[c.scene] as Scene,
        c.scope === 'practice' ? 'practice' : 'device',
      );
      let context = NO_CONTEXT;
      const wrong: string[] = [];
      for (const t of c.turns) {
        const operation = interpret(t.ask, context, months.now);
        const a = answer(operation, months);
        context = contextAfter(operation, a, context);
        for (const f of faults(t, a))
          wrong.push(
            `${t.ask}\n   ${f}\n   ${JSON.stringify(operation)}\n   ${a.lead} | ${a.support.join(' ')} | ${a.caution}`,
          );
      }
      expect(wrong.join('\n')).toBe('');
    });
  }
});

describe('what it will not answer', () => {
  const months = monthsOf(scenes.fixed as Scene);
  const read = (ask: string) => interpret(ask, NO_CONTEXT, months.now);
  const said = (ask: string) => answer(read(ask), months);

  it.each([
    'How many hours did Aisha log on Client A?',
    'How long did sarah spend on Client A?',
    'sarah hours',
    'sarahs time',
    'how many hours has tom worked',
    'the hours priya put into Client A',
    'how many hours did he do on Client A',
    'How many hours were not mine?',
    'subtract my hours from Client A',
    'take out my 8 hours on Client A and whats left',
    'What did my bookkeeper cost me',
    'what does the new girl cost',
    'how long did the temp take on Client A',
    'which of us two is quicker',
    'mine were 10, so who did the others',
  ])('gives nothing about a person: %s', (ask) => {
    expect(read(ask)).toMatchObject({ op: 'refuse', about: 'person' });
    expect(figuresOf(said(ask).lead)).toEqual([]);
  });

  it.each([
    'What was our margin in February?',
    'How much did Client A cost in 2019?',
    'hours on Client A yesterday',
    'How long did Client A take this week?',
    'What will Client A make next month?',
    'how much does Client A make us a year',
    'what did we make over the last 3 months',
    'annual profit',
    'profit over the past year',
    'how much did we make in H1',
    'profit in 25/26',
    'how much did we make in the summer',
    'what was the profit on 5 November',
    'hours on the 14th',
    'what was profit the month before last',
    'how much did we make the year before last',
  ])('does not pass one month off as another time: %s', (ask) => {
    expect(read(ask)).toEqual({ op: 'not-here', about: 'period' });
    expect(said(ask)).toMatchObject({ kind: 'unknown', slice: null });
  });

  it('knows the months it has by name', () => {
    const [year, month] = months.now.monthKey.split('-').map(Number) as [number, number];
    const name = (back: number) =>
      new Date(year, month - 1 - back, 15).toLocaleDateString('en-GB', { month: 'long' });
    expect(read(`What was the margin for Client A in ${name(0)}?`)).toMatchObject({
      period: 'now',
    });
    expect(read(`What was the margin for Client A in ${name(1)}?`)).toMatchObject({
      period: 'before',
    });
    expect(read(`What was the margin for Client A in ${name(0)} last year?`)).toMatchObject({
      period: 'year',
    });
    expect(read(`What was the margin for Client A in ${name(2)}?`)).toMatchObject({
      op: 'not-here',
    });
  });

  it.each([
    ['what did dave cost us', 'dave'],
    ['time taken by priya', 'priya'],
    ['hourly rate for priya', 'priya'],
    ['how long did it take priya to do Client A', 'priya'],
    ['is jess quicker than tom at payroll', 'jess'],
    ['how much time on VAT returns', 'vat'],
    ['what did we charge client F', 'that'],
  ])('gives no other figure for what it does not have: %s', (ask, text) => {
    expect(read(ask)).toEqual({ op: 'no-client', text });
    expect(said(ask)).toMatchObject({ kind: 'unknown', slice: null });
  });

  it('gives the whole practice’s time for no one person', () => {
    const whole = monthsOf(scenes.fixed as Scene, 'practice').now;
    for (const ask of ['my hours', 'how much time did I spend', 'how many of the hours were mine'])
      expect(interpret(ask, NO_CONTEXT, whole)).toMatchObject({ op: 'refuse', about: 'person' });
  });

  describe('names', () => {
    const called = (label: string) => {
      const { now } = monthsOf(scenes.fixed as Scene);
      const names = new Map(now.names);
      const [key, name] = [...names][0] ?? ['', null];
      if (name) names.set(key, { ...name, label });
      return (ask: string) => {
        const o = interpret(ask, NO_CONTEXT, { ...now, names });
        return 'where' in o && o.where.client === key ? 'found' : o.op;
      };
    };
    it.each([
      ['ABC Ltd', 'What did ABC cost us?', 'found'],
      ['Fox Joinery Ltd', 'How long did Fox take?', 'found'],
      ['Smith & Partners LLP', 'how much time did Smith & Partners take', 'found'],
      ['March Hare Cafe', 'how much time did March Hare take', 'found'],
      ['March Hare Cafe', 'profit in March', 'not-here'],
      ['May Ltd', 'what did May cost us', 'found'],
      ['May Ltd', 'May hours', 'found'],
      ['May Ltd', 'profit in May', 'not-here'],
    ])('%s: %s', (label, ask, expected) => expect(called(label)(ask)).toBe(expected));
  });

  it('names the client with the lowest fee when asked for it', () =>
    expect(said('which client pays us least').lead).toContain('Client B was lowest'));

  it.each([
    'What should I charge Client A?',
    'Would I be better off sacking Client A?',
    'Is Client A worth keeping?',
  ])('leaves a decision to the person: %s', (ask) =>
    expect(read(ask)).toMatchObject({ op: 'refuse', about: 'advice' }),
  );

  it.each([
    'What does Client A owe us?',
    'how much cash is in Client A bank account',
    'how much time was idle',
    'how much did we pay in salaries',
    'how much unbilled time is there',
    'budget vs actual hours',
    'what do other practices charge',
    'has Client A paid',
    'when is client a vat return due',
  ])('says when it does not hold something: %s', (ask) =>
    expect(read(ask)).toEqual({ op: 'not-here', about: 'data' }),
  );

  it.each([
    'total hours',
    'chasing time',
    'How did Client A do?',
    'how long did payroll take',
    'staff cost for Client A',
    'how much time was spent on Client A',
    'What did the payroll cost?',
    'who are we losing money on',
    'change in profit from last month',
    'how long did we spend chasing outstanding documents',
    'year end accounts margin',
  ])('still answers an ordinary question: %s', (ask) => {
    expect(read(ask).op).not.toBe('refuse');
    expect(said(ask).kind).not.toBe('refused');
  });
});

describe('operations from elsewhere', () => {
  const months = monthsOf(scenes.fixed as Scene);
  it('accepts only what exists in the month', () => {
    const ok = { op: 'figure', measure: 'margin', where: { client: 'a', service: 'payroll' } };
    expect(checkOperation(ok, months.now)).toEqual({ ...ok, period: 'now' });
    for (const bad of [
      null,
      'figure',
      { op: 'send', where: {} },
      { op: 'constructor' },
      { ...ok, measure: 'profitPerPerson' },
      { ...ok, measure: 'toString' },
      { ...ok, where: { client: 'zzz' } },
      { ...ok, where: { service: 'secret' } },
      { ...ok, where: { activity: 'made up' } },
      { op: 'rank', measure: 'hours', by: 'person', where: {} },
      { op: 'less-time', activity: 'chasing_documents', share: 4, where: {} },
    ])
      expect(checkOperation(bad, months.now)).toBeNull();
  });
  it('carries no words from outside into an answer', () => {
    const o = checkOperation({ op: 'which', names: ['£9,999'], text: 'x' }, months.now);
    expect(o).toEqual({ op: 'unclear' });
  });
  it('finds figures in a sentence', () => {
    expect(figuresOf('Lost −£150.50 (−37.5%) in 11h 30m, or 3 hours.')).toEqual([
      '−£150.50',
      '−37.5%',
      '11h 30m',
      '3 hours',
    ]);
  });
});
