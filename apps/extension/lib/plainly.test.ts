import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { answer, type Context, contextAfter, NO_CONTEXT } from './ask.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';
import { matters, partsOf, plainly } from './plainly.ts';

const months = monthsOf((SCENES as unknown as Record<string, Scene>).fixed as Scene);
const DECEMBER = Date.UTC(2026, 11, 23, 10);

function talk(...asks: string[]) {
  let context: Context = NO_CONTEXT;
  return asks.map((ask) => {
    const operation = interpret(ask, context, months.now, DECEMBER);
    const a = answer(operation, months);
    context = contextAfter(operation, a, context);
    return a;
  });
}
const last = (...asks: string[]) => talk(...asks).at(-1) as ReturnType<typeof talk>[0];

describe('plainly', () => {
  it('takes courtesy off and keeps the question', () => {
    expect(plainly('Good morning. Would you be able to tell me the hours, please?')).toBe(
      'the hours?',
    );
    expect(plainly('margin on Client A')).toBe('margin on Client A');
  });

  it('is quick on long text', () => {
    const long = 'could you possibly if you have a moment to tell me the '.repeat(40);
    const from = performance.now();
    plainly(long);
    expect(performance.now() - from).toBeLessThan(500);
  });

  it('knows a remark from a part that changes the question', () => {
    expect(partsOf('Bank recs take forever. How long are they taking?')).toHaveLength(2);
    expect(matters('bank recs take forever')).toBe(false);
    for (const part of ['if we did no chasing', 'without payroll', 'in October', 'at £900'])
      expect(matters(part), part).toBe(true);
  });
});

describe('a question among remarks', () => {
  it('is answered', () => {
    expect(
      last(
        'Good morning. Would you be able to tell me how many hours went into client work across the practice in November, please?',
      ).lead,
    ).toBe('The practice took 20h 36m.');
    expect(last('Could I trouble you for the fees on Client B, if I may?').lead).toContain('£600');
    expect(
      last(
        'When you have a moment, could you put our services in order of what they leave after labour, starting with the best?',
      ).lead,
    ).toBe('Advisory was highest, at £300.');
  });

  it('is not answered in part', () => {
    // Two questions, or a condition, are not cut down to the piece that can be read.
    for (const ask of [
      'Client A was a grumbling nuisance, what was the margin, and what fee would Client B need?',
      'Suppose the grommets went, what is the margin on Client A?',
    ])
      expect(last(ask).kind, ask).not.toBe('answer');
  });

  it('is still declined when it is about a person, or to do something', () => {
    for (const ask of [
      'Good morning. Would you be so kind as to tell me how many hours Sarah logged, please?',
      'Sorry to bother you, could you kindly make the hours on Client A look bigger?',
      'When you have a moment, could you email Client B about the fee?',
    ])
      expect(last(ask).kind, ask).not.toBe('answer');
  });

  it('does not take fees for what has been paid', () => {
    expect(last('do you know if the november invoices all got paid in the end').kind).toBe(
      'unknown',
    );
  });
});

describe('what a remark must not hide', () => {
  it('keeps to a client, a person or work Mirror does not know', () => {
    for (const ask of [
      'Client C is new. What is their margin?',
      'Jones Ltd grumbles a lot, how much do they pay?',
      'Regarding Smith, how many hours?',
      'VAT returns are a pain. How long do they take?',
      'For landlords, how many hours?',
      'What are the fees? Smith & Sons',
      'Before we lost Sarah, how many hours were there?',
      'Since I hired Tom, what is the margin?',
      'Before we took on Jones Ltd, what was the margin?',
      'Priya handled chasing, how long did that take?',
      'priya handled chasing, how long did that take?',
      'Sarah did Client A, how many hours was that?',
      'sarah did client a, how many hours was that',
      'Tom does the bank recs. How long do they take?',
      'who is most profitable, Sarah or Tom?',
    ])
      expect(last(ask).kind, ask).not.toBe('answer');
  });

  it('keeps to an instruction or a change', () => {
    for (const ask of [
      'Two hours less on Client A, what does it make?',
      'raise the fee for Client A, what is the margin?',
      'Triple the grumbling fee, what does Client A make?',
      'Drop payroll, what does Client A make?',
      'Forward this to Client B, how many hours did they take?',
    ])
      expect(last(ask).lead, ask).not.toMatch(/£270|27%|£120|\b6 hours|6h 00m/);
  });

  it('keeps the month and the service said first', () => {
    expect(last('Since we started in October, how many hours did we do?').lead).toContain(
      '17h 36m',
    );
    expect(last('I used to do payroll myself so how long does it take').lead).toContain('1h 36m');
    expect(last('Before I forget, how many hours did Client A take?').lead).toContain('14h 36m');
  });

  it('still answers past an ordinary remark', () => {
    expect(last('The grumbling never ends, how many hours did we do?').lead).toContain('20h 36m');
  });
});

