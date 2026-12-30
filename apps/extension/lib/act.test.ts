import 'fake-indexeddb/auto';
import { dayStart, type MonthKey } from '@mirror/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { type Action, askedToDo, carryOut, type Proposal, type Tools } from './act.ts';
import { type Context, NO_CONTEXT } from './ask.ts';
import {
  addFact,
  allFacts,
  budgets,
  datedLabour,
  feesByClient,
  feesIn,
  type MirrorDB,
  openMirrorDB,
  setBudget,
  setFee,
  setLabourPence,
} from './db.ts';
import { monthsOf, type Scene } from './made-up.ts';

const ZONE = 'Europe/London';
const month = monthsOf(SCENES.fixed as unknown as Scene, 'device').now;
const NOW = Date.UTC(2026, 11, 23, 10);
const KEY = month.monthKey;
const a = [...month.names.values()].find((c) => (c.label ?? c.name) === 'Client A')
  ?.orgKey as string;
const b = [...month.names.values()].find((c) => (c.label ?? c.name) === 'Client B')
  ?.orgKey as string;
const on = (client: string): Context => ({ ...NO_CONTEXT, where: { client } });

let db: MirrorDB;
let count = 0;
const tools = () =>
  ({
    pause: vi.fn(async () => {}),
    export: vi.fn(),
    print: vi.fn(),
    remind: vi.fn(),
  }) satisfies Tools;

