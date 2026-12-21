import type { Timestamp } from './types.ts';

/**
 * Days, weeks and months in the practice's time zone, whatever zone the browser is in. Days are
 * calendar days, so the day the clocks go forward has 23 hours and the day they go back has 25.
 */

export const DEFAULT_ZONE = 'Europe/London';

export interface ZoneParts {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 is Sunday, 6 is Saturday. */
  weekday: number;
}

const DAY_MS = 86_400_000;
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const partFormats = new Map<string, Intl.DateTimeFormat>();

/** True when `zone` is a time zone this browser knows. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function partFormat(zone: string): Intl.DateTimeFormat {
  let format = partFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    partFormats.set(zone, format);
  }
  return format;
}

/** The wall-clock date and time at `ts` in `zone`. */
export function zoneParts(ts: Timestamp, zone: string): ZoneParts {
  const out: Record<string, string> = {};
  for (const p of partFormat(zone).formatToParts(ts)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour),
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WEEKDAYS[out.weekday ?? ''] ?? 0,
  };
}

/** The wall-clock reading at `ts`, written as if it were UTC. */
function wallAsUtc(ts: Timestamp, zone: string): number {
  const p = zoneParts(ts, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * The moment the clock in `zone` reads the given date and time. Out-of-range values roll over,
 * as with `Date.UTC`. A time the clocks skip lands just after the change; a time the clocks show
 * twice gives the first.
 */
export function zoneTime(
  zone: string,
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): Timestamp {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // The offsets either side of any change near this time.
  const offsets = new Set(
    [wall - DAY_MS, wall + DAY_MS].map((t) => wallAsUtc(t, zone) - (t - (t % 1000))),
  );
  const fits = [...offsets].map((o) => wall - o).filter((t) => wallAsUtc(t, zone) === wall);
  if (fits.length > 0) return Math.min(...fits);
  // Skipped by the clocks: use the offset from before the change.
  const before = wall - DAY_MS;
  return wall - (wallAsUtc(before, zone) - before);
}

/** Midnight at the start of the day `ts` falls in. */
export function dayStart(ts: Timestamp, zone: string): Timestamp {
  const p = zoneParts(ts, zone);
  return zoneTime(zone, p.year, p.month, p.day);
}

/** Midnight at the start of the day `days` calendar days after the day `ts` falls in. */
export function addDays(ts: Timestamp, days: number, zone: string): Timestamp {
  const p = zoneParts(ts, zone);
  return zoneTime(zone, p.year, p.month, p.day + days);
}

/** Midnight at the start of the Monday of the week `ts` falls in, moved by `offset` weeks. */
export function weekStart(ts: Timestamp, zone: string, offset = 0): Timestamp {
  const p = zoneParts(ts, zone);
  const back = (p.weekday + 6) % 7;
  return zoneTime(zone, p.year, p.month, p.day - back + offset * 7);
}

/** Midnight at the start of the month `ts` falls in, moved by `offset` months. */
export function monthStart(ts: Timestamp, zone: string, offset = 0): Timestamp {
  const p = zoneParts(ts, zone);
  return zoneTime(zone, p.year, p.month + offset, 1);
}

/** 0 is Sunday, 6 is Saturday. */
export function weekday(ts: Timestamp, zone: string): number {
  return zoneParts(ts, zone).weekday;
}

/** Monday to Friday. */
export function isWeekday(ts: Timestamp, zone: string): boolean {
  return weekday(ts, zone) % 6 !== 0;
}

/** Whole calendar days from the day `a` falls in to the day `b` falls in. */
export function daysApart(a: Timestamp, b: Timestamp, zone: string): number {
  const pa = zoneParts(a, zone);
  const pb = zoneParts(b, zone);
  return Math.round(
    (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / DAY_MS,
  );
}

/** The start of each day that `[from, to)` touches. */
export function daysIn(from: Timestamp, to: Timestamp, zone: string): Timestamp[] {
  const days: Timestamp[] = [];
  for (let d = dayStart(from, zone); d < to; d = addDays(d, 1, zone)) days.push(d);
  return days;
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** A cached `en-GB` date formatter that shows dates in `zone`. */
export function zoneFormat(zone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${zone}\0${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone });
    formats.set(key, format);
  }
  return format;
}
