import { describe, expect, it } from 'vitest';
import { findingCards, findingsReady, reminderIcs, weekdaysAfter } from './findings.ts';
import type { ClientRow, Report } from './report.ts';

const HOUR = 3_600_000;

function client(name: string, ms: number, feePence: number | null, perHourPence: number | null) {
  return {
    orgKey: `xero.${name}`,
    name,
    label: null,
    provider: 'xero',
    ms,
    feePence,
    perHourPence,
  } as ClientRow;
}

function report(extra: Partial<Report> = {}): Report {
  return {
    from: new Date(2026, 11, 1).getTime(),
    to: new Date(2027, 0, 1).getTime(),
    current: false,
    placedMs: 40 * HOUR,
    workingDaysRecorded: 18,
    below: { below: 2, of: 5 },
    targetPence: 6000,
    clients: [client('Client 004', 3 * HOUR + 4 * 60_000, 9500, 3100)],
    byWorkflow: [
      { workflow: 'bank_reconciliation', ms: 18 * HOUR + 20 * 60_000 },
      { workflow: 'tax', ms: 9 * HOUR + 45 * 60_000 },
    ],
    ...extra,
  } as Report;
}

describe('findingsReady', () => {
  it('needs ten working days, fifteen placed hours and three clients with a rate', () => {
    expect(findingsReady(report())).toBe(true);
    expect(findingsReady(report({ workingDaysRecorded: 9 }))).toBe(false);
    expect(findingsReady(report({ placedMs: 14 * HOUR }))).toBe(false);
    expect(findingsReady(report({ below: { below: 0, of: 2 } }))).toBe(false);
  });
});

describe('findingCards', () => {
  it('names the lowest earner and the largest task', () => {
    const [low, task] = findingCards(report(), null);
    expect(low).toEqual({
      label: 'Reprice first',
      title: 'Client 004 earns £31 an hour',
      detail: '£95 a month for 3h 04m of work.',
    });
    expect(task?.title).toMatch(/^Bank reconciliation: 18h 20m/);
    expect(task?.detail).toMatch(/^The largest task, ahead of .+ at 9h 45m.$/);
  });

  it('compares a finished month with the one before', () => {
    const previous = report({ clients: [client('Client 004', 1 * HOUR, 9500, 9500)] });
    const cards = findingCards(report(), previous);
    expect(cards[2]).toMatchObject({
      label: 'Worth a look',
      title: '1 client took twice their usual time',
    });
  });

  it('makes no comparison for a month still running', () => {
    const previous = report({ clients: [client('Client 004', 1 * HOUR, 9500, 9500)] });
    expect(findingCards(report({ current: true }), previous)).toHaveLength(2);
  });
});

describe('reminder', () => {
  it('counts weekdays only', () => {
    const friday = new Date(2027, 0, 1, 15).getTime();
    expect(weekdaysAfter(friday, 1).getDay()).toBe(1);
    expect(weekdaysAfter(friday, 5).getDate()).toBe(8);
  });

  it('writes a calendar file with one event', () => {
    const ics = reminderIcs(new Date(2027, 0, 8, 9), Date.UTC(2027, 0, 1));
    expect(ics).toContain('DTSTART:20270108T090000');
    expect(ics).toContain('SUMMARY:Review Mirror figures');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });
});
