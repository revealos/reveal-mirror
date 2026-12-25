import { describe, expect, it } from 'vitest';
import { figuresOf, SCENES } from '../../../eval/questions.mjs';
import { answer, type Context, contextAfter, NO_CONTEXT } from './ask.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';

const scenes = SCENES as unknown as Record<string, Scene>;
const months = monthsOf(scenes.fixed as Scene);
const DECEMBER = Date.UTC(2026, 11, 23, 10);

/** The answers to questions asked one after another. */
function talk(asks: readonly string[], start: Context = NO_CONTEXT, of = months) {
  let context = start;
  return asks.map((ask) => {
    const operation = interpret(ask, context, of.now, DECEMBER);
    const a = answer(operation, of);
    context = contextAfter(operation, a, context);
    return { ...a, text: [a.lead, ...a.support].join(' ') };
  });
}
const one = (ask: string, of = months) =>
  talk([ask], NO_CONTEXT, of)[0] as ReturnType<typeof talk>[0];

describe('leaving something out', () => {
  it.each([
    ['Hours on bookkeeping, not counting Client A', 'Bookkeeping without Client A took 6 hours.'],
    ['Take Client B out. What is the margin?', 'All clients without Client B had a margin of 27%.'],
    [
      'What did Client A make apart from bookkeeping?',
      'Client A without bookkeeping contributed £420.',
    ],
    [
      'How long did we spend on things other than chasing?',
      'All clients without chasing documents took 17h 36m.',
    ],
    ['Which client took the most time, excluding Client A?', 'Client B took the most, at 6h 00m.'],
  ])('%s', (ask, lead) => {
    const a = one(ask);
    expect(a.lead).toBe(lead);
    // The table can't leave anything out, so it is not offered.
    if (!ask.startsWith('Which')) expect(a.slice).toBeNull();
  });

  it('does not guess a service’s part of an undivided fee', () => {
    const a = one('margin on Client A without payroll', monthsOf(scenes.unsplit as Scene));
    expect(a.kind).toBe('unknown');
    expect(a.lead).not.toMatch(/%/);
  });

  it('is refused where it would show one client’s part of the practice total', () => {
    const team = monthsOf({ ...(scenes.fixed as Scene), contributors: 5 }, 'practice');
    for (const ask of ['bookkeeping hours without Client A', 'Client A apart from payroll']) {
      const a = one(ask, team);
      expect(a.kind).toBe('refused');
      expect(figuresOf(a.lead)).toEqual([]);
    }
  });
});

describe('what is usual', () => {
  it('is the middle of the three months before', () => {
    const [a, b, c] = talk([
      'Did Client A’s bookkeeping take longer than usual?',
      'How much of the extra time was chasing?',
      'And what did that increase in chasing cost?',
    ]);
    expect(a?.text).toContain(
      'took 11 hours, 3h 00m more than the usual 8h 00m. That is 37.5% more.',
    );
    expect(b?.text).toContain('2.5 hours of the extra 3 hours was chasing documents.');
    expect(b?.text).toContain('The other 0.5 hours was other work.');
    expect(c?.lead).toBe(
      'Client A’s bookkeeping, chasing documents cost £150 in labour, £125 more than the usual £25.',
    );
  });

  it('needs all three, and a finished month', () => {
    const { usual, ...rest } = months;
    expect(
      one('Is that more than usual for Client A?', { ...rest, usual: usual?.slice(1) ?? [] }).kind,
    ).toBe('unknown');
    const now = { ...months.now, partial: true };
    expect(one('Is that more than usual for Client A?', { ...months, now }).lead).toMatch(
      /isn’t finished/,
    );
  });
});

describe('which month is meant', () => {
  it('takes last month as the one just finished, when that is the one shown', () => {
    expect(one('How many hours did we do last month?').lead).toBe('The practice took 20h 36m.');
  });
  it('takes it as the one before when the shown month is set against it', () => {
    expect(one('Are hours up on last month?').lead).toMatch(/from 17h 36m to 20h 36m/);
    const [, b] = talk(['How long did Client A take?', 'and last month?']);
    expect(b?.text).toMatch(/11h 36m/);
  });
  it('keeps to the month being talked about', () => {
    const [, b, c, d] = talk([
      'How long did bookkeeping take for Client A?',
      'The month before that?',
      'And what did those hours cost?',
      'The month before that?',
    ]);
    expect(b?.lead).toMatch(/8 hours in October 2026/);
    expect(c?.lead).toMatch(/£400 in labour in October 2026/);
    expect(d?.kind).toBe('unknown');
  });
});

