import { type Fact, type Interval, linkedTo, livePlan, type WorkLine } from '@mirror/core';

/**
 * The same client can have an entry for each application. Once a person links them, every figure
 * treats them as one: the time is added up and one fee counts. What was measured is not changed.
 */
export type Links = ReadonlyMap<string, string>;

export const linksIn = (facts: readonly { kind: string }[]): Links => linkedTo(livePlan(facts));

export const shownAs = (links: Links, orgKey: string): string => links.get(orgKey) ?? orgKey;

/** Everything shown as `orgKey`, itself first. */
export function membersOf(links: Links, orgKey: string): string[] {
  return [orgKey, ...[...links].flatMap(([from, to]) => (to === orgKey ? [from] : []))];
}

export function linkLines(lines: readonly WorkLine[], links: Links): WorkLine[] {
  if (links.size === 0) return [...lines];
  return lines.map((l) => (l.orgKey === null ? l : { ...l, orgKey: shownAs(links, l.orgKey) }));
}

export function linkIntervals(intervals: readonly Interval[], links: Links): Interval[] {
  if (links.size === 0) return [...intervals];
  return intervals.map((i) => (i.orgKey === null ? i : { ...i, orgKey: shownAs(links, i.orgKey) }));
}

/** States and answers about a client's work, moved to where the client is shown. */
export function linkFacts(facts: readonly Fact[], links: Links): Fact[] {
  if (links.size === 0) return [...facts];
  return facts.map((f) =>
    f.kind === 'state' || f.kind === 'wait' || f.kind === 'dismiss'
      ? { ...f, orgKey: shownAs(links, f.orgKey) }
      : f,
  );
}

/** The person said only they work on the client, for each of its entries. */
export function soleIn(
  sole: ReadonlySet<string>,
  links: Links,
  orgKey: string,
  month: string,
): boolean {
  return membersOf(links, orgKey).every((key) => sole.has(`${key}|${month}`));
}
