import {
  type Dated,
  datedValue,
  type FeeFact,
  type FeePart,
  type FeeSplitFact,
  inForce,
  type LinkFact,
  linkedTo,
  type MonthKey,
  type PlanFact,
  splitFee,
  type Undated,
} from './plan.ts';

/**
 * What each client pays in a month, and how it divides, when the same client can have an entry in
 * each application. Every entry keeps its own fees; they are put together here each time, so
 * undoing or changing any of them needs nothing else put right.
 */
export interface ClientFee {
  fee: Dated | null;
  parts: FeePart[] | null;
  /** The linked entries whose fees are in it. */
  entries: string[];
  /**
   * The import that gave the fee that counts. Null when the person gave it or took it away, or when
   * it is several fees added up. Left out when nothing says what the fee is.
   */
  source?: string | null;
  /** It is the fees of several entries added up, as the person said. */
  summed?: boolean;
}

interface Standing extends ClientFee {
  /** The month the latest change to the fee took effect, or '' when none is known. */
  feeFrom: MonthKey;
  splitFrom: MonthKey;
  hasSplit: boolean;
}

const later = (a: MonthKey, b: MonthKey) => (a > b ? a : b);

/** The links in force into `key`, oldest first. */
function linksInto(plan: readonly PlanFact[], key: string): LinkFact[] {
  const kept = linkedTo(plan);
  const last = new Map<string, LinkFact>();
  for (const f of plan) if (f.kind === 'link' && kept.has(f.orgKey)) last.set(f.orgKey, f);
  return [...last.values()].filter((f) => f.to === key).sort((a, b) => a.ts - b.ts);
}

/** Entries linked into `key`, however many links away, by links made up to `ts`. */
function joinedTo(plan: readonly PlanFact[], key: string, ts: number): string[] {
  return linksInto(plan, key)
    .filter((l) => l.ts <= ts)
    .flatMap((l) => [l.orgKey, ...joinedTo(plan, l.orgKey, ts)]);
}

/** False for a fee or split given for entries together, once any of them is on its own again. */
export function stillCovers(plan: readonly PlanFact[], fact: PlanFact): boolean {
  if (!('covers' in fact) || !fact.covers?.length) return true;
  const joined = new Set(joinedTo(plan, fact.orgKey, fact.ts));
  return fact.covers.every((key) => joined.has(key));
}

/** A fee's parts in pence, which add up to no more than the fee. */
function inPence({ fee, parts }: ClientFee): Map<string, number> | null {
  if (!fee || !parts) return null;
  return splitFee(parts, fee.pence, fee.pence)?.byService ?? null;
}

/** Two fees added up. The parts of each stay as they were. */
function added(a: Standing, b: Standing): Standing {
  const from = {
    feeFrom: later(a.feeFrom, b.feeFrom),
    splitFrom: later(a.splitFrom, b.splitFrom),
    hasSplit: a.hasSplit || b.hasSplit,
    entries: [...a.entries, ...b.entries],
  };
  if (!a.fee || !b.fee) return { ...(b.fee ? b : a), ...from };
  const split = [inPence(a), inPence(b)];
  const by = new Map<string, number>();
  for (const [service, pence] of split.flatMap((s) => [...(s ?? [])]))
    if (pence > 0) by.set(service, (by.get(service) ?? 0) + pence);
  return {
    ...from,
    source: null,
    summed: true,
    fee: { pence: a.fee.pence + b.fee.pence, assumed: a.fee.assumed || b.fee.assumed },
    parts: split.some(Boolean) ? [...by].map(([service, pence]) => ({ service, pence })) : null,
  };
}

/** The fee of every client shown, in `month`. `undated` are fees kept from before the facts. */
export function clientFees(
  plan: readonly PlanFact[],
  undated: ReadonlyMap<string, Undated>,
  month: MonthKey,
  today: MonthKey,
): Map<string, ClientFee> {
  const linked = linkedTo(plan);
  const given = plan.filter(
    (f): f is FeeFact | FeeSplitFact =>
      (f.kind === 'fee' || f.kind === 'fee-split') && stillCovers(plan, f),
  );

  /** What an entry has by itself, from what was said before it had any links. */
  const alone = (key: string, facts: readonly (FeeFact | FeeSplitFact)[]): Standing => {
    const mine = facts.flatMap((f) => (f.kind === 'fee' ? [{ ...f, pence: f.feePence }] : []));
    const split = inForce(
      facts.filter((f) => f.kind === 'fee-split'),
      month,
    );
    const first = undated.get(key) ?? null;
    const set = first?.set && first.set <= month ? first.set : '';
    const fact = inForce(mine, month);
    // Chosen as `datedValue` chooses between them.
    const by = first && (!fact || (set && fact.from < set)) ? first : fact;
    return {
      ...(by ? { source: by.source ?? null } : {}),
      fee: datedValue(mine, first, month, today),
      parts: split?.parts ?? null,
      feeFrom: later(inForce(mine, month)?.from ?? '', set),
      splitFrom: split?.from ?? '',
      hasSplit: split !== null,
      entries: [],
    };
  };

  const standing = (key: string): Standing => {
    const links = new Set<PlanFact>(linksInto(plan, key));
    const own = new Set<PlanFact>(given.filter((f) => f.orgKey === key));
    // Links and what was said since apply in the order they came.
    const events = plan.filter((f) => links.has(f) || own.has(f));
    const start = events.findIndex((f) => f.kind === 'link');
    const until = start < 0 ? events.length : start;
    let s = alone(key, events.slice(0, until) as (FeeFact | FeeSplitFact)[]);
    for (const e of events.slice(until)) {
      if (e.kind === 'link') {
        const at = standing(e.orgKey);
        const other = { ...at, entries: [e.orgKey, ...at.entries] };
        if (e.fees === 'added') s = added(s, other);
        // One fee entered twice counts once: the client's own or, without one, the linked one.
        else if (!s.fee && other.fee)
          s = {
            ...other,
            ...(s.hasSplit ? { parts: s.parts, splitFrom: s.splitFrom, hasSplit: true } : {}),
          };
      } else if (e.kind === 'fee' && e.from <= month && e.from >= s.feeFrom)
        s = {
          ...s,
          fee: e.feePence === null ? null : { pence: e.feePence, assumed: false },
          feeFrom: e.from,
          source: e.source ?? null,
          summed: false,
        };
      else if (e.kind === 'fee-split' && e.from <= month && e.from >= s.splitFrom)
        s = { ...s, parts: e.parts, splitFrom: e.from, hasSplit: true };
    }
    return s;
  };

  const out = new Map<string, ClientFee>();
  const keys = new Set([...undated.keys(), ...given.map((f) => f.orgKey)]);
  for (const key of keys) {
    const shown = linked.get(key) ?? key;
    if (out.has(shown)) continue;
    const { fee, parts, entries, source, summed } = standing(shown);
    out.set(shown, {
      fee,
      parts,
      entries,
      ...(source !== undefined ? { source } : {}),
      ...(summed ? { summed } : {}),
    });
  }
  return out;
}
