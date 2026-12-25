import { describe, expect, it } from 'vitest';
import {
  CAPTURE_TOOLS,
  type Call,
  CHANGE_TOOLS,
  checkCall,
  checkRelease,
  LEAST_ANSWERS,
  MOST_ANSWERS,
  openPeriod,
  outcomePath,
  PAGE_FAMILIES,
  peerPath,
  RELATIVE,
  RELEASE_RULES,
  relativeToGrid,
  SHARED_METRICS,
  type SharedMetric,
  toGrid,
  windowFor,
} from './contract.ts';

const token = 'T'.repeat(43);
const invite = 'I'.repeat(43);
const put = { op: 'put', token, n: 1, consent: 1 };
const peerBody = {
  v: 1,
  traits: { mix: 'both', size: '2-5', volume: 'under_500', capture: 'dext' },
  values: { 'chasing_share@1': 12.5, 'minutes_per_client@1': 330 },
};
const outcomeBody = {
  v: 1,
  change: 'software_replaced',
  metric: 'job_minutes@1',
  mix: 'both',
  from: 'dext',
  to: 'hubdoc',
  relative: -25,
};
const row = {
  provider: 'xero',
  family: 'xero_files',
  mapping: 1,
  suggested: 'other',
  confirmed: 'purchases',
  band: 'none',
  reason: 'no_answer',
  n: 3,
};
const peer = { ...put, purpose: 'peer', period: '2027-01', body: peerBody };
const outcome = { ...put, purpose: 'outcome', period: '2027-H1', body: outcomeBody };
const correction = {
  ...put,
  purpose: 'correction',
  period: '2027-01',
  body: { v: 1, rows: [row] },
};
const CALLS = {
  join: { op: 'join', invite, token },
  peer,
  outcome,
  'an outcome with no result': {
    ...outcome,
    body: {
      v: 1,
      change: 'process',
      metric: 'chasing_share@1',
      mix: 'both',
      relative: null,
      why: 'coverage',
    },
  },
  correction,
  drop: { op: 'drop', token, n: 2, purpose: 'peer' },
  leave: { op: 'leave', token },
};
const release = {
  v: 1,
  kind: 'peer',
  period: '2027-01',
  built: '2027-02-16',
  rules: { ...RELEASE_RULES },
  cells: [
    {
      metric: 'chasing_share@1',
      path: ['both'],
      practices: '50-99',
      median: 10,
      middle: [7.5, 15],
    },
    { metric: 'chasing_share@1', path: ['both', '2-5'], practices: '20-49', median: 10 },
  ],
};
const outcomeRelease = {
  ...release,
  kind: 'outcome',
  period: '2027-H1',
  cells: [
    {
      metric: 'job_minutes@1',
      path: ['software_replaced', 'both', 'hubdoc', 'dext'],
      practices: '100+',
      median: -5,
      middle: [-20, 0],
      unusable: 30,
    },
  ],
};

const copyOf = (v: object) =>
  (Array.isArray(v) ? [...v] : { ...v }) as unknown as Record<string, unknown>;
/** Every copy of a value with one thing in it, at any depth, changed to something else. */
function* changed(value: unknown, to: unknown): Generator<unknown> {
  if (typeof value !== 'object' || value === null) return void (yield to);
  for (const key of Object.keys(value)) {
    for (const inner of changed((value as Record<string, unknown>)[key], to)) {
      const copy = copyOf(value);
      copy[key] = inner;
      yield copy;
    }
  }
}
/** Every copy of a value with one field more, in each object it holds. */
function* added(value: unknown, name: string, extra: unknown): Generator<unknown> {
  if (typeof value !== 'object' || value === null) return;
  yield Array.isArray(value) ? [...value, extra] : { ...value, [name]: extra };
  for (const key of Object.keys(value))
    for (const inner of added((value as Record<string, unknown>)[key], name, extra)) {
      const copy = copyOf(value);
      copy[key] = inner;
      yield copy;
    }
}