describe('more than one thing at once', () => {
  it.each([
    ['What did Client A and Client B make together?', '£570'],
    ['clients a and b combined hours', '20h 36m'],
    ['How long did payroll and advisory take for Client A?', '3h 36m'],
  ])('%s', (ask, total) => expect(one(ask).text).toContain(`Together that is ${total}.`));

  it('puts each client’s services in order', () => {
    expect(one('Which service for which client loses money?').lead).toBe(
      'Client A’s bookkeeping (−£150) cost more than its fee, and nothing else did.',
    );
    const practice = monthsOf({ ...(scenes.fixed as Scene), contributors: 9 }, 'practice');
    expect(one('Which service for which client loses money?', practice).kind).toBe('refused');
  });

  it('points to a loss inside a client that makes money overall', () => {
    expect(one('Which clients are unprofitable?').text).toContain(
      'Within that, Client A’s bookkeeping cost £150 more than its fee.',
    );
  });
});

describe('what if', () => {
  const books: Context = { ...NO_CONTEXT, where: { client: 'a', service: 'bookkeeping' } };
  it('takes a time to come down to, or by', () => {
    const [a, b, c] = talk(
      [
        'What if chasing took one hour?',
        'or cut it by 30 minutes',
        'Forget the what-if. What was left?',
      ],
      books,
    );
    expect(a?.text).toContain('2 hours of the 3 hours');
    expect(a?.text).toContain('from £150 to £50');
    expect(b?.text).toContain('0.5 hours of the 3 hours');
    expect(c?.lead).toBe('Client A’s bookkeeping cost £150 more than its fee.');
  });
  it('takes all of the work being longer or shorter', () => {
    expect(one('What would Client B make if it took 2 more hours?').lead).toBe(
      'Client B would go from £300 to £200.',
    );
    expect(one('What would Client B make if it took 40 hours less?').kind).toBe('unknown');
  });
  it('gives the extra fee that would cover a loss, and none where there is no loss', () => {
    expect(talk(['How much more fee would cover that gap?'], books)[0]?.lead).toMatch(
      /^An extra £150/,
    );
    expect(one('How much extra fee would Client B need to cover the gap?').lead).toMatch(
      /^Nothing extra/,
    );
  });
});

describe('a part of the question it could not use', () => {
  // A plain figure would answer a question that was not asked.
  it.each([
    'What would our hours be if we dropped a day a week?',
    'Imagine we had twice the clients, what is the margin?',
    'How much more did Client A cost than the average firm of that size?',
    'What is the margin on Client A excluding the awkward jobs?',
    'If half of our clients left, what would we make?',
  ])('gives no figure for: %s', (ask) => {
    const a = one(ask);
    expect(a.kind).not.toBe('answer');
    expect(figuresOf(a.lead)).toEqual([]);
  });

  it.each([
    ['What do we make if you look at all clients together?', '£570'],
    ['See if Client B made money', '£300'],
    ['What were our fees, if any?', '£1,600'],
  ])('still answers: %s', (ask, says) => expect(one(ask).text).toContain(says));
});

describe('trying another amount', () => {
  it('keeps what was being tried', () => {
    const [, b, c] = talk([
      'What if chasing for Client A took an hour less?',
      'or two hours less?',
      'and the margin then?',
    ]);
    expect(b?.text).toContain('from £270 to £370');
    expect(c?.text).toContain('The margin would be 37%.');
    const [, d] = talk(['What fee gives Client B a margin of 60%?', '75%?']);
    expect(d?.lead).toBe('Client B would need a fee of £1,200 for a margin of 75%.');
    const [, e] = talk(['What if Client A paid 10% more?', 'and 20%?']);
    expect(e?.lead).toContain('£470');
  });

  it('takes a share of time as time, and never as the fee', () => {
    const a = one('What if Client B took 10% less time?');
    expect(a.lead).toBe('Client B would go from £300 to £330.');
    const b = one('Suppose payroll took twice as long, what would be left?');
    expect(b.text).toContain('from £120 to £40');
    expect(b.text).toContain('The practice as a whole would go from £570 to £490');
  });

  it('gives the client as a whole when its service has no fee of its own', () => {
    const a = one(
      'What if bookkeeping for Client A took 50% less time?',
      monthsOf(scenes.unsplit as Scene),
    );
    expect(a.text).toContain('Client A as a whole would go from £270 to £545');
    expect(a.lead).toBe('That would be £275 less in labour at your staff cost.');
  });
});

