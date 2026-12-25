import { describe, expect, it } from 'vitest';
import { buildIntervals, canonicalise } from './timeline.ts';
import type { Interval, Observation, ProviderId, TaskSource, WorkflowId } from './types.ts';

const S = 1000;
const T0 = Date.UTC(2026, 11, 1, 9, 0, 0);
const at = (sec: number) => T0 + sec * S;

const focus = (sec: number, windowFocused = true): Observation => ({
  kind: 'focus',
  ts: at(sec),
  windowFocused,
});
const tab = (sec: number, tabId: number): Observation => ({
  kind: 'activeTab',
  ts: at(sec),
  tabId,
});
const idle = (sec: number, state: 'active' | 'idle' | 'locked'): Observation => ({
  kind: 'idle',
  ts: at(sec),
  state,
});
const tick = (sec: number): Observation => ({ kind: 'checkpoint', ts: at(sec) });
const life = (sec: number, event: 'sw-start' | 'pause' | 'resume'): Observation => ({
  kind: 'lifecycle',
  ts: at(sec),
  event,
});
const ctx = (
  sec: number,
  tabId: number,
  orgKey: string | null,
  workflow: WorkflowId = 'bank_reconciliation',
  provider: ProviderId | null = 'xero',
): Observation => ({
  kind: 'context',
  ts: at(sec),
  tabId,
  provider,
  orgKey,
  workflow,
  source: orgKey ? 'url' : 'none',
});
/** A context whose client the page itself named, and whose task came from `taskSource`. */
const said = (
  sec: number,
  tabId: number,
  orgKey: string | null,
  workflow: WorkflowId = 'bank_reconciliation',
  taskSource: TaskSource = 'address',
): Observation => ({
  ...(ctx(sec, tabId, orgKey, workflow) as Extract<Observation, { kind: 'context' }>),
  source: orgKey ? 'page' : 'none',
  taskSource,
});

const brief = (xs: Interval[]) =>
  xs.map((i) => [(i.start - T0) / S, (i.end - T0) / S, i.orgKey, i.workflow, i.attribution]);

