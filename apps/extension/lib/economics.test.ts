import type { Activity, LineSource, WorkflowId, WorkLine } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { clientEconomics, percent } from './economics.ts';

const MIN = 60_000;
const line = (
  activity: Activity,
  minutes: number,
  source: LineSource = 'allocated',
  workflow: WorkflowId = 'bank_reconciliation',
): WorkLine => ({ day: 0, orgKey: 'abc', workflow, activity, source, ms: minutes * MIN });

// ABC Ltd in a complete month: ten hours against a £300 fee.
const abc = [
  line('bank_reconciliation', 180, 'recorded'),
  line('finding_invoices', 135),
  line('chasing_documents', 90),
  line('transactions', 105, 'recorded', 'transactions'),
  line('correcting_errors', 60),
  line('review', 30),
];

describe('clientEconomics', () => {
  it('works out the worked example', () => {
    const e = clientEconomics(abc, 30_000, 2_000, true);
    expect(e.ms).toBe(600 * MIN);
    expect(e.labourPence).toBe(20_000);
    expect(e.feeLessLabourPence).toBe(10_000);
    expect(e.margin).toBeCloseTo(1 / 3, 10);
    expect(percent(e.margin ?? 0)).toBe('33.3%');
    expect(
      e.activities.map((a) => [a.activity, a.ms / MIN, percent(a.share), a.labourPence]),
    ).toEqual([
      ['bank_reconciliation', 180, '30%', 6_000],
      ['finding_invoices', 135, '22.5%', 4_500],
      ['transactions', 105, '17.5%', 3_500],
      ['chasing_documents', 90, '15%', 3_000],
      ['correcting_errors', 60, '10%', 2_000],
      ['review', 30, '5%', 1_000],
    ]);
    expect(e.activities.reduce((s, a) => s + (a.labourPence ?? 0), 0)).toBe(e.labourPence);
    expect(e.finding).toBe(
      'Finding and chasing documents took 3h 45m, or 37.5% of recorded time, £75 in labour. Which documents were hardest to get?',
    );
  });

  it('keeps the margin unavailable until only the person works on the client', () => {
    const e = clientEconomics(abc, 30_000, 2_000, false);
    expect(e.labourPence).toBe(20_000);
    expect(e.feeLessLabourPence).toBeNull();
    expect(e.margin).toBeNull();
  });

  it('leaves cost and margin unavailable without a labour cost', () => {
    const e = clientEconomics(abc, 30_000, null, true);
    expect(e.labourPence).toBeNull();
    expect(e.activities[0]?.labourPence).toBeNull();
    expect(e.margin).toBeNull();
    expect(e.finding).toBe(
      'Finding and chasing documents took 3h 45m, or 37.5% of recorded time. Which documents were hardest to get?',
    );
  });

  it('keeps a negative result and has no margin on a zero fee', () => {
    const loss = clientEconomics(abc, 15_000, 2_000, true);
    expect(loss.feeLessLabourPence).toBe(-5_000);
    expect(loss.margin).toBeCloseTo(-1 / 3, 10);
    expect(percent(loss.margin ?? 0)).toBe('−33.3%');
    const free = clientEconomics(abc, 0, 2_000, true);
    expect(free.feeLessLabourPence).toBe(-20_000);
    expect(free.margin).toBeNull();
  });

  it('chooses a different finding when other work dominates', () => {
    const errors = clientEconomics(
      [line('bank_reconciliation', 60, 'recorded'), line('correcting_errors', 40)],
      null,
      null,
      false,
    );
    expect(errors.finding).toBe(
      'Correcting errors took 40m, or 40% of recorded time. What needed putting right?',
    );
    const plain = clientEconomics([line('sales', 90, 'recorded', 'sales')], null, null, false);
    expect(plain.finding).toBe('Sales took the most time: 1h 30m, or 100%.');
  });

  it('never names documents from measured time alone', () => {
    const e = clientEconomics([line('purchases', 120, 'recorded', 'purchases')], null, 2_000, true);
    expect(e.finding).not.toMatch(/documents|invoices/);
  });

  it('separates measured, split and entered time', () => {
    const e = clientEconomics(
      [...abc, line('client_contact', 20, 'manual', 'other')],
      null,
      null,
      false,
    );
    expect([e.measuredMs, e.splitMs, e.enteredMs].map((ms) => ms / MIN)).toEqual([285, 315, 20]);
  });

  it('has nothing to say about no time', () => {
    expect(clientEconomics([], 30_000, 2_000, true).finding).toBeNull();
  });
});
