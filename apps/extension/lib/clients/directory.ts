import {
  type AgreedValue,
  agreedValue,
  type ClientFee,
  changeMonths,
  type Fact,
  type FeePart,
  type Identity,
  inForce,
  linkedTo,
  livePlan,
  type Match,
  type MatchBasis,
  type MonthKey,
  matchClients,
  nameKey,
  type PlanFact,
  sameName,
  type Term,
} from '@mirror/core';
import type { IDBPTransaction } from 'idb';
import {
  allFacts,
  type ClientRecord,
  clientLinks,
  clientRef,
  deviceKey,
  type FeeRecord,
  feesIn,
  type MirrorDB,
  type MirrorSchema,
  monthKeyOf,
  practiceZone,
  setLabel,
} from '../db.ts';
import { orgKey } from '../hash.ts';
import { practiceRole } from '../practice.ts';
import { MIRROR_REF, type SavedMapping } from './columns.ts';
import type { DirectoryEntry, Found, FoundClient, ImportSource } from './found.ts';
import { type ServiceChoices, serviceKey, serviceOf } from './services.ts';

const SOURCES = 'importSources';
const SERVICES_SAID = 'importServices';
const MAPPINGS = 'importMappings';
/** Clients that came from an import and that no page has shown yet. */
const IMPORTED = 'import.';
/** Clients seen on Companies House, known by their company number. */
const REGISTERED = 'companies_house.';
/** Software whose own client codes Mirror also reads from page addresses. */
const CODED = new Set(['ignition', 'xpm']);

export class NotOwnerError extends Error {}
/** Something the review was made from has changed since. Nothing was stored. */
export class StaleError extends Error {}

async function ownersOnly(db: MirrorDB): Promise<void> {
  if ((await practiceRole(db)) === 'member') throw new NotOwnerError('owners only');
}

export async function importSources(db: MirrorDB): Promise<ImportSource[]> {
  const value = await db.get('meta', SOURCES);
  return Array.isArray(value) ? (value as ImportSource[]) : [];
}

/** The same place each time it is read: the software, and the practice's account in it. */
export const sourceIdOf = (found: Found, software: string | null) =>
  [found.source, software ?? '', found.practice?.id ?? ''].join('|');

/**
 * A client's code as Mirror reads it from a page address, which is what its key is made from. Senta
 * and Karbon addresses have the practice in them too. A connected Senta says which practice it is.
 * A file from either does not, so its clients are matched by number and name.
 */
const codeOf = (found: Found, software: string | null, id: string): string | null => {
  if (found.source === 'senta')
    return found.practice ? `${found.practice.id.split('/')[0]}:${id}` : null;
  return software && CODED.has(software) ? id : null;
};

export async function serviceChoices(db: MirrorDB): Promise<ServiceChoices> {
  return ((await db.get('meta', SERVICES_SAID)) as ServiceChoices | undefined) ?? {};
}

export async function savedMappings(db: MirrorDB): Promise<SavedMapping[]> {
  const value = await db.get('meta', MAPPINGS);
  return Array.isArray(value) ? (value as SavedMapping[]) : [];
}

export async function saveMappings(db: MirrorDB, mappings: SavedMapping[]): Promise<void> {
  await db.put('meta', mappings, MAPPINGS);
}

/** Whose fee a client has now. */
export interface FeeNow {
  pence: number | null;
  /** Null when the person gave it, or took it away. */
  source: string | null;
  /** Fees of several entries that the person said to add up. */
  summed: boolean;
}

export interface KnownClient {
  orgKey: string;
  ref: number;
  label: string | null;
  /** Seen on a page, so there is time for it or there may be. */
  seen: boolean;
}

export interface Row {
  id: string;
  found: FoundClient;
  /** Stands for all it says, for one with nothing but its name to know it by. */
  mark?: string;
  match: Match;
  /** What this import said about the client last time. */
  entry: DirectoryEntry | null;
  /** Who the client was in Mirror then. */
  was: string | null;
  /** The entry its fee was given to then, which may since have been joined to `was`. */
  home: string | null;
}

export interface ImportPlan {
  source: ImportSource;
  month: MonthKey;
  rows: Row[];
  /** Clients an earlier reading had and this one does not. Empty when not everything was read. */
  gone: DirectoryEntry[];
  known: Map<string, KnownClient>;
  fees: Map<string, FeeNow>;
  /** How many clients of this import have given each client a fee. */
  givers: Map<string, number>;
  issues: Found['issues'];
  /** The one entry shown for a client that is several. */
  shown: (orgKey: string) => string;
  /** What this was worked out from, to tell whether it still holds when it is confirmed. */
  stamp: string;
}

/** Everything a review depends on that can change while it is open. */
const stampOf = (
  clients: readonly ClientRecord[],
  fees: readonly FeeRecord[],
  live: readonly PlanFact[],
  directory: readonly DirectoryEntry[],
) =>
  JSON.stringify([
    clients.flatMap((c) => (c.label || c.sharedLabel ? [[c.orgKey, c.label, c.sharedLabel]] : [])),
    fees,
    live.flatMap((f) => (['fee', 'fee-split', 'link'].includes(f.kind) ? [f.id] : [])),
    directory.map((e) => [e.id, e.orgKey, e.last]),
  ]);

/**
 * What an entry says besides its key, to know it again among clients with one name. Its company number
 * is not in it: a reading that did not look for numbers says the same without them.
 */
const contentOf = ({ key: _, company: __, companyUnread: ___, ...c }: FoundClient) =>
  JSON.stringify(c);

/** What is kept of a client that is left out: enough to know it again, and nothing it pays. */
const leftOut = ({ key, name, company, state }: FoundClient): FoundClient => ({
  key,
  externalId: null,
  name,
  tradingAs: null,
  company,
  type: null,
  state,
  terms: [],
  services: [],
  revenue: [],
  doubts: [],
});

/**
 * What this import said before about each client. Clients with nothing but the same name are told
 * apart only by the order they are in, so such a one is known again only by all that it says.
 */
