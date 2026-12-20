import { describe, expect, it } from 'vitest';
import type { Interval, Observation } from './types.ts';
import { clientSwitches, episodes, type Fact, quietTime } from './work.ts';

const MIN = 60_000;
const DAY = 86_400_000;

function iv(start: number, end: number, orgKey: string | null, extra: Partial<Interval> = {}) {
  return {
    id: `i${start}`,
    start,
    end,
    provider: 'xero',
    orgKey,
    workflow: 'bank_reconciliation',
    attribution: 'observed',
    taskSource: 'address',
    ...extra,
  } as Interval;
}

describe('episodes', () => {
  it('counts sittings and joins work returned to within the episode gap', () => {
    const list = episodes([
      iv(0, 20 * MIN, 'xero.a'),
      iv(25 * MIN, 30 * MIN, 'xero.a'),
      iv(2 * DAY, 2 * DAY + 10 * MIN, 'xero.a'),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      start: 0,
      end: 2 * DAY + 10 * MIN,
      activeMs: 35 * MIN,
      sittings: 2,
      state: null,
    });
  });

  it('starts a new episode after a long pause or after the person marked it done', () => {
    const facts: Fact[] = [
      { kind: 'state', ts: DAY, orgKey: 'xero.a', workflow: 'bank_reconciliation', state: 'done' },
    ];
    const list = episodes(
      [
        iv(0, 10 * MIN, 'xero.a'),
        iv(2 * DAY, 2 * DAY + MIN, 'xero.a'),
        iv(30 * DAY, 30 * DAY + MIN, 'xero.a'),
      ],
      facts,
    );
    expect(list.map((e) => [e.start, e.state])).toEqual([
      [0, 'done'],
      [2 * DAY, null],
      [30 * DAY, null],
    ]);
  });

  it('leaves out time that is not placed on a client', () => {
    const list = episodes([
      iv(0, MIN, 'xero.a', { attribution: 'inferred' }),
      iv(MIN, 2 * MIN, null, { attribution: 'unknown' }),
    ]);
    expect(list).toEqual([]);
  });
});

describe('clientSwitches', () => {
  it('counts moves between clients without a break, not returns after one', () => {
    const intervals = [
      iv(0, MIN, 'xero.a'),
      iv(MIN, 2 * MIN, 'xero.b'),
      iv(2 * MIN, 3 * MIN, 'xero.a'),
      iv(60 * MIN, 61 * MIN, 'xero.b'),
    ];
    expect(clientSwitches(intervals, 0, 2 * 3_600_000)).toBe(2);
  });
});

describe('quietTime', () => {
  it('counts minutes without input inside counted time only', () => {
    const observations: Observation[] = [
      { kind: 'checkpoint', ts: 2 * MIN, input: false },
      { kind: 'checkpoint', ts: 3 * MIN, input: true },
      { kind: 'checkpoint', ts: 10 * MIN, input: false },
      { kind: 'checkpoint', ts: 20 * MIN },
    ];
    const r = quietTime([iv(0, 5 * MIN, 'xero.a')], observations, 0, 30 * MIN);
    expect(r.quietMs).toBe(MIN);
    expect(r.byClient.get('xero.a')).toBe(MIN);
  });
});
