import { agreedValue, type Term } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import {
  guessRoles,
  leftOut,
  mappingFaults,
  type Role,
  savedRoles,
  serviceOfHeading,
  withMapping,
} from './columns.ts';
import { type ReadOptions, readClients, readServiceList } from './read.ts';
import { parseCsv, type Sheet } from './sheet.ts';
import { doubtWords } from './words.ts';

// Every sheet here is made up. None is a copy of a provider's export, whose headings are not
// published, so these show how Mirror reads headings, not that it knows a provider's.
const sheet = (text: string, name = 'file.csv'): Sheet => {
  const [header = [], ...rows] = parseCsv(text);
  return { name, header, rows, lines: rows.map((_, i) => i + 2) };
};
const options: ReadOptions = {
  source: 'file',
  vat: 'exclusive',
  zeroIsFee: false,
  month: '2026-12',
};
const read = (texts: string[], change: Partial<ReadOptions> = {}, roles?: Role[][]) =>
  readClients(
    texts.map((t, i) => {
      const s = sheet(t, `file${i + 1}.csv`);
      return { sheet: s, roles: roles?.[i] ?? guessRoles(s) };
    }),
    { ...options, ...change },
  );
const monthly = (terms: Term[]) => agreedValue(terms, '2026-12').contracted?.monthlyPence ?? null;
const is = (text: string) => guessRoles(sheet(text)).map((r) => r.is);

describe('working out the columns', () => {
  it('reads a plain list', () => {
    expect(
      is('Client Name,Company Number,Status,Monthly Fee\nOak Ltd,01234567,Active,£120'),
    ).toEqual(['client-name', 'company', 'client-status', 'fee']);
  });
  it('reads a fee column for each service, with how often each is charged', () => {
    const roles = guessRoles(
      sheet(
        'ID,Client name,Payroll fee,Payroll fee period,Payroll annual fee,VAT Returns fee,VAT Returns fee period,Total annual fee\n' +
          '7,Oak,50,Monthly,600,100,Quarterly,1000',
      ),
    );
    expect(roles).toEqual([
      { is: 'client-id' },
      { is: 'client-name' },
      { is: 'fee', service: 'Payroll', every: null },
      { is: 'frequency', service: 'Payroll' },
      { is: 'skip' },
      { is: 'fee', service: 'VAT Returns', every: null },
      { is: 'frequency', service: 'VAT Returns' },
      { is: 'skip' },
    ]);
  });
  it('reads a line for each service', () => {
    expect(
      is('Client,Service,Price,Billing frequency,Start date\nOak,Payroll,50,Monthly,01/04/2026'),
    ).toEqual(['client-name', 'service', 'fee', 'frequency', 'from']);
  });
  it('never takes what was billed for what was agreed', () => {
    expect(is('Client,Revenue,Cost of Labour,Invoiced amount\nOak,100,40,100')).toEqual([
      'client-name',
      'invoiced',
      'skip',
      'skip',
    ]);
  });
  it('leaves a column of anything else alone', () => {
    expect(is('Client,Year end,Fees notes,Partner\nOak,31/03,see letter,AB')).toEqual([
      'client-name',
      'skip',
      'skip',
      'skip',
    ]);
  });
  it('says what is missing', () => {
    const s = sheet('Client,Fee\nOak,100');
    expect(mappingFaults(guessRoles(s))).toEqual([{ why: 'how-often', column: 1 }]);
    expect(mappingFaults([{ is: 'skip' }, { is: 'skip' }])).toEqual([{ why: 'no-client' }]);
    expect(mappingFaults([{ is: 'client-name' }, { is: 'client-name' }])).toEqual([
      { why: 'twice', is: 'client-name' },
    ]);
  });
  it('uses what was confirmed before, whatever order the columns are in, and keeps no values', () => {
    const roles: Role[] = [{ is: 'client-name' }, { is: 'fee', service: null, every: 'annual' }];
    const kept = withMapping([], sheet('Client,Fee\nOak Secret,100'), roles);
    expect(savedRoles(sheet('Fee,Client\n1,x'), kept)).toEqual([roles[1], roles[0]]);
    expect(savedRoles(sheet('Fee,Client,New\n1,x,y'), kept)).toBeNull();
    expect(JSON.stringify(kept)).not.toContain('Secret');
    expect(withMapping(kept, sheet('Fee,Client\n1,x'), [])).toHaveLength(1);
  });
});

describe('Mirror’s own sheets', () => {
  it('takes "Client 007" for a reference and not a name', () => {
    expect(is('Client,Name,Monthly fee\nClient 001,Oak,10\nClient 002,,20')).toEqual([
      'client-id',
      'client-name',
      'fee',
    ]);
  });
  it('reads headings written as one word', () => {
    expect(is('*ContactName,CompanyNumber\nOak,01234567')).toEqual(['client-name', 'company']);
  });
});

describe('putting clients together', () => {
  it('adds up services charged at different times', () => {
    const { clients, issues } = read([
      'Client,Service,Price,Frequency\nOak,Payroll,50,Monthly\nOak,Accounts,1200,Annually\nOak,VAT,150,Quarterly\nElm,Payroll,20,Monthly',
    ]);
    expect(clients.map((c) => [c.name, monthly(c.terms)])).toEqual([
      ['Oak', 20_000],
      ['Elm', 2_000],
    ]);
    expect(issues).toEqual([]);
  });
  it('joins a client file and a service file by the identifier, whatever the names say', () => {
    const { clients } = read([
      'Client ID,Service,Monthly fee\n1,Payroll,50\n2,Payroll,70',
      'Client ID,Client name,Company number\n1,Oak Ltd,1234567\n2,Oak Ltd,7654321',
    ]);
    expect(clients.map((c) => [c.key, c.name, c.company, monthly(c.terms)])).toEqual([
      ['id:1', 'Oak Ltd', '01234567', 5_000],
      ['id:2', 'Oak Ltd', '07654321', 7_000],
    ]);
  });
  it('does not give a fee to either of two clients with one name', () => {
    const { clients, issues } = read([
      'Client ID,Client name\n1,Oak\n2,Oak\n3,Elm',
      'Client name,Service,Monthly fee\nOak,Payroll,50\nElm,Payroll,60',
    ]);
    expect(clients.map((c) => monthly(c.terms))).toEqual([null, null, 6_000]);
    expect(issues).toEqual([{ kind: 'not-joined', where: ['file2.csv, row 2'] }]);
  });
  it('keeps two lines with one name apart and says so', () => {
    const { clients, issues } = read(['Client,Monthly fee\nOak,50\nOak,70']);
    expect(clients.map((c) => c.key)).toEqual(['name:oak|', 'name:oak|#2']);
    expect(issues).toEqual([{ kind: 'same-client', where: ['file1.csv, row 3'] }]);
  });
  it('counts a line that is there twice once', () => {
    const { clients, issues } = read([
      'Client,Service,Monthly fee\nOak,Payroll,50\nOak,Payroll,50',
    ]);
    expect(monthly(clients[0]?.terms ?? [])).toBe(5_000);
    expect(issues.map((i) => i.kind)).toEqual(['same-row']);
  });
  it('asks when one service has two prices', () => {
    const { clients } = read(['Client,Service,Monthly fee\nOak,Payroll,50\nOak,Payroll,70']);
    expect(clients[0]?.doubts).toEqual([{ why: 'service-twice', service: 'Payroll' }]);
  });
  it('leaves out totals and lines with no client', () => {
    const { clients, issues } = read(['Client,Monthly fee\nOak,50\n,20\nTotal,70']);
    expect(clients).toHaveLength(1);
    expect(issues.map((i) => i.kind).sort()).toEqual(['no-name', 'total-row']);
  });
  it('gives the same keys when read again', () => {
    const text = 'Client,Company number,Monthly fee\nOak,1234567,50\nElm,,20';
    expect(read([text]).clients).toEqual(read([text]).clients);
  });
});

