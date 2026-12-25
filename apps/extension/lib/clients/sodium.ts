import { companyNumber, type Frequency, type PriceBasis, type Term } from '@mirror/core';
import { SodiumError, type SodiumReader } from '../net/sodium.ts';
import type { Doubt, Found, FoundClient, Issue } from './found.ts';

/**
 * Turns what Sodium answers into clients and their agreed terms. Only the fields named here are
 * looked at: tax references, contact details and notes that come with them are never kept.
 */

type Json = Record<string, unknown>;
const object = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null;
const number = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const day = (v: unknown): string | null => /^\d{4}-\d\d-\d\d/.exec(text(v) ?? '')?.[0] ?? null;
const pence = (v: unknown): number | null => {
  const n = number(v);
  return n === null || n < 0 ? null : Math.round(n * 100);
};

/** What a word of Sodium's means here. Undefined when it is not one Mirror knows. */
const from = <T>(words: Record<string, T>, v: unknown): T | undefined => {
  const word = text(v);
  return word !== null && Object.hasOwn(words, word) ? words[word] : undefined;
};

const FREQUENCY: Record<string, Frequency> = {
  OneOff: 'one-off',
  Annual: 'annual',
  Quarterly: 'quarterly',
  Monthly: 'monthly',
  Weekly: 'weekly',
};
const BASIS: Record<string, PriceBasis> = {
  Fixed: 'fixed',
  PerHour: 'hourly',
  PerDay: 'daily',
  PerUnit: 'unit',
};
const STATE: Record<string, Term['state']> = {
  Active: 'active',
  Paused: 'paused',
  Proposed: 'proposed',
  Inactive: 'ended',
};

export interface SodiumPractice {
  id: string;
  name: string;
}

export async function sodiumPractices(reader: SodiumReader): Promise<SodiumPractice[]> {
  return (await reader.practices()).flatMap((p) => {
    const { code, name, isDisabled } = object(p);
    const id = text(code);
    return id && isDisabled !== true ? [{ id, name: text(name) ?? id }] : [];
  });
}

/** The terms of one client from its services. */
export function sodiumTerms(
  services: readonly unknown[],
  today = new Date().toISOString().slice(0, 10),
): { terms: Term[]; doubts: Doubt[] } {
  const terms: Term[] = [];
  const doubts: Doubt[] = [];
  const packs = new Map<string, Term>();
  /** The practice's services, each with the terms this client has for it. */
  const alike = new Map<string, Term[]>();
  const seen = new Set<string>();
  for (const s of services.map(object)) {
    const id = text(s.code);
    // A list that changed while it was read can give the same service twice.
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = text(object(s.billableService).name);
    const basis = from(BASIS, s.pricingBasis) ?? null;
    const rate = pence(s.effectivePrice);
    // A price of nothing that nobody set for this client only says that the service has no price.
    const priced = rate !== null && basis !== null && (rate > 0 || s.overridePricing === true);
    const quantity = number(s.unitQuantity);
    const base: Term = {
      id,
      name,
      service: null,
      basis: basis ?? 'fixed',
      frequency: from(FREQUENCY, s.billingFrequency) ?? null,
      pence: priced ? rate : null,
      quantity: basis === 'fixed' ? null : quantity !== null && quantity >= 0 ? quantity : null,
      varies: basis !== 'fixed' && s.quantityVariesPerPeriod !== false,
      discount: null,
      // Sodium does not say whether its prices have VAT in them.
      vat: 'unknown',
      vatShare: null,
      pack: null,
      from: day(s.startDate),
      to: day(s.endDate),
      // When the service began, which is not when its price did.
      dated: false,
      state: from(STATE, s.status) ?? 'active',
    };
    const packId = text(object(s.servicePackage).code);
    if (packId) {
      const packName = text(object(s.servicePackage).name);
      const together = s.servicePackageUsePackagePricing === true;
      // Nothing says that a package price of 0 was meant, so it is not known.
      const whole = pence(s.servicePackagePrice) || null;
      base.pack = { id: packId, name: packName, whole: false, priced: together };
      if (together && base.state === 'active') {
        const frequency = from(FREQUENCY, s.servicePackageBillingFrequency) ?? null;
        const one = packs.get(packId);
        if (!one)
          packs.set(packId, {
            ...base,
            id: `pack:${packId}`,
            name: packName,
            basis: 'fixed',
            frequency,
            pence: whole,
            quantity: null,
            varies: false,
            pack: { id: packId, name: packName, whole: true, priced: true },
          });
        else {
          // The package runs for as long as any of its services does.
          if (base.from === null || (one.from !== null && base.from < one.from))
            one.from = base.from;
          if (base.to === null || (one.to !== null && base.to > one.to)) one.to = base.to;
          if (one.pence !== whole || one.frequency !== frequency)
            doubts.push({ why: 'service-twice', service: packName ?? 'A package' });
        }
      }
    }
    terms.push(base);
    const sold = text(object(s.billableService).code);
    if (sold && base.state === 'active' && base.frequency !== 'one-off' && !base.pack?.priced)
      alike.set(sold, [...(alike.get(sold) ?? []), base]);
    const setup = pence(s.setupFee);
    if (setup && s.isSetupFeeBilled !== true)
      terms.push({
        ...base,
        id: `${id}:setup`,
        name: `${name ?? 'Service'} setup`,
        basis: 'fixed',
        frequency: 'one-off',
        pence: setup,
        quantity: null,
        varies: false,
        pack: null,
      });
  }
  for (const all of alike.values()) {
    // One that is over is of no account, unless another took its place this month.
    const own = all
      .filter((t) => t.to === null || t.to.slice(0, 7) >= today.slice(0, 7))
      .sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''));
    if (own.length < 2) continue;
    const follows = own.every((t, i) => {
      const next = own[i + 1];
      return !next || (t.to !== null && next.from !== null && t.to <= next.from);
    });
    // One price after another is one service whose price changed. Two at once may be two charges.
    if (follows) for (const t of own) t.dated = true;
    else {
      const [first] = own as [Term];
      doubts.push({
        why: own.every((t) => t.pence === first.pence) ? 'service-both' : 'service-twice',
        service: first.name ?? 'A service',
      });
    }
  }
  return { terms: [...packs.values(), ...terms], doubts };
}