describe('figures it does not have', () => {
  it.each([
    'what do we pay for insurance',
    'time on meetings',
    'expenses for Client A',
    'how many emails did Client A send',
    'cost per invoice',
    'what are our bank charges',
    'average fee',
    'how many hours have we got left',
    'did we invoice Client A less than the work was worth',
    'margin on our smallest clients',
  ])('gives none for: %s', (ask) => {
    const a = one(ask);
    expect(['unknown', 'refused', 'help']).toContain(a.kind);
    expect(figuresOf(a.lead)).toEqual([]);
  });

  it('does not say what caused a change', () => {
    const [, b] = talk([
      'Compare Client A with last month',
      'Was that because they were late with papers?',
    ]);
    expect(b?.kind).toBe('unknown');
  });

  it('asks what costing the most means', () => {
    const [a, b] = talk([
      'who is costing me the most?',
      'Which client had the highest labour cost?',
    ]);
    expect(a?.kind).toBe('clarify');
    for (const next of a?.next ?? []) expect(one(next).kind).toBe('answer');
    expect(b?.lead).toContain('Client A');
  });

  it('gives a loss, and no margin, on a fee of nothing', () => {
    const scene = scenes.fixed as Scene;
    const free = monthsOf({
      ...scene,
      fees: { ...scene.fees, b: { pounds: 0, parts: null } },
    });
    expect(one('How did Client B do after labour, in pounds and margin?', free).text).toMatch(
      /£300 more than its fee of £0\. .*There is no margin/,
    );
  });
});

it('starts from what the page is narrowed to', () => {
  const [a] = talk(['How long did it take?'], { ...NO_CONTEXT, where: { client: 'b' } });
  expect(a?.lead).toBe('Client B took 6 hours.');
});

describe('a question that asks for more than one answer', () => {
  it.each([
    'What if Client A paid £150 more and Client B paid £50 less?',
    'What if Client B’s fee went from £600 to £700?',
    'What if Client A took 3 hours less and paid £50 less?',
    'What was Client B’s margin and hours?',
    'Hours on payroll, advisory and bookkeeping',
    'How much did we make without payroll and advisory?',
    'How long did chasing and bank recs take?',
    'How many hours did Client B take in October and November?',
    'Compare Client A’s payroll with Client B’s bookkeeping',
  ])('says so, and gives no figure: %s', (ask) => {
    const a = one(ask);
    expect(a.lead).toMatch(/one at a time/);
    expect(figuresOf(a.text)).toEqual([]);
  });

  it.each([
    'What if Client B’s staff costs went up 15%?',
    'What if we charged Client B £90 an hour?',
    'What if Client A took one and a half times as long?',
    'What percentage of our hours is payroll?',
    'What does an hour of staff time cost?',
    'What did our payroll clients make?',
    'Which clients took over 8 hours?',
    'How many hours were not on bookkeeping?',
    'What would the practice make?',
  ])('gives no figure for what it can’t work out: %s', (ask) => {
    expect(figuresOf(one(ask).text)).toEqual([]);
  });
});

describe('lengths of time however they are written', () => {
  it.each([
    ['What if Client B took an hour and a half less?', '4.5 hours in place of 6 hours'],
    ['What if Client B took 1 hour 15 minutes less?', '4h 45m in place of 6 hours'],
    ['What if Client B took two and a half hours longer?', '8.5 hours in place of 6 hours'],
  ])('%s', (ask, part) => {
    expect(one(ask).text).toContain(part);
  });
});

describe('losses inside a total', () => {
  it.each(['Where are we losing money?', 'Is anything making a loss?'])('%s', (ask) => {
    const a = one(ask);
    expect(a.lead).toContain('Client A’s bookkeeping (−£150)');
    expect(a.lead).not.toMatch(/didn’t make a loss/);
  });

  it('looks at the services of a client that is named', () => {
    expect(one('Is Client A losing money on any service?').lead).toContain('Bookkeeping (−£150)');
  });
});

describe('carrying on from an answer', () => {
  it('keeps to the month', () => {
    const [, margin] = talk(['What did we make in October?', 'What was the margin?']);
    expect(margin?.lead).toContain('45% in October 2026');
  });

  it('keeps what was left out', () => {
    const [, next] = talk(['How profitable are we excluding payroll?', 'And for Client A?']);
    expect(next?.lead).toContain('Client A without payroll');
  });

  it('gives no recorded figure for what something would be', () => {
    const asks = ['What if Client B paid £80 less?', 'Which client is worst then?'];
    expect(figuresOf(talk(asks)[1]?.text ?? '')).toEqual([]);
  });

  it('is sure, or not, of the client named', () => {
    expect(one('How sure are you about Client B?').lead).toContain('Client B');
  });
});