describe('fees that are not known', () => {
  it('does not take an empty or a zero fee as nothing', () => {
    const { clients, issues } = read(['Client,Service,Monthly fee\nOak,Payroll,0\nElm,Payroll,']);
    expect(clients.map((c) => monthly(c.terms))).toEqual([null, null]);
    expect(issues.map((i) => i.kind)).toEqual(['zero-fee']);
    const real = read(['Client,Service,Monthly fee\nOak,Payroll,0'], { zeroIsFee: true });
    expect(monthly(real.clients[0]?.terms ?? [])).toBe(0);
  });
  it('takes an empty cell in a service’s own column as a client without the service', () => {
    const { clients } = read([
      'Client,Payroll fee,Payroll fee period,VAT fee,VAT fee period\nOak,50,Monthly,,\nElm,50,Monthly,,Quarterly\nAsh,,,,',
    ]);
    const missing = (terms: Term[]) => agreedValue(terms, '2026-12').unknown.map((u) => u.name);
    expect(clients.map((c) => [monthly(c.terms), missing(c.terms)])).toEqual([
      [5_000, []],
      // Its period is there, so only the price is missing.
      [5_000, ['VAT']],
      [null, []],
    ]);
  });
  it('says which price or period it could not read', () => {
    const { clients } = read(
      ['Client,Price,Billing frequency\nOak,ask Jo,Monthly\nElm,50,Fortnightly\nAsh,50,Monthly'],
      {},
      [
        [
          { is: 'client-name' },
          { is: 'fee', service: null, every: null },
          { is: 'frequency', service: null },
        ],
      ],
    );
    expect(clients.map((c) => c.doubts)).toEqual([
      [{ why: 'price-text', text: 'ask Jo' }],
      [{ why: 'frequency-text', text: 'Fortnightly' }],
      [],
    ]);
    expect(clients.map((c) => monthly(c.terms))).toEqual([null, null, 5_000]);
  });
  it('does not count a price in other money as pounds, or as nothing', () => {
    const { clients } = read(['Client,Monthly fee\nOak,$500\nElm,€120.50\nAsh,£50']);
    expect(clients.map((c) => c.doubts)).toEqual([
      [{ why: 'other-money', text: '$500' }],
      [{ why: 'other-money', text: '€120.50' }],
      [],
    ]);
    expect(clients.map((c) => monthly(c.terms))).toEqual([null, null, 5_000]);
    expect(doubtWords({ why: 'other-money', text: '$500' })).toContain('not in pounds');
  });
  it('goes by the money a heading says', () => {
    const text = 'Client,Monthly fee (USD),Monthly fee\nOak,500,400\nElm,100,80';
    const s = sheet(text);
    expect(guessRoles(s).map((r) => r.is)).toEqual(['client-name', 'skip', 'fee']);
    expect([...leftOut(s, guessRoles(s))]).toEqual([[1, 'other-money']]);
    expect(read([text]).clients.map((c) => monthly(c.terms))).toEqual([40_000, 8_000]);
    // Chosen all the same, its amounts are still not pounds.
    const chosen = read(['Client,Fee ($)\nOak,500'], {}, [
      [{ is: 'client-name' }, { is: 'fee', service: null, every: 'monthly' }],
    ]).clients;
    expect(chosen[0]?.doubts).toEqual([{ why: 'other-money', text: '$ 500' }]);
    expect(monthly(chosen[0]?.terms ?? [])).toBeNull();
    expect(is('Client,Fee,Invoiced ($)\nOak,500,900')).toEqual(['client-name', 'fee', 'skip']);
  });
  it('asks when a service has its price in a column of other money', () => {
    const { clients } = read([
      'Client,Bookkeeping fee per month (£),Payroll fee per month (£),Payroll fee per month ($)\nOak,300,,200\nElm,300,100,',
    ]);
    expect(clients.map((c) => c.doubts)).toEqual([[{ why: 'other-money', text: '$ 200' }], []]);
    // Payroll is a service with no known price, and not one the client does not have.
    expect(clients[0]?.terms.map((t) => [t.name, t.pence])).toEqual([
      ['Bookkeeping', 30_000],
      ['Payroll', null],
    ]);
    const single = read(['Client,Monthly fee (£),Monthly fee (€)\nElm,,500\nOak,300,']).clients;
    expect(single[0]?.doubts).toEqual([{ why: 'other-money', text: '€ 500' }]);
  });
  it('reads pounds that say so under a heading with another currency in it', () => {
    const vat = 'Client,Euro VAT return monthly fee,Bookkeeping monthly fee\nOak,£30,£300';
    expect(is(vat)).toEqual(['client-name', 'fee', 'fee']);
    expect(read([vat]).clients.map((c) => monthly(c.terms))).toEqual([33_000]);
    const both = read(['Client,Fee per month (£/€)\nOak,£300\nElm,€200']).clients;
    expect(both.map((c) => monthly(c.terms))).toEqual([30_000, null]);
    expect(both[1]?.doubts).toEqual([{ why: 'other-money', text: '€200' }]);
    expect(is('Client,CZK monthly fee\nOak,300.00')).toEqual(['client-name', 'skip']);
    // A service, and not what its fee is in.
    for (const service of ['Euro VAT return', 'PHP website', 'CAD support'])
      expect(
        monthly(
          read([`Client,${service} monthly fee,Payroll monthly fee\nOak,40,20`]).clients[0]
            ?.terms ?? [],
        ),
      ).toBe(6_000);
    const said = 'Client,Monthly fee (£/€)\nOak,300 GBP\nElm,GBP30\nAsh,£5';
    expect(read([said]).clients.map((c) => monthly(c.terms))).toEqual([30_000, 3_000, 500]);
  });
  it.each([
    'Monthly fee (GBP/EUR)',
    'Annual fee (GBP or USD)',
    'Monthly fee GBP (converted from EUR)',
  ])('does not leave out a column headed "%s" unseen', (heading) => {
    const s = sheet(`Client,${heading}\nOak,300\nElm,200`);
    const roles = guessRoles(s);
    if (roles[1]?.is === 'skip') expect([...leftOut(s, roles)]).toEqual([[1, 'maybe-a-fee']]);
    else expect(read([`Client,${heading}\nOak,300`]).clients[0]?.doubts).not.toEqual([]);
  });
  it('says so when an amount in other money is beside a fee in pounds', () => {
    const { clients } = read([
      'Client,Monthly fee,Annual fee\nOak,£300,"€9,000"\nElm,£50,£600',
      'Client,Monthly fee,Hourly rate\nAsh,£300,€90',
    ]);
    expect(clients.map((c) => c.doubts)).toEqual([
      [{ why: 'other-money', text: '€9,000' }],
      [],
      [{ why: 'other-money', text: '€90' }],
    ]);
  });
  it('says when an amount invoiced or paid is not in pounds', () => {
    const found = read([
      'Client,Service,Monthly fee,Amount invoiced\nOak,Payroll,£300,£500\nOak,Bookkeeping,£200,$900',
    ]);
    expect(found.issues).toContainEqual(expect.objectContaining({ kind: 'other-money' }));
    const s = sheet('Client,Monthly fee,Invoiced ($)\nOak,£300,500');
    expect([...leftOut(s, guessRoles(s))]).toEqual([[2, 'other-money']]);
  });
  it('remembers a column by its money too', () => {
    const then = sheet('Client,Monthly fee (€),Monthly fee\nOak,300,250');
    const now = sheet('Client,Monthly fee,Monthly fee (€)\nOak,250,300');
    const kept = withMapping([], then, guessRoles(then));
    expect(savedRoles(now, kept)?.map((r) => r.is)).toEqual(['client-name', 'fee', 'skip']);
    const usd = sheet('Client,Monthly fee,Invoiced (USD)\nOak,1,2');
    const lower = sheet('Client,Monthly Fee,Invoiced (usd)\nOak,1,2');
    expect(savedRoles(lower, withMapping([], usd, guessRoles(usd)))).not.toBeNull();
  });
  it('takes a monthly and a yearly figure as one fee when they agree, and asks when they do not', () => {
    const text = 'Client,Monthly fee,Annual fee\nOak,100,1200\nElm,100,1500\nAsh,,600';
    const { clients } = read([text]);
    expect(clients.map((c) => monthly(c.terms))).toEqual([10_000, null, 5_000]);
    expect(clients[1]?.doubts).toEqual([{ why: 'two-fees', service: null }]);
  });
  it('does not make up an amount for work charged by the hour or the unit', () => {
    const { clients } = read(
      [
        'Client,Service,Price,Basis,Quantity\nOak,Advice,90,Hourly,\nOak,Payslips,5,Per unit,12\nOak,Accounts,100,Monthly,',
      ],
      {},
      [
        [
          { is: 'client-name' },
          { is: 'service' },
          { is: 'fee', service: null, every: null },
          { is: 'basis' },
          { is: 'quantity' },
        ],
      ],
    );
    const value = agreedValue(clients[0]?.terms ?? [], '2026-12');
    expect(value.unknown.length).toBeGreaterThan(0);
    expect(value.contracted?.monthlyPence ?? 0).toBeLessThanOrEqual(10_000 + 6_000);
  });
  it('keeps invoiced money apart from fees', () => {
    const { clients } = read(['Client,Revenue\nOak,1200']);
    expect(clients[0]).toMatchObject({
      terms: [],
      revenue: [{ kind: 'invoiced', pence: 120_000 }],
    });
  });
  it('lists services that came with no price, without when the work is done', () => {
    const { clients } = read(['Client,Services\nOak,"Payroll (Monthly); VAT Returns (Quarterly)"']);
    expect(clients[0]).toMatchObject({ terms: [], services: ['Payroll', 'VAT Returns'] });
    expect(readServiceList('none')).toEqual([]);
  });
});

