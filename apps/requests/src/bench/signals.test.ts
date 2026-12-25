import { describe, expect, it } from 'vitest';
import type { CorrectionBody, CorrectionRow } from './contract.ts';
import { signals } from './signals.ts';

const row = (more: Partial<CorrectionRow> = {}): CorrectionRow => ({
  provider: 'xero',
  family: 'xero_files',
  mapping: 1,
  suggested: 'other',
  confirmed: 'purchases',
  band: 'high',
  reason: 'wrong',
  n: 3,
  ...more,
});
const body = (...rows: CorrectionRow[]): CorrectionBody => ({ v: 1, rows });
const many = (count: number, ...rows: CorrectionRow[]) =>
  Array.from({ length: count }, () => body(...rows));

describe('signals from corrections', () => {
  it('lists what 5 practices answered, and nothing from 4', () => {
    expect(signals(many(4, row()), [])).toEqual([]);
    expect(signals(many(5, row()), [])).toEqual([
      {
        family: 'xero_files',
        mapping: 1,
        suggested: 'other',
        answer: 'purchases',
        practices: 5,
        agreement: 100,
        state: 'agreed',
      },
    ]);
  });

  it('gives a practice one vote, however often and in however many rows it answered', () => {
    const loud = body(
      row({ n: 20 }),
      row({ n: 20, band: 'low' }),
      row({ n: 20, band: 'none', reason: 'no_answer' }),
    );
    expect(signals([loud, ...many(3, row())], [])).toEqual([]);
    const [signal] = signals([loud, ...many(5, row({ confirmed: 'sales' }))], []);
    expect(signal).toMatchObject({ answer: 'sales', practices: 6, agreement: 83 });
  });

  it('takes the more frequent of a practice’s own answers, and none when they tie', () => {
    const mostly = body(row({ n: 9 }), row({ n: 3, confirmed: 'sales' }));
    expect(signals(Array(5).fill(mostly), [])[0]).toMatchObject({ answer: 'purchases' });
    const tied = body(row({ n: 4 }), row({ n: 4, confirmed: 'sales' }));
    expect(signals([tied, ...many(4, row())], [])).toEqual([]);
  });

  it('takes "I’m not sure" for no answer at all', () => {
    const unsure = row({ n: 4, confirmed: 'other', band: 'none', reason: 'no_answer' });
    expect(signals(many(5, unsure), [])).toEqual([]);
    expect(signals(many(5, unsure, row()), [])[0]).toMatchObject({
      answer: 'purchases',
      practices: 5,
      state: 'agreed',
    });
  });

  it('marks an answer under 70 percent agree on as a conflict', () => {
    const split = (yes: number, no: number) =>
      signals([...many(yes, row()), ...many(no, row({ confirmed: 'sales' }))], [])[0];
    expect(split(7, 3)).toMatchObject({ state: 'agreed', agreement: 70 });
    expect(split(6, 3)).toMatchObject({ state: 'conflict', agreement: 67 });
  });

  it('holds back three times as many practices as the period before', () => {
    const state = (now: number, before: number) =>
      signals(many(now, row()), many(before, row()))[0]?.state;
    expect(state(14, 5)).toBe('agreed');
    expect(state(15, 5)).toBe('held');
    // Nobody answered this before, though others did about the same mapping.
    expect(signals(many(5, row()), many(5, row({ family: 'xero_home' })))[0]?.state).toBe('held');
    // The mapping itself is new, so there is no earlier figure to have jumped from.
    expect(signals(many(5, row({ mapping: 2 })), many(5, row()))[0]?.state).toBe('agreed');
  });

  it('keeps versions and suggestions apart, and says when no task fits', () => {
    expect(signals([...many(4, row()), ...many(4, row({ mapping: 2 }))], [])).toEqual([]);
    const [signal] = signals(many(5, row({ confirmed: 'other', reason: 'unsupported' })), []);
    expect(signal?.answer).toBe('unsupported');
  });
});