describe('taking back part of what was sent', () => {
  const drop = { op: 'drop', token, n: 2, purpose: 'outcome', period: '2027-H1' };
  it('can name a period, and one kind of change within a half-year', () => {
    expect(checkCall(drop)).toEqual(drop);
    expect(checkCall({ ...drop, change: 'process' })).toEqual({ ...drop, change: 'process' });
    for (const wrong of [
      { ...drop, change: 'other words' },
      { op: 'drop', token, n: 2, purpose: 'outcome', change: 'process' },
      { op: 'drop', token, n: 2, purpose: 'peer', period: '2027-01', change: 'process' },
      { ...drop, period: '2027-01' },
    ])
      expect(checkCall(wrong)).toBeNull();
  });
});

const PLANTED = [
  'Client A Limited',
  'owner@practice.example',
  'https://go.xero.example/app/!abc12/bank',
  '12 High Street, Leeds',
  'sk_test_0000000000000000',
  '2027-01-14T09:32:11.000Z',
  '',
];

describe('what a practice can send', () => {
  it('accepts every call Mirror makes', () => {
    for (const [name, call] of Object.entries(CALLS)) expect(checkCall(call), name).toEqual(call);
  });

  it('refuses planted text wherever it is put', () => {
    for (const call of [...Object.values(CALLS)])
      for (const text of PLANTED)
        for (const bad of changed(call, text))
          expect(checkCall(bad), JSON.stringify(bad)).toBeNull();
  });

  it('refuses a field it does not know, at any depth and whatever is in it', () => {
    for (const call of Object.values(CALLS))
      for (const extra of [...PLANTED, 1, null, {}])
        for (const name of ['note', 'client', '__proto__x', 'constructor'])
          for (const bad of added(call, name, extra))
            expect(checkCall(bad), JSON.stringify(bad)).toBeNull();
    expect(
      checkCall(JSON.parse(`{"op":"leave","token":"${token}","__proto__":{"a":1}}`)),
    ).toBeNull();
  });

  it('refuses a missing field, and anything that is not a call', () => {
    for (const call of Object.values(CALLS))
      for (const key of Object.keys(call)) {
        const { [key]: _, ...rest } = call as Record<string, unknown>;
        expect(checkCall(rest), `${call.op} with no ${key}`).toBeNull();
      }
    for (const bad of [null, undefined, 1, 'leave', [], [CALLS.leave], { token }, {}])
      expect(checkCall(bad)).toBeNull();
  });

  it('refuses figures off the grid or out of bounds', () => {
    const withValue = (value: unknown, id = 'chasing_share@1') => ({
      ...peer,
      body: { ...peerBody, values: { [id]: value } },
    });
    expect(checkCall(withValue(0))).not.toBeNull();
    expect(checkCall(withValue(100))).not.toBeNull();
    for (const bad of [
      12,
      12.6,
      -2.5,
      102.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '10',
      null,
      [10],
    ])
      expect(checkCall(withValue(bad)), String(bad)).toBeNull();
    for (const id of ['chasing_share', 'chasing_share@2', 'hourly_revenue@1', 'toString'])
      expect(checkCall(withValue(10, id)), id).toBeNull();
    expect(checkCall({ ...peer, body: { ...peerBody, values: {} } })).toBeNull();
    for (const relative of [-26, -105, 205])
      expect(checkCall({ ...outcome, body: { ...outcomeBody, relative } })).toBeNull();
  });

  it('refuses a period of the wrong kind or shape', () => {
    for (const period of [
      '2027-H1',
      '2027-13',
      '2027-00',
      '2027-1',
      '27-01',
      '2027-01-05',
      '1999-01',
    ])
      expect(checkCall({ ...peer, period }), period).toBeNull();
    for (const period of ['2027-01', '2027-H3', '2027-Q1'])
      expect(checkCall({ ...outcome, period }), period).toBeNull();
  });

  it('refuses a call number that is not a whole number from 1 up', () => {
    for (const n of [0, -1, 1.5, '1', null, 2 ** 53]) expect(checkCall({ ...peer, n })).toBeNull();
  });

  it('refuses a change that does not add up', () => {
    const with_ = (more: object) => checkCall({ ...outcome, body: { ...outcomeBody, ...more } });
    // Applications belong to a change of software, and a reason to a change with no result.
    expect(with_({ change: 'process' })).toBeNull();
    expect(with_({ why: 'coverage' })).toBeNull();
    expect(with_({ relative: null })).toBeNull();
    expect(with_({ relative: null, why: 'coverage' })).not.toBeNull();
  });

  it('refuses rows that could count a practice twice, too often or for the wrong ledger', () => {
    const rows = (...list: object[]) => checkCall({ ...correction, body: { v: 1, rows: list } });
    expect(rows()).toBeNull();
    expect(rows(row, { ...row, n: 9 })).toBeNull();
    expect(rows(row, { ...row, confirmed: 'sales' })).not.toBeNull();
    expect(rows({ ...row, n: LEAST_ANSWERS - 1 })).toBeNull();
    expect(rows({ ...row, n: MOST_ANSWERS })).not.toBeNull();
    expect(rows({ ...row, n: MOST_ANSWERS + 1 })).toBeNull();
    expect(rows({ ...row, provider: 'sage' })).toBeNull();
    expect(rows({ ...row, family: 'xero_payslips' })).toBeNull();
    const many = Array.from({ length: 41 }, (_, i) => ({ ...row, mapping: i + 1 }));
    expect(rows(...many)).toBeNull();
    expect(rows(...many.slice(1))).not.toBeNull();
  });

  it('fits the largest call in the 8 KB the service reads', () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({
      ...row,
      provider: 'quickbooks',
      family: 'quickbooks_attachments',
      mapping: 9_900 + i,
      suggested: 'bank_reconciliation',
      confirmed: 'bank_reconciliation',
      band: 'address',
      reason: 'unsupported',
      n: 20,
    }));
    const call = { ...correction, n: Number.MAX_SAFE_INTEGER, body: { v: 1, rows } };
    expect(checkCall(call)).not.toBeNull();
    expect(JSON.stringify(call).length).toBeLessThan(8 * 1024);
  });
});

