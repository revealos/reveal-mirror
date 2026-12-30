import 'fake-indexeddb/auto';
import { figures, type Term } from '@mirror/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolvePage } from '../context.ts';
import {
  addFact,
  clientLinks,
  deviceKey,
  ensureClient,
  feesByClient,
  feesIn,
  type MirrorDB,
  openMirrorDB,
  setFee,
  setLabel,
  withdraw,
} from '../db.ts';
import { orgKey } from '../hash.ts';
import { linkClients } from '../plan-entries.ts';
import { loadProfit, type ProfitMonth } from '../profit.ts';
import {
  answeredBefore,
  applyImport,
  type Choice,
  feeChange,
  firstChoice,
  firstChoices,
  importSources,
  joinCompany,
  NotOwnerError,
  nameAndJoin,
  namesWaiting,
  planImport,
  type Row,
  refusedBefore,
  removeImport,
  StaleError,
  shared,
  stillGone,
  withClient,
} from './directory.ts';
import type { Found, FoundClient } from './found.ts';
import { guessService } from './services.ts';

const MONTH = '2026-12';
const NOW = Date.UTC(2026, 11, 10, 12);
let db: MirrorDB;
let n = 0;
beforeEach(async () => {
  db = await openMirrorDB(`directory-${n++}`);
});

const term = (change: Partial<Term> = {}): Term => ({
  id: change.name ?? 'fee',
  name: null,
  service: null,
  basis: 'fixed',
  frequency: 'monthly',
  pence: 10_000,
  quantity: null,
  varies: false,
  discount: null,
  vat: 'exclusive',
  vatShare: null,
  pack: null,
  from: null,
  to: null,
  dated: false,
  state: 'active',
  ...change,
});
const client = (name: string, change: Partial<FoundClient> = {}): FoundClient => ({
  key: `id:${name}`,
  externalId: name,
  name,
  tradingAs: null,
  company: null,
  type: null,
  state: 'active',
  terms: [term()],
  services: [],
  revenue: [],
  doubts: [],
  ...change,
});
const found = (clients: FoundClient[], change: Partial<Found> = {}): Found => ({
  source: 'file',
  practice: null,
  clients,
  issues: [],
  complete: true,
  ...change,
});

/** Imports with what is chosen at first, after any changes. */
async function bring(
  f: Found,
  {
    change = {},
    month = MONTH,
    now = NOW,
    said = {},
    endFees = false,
  }: {
    change?: Record<string, Partial<Choice>>;
    month?: string;
    now?: number;
    said?: Record<string, string | null>;
    endFees?: boolean;
  } = {},
) {
  const plan = await planImport(db, f, null, month, now);
  const choices = new Map(
    [...firstChoices(plan, said)].map(([id, c]) => [
      id,
      { ...c, ...change[plan.rows.find((r) => r.id === id)?.found.name ?? ''] },
    ]),
  );
  return { plan, choices, done: await applyImport(db, plan, choices, said, { now, endFees }) };
}
const named = async () =>
  new Map((await db.getAll('clients')).map((c) => [c.label ?? `#${c.ref}`, c.orgKey]));
const fee = async (name: string, month = MONTH) =>
  (await feesIn(db, month, NOW)).get((await named()).get(name) ?? name)?.fee?.pence ?? null;

describe('bringing clients in', () => {
  it('makes a client for each one Mirror does not know, with its name and fee', async () => {
    const { done } = await bring(found([client('Oak'), client('Elm', { terms: [] })]));
    expect(done).toEqual({ clients: 2, created: 2, fees: 1, left: 0 });
    expect(await fee('Oak')).toBe(10_000);
    expect(await fee('Elm')).toBeNull();
    expect((await db.getAll('clients')).map((c) => c.ref)).toEqual(expect.arrayContaining([1, 2]));
    expect(await importSources(db)).toMatchObject([{ id: 'file||', clients: 2 }]);
  });
  it('changes nothing when read again', async () => {
    const f = found([client('Oak'), client('Elm')]);
    await bring(f);
    const before = [await db.getAll('facts'), await db.getAll('fees'), await db.getAll('clients')];
    const { done } = await bring(f, { now: NOW + 1000 });
    expect(done).toMatchObject({ created: 0, fees: 0 });
    expect([await db.getAll('facts'), await db.getAll('fees'), await db.getAll('clients')]).toEqual(
      before,
    );
  });
  it('finds a client already named, and one seen on Companies House by its number', async () => {
    await ensureClient(db, 'xero.a', NOW);
    await setLabel(db, 'xero.a', 'Oak Limited');
    const house = await orgKey(await deviceKey(db), 'companies_house', '01234567');
    await ensureClient(db, house, NOW);
    const { plan, done } = await bring(
      found([client('Oak Ltd'), client('Elm', { company: '01234567' })]),
    );
    expect(plan.rows.map((r) => r.match)).toEqual([
      { kind: 'matched', key: 'xero.a', basis: 'name' },
      { kind: 'matched', key: house, basis: 'id' },
    ]);
    expect(done.created).toBe(0);
    // A name the person typed is kept, and one with none is given it.
    expect([...(await named()).keys()].sort()).toEqual(['Elm', 'Oak Limited']);
  });
  it('finds a client by its number in Mirror, and never names one after it', async () => {
    await ensureClient(db, 'xero.a', NOW);
    const line = (n: string, name = n) => client(name, { key: `id:${n}`, externalId: n });
    const { done } = await bring(found([line('Client 001'), line('Client 099')]));
    expect(done).toEqual({ clients: 1, created: 0, fees: 1, left: 1 });
    expect((await db.getAll('clients')).map((c) => c.label)).toEqual([undefined]);
    await bring(found([line('Client 001', 'Oak')]));
    expect((await db.getAll('clients')).map((c) => c.label)).toEqual(['Oak']);
  });
  it('asks rather than choosing between two clients with one name', async () => {
    for (const k of ['xero.a', 'xero.b']) {
      await ensureClient(db, k, NOW);
      await setLabel(db, k, 'Oak');
    }
    const { plan, choices, done } = await bring(found([client('Oak')]));
    expect(plan.rows[0]?.match).toMatchObject({ kind: 'unsure', why: 'same-name' });
    expect([...choices.values()][0]?.client).toBeNull();
    expect(done).toMatchObject({ clients: 0, fees: 0, left: 1 });
    // Still asked next time, and an answer is remembered.
    await bring(found([client('Oak')]), {
      change: { Oak: { client: { to: 'known', orgKey: 'xero.b' }, fee: true } },
    });
    expect((await feesIn(db, MONTH, NOW)).get('xero.b')?.fee?.pence).toBe(10_000);
    const again = await planImport(db, found([client('Oak')]), null, MONTH, NOW);
    expect(again.rows[0]?.match).toEqual({ kind: 'matched', key: 'xero.b', basis: 'confirmed' });
  });
  it('leaves out archived clients and prospects, and remembers what was left out', async () => {
    const f = found([client('Oak', { state: 'archived' }), client('Elm')]);
    const { done } = await bring(f, { change: { Elm: { client: { to: 'leave' } } } });
    expect(done).toMatchObject({ clients: 0, left: 2 });
    const plan = await planImport(db, f, null, MONTH, NOW);
    expect(plan.rows.map((r) => firstChoice(plan, r, {}).client)).toEqual([
      { to: 'leave' },
      { to: 'leave' },
    ]);
  });
  it('keeps nothing that a client left out pays, whoever left it out', async () => {
    const full = (name: string, more: Partial<FoundClient> = {}) =>
      client(name, {
        externalId: 'C-77',
        tradingAs: 'Acorns',
        company: '01234567',
        type: 'Limited company',
        services: ['Payroll'],
        revenue: [{ kind: 'invoiced', pence: 500_000 }],
        doubts: [{ why: 'service-twice', service: 'Accounts' }],
        ...more,
      });
    const bare = {
      externalId: null,
      tradingAs: null,
      type: null,
      terms: [],
      services: [],
      revenue: [],
      doubts: [],
    };
    const f = found([full('Oak', { state: 'archived' }), full('Elm', { company: null })]);
    await bring(f, { change: { Elm: LEAVE } });
    const kept = await db.getAll('directory');
    expect(kept.map((e) => e.found.name).sort()).toEqual(['Elm', 'Oak']);
    for (const e of kept) expect(e.found).toMatchObject(bare);
    // The same when it was brought in at first.
    await bring(found([full('Ash', { company: null })]), { now: NOW + 1 });
    expect((await db.getAll('directory')).find((e) => e.orgKey)?.found.services).toEqual([
      'Payroll',
    ]);
    await bring(found([full('Ash', { company: null })]), { now: NOW + 2, change: { Ash: LEAVE } });
    expect(JSON.stringify(await db.getAll('directory'))).not.toMatch(/Payroll|500000|Acorns|C-77/);
    // Brought in after all, it is all there again.
    const back = await planImport(db, f, null, MONTH, NOW + 3);
    const elm = back.rows.find((r) => r.found.name === 'Elm') as never;
    expect(firstChoice(back, elm, {}).client).toEqual({ to: 'leave' });
    await bring(f, { now: NOW + 3, change: { Elm: { client: { to: 'new' } } } });
    const elmNow = (await db.getAll('directory')).find((e) => e.found.name === 'Elm');
    expect(elmNow?.found.services).toEqual(['Payroll']);
    expect(elmNow).not.toHaveProperty('mark');
  });
  it('knows two clients with one name again, with or without a column of company numbers', async () => {
    for (const unread of [{}, { companyUnread: true as const }]) {
      db = await openMirrorDB(`mirror-smiths-${Object.keys(unread).length}`);
      const smith = (n: number, pence: number) =>
        client('Smith', { key: `name:smith|#${n}`, terms: [term({ pence })], ...unread });
      const first = await planImport(
        db,
        found([smith(1, 10_000), smith(2, 5_000)]),
        null,
        MONTH,
        NOW,
      );
      const [one, two] = first.rows as [Row, Row];
      await applyImport(
        db,
        first,
        new Map([
          [one.id, { client: { to: 'new' }, fee: true, expected: false }],
          [two.id, { client: { to: 'leave' }, fee: false, expected: false }],
        ]),
        {},
        { now: NOW },
      );
      // In the other order, and still each is itself.
      const again = await planImport(
        db,
        found([smith(1, 5_000), smith(2, 10_000)]),
        null,
        MONTH,
        NOW + 1,
      );
      expect(again.rows.map((r) => [r.entry?.left ?? false, r.was !== null])).toEqual([
        [true, false],
        [false, true],
      ]);
    }
  });
  it('refuses someone who is not the owner', async () => {
    await db.put('meta', { id: 'p', key: 'k', role: 'member', joinedAt: NOW }, 'practice');
    await expect(planImport(db, found([client('Oak')]), null, MONTH, NOW)).rejects.toBeInstanceOf(
      NotOwnerError,
    );
  });
  it('keeps two practices from the same software apart', async () => {
    await bring(found([client('Oak', { key: 'id:1' })], { practice: { id: 'a', name: 'A' } }));
    await bring(found([client('Elm', { key: 'id:1' })], { practice: { id: 'b', name: 'B' } }));
    expect((await db.getAll('directory')).map((e) => e.found.name).sort()).toEqual(['Elm', 'Oak']);
  });
});