describe('VAT, packages, dates and states', () => {
  it('takes VAT off prices that include it', () => {
    const { clients } = read(['Client,Monthly fee\nOak,120'], { vat: 'inclusive' });
    expect(monthly(clients[0]?.terms ?? [])).toBe(10_000);
  });
  it('charges a package once, not its services as well', () => {
    const { clients } = read([
      'Client,Package,Service,Monthly fee\nOak,Gold,,300\nOak,Gold,Payroll,50\nOak,Gold,Accounts,100\nElm,Gold,Payroll,50',
    ]);
    expect(clients.map((c) => monthly(c.terms))).toEqual([30_000, 5_000]);
  });
  it('follows a price that changes', () => {
    const { clients } = read([
      'Client,Service,Monthly fee,Start date,End date\nOak,Payroll,50,01/01/2026,30/06/2026\nOak,Payroll,60,01/07/2026,',
    ]);
    const terms = clients[0]?.terms ?? [];
    expect(clients[0]?.doubts).toEqual([]);
    expect(agreedValue(terms, '2026-05').contracted?.monthlyPence).toBe(5_000);
    expect(agreedValue(terms, '2026-08').contracted?.monthlyPence).toBe(6_000);
  });
  it('knows archived clients and prospects, and services that ended', () => {
    const { clients } = read([
      'Client,Status,Service status,Service,Monthly fee\nOak,Archived,Active,Payroll,50\nElm,Prospect,Proposed,Payroll,50\nAsh,Active,On hold,Payroll,50\nFir,Active,Active,Payroll,50',
    ]);
    expect(clients.map((c) => c.state)).toEqual(['archived', 'prospect', 'active', 'active']);
    expect(clients.map((c) => monthly(c.terms))).toEqual([5_000, null, null, 5_000]);
  });
  it('reads a practice with 1,200 clients and 6,000 services quickly', () => {
    const services = ['Payroll', 'VAT', 'Accounts', 'Tax', 'Bookkeeping'];
    const rows = Array.from({ length: 1200 }, (_, i) =>
      services.map((s) => `${i},Client ${i},${s},${10 + (i % 7)},Monthly`),
    ).flat();
    const from = performance.now();
    const { clients } = read([`Client ID,Client,Service,Price,Frequency\n${rows.join('\n')}`]);
    expect(performance.now() - from).toBeLessThan(2_000);
    expect(clients).toHaveLength(1200);
    expect(monthly(clients[3]?.terms ?? [])).toBe(6_500);
  });
});