describe('buildIntervals: golden timelines', () => {
  it('counts active time on an enabled site, up to the last observation', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), focus(0), tick(60), tick(120)];
    expect(brief(buildIntervals(log))).toEqual([[0, 120, 'A', 'bank_reconciliation', 'observed']]);
  });

  it('keeps counting while the browser is not in front', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), focus(0), focus(30, false), focus(50), tick(80)];
    expect(brief(buildIntervals(log))).toEqual([[0, 80, 'A', 'bank_reconciliation', 'observed']]);
  });

  it('stops while idle or locked, and while paused', () => {
    const log = [
      ctx(0, 1, 'A'),
      tab(0, 1),
      focus(0),
      idle(20, 'idle'),
      idle(40, 'active'),
      idle(50, 'locked'),
      idle(60, 'active'),
      life(70, 'pause'),
      life(80, 'resume'),
      tick(90),
    ];
    expect(brief(buildIntervals(log)).map(([a, b]) => [a, b])).toEqual([
      [0, 20],
      [40, 50],
      [60, 70],
      [80, 90],
    ]);
  });

  it('does not count tabs on sites that are not enabled', () => {
    const log = [
      ctx(0, 1, 'A'),
      ctx(0, 2, null, 'other', null),
      tab(0, 2),
      focus(0),
      tab(30, 1),
      tick(60),
    ];
    expect(brief(buildIntervals(log))).toEqual([[30, 60, 'A', 'bank_reconciliation', 'observed']]);
  });

  it('follows the active tab between clients', () => {
    const log = [
      ctx(0, 1, 'A'),
      ctx(0, 2, 'B', 'sales'),
      tab(0, 1),
      focus(0),
      tab(30, 2),
      tab(45, 1),
      tick(60),
    ];
    expect(brief(buildIntervals(log))).toEqual([
      [0, 30, 'A', 'bank_reconciliation', 'observed'],
      [30, 45, 'B', 'sales', 'observed'],
      [45, 60, 'A', 'bank_reconciliation', 'observed'],
    ]);
  });

  it('merges across checkpoints into one interval', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), focus(0), tick(60), tick(120), tick(180)];
    expect(buildIntervals(log)).toHaveLength(1);
  });

  it('never counts across a gap longer than the limit', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), focus(0), tick(60), tick(600), tick(660)];
    expect(brief(buildIntervals(log)).map(([a, b]) => [a, b])).toEqual([
      [0, 60],
      [600, 660],
    ]);
  });

  it('suggests the last organisation in the tab, but only as inferred', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), focus(0), ctx(30, 1, null, 'transactions'), tick(60)];
    expect(brief(buildIntervals(log))).toEqual([
      [0, 30, 'A', 'bank_reconciliation', 'observed'],
      [30, 60, 'A', 'transactions', 'inferred'],
    ]);
  });

  it('leaves time unknown when nothing was ever seen in the tab', () => {
    const log = [ctx(0, 1, null), tab(0, 1), focus(0), tick(60)];
    expect(brief(buildIntervals(log))).toEqual([[0, 60, null, 'bank_reconciliation', 'unknown']]);
  });

  it('does not carry a client that no time was counted against', () => {
    const log = [ctx(0, 1, 'A'), ctx(0, 2, null), tab(0, 2), focus(0), tick(60)];
    expect(brief(buildIntervals(log))[0]?.[4]).toBe('unknown');
  });

  it('carries the last client into another app, as inferred', () => {
    const log = [
      ctx(0, 1, 'A'),
      tab(0, 1),
      ctx(0, 2, null, 'purchases', 'quickbooks'),
      tab(60, 2),
      tick(120),
    ];
    expect(brief(buildIntervals(log))).toEqual([
      [0, 60, 'A', 'bank_reconciliation', 'observed'],
      [60, 120, 'A', 'purchases', 'inferred'],
    ]);
  });

  it('stops carrying five minutes after time was last counted against the client', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), ctx(0, 2, null, 'purchases', 'quickbooks'), tab(60, 2)];
    for (let sec = 120; sec <= 480; sec += 60) log.push(tick(sec));
    expect(brief(buildIntervals(log))).toEqual([
      [0, 60, 'A', 'bank_reconciliation', 'observed'],
      [60, 360, 'A', 'purchases', 'inferred'],
      [360, 480, null, 'purchases', 'unknown'],
    ]);
  });

  it('carries the most recent client, and prefers the one last seen in the same tab', () => {
    const log = [
      ctx(0, 1, 'A'),
      ctx(0, 2, 'B', 'sales'),
      ctx(0, 3, null, 'tax'),
      tab(0, 1),
      tab(30, 2),
      tab(60, 3),
      ctx(90, 1, null, 'transactions'),
      tab(90, 1),
      tick(120),
    ];
    expect(brief(buildIntervals(log))).toEqual([
      [0, 30, 'A', 'bank_reconciliation', 'observed'],
      [30, 60, 'B', 'sales', 'observed'],
      [60, 90, 'B', 'tax', 'inferred'],
      [90, 120, 'A', 'transactions', 'inferred'],
    ]);
  });

  it('forgets the browser state when the service worker restarts', () => {
    const log = [
      ctx(0, 1, 'A'),
      tab(0, 1),
      focus(0),
      life(30, 'sw-start'),
      tick(60),
      ctx(70, 1, 'A'),
      tab(70, 1),
      focus(70),
      tick(90),
    ];
    expect(brief(buildIntervals(log)).map(([a, b]) => [a, b])).toEqual([
      [0, 30],
      [70, 90],
    ]);
  });

  it('keeps a pause across a service worker restart', () => {
    const log = [
      ctx(0, 1, 'A'),
      tab(0, 1),
      focus(0),
      life(10, 'pause'),
      life(20, 'sw-start'),
      ctx(20, 1, 'A'),
      tab(20, 1),
      focus(20),
      tick(60),
    ];
    expect(brief(buildIntervals(log)).map(([a, b]) => [a, b])).toEqual([[0, 10]]);
  });

  it.each([
    ['a minute', 60],
    ['an hour', 3600],
  ])('forgets what was open before a pause of %s, during which nothing is noted', (_, length) => {
    const end = 10 + length;
    const log = [
      ctx(0, 1, 'A'),
      tab(0, 1),
      focus(0),
      life(10, 'pause'),
      // Tab 1 moved on, unseen, in the meantime.
      life(end, 'resume'),
      life(end, 'sw-start'),
      idle(end, 'active'),
      focus(end),
      tab(end, 1),
      ctx(end + 1, 1, null),
      tick(end + 10),
    ];
    expect(brief(buildIntervals(log))).toEqual([
      [0, 10, 'A', 'bank_reconciliation', 'observed'],
      [end + 1, end + 10, null, 'bank_reconciliation', 'unknown'],
    ]);
  });
});