describe('fees', () => {
  it('never uses one that is only partly known, nor makes an unknown one nothing', async () => {
    const { plan, choices } = await bring(
      found([
        client('Oak', { terms: [term({ name: 'A' }), term({ name: 'B', pence: null })] }),
        client('Elm', { terms: [term({ name: 'A' })], services: ['Payroll'] }),
        client('Ash', { doubts: [{ why: 'service-twice', service: 'A' }] }),
        client('Fir', { terms: [], revenue: [{ kind: 'invoiced', pence: 500_000 }] }),
      ]),
    );
    expect([...choices.values()].map((c) => c.fee)).toEqual([false, false, false, false]);
    for (const c of ['Oak', 'Elm', 'Ash', 'Fir']) expect(await fee(c)).toBeNull();
    expect(
      feeChange(
        plan,
        plan.rows[3] as never,
        choices.get('') ?? { client: null, expected: false },
        {},
      ),
    ).toEqual({ kind: 'unknown' });
  });
  it('counts typical quantities only when the person says so', async () => {
    const terms = [
      term({ name: 'Accounts' }),
      term({ id: 'p', name: 'Payslips', basis: 'unit', pence: 500, quantity: 10, varies: true }),
    ];
    await bring(found([client('Oak', { terms })]));
    expect(await fee('Oak')).toBe(10_000);
    await bring(found([client('Oak', { terms })]), {
      change: {
        Oak: {
          client: { to: 'known', orgKey: (await named()).get('Oak') as string },
          fee: true,
          expected: true,
        },
      },
    });
    expect(await fee('Oak')).toBe(15_000);
  });
  it('divides the fee between services that are plain, and those the person named', async () => {
    const f = found([
      client('Oak', {
        terms: [
          term({ name: 'Payroll', pence: 4_000 }),
          term({ name: 'VAT Returns', pence: 3_000, frequency: 'quarterly' }),
        ],
      }),
    ]);
    await bring(f);
    const parts = async () =>
      (await feesIn(db, MONTH, NOW)).get((await named()).get('Oak') as string)?.parts;
    expect(await parts()).toEqual([{ service: 'payroll', pence: 4_000 }]);
    await bring(f, { said: { 'vat returns': 'bookkeeping' }, now: NOW + 1 });
    expect(await parts()).toEqual([
      { service: 'payroll', pence: 4_000 },
      { service: 'bookkeeping', pence: 1_000 },
    ]);
  });
  it('follows a fee that changed in the source from this month, keeping earlier months', async () => {
    await bring(found([client('Oak')]));
    const { done } = await bring(found([client('Oak', { terms: [term({ pence: 12_000 })] })]), {
      month: '2027-02',
      now: Date.UTC(2027, 1, 3),
    });
    expect(done.fees).toBe(1);
    expect(await fee('Oak', '2026-12')).toBe(10_000);
    expect(await fee('Oak', '2027-01')).toBe(10_000);
    expect(await fee('Oak', '2027-02')).toBe(12_000);
  });
  it('keeps a fee the person gave, says so, and replaces it only when told to', async () => {
    await bring(found([client('Oak')]));
    const key = (await named()).get('Oak') as string;
    await setFee(db, key, 9_000, MONTH);
    const f = found([client('Oak', { terms: [term({ pence: 12_000 })] })]);
    const { plan, choices } = await bring(f);
    const [row] = plan.rows;
    expect(feeChange(plan, row as never, choices.get(row?.id ?? '') as Choice, {})).toEqual({
      kind: 'conflict',
      pence: 12_000,
      part: false,
      from: 9_000,
      by: 'you',
    });
    expect(await fee('Oak')).toBe(9_000);
    await bring(f, { change: { Oak: { client: { to: 'known', orgKey: key }, fee: true } } });
    expect(await fee('Oak')).toBe(12_000);
  });
  it('does not bring back a fee the person took away', async () => {
    await bring(found([client('Oak')]));
    await setFee(db, (await named()).get('Oak') as string, null, MONTH);
    await bring(found([client('Oak')]));
    expect(await fee('Oak')).toBeNull();
  });
  it('knows prices that start later or changed before, and lets the person overrule them', async () => {
    const line = (pence: number, from: string, to: string | null) =>
      term({ id: from, name: 'Payroll', pence, from, to, dated: true });
    await bring(
      found([
        client('Oak', {
          terms: [
            line(5_000, '2026-04-01', '2026-10-31'),
            line(6_000, '2026-11-01', '2027-03-31'),
            line(7_000, '2027-04-01', null),
          ],
        }),
      ]),
    );
    expect(
      await Promise.all(['2026-09', '2026-12', '2027-03', '2027-04'].map((m) => fee('Oak', m))),
    ).toEqual([5_000, 6_000, 6_000, 7_000]);
    await setFee(db, (await named()).get('Oak') as string, 6_500, '2027-01');
    expect(await Promise.all(['2026-12', '2027-01', '2027-04'].map((m) => fee('Oak', m)))).toEqual([
      6_000, 6_500, 6_500,
    ]);
  });
  it('gives one fee to a client that is two entries', async () => {
    for (const k of ['xero.a', 'sage.b']) await ensureClient(db, k, NOW);
    await setLabel(db, 'xero.a', 'Oak');
    await linkClients(db, 'xero.a', 'sage.b', 'one');
    // After the link, which is made at the moment the test runs.
    await bring(found([client('Oak')]), { now: Date.now() + 1 });
    const fees = await feesIn(db, MONTH, NOW);
    expect([...fees].flatMap(([k, f]) => (f.fee ? [[k, f.fee.pence]] : []))).toEqual([
      ['xero.a', 10_000],
    ]);
  });
  it('says when another import already gave a different fee', async () => {
    await bring(found([client('Oak')]));
    const other = found([client('Oak', { terms: [term({ pence: 8_000 })] })], { source: 'sodium' });
    const { plan, choices } = await bring(other);
    const [row] = plan.rows;
    expect(feeChange(plan, row as never, choices.get(row?.id ?? '') as Choice, {})).toMatchObject({
      kind: 'conflict',
      by: 'import',
    });
    expect(await fee('Oak')).toBe(10_000);
  });
  it('keeps the fee of a client the source no longer has, unless told to end it', async () => {
    await bring(found([client('Oak'), client('Elm')]));
    const next = { month: '2027-01', now: Date.UTC(2027, 0, 5) };
    const { plan } = await bring(found([client('Elm')]), next);
    expect(plan.gone.map((e) => e.found.name)).toEqual(['Oak']);
    expect(await fee('Oak', '2027-01')).toBe(10_000);
    await bring(found([client('Elm')]), { ...next, endFees: true });
    expect(await fee('Oak', '2027-01')).toBeNull();
    expect(await fee('Oak', '2026-12')).toBe(10_000);
    const partly = await planImport(db, found([], { complete: false }), null, '2027-01', NOW);
    expect(partly.gone).toEqual([]);
  });
});