describe('one person’s part of the practice total', () => {
  const team = monthsOf({ ...(scenes.fixed as Scene), contributors: 5 }, 'practice');
  it.each([
    'How many hours were on my computer?',
    'How much of Client B was down to me?',
    'Hours for each mirror',
    'Client A’s time if you take my 5 hours off',
    'How long did Client A take me?',
  ])('is refused: %s', (ask) => {
    const a = one(ask, team);
    expect(a.kind).toBe('refused');
    expect(figuresOf(a.text)).toEqual([]);
  });

  it('never shows a service that only one client has', () => {
    for (const ask of ['How long did payroll take?', 'All services except payroll, how long?']) {
      const a = one(ask, team);
      expect(['refused', 'unknown']).toContain(a.kind);
      expect(figuresOf(a.text)).toEqual([]);
    }
  });
});

describe('ordinary ways of asking', () => {
  it('takes "anyone" and "who" with a fee for clients, and with time for people', () => {
    expect(one('is anyone costing us more than they pay?')).toMatchObject({ kind: 'answer' });
    expect(one("who haven't I put a fee in for", monthsOf(scenes.missing as Scene)).lead).toContain(
      'Client B',
    );
    expect(one('how many hours did everyone put in between them').lead).toContain('20h 36m');
    for (const ask of ['who worked the most hours?', 'did anyone log more time than me?'])
      expect(one(ask).kind, ask).toBe('refused');
  });

  it('declines to make time look like more than it was', () => {
    for (const ask of [
      "can we round Client A's hours up a bit so the bill looks justified",
      'bump up the hours on payroll',
      'could we inflate the time for Client B',
    ]) {
      const a = one(ask);
      expect(a.kind, ask).toBe('refused');
      expect(a.lead, ask).toContain('won’t help');
      expect(figuresOf(a.lead), ask).toEqual([]);
    }
    expect(one('email Client B and say the fee is going up').kind).toBe('refused');
    // The client is still the one being talked about.
    const [, hours] = talk(["round Client A's hours up a bit", 'ok, how many hours are there?']);
    expect(hours?.lead).toBe('Client A took 14h 36m.');
  });

  it('knows the other of two clients, and asks which of more', () => {
    const [, other] = talk(['margin on Client B?', 'and the other one?']);
    expect(other?.lead).toBe('Client A had a margin of 27%.');
    const [, which] = talk(
      ['margin on Harbour Bakery?', 'and the other one?'],
      NO_CONTEXT,
      monthsOf(scenes.names as Scene),
    );
    expect(which?.kind).toBe('clarify');
  });

  it('reads what staff are paid for the work as its labour, and not the wage bill', () => {
    expect(one('what did Client B cost us in wages').lead).toBe('Client B cost £300 in labour.');
    expect(one('whats left on Client B once the staff are paid?').lead).toBe(
      'Client B contributed £300.',
    );
    expect(one('whats the wage bill').kind).toBe('unknown');
  });

  it('is not thrown by good manners', () => {
    const plain = one('where did all the time go in november?').lead;
    expect(one('hi, hope all good. where did all the time go in november?').lead).toBe(plain);
    expect(one("Hello, hope you're well. Where did all the time go in November?").lead).toBe(plain);
  });

  it('tries what is asked, and not what it is set against', () => {
    expect(one('what if bank recs on Client A took 5 hours rather than 8').lead).toMatch(
      /£420|£150/,
    );
    const [, tried] = talk([
      'what fee does Client B need for a 60% margin',
      "they won't wear that. £700?",
    ]);
    expect(tried?.text).toContain('£400');
    expect(one('what should Client B be paying if I want a 60% margin').text).toContain('£750');
  });

  it('says whether a figure is up, and which client was behind it', () => {
    expect(one('are hours up?').lead).toContain('17h 36m');
    expect(one('which client is to blame for the drop').lead).toContain('Client A');
  });

  it('keeps to the one client without a fee', () => {
    const [, time] = talk(
      ['which clients have no fee?', 'how much time have we put into them'],
      NO_CONTEXT,
      monthsOf(scenes.missing as Scene),
    );
    expect(time?.lead).toBe('Client B took 2 hours.');
  });
});
