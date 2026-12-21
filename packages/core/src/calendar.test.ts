import { describe, expect, it } from 'vitest';
import {
  addDays,
  DEFAULT_ZONE,
  dayStart,
  daysApart,
  daysIn,
  isTimeZone,
  isWeekday,
  monthStart,
  weekStart,
  zoneParts,
  zoneTime,
} from './calendar.ts';

const LONDON = DEFAULT_ZONE;
const HOUR = 3_600_000;
const iso = (ts: number) => new Date(ts).toISOString();

describe('zoneTime', () => {
  it('reads London winter time as UTC and summer time an hour ahead', () => {
    expect(iso(zoneTime(LONDON, 2026, 1, 15))).toBe('2026-01-15T00:00:00.000Z');
    expect(iso(zoneTime(LONDON, 2026, 7, 15))).toBe('2026-07-14T23:00:00.000Z');
  });

  it('moves a time the clocks skip to just after the change', () => {
    // 29 March 2026: 01:00 GMT becomes 02:00 BST.
    expect(iso(zoneTime(LONDON, 2026, 3, 29, 1, 30))).toBe('2026-03-29T01:30:00.000Z');
  });

  it('gives the first of a time the clocks show twice', () => {
    // 25 October 2026: 01:30 happens in BST, then again in GMT.
    expect(iso(zoneTime(LONDON, 2026, 10, 25, 1, 30))).toBe('2026-10-25T00:30:00.000Z');
  });

  it('rolls over out-of-range days and months', () => {
    expect(zoneTime(LONDON, 2026, 13, 1)).toBe(zoneTime(LONDON, 2027, 1, 1));
    expect(zoneTime(LONDON, 2026, 3, 0)).toBe(zoneTime(LONDON, 2026, 2, 28));
  });
});

describe('days in London', () => {
  it('has 23 hours on the day the clocks go forward and 25 when they go back', () => {
    const spring = zoneTime(LONDON, 2026, 3, 29);
    const autumn = zoneTime(LONDON, 2026, 10, 25);
    expect(addDays(spring, 1, LONDON) - spring).toBe(23 * HOUR);
    expect(addDays(autumn, 1, LONDON) - autumn).toBe(25 * HOUR);
    expect(addDays(zoneTime(LONDON, 2026, 6, 1), 1, LONDON) - zoneTime(LONDON, 2026, 6, 1)).toBe(
      24 * HOUR,
    );
  });

  it('puts a moment just before and just after midnight on different days', () => {
    const midnight = zoneTime(LONDON, 2026, 7, 1);
    expect(dayStart(midnight - 1, LONDON)).toBe(zoneTime(LONDON, 2026, 6, 30));
    expect(dayStart(midnight, LONDON)).toBe(midnight);
    // 23:30 UTC on 30 June is already 1 July in London.
    expect(dayStart(Date.UTC(2026, 5, 30, 23, 30), LONDON)).toBe(midnight);
  });

  it('counts calendar days across a clock change', () => {
    const before = zoneTime(LONDON, 2026, 10, 24, 12);
    const after = zoneTime(LONDON, 2026, 10, 26, 0, 30);
    expect(daysApart(before, after, LONDON)).toBe(2);
    expect(daysIn(before, after, LONDON)).toEqual([
      zoneTime(LONDON, 2026, 10, 24),
      zoneTime(LONDON, 2026, 10, 25),
      zoneTime(LONDON, 2026, 10, 26),
    ]);
  });
});

describe('weeks and months', () => {
  it('starts weeks on Monday', () => {
    // Sunday 29 March 2026, late evening.
    const sunday = zoneTime(LONDON, 2026, 3, 29, 23, 30);
    expect(weekStart(sunday, LONDON)).toBe(zoneTime(LONDON, 2026, 3, 23));
    expect(weekStart(zoneTime(LONDON, 2026, 3, 30), LONDON)).toBe(zoneTime(LONDON, 2026, 3, 30));
    expect(weekStart(sunday, LONDON, 1)).toBe(zoneTime(LONDON, 2026, 3, 30));
    expect(weekStart(sunday, LONDON, -1)).toBe(zoneTime(LONDON, 2026, 3, 16));
  });

  it('makes the week of the spring change an hour short', () => {
    const monday = zoneTime(LONDON, 2026, 3, 23);
    expect(weekStart(monday, LONDON, 1) - monday).toBe(7 * 24 * HOUR - HOUR);
  });

  it('finds month starts across years and clock changes', () => {
    const april = zoneTime(LONDON, 2026, 4, 10);
    expect(monthStart(april, LONDON)).toBe(zoneTime(LONDON, 2026, 4, 1));
    expect(iso(monthStart(april, LONDON))).toBe('2026-03-31T23:00:00.000Z');
    expect(monthStart(april, LONDON, -1)).toBe(zoneTime(LONDON, 2026, 3, 1));
    expect(monthStart(zoneTime(LONDON, 2026, 12, 31, 23), LONDON, 1)).toBe(
      zoneTime(LONDON, 2027, 1, 1),
    );
  });

  it('knows weekdays', () => {
    expect(isWeekday(zoneTime(LONDON, 2026, 12, 18, 12), LONDON)).toBe(true);
    expect(isWeekday(zoneTime(LONDON, 2026, 12, 19, 12), LONDON)).toBe(false);
    expect(isWeekday(zoneTime(LONDON, 2026, 12, 20, 12), LONDON)).toBe(false);
  });
});

describe('other zones', () => {
  it('follows the practice zone, not the browser', () => {
    const ts = Date.UTC(2026, 6, 1, 2, 0); // 03:00 in London, 22:00 on 30 June in New York.
    expect(zoneParts(ts, LONDON).day).toBe(1);
    expect(zoneParts(ts, 'America/New_York').day).toBe(30);
    expect(iso(dayStart(ts, 'America/New_York'))).toBe('2026-06-30T04:00:00.000Z');
  });

  it('checks zone names', () => {
    expect(isTimeZone('Europe/London')).toBe(true);
    expect(isTimeZone('Europe/Nowhere')).toBe(false);
  });
});