const known = async (key: string, label?: string) => {
  await ensureClient(db, key, NOW);
  if (label) await setLabel(db, key, label);
};
const to = (orgKey: string) => ({ client: { to: 'known' as const, orgKey } });
const LEAVE = { client: { to: 'leave' as const } };

describe('reading the same clients under other keys', () => {
  const list = (key: (n: string) => string, more: Partial<FoundClient> = {}) =>
    found(['Oak', 'Elm'].map((n) => client(n, { key: key(n), externalId: null, ...more })));
  it('knows them once an ID is added, and never ends their fees', async () => {
    await bring(list((n) => `name:${n.toLowerCase()}|`));
    const { plan, done } = await bring(
      list((n) => `id:${n}`),
      { endFees: true },
    );
    expect(plan.gone).toEqual([]);
    expect(done).toMatchObject({ created: 0, fees: 0 });
    expect([await fee('Oak'), await fee('Elm')]).toEqual([10_000, 10_000]);
    // The new entries take the place of the old ones.
    expect((await db.getAll('directory')).map((e) => e.found.key).sort()).toEqual([
      'id:Elm',
      'id:Oak',
    ]);
    // An unchanged fee is not written again, and one that changed is followed.
    await bring(list((n) => `co:${n}`, { terms: [term({ pence: 12_000 })] }));
    expect(await fee('Oak')).toBe(12_000);
  });
  it('does not say a client is gone while it is being asked about', async () => {
    await bring(found([client('Oak', { key: 'name:oak|' })]));
    const two = found([client('Oak', { key: 'id:1' }), client('Oak', { key: 'id:2' })]);
    const plan = await planImport(db, two, null, MONTH, NOW);
    expect(plan.rows.map((r) => r.match.kind)).toEqual(['unsure', 'unsure']);
    expect(plan.gone).toEqual([]);
  });
  it('does not say a client is gone once a row is given to it', async () => {
    await bring(found([client('Oak Barn')]));
    const plan = await planImport(db, found([client('Birch')]), null, MONTH, NOW);
    const oak = plan.gone[0]?.orgKey as string;
    const first = firstChoices(plan, {});
    expect(stillGone(plan, first)).toHaveLength(1);
    const next = withClient(plan, first, plan.rows[0] as never, to(oak).client, {});
    expect(stillGone(plan, next)).toEqual([]);
    await applyImport(db, plan, next, {}, { now: NOW, endFees: true });
    expect((await feesIn(db, MONTH, NOW)).get(oak)?.fee?.pence).toBe(10_000);
    expect(await db.getAll('directory')).toHaveLength(1);
  });
  it('tells clients with one name apart by all they say, not by their order', async () => {
    const smith = (type: string, pence: number, n: number) =>
      client('J Smith', {
        key: n === 1 ? 'name:j smith|' : `name:j smith|#${n}`,
        externalId: null,
        type,
        terms: [term({ pence })],
      });
    await bring(found([smith('Builder', 10_000, 1), smith('Landlord', 30_000, 2)]));
    const of = async () =>
      (await db.getAll('directory')).map((e) => [e.found.type, e.orgKey]).sort();
    const before = await of();
    const { done } = await bring(
      found([smith('Landlord', 30_000, 1), smith('Builder', 10_000, 2)]),
    );
    expect(done).toMatchObject({ created: 0, fees: 0, clients: 2 });
    expect(await of()).toEqual(before);
    // One whose details changed as well is asked about.
    const plan = await planImport(
      db,
      found([smith('Landlord', 35_000, 1), smith('Builder', 10_000, 2)]),
      null,
      MONTH,
      NOW,
    );
    expect(plan.rows.map((r) => r.match.kind)).toEqual(['unsure', 'matched']);
  });
});

describe('two rows for one client', () => {
  const two = (a = 10_000, b = 5_000) =>
    found([
      client('Oak', { terms: [term({ name: 'Payroll', pence: a })] }),
      client('Oak Rent', { terms: [term({ name: 'Payroll', pence: b })] }),
    ]);
  it('adds their fees only when told to, and gives the same each time', async () => {
    await known('xero.a', 'Smith');
    const plan = await planImport(db, two(), null, MONTH, NOW);
    const [oak, rent] = plan.rows as [never, never];
    let choices = withClient(plan, firstChoices(plan, {}), oak, to('xero.a').client, {});
    choices = withClient(plan, choices, rent, to('xero.a').client, {});
    expect([...choices.values()].map((c) => c.fee)).toEqual([true, false]);
    expect(shared(plan, choices).get('xero.a')).toHaveLength(2);
    await applyImport(db, plan, choices, {}, { now: NOW });
    expect(await fee('Smith')).toBe(10_000);
    // Read again, the second fee is still not used.
    expect((await bring(two(), { now: NOW + 1 })).done.fees).toBe(0);
    await bring(two(), { now: NOW + 2, change: { 'Oak Rent': { fee: true } } });
    expect(await fee('Smith')).toBe(15_000);
    for (const n of [3, 4, 5]) {
      const { done, choices: at } = await bring(two(), { now: NOW + n });
      expect(done.fees).toBe(0);
      expect([...at.values()].map((c) => c.fee)).toEqual([true, true]);
    }
    expect((await feesIn(db, MONTH, NOW)).get('xero.a')?.parts).toEqual([
      { service: 'payroll', pence: 15_000 },
    ]);
    // One of them changes, then one goes.
    await bring(two(12_000), { now: NOW + 6 });
    expect(await fee('Smith')).toBe(17_000);
    const rest = found(two(12_000).clients.slice(0, 1));
    await bring(rest, { now: NOW + 7 });
    expect(await fee('Smith')).toBe(17_000);
  });
  it('takes one of them away when it moves to another client', async () => {
    await known('xero.a', 'Smith');
    const both = {
      Oak: { ...to('xero.a'), fee: true },
      'Oak Rent': { ...to('xero.a'), fee: true },
    };
    await bring(two(), { change: both });
    expect(await fee('Smith')).toBe(15_000);
    await known('xero.b', 'Jones');
    await bring(two(), {
      now: NOW + 1,
      change: { 'Oak Rent': { ...to('xero.b'), fee: true } },
    });
    expect([await fee('Smith'), await fee('Jones')]).toEqual([10_000, 5_000]);
  });
});

