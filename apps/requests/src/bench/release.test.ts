import { describe, expect, it } from 'vitest';
import {
  CAPTURE_TOOLS,
  type Cell,
  DOCUMENT_VOLUMES,
  type OutcomeBody,
  outcomePath,
  type PeerBody,
  PRACTICE_SIZES,
  peerPath,
  SERVICE_MIXES,
  SHARED_METRICS,
  type SharedMetric,
  type Traits,
} from './contract.ts';
import { outcomeCells, peerCells } from './release.ts';

const METRIC = 'chasing_share@1';
const peer = (value: number, traits: Partial<Traits> = {}): PeerBody => ({
  v: 1,
  traits: { mix: 'both', size: '2-5', ...traits },
  values: { [METRIC]: value },
});
/** This many practices, with values close together: 5, 7.5, 10, 12.5 and 15 in turn. */
const many = (count: number, traits: Partial<Traits> = {}) =>
  Array.from({ length: count }, (_, i) => peer(5 + 2.5 * (i % 5), traits));
const at = (cells: Cell[], ...path: string[]) => cells.find((c) => c.path.join() === path.join());
const paths = (cells: Cell[]) => cells.map((c) => c.path.join(' > '));

const change = (relative: number | null, more: Partial<OutcomeBody> = {}): OutcomeBody => ({
  v: 1,
  change: 'request_cadence',
  metric: METRIC,
  mix: 'both',
  relative,
  ...(relative === null ? { why: 'coverage' as const } : {}),
  ...more,
});
const changes = (count: number, more: Partial<OutcomeBody> = {}) =>
  Array.from({ length: count }, (_, i) => change(-10 + 5 * (i % 5), more));

describe('how many practices a figure needs', () => {
  it('shows nothing for 19, a median for 20 to 49 and a middle half from 50', () => {
    expect(peerCells(many(19))).toEqual([]);
    for (const count of [20, 49]) {
      const cell = at(peerCells(many(count)), 'both');
      expect(cell).toEqual({ metric: METRIC, path: ['both'], practices: '20-49', median: 10 });
    }
    expect(at(peerCells(many(50)), 'both')).toEqual({
      metric: METRIC,
      path: ['both'],
      practices: '50-99',
      median: 10,
      middle: [7.5, 12.5],
    });
    expect(at(peerCells(many(100)), 'both')?.practices).toBe('100+');
  });

  it('counts again for each figure, and never adds different kinds of practice together', () => {
    const bodies = many(25);
    // Six of them could not measure the second figure, which leaves 19.
    for (const b of bodies.slice(6)) b.values['minutes_per_client@1'] = 300;
    expect(new Set(peerCells(bodies).map((c) => c.metric))).toEqual(new Set([METRIC]));
    expect(peerCells([...many(19), ...many(19, { mix: 'bookkeeping' })])).toEqual([]);
  });

  it('needs three different values, or it would say what everyone sent', () => {
    const two = Array.from({ length: 40 }, (_, i) => peer(i % 2 ? 10 : 12.5));
    expect(peerCells(two)).toEqual([]);
    expect(peerCells([...two.slice(1), peer(15)])).not.toEqual([]);
  });
});

describe('what one practice can move', () => {
  it('shows no median that one practice more or less would move by over a step', () => {
    const split = [
      ...Array.from({ length: 10 }, () => peer(5)),
      ...Array.from({ length: 9 }, () => peer(50)),
      peer(52.5),
    ];
    expect(peerCells(split)).toEqual([]);
    // The same spread with the middle filled in is steady.
    expect(peerCells([...split, ...many(20)])).not.toEqual([]);
  });

  it('drops a middle half that one practice would move, and keeps the median', () => {
    // 13 practices far below, so that the lower quarter stands right at the gap.
    const bodies = [
      ...Array.from({ length: 13 }, () => peer(0)),
      ...Array.from({ length: 37 }, (_, i) => peer(40 + 2.5 * (i % 3))),
    ];
    const cell = at(peerCells(bodies), 'both');
    expect(cell?.practices).toBe('50-99');
    expect(cell).not.toHaveProperty('middle');
    expect(cell?.median).toBe(40);
  });
});

describe('one practice more', () => {
  it('drops a middle half that another practice would move', () => {
    const bodies = [
      ...Array.from({ length: 12 }, () => peer(0)),
      ...Array.from({ length: 38 }, (_, i) => peer(40 + 2.5 * (i % 3))),
    ];
    const cell = at(peerCells(bodies), 'both');
    expect(cell?.median).toBe(40);
    expect(cell).not.toHaveProperty('middle');
  });
});

