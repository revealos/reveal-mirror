import {
  type Cell,
  checkRelease,
  type ImpactPlan,
  type MonthInput,
  RELEASE_RULES,
  type Release,
} from '@mirror/core';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Measurement } from '../../lib/impact.ts';
import type { PracticeHistory } from '../../lib/metrics.ts';
import { OwnHistory, SimilarPractices } from './Compare.tsx';
import { Impact } from './Impact.tsx';
import type { PeerData } from './usePeerData.ts';

const HOUR = 3_600_000;
const month = (key: string, chasing: number): MonthInput => ({
  month: key,
  complete: true,
  clients: {
    'xero.A': { chasing_documents: chasing * HOUR, sales: (40 - chasing) * HOUR },
  },
  counts: { 'xero.A': { revisits: 2 } },
  contributors: 3,
  mine: true,
  agreed: 3,
  marked: 'all',
});
const history: PracticeHistory = {
  zone: 'Europe/London',
  months: [month('2026-10', 4), month('2026-11', 6)],
  until: '2026-12',
  joined: new Map(),
  marked: { '2026-10': 'all', '2026-11': 'all' },
};
const traits = { mix: 'bookkeeping', size: '2-5' } as const;
const off: PeerData = { on: false, releases: [], fetchedAt: null };
const release = (kind: Release['kind'], period: string, cells: Cell[]): PeerData => {
  const r = checkRelease({ v: 1, kind, period, built: '2026-12-16', rules: RELEASE_RULES, cells });
  if (!r) throw new Error('not a release');
  return { on: true, releases: [r], fetchedAt: 1 };
};
const text = (e: ReactElement) =>
  renderToStaticMarkup(e)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
const nothing = () => {};

beforeAll(() => {
  Object.assign(globalThis, { browser: { runtime: { getURL: (path: string) => path } } });
});

describe('beside your own history', () => {
  it('shows the figure, the month before and the sum behind it', () => {
    const t = text(<OwnHistory history={history} month="2026-11" onMarked={nothing} />);
    expect(t).toContain('Finding invoices and chasing documents 15%');
    expect(t).toContain('Before: Oct 10%');
    expect(t).toContain('6h 00m');
    expect(t).toContain('November 2026, the whole practice.');
  });

  it('uses the latest whole month while the one on screen is running', () => {
    const t = text(<OwnHistory history={history} month="2026-12" onMarked={nothing} />);
    expect(t).toContain('In November 2026, was time');
  });

  it('starts with nothing', () => {
    const none = { ...history, months: [] };
    expect(text(<OwnHistory history={none} month="2026-12" onMarked={nothing} />)).toContain(
      'This starts with your first whole month',
    );
  });
});

describe('beside similar practices', () => {
  const similar = (peer: PeerData, about: typeof traits | null = traits) =>
    text(<SimilarPractices history={history} month="2026-11" traits={about} peer={peer} />);

  it('shows no figure while off, without a kind of practice, or without a group', () => {
    const empty = { on: true, releases: [], fetchedAt: 1 };
    expect(similar(off)).toContain('not switched on');
    expect(similar(empty, null)).toContain('First say what kind of practice');
    expect(similar(empty)).toContain('Not enough comparable practices yet.');
    for (const t of [similar(off), similar(empty, null), similar(empty)])
      expect(t).not.toMatch(/\d/);
  });

  it('sets 15% beside a middle of 10%, and says who that is', () => {
    const t = similar(
      release('peer', '2026-11', [
        {
          metric: 'chasing_share@1',
          path: ['bookkeeping', '2-5'],
          practices: '20-49',
          median: 10,
        },
      ]),
    );
    expect(t).toContain('5 points above the middle practice, 50% higher.');
    expect(t).toContain('20 to 49 practices');
    expect(t).toContain('yours may be one of the practices in it');
    expect(t).toContain('chose to take part');
    expect(t).not.toMatch(/\b(rank|industry|average practice|saved?)\b/i);
  });
});