describe('changing an answer', () => {
  const oak = () => found([client('Oak')]);
  it('moves a row and leaves nothing behind', async () => {
    await bring(oak());
    await known('xero.a', 'Smith');
    await bring(oak(), { now: NOW + 1, change: { Oak: { ...to('xero.a'), fee: true } } });
    expect([...(await named()).keys()]).toEqual(['Smith']);
    expect(await fee('Smith')).toBe(10_000);
    expect((await feesIn(db, MONTH, NOW)).size).toBe(1);
  });
  it('takes its fee back from a client seen on a page when the row was another’s', async () => {
    await known('xero.a', 'Smith');
    await known('xero.b', 'Jones');
    await bring(oak(), { change: { Oak: { ...to('xero.a'), fee: true } } });
    await bring(oak(), { now: NOW + 1, change: { Oak: { ...to('xero.b'), fee: true } } });
    expect([await fee('Smith'), await fee('Jones')]).toEqual([null, 10_000]);
    expect((await named()).size).toBe(2);
  });
  it('removes a client that is left out and was never used, and ends the fee of one that was', async () => {
    await known('xero.a', 'Elm');
    await bring(found([client('Oak'), client('Elm')]));
    await bring(found([client('Oak'), client('Elm')]), {
      month: '2027-02',
      now: Date.UTC(2027, 1, 2),
      change: { Oak: LEAVE, Elm: LEAVE },
    });
    expect([...(await named()).keys()]).toEqual(['Elm']);
    expect([await fee('Elm', '2027-01'), await fee('Elm', '2027-02')]).toEqual([10_000, null]);
    expect(await removeImport(db, 'file||')).toMatchObject({ kept: 0 });
  });
  it('keeps a client the person said they were working on, and nothing else about', async () => {
    await bring(oak());
    const [client] = await db.getAll('clients');
    if (!client) throw new Error('no client');
    const { orgKey } = client;
    const beats = Array.from({ length: 5_001 }, (_, ts) => ({ kind: 'checkpoint' as const, ts }));
    const tx = db.transaction('observations', 'readwrite');
    for (const beat of beats) tx.store.add(beat);
    tx.store.add({ kind: 'working', ts: NOW, tabId: 1, provider: 'engager', orgKey });
    await tx.done;
    expect(await removeImport(db, 'file||')).toEqual({ clients: 0, kept: 1 });
    expect(await db.getAll('clients')).toHaveLength(1);
  });
  it('removes a client two imports had once neither has it', async () => {
    await bring(oak());
    const live = found([client('Oak')], { source: 'sodium' });
    await bring(live);
    expect(await db.getAll('clients')).toHaveLength(1);
    expect(await removeImport(db, 'file||')).toEqual({ clients: 0, kept: 0 });
    expect(await removeImport(db, 'sodium||')).toEqual({ clients: 1, kept: 0 });
    expect(await db.getAll('clients')).toEqual([]);
    expect(await db.getAll('fees')).toEqual([]);
  });
  it('keeps the person’s fee when they only say who a row is', async () => {
    await known('xero.a', 'Harrison Joinery');
    await setFee(db, 'xero.a', 12_000, MONTH);
    const plan = await planImport(db, found([client('Harrisson Joinery')]), null, MONTH, NOW);
    const first = firstChoices(plan, {});
    expect([...first.values()]).toEqual([{ client: null, fee: false, expected: false }]);
    const next = withClient(plan, first, plan.rows[0] as never, to('xero.a').client, {});
    expect([...next.values()][0]?.fee).toBe(false);
    await applyImport(db, plan, next, {}, { now: NOW });
    expect(await fee('Harrison Joinery')).toBe(12_000);
  });
  it('does not offer a fee again once it was refused, until it changes', async () => {
    await bring(oak(), { change: { Oak: { fee: false } } });
    const again = await bring(oak(), { now: NOW + 1 });
    expect([...again.choices.values()][0]?.fee).toBe(false);
    expect(await fee('Oak')).toBeNull();
    await bring(found([client('Oak', { terms: [term({ pence: 11_000 })] })]), { now: NOW + 2 });
    expect(await fee('Oak')).toBe(11_000);
  });
  it('brings in a prospect that becomes a client, and not one the person left out', async () => {
    const all = (state: 'prospect' | 'active') =>
      found([client('Oak', { state }), client('Elm', { state: 'active' })]);
    await bring(all('prospect'), { change: { Elm: LEAVE } });
    const { done } = await bring(all('active'), { now: NOW + 1 });
    expect(done).toMatchObject({ created: 1, left: 1 });
    expect([...(await named()).keys()]).toEqual(['Oak']);
  });
});

describe('a fee that has ended in the source', () => {
  const ended = [term({ name: 'Payroll', to: '2026-11-30' })];
  it.each([
    ['file', ended],
    ['file', [term({ name: 'Payroll', state: 'ended' })]],
    ['sodium', []],
  ] as const)('is offered to be ended, and only then is (%s)', async (source, terms) => {
    const of = (t: readonly Term[]) => found([client('Oak', { terms: [...t] })], { source });
    await bring(of([term({ name: 'Payroll' })]));
    const { plan, choices } = await bring(of(terms), { now: NOW + 1 });
    const [row] = plan.rows as [never];
    expect(feeChange(plan, row, [...choices.values()][0] as Choice, {})).toEqual({
      kind: 'end',
      from: 10_000,
    });
    expect(await fee('Oak')).toBe(10_000);
    await bring(of(terms), { now: NOW + 2, change: { Oak: { fee: true } } });
    expect(await fee('Oak')).toBeNull();
    const last = await planImport(db, of(terms), null, MONTH, NOW + 3);
    expect(
      feeChange(last, last.rows[0] as never, firstChoice(last, last.rows[0] as never, {}), {}),
    ).toEqual({
      kind: 'unknown',
    });
  });
  it('is not taken as ended when a file has no fees in it', async () => {
    await bring(found([client('Oak')]));
    const plan = await planImport(db, found([client('Oak', { terms: [] })]), null, MONTH, NOW);
    const [row] = plan.rows as [never];
    expect(feeChange(plan, row, firstChoice(plan, row, {}), {})).toEqual({ kind: 'unknown' });
  });
});