describe('never charging one thing twice', () => {
  const total = 'Client name,Monthly fee\nOak,300';
  const services = (payroll: number) =>
    `Client name,Service,Monthly fee\nOak,Bookkeeping,200\nOak,Payroll,${payroll}`;
  it('takes a client’s own fee and its services as one fee when they agree', () => {
    const { clients } = read([total, services(100)]);
    expect(monthly(clients[0]?.terms ?? [])).toBe(30_000);
    expect(clients[0]?.doubts).toEqual([]);
    expect(clients[0]?.terms.map((t) => t.name)).toEqual(['Bookkeeping', 'Payroll']);
  });
  it('asks when they do not, and adds neither to the other', () => {
    for (const texts of [
      [total, services(150)],
      ['Client name,Service,Monthly fee\nOak,,300\nOak,Bookkeeping,200\nOak,Payroll,150'],
    ]) {
      const { clients } = read(texts);
      expect(clients[0]?.doubts).toEqual([{ why: 'total-differs', pence: 30_000 }]);
      expect(monthly(clients[0]?.terms ?? [])).toBe(35_000);
    }
  });
  it('lets one fee cover services that have no price', () => {
    const { clients } = read([total, 'Client name,Service,Monthly fee\nOak,Payroll,\nOak,VAT,']);
    expect(monthly(clients[0]?.terms ?? [])).toBe(30_000);
    expect(clients[0]).toMatchObject({ doubts: [], services: ['Payroll', 'VAT'] });
    expect(agreedValue(clients[0]?.terms ?? [], '2026-12').unknown).toEqual([]);
  });
  it('takes a price with no start as the one before a later price', () => {
    const { clients } = read([
      'Client,Service,Monthly fee,Start date\nOak,Self-Assessment,50,\nOak,Self Assessment,60,01/10/2026',
    ]);
    const at = (m: string) =>
      agreedValue(clients[0]?.terms ?? [], m).contracted?.monthlyPence ?? null;
    expect(clients[0]?.doubts).toEqual([]);
    expect(['2026-09', '2026-10', '2026-12'].map(at)).toEqual([5_000, 6_000, 6_000]);
  });
  it('asks when two prices for one service are charged differently at the same time', () => {
    const { clients } = read([
      'Client,Service,Price,Frequency,Start date\nOak,Payroll,50,Monthly,\nOak,Payroll,200,Annually,01/10/2026',
    ]);
    expect(clients[0]?.doubts).toEqual([{ why: 'service-twice', service: 'Payroll' }]);
  });
  it('says so when two different lines give one service the same price', () => {
    const { clients } = read([
      'Client,Service,Annual fee,Notes\nOak,Self assessment,240,Ann\nOak,Self assessment,240,Bob',
    ]);
    expect(monthly(clients[0]?.terms ?? [])).toBe(2_000);
    expect(clients[0]?.doubts).toEqual([{ why: 'service-repeated', service: 'Self assessment' }]);
  });
  it('keeps the price being charged when another is only proposed or has stopped', () => {
    for (const state of ['Proposed', 'Draft', 'On hold', 'Ended']) {
      const { clients } = read([
        `Client,Service,Service status,Monthly fee,Start date\nOak,Payroll,Active,50,01/01/2026\nOak,Payroll,${state},60,01/12/2026\nOak,Bookkeeping,Active,200,`,
      ]);
      expect(monthly(clients[0]?.terms ?? [])).toBe(25_000);
      expect(clients[0]?.doubts).toEqual([]);
    }
  });
});

describe('what a price is for', () => {
  const one = (text: string, change: Partial<ReadOptions> = {}) => {
    const { clients } = read([text], change);
    return [monthly(clients[0]?.terms ?? []), clients[0]?.doubts.map((d) => d.why)];
  };
  it('reads how often a price for each unit is charged', () => {
    const line = 'Client,Service,Unit price,Quantity,Billing frequency\nOak,Accounts,';
    expect(one(`${line}1200,1,Annually`)).toEqual([10_000, []]);
    expect(one(`${line}100,1,Quarterly`)).toEqual([3_333, []]);
    expect(one(`${line}500,1,One off`)).toEqual([null, []]);
    expect(one(`${line}5,10,`)).toEqual([5_000, []]);
  });
  it('asks when a quantity is beside a price that nothing says is for each', () => {
    const head = 'Client,Service,Fee,Billing frequency,Fee basis,Quantity\nOak,Payslips,4,Monthly,';
    expect(one(`${head},25`)).toEqual([400, ['quantity']]);
    expect(one(`${head}Per payslip,25`)).toEqual([10_000, []]);
    expect(one(`${head}Fixed,1`)).toEqual([400, []]);
  });
  it('knows an hourly rate, and asks about a basis it does not know', () => {
    const head = 'Client,Service,Fee,Billing frequency,Fee basis\nOak,Advice,90,Monthly,';
    for (const basis of ['Hourly rate', 'Time & materials', 'Per hour'])
      expect(one(head + basis)).toEqual([null, []]);
    expect(one(`${head}Per phase of the moon`)).toEqual([9_000, ['basis-text']]);
  });
  it('uses the period in the cell, and asks when a column says another', () => {
    expect(one('Client,Fee\nOak,£1200 pa')).toEqual([10_000, []]);
    expect(one('Client,Monthly fee\nOak,£100 pcm')).toEqual([10_000, []]);
    expect(one('Client,Monthly fee\nOak,£1200/year')).toEqual([10_000, ['two-periods']]);
    expect(one('Client,Monthly fee\nOak,£90/hour')).toEqual([null, []]);
  });
  it('uses what the cell or the VAT column says about VAT', () => {
    expect(one('Client,Monthly fee\nOak,£120 inc VAT')).toEqual([10_000, []]);
    expect(one('Client,Monthly fee\nOak,£100 + VAT', { vat: 'inclusive' })).toEqual([10_000, []]);
    expect(one('Client,Monthly fee,VAT\nOak,120,Not included', { vat: 'inclusive' })).toEqual([
      12_000,
      [],
    ]);
  });
  it('takes a discount off once, as a share or an amount', () => {
    expect(one('Client,Monthly fee,Discount %\nOak,200,10')).toEqual([18_000, []]);
    expect(one('Client,Monthly fee,Discount %\nOak,200,0.1')).toEqual([18_000, []]);
    expect(one('Client,Monthly fee,Discount\nOak,200,10% off')).toEqual([18_000, []]);
    expect(one('Client,Monthly fee,Discount\nOak,200,20')).toEqual([18_000, []]);
    expect(one('Client,Monthly fee,Discount\nOak,200,loyal')).toEqual([20_000, ['discount-text']]);
    expect(
      one(
        'Client,Payroll monthly fee,VAT monthly fee,Accounts monthly fee,Discount\nOak,100,50,50,20',
      ),
    ).toEqual([20_000, ['discount-text']]);
  });
});