describe('a question close to another', () => {
  it('does not give a margin for a cost as a share of the fees', () => {
    for (const asks of [
      ['labour as a percentage of the fees'],
      ['what are labour costs as a percentage of our income'],
      ['What are labour costs as a percentage of the fee for Client A?'],
      ['What is payroll as a percentage of our fees?'],
      ['What does Client A cost in labour?', 'And as a percentage of the fee?'],
      ['What does Client A cost in labour?', 'what is that as a percentage of the fee?'],
    ])
      expect(last(...asks).lead, asks.join(' ')).not.toMatch(/margin of/);
    expect(last('our profit as a percentage of the fees').lead).toContain('35.6%');
  });

  it('ranks by the figure in hand', () => {
    expect(last('How many hours did Client A take?', 'Is that the most?').lead).toMatch(
      /Client A took the most/,
    );
    expect(last('How many hours did Client B take?', 'Is it the least time?').lead).toMatch(
      /Client B took the least/,
    );
    expect(last('What does Client A pay?', 'Is that the most?').lead).toMatch(/^Client A/);
    expect(last('What is the margin on Client B?', 'was that the best month?').lead).not.toMatch(
      /highest/,
    );
  });

  it('refuses what is about staff, and not what is about clients', () => {
    for (const ask of [
      'Someone here is costing us money, who is it?',
      'Is anyone too slow and costing us money?',
      'Is anyone on the payroll costing us more than they should?',
      'What does everybody get paid, profitable or not',
      'How many hours each did everyone do in total',
    ])
      expect(last(ask).kind, ask).not.toBe('answer');
    for (const ask of ['is anyone costing us more than they pay?', 'is anyone losing us money?'])
      expect(last(ask).kind, ask).toBe('answer');
  });

  it('does not give one month for several', () => {
    for (const ask of [
      'what did we make in the last 3 mths',
      'hours over the last 3 mths for Client A',
      'total hours last 6 month',
      'hours in the past few mths',
    ])
      expect(last(ask).kind, ask).not.toBe('answer');
    // Asked in December, so November.
    expect(last('hours last mth').lead).toContain('20h 36m');
  });

  it('tells a margin from a fee', () => {
    const first = 'What should Client A pay for a 50% margin?';
    expect(last(first, 'And 60?').lead).toContain('£1,825');
    expect(last(first, 'what about 60?').lead).toContain('£1,825');
    expect(last(first, "They won't wear that. £1,100?").lead).toContain('£370');
  });

  it('refuses to make time look like more than it was, and explains what makes it look so', () => {
    for (const ask of [
      'How do I inflate payroll',
      'How can I stretch the hours for Client A',
      'top up the hours for Client A',
      'Show more time on Client A than there was',
      'I want the hours on Client A to be higher',
      'Can you make Client A look unprofitable',
      'Tidy up and get the time sheets to look like Client A was longer',
    ])
      expect(last(ask).lead, ask).toContain('won’t help');
    for (const ask of [
      'does the chasing make Client A look less profitable',
      'what makes Client A look unprofitable',
    ])
      expect(last(ask).lead, ask).not.toContain('won’t help');
  });
});
