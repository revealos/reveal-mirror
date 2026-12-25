import { describe, expect, it } from 'vitest';
import { SETS } from '../../../eval/advice.mjs';
import { CASES as EIGHTH } from '../../../eval/eighth.mjs';
import { CASES as FIFTH } from '../../../eval/fifth.mjs';
import { CASES as HELD_OUT } from '../../../eval/held-out.mjs';
import { CASES as KNOWN, SCENES } from '../../../eval/questions.mjs';
import {
  type Advise,
  adviceAnswer,
  asksForAdvice,
  type Known,
  NOTHING_KNOWN,
  suggestionFor,
  suggestions,
} from './advice.ts';
import { answer, type Context, NO_CONTEXT } from './ask.ts';
import { insightsIn, put } from './insights.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';

const scenes = SCENES as unknown as Record<string, Scene>;
const months = monthsOf(scenes.fixed as Scene);
const asked = (
  text: string,
  context: Context = NO_CONTEXT,
  of = months,
  last: Advise | null = null,
) => asksForAdvice(text, context, of, last);
const about = (where: Advise['where'], skip = 0): Advise => ({ where, skip });
const beside = (text: string, of = months, known: Known = NOTHING_KNOWN) => {
  const operation = interpret(text, NO_CONTEXT, of.now);
  return suggestionFor(operation, answer(operation, of), of, known);
};
const everything = (of = months, known = NOTHING_KNOWN) =>
  JSON.stringify([adviceAnswer(of, about({}), known), suggestions(of, {}, known)]);

describe('asking what to do', () => {
  it.each([
    'What should I do first?',
    'where should I start',
    'So, what do you recommend?',
    'any recommendations?',
    'what needs my attention this week',
    'What can we do next?',
    'what would you suggest for my clients',
    'ok so what now',
    'wat shud i focus on this month',
    'give me 3 things to fix',
    'Is there anything here that we should be acting on?',
    'what ought we to do about the margins?',
    'where can we claw some time back',
    'whats the quickest win here',
    'Based on these numbers, what would you suggest I look at first?',
  ])('is read as asking for advice: %s', (text) => {
    expect(asked(text)).toEqual(about({}));
  });

  it('can be about a client, a service or what was just said', () => {
    expect(asked('What should I do about Client A?')).toEqual(about({ client: 'a' }));
    expect(asked('next steps for Client B?')).toEqual(about({ client: 'b' }));
    expect(asked('any tips for speeding up the bookeeping')).toEqual(
      about({ service: 'bookkeeping' }),
    );
    const context: Context = { ...NO_CONTEXT, focus: { client: 'b' } };
    expect(asked('What should I do about it?', context)).toEqual(about({ client: 'b' }));
    expect(asked('ok how do i fix that then', context)).toEqual(about({ client: 'b' }));
  });

  it('keeps to what was asked: two clients, one left out, or another month', () => {
    expect(asked('What should I do about Client A and Client B?')).toMatchObject({
      answer: { kind: 'clarify' },
    });
    const without = about({ except: { client: 'a' } });
    expect(asked('What should I do about everything except Client A?')).toEqual(without);
    const said = adviceAnswer(months, without, NOTHING_KNOWN);
    expect([said.lead, ...said.support].join(' ').replace('without Client A', '')).not.toContain(
      'Client A',
    );
    for (const both of ['Clients A and B', 'clients a and b'])
      expect(asked(`What should I do about ${both}?`), both).toMatchObject({
        answer: { kind: 'clarify' },
      });
    for (const other of ['last month', 'last year', 'Q3', '2025', 'October'])
      expect(asked(`What should I do about ${other}?`), other).toMatchObject({
        answer: { kind: 'unknown' },
      });
    expect(asked('Costs are up on last month, what should I do?')).toEqual(about({}));
    for (const text of ['What should I do about Zebra Ltd?', 'What should I have done in January?'])
      expect(asked(text), text).toBeNull();
  });

  it('goes on to the next step, and starts again when asked what comes first', () => {
    const after = (text: string) => asked(text, NO_CONTEXT, months, about({}));
    expect(after('What should I do next?')).toEqual(about({}, 1));
    expect(after('What should I do first?')).toEqual(about({}));
    expect(asked('What should I do next?')).toEqual(about({}));
  });

  it('asks which client when the name fits two', () => {
    const of = monthsOf(scenes.names as Scene);
    expect(asked('What should I do about Harbour?', NO_CONTEXT, of)).toMatchObject({
      answer: {
        kind: 'clarify',
        next: [
          'What should I do about Harbour Bakery?',
          'What should I do about Harbour Lettings?',
        ],
      },
    });
  });

  it.each([
    'Should I drop Client A?',
    'What should I charge Client A?',
    'so should I do it',
    'What should I do about Sarah?',
    'Can you recommend a good lunch place near the office?',
    'would you recommend that we let Client A go?',
    'Which clients lose money?',
    'What did we do for Client A?',
    'should I take Tom off bookkeeping',
    'how do i change the month',
    'what should client a do about their vat',
    'can you recommend a good payroll software',
    'Which payroll software would you recommend?',
    'Would you suggest a fee of £450 for payroll?',
  ])('is left to the other answers otherwise: %s', (text) => {
    expect(asked(text)).toBeNull();
  });
});