describe('buildIntervals: restarts and answers', () => {
  it('takes the answer when a page is recorded without and with its client at one moment', () => {
    const blank = said(10, 1, null, 'other', 'none');
    const named = said(10, 1, 'A', 'other', 'none');
    const known = said(10, 1, 'A', 'sales', 'model');
    const start = [ctx(0, 1, 'B', 'tax'), tab(0, 1)];
    for (const log of [
      [...start, blank, named, known, tick(30)],
      [...start, known, named, blank, tick(30)],
    ]) {
      expect(brief(buildIntervals(log))).toEqual([
        [0, 10, 'B', 'tax', 'observed'],
        [10, 30, 'A', 'sales', 'observed'],
      ]);
    }
  });

  it('does not take the answer of another page, tab or application at that moment', () => {
    const blank = said(10, 1, null, 'tax');
    for (const other of [said(10, 1, 'A', 'sales'), said(10, 2, 'A', 'tax')]) {
      expect(canonicalise([blank, other])).toHaveLength(2);
    }
    expect(canonicalise([ctx(10, 1, null, 'other', null), said(10, 1, 'A', 'other')])).toHaveLength(
      2,
    );
  });

  it('keeps suggesting what the tab last showed after the worker restarts', () => {
    const log = [ctx(0, 1, 'A'), tab(0, 1), ctx(10, 1, null), tab(11, 2), ctx(11, 2, 'B')];
    const back = [tab(40, 1), life(60, 'sw-start'), tab(60, 1), ctx(60, 1, null), tick(90)];
    expect(brief(buildIntervals([...log, ...back])).at(-1)).toEqual([
      40,
      90,
      'A',
      'bank_reconciliation',
      'inferred',
    ]);
  });
});

// ---- Property tests against an independent second-by-second model ----

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomLog(seed: number): Observation[] {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const n = 5 + Math.floor(r() * 60);
  const log: Observation[] = [];
  let sec = 0;
  for (let k = 0; k < n; k++) {
    sec += pick([0, 1, 2, 5, 14, 20, 45, 60, 90, 91, 200, 299, 301]);
    const tabId = pick([1, 2, 3]);
    const roll = r();
    if (roll < 0.15)
      log.push(
        said(
          sec,
          tabId,
          pick(['A', 'B', null, null]),
          pick(['sales', 'other', 'other'] as const),
          pick(['none', 'none', 'model', 'layout', 'address'] as const),
        ),
      );
    else if (roll < 0.3)
      log.push(
        ctx(
          sec,
          tabId,
          pick(['A', 'B', null]),
          pick(['sales', 'tax'] as const),
          pick(['xero', 'xero', 'quickbooks', null] as const),
        ),
      );
    else if (roll < 0.45) log.push(tab(sec, tabId));
    else if (roll < 0.6) log.push(focus(sec, r() < 0.7));
    else if (roll < 0.72)
      log.push(idle(sec, pick(['active', 'active', 'idle', 'locked'] as const)));
    else if (roll < 0.8) log.push(life(sec, pick(['sw-start', 'pause', 'resume'] as const)));
    else log.push(tick(sec));
  }
  return log;
}

/** Mostly pages opening and then saying what they are, with a restart or a pause now and then. */
function randomPages(seed: number): Observation[] {
  const r = rng(seed * 104_729);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const log: Observation[] = [tab(0, 1)];
  let sec = 0;
  for (let k = 0; k < 40; k++) {
    sec += pick([0, 1, 2, 3, 7, 8, 14, 15, 16, 30]);
    const roll = r();
    const tabId = pick([1, 1, 2]);
    if (roll < 0.1) log.push(tab(sec, tabId));
    else if (roll < 0.14) log.push(life(sec, pick(['sw-start', 'pause', 'resume'] as const)));
    else if (roll < 0.24) log.push(ctx(sec, tabId, pick(['A', 'B', null]), pick(['other', 'tax'])));
    else {
      const task = pick(['none', 'none', 'model', 'layout', 'address'] as const);
      const workflow = task === 'none' ? 'other' : pick(['sales', 'tax', 'other'] as const);
      log.push(said(sec, tabId, pick(['A', 'A', 'B', null, null, null]), workflow, task));
    }
  }
  return log;
}