describe('what a release can hold', () => {
  it('accepts a release of each kind, and one with no groups', () => {
    expect(checkRelease(release)).toEqual(release);
    expect(checkRelease(outcomeRelease)).toEqual(outcomeRelease);
    expect(checkRelease({ ...release, cells: [] })).not.toBeNull();
  });

  it('refuses planted text and unknown fields wherever they are put', () => {
    for (const r of [release, outcomeRelease])
      for (const text of PLANTED) {
        for (const bad of changed(r, text))
          expect(checkRelease(bad), JSON.stringify(bad)).toBeNull();
        for (const bad of added(r, 'note', text))
          expect(checkRelease(bad), JSON.stringify(bad)).toBeNull();
      }
  });

  it('refuses other rules, a middle half from a small group, and one that is out of order', () => {
    const cell = release.cells[0];
    const with_ = (more: object, rest: object = {}) =>
      checkRelease({ ...release, ...rest, cells: [{ ...cell, ...more }] });
    expect(with_({})).not.toBeNull();
    expect(with_({ practices: '20-49' })).toBeNull();
    expect(with_({ practices: '10-19' })).toBeNull();
    expect(with_({ middle: [12.5, 15] })).toBeNull();
    expect(with_({ middle: [5, 7.5] })).toBeNull();
    expect(with_({ median: 11 })).toBeNull();
    expect(with_({ path: [] })).toBeNull();
    expect(with_({ unusable: 30 })).toBeNull();
    expect(with_({}, { rules: { ...RELEASE_RULES, leastPractices: 5 } })).toBeNull();
    expect(with_({}, { kind: 'correction' })).toBeNull();
    expect(with_({}, { period: '2027-H1' })).toBeNull();
    expect(with_({}, { built: '2027-02-31x' })).toBeNull();
  });
});

