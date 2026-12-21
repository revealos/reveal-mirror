import type { Activity, WorkLine } from '@mirror/core';
import { activityLabel } from './activities.ts';
import { minutes } from './summary.ts';

const HOUR = 3_600_000;

export interface ActivityShare {
  activity: Activity;
  ms: number;
  /** Of the client's recorded time, 0 to 1. */
  share: number;
  /** Null without a labour cost. */
  labourPence: number | null;
}

/** What took a client's time in a period, what it cost, and what the fee left. */
export interface ClientEconomics {
  ms: number;
  activities: ActivityShare[];
  /** Time as measured, split off by the person, and entered by the person. */
  measuredMs: number;
  splitMs: number;
  enteredMs: number;
  /** Time × the labour cost per hour; null without a cost. */
  labourPence: number | null;
  /** The fee for the period, pro-rated for a month still running; null without a fee. */
  feePence: number | null;
  /**
   * Fee less labour and the margin after labour, only when the fee, the cost and the coverage
   * all apply: the person said only they work on the client. Overheads are not included.
   */
  feeLessLabourPence: number | null;
  /** 0.333 for 33.3%. Null when unavailable or the fee is zero. */
  margin: number | null;
  /** One sentence on what stands out, from the time itself. */
  finding: string | null;
}

const pounds = (pence: number) => `£${Math.round(pence / 100).toLocaleString('en-GB')}`;

/** "37.5%", "30%", "−12.5%". */
export function percent(share: number): string {
  const value = Number((Math.abs(share) * 100).toFixed(1));
  return `${share < 0 && value > 0 ? '−' : ''}${value}%`;
}

const DOCUMENTS: Activity[] = ['finding_invoices', 'chasing_documents'];

function finding(activities: ActivityShare[], ms: number, rate: number | null): string | null {
  if (ms <= 0 || activities.length === 0) return null;
  const cost = (part: number) =>
    rate === null ? '' : `, ${pounds((part * rate) / HOUR)} in labour`;
  const docs = activities.filter((a) => DOCUMENTS.includes(a.activity));
  const docsMs = docs.reduce((s, a) => s + a.ms, 0);
  if (docsMs >= 15 * 60_000 && docsMs / ms >= 0.15) {
    const what =
      docs.length === 2
        ? 'Finding and chasing documents'
        : activityLabel(docs[0]?.activity ?? 'other');
    return `${what} took ${minutes(docsMs)}, or ${percent(docsMs / ms)} of recorded time${cost(docsMs)}. Which documents were hardest to get?`;
  }
  const errors = activities.find((a) => a.activity === 'correcting_errors');
  if (errors && errors.ms >= 15 * 60_000 && errors.share >= 0.15) {
    return `Correcting errors took ${minutes(errors.ms)}, or ${percent(errors.share)} of recorded time${cost(errors.ms)}. What needed putting right?`;
  }
  const top = activities[0] as ActivityShare;
  return `${activityLabel(top.activity)} took the most time: ${minutes(top.ms)}, or ${percent(top.share)}.`;
}

/**
 * Economics for one client's lines in a period. `feePence` is the fee for the period, already
 * pro-rated; `ratePence` is the labour cost per hour. Each fee counts once, however many lines.
 */
export function clientEconomics(
  lines: readonly WorkLine[],
  feePence: number | null,
  ratePence: number | null,
  sole: boolean,
): ClientEconomics {
  const byActivity = new Map<Activity, number>();
  let measuredMs = 0;
  let splitMs = 0;
  let enteredMs = 0;
  for (const l of lines) {
    byActivity.set(l.activity, (byActivity.get(l.activity) ?? 0) + l.ms);
    if (l.source === 'recorded') measuredMs += l.ms;
    else if (l.source === 'allocated') splitMs += l.ms;
    else enteredMs += l.ms;
  }
  const ms = measuredMs + splitMs + enteredMs;
  const labourOf = (part: number) =>
    ratePence === null ? null : Math.round((part * ratePence) / HOUR);
  const activities = [...byActivity]
    .map(([activity, part]) => ({
      activity,
      ms: part,
      share: ms > 0 ? part / ms : 0,
      labourPence: labourOf(part),
    }))
    .sort((a, b) => b.ms - a.ms);
  const labourPence = labourOf(ms);
  const fee = feePence === null ? null : Math.round(feePence);
  const complete = sole && fee !== null && labourPence !== null;
  const feeLessLabourPence = complete ? (fee as number) - (labourPence as number) : null;
  return {
    ms,
    activities,
    measuredMs,
    splitMs,
    enteredMs,
    labourPence,
    feePence: fee,
    feeLessLabourPence,
    margin: feeLessLabourPence !== null && fee ? feeLessLabourPence / fee : null,
    finding: finding(activities, ms, ratePence),
  };
}