describe('storing all of it or none', () => {
  it('refuses a review that something has changed under', async () => {
    const f = found([client('Oak')]);
    const [a, b] = [
      await planImport(db, f, null, MONTH, NOW),
      await planImport(db, f, null, MONTH, NOW),
    ];
    await applyImport(db, a, firstChoices(a, {}), {}, { now: NOW });
    await expect(applyImport(db, b, firstChoices(b, {}), {}, { now: NOW })).rejects.toBeInstanceOf(
      StaleError,
    );
    expect(await db.getAll('clients')).toHaveLength(1);
    // A fee typed while the review was open.
    const next = found([client('Oak', { terms: [term({ pence: 9_000 })] })]);
    const open = await planImport(db, next, null, MONTH, NOW);
    await setFee(db, (await named()).get('Oak') as string, 25_000, MONTH);
    await expect(applyImport(db, open, firstChoices(open, {}), {})).rejects.toBeInstanceOf(
      StaleError,
    );
    expect(await fee('Oak')).toBe(25_000);
  });
  it('keeps nothing when it fails part way', async () => {
    const plan = await planImport(
      db,
      found([client('Oak'), client('Elm', { type: (() => 0) as never })]),
      null,
      MONTH,
      NOW,
    );
    await expect(applyImport(db, plan, firstChoices(plan, {}), {}, { now: NOW })).rejects.toThrow();
    for (const s of ['clients', 'fees', 'facts', 'directory'] as const)
      expect(await db.getAll(s)).toEqual([]);
    expect(await importSources(db)).toEqual([]);
  });
  it('takes a service with the name of something built in', async () => {
    await bring(found([client('Oak', { terms: [term({ name: 'Constructor' })] })]));
    expect(await fee('Oak')).toBe(10_000);
  });
});

describe('answers that have to last', () => {
  /** Later than anything the person says in a test, which is dated by the real clock. */
  const AFTER = Date.now() + 60_000;
  const sodium = (clients: FoundClient[]) => found(clients, { source: 'sodium' });
  const paid = async (key: string, month = MONTH) =>
    (await feesIn(db, month, NOW)).get(key)?.fee?.pence ?? null;
  const again = async (f: Found, now: number, month = MONTH) => {
    const before = [await db.getAll('facts'), await db.getAll('fees')];
    const read = await bring(f, { now, month });
    expect([await db.getAll('facts'), await db.getAll('fees')]).toEqual(before);
    return read;
  };

  it('keeps a namesake that is not answered when the list is in another order', async () => {
    const smith = (type: string, pence: number, n: number) =>
      client('J Smith', {
        key: `name:j smith|${n > 1 ? `#${n}` : ''}`,
        externalId: null,
        type,
        terms: [term({ pence })],
      });
    await bring(found([smith('Sole trader', 10_000, 1), smith('Landlord', 30_000, 2)]));
    const next = found([smith('Landlord', 35_000, 1), smith('Sole trader', 10_000, 2)]);
    const { plan } = await bring(next, { now: NOW + 1 });
    expect(plan.rows.map((r) => r.match.kind)).toEqual(['unsure', 'matched']);
    expect([...(await feesByClient(db, MONTH, NOW)).values()].sort()).toEqual([10_000, 30_000]);
    expect((await db.getAll('directory')).map((e) => e.found.type).sort()).toEqual([
      'Landlord',
      'Sole trader',
    ]);
    // Answered later, it is the same client and nothing is left over.
    const landlord = (await db.getAll('directory')).find((e) => e.found.type === 'Landlord');
    const open = await planImport(db, next, null, MONTH, NOW + 2);
    await applyImport(
      db,
      open,
      new Map([
        ...firstChoices(open, {}),
        [
          open.rows[0]?.id as string,
          { ...to(landlord?.orgKey as string), fee: true, expected: false },
        ],
      ]),
      {},
      { now: NOW + 2 },
    );
    expect([...(await feesByClient(db, MONTH, NOW)).values()].sort()).toEqual([10_000, 35_000]);
    expect(await db.getAll('directory')).toHaveLength(2);
  });

  it('knows a typed fee is the one that counts after two entries are joined', async () => {
    await known('xero.a', 'Oak');
    await setFee(db, 'xero.a', 9_000, MONTH);
    await known('sage.b', 'Oak Sage');
    const f = (pence: number) => found([client('Oak Farm', { terms: [term({ pence })] })]);
    await bring(f(10_000), { change: { 'Oak Farm': { ...to('sage.b'), fee: true } } });
    await bring(f(11_000), { month: '2027-01', now: NOW + 1 });
    await linkClients(db, 'sage.b', 'xero.a', 'one');
    const read = await again(f(11_000), AFTER + 2, '2027-01');
    expect(read.plan.fees.get('xero.a')).toMatchObject({ pence: 9_000, source: null });
    expect(await paid('xero.a', '2027-01')).toBe(9_000);
  });
  it('leaves two fees that the person added up as they are', async () => {
    await known('xero.a', 'Oak');
    await setFee(db, 'xero.a', 9_000, MONTH);
    await known('sage.b', 'Oak Sage');
    const f = found([client('Oak Farm')]);
    await bring(f, { change: { 'Oak Farm': { ...to('sage.b'), fee: true } } });
    await linkClients(db, 'sage.b', 'xero.a', 'two');
    expect(await paid('xero.a')).toBe(19_000);
    await again(f, AFTER + 1);
    expect(await paid('xero.a')).toBe(19_000);
    // Kept once, it is not asked about each time.
    const plan = await planImport(db, f, null, MONTH, AFTER + 2);
    expect(
      refusedBefore(plan, plan.rows[0] as never, firstChoice(plan, plan.rows[0] as never, {}), {}),
    ).toBe(true);
  });
  it('does not add up two rows that the person said are one fee', async () => {
    const f = (oak = 10_000, farm = 11_000) =>
      found([
        client('Oak', { terms: [term({ pence: oak })] }),
        client('Oak Farm', { terms: [term({ pence: farm })] }),
      ]);
    await bring(f());
    const by = await named();
    const [oak, farm] = [by.get('Oak') as string, by.get('Oak Farm') as string];
    await linkClients(db, farm, oak, 'one');
    expect(await paid(oak)).toBe(10_000);
    await again(f(), AFTER + 1);
    expect(await paid(oak)).toBe(10_000);
    // Only the one that counts is followed.
    await bring(f(12_000, 11_000), { now: AFTER + 2 });
    expect(await paid(oak)).toBe(12_000);
    await bring(f(12_000, 14_000), { now: AFTER + 3 });
    expect(await paid(oak)).toBe(12_000);
  });
  it('gives a client its own fee back when it is parted from another', async () => {
    await known('xero.a', 'Oak');
    await known('sage.b', 'Oak Sage');
    const f = (pence = 10_000) => found([client('Oak Farm', { terms: [term({ pence })] })]);
    await bring(f(), { change: { 'Oak Farm': { ...to('sage.b'), fee: true } } });
    await linkClients(db, 'sage.b', 'xero.a', 'one');
    await again(f(), AFTER + 1);
    const link = (await db.getAll('facts')).find((x) => x.kind === 'link');
    await withdraw(db, [link?.id as string]);
    const { plan, choices } = await again(f(), AFTER + 2);
    expect(plan.rows[0]?.was).toBe('sage.b');
    expect(feeChange(plan, plan.rows[0] as never, [...choices.values()][0] as Choice, {})).toEqual({
      kind: 'same',
      pence: 10_000,
    });
    expect([await paid('xero.a'), await paid('sage.b')]).toEqual([null, 10_000]);
  });

  it('keeps counting usual quantities once the person has said to', async () => {
    const f = found([
      client('Oak', {
        terms: [
          term({ name: 'Accounts' }),
          term({ name: 'Payslips', basis: 'unit', pence: 500, quantity: 10, varies: true }),
        ],
      }),
    ]);
    await bring(f, { change: { Oak: { fee: true, expected: true } } });
    expect(await fee('Oak')).toBe(15_000);
    const { choices } = await again(f, NOW + 1);
    expect([...choices.values()][0]).toMatchObject({ fee: true, expected: true });
    expect(await fee('Oak')).toBe(15_000);
  });

  it('lets a page go when the client it was joined to is left out', async () => {
    const seen = await orgKey(await deviceKey(db), 'companies_house', '01234567');
    const f = found([client('Oak', { company: '01234567' })]);
    await bring(f);
    await known(seen);
    expect(await joinCompany(db, seen, '01234567', NOW)).toBe(true);
    await bring(f, { now: NOW + 1, change: { Oak: LEAVE } });
    expect((await clientLinks(db)).size).toBe(0);
    expect((await db.getAll('clients')).map((c) => c.orgKey)).toEqual([seen]);
    // Brought back, it is that client.
    const { plan } = await bring(f, { now: NOW + 2, change: { Oak: { ...to(seen), fee: true } } });
    expect(plan.known.has(seen)).toBe(true);
    expect(await paid(seen)).toBe(10_000);
  });

  it('keeps what another import gave when one is removed', async () => {
    const seen = await orgKey(await deviceKey(db), 'companies_house', '01234567');
    const oak = (pence: number) => client('Oak', { company: '01234567', terms: [term({ pence })] });
    await bring(found([oak(10_000)]));
    await known(seen);
    await joinCompany(db, seen, '01234567', NOW);
    await bring(sodium([oak(12_000)]), { now: NOW + 1, change: { Oak: { fee: true } } });
    await removeImport(db, 'file||');
    expect(await fee('Oak')).toBe(12_000);
    expect((await clientLinks(db)).size).toBe(1);
    await removeImport(db, 'sodium||');
    expect((await clientLinks(db)).size).toBe(0);
  });
  it('keeps the other’s fee even when only the one removed had the company number', async () => {
    const seen = await orgKey(await deviceKey(db), 'companies_house', '01234567');
    await bring(found([client('Oak', { company: '01234567' })]));
    await known(seen);
    await joinCompany(db, seen, '01234567', NOW);
    await bring(sodium([client('Oak', { terms: [term({ pence: 12_000 })] })]), {
      now: NOW + 1,
      change: { Oak: { fee: true } },
    });
    expect(await fee('Oak')).toBe(12_000);
    await removeImport(db, 'file||');
    expect(await fee('Oak')).toBe(12_000);
    expect((await clientLinks(db)).size).toBe(0);
  });
  it('offers the fee of a second import once the first that agreed with it is gone', async () => {
    await bring(found([client('Oak')]));
    await bring(sodium([client('Oak')]), { now: NOW + 1 });
    await removeImport(db, 'file||');
    const { choices } = await bring(sodium([client('Oak')]), { now: NOW + 2 });
    expect([...choices.values()][0]?.fee).toBe(true);
    expect(await fee('Oak')).toBe(10_000);
  });
  it('brings back the fee and its division that another import had replaced', async () => {
    const pay = (pence: number) => [term({ name: 'Payroll', pence })];
    await bring(found([client('Oak', { terms: pay(10_000) })]));
    await bring(found([client('Oak', { terms: pay(11_000) })]), { month: '2027-01', now: NOW + 1 });
    await bring(sodium([client('Oak', { terms: [term({ pence: 12_000 })] })]), {
      month: '2027-01',
      now: NOW + 2,
      change: { Oak: { fee: true } },
    });
    expect(await fee('Oak', '2027-01')).toBe(12_000);
    await removeImport(db, 'sodium||');
    const oak = (await named()).get('Oak') as string;
    expect((await feesIn(db, '2027-01', NOW)).get(oak)).toMatchObject({
      fee: { pence: 11_000 },
      parts: [{ service: 'payroll', pence: 11_000 }],
    });
    expect(await fee('Oak')).toBe(10_000);
  });
  it('does not bring back an older price of its own when the other import goes', async () => {
    const later = (pence: number, june: number) => [
      term({ id: 'a', pence, from: '2026-01-01', to: '2027-05-31', dated: true }),
      term({ id: 'b', pence: june, from: '2027-06-01', dated: true }),
    ];
    await bring(found([client('Oak', { terms: later(10_000, 13_000) })]));
    await bring(sodium([client('Oak', { terms: [term({ pence: 12_000 })] })]), {
      now: NOW + 1,
      change: { Oak: { fee: true } },
    });
    await bring(found([client('Oak', { terms: [term({ pence: 11_000 })] })]), {
      now: NOW + 2,
      change: { Oak: { fee: true } },
    });
    await removeImport(db, 'sodium||');
    expect([await fee('Oak'), await fee('Oak', '2027-07')]).toEqual([11_000, 11_000]);
  });
  it('remembers what was said of a list’s prices', async () => {
    const read = { vat: 'inclusive', zeroIsFee: true } as const;
    await bring(found([client('Oak')], { read }));
    expect((await importSources(db))[0]?.read).toEqual(read);
  });
});