describe('when figures are taken', () => {
  const at = (day: string, time = '12:00:00.000') => Date.parse(`${day}T${time}Z`);

  it('is the 8th to the 15th of the next month, across the end of a year', () => {
    expect(windowFor('2027-01')).toEqual({
      from: at('2027-02-08', '00:00:00.000'),
      to: at('2027-02-16', '00:00:00.000'),
    });
    expect(windowFor('2026-12').from).toBe(at('2027-01-08', '00:00:00.000'));
    expect(windowFor('2027-H1').from).toBe(at('2027-07-08', '00:00:00.000'));
    expect(windowFor('2026-H2').from).toBe(at('2027-01-08', '00:00:00.000'));
  });

  it('opens and closes to the millisecond', () => {
    expect(openPeriod('peer', at('2027-02-07', '23:59:59.999'))).toBeNull();
    expect(openPeriod('peer', at('2027-02-08', '00:00:00.000'))).toBe('2027-01');
    expect(openPeriod('peer', at('2027-02-15', '23:59:59.999'))).toBe('2027-01');
    expect(openPeriod('peer', at('2027-02-16', '00:00:00.000'))).toBeNull();
  });

  it('knows a year end and a half-year', () => {
    expect(openPeriod('peer', at('2027-01-10'))).toBe('2026-12');
    expect(openPeriod('correction', at('2027-01-10'))).toBe('2026-12');
    expect(openPeriod('outcome', at('2027-01-10'))).toBe('2026-H2');
    expect(openPeriod('outcome', at('2027-07-10'))).toBe('2027-H1');
    for (const month of ['02', '03', '04', '05', '06', '08', '12'])
      expect(openPeriod('outcome', at(`2027-${month}-10`)), month).toBeNull();
  });

  it('gives back, for every month, the period whose window it is', () => {
    for (let m = 1; m <= 12; m++) {
      const period = `2027-${String(m).padStart(2, '0')}`;
      expect(openPeriod('peer', windowFor(period).from)).toBe(period);
      expect(openPeriod('peer', windowFor(period).to)).toBeNull();
    }
  });
});

describe('rounding and groups', () => {
  it('rounds each figure to something that can be sent', () => {
    expect(toGrid('chasing_share@1', 15)).toBe(15);
    expect(toGrid('chasing_share@1', 13.7)).toBe(12.5);
    expect(toGrid('repeat_visits_per_client@1', 1.26)).toBe(1.5);
    expect(toGrid('minutes_per_client@1', 1e9)).toBe(6000);
    expect(toGrid('minutes_per_client@1', -5)).toBe(0);
    for (const id of Object.keys(SHARED_METRICS) as SharedMetric[]) {
      const { max } = SHARED_METRICS[id];
      for (let i = 0; i <= 200; i++) {
        const values = { [id]: toGrid(id, (max * 1.1 * i) / 200) };
        expect(
          checkCall({ ...peer, body: { ...peerBody, values } }),
          JSON.stringify(values),
        ).not.toBeNull();
      }
    }
  });

  it('rounds a change, never to minus zero', () => {
    expect(relativeToGrid(-25)).toBe(-25);
    expect(relativeToGrid(-22.4)).toBe(-20);
    expect(Object.is(relativeToGrid(-1), 0)).toBe(true);
    expect(relativeToGrid(-400)).toBe(RELATIVE.min);
    expect(relativeToGrid(900)).toBe(RELATIVE.max);
  });

  it('gives a practice one place for each figure, or none', () => {
    const traits = { mix: 'both', size: '1' } as const;
    expect(peerPath('chasing_share@1', traits)).toEqual(['both', '1']);
    expect(peerPath('document_minutes_per_client@1', traits)).toBeNull();
    expect(
      peerPath('document_minutes_per_client@1', { ...traits, volume: 'under_500' }),
    ).toBeNull();
    expect(
      peerPath('document_minutes_per_client@1', {
        ...traits,
        volume: 'under_500',
        capture: 'dext',
      }),
    ).toEqual(['both', 'under_500', 'dext']);
    const call = checkCall(outcome) as Extract<Call, { purpose: 'outcome'; op: 'put' }>;
    expect(outcomePath(call.body)).toEqual(['software_replaced', 'both', 'hubdoc', 'dext']);
    const { to: _, ...unnamed } = call.body;
    expect(outcomePath(unnamed)).toEqual(['software_replaced', 'both']);
  });

  it('names no application or kind of page twice', () => {
    for (const list of [CAPTURE_TOOLS, CHANGE_TOOLS, PAGE_FAMILIES])
      expect(new Set(list).size).toBe(list.length);
  });
});