describe('taking published groups away from each other', () => {
  it('holds back a second group when the rest could be worked out from it', () => {
    // 60 practices: 25, 20 and 15. Showing the 20 as well would give away the 15.
    const bodies = [
      ...many(25, { size: '1' }),
      ...many(20, { size: '2-5' }),
      ...many(15, { size: '6-15' }),
    ];
    expect(paths(peerCells(bodies))).toEqual(['both', 'both > 1']);
  });

  it('holds back both when both together leave too few', () => {
    const bodies = [...many(25, { size: '1' }), ...many(15, { size: '6-15' })];
    expect(paths(peerCells(bodies))).toEqual(['both']);
  });

  it('counts a change with no application named in what is left', () => {
    const named = { change: 'software_added', to: 'dext' } as const;
    const unnamed = { change: 'software_added' } as const;
    expect(paths(outcomeCells([...changes(20, named), ...changes(5, unnamed)]))).toEqual([
      'software_added',
      'software_added > both',
    ]);
    expect(paths(outcomeCells([...changes(20, named), ...changes(20, unnamed)]))).toEqual([
      'software_added',
      'software_added > both',
      'software_added > both > dext',
    ]);
  });

  /** A small seeded generator, so that a failure can be repeated. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inside = (path: string[], outer: string[]) => outer.every((part, i) => path[i] === part);

  /** Every group, less each set of published groups inside it, is nobody or at least 20. */
  function checkRemainders(
    cells: Cell[],
    placed: { metric: string; path: string[] }[],
    next: () => number,
  ) {
    let checked = 0;
    for (const outer of cells) {
      const members = placed.filter((p) => p.metric === outer.metric && inside(p.path, outer.path));
      expect(members.length).toBeGreaterThanOrEqual(20);
      const within = cells.filter(
        (c) => c.metric === outer.metric && c !== outer && inside(c.path, outer.path),
      );
      const sets = [
        within,
        ...within.map((c) => [c]),
        ...within.flatMap((a) => within.map((b) => [a, b])),
        ...Array.from({ length: 10 }, () => within.filter(() => next() < 0.5)),
      ];
      for (const set of sets) {
        const left = members.filter((m) => !set.some((c) => inside(m.path, c.path))).length;
        expect(
          left === 0 || left >= 20,
          `${outer.path} less ${set.map((c) => c.path)}: ${left}`,
        ).toBe(true);
        checked++;
      }
    }
    return checked;
  }

  it('never leaves fewer than 20 practices, over many made-up populations', () => {
    let [checked, deeper] = [0, 0];
    for (let seed = 1; seed <= 50; seed++) {
      const next = random(seed);
      // Uneven choices, so that groups of every size turn up.
      const pick = <T>(list: readonly T[]) => list[Math.floor(next() ** 2 * list.length)] as T;
      const bodies: PeerBody[] = Array.from({ length: 20 + Math.floor(next() * 380) }, () => ({
        v: 1,
        traits: {
          mix: pick(SERVICE_MIXES),
          size: pick(PRACTICE_SIZES),
          ...(next() < 0.8 ? { volume: pick(DOCUMENT_VOLUMES) } : {}),
          ...(next() < 0.8
            ? { capture: pick([...CAPTURE_TOOLS.slice(0, 4), 'none'] as const) }
            : {}),
        },
        values: Object.fromEntries(
          (Object.keys(SHARED_METRICS) as SharedMetric[])
            .filter(() => next() < 0.9)
            .map((id) => [id, SHARED_METRICS[id].step * Math.floor(next() * 6)]),
        ),
      }));
      const cells = peerCells(bodies);
      const placed = bodies.flatMap((b) =>
        (Object.keys(b.values) as SharedMetric[]).flatMap((metric) => {
          const path = peerPath(metric, b.traits);
          return path ? [{ metric, path }] : [];
        }),
      );
      checked += checkRemainders(cells, placed, next);
      deeper += cells.filter((c) => c.path.length > 1).length;

      const tools = CAPTURE_TOOLS.slice(0, 3);
      const outcomes: OutcomeBody[] = Array.from({ length: 300 }, () => ({
        ...change(next() < 0.2 ? null : 5 * Math.floor(next() * 7) - 15),
        change: 'software_replaced',
        mix: pick(SERVICE_MIXES),
        ...(next() < 0.8 ? { to: pick(tools) } : {}),
        ...(next() < 0.8 ? { from: pick(tools) } : {}),
      }));
      const usable = outcomes.filter((b) => b.relative !== null);
      checked += checkRemainders(
        outcomeCells(outcomes),
        usable.map((b) => ({ metric: b.metric, path: outcomePath(b) })),
        next,
      );
    }
    // The populations were large enough for the rule to have had something to do.
    expect(checked).toBeGreaterThan(2000);
    expect(deeper).toBeGreaterThan(50);
  });
});

describe('what happened after a change', () => {
  it('keeps results of no change and of getting worse', () => {
    const worse = Array.from({ length: 30 }, (_, i) => change([0, 10, 20][i % 3] as number));
    expect(at(outcomeCells(worse), 'request_cadence', 'both')?.median).toBe(10);
  });

  it('leaves practices with no usable result out of the median, and says how many from 50 up', () => {
    const none = (count: number) => Array.from({ length: count }, () => change(null));
    // 19 results stay 19, however many had none.
    expect(outcomeCells([...changes(19), ...none(40)])).toEqual([]);
    const cell = (usable: number, unusable: number) =>
      at(outcomeCells([...changes(usable), ...none(unusable)]), 'request_cadence', 'both');
    expect(cell(49, 20)).not.toHaveProperty('unusable');
    expect(cell(50, 4)).not.toHaveProperty('unusable');
    expect(cell(50, 5)?.unusable).toBe(10);
    expect(cell(60, 30)).toMatchObject({ unusable: 30, median: 0, practices: '50-99' });
  });

  it('keeps kinds of change and figures apart', () => {
    const bodies = [
      ...changes(19),
      ...changes(19, { change: 'fee' }),
      ...changes(19, { metric: 'job_minutes@1' }),
    ];
    expect(outcomeCells(bodies)).toEqual([]);
  });
});