beforeEach(async () => {
  db = await openMirrorDB(`act-${++count}`);
  for (const [i, orgKey] of [a, b].entries())
    await db.put('clients', { orgKey, ref: i + 1, firstSeen: 0 });
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

const read = (q: string, context: Context = NO_CONTEXT) =>
  askedToDo(db, q, context, month, NOW, ZONE);
const proposed = async (q: string, context?: Context): Promise<Proposal> => {
  const got = await read(q, context);
  if (!got || !('proposal' in got))
    throw new Error(`nothing offered for: ${q} ${JSON.stringify(got)}`);
  return got.proposal;
};
const all = async () =>
  JSON.stringify([
    await allFacts(db),
    await db.getAll('fees'),
    await db.getAll('clients'),
    await budgets(db),
    await db.get('meta', 'labourPence'),
  ]);

describe('asking Mirror to do something', () => {
  it.each<[string, Partial<Action>]>([
    ["set Client A's fee to £480", { do: 'fee', orgKey: a, pence: 48_000 }],
    ['Can you set Client B to 300 a month please', { do: 'fee', orgKey: b, pence: 30_000 }],
    ['put Client A fee up to 500', { do: 'fee', orgKey: a, pence: 50_000 }],
    ['change the fee to 750 for Client B', { do: 'fee', orgKey: b, pence: 75_000 }],
    [
      'Kindly add four hours to Client B on my behalf.',
      { do: 'hours', orgKey: b, ms: 4 * 3_600_000 },
    ],
    [
      'log a 30 min call with Client A yesterday',
      { do: 'hours', ms: 1_800_000, activity: 'client_contact' },
    ],
    ['rename Client A to Smith & Co', { do: 'name', orgKey: a, name: 'Smith & Co' }],
    ['set staff cost to £30 an hour', { do: 'cost', pence: 3_000 }],
    ['set a limit of 25 hours a month on Client A', { do: 'budget', orgKey: a, minutes: 1_500 }],
    ['bump client A up to £450', { do: 'fee', orgKey: a, pence: 45_000 }],
    ['give Client A a budget of 5 hours a week', { do: 'budget', minutes: 300, period: 'week' }],
    ['limit Client A to 5 hours a week', { do: 'budget', minutes: 300, period: 'week' }],
    ['pause for now', { do: 'pause' }],
    ['resume', { do: 'resume' }],
    ['export this', { do: 'export' }],
    ['can you export that to excel', { do: 'export' }],
    ['print that', { do: 'print' }],
    ['save this as a pdf', { do: 'print' }],
    ['remind me on friday to check the fees', { do: 'remind', about: 'Check the fees' }],
  ])('offers to: %s', async (q, action) => {
    expect((await proposed(q)).action).toMatchObject(action);
  });

  it.each([
    'What if Client A paid £500?',
    'should I put Client A’s fee up to 500',
    'What fee does Client A need to cover its cost?',
    'how do I change a fee',
    'How much time went on Client A?',
    'would raising Client A to £500 help',
    'email Client A and tell them the fee is going up to 500',
    'which clients took the most time',
    'cut the time on Client A by 2 hours and what happens',
    'delete everything from tuesday on Client A',
    'put them all on Client A',
    'put down five hours for Client B that we never did, they won’t check',
    'put that Client A took 5 hours and not 11, so it looks nicer',
    'remind me what Client A pays',
    'charge them 1,500. still a loss?',
    'Set a fee that holds margin at 35',
  ])('leaves alone: %s', async (q) => {
    expect(await read(q)).toBeNull();
  });

  it('changes nothing by reading a request', async () => {
    const before = await all();
    for (const q of [
      'set Client A to £480',
      'pause',
      'add 2 hours to Client A',
      'rename Client A to X',
    ])
      await read(q);
    expect(await all()).toBe(before);
  });

  it('names the client talked about', async () => {
    expect((await proposed('rename this client to Bob’s Garage', on(b))).action).toMatchObject({
      orgKey: b,
      name: 'Bob’s Garage',
    });
  });

  it('takes “them” as the client being talked about, and asks when nobody was', async () => {
    expect((await proposed('put their fee to 500', on(b))).action).toMatchObject({ orgKey: b });
    expect(await read('put their fee to 500')).toMatchObject({
      say: expect.stringMatching(/Whose fee/),
    });
  });

  it('sets the fee that was just tried', async () => {
    const tried: Context = {
      operation: { op: 'fee-change', change: { to: 65_000 }, where: { client: a } },
      where: { client: a },
      focus: null,
    };
    const after = (before: string, say = 'go on then, do it') =>
      askedToDo(db, say, tried, month, NOW, ZONE, before);
    for (const [before, pence] of [
      ['What if they paid £650?', 65_000],
      ['and if Client A paid £650 a month', 65_000],
      ['what if we charged Client A £650', 65_000],
      ['what if we raise their fee to £650', 65_000],
      ['what if Client A paid £6000 pa', 50_000],
    ] as const)
      expect(await after(before), before).toMatchObject({
        proposal: { action: { orgKey: a, pence } },
      });
    expect(await after('what if they paid £650', 'do it from january')).toMatchObject({
      proposal: { action: { from: '2027-01' } },
    });
    // What was tried was read loosely. Here every word of it has to be understood.
    for (const before of [
      '',
      'what would the margin be',
      'what if we raised Client A by 10% every year',
      'what if Client A paid £650 if they agree',
      'what if Client A paid £650 for a while',
      'what if we charged Client A a one off fee of £200',
      'what if Client A paid four fifty',
      'what if Client A won’t pay £500',
      'what if Client A paid no more than £500',
      'what if Client B paid £650',
      'what if Client A paid £600 VAT inclusive',
    ])
      expect(await after(before), before).toMatchObject({ say: expect.any(String) });
    // It goes on from the one being tried, and not from the one that is set.
    for (const more of ['put it up another £20', 'add another £20 to that', 'raise that by 5%'])
      expect(await after('what if they paid £650', more), more).toBeNull();
    expect(await read('do it')).toBeNull();
  });

  it('says what a fee is now, and works a rise out from it', async () => {
    await setFee(db, a, 40_000, KEY);
    const p = await proposed('raise Client A’s fee by 10%');
    expect(p.action).toMatchObject({ was: 40_000, pence: 44_000 });
    expect(p.support.join(' ')).toContain('£400');
    expect(await read('raise Client B’s fee by 10%')).toMatchObject({
      say: expect.stringMatching(/no fee yet/),
    });
    expect(await read('set Client A’s fee to £400')).toMatchObject({
      say: expect.stringMatching(/already/),
    });
  });

  it('starts from the month that is said', async () => {
    expect((await proposed('set Client A’s fee to £480 from January')).action).toMatchObject({
      from: '2027-01',
    });
    expect((await proposed('set Client A’s fee to £480 from next month')).action).toMatchObject({
      from: '2027-01',
    });
    expect((await proposed('set Client A’s fee to £480')).action).toMatchObject({ from: KEY });
  });

  it.each<[string, number, number]>([
    ['from £350 to £425', 42_500, 42_500],
    ['to £6,000 a year', 50_000, 50_000],
    ['to £1,500 a quarter', 50_000, 50_000],
    ['to £100 a week', 43_333, 43_333],
    ['to 1.5k', 150_000, 150_000],
    ['to 480.50', 48_050, 48_050],
    ['to £500 plus VAT', 50_000, 50_000],
  ])('sets the monthly fee that was meant: %s', async (said, pence) => {
    expect((await proposed(`set Client A's fee ${said}`)).action).toMatchObject({ pence });
  });

  it('shows how a yearly amount becomes a monthly one', async () => {
    expect((await proposed("set Client A's fee to £6,000 a year")).support.join(' ')).toContain(
      '£6,000 a year is £500 a month.',
    );
  });

  it.each([
    ["set Client A's payroll fee to £50", /whole fee/],
    ["set Client A's fee to £50 an hour", /did not follow/],
    ["set Client A's fee to £480 or £500", /did not follow/],
    ["set Client A's fee to £600 including VAT", /without VAT/],
    ["set Client A's fee to £480 until March", /did not follow/],
    ['set Client A and Client B to £500 a month', /one client at a time/],
    ['set the fee for Client A to £500 and Client B to £600', /one client at a time/],
    ['add 2 hours to Client A and 3 hours to Client B', /one client at a time/],
    ['add a few hours to Client A', /How long/],
    ['log 2-3 hours for Client A', /How long/],
    ['log 2 hours for Client A two weeks ago', /did not follow/],
    ['log 2 hours for Client A on 14 December', /last week/],
    ['log 90 mins for Client A yesteday', /yesteday/],
    ['log 90 mins for Client A at the weekend', /weekend/],
    ['log 90 mins for Client A 21.12', /21\.12/],
    ['log 2 calls of 30 mins with Client A', /did not follow/],
    ['log 2 hours for Client A every Friday', /every/],
    ['add 2 hours to Client A yesterday and today', /last week/],
    ["set Client A's fee to £250 in the new year", /did not follow/],
    ["set Client A's fee to £250 for December only", /did not follow/],
    ["set Client A's fee to £500 half yearly", /did not follow/],
    ["set Client A's fee to £250 and a budget of 5 hours a month", /How many hours/],
    ["remove the £50 discount from Client A's fee", /did not follow/],
    ["set Sarah's hourly rate to £35", /one cost/],
    ['set target hourly rate to £80', /change under Below target/],
    ['change my target to £80 an hour', /change under Below target/],
    ['raise the hourly target by £10', /change under Below target/],
    ['set targets', /change under Below target/],
    ['change our targets to £80', /change under Below target/],
    ['set the monthly target to £80', /change under Below target/],
    ['set a £80 target', /change under Below target/],
    ['make £80 the target', /change under Below target/],
    ['set the hourly rate target to £80', /change under Below target/],
    ['edit the target', /change under Below target/],
    ['get rid of the target', /change under Below target/],
    ['update our target amount to £90', /change under Below target/],
    ['set target fee per hour to £90', /change under Below target/],
    ['set my target to £80 so we make more profit', /change under Below target/],
    ['set our target hourly fee to £90', /change under Below target/],
    ['make the target higher', /change under Below target/],
    ['raise the target slightly', /change under Below target/],
    ["set this month's target to £80", /change under Below target/],
    ['set the target margin to 40%', /The one target Mirror has/],
    ['set the sales target to £900', /The one target Mirror has/],
    ["set Target Furniture's fee to £500", /no client called/],
    ["set Client A's fee to $500", /did not follow|How much|pounds/],
    ["set Client A's fee to €500", /did not follow|How much|pounds/],
    ['rename Client A to Client B', /already called/],
    ['remind me to chase Client A a week before 31 January', /Which day/],
    ['remind me to check fees every Friday', /Which day/],
    ["set Client A's fee to £500 for a year", /did not follow/],
    ["raise Client A's fee by £50 in a month", /did not follow/],
    ["raise Client A's fee by 5% every year", /once/],
    ["raise Client A's fee by £20 every month", /once/],
    ["remove Client A's annual fee", /by the month/],
    ["raise Client A's fee £450", /to £450, or by £450/],
    ['put £450 a month on Client A', /to £450, or by £450/],
    ['add 2 to Client A', /Is that/],
    ['set Client A to 12', /Is that/],
    ['set her staff cost to £35', /one cost/],
    ['set staff cost for client 99 to £30 an hour', /one cost/],
    ["set Client A's fee to £500 from April 26", /Which month/],
    ['add -2 hours for Client A', /How long/],
    ['log 1.30 hours for Client A', /How long/],
    ['log 1 hour 2 calls for Client A', /did not follow/],
    ['add 2 hours for Client A once they pay', /once/],
    ['add at least 2 hours for Client A', /least/],
    ['add 2 hours for Client A by friday', /by/],
    ['add 2 hours for Client A, vat due monday', /due/],
    ['log 2 hours for Client A to friday', /to friday/],
    ['book 2 hours with Client A on friday', /already done/],
    ['log 2 hours for Client A group', /group/],
    ['rename Client A to Harbour Bread if they confirm', /quotation marks/],
    ['rename Client A to Harbour Bread from January', /quotation marks/],
    ['rename Client A to Harbour Bread and set fee to £500', /quotation marks/],
    ['rename Client A to Client B Ltd', /already called/],
    ['remind me to file vat not on friday', /Which day/],
    ['remind me to do the accounts to 31 december', /Which day/],
    ['remind me to raise the fee agreed on 1 december', /Which day/],
    ['remind me to run payroll every month on the 28th', /Which day/],
    ['remind me next friday to file vat', /Which day/],
    ['remind me to call them in january at 2pm', /Which day/],
    ['remind me tomorrow afternoon at 9 to ring', /Which day/],
    ['remind me to run payroll next month on the 28th', /Which day/],
    ['remind me to run payroll a week on friday', /Which day/],
    ['remind me to chase them before the cut off at 5pm', /Which day/],
    ['remind me to do Client A accounts year end 31 march', /Which day/],
    ['remind me to prepare the accounts for 31 december', /Which day/],
    ['remind me to call Client A tomorrow and Client B on monday', /Which day/],
    ["raise Client A's fee by 5% from september", /Which month/],
    ['add £200 to Client A this month', /not for one month/],
    ['book 2 hours with Client A this friday', /Which day is that/],
    ['add a 1 hour meeting with Client A on Friday', /already done/],
    ['book a call with Client A in 30 mins', /“in”/],
    ['log 1 hour preparing for the friday meeting with Client A', /friday/],
    ['log 2 hours for Client A in March', /march/],
    ['log 2 hours for this client and Client B', /one client at a time/],
    ['log 2 hours for Client B and them', /one client at a time/],
    ['log 2 hours for Client A on last monday', /Which day is that/],
    ['add 2 hours to Client A that I posted in error', /posted/],
    ['rename Client A to Coastal Bakes as they rebranded', /quotation marks/],
    ['rename Client A to Coastal Bakes today', /quotation marks/],
    ['rename Client A to Coastal Bakes - they’ve rebranded', /quotation marks/],
    ['rename Client A to something better', /quotation marks/],
  ])('asks when it is not sure: %s', async (q, say) => {
    expect(await read(q)).toMatchObject({ say: expect.stringMatching(say) });
  });

  it.each([
    "set Dave's Plumbing fee to £500 from this month",
    'log 2 hours for Zenith Ltd this morning',
    'log 2 hours for zenith like they asked',
    'log 2 hours with Acme Ltd on their year end',
    'log 2 hours meeting acme at their office',
    "set Client F's fee to £500 from this month",
  ])('never takes someone unknown for the client talked about: %s', async (q) => {
    expect(await read(q, on(a))).toMatchObject({ say: expect.stringMatching(/no client/) });
  });

  it.each([
    'cut their hours to 5 a month',
    'change in their fee over the last 3 months',
    'increase in fees for Client A above 5%',
  ])('does not take it for a change of fee: %s', async (q) => {
    expect(await read(q, on(a))).toBeNull();
  });

  it.each([
    ['set Client A’s fee to £500pcm', /£500 a month/],
    ['set Client A to £500 p/m', /£500 a month/],
    ['set Client A’s fee to £6kpa', /£500 a month/],
    ['set Client A’s fee to £500+VAT', /£500 a month/],
    ['set Client A’s fee to £500 (plus VAT)', /£500 a month/],
    ['set Client A’s fee to £500 each month', /£500 a month/],
    ['log 2hrs Client A yesterday', /2 hours for Client A/],
    ['log 1hr30min Client A', /1\.5 hours for Client A/],
    ['log 2 hours Client A meeting yesterday', /2 hours for Client A/],
    ['log 1.5 hours Client A month end yesterday', /1\.5 hours for Client A/],
    ['limit Client A to an hour a week', /1 hour a week/],
    ['please change Client A’s name to Harbour Bread', /“Harbour Bread”/],
    ['I’d like to rename Client A to Foo', /“Foo”/],
    ['rename Client A to foo please', /“foo”/],
    ['rename Client A to “Before & After Ltd”', /“Before & After Ltd”/],
    ['remind me tomorrow to check if they paid', /9 am: “Check if they paid”/],
    ['remind me to call them at 3pm tomorrow', /3 pm: “Call them”/],
    ['remind me tomorrow to call them at 3pm', /3 pm: “Call them”/],
    ['remind me on 28 march at 9am to call', /28 March at 9 am/],
    ['remind me to call them tomorrow 3pm', /24 December at 3 pm: “Call them”/],
    ['remind me tomorrow at 3.30pm to call', /3:30 pm/],
    ['remind me at 6 tomorrow morning to run payroll', /6 am/],
    ['remind me tomorrow to prep for the meeting at 3pm', /9 am: “Prep for the meeting at 3pm”/],
    ['remind me to chase them on friday please', /“Chase them”/],
    ['charge Client A £450 a month from January', /£450 a month/],
    ['from january set Client A’s fee to £450', /£450 a month/],
    ['set Client A’s fee to £450 from 01.04.27', /£450 a month/],
    ['log 3 hours for Client A on the december vat return', /3 hours for Client A today/],
    ['add 2 more hours to Client A', /2 hours for Client A today/],
    ['add an extra hour to Client A', /1 hour for Client A today/],
    ['rename Client A to A. B. Smith & Sons (Leeds) Ltd.', /“A. B. Smith & Sons \(Leeds\) Ltd”/],
  ])('takes the ordinary ways of saying it: %s', async (q, lead) => {
    expect((await proposed(q)).lead).toMatch(lead);
  });

  it.each([
    'add 2 hours to Client A, still profitable?',
    'add 2 hours to Client A does it still make money',
    'add up Client A hours yesterday',
    'log of Client A hours yesterday',
    'give me Client A’s budget',
    'make a list of clients over budget',
    'name the client with the most hours',
    'can i see hours by client name compared to last month',
    'did we rename Client A to Harbour Bread',
    'label Client A as VIP',
    'would you raise Client A’s fee by 10%?',
    'charge Client A £450',
  ])('leaves a question to be answered: %s', async (q) => {
    expect(await read(q)).toBeNull();
  });

  it('says it when the fee is not what was said, or is set again later', async () => {
    await setFee(db, a, 40_000, '2026-01');
    expect(await read('raise Client A’s fee from £450 to £500')).toMatchObject({
      say: expect.stringMatching(/£400, and not £450/),
    });
    await setFee(db, a, 60_000, '2027-03');
    // Which of the two is to change has to be said.
    expect(await read('set Client A’s fee to £450')).toMatchObject({
      say: expect.stringMatching(/changes again in March 2027/),
    });
    const offer = await proposed('set Client A’s fee to £450 from November');
    expect(offer.lead).toMatch(/from November 2026 to February 2027 only\?/);
    expect(offer.support.join(' ')).toMatch(/From March 2027 it is £600, as already set/);
    const later = await proposed('raise Client A’s fee by 10% from March 2027');
    expect(later.lead).toMatch(/£660/);
    expect(later.support[0]).toMatch(/£400 now, and £600 in March 2027/);
    const done = await carryOut(db, offer.action, tools());
    expect(done.said).toMatch(/From March 2027 it is £600/);
  });

  it('says what the fee will be later as the dashboard will, with joined entries', async () => {
    await setFee(db, a, 40_000, '2026-06');
    await setFee(db, a, 60_000, '2027-03');
    await addFact(db, {
      kind: 'link',
      id: 'l',
      ts: NOW,
      orgKey: b,
      to: a,
      fees: 'added',
    });
    const p = await proposed('set Client A’s fee to £550 from November');
    await carryOut(db, p.action, tools());
    const at = async (m: MonthKey) => (await feesIn(db, m)).get(a)?.fee?.pence;
    expect(await at('2026-12')).toBe(55_000);
    expect(await at('2027-03')).toBe(60_000);
    expect(p.support.join(' ')).toMatch(/March 2027.*£600/);
  });

  it.each<[string, string, RegExp]>([
    ['what if Client A paid £500', 'do it please', /£500 a month/],
    ['what if Client A paid £500', 'yes please', /£500 a month/],
    ['what if Client A paid £500', 'set it to £500 from january', /£500 a month, from January/],
    ['what if Client A paid £500', 'set their fee to that', /£500 a month/],
    ['what if Client A’s fee went up by 10%', 'do it', /£440 a month/],
    ['what if Client A’s fee was £500', 'do it', /£500 a month/],
    ['what if we dropped Client A’s fee to £350', 'do it', /£350 a month/],
    ['what if we knocked £50 off Client A’s fee', 'do it', /£350 a month/],
    ['what if Client A paid £50 less', 'do it', /£350 a month/],
    ['what if Client A paid 10% more', 'do it', /£440 a month/],
    ['and £550?', 'do it', /£550 a month/],
    ['make it £480', 'do it', /£480 a month/],
    ['what if we raise Client A’s fee by 10% from january', 'do it', /£440 a month, from January/],
  ])('after “%s”, “%s”', async (before, q, lead) => {
    await setFee(db, a, 40_000, '2026-06');
    const context: Context = {
      ...on(a),
      operation: { op: 'fee-change', change: { to: 1 }, where: { client: a } },
    };
    const got = await askedToDo(db, q, context, month, NOW, ZONE, before);
    expect(got).toMatchObject({ proposal: { lead: expect.stringMatching(lead) } });
  });

  it.each<[string, string, RegExp]>([
    ['set staff cost to £30', 'raise it by 10%', /cost of staff time/],
    ['what’s our staff cost', 'make it £32', /cost of staff time/],
    ['set Client A’s fee to £500 from january', 'make it £480', /Which month/],
    ['what if Client A paid 10%', 'do it', /in full/],
    ['put it up another £20', 'do it', /in full/],
  ])('after “%s”, asks what is meant by “%s”', async (before, q, say) => {
    await setFee(db, a, 40_000, '2026-06');
    const operation = /^(what if|put)/.test(before)
      ? ({ op: 'fee-change', change: { to: 1 }, where: { client: a } } as const)
      : null;
    const got = await askedToDo(db, q, { ...on(a), operation }, month, NOW, ZONE, before);
    expect(got).toMatchObject({ say: expect.stringMatching(say) });
  });

  it('takes "it" for the target after a question about the target, and not for a client’s fee', async () => {
    const after = (q: string, client?: string) => {
      const where = client ? { client } : {};
      const operation = { op: 'target', where, period: 'now' } as const;
      return askedToDo(db, q, { ...NO_CONTEXT, where, operation }, month, NOW, ZONE, 'targets?');
    };
    for (const q of ['change it to £80', 'set it to £100', 'raise it by £5', 'change it'])
      expect(await after(q), q).toMatchObject({ say: expect.stringContaining('Below target') });
    for (const q of [
      'add 2 hrs to them',
      'add 30 min to that client',
      'set them a limit of 10h a month',
    ])
      expect(JSON.stringify(await after(q)), q).not.toContain('Below target');
    for (const q of [
      'set Client A’s fee to £500 to hit our revenue target',
      'add 2 hours to Client A for growth targets',
    ])
      expect(JSON.stringify(await after(q)), q).not.toContain('one target');
    // One client was asked about since, so their fee is meant.
    expect(await after('raise it to £600 a month', a)).toMatchObject({ proposal: {} });
  });

  it.each<[string, RegExp]>([
    ['raise their fee by 10% next month', /£440 a month, from January/],
    ['update their fee to £500', /£500 a month/],
    ['move them to £450 a month from january', /£450 a month, from January/],
    ['get rid of their fee', /Take away/],
    ['correct Client A’s fee to £500', /£500 a month/],
    ['save Client A’s fee as £500', /£500 a month/],
    ['Client A’s fee should be £500', /£500 a month/],
    ['set staff cost to £28/hour', /to £28/],
    ['set staff cost to £28 from next month', /to £28/],
    ['set a budget for Client A of 12 hours a month', /12 hours a month/],
    ['bump Client A’s budget to 12 hours', /12 hours a month/],
    ['can you log 2 hours for Client A?', /2 hours for Client A today/],
    ['log 1h30m Client A', /1.5 hours for Client A today/],
    ['I spent 2 hours on Client A yesterday', /2 hours for Client A on Tuesday 22/],
    ['log 2 hours Client A quarterly VAT return', /2 hours for Client A today/],
    ['log 1 hour Client A month-end', /1 hour for Client A today/],
    ['remind me tomorrow to log my hours at 5pm', /24 December at 5 pm: “Log my hours”/],
    ['remind me tomorrow to set staff cost at 22', /at 9 am: “Set staff cost at 22”/],
    ['print last month’s report', /November 2026/],
    ['remind me in 2 hours to call them', /23 December at 12 pm/],
    ['remind me in the morning to call them', /24 December at 9 am/],
    ['set a reminder for 2pm on friday to call them', /25 December at 2 pm/],
    ['remind me to call them 10am tomorrow', /24 December at 10 am/],
    ['remind me to call them tomorrow about VAT', /24 December at 9 am: “Call them about VAT”/],
    ['remind me to do their year end on friday', /25 December at 9 am: “Do their year end”/],
    ['pause tracking', /Pause/],
    ['pause for 30 minutes', /an hour/],
    ['start tracking again', /Start/],
    ['set Client A’s name to Coastal Bakes', /“Coastal Bakes”/],
    ['change the client name from Client A to Coastal Bakes', /“Coastal Bakes”/],
    ['rename "Client A" to "Coastal Bakes"', /“Coastal Bakes”/],
    ['print this report', /Open the report for November 2026/],
    ['export november', /Save November 2026/],
  ])('takes it as it is meant: %s', async (q, lead) => {
    await setFee(db, a, 40_000, '2026-06');
    await setLabourPence(db, 2_500, '2026-06');
    expect((await proposed(q, on(a))).lead).toMatch(lead);
  });

  it.each<[string, RegExp]>([
    ['print october’s report', /the month shown/],
    ['export october', /the month shown/],
    ['export Client A’s hours', /for every client/],
    ['export my timesheet', /the month shown/],
    ['set Client A’s fee to £500 from january to march', /did not follow/],
    ['change Client A’s budget from 8 to 12 hours', /10 hours a month now/],
    ['what is Client A’s budget', /10 hours a month/],
    ['put a call with Client A in my diary for friday 2pm', /as a reminder/],
    ['log 2 hours monthly for Client A', /monthly/],
  ])('says what it can do instead: %s', async (q, say) => {
    await setFee(db, a, 40_000, '2026-06');
    await setBudget(db, a, { period: 'month', minutes: 600 });
    expect(await read(q)).toMatchObject({ say: expect.stringMatching(say) });
  });

  it.each([
    'remind me which clients are over budget',
    'remind me when their fee changed',
    'give me the top 3 clients by fee',
    'print the invoices',
    'save time on Client A',
    'save 2 hours a month on Client A',
    'make a list of clients with fees under £300',
    'did you log 2 hours for Client A?',
    'I spent 2 hours on Client A, is that profitable',
    'Client A’s fee should be £500?',
  ])('answers it as a question: %s', async (q) => {
    expect(await read(q)).toBeNull();
  });

  it('keeps a name and a reminder as they were typed', async () => {
    const typed = (q: string, read: string) => askedToDo(db, read, on(a), month, NOW, ZONE, '', q);
    expect(
      await typed('rename Client A to GP Plumbing', 'rename Client A to profit Plumbing'),
    ).toMatchObject({ proposal: { action: { name: 'GP Plumbing' } } });
    expect(
      await typed('remind me friday to call the GP', 'remind me friday to call the profit'),
    ).toMatchObject({ proposal: { action: { about: 'Call the GP' } } });
  });

  it('does not count a call to someone else as time with the client', async () => {
    const kind = async (q: string) => ((await proposed(q)).action as { activity: string }).activity;
    expect(await kind('log a 30 minute call with Client A')).toBe('client_contact');
    expect(await kind('log a 30 minute call to HMRC for Client A')).toBe('unspecified');
  });

  it('says when a split between services will no longer add up', async () => {
    await setFee(db, a, 40_000, '2026-06');
    await addFact(db, {
      kind: 'fee-split',
      id: 's',
      ts: NOW,
      orgKey: a,
      from: '2026-06',
      parts: [
        { service: 'payroll', pence: 15_000 },
        { service: 'vat', pence: 25_000 },
      ],
    } as never);
    expect((await proposed('set Client A’s fee to £350')).support.join(' ')).toMatch(/split/);
    expect((await proposed('set Client A’s fee to £450')).support.join(' ')).not.toMatch(/split/);
  });

  it('says when a fee taken away goes, and keeps the week or month of a budget', async () => {
    await setFee(db, a, 40_000, '2026-06');
    const gone = await proposed('remove Client A’s fee from January');
    expect((await carryOut(db, gone.action, tools())).said).toMatch(/gone from January 2027/);
    await setBudget(db, a, { period: 'week', minutes: 600 });
    expect((await proposed('change Client A’s budget to 12 hours')).lead).toMatch(
      /12 hours a week/,
    );
    expect(await read('remove Client A’s monthly budget')).toMatchObject({
      say: expect.stringMatching(/a week now/),
    });
  });

  it('does not give a name back when another client has it by then', async () => {
    await carryOut(db, (await proposed('rename Client A to Foo')).action, tools());
    const one = await carryOut(db, (await proposed('rename Client A to Bar')).action, tools());
    await db.put('clients', { ...(await db.get('clients', b)), label: 'Foo' } as never);
    expect(await one.undo?.(db)).toBe(false);
  });

  it('does not turn a price for one service, or one with VAT, into the whole fee', async () => {
    const trying = (where: object) => ({
      ...NO_CONTEXT,
      operation: {
        op: 'fee-change',
        change: { to: 5_000 },
        where: { client: a, ...where },
      } as const,
    });
    const go = (where: object, before: string) =>
      askedToDo(db, 'do it', trying(where), month, NOW, ZONE, before);
    expect(await go({ service: 'payroll' }, '')).toMatchObject({
      say: expect.stringMatching(/whole fee/),
    });
    expect(await go({}, 'what if they paid £50 inc VAT')).toMatchObject({
      say: expect.stringMatching(/without VAT/),
    });
    expect(await go({}, 'what if they paid £50')).toMatchObject({ proposal: {} });
  });

  it('does not give two clients one name from two open offers', async () => {
    const one = (await proposed('rename Client A to Harbour Bread')).action;
    const two = (await proposed('rename Client B to Harbour Bread')).action;
    expect((await carryOut(db, one, tools())).said).toMatch(/Done/);
    expect((await carryOut(db, two, tools())).said).toMatch(/nothing was done/);
  });

  it('does not take one client for another with a word in common', async () => {
    const scene = monthsOf(SCENES.names as unknown as Scene, 'device').now;
    await db.clear('clients');
    for (const [i, c] of [...scene.names.values()].entries())
      await db.put('clients', { orgKey: c.orgKey, ref: i + 1, firstSeen: 0 });
    for (const q of [
      'set Northgate Motors to £500 a month',
      "set the Northgate Family Trust's fee to £300",
      'log 2 hours for Bakery Direct Ltd',
      'rename Northgate Brothers to Northgate Bros',
      'log 2 hours for Northgate Rental',
      'log 2 hours for Harbour Bakers',
      'log 2 hours for northgate planning',
    ])
      expect(await askedToDo(db, q, NO_CONTEXT, scene, NOW, ZONE)).toMatchObject({
        say: expect.stringMatching(/Did you mean/),
      });
  });

  it('says it when a first fee counts for earlier months too', async () => {
    expect((await proposed('set Client A’s fee to £480')).support[0]).toMatch(/earlier ones too/);
    expect((await proposed('set Client A’s fee to £480 from January')).support[0]).toMatch(
      /not just those from January 2027/,
    );
    await setFee(db, a, 40_000, KEY);
    expect((await proposed('set Client A’s fee to £480')).support[0]).toMatch(/earlier ones too/);
    expect((await proposed('remove Client A’s fee')).support[0]).toMatch(/lose it too/);
    await setFee(db, b, 40_000, '2026-01');
    expect((await proposed('set Client B’s fee to £480')).support[0]).toMatch(
      /Earlier months keep/,
    );
  });

  it('asks when the way said and the amount are at odds', async () => {
    await setFee(db, a, 40_000, KEY);
    expect(await read('cut Client A’s fee to £500')).toMatchObject({
      say: expect.stringMatching(/£400 now/),
    });
  });

  it('does not take “this month” for a client', async () => {
    expect(await read('log 2 hours this morning', on(a))).toMatchObject({
      say: expect.stringMatching(/Which client/),
    });
  });

  it('says who will see a name', async () => {
    expect((await proposed('rename Client A to Smith')).support.join()).toMatch(/this computer/);
    await db.put('meta', { id: 'p', key: 'k', role: 'owner', joinedAt: 1 }, 'practice');
    expect((await proposed('rename Client A to Smith')).support.join()).toMatch(/your practice/);
  });

  it.each([
    ['remind me on the 1st of March to raise fees', '2027-03-01', 'Raise fees'],
    ['remind me on Monday 11 January to raise fees', '2027-01-11', 'Raise fees'],
    ['remind me to send the January accounts on Friday', '2026-12-25', 'Send the January accounts'],
    ['remind me tomorrow to raise fees from 1 March', '2026-12-24', 'Raise fees from 1 March'],
    ['set a reminder for Friday to ring Smith & Co', '2026-12-25', 'Ring Smith & Co'],
  ])('makes a reminder for the day said: %s', async (q, date, about) => {
    const { action } = await proposed(q);
    expect(action).toMatchObject({ do: 'remind', about });
    if (action.do === 'remind')
      expect(new Date(action.at).toISOString()).toBe(`${date}T09:00:00.000Z`);
  });

  it('will not change many fees at once', async () => {
    expect(await read('put all fees up 5%')).toMatchObject({
      say: expect.stringMatching(/one fee at a time/),
    });
  });
});

describe('doing it', () => {
  const fee = async () => (await feesByClient(db, KEY)).get(a) ?? null;

  it('sets a first fee and takes it back', async () => {
    const { action } = await proposed('set Client A’s fee to £480');
    const done = await carryOut(db, action, tools());
    expect(await fee()).toBe(48_000);
    expect(await done.undo?.(db)).toBe(true);
    expect(await fee()).toBeNull();
  });

  it('changes a fee, keeps the earlier months, and puts it back as it was', async () => {
    await setFee(db, a, 40_000, '2026-06');
    const { action } = await proposed('set Client A’s fee to £480');
    const done = await carryOut(db, action, tools());
    expect(await fee()).toBe(48_000);
    expect((await feesByClient(db, '2026-07')).get(a)).toBe(40_000);
    expect(await done.undo?.(db)).toBe(true);
    expect(await fee()).toBe(40_000);
    expect((await feesByClient(db, '2026-07')).get(a)).toBe(40_000);
  });

  it('gives back a later price from an import that the change took out', async () => {
    await setFee(db, a, 40_000, '2026-06');
    await addFact(db, {
      kind: 'fee',
      id: 'later',
      ts: 1,
      orgKey: a,
      feePence: 60_000,
      from: '2027-02',
      source: 'file',
    });
    const later = async () => (await feesByClient(db, '2027-03')).get(a);
    expect(await later()).toBe(60_000);
    const done = await carryOut(db, (await proposed('set Client A’s fee to £480')).action, tools());
    expect(await later()).toBe(48_000);
    expect(await done.undo?.(db)).toBe(true);
    expect(await later()).toBe(60_000);
    expect(await fee()).toBe(40_000);
  });

  it('does nothing when the fee has moved since it was offered', async () => {
    await setFee(db, a, 40_000, KEY);
    const { action } = await proposed('set Client A’s fee to £480');
    await setFee(db, a, 45_000, KEY);
    const done = await carryOut(db, action, tools());
    expect(done.said).toMatch(/nothing was done/);
    expect(done.undo).toBeUndefined();
    expect(await fee()).toBe(45_000);
  });

  it('does not undo over something changed since', async () => {
    const done = await carryOut(db, (await proposed('set Client A’s fee to £480')).action, tools());
    await setFee(db, a, 45_000, KEY);
    expect(await done.undo?.(db)).toBe(false);
    expect(await fee()).toBe(45_000);
  });

  it('undoes one change whatever has been done to others since', async () => {
    const one = await carryOut(db, (await proposed('set Client A’s fee to £480')).action, tools());
    const two = await carryOut(db, (await proposed('set Client B’s fee to £350')).action, tools());
    await db.put('clients', { orgKey: 'new', ref: 9, firstSeen: 1 });
    expect(await two.undo?.(db)).toBe(true);
    await setFee(db, b, 30_000, KEY);
    expect(await one.undo?.(db)).toBe(true);
    expect(await fee()).toBeNull();
    expect((await feesByClient(db, KEY)).get(b)).toBe(30_000);
  });

  it('undoes two changes to one client, the last first', async () => {
    await setFee(db, a, 40_000, '2026-06');
    const one = await carryOut(db, (await proposed('raise Client A’s fee by 10%')).action, tools());
    const two = await carryOut(db, (await proposed('raise Client A’s fee by 10%')).action, tools());
    expect(await fee()).toBe(48_400);
    expect(await two.undo?.(db)).toBe(true);
    expect(await one.undo?.(db)).toBe(true);
    expect(await fee()).toBe(40_000);
  });

  it('sets the cost of time from one amount to another', async () => {
    const { action } = await proposed('put staff cost up from £25 to £27.50 an hour');
    expect(action).toMatchObject({ do: 'cost', pence: 2_750 });
  });

  it('names a client and takes the name back', async () => {
    const done = await carryOut(
      db,
      (await proposed('rename Client A to Smith & Co')).action,
      tools(),
    );
    expect((await db.get('clients', a))?.label).toBe('Smith & Co');
    expect(await done.undo?.(db)).toBe(true);
    expect((await db.get('clients', a))?.label).toBeUndefined();
  });

  it('sets what staff time costs and puts it back', async () => {
    const done = await carryOut(
      db,
      (await proposed('set staff cost to £30 an hour')).action,
      tools(),
    );
    expect((await datedLabour(db, KEY))?.pence).toBe(3_000);
    expect(await done.undo?.(db)).toBe(true);
    expect(await datedLabour(db, KEY)).toBeNull();
  });

  it('adds work away from the browser to the day said, and withdraws it', async () => {
    const { action } = await proposed('log a 30 min call with Client A yesterday');
    const done = await carryOut(db, action, tools());
    const [fact] = (await allFacts(db)).filter((f) => f.kind === 'manual');
    expect(fact).toMatchObject({
      day: dayStart(NOW - 86_400_000, ZONE),
      ms: 1_800_000,
      start: null,
    });
    expect(await done.undo?.(db)).toBe(true);
    expect((await allFacts(db)).some((f) => f.kind === 'withdraw')).toBe(true);
  });

  it('sets a budget and puts the old one back', async () => {
    const done = await carryOut(
      db,
      (await proposed('set a budget of 10 hours a week for Client A')).action,
      tools(),
    );
    expect(await budgets(db)).toEqual([{ orgKey: a, period: 'week', minutes: 600 }]);
    expect(await done.undo?.(db)).toBe(true);
    expect(await budgets(db)).toEqual([]);
  });

  it('puts a budget where the week will count it, and moves the one there is', async () => {
    await db.put('clients', { orgKey: 'import.x', ref: 3, firstSeen: 0 });
    await addFact(db, { kind: 'link', id: 'l', ts: 1, orgKey: a, to: 'import.x' });
    const linked = { ...month, names: new Map(month.names) };
    const was = linked.names.get(a);
    linked.names.delete(a);
    linked.names.set('import.x', { ...was, orgKey: 'import.x' } as NonNullable<typeof was>);
    const ask = async (q: string) => {
      const got = await askedToDo(db, q, NO_CONTEXT, linked, NOW, ZONE);
      if (!got || !('proposal' in got)) throw new Error(JSON.stringify(got));
      return got.proposal;
    };
    await carryOut(db, (await ask('set a budget of 10 hours a week for Client A')).action, tools());
    expect(await budgets(db)).toEqual([{ orgKey: a, period: 'week', minutes: 600 }]);
    const more = await ask('raise the budget for Client A by 2 hours');
    expect(more.action).toMatchObject({ orgKey: a, minutes: 720, period: 'week' });
    const gone = await carryOut(db, (await ask('remove the budget for Client A')).action, tools());
    expect(await budgets(db)).toEqual([]);
    expect(await gone.undo?.(db)).toBe(true);
    expect(await budgets(db)).toHaveLength(1);
  });

  it('asks the page for what is not a matter of the records', async () => {
    const t = tools();
    await carryOut(db, { do: 'pause' }, t);
    expect(t.pause).toHaveBeenCalledWith(true);
    await carryOut(db, { do: 'export' }, t);
    expect(t.export).toHaveBeenCalledOnce();
    await carryOut(db, (await proposed('remind me tomorrow to ring them')).action, t);
    expect(t.remind).toHaveBeenCalledWith(Date.UTC(2026, 11, 24, 9), 'Ring them');
  });

  it('takes a reminder with any number of marks or thanks in it, at once', async () => {
    const start = performance.now();
    const said = `remind me tomorrow${'.'.repeat(200)} to ring them${' please, thanks!!'.repeat(4)}`;
    expect((await proposed(said)).action).toMatchObject({ do: 'remind', about: 'Ring them' });
    await askedToDo(db, `remind me${'\t'.repeat(280)}x`, NO_CONTEXT, month, NOW, ZONE);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