describe('answers given between two readings', () => {
  const AFTER = Date.now() + 60_000;
  const sodium = (clients: FoundClient[]) => found(clients, { source: 'sodium' });
  const oak = (pence: number) => client('Oak', { terms: [term({ pence })] });
  const key = async (name: string) => (await named()).get(name) as string;
  const over = async (...months: string[]) => Promise.all(months.map((m) => fee('Oak', m)));

  it('keeps a fee typed for an earlier month than the import’s first', async () => {
    await bring(found([oak(10_000)]), { month: '2027-01' });
    await setFee(db, await key('Oak'), 9_000, '2026-12');
    expect(await over('2026-12', '2027-01', '2027-06')).toEqual([9_000, 9_000, 9_000]);
    const { plan, choices } = await bring(found([oak(10_000)]), { month: '2027-01', now: AFTER });
    expect(feeChange(plan, plan.rows[0] as never, [...choices.values()][0] as Choice, {})).toEqual({
      kind: 'conflict',
      pence: 10_000,
      part: false,
      from: 9_000,
      by: 'you',
    });
    expect(await over('2026-12', '2027-01')).toEqual([9_000, 9_000]);
    // It is the person's now, and stays when the import goes.
    await removeImport(db, 'file||');
    expect((await feesIn(db, '2027-01')).size).toBe(1);
  });
  it('takes a fee away from an earlier month than the import’s first', async () => {
    await bring(found([oak(10_000)]), { month: '2027-01' });
    await setFee(db, await key('Oak'), null, '2026-12');
    expect(await over('2026-12', '2027-01')).toEqual([null, null]);
  });
  it('keeps such a fee for two entries of one client, and for one whose fee had ended', async () => {
    await bring(found([oak(10_000)]), { month: '2027-01' });
    await known('xero.a', 'Oak in Xero');
    await linkClients(db, 'xero.a', await key('Oak'), 'one');
    await setFee(db, await key('Oak'), 9_000, '2026-12');
    const shown = [...(await feesIn(db, '2027-01')).values()];
    expect(shown.map((f) => f.fee?.pence)).toEqual([9_000]);
    const ended = client('Elm', { terms: [term({ state: 'ended' })] });
    await bring(found([client('Elm')], { source: 'engager' }), { month: '2027-01' });
    await bring(found([ended], { source: 'engager' }), {
      month: '2027-01',
      now: NOW + 1,
      change: { Elm: { fee: true } },
    });
    expect(await fee('Elm', '2027-01')).toBeNull();
    await setFee(db, await key('Elm'), 7_000, '2026-12');
    expect(await fee('Elm', '2027-01')).toBe(7_000);
  });

  it('keeps a fee typed for this month when one is then typed for the month before', async () => {
    await bring(found([oak(10_000)]));
    await known('xero.a', 'Oak in Xero');
    await linkClients(db, 'xero.a', await key('Oak'), 'one');
    await setFee(db, await key('Oak'), 12_000, '2026-12');
    await setFee(db, await key('Oak'), 9_000, '2026-11');
    const paid = async (m: string) => [...(await feesIn(db, m)).values()].map((f) => f.fee?.pence);
    expect([await paid('2026-11'), await paid('2026-12'), await paid('2027-01')]).toEqual([
      [9_000],
      [12_000],
      [12_000],
    ]);
  });
  it('keeps every fee the person typed, whatever order the months came in', async () => {
    await bring(found([oak(10_000)]));
    await setFee(db, await key('Oak'), 13_000, '2027-01');
    await setFee(db, await key('Oak'), 12_000, '2026-12');
    await setFee(db, await key('Oak'), 9_000, '2026-11');
    expect(await over('2026-11', '2026-12', '2027-01')).toEqual([9_000, 12_000, 13_000]);
  });

  it('does not add back one of two fees that was passed over', async () => {
    const two = () =>
      found([
        client('Smith', { key: 'id:1', externalId: '1' }),
        client('Smith', { key: 'id:2', externalId: '2', terms: [term({ pence: 5_000 })] }),
      ]);
    await known('xero.s', 'Smith');
    await bring(two(), { change: { Smith: { ...to('xero.s'), fee: true } } });
    expect(await feesByClient(db, MONTH, NOW)).toEqual(new Map([['xero.s', 15_000]]));
    await setFee(db, 'xero.s', 9_000, MONTH);
    const plan = await planImport(db, two(), null, MONTH, AFTER);
    const choices = new Map(
      plan.rows.map((r, i) => [r.id, { ...to('xero.s'), fee: i === 0, expected: false }]),
    );
    await applyImport(db, plan, choices, {}, { now: AFTER });
    expect(await feesByClient(db, MONTH, AFTER)).toEqual(new Map([['xero.s', 10_000]]));
    const { done } = await bring(two(), { now: AFTER + 1 });
    expect(done.fees).toBe(0);
    expect(await feesByClient(db, MONTH, AFTER)).toEqual(new Map([['xero.s', 10_000]]));
  });

  it('offers a second import’s fee when the one kept instead of it goes', async () => {
    await bring(found([oak(10_000)]));
    await bring(sodium([oak(10_500)]), { now: NOW + 1 });
    expect(await fee('Oak')).toBe(10_000);
    await removeImport(db, 'file||', NOW + 2);
    expect(await fee('Oak')).toBeNull();
    await bring(sodium([oak(10_500)]), { now: NOW + 3 });
    expect(await fee('Oak')).toBe(10_500);
  });
  it('still remembers a refusal that had nothing to do with the import that goes', async () => {
    await bring(sodium([oak(10_500)]), { change: { Oak: { fee: false } } });
    await bring(found([client('Elm')]), { now: NOW + 1 });
    await removeImport(db, 'file||', NOW + 2);
    await bring(sodium([oak(10_500)]), { now: NOW + 3 });
    expect(await fee('Oak')).toBeNull();
  });

  it('keeps a changed fee when a page that had none is parted from the client', async () => {
    await bring(found([oak(10_000)]));
    await known('xero.a');
    expect(await nameAndJoin(db, 'xero.a', 'Oak', NOW + 1)).toBe(true);
    await bring(found([oak(12_000)]), { month: '2027-01', now: NOW + 2 });
    const link = (await db.getAll('facts')).find((f) => f.kind === 'link');
    await withdraw(db, [link?.id as string]);
    const paid = [...(await feesIn(db, '2027-01')).values()].map((f) => f.fee?.pence ?? null);
    expect(paid).toEqual([12_000]);
  });
  it('says that a fee is several added together', async () => {
    await known('xero.a', 'Oak in Xero');
    await setFee(db, 'xero.a', 9_000, MONTH);
    await bring(found([oak(10_000)]));
    await linkClients(db, await key('Oak'), 'xero.a', 'two');
    const { plan, choices } = await bring(found([oak(13_000)]), { now: AFTER });
    const choice = [...choices.values()][0] as Choice;
    expect(feeChange(plan, plan.rows[0] as never, choice, {})).toMatchObject({
      by: 'sum',
      from: 19_000,
    });
    expect(choice.fee).toBe(false);
  });

  it('keeps a company number that a later reading did not have', async () => {
    const seen = await orgKey(await deviceKey(db), 'companies_house', '01234567');
    await bring(sodium([client('Oak', { company: '01234567' })]));
    await bring(sodium([client('Oak', { companyUnread: true })]), { now: NOW + 1 });
    const [entry] = await db.getAll('directory');
    expect(entry?.found.company).toBe('01234567');
    expect(entry?.found).not.toHaveProperty('companyUnread');
    // Another list spells it differently, and it is still one client.
    await bring(found([client('Oak Trading Ltd', { company: '01234567' })]), { now: NOW + 2 });
    expect(await db.getAll('clients')).toHaveLength(1);
    await known(seen);
    expect(await joinCompany(db, seen, '01234567', NOW + 3)).toBe(true);
    // Read and not there, it is no longer so.
    await bring(sodium([client('Oak')]), { now: NOW + 4 });
    const kept = (await db.getAll('directory')).find((e) => e.source.startsWith('sodium'));
    expect(kept?.found.company).toBeNull();
  });

  it('does not ask again about a doubt that was answered', async () => {
    const f = (pence = 10_000) =>
      found([
        client('Oak', {
          terms: [term({ pence })],
          doubts: [{ why: 'service-both', service: 'Payroll' }],
        }),
      ]);
    const asks = async (said: Found, now: number) => {
      const plan = await planImport(db, said, null, MONTH, now);
      const row = plan.rows[0] as never;
      return !answeredBefore(plan, row, firstChoice(plan, row, {}), {});
    };
    expect(await asks(f(), NOW)).toBe(true);
    await bring(f(), { change: { Oak: { fee: true } } });
    expect(await fee('Oak')).toBe(10_000);
    expect(await asks(f(), NOW + 1)).toBe(false);
    expect(await asks(f(11_000), NOW + 1)).toBe(true);
    await bring(f(11_000), { now: NOW + 2 });
    expect(await fee('Oak')).toBe(10_000);
    expect(await asks(f(11_000), NOW + 3)).toBe(false);
  });
  it('asks about what is new beside a fee that has not changed', async () => {
    const asks = async (change: Partial<FoundClient>) => {
      const plan = await planImport(db, found([client('Oak', change)]), null, MONTH, NOW + 1);
      const row = plan.rows[0] as never;
      return !answeredBefore(plan, row, firstChoice(plan, row, {}), {});
    };
    await bring(found([client('Oak')]));
    expect(await asks({})).toBe(false);
    expect(await asks({ terms: [term(), term({ name: 'Payroll', pence: null })] })).toBe(true);
    expect(await asks({ doubts: [{ why: 'price-text', text: 'see letter' }] })).toBe(true);
    expect(await asks({ services: ['Payroll'] })).toBe(true);
  });
  it('asks again about a new client with a doubt that was only left', async () => {
    const f = found([client('Oak', { doubts: [{ why: 'service-both', service: 'Payroll' }] })]);
    await bring(f);
    expect(await fee('Oak')).toBeNull();
    const plan = await planImport(db, f, null, MONTH, NOW + 1);
    const row = plan.rows[0] as never;
    expect(answeredBefore(plan, row, firstChoice(plan, row, {}), {})).toBe(false);
  });
});

