import { describe, expect, it } from 'vitest';
import { agreedValue, changeMonths, type Term, termsIn, termValue } from './terms.ts';

let n = 0;
const term = (t: Partial<Term> = {}): Term => ({
  id: `t${++n}`,
  name: null,
  service: null,
  basis: 'fixed',
  frequency: 'monthly',
  pence: 10_000,
  quantity: null,
  varies: false,
  discount: null,
  vat: 'exclusive',
  vatShare: null,
  pack: null,
  from: null,
  to: null,
  dated: false,
  state: 'active',
  ...t,
});
const monthly = (...terms: Term[]) => agreedValue(terms, '2026-12').contracted?.monthlyPence;

describe('what a term comes to', () => {
  it('compares every frequency by the year', () => {
    expect(monthly(term({ frequency: 'monthly', pence: 25_000 }))).toBe(25_000);
    expect(monthly(term({ frequency: 'annual', pence: 120_000 }))).toBe(10_000);
    expect(monthly(term({ frequency: 'quarterly', pence: 30_000 }))).toBe(10_000);
    expect(monthly(term({ frequency: 'weekly', pence: 3_000 }))).toBe(13_000);
  });

  it('rounds once, after adding up, so nothing is lost across several services', () => {
    const three = [1, 2, 3].map(() => term({ frequency: 'annual', pence: 100 }));
    expect(monthly(...three)).toBe(25);
    expect(agreedValue(three, '2026-12').contracted?.annualPence).toBe(300);
  });

  it('keeps one-off charges out of the monthly fee', () => {
    const v = agreedValue([term(), term({ frequency: 'one-off', pence: 50_000 })], '2026-12');
    expect(v.contracted?.monthlyPence).toBe(10_000);
    expect(v.oneOffPence).toBe(50_000);
  });

  it('never takes something unknown as zero', () => {
    expect(termValue(term({ pence: null }))).toEqual({ kind: 'unknown', gap: 'price' });
    expect(termValue(term({ frequency: null }))).toEqual({ kind: 'unknown', gap: 'frequency' });
    expect(termValue(term({ basis: 'unit' }))).toEqual({ kind: 'unknown', gap: 'quantity' });
    const v = agreedValue([term({ basis: 'hourly', pence: 6_000 })], '2026-12');
    expect(v).toMatchObject({ contracted: null, expected: null, unknown: [{ gap: 'quantity' }] });
  });

  it('keeps a fee of nothing as a fee', () => {
    expect(monthly(term({ pence: 0 }))).toBe(0);
  });

  it('tells an agreed quantity from a typical one', () => {
    const unit = { basis: 'unit', pence: 500, quantity: 12 } as const;
    expect(monthly(term(unit))).toBe(6_000);
    const v = agreedValue([term({ ...unit, varies: true })], '2026-12');
    expect(v.contracted).toBeNull();
    expect(v.expected?.monthlyPence).toBe(6_000);
  });

  it('takes discounts off, then VAT out', () => {
    expect(monthly(term({ discount: { share: 1_000 } }))).toBe(9_000);
    expect(monthly(term({ discount: { pence: 2_500 } }))).toBe(7_500);
    expect(monthly(term({ discount: { pence: 99_999 } }))).toBe(0);
    expect(monthly(term({ pence: 12_000, vat: 'inclusive', vatShare: 2_000 }))).toBe(10_000);
    expect(termValue(term({ vat: 'inclusive' }))).toEqual({ kind: 'unknown', gap: 'vat' });
  });

  it('counts a package with one price once, and none of the services in it', () => {
    const pack = { id: 'gold', name: 'Gold', priced: true };
    const whole = () => term({ pence: 40_000, pack: { ...pack, whole: true } });
    const part = term({ pence: 30_000, pack: { ...pack, whole: false } });
    expect(monthly(whole(), whole(), part, term({ pence: 5_000 }))).toBe(45_000);
    // A package without a price of its own is only a name for its services.
    const loose = { ...pack, priced: false, whole: false };
    expect(monthly(term({ pack: loose }), term({ pack: loose }))).toBe(20_000);
  });

  it('counts only what is in force', () => {
    expect(monthly(term({ state: 'proposed' }), term({ state: 'paused' }))).toBeUndefined();
    expect(termsIn([term({ from: '2027-01-01' })], '2026-12')).toHaveLength(0);
    expect(termsIn([term({ to: '2026-12-05' })], '2026-12')).toHaveLength(1);
    expect(termsIn([term({ to: '2026-11-30' })], '2026-12')).toHaveLength(0);
  });

  it('gives each service its part, adding up to no more than the fee', () => {
    const v = agreedValue(
      [
        term({ service: 'payroll', frequency: 'annual', pence: 100 }),
        term({ service: 'tax', frequency: 'annual', pence: 100 }),
        term({ service: null, frequency: 'annual', pence: 100 }),
      ],
      '2026-12',
    );
    const total = v.parts.reduce((s, p) => s + ('pence' in p ? p.pence : 0), 0);
    expect(total).toBeLessThanOrEqual(v.contracted?.monthlyPence ?? 0);
    expect(v.parts.map((p) => p.service)).toEqual(['payroll', 'tax']);
  });
});

describe('changes over time', () => {
  const price = (from: string, pence: number) =>
    term({ name: 'Accounts', dated: true, from, pence });

  it('uses the latest price to have started, for each service', () => {
    const terms = [price('2026-04-01', 10_000), price('2026-11-15', 12_000)];
    expect(agreedValue(terms, '2026-10').contracted?.monthlyPence).toBe(10_000);
    expect(agreedValue(terms, '2026-11').contracted?.monthlyPence).toBe(12_000);
    expect(changeMonths(terms, '2026-12')).toEqual(['2026-04', '2026-11', '2026-12']);
  });

  it('says nothing about months before a price that is only known today', () => {
    const terms = [term({ from: '2024-01-01' }), term({ from: '2027-02-01', to: '2027-12-31' })];
    expect(changeMonths(terms, '2026-12')).toEqual(['2026-12', '2027-02', '2028-01']);
  });
});
