import { apportion, type FeePart, type MonthKey, type ServiceId } from './plan.ts';

/**
 * What a client has agreed to pay, as its practice software or a spreadsheet gives it. The terms
 * are kept as they were written; what they come to a month or a year is worked out each time.
 *
 * Contracted, expected, one-off, invoiced and collected money are never added together, and
 * something that is not known is null, never zero.
 */
export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'annual' | 'one-off';
/** What the price is for: a period, or each hour, day or unit in one. */
export type PriceBasis = 'fixed' | 'hourly' | 'daily' | 'unit';
/** `unknown`: nothing says, so the amount is used as it is written and this is shown. */
export type VatBasis = 'exclusive' | 'inclusive' | 'unknown';
export type TermState = 'active' | 'paused' | 'proposed' | 'ended';

/** An amount off, or a share off in hundredths of a percent. */
export type Discount = { pence: number } | { share: number };

export interface Term {
  /** Stable within its source, so that reading the source again finds the same term. */
  id: string;
  /** The service as the source names it. */
  name: string | null;
  /** The Mirror service it counts towards, once known. */
  service: ServiceId | null;
  basis: PriceBasis;
  /** How often it is charged. Null when the source does not say. */
  frequency: Frequency | null;
  /** The price for a period or, for other bases, for each hour, day or unit. Whole pence. */
  pence: number | null;
  /** Hours, days or units in a period. Null when not known. */
  quantity: number | null;
  /** The quantity is only typical and is expected to change. */
  varies: boolean;
  discount: Discount | null;
  vat: VatBasis;
  /** The rate of VAT in the price, in hundredths of a percent. */
  vatShare: number | null;
  /**
   * The package it was sold in. When the package has one price, one term holds it (`whole`) and the
   * services inside it are kept without being counted again.
   */
  pack: { id: string; name: string | null; whole: boolean; priced: boolean } | null;
  /** First and last day, as "2026-12-24". */
  from: string | null;
  to: string | null;
  /** One of several prices for its service over time, each in force from its own `from`. */
  dated: boolean;
  state: TermState;
}

export const A_YEAR: Record<Exclude<Frequency, 'one-off'>, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  annual: 1,
};

/** Why nothing can be said about what a term comes to. */
export type TermGap = 'price' | 'frequency' | 'quantity' | 'vat';

export type TermValue =
  /** Agreed: a fixed price, or a rate for an agreed quantity. */
  | { kind: 'contracted'; annualPence: number }
  /** A rate for a quantity that is only typical. */
  | { kind: 'expected'; annualPence: number }
  | { kind: 'one-off'; pence: number }
  | { kind: 'unknown'; gap: TermGap }
  /** Not charged for by itself: proposed, ended, paused, or inside a package that has a price. */
  | { kind: 'not-counted'; why: 'state' | 'package' };

/** What is charged each time, without VAT and after any discount, or what is missing. */
export function chargePence(term: Term): number | TermGap {
  if (term.pence === null) return 'price';
  if (term.basis !== 'fixed' && term.quantity === null) return 'quantity';
  let amount = term.basis === 'fixed' ? term.pence : term.pence * (term.quantity as number);
  if (term.discount)
    amount =
      'pence' in term.discount
        ? amount - term.discount.pence
        : (amount * (10_000 - term.discount.share)) / 10_000;
  if (term.vat === 'inclusive') {
    if (term.vatShare === null) return 'vat';
    amount = (amount * 10_000) / (10_000 + term.vatShare);
  }
  return Math.max(0, Math.round(amount));
}

export function termValue(term: Term): TermValue {
  if (term.state !== 'active') return { kind: 'not-counted', why: 'state' };
  if (term.pack?.priced && !term.pack.whole) return { kind: 'not-counted', why: 'package' };
  const pence = chargePence(term);
  if (typeof pence === 'string') return { kind: 'unknown', gap: pence };
  if (term.frequency === null) return { kind: 'unknown', gap: 'frequency' };
  if (term.frequency === 'one-off') return { kind: 'one-off', pence };
  const annualPence = pence * A_YEAR[term.frequency];
  return { kind: term.basis !== 'fixed' && term.varies ? 'expected' : 'contracted', annualPence };
}