describe('feeding the figures', () => {
  it('shows clients with a fee and no time apart, and never as free', async () => {
    await bring(found([client('Oak'), client('Elm')]));
    const month = await loadProfit(db, NOW, Date.UTC(2027, 0, 2));
    const f = figures((month as ProfitMonth).profit, {});
    expect(f.feePence).toBe(20_000);
    expect(f.contributionPence).toBeNull();
    expect(f.known.clients).toBe(0);
  });
  it('uses an imported fee and its services in the margin', async () => {
    await ensureClient(db, 'xero.a', NOW);
    await setLabel(db, 'xero.a', 'Oak');
    await db.put('meta', 3_000, 'labourPence');
    await db.put('meta', MONTH, 'labourSet');
    await db.put('meta', [`xero.a|${MONTH}`], 'soleClients');
    await addFact(db, {
      kind: 'manual',
      id: 'm',
      ts: NOW,
      day: Date.UTC(2026, 11, 8),
      start: null,
      ms: 2 * 3_600_000,
      orgKey: 'xero.a',
      workflow: 'payroll',
      activity: 'payroll',
      note: '',
    } as never);
    await bring(found([client('Oak', { terms: [term({ name: 'Payroll', pence: 31_000 })] })]));
    const month = await loadProfit(db, NOW, Date.UTC(2027, 0, 2));
    expect(month?.profit.input.clients).toMatchObject([
      { client: 'xero.a', feePence: 31_000, parts: [{ service: 'payroll', pence: 31_000 }] },
    ]);
  });
});

