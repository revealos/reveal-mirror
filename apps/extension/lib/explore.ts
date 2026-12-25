import {
  type Activity,
  type Dimension,
  type Figures,
  type Gap,
  nextStep,
  type ProfitRow,
  type Selection,
  type ServiceId,
} from '@mirror/core';
import { activityLabel } from './activities.ts';
import { percent } from './economics.ts';
import { figuresIn, type ProfitMonth, rowsIn, type Scope, withheld } from './profit.ts';
import { csvCell } from './report.ts';
import { minutes } from './summary.ts';

/**
 * What the profitability view shows, in words and figures. The table, the findings, the answers
 * and the file a person saves all read from here, so the same thing is always called the same and
 * worked out the same.
 */

export type View = 'practice' | Dimension;
export type Measure = 'hours' | 'labour' | 'fees' | 'rate' | 'contribution' | 'margin';
export type Compare = 'none' | 'before' | 'year';

export interface ExploreState {
  view: View;
  measure: Measure;
  compare: Compare;
  scope: Scope;
  where: Selection;
}

export const START: ExploreState = {
  view: 'client',
  measure: 'contribution',
  compare: 'before',
  scope: 'device',
  where: {},
};

export const VIEWS: Record<View, string> = {
  practice: 'Practice',
  client: 'Client',
  service: 'Service',
  activity: 'Activity',
};

export const MEASURES: Record<Measure, string> = {
  hours: 'Hours',
  labour: 'Labour cost',
  fees: 'Fees',
  rate: 'Fee per hour',
  contribution: 'Contribution',
  margin: 'Margin',
};

export const NO_CLIENT = 'No client yet';
export const NO_SERVICE = 'No service yet';

