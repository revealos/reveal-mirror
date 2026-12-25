// Turns contributions into a release, by the rules in contract.ts. Pure: the same rows always
// give the same release, and nothing here knows which practice sent what.
//
// Each figure is grouped in one way only, as groups inside groups (peerPath, outcomePath). That is
// what makes the last rule complete: every group anyone could work out by taking published groups
// away from another is made of the remainders checked in `settle`.
import {
  type Cell,
  type OutcomeBody,
  outcomePath,
  type PeerBody,
  peerPath,
  RELATIVE,
  RELEASE_RULES,
  type SampleBand,
  SHARED_METRICS,
  type SharedMetric,
} from './contract.ts';

const { leastPractices, leastForMiddle, leastValues } = RELEASE_RULES;
/** Fewest practices with a result, and without one, before the share without is given. */
const LEAST_EACH_SIDE = 5;

interface Group {
  path: string[];
  /** One value for each practice that had one. */
  values: number[];
  /** Practices whose change gave no usable result. */
  unusable: number;
  inside: Map<string, Group>;
}
const group = (path: string[]): Group => ({ path, values: [], unusable: 0, inside: new Map() });

/** Where a value stands in order, counted from 0: the nearest rank, so never between two values. */
const rank = (q: number, count: number) => Math.ceil(q * count) - 1;

/** The value at a rank, or null when one practice more or less would move it more than a step. */
function steady(sorted: number[], q: number, step: number): number | null {
  const at = (i: number) => sorted[i] as number;
  const value = at(rank(q, sorted.length));
  // Without one practice, or with another, the value is between these, whichever practice it is.
  const [fewer, more] = [rank(q, sorted.length - 1), rank(q, sorted.length + 1)];
  const near = [fewer, fewer + 1, more - 1, more].every((i) => Math.abs(at(i) - value) <= step);
  return near ? value : null;
}

const band = (count: number): SampleBand =>
  count >= 100 ? '100+' : count >= leastForMiddle ? '50-99' : '20-49';

/** What would be published for a group taken alone, or null. */
function summary(g: Group, metric: Cell['metric'], step: number): Cell | null {
  const count = g.values.length;
  if (count < leastPractices || new Set(g.values).size < leastValues) return null;
  const sorted = [...g.values].sort((a, b) => a - b);
  const median = steady(sorted, 0.5, step);
  if (median === null) return null;
  const cell: Cell = { metric, path: g.path, practices: band(count), median };
  if (count >= leastForMiddle) {
    const [low, high] = [steady(sorted, 0.25, step), steady(sorted, 0.75, step)];
    if (low !== null && high !== null) cell.middle = [low, high];
    if (g.unusable >= LEAST_EACH_SIDE)
      cell.unusable = Math.round((g.unusable / (count + g.unusable)) * 10) * 10;
  }
  return cell;
}

const inOrder = (a: string[], b: string[]) => (a.join('|') < b.join('|') ? -1 : 1);

/** The group and those inside it that can be published, given that everything around it is. */
function settle(g: Group, metric: Cell['metric'], step: number): Cell[] {
  const cell = summary(g, metric, step);
  if (!cell) return [];
  // Smallest first, so that the first is the next to go.
  let inside = [...g.inside.values()]
    .map((child) => ({ size: child.values.length, child }))
    .filter(({ child }) => summary(child, metric, step))
    .sort((a, b) => a.size - b.size || inOrder(a.child.path, b.child.path));
  // Taking the published groups away from this one must leave nobody, or enough practices. Those
  // whose own path stops here, such as a change with no application named, are in what is left.
  const left = () => g.values.length - inside.reduce((n, { size }) => n + size, 0);
  while (inside.length > 0 && left() > 0 && left() < leastPractices) inside = inside.slice(1);
  return [cell, ...inside.flatMap(({ child }) => settle(child, metric, step))];
}

/** Puts each practice's value in every group on its path, then settles each outermost group. */
function cells(
  metric: Cell['metric'],
  step: number,
  placed: { path: string[]; value: number | null }[],
): Cell[] {
  const all = group([]);
  for (const { path, value } of placed) {
    let at = all;
    for (const part of path) {
      const next = at.inside.get(part) ?? group([...at.path, part]);
      at.inside.set(part, next);
      at = next;
      if (value === null) at.unusable++;
      else at.values.push(value);
    }
  }
  return [...all.inside.values()]
    .flatMap((g) => settle(g, metric, step))
    .sort((a, b) => inOrder(a.path, b.path));
}

/** One body for each practice. */
export function peerCells(bodies: PeerBody[]): Cell[] {
  return (Object.keys(SHARED_METRICS) as SharedMetric[]).flatMap((metric) => {
    const placed = bodies.flatMap((b) => {
      const path = peerPath(metric, b.traits);
      const value = b.values[metric];
      return path && value !== undefined ? [{ path, value }] : [];
    });
    return cells(metric, SHARED_METRICS[metric].step, placed);
  });
}

/** One body for each practice and kind of change. */
export function outcomeCells(bodies: OutcomeBody[]): Cell[] {
  const metrics = [...new Set(bodies.map((b) => b.metric))].sort();
  return metrics.flatMap((metric) =>
    cells(
      metric,
      RELATIVE.step,
      bodies
        .filter((b) => b.metric === metric)
        .map((b) => ({ path: outcomePath(b), value: b.relative })),
    ),
  );
}
