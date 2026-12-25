import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import type { Operation } from './ask.ts';
import { monthsOf, type Scene } from './made-up.ts';
import { letterOf, questionFile, withoutNames } from './question-file.ts';

const fixed = monthsOf(SCENES.fixed as unknown as Scene, 'device').now;
/** A month of clients with these names, numbered from 001. */
const named = (...labels: (string | null)[]) => ({
  ...fixed,
  names: new Map(
    labels.map((label, i) => [
      `k${i}`,
      { orgKey: `k${i}`, label, name: `Client ${String(i + 1).padStart(3, '0')}` },
    ]),
  ),
});
const month = named(
  'Harbour Bakery',
  'Harbour Lettings',
  'Northgate Dental',
  null,
  'Smith & Co Ltd',
  'Café Noir',
  'Okafor Whitlock Trading Partners Holdings',
  'Best Price Ltd',
);

describe('client names', () => {
  it.each([
    [
      'How do Harbour Bakery and Northgate Dental compare?',
      'How do [client] and [client] compare?',
    ],
    [
      'Harbour Bakery, Harbour Lettings and Northgate Dental hours',
      '[client], [client] and [client] hours',
    ],
    ['Harbour Bakery vs Harbour Bakery last month', '[client] vs [client] last month'],
    ['compare harbour bakery with client 004', 'compare [client] with [client]'],
    ['Client 004 and Client 007', '[client] and [client]'],
    ['Client 999 margin', '[client] margin'],
    ['004 and northgate', '[client] and [client]'],
    // Short forms, one word of the name, and a letter wrong.
    ['is smith’s fee more than northgate’s', 'is [client] fee more than [client]'],
    ['Smith and Co or the dental one', '[client] or the [client] one'],
    ['nothgate and Bakery', '[client] and [client]'],
    ['lettings, bakery, dental', '[client], [client], [client]'],
    ['cafe noir against CAFÉ NOIR', '[client] against [client]'],
    ['harbourbakery hours', '[client] hours'],
    // One word of a long name does not say who is meant, but is still a name.
    ['time on Whitlock', 'time on [client]'],
    ['Whitlock Trading Partners and Harbour', '[client] and [client]'],
    // A name made of ordinary words.
    ['how did Best Price do against Harbour Bakery', 'how did [client] do against [client]'],
    ['mail jo@harbour.co.uk about Harbour', 'mail [email] about [client]'],
  ])('%s', (question, out) => {
    expect(withoutNames(question, month)).toBe(out);
  });

  it('leaves no word of a name, whichever way several are put together', () => {
    const said = [
      'Harbour Bakery',
      'harbour lettings',
      "NORTHGATE's",
      'Smith & Co Ltd',
      'whitlock',
    ];
    for (const a of said)
      for (const b of said)
        for (const c of said)
          for (const q of [
            `${a}, ${b} and ${c} fees`,
            `is ${a} more than ${b} or ${c}?`,
            `${a} ${b} ${c}`,
          ])
            expect(withoutNames(q, month), q).not.toMatch(
              /harbour|bakery|lettings|northgate|smith|whitlock/i,
            );
  });

  it('takes out letters used for clients', () => {
    const lettered = named('Client A', 'Client B', 'Client C');
    expect(withoutNames('How do clients A and B compare?', lettered)).toBe(
      'How do [client] and [client] compare?',
    );
    expect(withoutNames('Client A, Client B and Client C', lettered)).toBe(
      '[client], [client] and [client]',
    );
  });

  it.each([
    ['rename Client 004 to Alder Joinery', 'rename [client] to [name]'],
    ['rename Old Bakehouse to Alder Joinery', 'rename [client] to [name]'],
    ['call client 004 as Alder Joinery', 'call [client] as [name]'],
    ['client 004 is called Alder Joinery', '[client] is called [name]'],
  ])('takes out a new name: %s', (question, out) => {
    expect(withoutNames(question, month)).toBe(out);
  });

  it('leaves no name in a question Mirror offered', () => {
    const operation = {
      op: 'both',
      measure: 'contribution',
      of: [{ client: 'k0' }, { client: 'k2' }],
      period: 'now',
    } as unknown as Operation;
    const file = questionFile(
      [
        {
          question: 'How do Harbour Bakery and Northgate Dental compare?',
          operation,
          typed: false,
          came: 'answered',
        },
      ],
      month,
    );
    expect(file).not.toMatch(/harbour|bakery|northgate|dental/i);
  });

  it.each([
    'does kingstonjoinery.co.uk pay enough',
    'time on www.brightspark.com',
    'kingstonjoinery hours',
    'RS Patel fee',
    'JP Morgan margin',
  ])('takes out a name run together, and a website: %s', (q) => {
    const some = named(
      'Kingston Joinery Services Ltd',
      'Bright Spark Electrical',
      'R S Patel & Sons',
      'J.P. Morgan',
    );
    expect(withoutNames(q, some)).not.toMatch(/kingston|joinery|spark|\brs\b|patel|\bjp\b|morgan/i);
  });

  it('takes out a name a client had when the question was asked', () => {
    const asked = {
      question: 'How much time went on Oldbury Joinery?',
      operation: { op: 'unknown' } as unknown as Operation,
      typed: true,
      came: 'missed' as const,
    };
    expect(questionFile([asked], month, ['Oldbury Joinery Ltd'])).not.toMatch(/oldbury|joinery/i);
  });

  it('can be put in an email for the person to send, unless it is too long for one', () => {
    const text = '1. how long did [client] take\n   Typed. Result: not followed.';
    const url = new URL(letterOf(text) as string);
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe('hello@revealos.com');
    expect(url.searchParams.get('subject')).toBe('Questions for Mirror');
    expect(url.searchParams.get('body')?.replace(/\r/g, '')).toBe(text);
    expect(letterOf('a & b = c?') as string).toContain('body=a%20%26%20b%20%3D%20c%3F');
    expect(letterOf(' \n ')).toBeNull();
    expect(letterOf('how long did it take '.repeat(100))).toBeNull();
  });
});