export interface AgreedValue {
  /** Agreed recurring fees. Null when none is known. */
  contracted: { monthlyPence: number; annualPence: number } | null;
  /** Recurring charges that depend on a typical quantity. Null when there are none. */
  expected: { monthlyPence: number; annualPence: number } | null;
  /** One-off charges, which are in no monthly figure. */
  oneOffPence: number;
  /** Terms in force whose value is not known. While there are any, the totals are incomplete. */
  unknown: { id: string; name: string | null; gap: TermGap }[];
  /** How the contracted fee divides between Mirror's services, where each is known. */
  parts: FeePart[];
}

const monthOf = (day: string): MonthKey => day.slice(0, 7);
const nextMonth = (month: MonthKey): MonthKey => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/** A service's name without case or punctuation, so that one name written two ways is one service. */
export const serviceName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What a service or package is, whatever it cost and when. A one-off charge replaces nothing. */
const lineOf = (t: Term) => {
  if (t.frequency === 'one-off') return `once:${t.id}`;
  return t.pack?.whole ? `pack:${t.pack.id}` : `line:${t.dated ? serviceName(t.name ?? '') : t.id}`;
};

/**
 * The terms in force in `month`. Of several dated prices for one service, the latest to start. One
 * that is only proposed, or has been stopped, takes the place of nothing.
 */
export function termsIn(terms: readonly Term[], month: MonthKey): Term[] {
  const latest = new Map<string, Term>();
  for (const t of terms) {
    if (t.state !== 'active') continue;
    if (t.from !== null && monthOf(t.from) > month) continue;
    if (t.to !== null && monthOf(t.to) < month) continue;
    const key = lineOf(t);
    const seen = latest.get(key);
    // A package's one price is often repeated on each of its services: it counts once.
    if (!seen || (t.from ?? '') > (seen.from ?? '')) latest.set(key, t);
  }
  return [...latest.values()];
}

/** What the terms in force in `month` come to. */
export function agreedValue(terms: readonly Term[], month: MonthKey): AgreedValue {
  let contracted = 0;
  let expected = 0;
  let [anyContracted, anyExpected] = [false, false];
  let oneOffPence = 0;
  const unknown: AgreedValue['unknown'] = [];
  const services = new Map<ServiceId | null, number>();
  for (const t of termsIn(terms, month)) {
    const v = termValue(t);
    if (v.kind === 'contracted') {
      anyContracted = true;
      contracted += v.annualPence;
      services.set(t.service, (services.get(t.service) ?? 0) + v.annualPence);
    } else if (v.kind === 'expected') {
      anyExpected = true;
      expected += v.annualPence;
    } else if (v.kind === 'one-off') oneOffPence += v.pence;
    else if (v.kind === 'unknown') unknown.push({ id: t.id, name: t.name, gap: v.gap });
  }
  const both = (annualPence: number) => ({
    monthlyPence: Math.round(annualPence / 12),
    annualPence,
  });
  // Shared out from the rounded monthly fee, so the parts never come to more than it.
  const shares = apportion(Math.round(contracted / 12), [...services.values()]);
  return {
    contracted: anyContracted ? both(contracted) : null,
    expected: anyExpected ? both(expected) : null,
    oneOffPence,
    unknown,
    parts: [...services.keys()].flatMap((service, i) =>
      service === null || !shares[i] ? [] : [{ service, pence: shares[i] as number }],
    ),
  };
}

/**
 * The months from which the terms come to something different: `month` itself, later starts and
 * ends, and earlier changes only where the source says when each price began.
 */
export function changeMonths(terms: readonly Term[], month: MonthKey): MonthKey[] {
  const out = new Set([month]);
  for (const t of terms) {
    if (t.state !== 'active') continue;
    const from = t.from === null ? null : monthOf(t.from);
    const after = t.to === null ? null : nextMonth(monthOf(t.to));
    if (from !== null && (from > month || t.dated)) out.add(from);
    if (after !== null && (after > month || t.dated)) out.add(after);
  }
  return [...out].sort();
}
