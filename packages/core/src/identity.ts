/**
 * Whether a client in one place is the same as a client in another. Only an identifier, an answer
 * the person already gave, or one name that only one client on each side has, makes a match.
 * Anything looser is offered to the person, and never used until they say so.
 */

/** Lower case, "&" as "and", no accents or punctuation, and no trailing company suffix. */
export function nameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^\s*the\s+(?=\S+\s+\S)/, '')
    .replace(/\b(ltd|limited|llp|plc|cic|co uk)\s*$/, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/** What kind of body a name says it is, or null when it does not say. */
export function legalForm(name: string): 'ltd' | 'llp' | 'plc' | 'cic' | null {
  const w = name
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const end = /\b(ltd|limited|llp|plc|cic)$/.exec(w)?.[1];
  return end === 'limited' ? 'ltd' : ((end as 'ltd' | undefined) ?? null);
}

/** "Oak Ltd" and "Oak LLP" are two bodies. "Oak" could be either. */
export function sameForm(a: string, b: string): boolean {
  const [x, y] = [legalForm(a), legalForm(b)];
  return x === null || y === null || x === y;
}

/** The same name, whatever its case, punctuation or a missing suffix. */
export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b) && sameForm(a, b);

/** "SC123456" or, with the zeros a spreadsheet drops put back, "01234567". Null when not one. */
export function companyNumber(text: string | null | undefined): string | null {
  const s = (text ?? '').toUpperCase().replace(/[\s.]/g, '');
  if (/^\d{6,8}$/.test(s)) return s.padStart(8, '0');
  return /^([A-Z]{2}\d{6}|R\d{7})$/.test(s) ? s : null;
}

/** How alike two names are, from 0 to 1, by the pairs of letters they share. */
export function likeness(a: string, b: string): number {
  const pairs = (s: string) => {
    const t = s.replace(/ /g, '');
    return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2));
  };
  const [x, y] = [pairs(nameKey(a)), pairs(nameKey(b))];
  if (x.length === 0 || y.length === 0) return 0;
  const left = new Map<string, number>();
  for (const p of y) left.set(p, (left.get(p) ?? 0) + 1);
  let shared = 0;
  for (const p of x) {
    const n = left.get(p) ?? 0;
    if (n > 0) {
      shared++;
      left.set(p, n - 1);
    }
  }
  return (2 * shared) / (x.length + y.length);
}

/** A client on either side, by everything it can be known by. */
export interface Identity {
  key: string;
  names: readonly string[];
  company: string | null;
  /** Identifiers that mean the same on both sides. */
  ids: readonly string[];
}

export type MatchBasis = 'confirmed' | 'id' | 'company' | 'name';

export type Match =
  | { kind: 'matched'; key: string; basis: MatchBasis }
  /** Could be more than one, or is only similar. The person decides. */
  | { kind: 'unsure'; keys: string[]; why: 'same-name' | 'similar' | 'conflict' }
  | { kind: 'none' };

const ALIKE = 0.78;
const MOST_OFFERED = 5;

/** Finds each of `found` among `known`. `confirmed` holds what the person said before. */
export function matchClients(
  found: readonly Identity[],
  known: readonly Identity[],
  confirmed: ReadonlyMap<string, string | null> = new Map(),
): Map<string, Match> {
  const index = (of: (i: Identity) => readonly string[], list: readonly Identity[]) => {
    const out = new Map<string, Identity[]>();
    for (const i of list)
      for (const v of new Set(of(i))) if (v) out.set(v, [...(out.get(v) ?? []), i]);
    return out;
  };
  const names = (i: Identity) => i.names.map(nameKey);
  const company = (i: Identity) => (i.company ? [i.company] : []);
  const byKey = new Map(known.map((k) => [k.key, k]));
  const [byId, byCompany, byName] = [
    index((i) => i.ids, known),
    index(company, known),
    index(names, known),
  ];
  const foundByName = index(names, found);
  const foundByCompany = index(company, found);
  // Different company numbers are different companies, whatever they are called.
  const apart = (a: Identity, b: Identity) => a.company && b.company && a.company !== b.company;

  const out = new Map<string, Match>();
  for (const f of found) {
    const said = confirmed.get(f.key);
    if (said === null) {
      out.set(f.key, { kind: 'none' });
      continue;
    }
    if (said !== undefined && byKey.has(said)) {
      out.set(f.key, { kind: 'matched', key: said, basis: 'confirmed' });
      continue;
    }
    const ids = new Set(f.ids.flatMap((id) => byId.get(id) ?? []));
    const registered = new Set(f.company ? byCompany.get(f.company) : []);
    const exact = new Set([...ids, ...registered]);
    if (exact.size === 1) {
      const [only] = exact as Set<Identity>;
      // Two found clients with one company number may be one client entered twice.
      const twice = ids.size === 0 && (foundByCompany.get(f.company as string)?.length ?? 0) > 1;
      if (only && !twice) {
        out.set(f.key, { kind: 'matched', key: only.key, basis: ids.size ? 'id' : 'company' });
        continue;
      }
    }
    if (exact.size > 0) {
      out.set(f.key, { kind: 'unsure', keys: [...exact].map((k) => k.key), why: 'conflict' });
      continue;
    }
    const called = [...new Set(names(f).flatMap((n) => byName.get(n) ?? []))].filter((k) =>
      f.names.some((a) => k.names.some((b) => sameName(a, b))),
    );
    const same = called.filter((k) => !apart(f, k));
    const sharedName = names(f).some((n) => (foundByName.get(n)?.length ?? 0) > 1);
    if (same.length === 1 && !sharedName) {
      out.set(f.key, { kind: 'matched', key: (same[0] as Identity).key, basis: 'name' });
      continue;
    }
    if (same.length > 0) {
      out.set(f.key, { kind: 'unsure', keys: same.map((k) => k.key), why: 'same-name' });
      continue;
    }
    const similar = known
      .filter((k) => !apart(f, k))
      .map((k) => ({
        key: k.key,
        score: Math.max(0, ...f.names.flatMap((a) => k.names.map((b) => likeness(a, b)))),
      }))
      .filter((s) => s.score >= ALIKE)
      .sort((a, b) => b.score - a.score)
      .slice(0, MOST_OFFERED);
    out.set(
      f.key,
      similar.length
        ? { kind: 'unsure', keys: similar.map((s) => s.key), why: 'similar' }
        : { kind: 'none' },
    );
  }
  // One client cannot be two others: when several were matched to it, the person decides.
  const taken = new Map<string, string[]>();
  for (const [from, m] of out)
    if (m.kind === 'matched' && m.basis !== 'confirmed')
      taken.set(m.key, [...(taken.get(m.key) ?? []), from]);
  const settled = new Set(
    [...out.values()].flatMap((m) =>
      m.kind === 'matched' && m.basis === 'confirmed' ? [m.key] : [],
    ),
  );
  for (const [key, from] of taken)
    if (from.length > 1 || settled.has(key))
      for (const f of from) out.set(f, { kind: 'unsure', keys: [key], why: 'conflict' });
  return out;
}
