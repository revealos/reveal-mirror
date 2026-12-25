/**
 * A practice's own figure beside a published summary of other practices. It is all worked out here
 * from a file that is the same for everyone, so nobody learns who compared what.
 */
import {
  type CaptureTool,
  type Cell,
  type OutcomeMetric,
  peerPath,
  type Release,
  type SampleBand,
  SHARED_METRICS,
  type SharedMetric,
  type Traits,
} from './contract.ts';
import type { Measured, Missing } from './metrics.ts';

export interface Group {
  /** Broadest part first. */
  path: string[];
  /** The practice's own group had too few practices, so this is a wider one. */
  broadened: boolean;
  practices: SampleBand;
  period: string;
  /** The day the summary was made. */
  built: string;
}

export type Comparison =
  /** Nothing published for a group this practice is in. */
  | { state: 'none' }
  /** The practice has not said what it needs to have a group. */
  | { state: 'no_traits' }
  /** There is a summary, and no figure of the practice's own for the same month. */
  | { state: 'no_own'; group: Group; median: number; why: Missing | 'no_month' }
  | {
      state: 'compared';
      group: Group;
      /** The month asked for has no summary yet, so this is another one. */
      moved: boolean;
      own: number;
      median: number;
      /** Own less median, in the figure's own unit: points for a share. */
      gap: number;
      /** The same as a percentage of the median. Null when the median is zero. */
      relative: number | null;
      side: 'above' | 'below' | 'level';
      /** Only from the number of practices the middle half needs. */
      middle: { low: number; high: number; place: 'above' | 'below' | 'within' } | null;
    };

const startsWith = (path: readonly string[], cell: readonly string[]) =>
  cell.length <= path.length && cell.every((part, i) => part === path[i]);

/** The narrowest published group on a path, or null. */
function narrowest(
  release: Release,
  metric: string,
  path: readonly string[],
  least = 1,
): Cell | null {
  return (
    release.cells
      .filter((c) => c.metric === metric && c.path.length >= least && startsWith(path, c.path))
      .sort((a, b) => b.path.length - a.path.length)[0] ?? null
  );
}

const newest = (releases: readonly Release[], kind: Release['kind']): Release[] =>
  releases.filter((r) => r.kind === kind).sort((a, b) => b.period.localeCompare(a.period));

const groupOf = (release: Release, cell: Cell, path: readonly string[]): Group => ({
  path: cell.path,
  broadened: cell.path.length < path.length,
  practices: cell.practices,
  period: release.period,
  built: release.built,
});

/**
 * Compares like with like: the same figure, for the same month. When the month asked for has no
 * summary, the newest one that has is used for both sides.
 */
export function comparePeers(
  metric: SharedMetric,
  month: string,
  own: (month: string) => Measured | null,
  traits: Traits | null,
  releases: readonly Release[],
): Comparison {
  const path = traits && peerPath(metric, traits);
  if (!path) return { state: 'no_traits' };
  const all = newest(releases, 'peer');
  const release = all.find((r) => r.period === month) ?? all[0];
  const cell = release && narrowest(release, metric, path);
  if (!release || !cell) return { state: 'none' };
  const group = groupOf(release, cell, path);
  const mine = own(release.period);
  if (!mine?.ok)
    return { state: 'no_own', group, median: cell.median, why: mine ? mine.why : 'no_month' };
  const gap = mine.value - cell.median;
  const [low, high] = cell.middle ?? [];
  return {
    state: 'compared',
    group,
    moved: release.period !== month,
    own: mine.value,
    median: cell.median,
    gap,
    relative: cell.median === 0 ? null : (gap / cell.median) * 100,
    // Published figures are rounded, so a gap smaller than the rounding means nothing.
    side: Math.abs(gap) < SHARED_METRICS[metric].step / 2 ? 'level' : gap > 0 ? 'above' : 'below',
    middle:
      low === undefined || high === undefined
        ? null
        : {
            low,
            high,
            place: mine.value < low ? 'below' : mine.value > high ? 'above' : 'within',
          },
  };
}

/** Time on documents in practices like this one, by the application they read bills with. */
export function byTool(
  month: string,
  traits: Traits | null,
  releases: readonly Release[],
): { period: string; tools: { tool: CaptureTool | 'several' | 'none'; cell: Cell }[] } | null {
  if (!traits?.volume) return null;
  const all = newest(releases, 'peer');
  const release = all.find((r) => r.period === month) ?? all[0];
  const tools = (release?.cells ?? [])
    .filter(
      (c) =>
        c.metric === 'document_minutes_per_client@1' &&
        c.path.length === 3 &&
        c.path[0] === traits.mix &&
        c.path[1] === traits.volume,
    )
    .map((cell) => ({ tool: cell.path[2] as CaptureTool | 'several' | 'none', cell }))
    // By name: the order says nothing of which took less time.
    .sort((a, b) => a.tool.localeCompare(b.tool));
  return release && tools.length ? { period: release.period, tools } : null;
}

export interface Elsewhere {
  group: Group;
  /** Percent, each practice's change worked out inside it first. */
  median: number;
  middle: [number, number] | null;
  /** Percent of practices with no usable result, where enough took part to say. */
  unusable: number | null;
}

/**
 * What practices that made the same kind of change found. A change of software is only ever set
 * beside the same application: "some software" would mix different jobs together.
 */
export function elsewhere(
  metric: OutcomeMetric,
  path: readonly string[],
  releases: readonly Release[],
): Elsewhere | null {
  const least = path[0]?.startsWith('software_') ? 3 : 1;
  for (const release of newest(releases, 'outcome')) {
    const cell = narrowest(release, metric, path, least);
    if (cell)
      return {
        group: groupOf(release, cell, path),
        median: cell.median,
        middle: cell.middle ?? null,
        unusable: cell.unusable ?? null,
      };
  }
  return null;
}
