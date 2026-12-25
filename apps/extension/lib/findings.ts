import type { Report } from './report.ts';
import { pounds } from './report.ts';
import { formatDuration, WORKFLOW_LABELS } from './summary.ts';

const HOUR = 3_600_000;

/** Per-hour figures are treated as reliable once a month has all three. */
export const FINDINGS_NEED = { workingDays: 10, placedMs: 15 * HOUR, ratedClients: 3 };

/** Clients are compared with last month only when both months have at least this much time. */
const COMPARE_MIN_MS = 30 * 60_000;

export function findingsReady(report: Report): boolean {
  return (
    report.workingDaysRecorded >= FINDINGS_NEED.workingDays &&
    report.placedMs >= FINDINGS_NEED.placedMs &&
    report.below.of >= FINDINGS_NEED.ratedClients
  );
}

/** The date `days` weekdays after `now`, at 9am. Used for when early figures should firm up. */
export function weekdaysAfter(now: number, days: number): Date {
  const d = new Date(now);
  d.setHours(9, 0, 0, 0);
  let left = Math.max(1, days);
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() % 6 !== 0) left--;
  }
  return d;
}

export interface FindingCard {
  label: string;
  title: string;
  detail: string;
}

const MONTH_NAME = new Intl.DateTimeFormat('en-GB', { month: 'long' });

/**
 * Plain sentences from figures Mirror already has. Every number is time, a fee or a count of
 * clients. A comparison with the previous month is made only for a month that has ended.
 */
export function findingCards(report: Report, previous: Report | null): FindingCard[] {
  const cards: FindingCard[] = [];
  const lowest = report.clients[0];
  if (lowest && lowest.perHourPence !== null && lowest.feePence !== null) {
    const below = lowest.perHourPence < report.targetPence;
    cards.push({
      label: below ? 'Reprice first' : 'Lowest per hour',
      title: `${lowest.label ?? lowest.name} earns ${pounds(lowest.perHourPence)} an hour`,
      detail: `${pounds(lowest.feePence)} a month for ${formatDuration(lowest.ms)} of work${report.current ? ' so far' : ''}.`,
    });
  }
  const [top, second] = report.byWorkflow;
  if (top && top.ms > 0) {
    const name = (w: string) => WORKFLOW_LABELS[w] ?? w;
    cards.push({
      label: 'Where the hours go',
      title: `${name(top.workflow)}: ${formatDuration(top.ms)}`,
      detail: second
        ? `The largest task, ahead of ${name(second.workflow).toLowerCase()} at ${formatDuration(second.ms)}.`
        : 'The only task measured this month.',
    });
  }
  if (previous && !report.current) {
    const before = new Map(previous.clients.map((c) => [c.orgKey, c.ms]));
    const doubled = report.clients.filter((c) => {
      const prev = before.get(c.orgKey) ?? 0;
      return prev >= COMPARE_MIN_MS && c.ms >= 2 * prev;
    });
    if (doubled.length > 0) {
      const names = doubled.slice(0, 2).map((c) => c.label ?? c.name);
      const more = doubled.length > 2 ? ` and ${doubled.length - 2} more` : '';
      cards.push({
        label: 'Worth a look',
        title: `${doubled.length} client${doubled.length === 1 ? '' : 's'} took twice their usual time`,
        detail: `${names.join(doubled.length === 2 ? ' and ' : ', ')}${more}, compared with ${MONTH_NAME.format(previous.from)}.`,
      });
    }
  }
  return cards;
}

function icsDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

/** A calendar file with one 30-minute event. Saved on the computer; nothing is sent. */
export function reminderIcs(at: Date, now: number, about?: string): string {
  const summary = about?.replace(/[\\;,]/g, '\\$&').replace(/\s+/g, ' ');
  const end = new Date(at.getTime() + 30 * 60_000);
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mirror//Reminder//EN',
    'BEGIN:VEVENT',
    `UID:mirror-reminder-${now}@mirror.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsDate(at)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${summary ?? 'Review Mirror figures'}`,
    ...(summary
      ? []
      : [
          'DESCRIPTION:Open Mirror from your browser toolbar to see this month’s per-hour figures.',
        ]),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