describe('a plain question', () => {
  it.each([
    'what do we get per hour',
    'Which client do we work on the most?',
    'What would we save if chasing took half as long?',
    'How do we get to a 40% margin on Client A?',
    'Do you think Client A is profitable?',
    "Any idea what Client A's margin is?",
    'Is bookkeeping for Client A worth doing?',
    'What do you think of dropping Client A?',
    'Would you recommend keeping Client A?',
    'How do I raise my fees?',
    'which client should I stop working with?',
    'how can i make sarah quicker',
    'which of my people needs attention',
    'How do I stop Mirror recording?',
    'thanks, that is a good suggestion',
    ...SETS.flatMap(({ others }) => others),
  ])('is not taken as asking for advice: %s', (text) => {
    expect(asked(text, { ...NO_CONTEXT, focus: { client: 'b' } })).toBeNull();
  });

  it('keeps its own answer', () => {
    const taken = [KNOWN, HELD_OUT, FIFTH, EIGHTH].flat().flatMap((c) => {
      const of = monthsOf(scenes[c.scene] as Scene, c.scope === 'practice' ? 'practice' : 'device');
      return c.turns
        .filter((t) => t.kind.includes('answer') && asked(t.ask, NO_CONTEXT, of))
        .map((t) => t.ask);
    });
    expect(taken).toEqual([]);
  });
});