/** "£400", "£57.50" or "−£150". Pence show only when there are some. */
export function money(pence: number): string {
  const value = Math.abs(Math.round(pence));
  const whole = value % 100 === 0;
  const text = (value / 100).toLocaleString('en-GB', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${pence < 0 && value > 0 ? '−' : ''}£${text}`;
}

/** "3 hours", "1 hour", "1.5 hours" or "1h 36m". */
export function hoursText(ms: number): string {
  const half = Math.round(ms / 60_000) / 30;
  if (half < 1 || !Number.isInteger(half)) return minutes(ms);
  return `${half / 2} hour${half === 2 ? '' : 's'}`;
}

export function clientText(month: ProfitMonth, client: string | null): string {
  if (client === null) return NO_CLIENT;
  const c = month.names.get(client);
  return c ? (c.label ?? c.name) : 'A client';
}

export function serviceText(month: ProfitMonth, service: ServiceId | null): string {
  if (service === null) return NO_SERVICE;
  return month.services.find((s) => s.id === service)?.name ?? 'A service no longer listed';
}

export function rowText(month: ProfitMonth, by: Dimension, key: string | null): string {
  if (by === 'client') return clientText(month, key);
  if (by === 'service') return serviceText(month, key);
  return activityLabel((key ?? 'other') as Activity);
}

/** The name in the middle of a sentence: services and activities lose their capital. */
const lower = (text: string) =>
  /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;

/** "Harbour Bakery, bookkeeping" or "all clients". */
export function whereText(month: ProfitMonth, where: Selection): string {
  const parts = [
    where.client === undefined ? null : clientText(month, where.client),
    where.service === undefined ? null : serviceText(month, where.service),
    where.activity === undefined ? null : activityLabel(where.activity),
  ].filter((p) => p !== null);
  const out = where.except ?? {};
  const without = [
    out.client === undefined ? null : clientText(month, out.client),
    out.service === undefined ? null : lower(serviceText(month, out.service)),
    out.activity === undefined ? null : lower(activityLabel(out.activity)),
  ].filter((p) => p !== null);
  return `${
    parts.length === 0
      ? 'all clients'
      : parts.map((p, i) => (i === 0 && where.client !== undefined ? p : lower(p))).join(', ')
  }${without.length ? ` without ${without.join(' or ')}` : ''}`;
}

/** The same as part of a sentence: "Client A’s bookkeeping". */
export function phraseFor(month: ProfitMonth, where: Selection): string {
  const { client, ...rest } = where;
  return client === undefined || (rest.service === undefined && rest.activity === undefined)
    ? whereText(month, where)
    : `${clientText(month, client)}’s ${lower(whereText(month, rest))}`;
}

export function valueFor(f: Figures, measure: Measure): number | null {
  switch (measure) {
    case 'hours':
      return f.ms;
    case 'labour':
      return f.labourPence;
    case 'fees':
      return f.feePence;
    case 'rate':
      return f.hourlyPence;
    case 'contribution':
      return f.contributionPence;
    case 'margin':
      return f.margin;
  }
}

export function show(value: number | null, measure: Measure): string {
  if (value === null) return '—';
  if (measure === 'hours') return minutes(value);
  return measure === 'margin' ? percent(value) : money(value);
}

/** "+£20", "−1h 30m" or "+5 points", for the difference between two values. */
export function showChange(now: number | null, then: number | null, measure: Measure): string {
  if (now === null || then === null) return '—';
  if (measure === 'margin') {
    const points = Number(((now - then) * 100).toFixed(1));
    return points === 0 ? 'No change' : `${points > 0 ? '+' : '−'}${Math.abs(points)} points`;
  }
  const d = now - then;
  if (measure === 'hours') {
    if (Math.abs(d) < 30_000) return 'No change';
    return `${d > 0 ? '+' : '−'}${minutes(Math.abs(d))}`;
  }
  return Math.round(d) === 0 ? 'No change' : `${d > 0 ? '+' : ''}${money(d)}`;
}

/** Why a figure cannot be shown, in a few words, or null when it can. */
export function missing(f: Figures, measure: Measure, where: Selection): string | null {
  if (valueFor(f, measure) !== null) return null;
  if (where.activity !== undefined) return 'Activities have no fee';
  if (where.client === null) return 'Needs a client';
  if (where.service === null) return 'Needs a service';
  if (measure === 'labour') return 'Needs a staff cost';
  if (measure === 'margin' && f.contributionPence !== null) return 'No fee to divide by';
  const reasons = new Set(f.gaps.map((g) => g.reason));
  if (measure === 'rate' && f.feePence !== null) return 'Under 15 minutes';
  if (reasons.has('split'))
    return where.client === undefined ? 'Some fees not split' : 'Fee not split';
  if (reasons.has('fee')) return where.client === undefined ? 'Some fees missing' : 'Needs a fee';
  if (reasons.has('rate')) return 'Needs a staff cost';
  if (reasons.has('coverage'))
    return where.client === undefined ? 'Not all the work' : 'This computer only';
  if (reasons.has('no-time')) return 'No time';
  return 'Nothing to work it out from';
}

const GAPS: Record<Gap['reason'], string> = {
  rate: 'Add what an hour of staff time costs',
  fee: 'Add the monthly fee',
  split: 'Say how much of the fee is for each service',
  coverage: 'Say whether only you work on them',
  'no-time': 'There is no time for them, so their cost is not known',
};

/** The smallest thing that would complete the most of a figure, or null when it is complete. */
export function stepText(month: ProfitMonth, f: Figures): string | null {
  const gap = nextStep(f);
  if (!gap) return null;
  if (gap.reason === 'rate') return `${GAPS.rate}.`;
  if (gap.reason === 'coverage' && month.scope === 'practice')
    return 'The practice total starts part way through this month. The next full month will be complete.';
  const more = f.gaps.length - 1;
  const rest = more > 0 ? ` ${more} more client${more === 1 ? ' is' : 's are'} incomplete.` : '';
  return `${clientText(month, gap.client)}: ${lower(GAPS[gap.reason])}.${rest}`;
}

/** What a figure covers, in counts. */
export function coverText(f: Figures): string | null {
  if (f.clients === 0) return null;
  const all = f.known.clients === f.clients;
  if (f.clients === 1) return all ? 'Complete' : null;
  return all
    ? `Complete for ${f.clients === 2 ? 'both' : `all ${f.clients}`} clients`
    : `Complete for ${f.known.clients} of ${f.clients} clients`;
}

/** "£300 on the 1 client with everything known", for a total that is not complete. */
export function knownText(f: Figures): string | null {
  if (f.contributionPence !== null || f.known.clients === 0) return null;
  const { clients, contributionPence, margin } = f.known;
  return `${money(contributionPence)}${margin === null ? '' : ` (${percent(margin)})`} on the ${clients} client${clients === 1 ? '' : 's'} with everything known`;
}

export interface ShownRow extends ProfitRow {
  name: string;
  where: Selection;
  value: number | null;
  /** The same row in the period compared with; null when that is not shown. */
  past: Figures | null;
}

/** Rows of a view, by the measure: the lowest first for profit, the highest first for the rest. */
export function shownRows(
  month: ProfitMonth,
  past: ProfitMonth | null,
  by: Dimension,
  where: Selection,
  measure: Measure,
): ShownRow[] {
  const { [by]: only, ...rest } = where;
  // A view of clients within one client is that client's row.
  const rows = rowsIn(month, by, where);
  const low = measure === 'contribution' || measure === 'margin' || measure === 'rate';
  return rows
    .map((r) => {
      const at = { ...rest, [by]: r.key } as Selection;
      return {
        ...r,
        name: rowText(month, by, r.key),
        where: at,
        value: valueFor(r.figures, measure),
        past: past ? figuresIn(past, at) : null,
      };
    })
    .filter((r) => only === undefined || r.key === only)
    .sort((a, b) => {
      if ((a.key === null) !== (b.key === null)) return a.key === null ? 1 : -1;
      if (a.value === null || b.value === null)
        return a.value === b.value ? b.figures.ms - a.figures.ms : a.value === null ? 1 : -1;
      return low ? a.value - b.value : b.value - a.value;
    });
}

const clientRefs = (month: ProfitMonth) =>
  new Map([...month.names.values()].map((c) => [c.name.replace(/^Client /, ''), c.orgKey]));

/** The state as the end of the page's address. Clients are given by number, never by name. */
export function toHash(state: ExploreState, month: ProfitMonth): string {
  const p = new URLSearchParams();
  for (const key of ['view', 'measure', 'compare', 'scope'] as const)
    if (state[key] !== START[key]) p.set(key, state[key]);
  const { client, service, activity } = state.where;
  if (client !== undefined) {
    const ref = client === null ? 'none' : month.names.get(client)?.name.replace(/^Client /, '');
    if (ref) p.set('client', ref);
  }
  if (service !== undefined) p.set('service', service ?? 'none');
  if (activity !== undefined) p.set('activity', activity);
  return p.toString();
}

/** The state an address asks for. Anything it does not recognise is left at the start value. */
export function fromHash(hash: string, month: ProfitMonth): ExploreState {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const pick = <T extends string>(key: string, from: Record<T, unknown>, other: T): T => {
    const value = p.get(key);
    return value !== null && Object.hasOwn(from, value) ? (value as T) : other;
  };
  const where: Selection = {};
  const client = p.get('client');
  const found = client === null ? undefined : clientRefs(month).get(client);
  if (client === 'none') where.client = null;
  else if (found) where.client = found;
  const service = p.get('service');
  if (service === 'none') where.service = null;
  else if (month.services.some((s) => s.id === service)) where.service = service as ServiceId;
  const activity = p.get('activity');
  if (activity && month.profit.cells.some((c) => c.activity === activity))
    where.activity = activity as Activity;
  return {
    view: pick('view', VIEWS, START.view),
    measure: pick('measure', MEASURES, START.measure),
    compare: pick('compare', { none: 0, before: 0, year: 0 }, START.compare),
    scope: pick('scope', { device: 0, practice: 0 }, START.scope),
    where,
  };
}

/** True when any part of the selection is not in the month, so that it can be cleared. */
export function stale(where: Selection, month: ProfitMonth): boolean {
  return (
    (typeof where.client === 'string' && !month.names.has(where.client)) ||
    (typeof where.service === 'string' && !month.services.some((s) => s.id === where.service))
  );
}

/**
 * The view as a file: each client and service, with the rows for time that has neither, so that
 * the columns add up to the total on the last line. Nothing withheld on the screen is in it.
 */
export function profitCsv(month: ProfitMonth, withNames: boolean): string {
  const name = (client: string | null) => {
    if (client === null) return NO_CLIENT;
    const c = month.names.get(client);
    return withNames ? clientText(month, client) : (c?.name ?? 'A client');
  };
  const amount = (pence: number | null) => (pence === null ? '' : (pence / 100).toFixed(2));
  const line = (client: string, service: string, f: Figures, at: Selection) =>
    [
      csvCell(client),
      csvCell(service),
      (f.ms / 3_600_000).toFixed(2),
      amount(f.labourPence),
      amount(f.feePence),
      amount(f.contributionPence),
      f.margin === null ? '' : (f.margin * 100).toFixed(1),
      csvCell(f.contributionPence === null ? missing(f, 'contribution', at) : null),
    ].join(',');
  const lines = [
    [
      'Client',
      'Service',
      'Hours',
      'Labour cost (£)',
      'Fees (£)',
      'Contribution (£)',
      'Margin (%)',
      'Not known because',
    ].join(','),
  ];
  const services = withheld(month, {}, 'service') === null;
  for (const c of rowsIn(month, 'client', {})) {
    if (services && c.key !== null)
      for (const s of rowsIn(month, 'service', { client: c.key }))
        lines.push(
          line(name(c.key), serviceText(month, s.key), s.figures, {
            client: c.key,
            service: s.key,
          }),
        );
    lines.push(line(name(c.key), 'All services', c.figures, { client: c.key }));
  }
  const total = figuresIn(month, {});
  if (total) lines.push(line('Total', 'All services', total, {}));
  return `${lines.join('\r\n')}\r\n`;
}