describe('which fee column is the one charged', () => {
  const fees = (heads: string, cells: string) => {
    const s = sheet(`Client,${heads}\nOak,${cells}`);
    const roles = guessRoles(s);
    return s.header.filter((_, i) => roles[i]?.is === 'fee');
  };
  it('leaves out earlier and proposed fees, and what is not a fee', () => {
    for (const other of [
      'Previous monthly fee',
      'Proposed monthly fee',
      'Last year fee',
      'Old fee',
      'Minimum fee',
      'VAT amount',
      'Gross amount',
      'Outstanding amount',
      'Discount amount',
      'Staff cost',
    ])
      expect([other, fees(`Monthly fee,${other}`, '200,150')]).toEqual([other, ['Monthly fee']]);
  });
  it('keeps a setup fee beside the monthly one, and out of it', () => {
    expect(fees('Monthly fee,Setup fee', '200,150')).toEqual(['Monthly fee', 'Setup fee']);
    for (const text of [
      'Client,Monthly fee,Setup fee\nOak,200,150',
      'Client,One off fee,Monthly fee\nOak,150,200',
    ]) {
      const { clients } = read([text]);
      const value = agreedValue(clients[0]?.terms ?? [], '2026-12');
      expect(value).toMatchObject({ contracted: { monthlyPence: 20_000 }, oneOffPence: 15_000 });
      expect(clients[0]?.doubts).toEqual([]);
    }
  });
  it('compares a monthly fee with the columns for each service', () => {
    const { clients } = read([
      'Client,Monthly fee,Payroll monthly fee,Bookkeeping monthly fee\nOak,150,50,100\nElm,200,50,100',
    ]);
    expect(clients.map((c) => c.doubts.map((d) => d.why))).toEqual([[], ['total-differs']]);
    expect(monthly(clients[0]?.terms ?? [])).toBe(15_000);
  });
});

describe('whose line it is', () => {
  it('keeps an LLP apart from a company with the same name', () => {
    const { clients } = read([
      'Client,Service,Monthly fee\nOak Ltd,Payroll,50\nOak LLP,Payroll,70\nOak Limited,VAT,20',
    ]);
    expect(clients.map((c) => [c.name, monthly(c.terms)])).toEqual([
      ['Oak Ltd', 7_000],
      ['Oak LLP', 7_000],
    ]);
  });
  it('does not use a line that could be for either of two clients', () => {
    const { clients, issues } = read([
      'Client ID,Client name\n1,J Smith\n2,J Smith',
      'Client name,Monthly fee\nJ Smith,30',
    ]);
    expect(clients.map((c) => [c.key, monthly(c.terms)])).toEqual([
      ['id:1', null],
      ['id:2', null],
    ]);
    expect(issues).toEqual([{ kind: 'not-joined', where: ['file2.csv, row 2'] }]);
  });
  it('keeps three clients with one name in one list', () => {
    const { clients, issues } = read(['Client,Monthly fee\nOak,50\nOak,70\nOak,90']);
    expect(clients.map((c) => monthly(c.terms))).toEqual([5_000, 7_000, 9_000]);
    expect(issues[0]?.kind).toBe('same-client');
  });
});

