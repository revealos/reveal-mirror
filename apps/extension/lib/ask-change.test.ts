import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { NO_CONTEXT } from './ask.ts';
import { asksAfterChange, changeAnswer } from './ask-change.ts';
import type { Measurement } from './impact.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';

const HOUR = 3_600_000;
const months = monthsOf((SCENES as unknown as Record<string, Scene>).fixed as Scene);
const measured = (decision: string): Measurement => ({
  action: {
    id: decision,
    client: '',
    decision,
    owner: '',
    due: '',
    status: 'open',
    created: 1,
    measure: {
      v: 1,
      change: 'request_cadence',
      startedOn: '2026-08-01',
      clients: 'all',
      target: { metric: 'chasing_share' },
      months: 1,
      reviewOn: '2026-10-02',
      created: 1,
      baseline: { at: 1, registry: 1, rules: 1, months: [] },
    },
  },
  result: {
    verdict: 'improved',
    unit: 'ms',
    before: 8 * HOUR,
    after: 6 * HOUR,
    change: -2 * HOUR,
    relative: -25,
    rate: null,
    parts: [],
    whole: null,
    visits: null,
    unknown: null,
    months: { before: ['2026-07'], left: ['2026-08'], after: ['2026-09'] },
    clients: 6,
    inScope: 6,
    stops: [],
    caveats: [],
    agreed: true,
  },
  kept: false,
  first: null,
});
const weekly = measured('Send weekly requests');
const bills = measured('Ask for bills every month');
const payroll = measured('Move payroll to BrightPay');

describe('questions about a change', () => {
  it.each([
    'What changed after we switched to weekly requests?',
    'Did the weekly requests work?',
    'How have the weekly requests worked out?',
    'Did weekly requests help',
    'What was the effect of weekly requests?',
  ])('gives the measured result: %s', (text) => {
    expect(changeAnswer(text, [bills, weekly])).toMatchObject({
      kind: 'answer',
      lead: '2h 00m less, 25% lower: 8h 00m a month before and 6h 00m after.',
    });
  });

  it('says so when nothing like it is being measured', () => {
    for (const text of [
      'What changed after we switched to weekly requests?',
      'Has there been any difference since we moved to weekly requests?',
      'What happened when we stopped sending letters?',
    ])
      expect(changeAnswer(text, [])).toMatchObject({
        kind: 'unknown',
        lead: 'Mirror is not measuring a change like that.',
      });
  });

  it.each([
    'Which clients have we worked on this month?',
    'Did the payroll work take longer than last month?',
    'did the payroll work take longer after we lost a client',
    'How much time did we spend on payroll work?',
  ])('leaves an ordinary question alone: %s', (text) => {
    expect(asksAfterChange(text)).toBe(false);
    expect(changeAnswer(text, [bills, payroll])).toBeNull();
  });

  it('leaves a question about time since something to the figures', () => {
    const text = 'How much time has gone on Acme since we started?';
    expect(changeAnswer(text, [])).toBeNull();
    expect(changeAnswer(text, [bills, payroll])).toBeNull();
    // Words for lengths of time do not say which change is meant.
    expect(changeAnswer('How long was every month after we started?', [bills])).toBeNull();
  });

  it('comes after a refusal, and after a figure asked for', () => {
    const read = (text: string) => interpret(text, NO_CONTEXT, months.now);
    const after = (text: string) => changeAnswer(text, [weekly], read(text));
    for (const text of [
      'Who was slowest after we switched to weekly requests?',
      'What is left of the fee for Client A once we took off requests and labour?',
    ])
      expect(after(text), text).toBeNull();
    expect(after('What changed after we switched to weekly requests?')).toMatchObject({
      kind: 'answer',
    });
  });
});

describe('with the clients and figures at hand', () => {
  const at = { months, key: (client: string) => `xero.${client}` };
  const said = (text: string, ...of: Measurement[]) =>
    changeAnswer(text, of, interpret(text, NO_CONTEXT, months.now), at);
  const RESULT = /^2h 00m less/;
  const email = measured('Send a weekly email');

  it.each([
    'What changed after we started to send a weekly email?',
    'Did it help to send a weekly email?',
  ])('is not refused as a request to send something: %s', (text) => {
    expect(said(text, email)?.lead).toMatch(RESULT);
  });
  it.each([
    'Can you send an email about what changed after we moved?',
    'Send Client A an email after we moved',
  ])('is still refused: %s', (text) => {
    expect(said(text, email)).toBeNull();
  });

  it('does not give the result for everyone as one client’s', () => {
    for (const text of [
      'What changed for Client A after we switched to weekly requests?',
      'Did weekly requests help Client A?',
    ]) {
      const a = said(text, weekly);
      expect(a?.kind, text).toBe('unknown');
      expect(a?.lead).toBe(
        'Mirror measured “Send weekly requests” for the whole practice, not for Client A.',
      );
    }
    const alone: Measurement = {
      ...weekly,
      action: { ...weekly.action, measure: { ...weekly.action.measure, clients: ['xero.a'] } },
    };
    expect(said('Did weekly requests help Client A?', alone)?.lead).toMatch(RESULT);
  });

  it('says it does not know a client, in whichever order it is asked', () => {
    for (const text of [
      'What changed for Zebra after we moved to BrightPay?',
      'After we moved to BrightPay, what changed for Zebra?',
    ])
      expect(said(text, payroll)?.lead ?? '', text).not.toMatch(RESULT);
    const annual = measured('Send annual accounts checklist');
    expect(said('What changed for Ann after we sent the annual checklist?', annual)).toBeNull();
  });

  it.each([
    'How much time did the payroll work take since we moved to BrightPay?',
    'Which clients cost more than their fee since we moved payroll?',
    'How much profit is there on payroll after we moved to BrightPay?',
    'Did Client A need less payroll work?',
  ])('leaves a question with a figure of its own to that figure: %s', (text) => {
    expect(said(text, payroll)?.lead ?? '').not.toMatch(RESULT);
  });

  it('still says how much less time it takes', () => {
    const text = 'How much less time does payroll take since we moved to BrightPay?';
    expect(said(text, payroll)?.lead).toMatch(RESULT);
  });

  it('knows a word in the singular and the plural', () => {
    const chase = measured('Chase each invoice on Mondays');
    expect(said('What changed after we chased invoices?', chase)?.lead).toMatch(RESULT);
  });

  it('says so when nothing is being measured', () => {
    expect(said('What changed after we switched to weekly requests?')?.lead).toBe(
      'Mirror is not measuring a change like that.',
    );
  });

  it('does not answer for the client talked about before when it does not know the name', () => {
    const context = { ...NO_CONTEXT, where: { client: 'a' }, focus: { client: 'a' } };
    for (const name of ['Zebra Ltd', 'Client F', 'zebra', 'Sarah'])
      expect(interpret(`What should I do about ${name}?`, context, months.now), name).toMatchObject(
        { op: 'no-client' },
      );
  });
});