describe('a client’s name with an s and no apostrophe', () => {
  const short = named("O'Brien & Sons", 'A1 Taxis', 'Cost Ltd');
  it.each([
    ['obriens fee', '[client] fee'],
    ['what is OBriens fee', 'what is [client] fee'],
    ["o'briens fee", '[client] fee'],
    ['what is a1s fee', 'what is [client] fee'],
    ['what are the costs', 'what are the costs'],
  ])('is taken out: %s', (typed, kept) => expect(withoutNames(typed, short)).toBe(kept));
});

describe('money', () => {
  it.each([
    'what if they paid 450 month',
    'charge 1200 year',
    'charge 1200 yr',
    'charged at 90 hr',
    'put them up to four fifty',
    'one twenty five a month',
  ])('takes out an amount said in short: %s', (q) => {
    expect(withoutNames(q, month)).toContain('[amount]');
    expect(withoutNames(q, month)).not.toMatch(/\d|fifty|twenty/);
  });

  it.each([
    ['what if Harbour Bakery paid 500 pounds', 'what if [client] paid [amount]'],
    ['set Harbour Bakery fee to 450', 'set [client] fee to [amount]'],
    ['what if they paid £1,250.50?', 'what if they paid [amount]?'],
    ['£ 1.2k or 1.5k or $90', '[amount] or [amount] or [amount]'],
    ['500 quid, 500quid or GBP 500', '[amount], [amount] or [amount]'],
    ['charge them five hundred pounds', 'charge them [amount]'],
    ['charge two hundred and fifty a month', 'charge [amount] a month'],
    ['a grand a month', '[amount] a month'],
    ['2 grand', '[amount]'],
    ['put the price up from 400 to 1 250', 'put the price up from [amount] to [amount]'],
    ['fee of 400-450', 'fee of [amount] - [amount]'],
    ['450pcm', '[amount]'],
    ['and 660?', 'and [amount]?'],
    ['staff cost is 22 an hour', 'staff cost is [amount] an hour'],
    ['put it to 450 may be too much', 'put it to [amount] may be too much'],
    ['what if the fee was 2000', 'what if the fee was [amount]'],
  ])('%s', (question, out) => {
    expect(withoutNames(question, month)).toBe(out);
  });

  it.each([
    'put the fee up by 10%',
    'put the fee up by 10 per cent',
    'what if it took 12 hours less',
    'the top 5 clients',
    'what was the fee in November 2025?',
    'the last 3 months',
    'how did nov 2025 compare',
    'time on 3 November',
    'add a call at 2pm for 30 minutes',
    'which one costs the most?',
    'did they pay in the 1st week?',
    'which of the two costs more',
  ])('leaves other numbers: %s', (question) => {
    expect(withoutNames(question, month)).toBe(question);
  });
});

it.each([
  ['ring 07700 900123', 'ring [number]'],
  ['ring +44 (0)20 7946 0000', 'ring [number]'],
  ['their UTR is 1234567890', 'their UTR is [number]'],
  ['VAT number GB123456789', 'VAT number [number]'],
  ['mail jo@smith.co.uk, please', 'mail [email], please'],
])('long numbers and addresses: %s', (question, out) => {
  expect(withoutNames(question, month)).toBe(out);
});