describe('what a spreadsheet leaves unsaid', () => {
  const one = (texts: string[], change: Partial<ReadOptions> = {}, roles?: Role[][]) => {
    const { clients, issues } = read(texts, change, roles);
    return {
      fees: clients.map((c) => [c.name, monthly(c.terms)]),
      doubts: clients.flatMap((c) => c.doubts.map((d) => d.why)),
      issues: issues.map((i) => i.kind),
    };
  };
  it('does not add a package’s price to its services’ prices in another file', () => {
    const pack = 'Client,Package,Monthly fee\nOak,Gold,300';
    const lines = 'Client,Service,Monthly fee\nOak,Bookkeeping,200\nOak,Payroll,100';
    expect(one([pack, lines])).toMatchObject({ fees: [['Oak', 30_000]], doubts: [] });
    expect(one([lines, pack])).toMatchObject({ fees: [['Oak', 30_000]], doubts: [] });
    // A fee for the client beside them is the same money a third time.
    const whole = 'Client,Monthly fee\nOak,300';
    expect(one([pack, lines, whole])).toMatchObject({ fees: [['Oak', 30_000]], doubts: [] });
    expect(one([pack, lines.replace('200', '250')]).doubts).toEqual(['total-differs']);
    expect(one([pack, 'Client,Service,Monthly fee\nOak,Bookkeeping,'])).toMatchObject({
      fees: [['Oak', 30_000]],
      doubts: [],
    });
  });
  it('adds a service that the sheet says is in no package', () => {
    expect(
      one(['Client,Package,Service,Monthly fee\nOak,Gold,,300\nOak,,Payroll,50']),
    ).toMatchObject({ fees: [['Oak', 35_000]], doubts: [] });
  });
  it('asks when each line of a package has one price', () => {
    const text = 'Client,Package,Service,Monthly fee\nOak,Gold,Payroll,300\nOak,Gold,Accounts,300';
    expect(one([text]).doubts).toEqual(['package-price']);
    expect(one([text.replace('Accounts,300', 'Accounts,200')])).toMatchObject({
      fees: [['Oak', 50_000]],
      doubts: [],
    });
  });
  it('takes a status on a service’s line for the service', () => {
    const text = (status: string, heading = 'Status') =>
      `Client,Service,${heading},Monthly fee\nOak,Payroll,${status},50\nOak,Bookkeeping,Active,200`;
    for (const h of ['Status', 'Service status'])
      for (const s of [
        'Ended',
        'Cancelled',
        'Not active',
        'Expired',
        'Terminated',
        'Closed',
        'Lost',
      ])
        expect([s, one([text(s, h)])]).toEqual([
          s,
          { fees: [['Oak', 20_000]], doubts: [], issues: [] },
        ]);
    expect(read([text('Archived')]).clients[0]?.state).toBe('active');
    expect(one([text('Completed')])).toMatchObject({ doubts: ['status-text'] });
    for (const s of ['Active', 'Live', '-', ''])
      expect([s, one([text(s)])]).toMatchObject([s, { fees: [['Oak', 25_000]], doubts: [] }]);
  });
  it('does not take the period of the work for the period of the fee', () => {
    expect(
      one(['Client,Annual accounts monthly fee,Payroll monthly fee\nOak,100,50']).fees,
    ).toEqual([['Oak', 15_000]]);
    expect(one(['Client,Year end accounts fee pcm\nOak,100']).fees).toEqual([['Oak', 10_000]]);
    expect(
      one(['Client,Annual accounts fee,Annual accounts fee period\nOak,100,Monthly']).fees,
    ).toEqual([['Oak', 10_000]]);
    expect(one(['Client,Payroll fee (monthly)\nOak,100']).fees).toEqual([['Oak', 10_000]]);
    // With nothing else to go by, it is asked.
    expect(mappingFaults(guessRoles(sheet('Client,Annual accounts fee\nOak,1200')))).toEqual([
      { why: 'how-often', column: 1 },
    ]);
    expect(one(['Client,Annual fee\nOak,1200']).fees).toEqual([['Oak', 10_000]]);
  });
  it('asks which of two fees for one thing is charged now', () => {
    for (const heads of [
      '2025 monthly fee,2026 monthly fee',
      '2025/26 monthly fee,2026/27 monthly fee',
      'Original monthly fee,Revised monthly fee',
      'Payroll 2025 monthly fee,Payroll 2026 monthly fee',
      'FY25 monthly fee,FY26 monthly fee',
    ]) {
      const s = sheet(`Client,${heads}\nOak,100,110`);
      expect([heads, mappingFaults(guessRoles(s))]).toEqual([
        heads,
        [{ why: 'alike', is: 'fee', columns: [1, 2] }],
      ]);
    }
    expect(mappingFaults(guessRoles(sheet('Client,2026 monthly fee\nOak,100')))).toEqual([]);
    expect(mappingFaults(guessRoles(sheet('Client,Monthly fee,Annual fee\nOak,100,1200')))).toEqual(
      [],
    );
    const often = guessRoles(
      sheet('Client,Fee,Frequency,Fee,Frequency\nOak,50,Monthly,50,Monthly'),
    );
    expect(mappingFaults(often).filter((f) => f.why === 'alike')).not.toEqual([]);
  });
  it('names the service when a column is set to a fee by hand', () => {
    expect(
      ['Bookkeeping', 'Payroll fee', 'Fee', 'Amount', '', 'Year-end accounts'].map(
        serviceOfHeading,
      ),
    ).toEqual(['Bookkeeping', 'Payroll', null, null, null, 'Year-end accounts']);
  });
  it('leaves out subtotals, and not a client called Total', () => {
    expect(
      one([
        'Client,Service,Monthly fee\nOak Ltd,Payroll,50\nOak Ltd,Accounts,100\nOak Ltd Total,,150\nElm Ltd,Payroll,50\nElm Ltd Total,,50\nGrand Total,,200',
      ]),
    ).toEqual({
      fees: [
        ['Oak Ltd', 15_000],
        ['Elm Ltd', 5_000],
      ],
      doubts: [],
      issues: ['total-row'],
    });
    expect(
      one(['ID,Client,Monthly fee\n1,Total Plumbing Ltd,50\n2,Oak,10\n,Total monthly fees:,60'])
        .fees,
    ).toEqual([
      ['Total Plumbing Ltd', 5_000],
      ['Oak', 1_000],
    ]);
  });
  it('uses a fee column that is mostly dashes, and shows one it cannot use', () => {
    const text = (none: string) =>
      `Client,Bookkeeping monthly fee,CIS monthly fee\nA,100,${none}\nB,100,${none}\nC,100,${none}\nD,100,50`;
    for (const none of ['-', '£-', 'n/a', 'none', ''])
      expect([none, one([text(none)])]).toEqual([
        none,
        {
          fees: [
            ['A', 10_000],
            ['B', 10_000],
            ['C', 10_000],
            ['D', 15_000],
          ],
          doubts: [],
          issues: [],
        },
      ]);
    const s = sheet(text('see letter'));
    expect([...leftOut(s, guessRoles(s))]).toEqual([[2, 'unread']]);
    expect(leftOut(sheet(text('-')), guessRoles(sheet(text('-')))).size).toBe(0);
  });
  it('reads an end date beside services that go on', () => {
    expect(
      one([
        'Client,Service,Monthly fee,End date\nA,Payroll,50,Ongoing\nB,Payroll,50,Ongoing\nC,Payroll,50,Ongoing\nD,Payroll,50,30/06/2025',
      ]),
    ).toEqual({
      fees: [
        ['A', 5_000],
        ['B', 5_000],
        ['C', 5_000],
        ['D', null],
      ],
      doubts: [],
      issues: [],
    });
  });
  it('takes VAT out only when the price has it, at the rate given', () => {
    const fee = (rate: string, vat: ReadOptions['vat']) =>
      one([`Client,Monthly fee,Tax rate\nOak,120,${rate}`], { vat }).fees[0]?.[1];
    expect(fee('20% (VAT on Income)', 'exclusive')).toBe(12_000);
    expect(fee('20% (VAT on Income)', 'inclusive')).toBe(10_000);
    for (const none of ['0', '0%', '0.00%', 'No VAT', 'Zero Rated Income', 'Exempt Income'])
      expect([none, fee(none, 'inclusive')]).toEqual([none, 12_000]);
    for (const rate of ['20', '0.2', '20%'])
      expect([rate, fee(rate, 'inclusive')]).toEqual([rate, 10_000]);
    expect(one(['Client,Monthly fee,VAT rate\nOak,105,5'], { vat: 'inclusive' }).fees[0]?.[1]).toBe(
      10_000,
    );
    expect(fee('Incl. VAT', 'exclusive')).toBe(10_000);
  });
});

