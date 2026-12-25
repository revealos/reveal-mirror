import { describe, expect, it } from 'vitest';
import type { Interval, Observation } from './types.ts';
import {
  clientSwitches,
  type Episode,
  episodes,
  type Fact,
  questionFor,
  quietTime,
} from './work.ts';

const MIN = 60_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;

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

  it('does not start again for the last moments on a task just marked done', () => {
    const facts: Fact[] = [
      {
        kind: 'state',
        ts: 10 * MIN,
        orgKey: 'xero.a',
        workflow: 'bank_reconciliation',
        state: 'done',
      },
    ];
    const work = (end: number) =>
      episodes([iv(0, 10 * MIN, 'xero.a'), iv(10 * MIN + 1_000, end, 'xero.a')], facts);
    expect(work(10 * MIN + 30_000).map((e) => e.state)).toEqual(['done']);
    expect(work(15 * MIN)).toHaveLength(2);
  });

  it('gives a state to the run it was said of, not the newest one', () => {
    const bank = { orgKey: 'xero.a', workflow: 'bank_reconciliation' as const };
    const work = [iv(0, 10 * MIN, 'xero.a'), iv(30 * DAY, 30 * DAY + MIN, 'xero.a')];
    const later = iv(32 * DAY, 32 * DAY + HOUR, 'xero.a');
    const said = (state: 'done' | 'waiting_client', at: number): Fact[] => [
      { kind: 'state', ts: 31 * DAY, ...bank, state, at },
    ];
    const states = (facts: Fact[]) => episodes([...work, later], facts).map((e) => e.state);
    expect(states(said('waiting_client', 10 * MIN))).toEqual(['waiting_client', null]);
    // Finishing the earlier run does not divide the one after it.
    expect(states(said('done', 10 * MIN))).toEqual(['done', null]);
    expect(states(said('done', 30 * DAY + MIN))).toEqual([null, 'done', null]);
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

describe('questionFor', () => {
  const run = (list: Interval[], facts: Fact[] = []) => episodes(list, facts)[0] as Episode;
  const bank = { orgKey: 'xero.a', workflow: 'bank_reconciliation' as const };

  it('asks whether a long pause was waiting on the client, once', () => {
    const list = [iv(0, 10 * MIN, 'xero.a'), iv(5 * DAY, 5 * DAY + 10 * MIN, 'xero.a')];
    const now = 5 * DAY + HOUR;
    expect(questionFor(run(list), [], now)).toEqual({
      kind: 'waiting',
      at: 10 * MIN,
      start: 10 * MIN,
      end: 5 * DAY,
    });
    const yes: Fact = { kind: 'wait', ts: now, ...bank, start: 10 * MIN, end: 5 * DAY };
    expect(questionFor(run(list, [yes]), [yes], now)).toBeNull();
    expect(run(list, [yes]).waitingMs).toBe(5 * DAY - 10 * MIN);
    const no: Fact = { kind: 'dismiss', ts: now, ...bank, question: 'waiting', at: 10 * MIN };
    expect(questionFor(run(list, [no]), [no], now)).toBeNull();
  });

  it('asks whether quiet work is finished, and not once it has a state', () => {
    const list = [iv(0, 10 * MIN, 'xero.a')];
    expect(questionFor(run(list), [], 2 * DAY)).toBeNull();
    expect(questionFor(run(list), [], 8 * DAY)?.kind).toBe('done');
    const done: Fact = { kind: 'state', ts: 8 * DAY, ...bank, state: 'done' };
    expect(questionFor(run(list, [done]), [done], 9 * DAY)).toBeNull();
  });

  it('never asks about short pauses', () => {
    const list = [iv(0, 10 * MIN, 'xero.a'), iv(DAY, DAY + MIN, 'xero.a')];
    expect(questionFor(run(list), [], DAY + HOUR)).toBeNull();
  });
});