function earlierOf(
  clients: readonly FoundClient[],
  entries: readonly DirectoryEntry[],
  marks: ReadonlyMap<string, string>,
): Map<string, DirectoryEntry> {
  const base = (key: string) => key.replace(/#\d+$/, '');
  const numbered = (key: string) => key.startsWith('name:') && base(key) !== key;
  const shared = new Set(
    [...clients.map((c) => c.key), ...entries.map((e) => e.found.key)].filter(numbered).map(base),
  );
  const byKey = new Map(entries.map((e) => [e.found.key, e]));
  const out = new Map<string, DirectoryEntry>();
  for (const c of clients) {
    if (!shared.has(base(c.key))) {
      const e = byKey.get(c.key);
      if (e) out.set(c.key, e);
      continue;
    }
    const alike = (o: FoundClient) => base(o.key) === base(c.key) && contentOf(o) === contentOf(c);
    const [one, ...more] = entries.filter((e) =>
      e.mark ? base(e.found.key) === base(c.key) && e.mark === marks.get(c.key) : alike(e.found),
    );
    if (one && more.length === 0 && clients.filter(alike).length === 1) out.set(c.key, one);
  }
  return out;
}

/** What each client shown pays in `month`, and whether the person or an import said so. */
function feesNow(
  paid: ReadonlyMap<string, ClientFee>,
  plan: readonly PlanFact[],
  first: readonly FeeRecord[],
  shown: (key: string) => string,
  month: MonthKey,
): Map<string, FeeNow> {
  const facts = new Map<string, Extract<PlanFact, { kind: 'fee' }>[]>();
  for (const f of plan)
    if (f.kind === 'fee') facts.set(shown(f.orgKey), [...(facts.get(shown(f.orgKey)) ?? []), f]);
  const kept = new Set(first.map((f) => shown(f.orgKey)));
  const out = new Map<string, FeeNow>();
  for (const key of new Set([...facts.keys(), ...kept])) {
    const fact = inForce(facts.get(key) ?? [], month);
    if (!fact && !kept.has(key)) continue;
    const now = paid.get(key);
    // With none that counts, the last one said was for entries that are no longer together.
    const source = now?.source === undefined ? (fact?.source ?? null) : now.source;
    out.set(key, { pence: now?.fee?.pence ?? null, source, summed: now?.summed === true });
  }
  return out;
}

/** Works out what a reading would change. Nothing is stored. */
export async function planImport(
  db: MirrorDB,
  found: Found,
  software: string | null,
  month: MonthKey,
  now: number,
): Promise<ImportPlan> {
  await ownersOnly(db);
  const id = sourceIdOf(found, software);
  const [records, directory, facts, first, key] = await Promise.all([
    db.getAll('clients'),
    db.getAll('directory'),
    allFacts(db),
    db.getAll('fees'),
    deviceKey(db),
  ]);
  const plan = livePlan(facts);
  const links = linkedTo(plan);
  const shown = (k: string) => links.get(k) ?? k;
  const known = new Map<string, KnownClient>();
  const parts = new Map<string, ClientRecord[]>();
  for (const r of records) parts.set(shown(r.orgKey), [...(parts.get(shown(r.orgKey)) ?? []), r]);
  const kept = new Map<string, DirectoryEntry[]>();
  for (const e of directory)
    if (e.orgKey) kept.set(shown(e.orgKey), [...(kept.get(shown(e.orgKey)) ?? []), e]);

  const mine = directory.filter((e) => e.source === id);
  // Those known by their name alone may have to be told from others of that name.
  const marks = new Map(
    await Promise.all(
      found.clients.flatMap((c) =>
        c.key.startsWith('name:')
          ? [orgKey(key, 'said', contentOf(c)).then((m): [string, string] => [c.key, m])]
          : [],
      ),
    ),
  );
  const before = earlierOf(found.clients, mine, marks);
  // A number that was not asked for, or could not be read, is still the one it had.
  const clients = found.clients.map(({ companyUnread, ...c }) => ({
    ...c,
    company: c.company ?? (companyUnread ? (before.get(c.key)?.found.company ?? null) : null),
  }));
  // A company's own number, in the form a client seen on Companies House is known by.
  const numbers = new Map<string, string>();
  for (const c of [...directory.map((e) => e.found), ...clients])
    if (c.company && !numbers.has(c.company))
      numbers.set(c.company, await orgKey(key, 'companies_house', c.company));
  const numberOf = (c: FoundClient | undefined) =>
    c?.company ? (numbers.get(c.company) ?? null) : null;

  const identities: Identity[] = [];
  for (const [k, all] of parts) {
    const main = all.find((r) => r.orgKey === k);
    if (!main) continue;
    const named = all.flatMap((r) => [r.label, r.sharedLabel]).filter((n) => n !== undefined);
    const entries = kept.get(k) ?? [];
    known.set(k, {
      orgKey: k,
      ref: main.ref,
      label: named[0] ?? null,
      seen: all.some((r) => !r.orgKey.startsWith(IMPORTED)),
    });
    identities.push({
      key: k,
      names: [...named, ...entries.flatMap((e) => namesOf(e.found))],
      company:
        all.find((r) => r.orgKey.startsWith(REGISTERED))?.orgKey ??
        numberOf(entries.find((e) => e.found.company)?.found),
      ids: all.map((r) => r.orgKey),
    });
  }
  const byRef = new Map(records.map((r) => [r.ref, r.orgKey]));
  const sought = await Promise.all(
    clients.map(async (c): Promise<Identity> => {
      const own = byRef.get(Number(MIRROR_REF.exec(c.externalId ?? c.name)?.[1]));
      const company = numberOf(c);
      const code = c.externalId && codeOf(found, software, c.externalId);
      const ids = [
        ...(own ? [own] : []),
        ...(company ? [company] : []),
        ...(code && software ? [await orgKey(key, software, code)] : []),
      ];
      return { key: c.key, names: namesOf(c), company, ids };
    }),
  );
  const confirmed = new Map(
    [...before].flatMap(([k, e]): [string, string | null][] =>
      e.orgKey !== null ? [[k, shown(e.orgKey)]] : e.left ? [[k, null]] : [],
    ),
  );
  const matches = matchClients(sought, identities, confirmed);
  const claimed = new Set(before.values());
  // An export with an ID or a number added gives its clients new keys. They are still those clients.
  const rekeyed = new Map<string, DirectoryEntry>();
  for (const e of mine) if (e.orgKey !== null && !claimed.has(e)) rekeyed.set(shown(e.orgKey), e);
  const rows = clients.map((c): Row => {
    const match = matches.get(c.key) ?? { kind: 'none' };
    const entry =
      before.get(c.key) ?? (match.kind === 'matched' ? rekeyed.get(match.key) : undefined) ?? null;
    return {
      id: `${id}|${c.key}`,
      found: c,
      ...(marks.has(c.key) ? { mark: marks.get(c.key) as string } : {}),
      match,
      entry,
      was: entry?.orgKey ? shown(entry.orgKey) : null,
      home: entry?.orgKey ?? null,
    };
  });
  // A client this reading has under another key, or may have, is not gone.
  const here = new Set(
    rows.flatMap(({ match: m, found: c }) =>
      // One with an entry of its own takes no other's place.
      m.kind === 'matched'
        ? before.has(c.key)
          ? []
          : [m.key]
        : m.kind === 'unsure' && m.why !== 'similar'
          ? m.keys
          : [],
    ),
  );
  const fees = feesNow(await feesIn(db, month, now), plan, first, shown, month);
  const givers = new Map<string, number>();
  for (const e of mine)
    if (e.orgKey && e.fee != null)
      givers.set(shown(e.orgKey), (givers.get(shown(e.orgKey)) ?? 0) + 1);
  const earlier = (await importSources(db)).find((s) => s.id === id);
  return {
    source: {
      id,
      source: found.source,
      software,
      practice: found.practice,
      first: earlier?.first ?? now,
      last: now,
      clients: found.clients.length,
      ...(found.read ? { read: found.read } : {}),
    },
    month,
    rows,
    gone: found.complete
      ? mine.filter((e) => {
          if (e.orgKey === null || claimed.has(e) || here.has(shown(e.orgKey))) return false;
          // Once said, it is said again only while its fee goes on.
          const fee = fees.get(shown(e.orgKey));
          return e.gone === null || (fee?.source === id && fee.pence !== null);
        })
      : [],
    known,
    fees,
    givers,
    issues: found.issues,
    shown,
    stamp: stampOf(records, first, plan, directory),
  };
}

const namesOf = (c: FoundClient) => (c.tradingAs ? [c.name, c.tradingAs] : [c.name]);

/** Terms with the service each counts towards. */
export const withServiceOf = (terms: readonly Term[], said: ServiceChoices): Term[] =>
  terms.map((t) => ({ ...t, service: serviceOf(t.pack?.whole ? null : t.name, said) }));

// ---- What the person decides ----

export interface Choice {
  /** A client in Mirror, a new one, or nothing for now. Null: not answered yet. */
  client: { to: 'known'; orgKey: string } | { to: 'new' } | { to: 'leave' } | null;
  /** Use the fee this import gives. */
  fee: boolean;
  /** Count charges for a typical quantity as part of the fee. */
  expected: boolean;
}

export type FeeChange =
  /** Nothing can be said about the fee. */
  | { kind: 'unknown' }
  | { kind: 'same'; pence: number }
  | { kind: 'add'; pence: number; part: boolean }
  | { kind: 'change'; pence: number; part: boolean; from: number | null }
  /** Nothing it had is charged any more, and the fee this import gave goes on. */
  | { kind: 'end'; from: number }
  /** The person, or another import, gave a different fee. Theirs stays unless they say. */
  | {
      kind: 'conflict';
      pence: number;
      part: boolean;
      from: number | null;
      /** `sum`: it is several fees that the person said to add up. */
      by: 'you' | 'import' | 'sum';
    };

export interface FeeFound {
  value: AgreedValue;
  pence: number | null;
  /** Some of what it pays every month is not known, so the figure is too low. */
  part: boolean;
}

/** The monthly fee a client's terms come to. Null while nothing certain is known. */
export function feeFound(
  row: Pick<Row, 'found'>,
  month: MonthKey,
  said: ServiceChoices,
  expected: boolean,
): FeeFound {
  const { terms, services, doubts } = row.found;
  const value = agreedValue(withServiceOf(terms, said), month);
  const typical = expected ? value.expected : null;
  const pence =
    value.contracted || typical
      ? (value.contracted?.monthlyPence ?? 0) + (typical?.monthlyPence ?? 0)
      : null;
  // One fee for the client, or for a package, is for the services listed beside it.
  const forAll = terms.some((t) => t.name === null || t.pack?.whole);
  return {
    value,
    pence,
    // Work charged by the hour or the unit comes on top of what is agreed, and is shown apart.
    part:
      value.unknown.some((u) => u.gap !== 'quantity') ||
      doubts.length > 0 ||
      (services.length > 0 && !forAll),
  };
}

export function feeChange(
  plan: ImportPlan,
  row: Row,
  choice: Pick<Choice, 'client' | 'expected'>,
  said: ServiceChoices,
): FeeChange {
  const { pence, part, value } = feeFound(row, plan.month, said, choice.expected);
  const to = choice.client?.to === 'known' ? choice.client.orgKey : null;
  const now = to === null ? undefined : plan.fees.get(to);
  const ours = now?.source === plan.source.id;
  // The fee this row gave the same client before, which may be one of several added together.
  const gave = to !== null && to === row.was ? (row.entry?.fee ?? null) : null;
  if (pence === null) {
    const { terms, doubts } = row.found;
    const from = gave === null || !ours ? null : (pricesFrom(gave, plan.month)[0]?.pence ?? null);
    const nothing =
      doubts.length === 0 &&
      value.unknown.length === 0 &&
      value.expected === null &&
      // A file with no fee in it says nothing about fees. A connected account says all there is.
      (terms.length > 0 || (plan.source.source === 'sodium' && row.found.services.length === 0));
    return from !== null && nothing ? { kind: 'end', from } : { kind: 'unknown' };
  }
  if (now?.pence === pence) return { kind: 'same', pence };
  // One of several that together are what the client pays, and it has not changed.
  if (
    ours &&
    (plan.givers.get(to as string) ?? 0) > 1 &&
    gave === feeKey(row, plan.month, said, choice.expected)
  )
    return { kind: 'same', pence };
  // The import gave a fee before, and the person has since taken it away.
  if (!now && gave !== null) return { kind: 'conflict', pence, part, from: null, by: 'you' };
  if (!now) return { kind: 'add', pence, part };
  if (ours) return { kind: 'change', pence, part, from: now.pence };
  return {
    kind: 'conflict',
    pence,
    part,
    from: now.pence,
    by: now.summed ? 'sum' : now.source ? 'import' : 'you',
  };
}

/** The person was shown this fee before and did not use it. */
export const refusedBefore = (
  plan: ImportPlan,
  row: Row,
  choice: Pick<Choice, 'client' | 'expected'>,
  said: ServiceChoices,
): boolean =>
  choice.client?.to === 'known' &&
  choice.client.orgKey === row.was &&
  row.entry?.refused != null &&
  row.entry.refused === feeKey(row, plan.month, said, choice.expected);

/** What is not certain about a client's fee: doubts, and services with no price. */
const uncertain = (found: FoundClient, month: MonthKey): string[] => [
  ...found.doubts.map((d) => JSON.stringify(d)),
  ...agreedValue(found.terms, month).unknown.map((u) => `${u.gap}|${u.name}`),
  ...found.services,
];

/**
 * Whether the person has answered all that this row asks, so that it need not be asked again: who it
 * is, and the same fee, which was used or refused then, with nothing uncertain that is new.
 */
export const answeredBefore = (
  plan: ImportPlan,
  row: Row,
  choice: Pick<Choice, 'client' | 'expected'>,
  said: ServiceChoices,
): boolean =>
  choice.client?.to === 'known' &&
  choice.client.orgKey === row.was &&
  row.entry !== null &&
  !row.found.doubts.some((d) => d.why === 'not-read') &&
  uncertain(row.found, plan.month).every((u) =>
    uncertain((row.entry as DirectoryEntry).found, plan.month).includes(u),
  ) &&
  // Left as it was, one with no fee may only not have been looked at.
  ((refusedBefore(plan, row, choice, said) && plan.fees.get(choice.client.orgKey)?.pence != null) ||
    (feeChange(plan, row, choice, said).kind === 'same' &&
      row.entry.fee === feeKey(row, plan.month, said, choice.expected)));

/** Whether the person has said that this client's usual quantities are part of its fee. */
const usual = (row: Row, client: Choice['client']) =>
  client?.to === 'known' && client.orgKey === row.was && row.entry?.expected === true;

/** Whether a fee is used until the person says otherwise. Nothing uncertain is. */
function feeAtFirst(
  plan: ImportPlan,
  row: Row,
  client: Choice['client'],
  said: ServiceChoices,
): boolean {
  if (!client || client.to === 'leave' || row.found.state !== 'active') return false;
  const choice = { client, expected: usual(row, client) };
  const change = feeChange(plan, row, choice, said);
  const ours = client.to === 'known' && plan.fees.get(client.orgKey)?.source === plan.source.id;
  return (
    (change.kind === 'add' || change.kind === 'change' || (change.kind === 'same' && ours)) &&
    !feeFound(row, plan.month, said, false).part &&
    !refusedBefore(plan, row, choice, said)
  );
}

/** What is chosen until the person says otherwise. Nothing uncertain is chosen for them. */
export function firstChoice(plan: ImportPlan, row: Row, said: ServiceChoices): Choice {
  const { match, found, entry } = row;
  const client: Choice['client'] =
    match.kind === 'matched'
      ? { to: 'known', orgKey: match.key }
      : entry?.left || found.state !== 'active' || MIRROR_REF.test(found.name)
        ? { to: 'leave' }
        : match.kind === 'unsure'
          ? null
          : { to: 'new' };
  return { client, fee: feeAtFirst(plan, row, client, said), expected: usual(row, client) };
}

/** The rows given to each client that several are given to. */
export function shared(plan: ImportPlan, choices: ReadonlyMap<string, Choice>): Map<string, Row[]> {
  const by = new Map<string, Row[]>();
  for (const row of plan.rows) {
    const client = choices.get(row.id)?.client;
    if (client?.to === 'known') by.set(client.orgKey, [...(by.get(client.orgKey) ?? []), row]);
  }
  return new Map([...by].filter(([, rows]) => rows.length > 1));
}

/**
 * Whether rows of one client gave their fees to entries that the person has since joined. Those fees
 * are put together as the person said when joining them, and not by an import.
 */
export const joinedSince = (rows: readonly Row[], orgKey: string): boolean =>
  new Set(rows.map((r) => (r.was === orgKey ? r.home : orgKey))).size > 1;

export function firstChoices(plan: ImportPlan, said: ServiceChoices): Map<string, Choice> {
  const out = new Map(plan.rows.map((r) => [r.id, firstChoice(plan, r, said)]));
  // Fees for one client are added together only when the person has said so.
  for (const [orgKey, rows] of shared(plan, out)) {
    const gave = rows.filter((r) => r.was === orgKey && r.entry?.fee != null);
    const counts = joinedSince(gave, orgKey)
      ? [gave.find((r) => r.home === orgKey) ?? (gave[0] as Row)]
      : gave;
    for (const r of rows)
      if (!counts.includes(r)) out.set(r.id, { ...(out.get(r.id) as Choice), fee: false });
  }
  return out;
}

/** The choices once the person has said who a row is. Its fee is considered afresh. */
export function withClient(
  plan: ImportPlan,
  choices: ReadonlyMap<string, Choice>,
  row: Row,
  client: Choice['client'],
  said: ServiceChoices,
): Map<string, Choice> {
  const taken =
    client?.to === 'known' &&
    plan.rows.some((r) => {
      const other = r.id === row.id ? null : choices.get(r.id)?.client;
      return other?.to === 'known' && other.orgKey === client.orgKey;
    });
  const fee = !taken && feeAtFirst(plan, row, client, said);
  return new Map(choices).set(row.id, { client, fee, expected: usual(row, client) });
}

/** Whether a row goes on from its own entry for a client, rather than taking another's place. */
const goesOn = (row: Row, orgKey: string) => row.was === orgKey && row.entry?.id === row.id;

/** Clients no longer in the source, without any that a row has since been given to. */
export function stillGone(
  plan: ImportPlan,
  choices: ReadonlyMap<string, Choice>,
): DirectoryEntry[] {
  const given = new Set(
    plan.rows.flatMap((row) => {
      const client = choices.get(row.id)?.client;
      return client?.to === 'known' && !goesOn(row, client.orgKey) ? [client.orgKey] : [];
    }),
  );
  return plan.gone.filter((e) => !given.has(plan.shown(e.orgKey as string)));
}

// ---- Storing it ----

interface Price {
  from: MonthKey;
  pence: number | null;
  parts: FeePart[];
}

/** What the fee is from each month on that it changes. */
function pricesOf(row: Row, month: MonthKey, said: ServiceChoices, expected: boolean): Price[] {
  const out: Price[] = [];
  for (const from of changeMonths(row.found.terms, month)) {
    const { value, pence } = feeFound(row, from, said, expected);
    const parts = value.parts.filter((p) => 'pence' in p && p.pence > 0);
    const last = out.at(-1);
    if (last && last.pence === pence && JSON.stringify(last.parts) === JSON.stringify(parts))
      continue;
    if (!last && pence === null) continue;
    out.push({ from, pence, parts });
  }
  return out;
}

/** A fee in the form kept with an entry: what it is now, its parts, and what it is from later on. */
function feeKey(row: Row, month: MonthKey, said: ServiceChoices, expected: boolean): string {
  const prices = pricesOf(row, month, said, expected);
  const head = inForcePrice(prices, month);
  return JSON.stringify([
    head?.pence ?? null,
    head?.parts ?? [],
    prices.filter((p) => p.from > month),
  ]);
}

function pricesFrom(key: string, month: MonthKey): Price[] {
  const [pence, parts, later] = JSON.parse(key) as [number | null, FeePart[], Price[]];
  return [{ from: month, pence, parts }, ...later];
}

/** What several fees for one client come to together, from each month that any of them changes. */
function together(all: readonly Price[][]): Price[] {
  const [only, ...more] = all;
  if (only && more.length === 0) return only;
  const months = [...new Set(all.flatMap((prices) => prices.map((p) => p.from)))].sort();
  return months.map((from) => {
    const now = all.flatMap((prices) => inForcePrice(prices, from) ?? []);
    const known = now.flatMap((p) => p.pence ?? []);
    const parts = new Map<string, FeePart>();
    for (const part of now.flatMap((p) => p.parts)) {
      const one = parts.get(part.service);
      if (one && 'pence' in one && 'pence' in part)
        parts.set(part.service, { ...one, pence: one.pence + part.pence });
      else parts.set(part.service, part);
    }
    return {
      from,
      pence: known.length ? known.reduce((s, p) => s + p, 0) : null,
      parts: [...parts.values()],
    };
  });
}

export interface Applied {
  clients: number;
  created: number;
  fees: number;
  left: number;
}

/** Stores what the person confirmed, all of it or, if anything fails, none of it. */
export async function applyImport(
  db: MirrorDB,
  plan: ImportPlan,
  choices: ReadonlyMap<string, Choice>,
  said: ServiceChoices,
  { endFees = false, now = Date.now() }: { endFees?: boolean; now?: number } = {},
): Promise<Applied> {
  await ownersOnly(db);
  const tx = db.transaction(IMPORT_STORES, 'readwrite');
  try {
    const done = await store(tx, plan, choices, said, endFees, now);
    await tx.done;
    return done;
  } catch (error) {
    return undone(tx, error);
  }
}

const IMPORT_STORES: (
  | 'clients'
  | 'fees'
  | 'facts'
  | 'directory'
  | 'resolutions'
  | 'observations'
  | 'meta'
)[] = ['clients', 'fees', 'facts', 'directory', 'resolutions', 'observations', 'meta'];

type ImportTx = IDBPTransaction<MirrorSchema, (typeof IMPORT_STORES)[number][], 'readwrite'>;

/** Takes back everything a transaction did. */
async function undone(tx: ImportTx, error: unknown): Promise<never> {
  try {
    tx.abort();
  } catch {
    // It has already ended by itself.
  }
  await tx.done.catch(() => undefined);
  throw error;
}

/** Clients the person has done something with, by what is kept about them. */
async function inUse(tx: ImportTx, sources: ReadonlySet<string>): Promise<Set<string>> {
  const used = new Set<string>();
  for (const f of (await tx.objectStore('facts').getAll()) as { source?: string }[])
    if (!f.source || !sources.has(f.source))
      for (const v of Object.values(f)) if (typeof v === 'string') used.add(v);
  for (const r of await tx.objectStore('resolutions').getAll()) if (r.orgKey) used.add(r.orgKey);
  for (const f of await tx.objectStore('fees').getAll())
    if (!f.source || !sources.has(f.source)) used.add(f.orgKey);
  const budgets = ((await tx.objectStore('meta').get('budgets')) as { orgKey: string }[]) ?? [];
  for (const b of budgets) used.add(b.orgKey);
  for (const key of await saidWorkingOn(tx)) used.add(key);
  return used;
}

/** Every client the person said they were working on. Read a part at a time: the log is long. */
async function saidWorkingOn(tx: ImportTx): Promise<Set<string>> {
  const part = 5_000;
  const store = tx.objectStore('observations');
  const said = new Set<string>();
  let after: IDBKeyRange | undefined;
  for (;;) {
    const [keys, some] = await Promise.all([
      store.getAllKeys(after, part),
      store.getAll(after, part),
    ]);
    for (const o of some) if (o.kind === 'working' && o.orgKey) said.add(o.orgKey);
    const last = keys.at(-1);
    if (last === undefined || keys.length < part) return said;
    after = IDBKeyRange.lowerBound(last, true);
  }
}

/** Deletes the facts for which `is` is true, and what withdrew them, which is then of no use. */
async function deleteFacts(
  tx: ImportTx,
  is: (f: { source?: string; orgKey?: string; to?: string }) => boolean,
): Promise<void> {
  const gone = new Set<string>();
  let cursor = await tx.objectStore('facts').openCursor();
  while (cursor) {
    const f = cursor.value as { id?: string; source?: string; orgKey?: string; to?: string };
    if (is(f)) {
      if (f.id) gone.add(f.id);
      cursor.delete();
    }
    cursor = await cursor.continue();
  }
  cursor = await tx.objectStore('facts').openCursor();
  while (cursor) {
    const f = cursor.value as { kind: string; target?: string };
    if (f.kind === 'withdraw' && f.target && gone.has(f.target)) cursor.delete();
    cursor = await cursor.continue();
  }
}

async function store(
  tx: ImportTx,
  plan: ImportPlan,
  choices: ReadonlyMap<string, Choice>,
  said: ServiceChoices,
  endFees: boolean,
  now: number,
): Promise<Applied> {
  const { month, source } = plan;
  // A write that fails ends the whole transaction, which is where it is reported.
  const write = (request: Promise<unknown>) => {
    request.catch(() => undefined);
  };
  const [clients, fees, facts, directory, meta] = [
    tx.objectStore('clients'),
    tx.objectStore('fees'),
    tx.objectStore('facts'),
    tx.objectStore('directory'),
    tx.objectStore('meta'),
  ];
  const [people, money, entries] = [
    await clients.getAll(),
    await fees.getAll(),
    await directory.getAll(),
  ];
  const allSaid = await facts.getAll();
  const live = livePlan(allSaid);
  if (stampOf(people, money, live, entries) !== plan.stamp) throw new StaleError('stale');
  const links = linkedTo(live);
  const shown = (k: string) => links.get(k) ?? k;
  const lent = new Map<string, string[]>();
  for (const [from, to] of links) lent.set(to, [...(lent.get(to) ?? []), from]);
  const feeFacts = new Map<string, Extract<PlanFact, { kind: 'fee' | 'fee-split' }>[]>();
  for (const f of live)
    if (f.kind === 'fee' || f.kind === 'fee-split')
      feeFacts.set(shown(f.orgKey), [...(feeFacts.get(shown(f.orgKey)) ?? []), f]);
  const records = new Map(people.map((c) => [c.orgKey, c]));
  const stored = new Map(money.map((f) => [f.orgKey, f]));
  let ref = people.reduce((most, c) => Math.max(most, c.ref), 0);
  // One moment for all of it, so that an answer given straight afterwards is the later one.
  const add = (fact: Record<string, unknown>) =>
    write(
      facts.add({
        id: crypto.randomUUID(),
        ts: now,
        source: source.id,
        ...fact,
      } as unknown as Fact),
    );
  // Marked as this import's, so that taking it out brings back what it took the place of.
  const undo = (ids: readonly string[]) => {
    for (const target of ids) add({ kind: 'withdraw', target });
  };
  /** This import's fees that only another import has replaced, which would come back with it gone. */
  const covered = (orgKey: string, start: MonthKey) => {
    const by = (id: string) =>
      allSaid.flatMap((f) => (f.kind === 'withdraw' && f.target === id ? [f.source ?? null] : []));
    return (allSaid as { kind: string }[]).flatMap((f) => {
      const old = f as PlanFact;
      if ((old.kind !== 'fee' && old.kind !== 'fee-split') || old.source !== source.id) return [];
      if (old.from < start || shown(old.orgKey) !== orgKey) return [];
      const undone = by(old.id);
      return undone.length > 0 && undone.every((s) => s !== null && s !== source.id)
        ? [old.id]
        : [];
    });
  };

  /** Gives a client its fee from `month` on, and earlier where nothing was known before. */
  const writeFee = (orgKey: string, prices: readonly Price[]) => {
    // Only entries with a fee of their own: parting the rest changes nothing about what this one pays.
    const lends = (lent.get(orgKey) ?? []).filter(
      (k) =>
        stored.has(k) ||
        live.some((f) => (f.kind === 'fee' || f.kind === 'fee-split') && f.orgKey === k),
    );
    const covers = lends.length ? { covers: lends } : {};
    const own = feeFacts.get(orgKey) ?? [];
    const ownFees = own.filter((f) => f.kind === 'fee');
    const first = [orgKey, ...lends].flatMap((k) => stored.get(k) ?? []);
    const fresh = ownFees.length === 0 && first.length === 0;
    const start = fresh ? (prices[0]?.from ?? month) : month;
    const head = inForcePrice(prices, start);
    const all: Price[] = [
      { from: start, pence: head?.pence ?? null, parts: head?.parts ?? [] },
      ...prices.filter((p) => p.from > start),
    ];
    undo(ownFees.flatMap((f) => (f.source && f.from >= start ? [f.id] : [])));
    undo(covered(orgKey, start));
    // The first fee a client has is kept as such, and so is one this import gave this month.
    const replaces =
      first.length === 1 &&
      first[0]?.source === source.id &&
      first[0].set === month &&
      ownFees.every((f) => f.source);
    const simple = lends.length === 0 && head?.pence != null && (fresh || replaces);
    if (simple)
      write(fees.put({ orgKey, feePence: head.pence as number, set: start, source: source.id }));
    for (const p of simple ? all.slice(1) : all)
      add({ kind: 'fee', orgKey, feePence: p.pence, from: p.from, ...covers });
    writeSplits(orgKey, all, own, covers);
  };
  /** How the person divided a fee stays; how an import did is replaced. */
  const writeSplits = (
    orgKey: string,
    prices: readonly Price[],
    own: readonly PlanFact[],
    covers: object,
  ) => {
    const splits = own.flatMap((f) => (f.kind === 'fee-split' ? [f] : []));
    if (splits.some((f) => !f.source)) return;
    const start = prices[0]?.from ?? month;
    undo(splits.flatMap((f) => (f.from >= start ? [f.id] : [])));
    let divided = splits.some((f) => f.from < start);
    for (const p of prices) {
      if (p.parts.length === 0 && !divided) continue;
      divided = p.parts.length > 0;
      add({ kind: 'fee-split', orgKey, parts: divided ? p.parts : null, from: p.from, ...covers });
    }
  };
  /** Takes back a fee given to the wrong client, as if it had never been. */
  const takeBack = (orgKey: string) => {
    undo((feeFacts.get(orgKey) ?? []).flatMap((f) => (f.source === source.id ? [f.id] : [])));
    for (const k of [orgKey, ...(lent.get(orgKey) ?? [])])
      if (stored.get(k)?.source === source.id) write(fees.delete(k));
  };

  const done: Applied = { clients: 0, created: 0, fees: 0, left: 0 };
  const written = new Map<string, DirectoryEntry>();
  /** What each client is given by this import, and whether any of it is new. */
  interface Gift {
    prices: Price[];
    /** Its fee is not the one it gave before. */
    changed: boolean;
    /** It is to be used, rather than going on as it was. */
    chosen: boolean;
    /** The entry it was given to. */
    home: string;
  }
  const gives = new Map<string, Gift[]>();
  const give = (orgKey: string, gift: Gift) =>
    gives.set(orgKey, [...(gives.get(orgKey) ?? []), gift]);
  const ours = (orgKey: string) => plan.fees.get(orgKey)?.source === source.id;
  /** Where each earlier entry's client is now, for those that were answered again. */
  const became = new Map<string, string | null>();
  /** Clients whose earlier entries a row takes the place of. */
  const taken = new Set<string>();
  for (const row of plan.rows) {
    const choice = choices.get(row.id) ?? { client: null, fee: false, expected: false };
    const { found, entry } = row;
    let orgKey: string | null = null;
    let label = entry?.label ?? null;
    let basis: DirectoryEntry['basis'] = 'chosen';
    if (choice.client?.to === 'known') {
      orgKey = shown(choice.client.orgKey);
      if (row.match.kind === 'matched' && row.match.key === orgKey)
        basis = row.match.basis === 'confirmed' ? (entry?.basis ?? 'confirmed') : row.match.basis;
      const record = records.get(orgKey);
      if (row.was !== orgKey) label = null;
      if (!record) orgKey = null;
      // A name the person typed stays. One this import gave follows the import.
      else if (
        !MIRROR_REF.test(found.name) &&
        (!record.label || (label !== null && record.label === label))
      ) {
        label = found.name;
        if (record.label !== label) {
          record.label = label;
          record.given = label;
          write(clients.put(record));
        }
      }
    } else if (choice.client?.to === 'new') {
      orgKey = `${IMPORTED}${crypto.randomUUID()}`;
      basis = 'new';
      label = found.name;
      const record: ClientRecord = { orgKey, ref: ++ref, label, given: label, firstSeen: now };
      records.set(orgKey, record);
      write(clients.put(record));
      done.created++;
    }
    if (orgKey) done.clients++;
    else done.left++;
    // Not answered yet: nothing is kept, so it is asked again next time.
    if (!orgKey && choice.client?.to !== 'leave') continue;
    if (entry) became.set(entry.id, orgKey);
    if (orgKey && !goesOn(row, orgKey)) taken.add(orgKey);
    let fee = orgKey && row.was === orgKey ? (entry?.fee ?? null) : null;
    let refused: string | null = null;
    // Its own entry, which the person may have joined to the one shown and may take apart again.
    const home = orgKey && row.was === orgKey ? (row.home ?? orgKey) : orgKey;
    if (orgKey && home) {
      const key = feeKey(row, month, said, choice.expected);
      const change = feeChange(plan, row, choice, said);
      if (choice.fee) {
        const prices = pricesOf(row, month, said, choice.expected);
        const changed = fee !== key || change.kind === 'change' || change.kind === 'conflict';
        give(orgKey, { prices, changed, chosen: true, home });
        fee = key;
      } else {
        if (fee !== null && ours(orgKey))
          give(orgKey, { prices: pricesFrom(fee, month), changed: false, chosen: false, home });
        // Only a fee that was offered can have been turned down.
        if (['add', 'change', 'conflict'].includes(change.kind)) refused = key;
      }
    }
    const byThem = firstChoice(plan, row, said).client?.to !== 'leave';
    written.set(row.id, {
      id: row.id,
      source: source.id,
      found: orgKey === null ? leftOut(found) : found,
      ...(orgKey === null && row.mark ? { mark: row.mark } : {}),
      orgKey: home,
      ...(orgKey === null ? { left: byThem || (entry?.left ?? false) } : {}),
      ...(orgKey && choice.expected ? { expected: true } : {}),
      basis,
      label: orgKey ? label : null,
      fee,
      refused,
      first: entry?.first ?? now,
      last: now,
      gone: null,
    });
  }

  /**
   * The person has now chosen which of this import's fees a client pays, after another had taken
   * their place. One they did not choose is not among them, and must not come back later.
   */
  const passedOver = (e: DirectoryEntry) =>
    e.fee != null &&
    e.orgKey !== null &&
    !ours(shown(e.orgKey)) &&
    (gives.get(shown(e.orgKey)) ?? []).some((g) => g.chosen && g.home === e.orgKey);
  for (const [id, e] of written)
    if (!choices.get(id)?.fee && passedOver(e)) written.set(id, { ...e, fee: null });

  // Entries this reading has taken the place of. The rest of this import's go on as they were.
  const given = new Set([...written.values()].flatMap((e) => (e.orgKey ? [shown(e.orgKey)] : [])));
  const gone = new Set(stillGone(plan, choices).map((e) => e.id));
  const replaced: DirectoryEntry[] = [];
  const keys = new Set([...entries, ...plan.rows].map((e) => e.found.key));
  for (const e of entries) {
    if (e.source !== source.id) continue;
    const orgKey = e.orgKey ? shown(e.orgKey) : null;
    if (became.has(e.id) || (orgKey === null ? written.has(e.id) : taken.has(orgKey))) {
      replaced.push(e);
      if (!written.has(e.id)) write(directory.delete(e.id));
      continue;
    }
    const ends = endFees && gone.has(e.id);
    if (orgKey && e.fee != null && ours(orgKey) && !ends)
      give(orgKey, {
        prices: pricesFrom(e.fee, month),
        changed: false,
        chosen: false,
        home: e.orgKey as string,
      });
    const next = gone.has(e.id)
      ? { ...e, gone: e.gone ?? now, ...(ends || passedOver(e) ? { fee: null } : {}) }
      : { ...e, ...(passedOver(e) ? { fee: null } : {}) };
    if (written.has(e.id)) {
      // A namesake now has its number in the list. It has not been answered, so it is kept.
      const base = e.found.key.replace(/#\d+$/, '');
      let n = 2;
      while (keys.has(`${base}#${n}`)) n++;
      keys.add(`${base}#${n}`);
      next.found = { ...e.found, key: `${base}#${n}` };
      next.id = `${source.id}|${next.found.key}`;
    } else if (!gone.has(e.id) && !passedOver(e)) continue;
    write(directory.put(next));
  }
  for (const e of written.values()) write(directory.put(e));

  // One fee for each client, whatever number of rows it comes from.
  const lost = new Map<string, 'moved' | 'ended'>();
  const had = new Map<string, number>();
  const dropped = new Set<string>();
  const homes = new Map<string, Set<string>>();
  for (const [orgKey, gifts] of gives) homes.set(orgKey, new Set(gifts.map((g) => g.home)));
  for (const e of [...replaced, ...plan.gone.filter((g) => endFees && gone.has(g.id))]) {
    const orgKey = e.orgKey ? shown(e.orgKey) : null;
    if (orgKey === null || e.fee == null || !ours(orgKey)) continue;
    had.set(orgKey, (had.get(orgKey) ?? 0) + 1);
    homes.set(orgKey, (homes.get(orgKey) ?? new Set()).add(e.orgKey as string));
    const to = became.get(e.id);
    if (to !== orgKey) dropped.add(orgKey);
    if (to != null && to !== orgKey) lost.set(orgKey, 'moved');
    else if (!lost.has(orgKey)) lost.set(orgKey, 'ended');
  }
  for (const orgKey of new Set([...gives.keys(), ...had.keys()])) {
    const parts = gives.get(orgKey) ?? [];
    if (parts.length === 0) {
      if (lost.get(orgKey) === 'moved') takeBack(orgKey);
      else if (plan.fees.get(orgKey)?.pence != null)
        writeFee(orgKey, [{ from: month, pence: null, parts: [] }]);
      else continue;
      done.fees++;
      continue;
    }
    let use = parts;
    if ((homes.get(orgKey)?.size ?? 0) > 1) {
      // Joined by the person since, who said then how their fees go together.
      use = parts.filter((p) => p.chosen);
      if (use.length === 0 || (use.every((p) => !p.changed) && !dropped.has(orgKey))) continue;
    }
    const prices = together(use.map((p) => p.prices));
    const same =
      ours(orgKey) && plan.fees.get(orgKey)?.pence === (inForcePrice(prices, month)?.pence ?? null);
    if (same && use.every((p) => !p.changed) && (had.get(orgKey) ?? 0) <= parts.length) continue;
    writeFee(orgKey, prices);
    done.fees++;
  }

  // A client this import made, that nothing now says is anyone, was never a client of its own.
  const left = [...new Set(replaced.flatMap((e) => (e.orgKey ? [shown(e.orgKey)] : [])))].filter(
    (k) =>
      !given.has(k) &&
      !entries.some((e) => !replaced.includes(e) && e.orgKey !== null && shown(e.orgKey) === k),
  );
  if (left.length > 0) {
    const used = await inUse(tx, new Set([source.id]));
    const unused = new Set<string>();
    for (const k of left) {
      const record = records.get(k);
      if (!record?.label || record.label !== record.given) continue;
      if (k.startsWith(IMPORTED)) {
        if (used.has(k)) continue;
        unused.add(k);
        write(clients.delete(k));
        if (stored.get(k)?.source === source.id) write(fees.delete(k));
      } else {
        const { label: _, given: __, ...rest } = record;
        write(clients.put(rest));
      }
    }
    if (unused.size > 0)
      // A page this import joined to one of them is a client by itself again.
      await deleteFacts(
        tx,
        (f) =>
          f.source === source.id &&
          ((f.orgKey !== undefined && unused.has(f.orgKey)) ||
            (f.to !== undefined && unused.has(f.to))),
      );
  }

  const all = ((await meta.get(SOURCES)) as ImportSource[] | undefined) ?? [];
  write(meta.put([...all.filter((s) => s.id !== source.id), source], SOURCES));
  const names = new Set(
    plan.rows.flatMap((r) => r.found.terms.flatMap((t) => (t.name ? [serviceKey(t.name)] : []))),
  );
  const earlier = ((await meta.get(SERVICES_SAID)) as ServiceChoices | undefined) ?? {};
  const answered = Object.entries(said).filter(([name]) => names.has(name));
  if (answered.length)
    write(meta.put({ ...earlier, ...Object.fromEntries(answered) }, SERVICES_SAID));
  return done;
}

/** The price in force in `month`. */
const inForcePrice = (prices: readonly Price[], month: MonthKey) =>
  prices.filter((p) => p.from <= month).at(-1) ?? null;

// ---- Clients seen later ----

/**
 * A page has shown a company Mirror only knew from an import. The company number is the same, so
 * its time counts towards that client from now on. The person can undo it with their other answers.
 */
export async function joinCompany(
  db: MirrorDB,
  seen: string,
  company: string,
  now = Date.now(),
): Promise<boolean> {
  const same = (await db.getAll('directory')).filter(
    (e) => e.orgKey !== null && e.found.company === company,
  );
  const plan = livePlan(await allFacts(db));
  const links = linkedTo(plan);
  const [to, ...others] = new Set(same.map((e) => links.get(e.orgKey as string) ?? e.orgKey));
  if (!to || others.length || to === (links.get(seen) ?? seen)) return false;
  // The person may have said before that they are not the same.
  const said = (await allFacts(db)).some((f) => f.kind === 'link' && f.orgKey === seen);
  if (said || plan.some((f) => f.kind === 'link' && f.to === seen)) return false;
  await db.add('facts', {
    kind: 'link',
    id: crypto.randomUUID(),
    ts: now,
    source: same[0]?.source as string,
    orgKey: seen,
    to,
  });
  return true;
}

interface Waiting {
  orgKey: string;
  names: string[];
  company: string | null;
}

/** Clients an import brought in that no page has been matched to, by name. */
async function waiting(db: MirrorDB): Promise<Waiting[]> {
  const links = linkedTo(livePlan(await allFacts(db)));
  const matched = new Set(links.values());
  const entries = new Map<string, FoundClient[]>();
  for (const e of await db.getAll('directory'))
    if (e.orgKey) entries.set(e.orgKey, [...(entries.get(e.orgKey) ?? []), e.found]);
  return (await db.getAll('clients')).flatMap((c) => {
    if (!c.orgKey.startsWith(IMPORTED) || !c.label || links.has(c.orgKey) || matched.has(c.orgKey))
      return [];
    const found = entries.get(c.orgKey) ?? [];
    return [
      {
        orgKey: c.orgKey,
        names: [c.label, ...found.flatMap(namesOf)],
        company: found.find((f) => f.company)?.company ?? null,
      },
    ];
  });
}

/**
 * A client the person named that no page has shown: work in an application that never says whose
 * it is still needs one. A client that has the name already is that client. Later, a page given
 * the same name is joined to it, as for one from a list.
 */
export async function clientNamed(
  db: MirrorDB,
  name: string,
  now = Date.now(),
): Promise<{ client: ClientRecord; added: boolean } | null> {
  const label = name.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!label) return null;
  const links = await clientLinks(db);
  // Looked for and added in one go, so that asking twice at once adds one.
  const tx = db.transaction('clients', 'readwrite');
  const all = await tx.store.getAll();
  const same = all.find((c) =>
    [c.label, c.sharedLabel].some((n) => n && n.toLowerCase() === label.toLowerCase()),
  );
  const client: ClientRecord = same
    ? (all.find((c) => c.orgKey === links.get(same.orgKey)) ?? same)
    : {
        orgKey: `${IMPORTED}${crypto.randomUUID()}`,
        ref: all.reduce((most, c) => Math.max(most, c.ref), 0) + 1,
        firstSeen: now,
        label,
      };
  if (!same) tx.store.add(client);
  await tx.done;
  return { client, added: !same };
}

/** Takes away a client the person added by name, once the answer it was added for is undone. */
export async function forgetNamed(db: MirrorDB, orgKey: string): Promise<void> {
  if (!orgKey.startsWith(IMPORTED)) return;
  const tx = db.transaction(IMPORT_STORES, 'readwrite');
  const facts = (await tx.objectStore('facts').getAll()) as { id?: string; target?: string }[];
  const undone = new Set(facts.map((f) => f.target));
  const names = (f: object) => Object.values(f).includes(orgKey);
  const budgets = ((await tx.objectStore('meta').get('budgets')) as object[] | undefined) ?? [];
  const used =
    facts.some((f) => names(f) && !undone.has(f.id ?? '')) ||
    (await tx.objectStore('resolutions').getAll()).some(names) ||
    (await tx.objectStore('directory').getAll()).some(names) ||
    (await tx.objectStore('fees').get(orgKey)) !== undefined ||
    budgets.some(names) ||
    (await saidWorkingOn(tx)).has(orgKey);
  if (!used) tx.objectStore('clients').delete(orgKey);
  await tx.done;
}

/** Every name Mirror holds for any client, however it came by it and whichever one it shows. */
export async function everyName(db: MirrorDB): Promise<string[]> {
  const clients = (await db.getAll('clients')).flatMap((c) => [c.label, c.sharedLabel]);
  const brought = (await db.getAll('directory')).flatMap((e) => namesOf(e.found));
  return [...new Set([...clients, ...brought].filter((n): n is string => Boolean(n)))];
}

/** Names to offer when a client seen on a page is given one. */
export async function namesWaiting(db: MirrorDB): Promise<string[]> {
  return (await waiting(db)).map((c) => c.names[0] as string).sort((a, b) => a.localeCompare(b));
}

/**
 * Gives a client the name the person typed. If it is the name of one client an import brought in,
 * and of no other, the two are that client: its time and its agreed fee come together. Nothing is
 * joined when there is any doubt, and the person can undo it with their other answers.
 */
export async function nameAndJoin(
  db: MirrorDB,
  orgKeyOf: string,
  name: string,
  now = Date.now(),
): Promise<boolean> {
  await setLabel(db, orgKeyOf, name);
  const key = nameKey(name);
  if (!key || orgKeyOf.startsWith(IMPORTED)) return false;
  const named = (await waiting(db)).filter((c) => c.names.some((n) => sameName(n, name)));
  const [one, another] = named;
  if (!one || another) return false;
  // Seen on Companies House, it has a number of its own. A different one is a different company.
  if (
    orgKeyOf.startsWith(REGISTERED) &&
    one.company &&
    (await orgKey(await deviceKey(db), 'companies_house', one.company)) !== orgKeyOf
  )
    return false;
  const others = (await db.getAll('clients')).some(
    (c) => c.orgKey !== orgKeyOf && c.orgKey !== one.orgKey && c.label && nameKey(c.label) === key,
  );
  // Joined, or taken apart, before: the person has already answered.
  const facts = await allFacts(db);
  const said = facts.some((f) => f.kind === 'link' && (f.orgKey === orgKeyOf || f.to === orgKeyOf));
  const month = monthKeyOf(now, await practiceZone(db));
  // Two fees would make one of them win. The dashboard asks about that instead.
  if (others || said || (await feesIn(db, month, now)).get(orgKeyOf)?.fee) return false;
  await db.add('facts', {
    kind: 'link',
    id: crypto.randomUUID(),
    ts: now,
    orgKey: orgKeyOf,
    to: one.orgKey,
  });
  return true;
}

// ---- Taking it out again ----

export interface Removed {
  clients: number;
  /** Clients kept because the person has since used them. */
  kept: number;
}

/**
 * Before an import goes: a page it joined to a client by company number stays joined if another
 * import has the same number for that client. If none has, fees that were said for the two together
 * are from now on for the client alone.
 */
async function partLinks(
  tx: ImportTx,
  sourceId: string,
  entries: readonly DirectoryEntry[],
): Promise<void> {
  const facts = tx.objectStore('facts');
  const parted = new Set<string>();
  const links = linkedTo(livePlan(await facts.getAll()));
  const at = (k: string | null) => (k === null ? null : (links.get(k) ?? k));
  let cursor = await facts.openCursor();
  while (cursor) {
    const f = cursor.value as Fact;
    if (f.kind === 'link' && f.source === sourceId) {
      const same = entries.filter((e) => e.orgKey !== null && at(e.orgKey) === at(f.to));
      const numbers = new Set(
        same.flatMap((e) => (e.source === sourceId && e.found.company ? [e.found.company] : [])),
      );
      const other = same.find(
        (e) => e.source !== sourceId && e.found.company && numbers.has(e.found.company),
      );
      if (other) cursor.update({ ...f, source: other.source });
      else parted.add(f.orgKey);
    }
    cursor = await cursor.continue();
  }
  if (parted.size === 0) return;
  cursor = await facts.openCursor();
  while (cursor) {
    const f = cursor.value as Fact;
    if ((f.kind === 'fee' || f.kind === 'fee-split') && f.covers?.some((k) => parted.has(k))) {
      const { covers, ...rest } = f;
      const left = covers.filter((k) => !parted.has(k));
      cursor.update((left.length ? { ...rest, covers: left } : rest) as Fact);
    }
    cursor = await cursor.continue();
  }
}

/**
 * Deletes what an import brought in: its clients, the names and fees it gave, and what it was read
 * from. Anything the person gave or placed themselves stays, and so does what another import has.
 */
export async function removeImport(
  db: MirrorDB,
  sourceId: string,
  now = Date.now(),
): Promise<Removed> {
  const month = monthKeyOf(now, await practiceZone(db));
  const paid = await feesIn(db, month, now);
  const links = await clientLinks(db);
  const tx = db.transaction(IMPORT_STORES, 'readwrite');
  try {
    const directory = tx.objectStore('directory');
    const [mine, others] = [new Set<string>(), new Set<string>()];
    const entries = await directory.getAll();
    await partLinks(tx, sourceId, entries);
    for (const e of entries) {
      if (e.orgKey) (e.source === sourceId ? mine : others).add(e.orgKey);
      if (e.source === sourceId) directory.delete(e.id);
      // Another import's fee was turned down for the one that now goes, and not for none at all.
      else if (e.refused && e.orgKey)
        if (paid.get(links.get(e.orgKey) ?? e.orgKey)?.source === sourceId)
          directory.put({ ...e, refused: null });
    }
    for (const f of await tx.objectStore('fees').getAll())
      if (f.source === sourceId) tx.objectStore('fees').delete(f.orgKey);
    await deleteFacts(tx, (f) => f.source === sourceId);
    const used = await inUse(tx, new Set([sourceId]));
    const out: Removed = { clients: 0, kept: 0 };
    for (const record of await tx.objectStore('clients').getAll()) {
      const { orgKey: k, label } = record;
      const made = k.startsWith(IMPORTED);
      // One that no import has any longer goes with the last of them.
      if (others.has(k) || !(mine.has(k) || made) || !label) continue;
      // Given another name by the person since, or never named by an import.
      if (label !== record.given) {
        if (mine.has(k) && record.given !== undefined) out.kept++;
        continue;
      }
      if (!made) {
        const { label: _, given: __, ...rest } = record;
        tx.objectStore('clients').put(rest);
        out.clients++;
      } else if (used.has(k)) out.kept++;
      else {
        tx.objectStore('clients').delete(k);
        out.clients++;
      }
    }
    const sources = ((await tx.objectStore('meta').get(SOURCES)) as ImportSource[]) ?? [];
    tx.objectStore('meta').put(
      sources.filter((s) => s.id !== sourceId),
      SOURCES,
    );
    await tx.done;
    return out;
  } catch (error) {
    return undone(tx, error);
  }
}

export const nameKnown = (c: KnownClient) =>
  c.label ? `${c.label} (${clientRef(c.ref)})` : clientRef(c.ref);

export const BASIS_WORDS: Record<MatchBasis, string> = {
  confirmed: 'As you said before',
  id: 'Same company on Companies House',
  company: 'Same company number',
  name: 'Same name',
};
