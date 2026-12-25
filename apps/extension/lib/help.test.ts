import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { NO_CONTEXT, type Operation } from './ask.ts';
import { HELP_WORDS, helpAnswer, helpAsked, helpFor, helpMeant, helpNear } from './help.ts';
import { monthsOf, type Scene } from './made-up.ts';
import { questionFile, withoutNames } from './question-file.ts';
import FILE from './reader-weights.json' with { type: 'json' };
import { readTwice, readyWeights } from './second-reader.ts';
import { understood } from './understood.ts';

const months = monthsOf(SCENES.fixed as unknown as Scene, 'device');
const month = months.now;
const ready = readyWeights(FILE);
const a = [...month.names.values()].find((c) => (c.label ?? c.name) === 'Client A')
  ?.orgKey as string;

describe('questions about Mirror itself', () => {
  it.each([
    ['what does margin mean on here', 'margin'],
    ['whats contribution mean', 'contribution'],
    ['how do I add a fee', 'add-fee'],
    ['where do I type a fee in?', 'add-fee'],
    ['does it count phone calls', 'calls'],
    ['does the timer keep going when my laptop is closed', 'time-counts'],
    ['is there VAT in the fees', null],
    ['do the fees include VAT?', 'vat'],
    ['can my boss see my time', 'who-sees'],
    ['is my data sent anywhere', 'sent'],
    ['do you take screenshots', 'screens'],
    ['how do i delete my data', 'delete'],
    ['What happens if I uninstall?', 'delete'],
    ['how do I bring in my clients from Senta?', 'import'],
    ['is mirror free', 'mirror-cost'],
    ['it’s not working', 'broken'],
    ['I need help setting this up', 'support'],
    ['what can you do', 'can-ask'],
    ['are you a real person', 'model'],
    ['how did you get that', 'time-counts'],
    ['how is that calculated', 'time-counts'],
    ['where did that come from', 'time-counts'],
    ['whats that based on', 'time-counts'],
    ['whats a margin when its at home', 'margin'],
    ['what do you mean by contribution', 'contribution'],
    ['explain margin please', 'margin'],
    ['what does profit mean here', 'contribution'],
    ['whats this contribution thing then', 'contribution'],
    ['how do you work out the profit', 'contribution'],
    ['how are staff costs worked out', 'labour'],
    ['where do I set staff costs', 'staff-cost'],
    ['is the fee before or after VAT', 'vat'],
    ['are the prices ex VAT', 'vat'],
    ['how do I add a new client', 'import'],
    ['can I bring in clients from a spreadsheet', 'import'],
    ['how do I change the client’s name', 'name-client'],
    ['why do my clients just show numbers', 'name-client'],
    ['how do I move time to another client', 'fix-time'],
    ['can I save this as a PDF', 'export'],
    ['is there a report for the month', 'export'],
    ['does it count work in desktop Excel', 'calls'],
    ['are phone calls included', 'calls'],
    ['what happens if I close my laptop', 'time-counts'],
    ['what happens when I walk away', 'time-counts'],
    ['does it stop when I go for lunch', 'time-counts'],
    ['what counts as chasing', 'chasing'],
    ['is it a calendar month', 'months'],
    ['how do you know which client it is', 'which-client'],
    ['what software do you support', 'apps'],
    ['does it work with Dext', 'apps'],
    ['What data does it collect?', 'screens'],
    ['does it read my emails', 'screens'],
    ['do you sell my data', 'sent'],
    ['where is my data stored', 'sent'],
    ['does anything leave my computer', 'sent'],
    ['can you see my figures', 'who-sees'],
    ['Mirror has stopped counting', 'broken'],
    ['nothing is loading', 'broken'],
    ['the page keeps crashing', 'broken'],
    ['how do I share this with a friend', 'recommend'],
  ])('%s', (q, id) => {
    expect(helpAsked(q)?.id ?? null).toBe(id);
  });

  it.each([
    'what does reveal do',
    'tell me about reveal',
    'can I book a call',
    'I’d like a demo of Reveal',
    'can someone call me',
    'how much does reveal cost',
    'Could Reveal do the chasing?',
    'can I speak to someone at reveal',
  ])('leads to a call: %s', (q) => {
    const help = helpAsked(q);
    const go = help?.go ?? [];
    expect(go.some((g) => 'href' in g && g.href.startsWith('https://cal.com/'))).toBe(true);
    expect(go.some((g) => 'talk' in g)).toBe(true);
  });

  it.each([
    'What is Client A’s margin?',
    'whats the profit on ~',
    'what is the margin',
    'which clients took the most time',
    'does this reveal the worst clients',
    'how much time went on VAT',
    'book a call with them for monday',
    'What if ~ paid £500?',
    'what should I do about it',
    'how do we stop it',
    'What is the profit here?',
    'What’s the margin here?',
    'what is the cost then',
    'explain the margin',
    'whats the profit exactly',
    'Is there a report of the least profitable clients?',
    'can I get a report on ~',
    'Is it VAT that takes the most time?',
    'does it include VAT returns',
    'how long did the accounts take excluding VAT',
    'What happens if we leave the fee as it is?',
    'what happens if we leave it',
    'if we keep the fee where does it break even',
    'How do we get the profit up?',
    'how do we get labour costs down',
    'How can we get clients to pay more?',
    'can I get the hours for each client',
    'can I get the clients that lose money',
    'can I name the clients that lose money',
    'Can we put ~ fee up by 10%?',
    'can we put the fee up',
    'can we add up the hours',
    'can we fix the time we waste on ~',
    'how can we save this client',
    'can we include software costs',
    'why are the numbers so bad for this client',
    'how do you know which client is losing money',
    'how much time was there this calendar month',
    'what did we spend on payroll month by month',
    'what is the time spent chasing',
    'do we know how much time went on calls',
    'can you see what meetings cost us',
    'how does the time measure up against last month',
    'is normal higher than this month',
    'how are the numbers',
    'how did they do',
    'how did it do',
    'did it take longer because of emails',
    'what do you see in these figures',
    'can you look at this client',
    'if I put them up to £500 where does it leave my profit',
    'is this a big share of my time',
    'what does this reveal about the cost',
    'can you get the hours on invoices for me',
    'the time of this work, in total',
    'did they work on ~ or just leave it open all afternoon',
    'I need help with this client',
    'how do we share this between services',
    'how much did we spend on the support team',
    'what is the difference in profit and margin between ~ and last month',
    'what are staff costs',
    'what are labour costs',
    'what is chasing documents time',
    'is there a report by client',
  ])('leaves the figures alone: %s', (q) => {
    expect(helpAsked(q)).toBeNull();
  });

  it('says what is true of what is read, sent, counted and kept', () => {
    const said = (q: string) => {
      const help = helpAsked(q);
      return [help?.lead, ...(help?.support ?? [])].join(' ');
    };
    // Smart mode reads some headings and labels, so neither of these is a plain no.
    for (const q of ['What data does it collect?', 'Does it read my screen or what I type?']) {
      expect(said(q)).toMatch(/reads headings, menus and button labels/);
      expect(said(q)).toMatch(/turn it off in Settings, under Recognising pages/);
    }
    expect(said('How do I name a client?')).not.toMatch(/never reads/);
    expect(said('is my data sent anywhere')).toMatch(/Sodium or Senta/);
    // The same exceptions wherever someone asks what an owner sees.
    for (const q of ['can my boss see my time', 'How do I add my team?'])
      expect(said(q)).toMatch(
        /each client and activity.*practice of two.*only that person works on.*only that person added to/,
      );
    expect(said('What happens if I uninstall?')).toMatch(
      /practice total stays.*close it in Settings/,
    );
    for (const q of ['Does it count work in desktop Excel?', 'How does Mirror count time?'])
      expect(said(q)).toMatch(/keeps counting while you work in another program beside/);
  });

  it('answers thanks and greetings as such', () => {
    expect(helpAsked('ta, that’s useful')?.lead ?? helpAsked('thanks')?.lead).toBe(
      'You’re welcome.',
    );
    expect(helpAsked('hiya')?.lead).toMatch(/^Hello/);
    expect(helpAsked('thanks, and Client A?')).toBeNull();
  });

  it('says how the last figure was worked out', () => {
    const after = (measure: 'margin' | 'labour') => ({
      ...NO_CONTEXT,
      operation: { op: 'figure', measure, where: {}, period: 'now' } as Operation,
    });
    expect(helpAsked('how is that worked out', after('margin'))?.id).toBe('margin');
    expect(helpAsked('how did you get to that', after('labour'))?.id).toBe('labour');
  });

  it('has every answer it leads to, and is found by its own question', () => {
    for (const { help } of HELP_WORDS) {
      expect(helpAsked(help.ask)?.id).toBe(help.id);
      for (const id of help.next ?? []) expect(helpFor(id), `${help.id} to ${id}`).not.toBeNull();
      expect(helpAnswer(help).lead.length).toBeGreaterThan(10);
      for (const g of help.go ?? [])
        if ('talk' in g) expect(g.talk.source).toMatch(/^[a-z0-9-]{1,40}$/);
    }
  });

  it('offers what is near when nothing names it', () => {
    expect(helpNear('timesheet entries edited after')[0]?.help.id).toBe('fix-time');
    const q = 'cost per hr - from where';
    const used = readTwice(q, NO_CONTEXT, month, 0, ready);
    const got = helpMeant(q, used, NO_CONTEXT, month, 0, ready);
    if (got && 'offer' in got) expect(got.offer.length).toBeLessThanOrEqual(3);
  });
});