describe('ordinary ways to keep a list', () => {
  const one = (text: string, change: Partial<ReadOptions> = {}, roles?: Role[]) => {
    const { clients } = read([text], change, roles && [roles]);
    return Object.fromEntries(
      clients.map((c) => [c.name, [monthly(c.terms), c.doubts.map((d) => d.why).join()]]),
    );
  };
  const faults = (text: string) => mappingFaults(guessRoles(sheet(text))).map((f) => f.why);
  /** The same roles, with each fee that has no period charged by the month. */
  const byMonth = (text: string) =>
    guessRoles(sheet(text)).map((r) =>
      r.is === 'fee' && r.every === null ? { ...r, every: 'monthly' as const } : r,
    );
  const unused = (text: string) => {
    const s = sheet(text);
    return [...leftOut(s, guessRoles(s))].map(([i, why]) => `${s.header[i]}: ${why}`);
  };

  it('never drops a fee for the client that is beside those for its services', () => {
    for (const name of ['Base', 'Accounting', 'Basic', 'Core']) {
      const text = `Client,${name} fee,Payroll fee\nOak,200,50`;
      expect([name, faults(text)]).toEqual([name, ['how-often', 'how-often']]);
      expect([name, one(text, {}, byMonth(text))]).toEqual([name, { Oak: [25_000, ''] }]);
      expect(one(`Client,${name} monthly fee,Payroll monthly fee\nOak,50,50`)).toEqual({
        Oak: [10_000, ''],
      });
    }
    // With no service beside it, it is the client's fee.
    expect(guessRoles(sheet('Client,Accounting monthly fee\nOak,50'))[1]).toMatchObject({
      service: null,
    });
    const general = 'Client,Fee,Payroll fee,Bookkeeping fee\nOak,250,50,200\nElm,300,50,200';
    expect(faults(general)).toHaveLength(3);
    expect(one(general, {}, byMonth(general))).toEqual({
      Oak: [25_000, ''],
      Elm: [25_000, 'total-differs'],
    });
  });
  it('keeps the fee of work that is not finished, and asks what its status means', () => {
    const work = (status: string) =>
      one(
        `Client,Service,Monthly fee,Status\nOak,Payroll,50,In progress\nOak,Accounts,100,${status}`,
      ).Oak;
    for (const s of [
      'Not started',
      'Awaiting records',
      'Pending',
      'Not due',
      'Draft accounts sent',
    ])
      expect([s, work(s)]).toEqual([s, [15_000, 'status-text']]);
    for (const s of ['Ended', 'Proposed', 'Quote', 'Unsigned', 'Not active'])
      expect([s, work(s)]).toEqual([s, [5_000, '']]);
  });
  it('leaves out a client whose every line says it is a former one or a prospect', () => {
    const { clients } = read([
      'Client,Service,Monthly fee,Status\nElm,Payroll,50,Archived\nElm,VAT,20,Archived\nPip,Payroll,50,Prospect\nOak,Payroll,50,Archived\nOak,VAT,20,Active',
    ]);
    expect(clients.map((c) => [c.name, c.state])).toEqual([
      ['Elm', 'archived'],
      ['Pip', 'prospect'],
      ['Oak', 'active'],
    ]);
  });
  it('does not take a client’s VAT registration or an amount of VAT for what is in the price', () => {
    const inclusive = { vat: 'inclusive' } as const;
    expect(one('Client,VAT,Monthly fee\nOak,Yes,120\nElm,No,120', inclusive)).toEqual({
      Oak: [10_000, ''],
      Elm: [10_000, ''],
    });
    expect(
      one('Client,VAT,Monthly fee\nOak,40.00,240.00\nFir,10.00,60.00\nAsh,5.00,30.00', inclusive),
    ).toEqual({ Oak: [20_000, ''], Fir: [5_000, ''], Ash: [2_500, ''] });
    // Asked in the heading, it is an answer.
    for (const heading of ['VAT included?', 'Inc VAT', 'Includes VAT', 'VAT incl.'])
      expect([heading, one(`Client,Monthly fee,${heading}\nOak,120,Yes\nElm,120,No`)]).toEqual([
        heading,
        { Oak: [10_000, ''], Elm: [12_000, ''] },
      ]);
  });
  it('counts a client’s one fee once when it is on the line of each service', () => {
    const lines = (heading: string, elm = '40') =>
      `Client,Service,${heading}\nOak,Bookkeeping,300\nOak,Payroll,300\nOak,Accounts,300\nElm,Payroll,${elm}\nElm,VAT,40`;
    for (const h of ['Total monthly fee', 'Client monthly fee', 'Monthly total']) {
      const { clients } = read([lines(h)]);
      expect([h, clients.map((c) => [monthly(c.terms), c.services.length, c.doubts])]).toEqual([
        h,
        [
          [30_000, 3, []],
          [4_000, 2, []],
        ],
      ]);
    }
    expect(one(lines('Monthly fee'))).toEqual({
      Oak: [90_000, 'package-price'],
      Elm: [8_000, 'package-price'],
    });
    // One client with two alike is not enough to go by, and is asked about.
    expect(one('Client,Service,Total monthly fee\nOak,VAT,50\nOak,Payroll,50\nElm,VAT,20')).toEqual(
      {
        Oak: [10_000, 'package-price'],
        Elm: [2_000, ''],
      },
    );
    // Lines that differ are each service's own.
    expect(one(lines('Total monthly fee', '60'))).toEqual({ Oak: [90_000, ''], Elm: [10_000, ''] });
  });
  it('does not take a discount off a price that already has it off', () => {
    const text = 'Client,Standard monthly fee,Discount,Monthly fee\nOak,200,20,180\nElm,100,,100';
    expect(one(text)).toEqual({ Oak: [18_000, ''], Elm: [10_000, ''] });
    const net = 'Client,Monthly fee,Discount,Net monthly fee\nOak,200,20,180';
    expect(faults(net)).toEqual(['alike']);
    const only = (skip: number) =>
      guessRoles(sheet(net)).map((r, i): Role => (i === skip ? { is: 'skip' } : r));
    expect(one(net, {}, only(1))).toEqual({ Oak: [18_000, ''] });
    expect(one(net, {}, only(3))).toEqual({ Oak: [18_000, ''] });
    expect(one('Client,Discount,Net monthly fee\nOak,20,180')).toEqual({
      Oak: [18_000, 'discount-off'],
    });
    expect(one('Client,Monthly fee,Discount %\nOak,200,10')).toEqual({ Oak: [18_000, ''] });
  });
  it('reads headings for a fee as people write them', () => {
    for (const h of [
      'Monthly fee + VAT',
      'Monthly fee (excluding VAT)',
      'Monthly fee plus VAT',
      'Fee/month',
      'Monthly retainer',
      'Monthly retainer fee',
      'Monthly DD amount',
      'Monthly total',
      'Total per month',
      'Monthly fee 2026',
      'Monthly fee 2026/27',
      'Monthly fee from April 2026',
    ]) {
      const text = `Client,${h}\nOak,100`;
      expect([h, faults(text), one(text)]).toEqual([h, [], { Oak: [10_000, ''] }]);
    }
    expect(faults('Client,Fee 2026\nOak,100')).toEqual(['how-often']);
    const text =
      'Client,Monthly bookkeeping fee,Monthly payroll fee,Quarterly VAT fee\nOak,200,50,300';
    expect(guessRoles(sheet(text)).slice(1)).toEqual([
      { is: 'fee', service: 'Bookkeeping', every: 'monthly' },
      { is: 'fee', service: 'Payroll', every: 'monthly' },
      { is: 'fee', service: 'Quarterly VAT', every: null },
    ]);
  });
  it('asks about two years or a new price, whichever way round they are written', () => {
    for (const heads of [
      'Monthly fee 2025/26,Monthly fee 2026/27',
      'Monthly fee,Monthly fee 2026/27',
      'Monthly fee,New monthly fee',
      'Payroll monthly fee,New payroll monthly fee',
      'Payroll 25/26 monthly fee,Payroll 26/27 monthly fee',
    ])
      expect([heads, faults(`Client,${heads}\nOak,100,110`)]).toEqual([heads, ['alike']]);
    for (const heads of [
      'Accounts fee 2024/25,Accounts fee 2025/26',
      'Accounts fee 2025,Accounts fee 2026',
    ])
      expect([heads, faults(`Client,${heads}\nOak,1000,1200`)]).toEqual([
        heads,
        ['how-often', 'how-often', 'alike'],
      ]);
    // One said with its period, and one without, are shown.
    expect(unused('Client,Payroll monthly fee,Payroll fee 2026/27\nOak,50,60')).toEqual([
      'Payroll fee 2026/27: maybe-a-fee',
    ]);
  });
  it('knows a list of proposals from a list of work', () => {
    const text =
      'Client,Service,Price,Billing Frequency,Status\nOak,Accounts,100,Monthly,Accepted\nOak,Payroll,30,Monthly,Sent\nElm,VAT,40,Monthly,Draft';
    expect(one(text)).toEqual({ Oak: [10_000, ''], Elm: [null, ''] });
    expect(one(text.replace('Accepted', 'Active')).Oak).toEqual([13_000, 'status-text']);
  });
  it('shows every column that may be a fee and is not used', () => {
    expect(unused('Client,Monthly fee,Estimated fee\nOak,100,110')).toEqual([
      'Estimated fee: maybe-a-fee',
    ]);
    expect(unused('Client,Bookkeeping,Payroll,Staff,Phone\nOak,100,50,3,02079460000')).toEqual([
      'Bookkeeping: maybe-a-fee',
      'Payroll: maybe-a-fee',
    ]);
    expect(unused('Client,Direct debit,Notes\nOak,£100.00,Pays late')).toEqual([
      'Direct debit: maybe-a-fee',
    ]);
    // Excel gives £100.00 as 100, so the heading has to say it.
    for (const h of ['Direct debit', 'Monthly', 'Monthly DD', 'Per month', 'Total', 'MRR'])
      expect([h, unused(`Client,${h}\nOak,100\nElm,40`)]).toEqual([h, [`${h}: maybe-a-fee`]]);
    // A sum, another figure for the same fee, and what was billed are not fees that were missed.
    expect(
      unused(
        'Client,Payroll fee,Payroll fee period,Payroll annual fee,Total annual fee,Outstanding,Last invoice\nOak,50,Monthly,600,600,£20.00,£50.00',
      ),
    ).toEqual([]);
  });
  it('says so when a fee is only in a column that is not used', () => {
    const text =
      'Client,Payroll monthly fee,Payroll annual fee,VAT monthly fee\nOak,50,600,20\nElm,,600,20\nAsh,,,20';
    expect(one(text)).toEqual({ Oak: [7_000, ''], Elm: [2_000, 'other-column'], Ash: [2_000, ''] });
  });
  it('keeps a rate for extra work apart from the fee', () => {
    const { clients } = read(['Client,Monthly fee,Hourly rate\nOak,200,90']);
    expect(monthly(clients[0]?.terms ?? [])).toBe(20_000);
    expect(clients[0]?.doubts).toEqual([]);
    expect(clients[0]?.terms.map((t) => t.name)).toEqual(['Work by the hour', null]);
    const each = 'Client,Service,Unit price,Quantity,Monthly amount\nOak,Payslips,5,10,50';
    expect(one(each)).toEqual({ Oak: [5_000, ''] });
    expect(one(each.replace('10,50', '10,60')).Oak?.[1]).toContain('two-fees');
  });
  it('does not take how often staff are paid for how often a fee is charged', () => {
    expect(faults('Client,Payroll fee,Payroll frequency\nOak,50,Weekly')).toEqual(['how-often']);
    expect(one('Client,Monthly fee,Invoice frequency\nOak,50,Monthly')).toEqual({
      Oak: [5_000, ''],
    });
    expect(faults('Client,Fee,Invoice frequency\nOak,50,Monthly')).toEqual([]);
  });
  it('gives the lines below a client’s name to that client', () => {
    const text =
      'Client,Service,Monthly fee\nOak,Payroll,50\n,Accounts,100\nElm,Payroll,50\n,Accounts,100\nTotal,,300\n,VAT,20';
    expect(one(text)).toEqual({ Oak: [15_000, ''], Elm: [15_000, ''] });
    expect(read([text]).issues.map((i) => i.kind)).toEqual(['total-row', 'no-name']);
    const former =
      'Client,Service,Monthly fee,Status\nElm,VAT,40,Inactive\n,Payroll,20,\nOak,VAT,40,Active\n,Payroll,20,';
    expect(read([former]).clients.map((c) => [c.state, monthly(c.terms)])).toEqual([
      ['archived', null],
      ['active', 6_000],
    ]);
    // A list that says the name on every line has lost this one.
    const lost = 'Client,Service,Monthly fee\nOak,Payroll,50\nOak,Accounts,100\n,VAT,20';
    expect(one(lost)).toEqual({ Oak: [15_000, ''] });
    expect(read([lost]).issues.map((i) => i.kind)).toEqual(['no-name']);
  });
});

describe('a heading that repeats itself', () => {
  it.each([
    `fee ${'aa'.repeat(90)}!`,
    `fy${'000fy'.repeat(38)}! fee`,
    `fee${' per'.repeat(48)} !`,
    'per '.repeat(3000),
  ])('is read at once', (heading) => {
    const start = performance.now();
    serviceOfHeading(heading);
    guessRoles({ name: 'file.csv', header: [heading], rows: [['1']], lines: [2] });
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('is still told apart word by word', () => {
    expect(serviceOfHeading('Payroll fee per month ex VAT')).toBe('Payroll');
    expect(serviceOfHeading('FY 25 revised total fee')).toBeNull();
    expect(serviceOfHeading('Fee from Apr 2025')).toBeNull();
  });
});
