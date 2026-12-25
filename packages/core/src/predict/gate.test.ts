import { describe, expect, it } from 'vitest';
import { signals } from '../../../../apps/requests/src/bench/signals.ts';
import madeUp from '../../../../scripts/lab/fixtures/made-up-pages.json';
import type { CorrectionBody, TaskAnswer } from '../bench/contract.ts';
import { MAPPINGS, type MappingList } from '../providers/mappings.ts';
import {
  answerFor,
  type Candidate,
  gate,
  heldOut,
  type LabelledAddress,
  promoted,
  scores,
} from './gate.ts';

// Invented addresses, accounts and labels: see scripts/lab/fixtures/README.md.
const PAGES = madeUp as LabelledAddress[];
const TEST_LIST: MappingList = { current: 1, sets: [{ version: 1, mappings: [] }] };
const page = (id: string) => PAGES.find((p) => p.id === id) as LabelledAddress;
const files: Candidate = { family: 'xero_files', task: 'purchases', madeFrom: '2026-01-31' };
const home: Candidate = {
  family: 'quickbooks_home',
  task: 'transactions',
  madeFrom: '2026-01-31',
};

/** What one practice would send: only counts. */
const practice = (confirmed: TaskAnswer, n = 4): CorrectionBody => ({
  v: 1,
  rows: [
    {
      provider: 'xero',
      family: 'xero_files',
      mapping: 1,
      suggested: 'other',
      confirmed,
      band: 'none',
      reason: 'wrong',
      n,
    },
  ],
});

describe('from many practices’ answers to a mapping, and back', () => {
  it('proposes, reproduces, tests, promotes into a test list, and goes back', () => {
    // Four practices are too few, however many answers each gave.
    const four = Array.from({ length: 4 }, () => practice('purchases', 20));
    expect(signals(four, [])).toEqual([]);
    const [signal] = signals([...four, practice('purchases')], []);
    expect(signal).toMatchObject({ family: 'xero_files', answer: 'purchases', state: 'agreed' });

    // The fault is there on a page nobody sent: Mirror gives it no task.
    const fault = page('files-5');
    expect(answerFor(fault, TEST_LIST).task).toBe('other');
    expect(fault.task).toBe('purchases');

    const result = gate(files, TEST_LIST, PAGES, { real: false });
    expect(result).toMatchObject({ passes: true, refused: [], breaks: [], tried: 6, right: 6 });
    expect(result.fixes).toContain('files-5');

    const next = promoted(TEST_LIST, files, {
      pages: 'made-up',
      on: '2026-03-01',
      tried: result.tried,
      right: result.right,
    });
    expect(next.current).toBe(2);
    expect(answerFor(fault, next).task).toBe('purchases');

    const old = scores(PAGES, TEST_LIST);
    expect(scores(PAGES, next)).not.toEqual(old);
    expect(scores(PAGES, { ...next, current: 1 })).toEqual(old);
    // Nothing here touched what ships.
    expect(MAPPINGS.sets).toEqual([{ version: 1, mappings: [] }]);
  });

  it('proposes nothing firm when practices disagree', () => {
    const split = [
      ...Array.from({ length: 3 }, () => practice('purchases')),
      ...Array.from({ length: 3 }, () => practice('transactions')),
    ];
    expect(signals(split, [])[0]?.state).toBe('conflict');
  });
});

describe('gate', () => {
  it('blocks a mapping that would break pages that are right now', () => {
    const result = gate(home, TEST_LIST, PAGES, { real: false });
    expect(result.passes).toBe(false);
    expect(result.breaks).toContain('quickbooks-home-3');
    expect(result.refused.join(' ')).toMatch(/Breaks protected pages: quickbooks-home-3/);
    expect(result.refused.join(' ')).toMatch(/Right on 3 of 6/);
  });

  it('refuses a loss on a protected page even when every later page is right', () => {
    const early = {
      ...page('files-1'),
      id: 'early',
      task: 'other' as const,
      protected: true as const,
    };
    const result = gate(files, TEST_LIST, [...PAGES, early], { real: false });
    expect(result.right).toBe(result.tried);
    expect(result.refused).toEqual(['Breaks protected pages: early.']);
  });

  it('never lets made-up pages support a mapping that would ship', () => {
    const result = gate(files, MAPPINGS, PAGES, { real: true });
    expect(result.passes).toBe(false);
    expect(result.refused[0]).toBe('Only made-up pages support it. It needs real ones.');
    // Five real ones among them would, and four would not.
    const real = (n: number) =>
      PAGES.map((p) =>
        Number(/^files-(\d)$/.exec(p.id)?.[1] ?? 0) > 8 - n ? { ...p, pages: 'real' as const } : p,
      );
    expect(gate(files, MAPPINGS, real(5), { real: true })).toMatchObject({
      passes: true,
      tried: 5,
    });
    expect(gate(files, MAPPINGS, real(4), { real: true }).passes).toBe(false);
  });

  it('counts each account once, however many pages came from it', () => {
    const one = PAGES.map((p) => (/^files-[3-8]$/.test(p.id) ? { ...p, group: 'account-9' } : p));
    const result = gate(files, TEST_LIST, one, { real: false });
    expect(result).toMatchObject({ passes: false, tried: 1, right: 1 });
    expect(result.refused[0]).toMatch(/^Other accounts with later pages of its kind: 1\./);
    // The same pages given twice are no more accounts.
    expect(gate(files, TEST_LIST, [...PAGES, ...PAGES], { real: false }).tried).toBe(6);
    // One page wrong is enough for its account not to count as right.
    const wrong = { ...page('files-3'), id: 'files-9', task: 'other' as const };
    expect(gate(files, TEST_LIST, [...PAGES, wrong], { real: false })).toMatchObject({
      passes: false,
      tried: 6,
      right: 5,
    });
  });

  it('refuses what Mirror already says, or what puts nothing right', () => {
    const next = promoted(TEST_LIST, files, { pages: 'made-up', on: '', tried: 6, right: 6 });
    expect(gate(files, next, PAGES, { real: false }).refused).toEqual([
      'Mirror already says this.',
      'No page Mirror gets wrong now would be put right.',
    ]);
  });

  it('judges on later pages from groups it was not made from', () => {
    const ids = heldOut(PAGES, files).map((p) => p.id);
    // Two it was made from, and a later near copy of one of them.
    for (const id of ['files-1', 'files-2', 'files-copy']) expect(ids).not.toContain(id);
    expect(ids).toContain('files-3');
    // Pages of other kinds had no part in it, whatever their day.
    expect(ids).toContain('xero-home-early');
  });

  it('scores each application and task, and counts wrong clients', () => {
    const now = scores(PAGES, TEST_LIST);
    expect(now.map((s) => s.of)).toContain('freeagent payroll');
    expect(now.find((s) => s.of === 'xero purchases')).toMatchObject({
      precision: 1,
      wanted: 10,
      right: 1,
      recall: 0.1,
      abstained: 9,
      wrongClient: 0,
    });
    const wrong = PAGES.map((p) => (p.id === 'xero-bills' ? { ...p, client: '!Zzz9!' } : p));
    expect(scores(wrong, TEST_LIST).find((s) => s.of === 'xero')?.wrongClient).toBe(1);
  });
});