describe('what is recommended', () => {
  it('leads with the largest matter, says what it rests on and what it could free', () => {
    const a = adviceAnswer(months, about({}), NOTHING_KNOWN);
    expect(a.kind).toBe('answer');
    expect(a.lead).toContain('one request on a set day');
    expect(a.support[0]).toContain('£550');
    expect(a.support[0]).toContain('would be free');
    expect(a.focus).toEqual({ client: 'a', service: 'bookkeeping' });
  });

  it('offers to measure it only to the owner of a practice', () => {
    expect(everything()).not.toContain('practice review');
    expect(everything(months, { ...NOTHING_KNOWN, owner: true })).toContain('practice review');
  });

  it('does not repeat what the person has said is usual', () => {
    const [first] = insightsIn(months.now, months.before);
    if (!first) throw new Error('expected a finding');
    const away = put({}, first, Date.now(), true);
    expect(suggestions(months, {}, { away, owner: false }).map((s) => s.kind)).not.toContain(
      'loss',
    );
  });

  it('still tells someone who asks about what they put off for a week', () => {
    const [first] = insightsIn(months.now, months.before);
    if (!first) throw new Error('expected a finding');
    const known = { away: put({}, first, Date.now(), false), owner: false };
    expect(suggestions(months, {}, known).map((s) => s.kind)).not.toContain('loss');
    expect(adviceAnswer(months, about({}), known).lead).toContain('one request on a set day');
  });

  it('does not blame papers for time that went on mistakes', () => {
    const fixed = scenes.fixed as Scene;
    const of = monthsOf({
      ...fixed,
      cells: fixed.cells.map((c) =>
        c.activity === 'chasing_documents' ? { ...c, activity: 'correcting_errors' } : c,
      ),
    });
    const { lead } = adviceAnswer(of, about({ client: 'a' }), NOTHING_KNOWN);
    expect(lead).toContain('mistakes');
    expect(lead).not.toContain('papers');
  });

  it('does not say all is well with a client whose profit it cannot tell', () => {
    const of = monthsOf(scenes.names as Scene);
    const a = adviceAnswer(of, about({ client: 'd' }), NOTHING_KNOWN);
    expect(a.lead).not.toContain('Nothing in');
    expect(a.support.join(' ')).toContain('can’t tell');
  });

  it('names work that lost money though the rest made up for it', () => {
    const cell = (client: string, service: string, hours: number) => ({
      client,
      service,
      hours,
      activity: service === 'payroll' ? 'payroll' : 'bank_reconciliation',
    });
    const of = monthsOf({
      names: { a: 'Client A', b: 'Client B' },
      rate: 50,
      cells: [cell('a', 'bookkeeping', 11), cell('a', 'payroll', 6), cell('b', 'payroll', 2)],
      fees: {
        a: { pounds: 500, parts: { bookkeeping: 300, payroll: 200 } },
        b: { pounds: 500, parts: { payroll: 500 } },
      },
    });
    const payroll = about({ service: 'payroll' });
    const said = adviceAnswer(of, payroll, NOTHING_KNOWN);
    expect(said.lead).toContain('6 hours is usual for Client A’s payroll');
    expect(said.support.join(' ')).toContain('£100 more than was charged');
    const away = { 'loss|a|payroll': { until: null, weight: 1 } };
    const usual = adviceAnswer(of, payroll, { away, owner: false });
    expect(usual.support.join(' ')).toContain('which you said is usual');
  });

  it('comes to an end', () => {
    const a = adviceAnswer(months, about({}, 20), NOTHING_KNOWN);
    expect(a.lead).toContain('everything that stands out');
  });

  it('says so when nothing stands out', () => {
    const a = adviceAnswer(months, about({ client: 'b' }), NOTHING_KNOWN);
    expect(a.lead).toContain('Nothing in');
    expect(a.slice).toBeNull();
  });

  it('looks elsewhere when the client was only what was being talked about', () => {
    const context = { ...NO_CONTEXT, where: { client: 'b' } };
    const general = asked('What should I do first?', context) as Advise;
    expect(adviceAnswer(months, general, NOTHING_KNOWN).lead).toMatch(
      /change for Client B\. Elsewhere: .*Client A/,
    );
    const named = asked('What should I do about Client B?', context) as Advise;
    expect(adviceAnswer(months, named, NOTHING_KNOWN).lead).not.toContain('Client A');
  });

  it('asks for what is missing before anything else', () => {
    const of = monthsOf(scenes.missing as Scene);
    expect(adviceAnswer(of, about({}), NOTHING_KNOWN).lead).toContain(
      'an hour of staff time costs',
    );
  });

  it('gives no service of a small practice total away', () => {
    const of = monthsOf(scenes.team as Scene, 'practice');
    const a = adviceAnswer(of, about({ service: 'bookkeeping' }), NOTHING_KNOWN);
    expect(a.kind).toBe('refused');
    expect(a.lead).toContain('one person');
    // What it offers instead must not lead back to the same refusal.
    const [offered = ''] = a.next;
    expect(asked(offered, { ...NO_CONTEXT, where: { service: 'bookkeeping' } }, of)).toEqual(
      about({}),
    );
    expect(everything(of)).not.toMatch(/chasing|£550/);
  });

  it('never says what to charge, whom to drop or anything about staff', () => {
    for (const scene of Object.values(scenes))
      for (const scope of ['device', 'practice'] as const)
        expect(everything(monthsOf(scene, scope), { away: {}, owner: true })).not.toMatch(
          /raise|increase the fee|charge (them|more)|drop (them|the client)|let .{1,30} go|staff member|employee/i,
        );
  });
});

describe('a recommendation beside another answer', () => {
  it('is about the client the answer leads with', () => {
    expect(beside('Which clients lose money on bookkeeping?')?.slice.where.client).toBe('a');
    expect(beside('How much did Client A contribute?')?.kind).toBe('loss');
    expect(beside('How much did Client B contribute?')).toBeNull();
  });

  it('sets a decision about a client beside the whole client, not the service last asked about', () => {
    const context: Context = { ...NO_CONTEXT, where: { service: 'bookkeeping' } };
    const operation = interpret('Should I drop Client A?', context, months.now);
    expect(operation).toMatchObject({ op: 'refuse', about: 'advice', where: { client: 'a' } });
    expect(answer(operation, months).lead).toContain('£270');
    const named = interpret('Should I drop bookkeeping for Client A?', NO_CONTEXT, months.now);
    expect(named).toMatchObject({ where: { client: 'a', service: 'bookkeeping' } });
  });

  it('comes with a decision that is left to the person', () => {
    expect(beside('Should I drop Client A?')?.step).toContain('one request on a set day');
  });

  it.each([
    'Who is gaming their timesheet?',
    'How long did Sarah spend on Client A?',
    'Email Client A about their paperwork',
    "What if Client A's fee went up by £100?",
    'How much did Client A contribute last month?',
    'What is the weather?',
  ])('is not added to: %s', (text) => {
    expect(beside(text)).toBeNull();
  });
});