describe('a measured change', () => {
  const measured = (
    over: Partial<Measurement['result']> = {},
    plan: Partial<ImpactPlan> = {},
  ): Measurement => ({
    action: {
      id: 'one',
      client: '',
      decision: 'Ask for paperwork on a set day',
      owner: '',
      due: '',
      status: 'open',
      created: 1,
      measure: {
        v: 1,
        change: 'process',
        startedOn: '2026-08-01',
        clients: 'all',
        target: { metric: 'chasing_share' },
        months: 1,
        reviewOn: '2026-10-01',
        created: 1,
        baseline: { at: 1, registry: 1, rules: 1, months: [] },
        ...plan,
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
      whole: { before: 40 * HOUR, after: 38 * HOUR },
      visits: { before: 2, after: 2 },
      unknown: { before: 0, after: 0 },
      months: { before: ['2026-07'], left: ['2026-08'], after: ['2026-09'] },
      clients: 6,
      inScope: 6,
      stops: [],
      caveats: ['short'],
      agreed: true,
      ...over,
    },
    kept: false,
    first: null,
  });
  const impact = (m: Measurement[], peer = off) =>
    text(
      <Impact
        db={() => Promise.reject(new Error('not opened'))}
        measured={m}
        measuring={null}
        names={[]}
        history={history}
        traits={traits}
        peer={peer}
        onDone={nothing}
        onChange={async () => {}}
        onMarked={nothing}
      />,
    );

  it('shows both sides, what to bear in mind, and that no cause is shown', () => {
    const t = impact([measured()]);
    expect(t).toContain('2h 00m less, 25% lower: 8h 00m a month before and 6h 00m after.');
    expect(t).toContain('6 of 6 clients');
    expect(t).toContain('Fewer than three months');
    expect(t).toContain('It does not show that the change was the reason.');
    expect(t).not.toMatch(/\b(saved?|extra revenue|because of)\b/i);
  });

  it('gives the reason and no answer buttons where nothing can be concluded', () => {
    const t = impact([
      measured({ verdict: 'insufficient', change: null, relative: null, stops: ['people'] }),
    ]);
    expect(t).toContain('cannot be compared fairly');
    expect(t).toContain('A different number of people');
    expect(t).not.toContain('This looks right');
  });

  it('shows worse results elsewhere as they are, with those that had none', () => {
    const cell: Cell = {
      metric: 'chasing_share@1',
      path: ['process', 'bookkeeping'],
      practices: '50-99',
      median: 5,
      middle: [-5, 10],
      unusable: 30,
    };
    const t = impact([measured()], release('outcome', '2026-H2', [cell]));
    expect(t).toContain('5% more in the middle practice, from 50 to 99 practices');
    expect(t).toContain('between 5% less and 10% more');
    expect(t).toContain('About 30% of the practices that measured this had no usable result');
    expect(impact([measured()], { on: true, releases: [], fetchedAt: 1 })).toContain(
      'Not enough comparable practices yet.',
    );
    expect(impact([measured()])).not.toContain('What happened elsewhere?');
  });

  it('sets nothing from elsewhere beside a job that is not the one shared', () => {
    const cell: Cell = {
      metric: 'job_minutes@1',
      path: ['process', 'bookkeeping'],
      practices: '50-99',
      median: -20,
      middle: [-30, -10],
      unusable: 30,
    };
    const peer = release('outcome', '2026-H2', [cell]);
    expect(impact([measured({}, { target: { job: 'documents' } })], peer)).toContain(
      '20% less in the middle practice',
    );
    expect(impact([measured({}, { target: { job: 'all' } })], peer)).not.toContain(
      'What happened elsewhere?',
    );
  });

  it('gives no time by application until the months after are over', () => {
    const software: Partial<ImpactPlan> = {
      change: 'software_replaced',
      tools: { from: 'dext', to: 'apron' },
      target: { job: 'documents' },
    };
    expect(impact([measured({}, software)])).toContain('Time by application');
    const early = measured(
      { verdict: 'insufficient', before: null, after: null, stops: ['not_yet'] },
      software,
    );
    expect(impact([early])).toContain('There will be something to compare from');
    expect(impact([early])).not.toContain('Time by application');
  });

  it('is not there until something is measured', () => {
    expect(impact([])).toBe('');
  });
});