describe('meeting a client later', () => {
  it('counts a company opened on Companies House with the one imported', async () => {
    await bring(found([client('Oak', { company: '01234567' })]));
    await ensureClient(db, 'companies_house.x', NOW);
    expect(await joinCompany(db, 'companies_house.x', '01234567', NOW)).toBe(true);
    expect(await joinCompany(db, 'companies_house.x', '01234567', NOW)).toBe(false);
    expect(await joinCompany(db, 'companies_house.x', '07654321', NOW)).toBe(false);
  });
});

describe('companies with nearly one name', () => {
  it('does not match or join a company with an LLP', async () => {
    await known('xero.a', 'Example LLP');
    const { plan } = await bring(found([client('Example Ltd')]));
    expect(plan.rows[0]?.match).toEqual({ kind: 'unsure', keys: ['xero.a'], why: 'similar' });
    await bring(found([client('Example Ltd')]), {
      change: { 'Example Ltd': { client: { to: 'new' }, fee: true } },
    });
    await known('sage.b');
    expect(await nameAndJoin(db, 'sage.b', 'Example LLP', NOW)).toBe(false);
    await known('sage.c');
    expect(await nameAndJoin(db, 'sage.c', 'Another', NOW)).toBe(false);
  });
  it('does not match or join a company seen with another number', async () => {
    const seen = await orgKey(await deviceKey(db), 'companies_house', '01111111');
    await known(seen, 'Oak');
    const { plan } = await bring(found([client('Oak Ltd', { company: '02222222' })]));
    expect(plan.rows[0]?.match).toEqual({ kind: 'none' });
    await setLabel(db, seen, '');
    expect(await nameAndJoin(db, seen, 'Oak Ltd', NOW)).toBe(false);
    expect((await clientLinks(db)).size).toBe(0);
  });
});

describe('naming a client seen on a page', () => {
  it('joins it to the one client of that name in the list, so its time meets its fee', async () => {
    await bring(found([client('Oak Trading Ltd', { tradingAs: 'Oaks' }), client('Elm')]));
    await ensureClient(db, 'xero.a', NOW);
    expect(await namesWaiting(db)).toEqual(['Elm', 'Oak Trading Ltd']);
    expect(await nameAndJoin(db, 'xero.a', 'oaks', NOW + 1)).toBe(true);
    const list = (await named()).get('Oak Trading Ltd') as string;
    expect((await clientLinks(db)).get('xero.a')).toBe(list);
    expect((await feesByClient(db, MONTH, NOW)).get(list)).toBe(10_000);
    expect(await namesWaiting(db)).toEqual(['Elm']);
  });
  it('joins nothing when there is any doubt', async () => {
    await bring(
      found([
        client('Oak', { key: '1', company: '00000001' }),
        client('Oak', { key: '2', company: '00000002' }),
        client('Elm'),
        client('Ash'),
      ]),
    );
    for (const k of ['xero.a', 'xero.b', 'xero.c', 'sage.d']) await ensureClient(db, k, NOW);
    // Two in the list have the name.
    expect(await nameAndJoin(db, 'xero.a', 'Oak', NOW)).toBe(false);
    // It has a fee of its own, which the person gave.
    await setFee(db, 'xero.b', 7_000, MONTH);
    expect(await nameAndJoin(db, 'xero.b', 'Elm', NOW)).toBe(false);
    // Another client on a page has it too.
    await setLabel(db, 'xero.c', 'Ash');
    expect(await nameAndJoin(db, 'sage.d', 'Ash', NOW)).toBe(false);
    expect((await clientLinks(db)).size).toBe(0);
    expect((await db.get('clients', 'xero.a'))?.label).toBe('Oak');
  });
});

describe('taking it out', () => {
  it('removes what came in and nothing the person gave', async () => {
    await ensureClient(db, 'xero.a', NOW);
    await ensureClient(db, 'xero.b', NOW);
    await setLabel(db, 'xero.b', 'Elm');
    await setFee(db, 'xero.b', 7_000, MONTH);
    const f = found([client('Oak'), client('Elm'), client('Ash'), client('Fir')]);
    await bring(f, { change: { Oak: { client: { to: 'known', orgKey: 'xero.a' }, fee: true } } });
    const ash = (await named()).get('Ash') as string;
    await db.add('resolutions', { start: 1, end: 2, orgKey: ash, ts: NOW });
    const out = await removeImport(db, 'file||');
    expect(out).toEqual({ clients: 2, kept: 1 });
    expect([...(await named())].sort()).toEqual([
      ['#1', 'xero.a'],
      ['Ash', ash],
      ['Elm', 'xero.b'],
    ]);
    expect(await db.getAll('fees')).toEqual([{ orgKey: 'xero.b', feePence: 7_000, set: MONTH }]);
    expect(await db.getAll('directory')).toEqual([]);
    expect(await importSources(db)).toEqual([]);
    expect(JSON.stringify(await db.getAll('facts'))).not.toContain('file||');
  });
});

describe('a large practice', () => {
  it('brings in 800 clients, and again, in a few seconds', async () => {
    const f = found(
      Array.from({ length: 800 }, (_, i) =>
        client(`Client number ${i}`, {
          terms: [
            term({ name: 'Payroll' }),
            term({ name: 'Annual accounts', frequency: 'annual' }),
          ],
        }),
      ),
    );
    const from = performance.now();
    expect((await bring(f)).done.fees).toBe(800);
    expect((await bring(f, { now: NOW + 1 })).done.fees).toBe(0);
    const at = performance.now();
    expect((await feesIn(db, MONTH, NOW)).size).toBe(800);
    expect(performance.now() - at).toBeLessThan(1_000);
    expect(performance.now() - from).toBeLessThan(15_000);
  });
});

it('knows a service only when its name is plain', () => {
  expect(
    [
      'Monthly payroll',
      'Limited Company Accounts',
      'VAT returns',
      'Management accounts',
      'Accounts and tax return',
    ].map(guessService),
  ).toEqual(['payroll', 'accounts', null, null, null]);
});

describe('clients known by the code in a page address', () => {
  const PRACTICE = { id: 'harbour/v08a361263f4a', name: 'harbour' };
  /** A client seen on a page and not named, so that only its code can tell who it is. */
  const seen = async (address: string) => {
    const page = resolvePage(address);
    const key = await orgKey(await deviceKey(db), page?.provider ?? '', page?.urlCode ?? '');
    await ensureClient(db, key, NOW);
    return key;
  };
  const matchOf = async (f: Found, software: string) =>
    (await planImport(db, f, software, MONTH, NOW)).rows[0]?.match;

  it('knows a client of a connected Senta by its page, in that practice alone', async () => {
    const id = '5f1a2b3c4d5e6f7a8b9c0d1e';
    const key = await seen(`https://harbour.senta.co/c/v/${id}`);
    const list = (practice: Found['practice']) =>
      found([client('Oak Ltd', { externalId: id })], { source: 'senta', practice });
    expect(await matchOf(list(PRACTICE), 'senta')).toMatchObject({ kind: 'matched', key });
    const other = { id: 'other/v08a361263f4a', name: 'other' };
    expect(await matchOf(list(other), 'senta')).toEqual({ kind: 'none' });
  });

  it('knows a client in a file by its page where the address has no practice in it', async () => {
    const key = await seen('https://go.ignitionapp.com/clients/1234');
    const file = found([client('Oak Ltd', { externalId: '1234' })]);
    expect(await matchOf(file, 'ignition')).toMatchObject({ kind: 'matched', key });
    expect(await matchOf(file, 'senta')).toEqual({ kind: 'none' });
  });
});
