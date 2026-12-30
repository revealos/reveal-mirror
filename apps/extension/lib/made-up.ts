import { type Activity, type FeePart, type ProfitCell, profit } from '@mirror/core';
import type { Months } from './ask.ts';
import type { ProfitMonth, Scope } from './profit.ts';
import { groupSmall, SERVICE_LABELS } from './profit.ts';

/** A made-up practice, in the form the evaluation questions describe them. Used in tests only. */
export interface Scene {
  names: Record<string, string>;
  rate: number | null;
  cells: { client: string; service: string | null; hours: number; activity: string }[];
  fees: Record<
    string,
    { pounds: number; parts: Record<string, number> | null; whole?: boolean; suggested?: number }
  >;
  contributors?: number;
  before?: Scene;
  /** The two months before `before`, for what is usual. */
  earlier?: [Scene, Scene];
  year?: Scene;
}

const HOUR = 3_600_000;

function monthOf(scene: Scene, scope: Scope, title: string, monthKey: string): ProfitMonth {
  const cells = scene.cells.map(
    (c): ProfitCell => ({
      client: c.client,
      service: c.service,
      activity: c.activity as Activity,
      source: 'recorded',
      ms: Math.round(c.hours * HOUR),
    }),
  );
  const total = cells.reduce((s, c) => s + c.ms, 0);
  const clients = Object.keys(scene.names).map((client) => {
    const f = scene.fees[client];
    const pence = f ? f.pounds * 100 : null;
    return {
      client,
      feePence: pence,
      usedPence: pence,
      assumed: false,
      parts: f?.parts
        ? Object.entries(f.parts).map(([service, p]): FeePart => ({ service, pence: p * 100 }))
        : null,
      whole: f?.whole ?? true,
      suggestedMs: (f?.suggested ?? 0) * HOUR,
    };
  });
  const services = Object.entries(SERVICE_LABELS).map(([id, name]) => ({ id, name }));
  const shared =
    scope === 'practice'
      ? groupSmall(cells, clients, services)
      : { cells, clients, services, grouped: [] };
  return {
    monthKey,
    from: 0,
    to: 1,
    zone: 'Europe/London',
    title,
    range: '1–30 Nov',
    partial: false,
    scope,
    practiceAvailable: scope === 'practice',
    profit: profit({
      scope,
      ratePence: scene.rate === null ? null : scene.rate * 100,
      cells: shared.cells,
      clients: shared.clients,
    }),
    names: new Map(
      Object.entries(scene.names).map(([orgKey, label], i) => [
        orgKey,
        { orgKey, label, name: `Client ${String(i + 1).padStart(3, '0')}` },
      ]),
    ),
    services: shared.services,
    grouped: shared.grouped,
    evidence:
      scope === 'practice'
        ? null
        : {
            measuredMs: total,
            splitMs: 0,
            enteredMs: 0,
            placedByHandMs: 0,
            filledMs: 0,
            recognisedMs: 0,
            excludedMs: 0,
            replacedMs: 0,
            overlapMs: 0,
            quietMs: 0,
            toCheckMs: 0,
            daysRecorded: 20,
            workingDays: 21,
          },
    reasons: [],
    issues: [],
    questions: [],
    contributors: scope === 'practice' ? (scene.contributors ?? 1) : null,
    startsAt: null,
    rateAssumed: false,
    targetPence: 6_000,
  };
}

export function monthsOf(scene: Scene, scope: Scope = 'device'): Months {
  const [second, third] = scene.earlier ?? [];
  const usual = [
    ...(scene.before ? [monthOf(scene.before, scope, 'October 2026', '2026-10')] : []),
    ...(second ? [monthOf(second, scope, 'September 2026', '2026-09')] : []),
    ...(third ? [monthOf(third, scope, 'August 2026', '2026-08')] : []),
  ];
  return {
    usual,
    now: monthOf(scene, scope, 'November 2026', '2026-11'),
    before: scene.before ? monthOf(scene.before, scope, 'October 2026', '2026-10') : null,
    year: scene.year ? monthOf(scene.year, scope, 'November 2025', '2025-11') : null,
  };
}