/** Independent model: replays state for each whole second and decides whether it counts. */
function oracle(log: Observation[], maxGapSec: number, carrySec = 300) {
  const events = canonicalise(log);
  const counted = new Map<number, string>();
  if (events.length === 0) return counted;
  const first = (events[0] as Observation).ts;
  const last = (events[events.length - 1] as Observation).ts;
  let carryOrg: string | null = null;
  let carryUntil = 0;
  for (let t = first; t < last; t += S) {
    const before = events.filter((e) => e.ts <= t);
    const after = events.find((e) => e.ts > t);
    const prevTs = (before[before.length - 1] as Observation).ts;
    if (before.some((e) => e.ts === t && e.kind === 'lifecycle' && e.event === 'pause'))
      carryOrg = null;
    if (!after || after.ts - prevTs > maxGapSec * S) continue;

    let idleState = 'active';
    let paused = false;
    let active: number | null = null;
    let tabs = new Map<
      number,
      { p: string | null; o: string | null; w: string; seen: string | null }
    >();
    // What each tab showed before the worker restarted, which it may still be suggested.
    let old: typeof tabs = new Map();
    for (const [k, e] of before.entries()) {
      const quiet = k > 0 && e.ts - (before[k - 1] as Observation).ts > maxGapSec * S;
      if (e.kind === 'activeTab') active = e.tabId;
      else if (e.kind === 'idle') idleState = e.state;
      else if (e.kind === 'lifecycle') {
        if (e.event === 'pause') {
          paused = true;
          old = new Map();
          for (const x of tabs.values()) x.seen = null;
        } else if (e.event === 'resume') paused = false;
        else {
          idleState = 'active';
          active = null;
          old = e.event === 'sw-start' ? new Map([...old, ...tabs]) : new Map();
          tabs = new Map();
        }
      }
      if (quiet) old = new Map();
      if (e.kind === 'context') {
        const prev = tabs.get(e.tabId) ?? old.get(e.tabId);
        let seen = prev && prev.p === e.provider ? prev.seen : null;
        if (e.provider === null) seen = null;
        if (e.provider !== null && e.orgKey !== null) seen = e.orgKey;
        tabs.set(e.tabId, { p: e.provider, o: e.orgKey, w: e.workflow, seen });
      }
    }
    if (idleState !== 'active' || paused || active === null) continue;
    const c = tabs.get(active);
    if (!c || c.p === null) continue;
    if (c.o) {
      counted.set(t, `${c.o}|${c.w}|observed`);
      carryOrg = c.o;
      carryUntil = t + S + carrySec * S;
    } else if (c.seen) {
      counted.set(t, `${c.seen}|${c.w}|inferred`);
    } else if (carryOrg && t < carryUntil) {
      counted.set(t, `${carryOrg}|${c.w}|inferred`);
    } else {
      counted.set(t, `null|${c.w}|unknown`);
    }
  }
  return counted;
}

function sampled(intervals: Interval[]) {
  const m = new Map<number, string>();
  for (const i of intervals) {
    for (let t = i.start; t < i.end; t += S) m.set(t, `${i.orgKey}|${i.workflow}|${i.attribution}`);
  }
  return m;
}

describe('buildIntervals: properties over random logs', () => {
  const seeds = Array.from({ length: 300 }, (_, k) => k + 1);

  it('matches the second-by-second model exactly', () => {
    for (const seed of seeds) {
      const log = randomLog(seed);
      expect(sampled(buildIntervals(log)), `seed ${seed}`).toEqual(oracle(log, 90));
    }
    // 300 logs checked second by second: slow when the whole suite runs at once.
  }, 30_000);

  it('matches the model when pages say what they are once loaded', () => {
    for (const seed of seeds) {
      const log = randomPages(seed);
      expect(sampled(buildIntervals(log)), `seed ${seed}`).toEqual(oracle(log, 90));
    }
  }, 30_000);

  it('is sorted, never overlaps, and never exceeds wall time', () => {
    for (const seed of seeds) {
      const log = randomLog(seed);
      const out = buildIntervals(log);
      const tss = log.map((o) => o.ts);
      const wall = tss.length ? Math.max(...tss) - Math.min(...tss) : 0;
      let total = 0;
      for (let k = 0; k < out.length; k++) {
        const i = out[k] as Interval;
        expect(i.end).toBeGreaterThan(i.start);
        if (k > 0) expect(i.start).toBeGreaterThanOrEqual((out[k - 1] as Interval).end);
        total += i.end - i.start;
      }
      expect(total, `seed ${seed}`).toBeLessThanOrEqual(wall);
    }
  });

  it('is unchanged by duplicated and reordered input', () => {
    for (const seed of seeds) {
      const log = randomLog(seed);
      const r = rng(seed * 7919);
      const noisy = [...log, ...log.filter(() => r() < 0.5)].sort(() => r() - 0.5);
      expect(buildIntervals(noisy), `seed ${seed}`).toEqual(buildIntervals(log));
    }
  });
});

describe('the kind of page', () => {
  const page = (sec: number, family?: 'xero_files' | 'xero_home', v = 3): Observation => ({
    kind: 'context',
    ts: at(sec),
    tabId: 1,
    provider: 'xero',
    orgKey: 'A',
    workflow: 'other',
    source: 'url',
    v,
    taskSource: 'none',
    ...(family ? { family } : {}),
  });

  it('goes with the time spent on it', () => {
    const out = buildIntervals([
      tab(0, 1),
      page(0, 'xero_home'),
      page(30, 'xero_files'),
      page(60),
      tick(90),
    ]);
    expect(out.map((i) => i.family)).toEqual(['xero_home', 'xero_files', undefined]);
  });

  it('leaves records from before it was kept reading as they did', () => {
    const [old] = buildIntervals([tab(0, 1), page(0, undefined, 2), tick(60)]);
    expect(old).toEqual({
      id: old?.id,
      start: at(0),
      end: at(60),
      provider: 'xero',
      orgKey: 'A',
      workflow: 'other',
      attribution: 'observed',
      taskSource: 'none',
    });
  });
});