describe('saying what was understood', () => {
  const figure = (over: object = {}): Operation =>
    ({
      op: 'figure',
      measure: 'contribution',
      where: { client: a },
      period: 'now',
      ...over,
    }) as Operation;

  it('offers all clients, another measure and the month before', () => {
    const got = understood('client a then?', figure(), NO_CONTEXT, months);
    expect(got?.text).toBe('How much did Client A make after labour?');
    expect(got?.changes.map((c) => c.text)).toEqual(
      ['The whole practice', 'Time', months.before?.title]
        .filter(Boolean)
        .map((t) => (t === 'The whole practice' ? 'All clients' : t)),
    );
    expect(got?.changes[0]?.operation).toMatchObject({ where: {}, measure: 'contribution' });
  });

  it('offers the client being talked about when a follow-up was read as everything', () => {
    const before = { ...NO_CONTEXT, where: { client: a } };
    const got = understood('and the time', figure({ where: {}, measure: 'hours' }), before, months);
    expect(got?.changes[0]).toMatchObject({
      text: 'Client A',
      operation: { where: { client: a } },
    });
  });

  it('drops what the question took for granted, and never offers more than three', () => {
    const got = understood('x', figure({ premise: 'loss' }), NO_CONTEXT, months);
    for (const c of got?.changes ?? []) expect(c.operation).not.toHaveProperty('premise');
    expect(got?.changes.length).toBeLessThanOrEqual(3);
  });

  it('says nothing of a question that was not followed', () => {
    expect(understood('eh', { op: 'unclear' }, NO_CONTEXT, months)).toBeNull();
  });
});

it('takes names, money and addresses out of a question', () => {
  expect(withoutNames('set Client A to £450 and mail jo@smith.co.uk on 07700 900123', month)).toBe(
    'set [client] to [amount] and mail [email] on [number]',
  );
  expect(withoutNames('rename Client A to Smith & Co', month)).toBe('rename [client] to [name]');
  const file = questionFile(
    [
      {
        question: 'Client A margin',
        operation: { op: 'figure', measure: 'margin', where: { client: a }, period: 'now' },
        typed: true,
        came: 'answered',
      },
    ],
    month,
  );
  expect(file).toContain('[client] margin');
  expect(file).toContain('measure margin, period now, about one client');
  expect(file).not.toContain('Client A');
});