export interface Progress {
  done: number;
  of: number;
}

/**
 * Reads a practice's active clients and what each has agreed to pay. A client whose services could
 * not be read is still there, marked as such, and the reading is then not a complete one.
 */
export async function readSodium(
  reader: SodiumReader,
  practice: SodiumPractice,
  {
    companies = false,
    onProgress,
  }: { companies?: boolean; onProgress?: (p: Progress) => void } = {},
): Promise<Found> {
  const [all, billed] = await Promise.all([
    reader.clients(practice.id, false),
    reader.clients(practice.id, true),
  ]);
  const withServices = new Set(billed.items.map((c) => text(object(c).code)));
  // A list that moved may have lost one, and a client is not without services because of that.
  const asked = (code: string) => !billed.steady || withServices.has(code);
  const byCode = new Map<string, Json>();
  const issues = new Map<Issue['kind'], string[]>();
  const issue = (kind: Issue['kind'], where: string) =>
    issues.set(kind, [...(issues.get(kind) ?? []), where]);
  let complete = all.steady;
  if (!complete) issue('list-moved', '');
  for (const c of all.items.map(object)) {
    const code = text(c.code);
    if (code) byCode.set(code, c);
    else issue('no-name', text(c.name) ?? 'A client with no code');
  }
  let done = 0;
  onProgress?.({ done, of: byCode.size });
  const clients = await Promise.all(
    [...byCode].map(async ([code, c]): Promise<FoundClient> => {
      const name = text(c.name) ?? text(c.internalReference) ?? code;
      const failed = (error: unknown) => {
        // A refused key, a lost connection or a press of Stop ends the reading. One failed answer
        // does not.
        if (!(error instanceof SodiumError) || error.final) throw error;
        return null;
      };
      let unread = !companies;
      const [services, business] = await Promise.all([
        asked(code)
          ? reader.services(practice.id, code).then(
              // One that would not hold still is as good as not read.
              (s) => (s.steady ? s.items : failed(new SodiumError('changed'))),
              failed,
            )
          : [],
        // Without its number a client is matched by name. All that it pays is still read.
        companies
          ? reader.business(practice.id, code).catch((error) => {
              failed(error);
              issue('no-number', name);
              unread = true;
              return null;
            })
          : null,
      ]);
      const { terms, doubts } = sodiumTerms(services ?? []);
      if (services === null) {
        complete = false;
        issue('not-read', name);
        doubts.push({ why: 'not-read' });
      }
      onProgress?.({ done: ++done, of: byCode.size });
      return {
        key: `id:${code}`,
        externalId: code,
        name,
        tradingAs: text(c.tradingAs),
        company: companyNumber(text(object(object(business).company).number)),
        ...(unread ? { companyUnread: true as const } : {}),
        type: text(c.type)?.replace(/(?<=[a-z])(?=[A-Z])/g, ' ') ?? null,
        state: 'active',
        terms,
        services: [],
        revenue: [],
        doubts,
      };
    }),
  );
  // If every one failed the key or the connection is at fault, and there is nothing to show.
  if (withServices.size > 0 && (issues.get('not-read')?.length ?? 0) >= withServices.size)
    throw new SodiumError('offline');
  return {
    source: 'sodium',
    practice,
    clients,
    issues: [...issues].map(([kind, where]) => ({ kind, where })),
    complete,
  };
}
