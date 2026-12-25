import { agreedValue } from '@mirror/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SodiumError, sodiumReader } from '../net/sodium.ts';
import { readSodium, sodiumPractices, sodiumTerms } from './sodium.ts';

// Answers in the form Sodium's published API description gives, with made-up clients. Nothing here
// was recorded from a real account.
const service = (change: object = {}) => ({
  code: 's1',
  billableService: { code: 'payroll', name: 'Payroll' },
  billingFrequency: 'Monthly',
  price: 50,
  overridePricing: false,
  effectivePrice: 50,
  effectivePeriodAmount: 50,
  pricingBasis: 'Fixed',
  unitQuantity: null,
  quantityVariesPerPeriod: true,
  startDate: '2026-01-01T00:00:00',
  endDate: null,
  status: 'Active',
  servicePackage: null,
  servicePackageUsePackagePricing: null,
  servicePackagePrice: null,
  setupFee: null,
  ...change,
});
const value = (services: object[]) => agreedValue(sodiumTerms(services).terms, '2026-12');

describe('what a client pays', () => {
  it('adds up services charged at different times, with prices set for the client', () => {
    const v = value([
      service({ effectivePrice: 60, overridePricing: true }),
      service({ code: 's2', billingFrequency: 'Annual', effectivePrice: 1200 }),
      service({ code: 's3', billingFrequency: 'Quarterly', effectivePrice: 150 }),
      service({ code: 's4', billingFrequency: 'OneOff', effectivePrice: 300 }),
    ]);
    expect(v.contracted).toEqual({ monthlyPence: 21_000, annualPence: 252_000 });
    expect(v.oneOffPence).toBe(30_000);
  });
  it('keeps what depends on a quantity apart, and does not make one up', () => {
    const v = value([
      service({ pricingBasis: 'PerUnit', effectivePrice: 5, unitQuantity: 12 }),
      service({
        code: 's2',
        pricingBasis: 'PerHour',
        effectivePrice: 90,
        effectivePeriodAmount: 0,
      }),
      service({
        code: 's3',
        pricingBasis: 'PerUnit',
        effectivePrice: 5,
        unitQuantity: 4,
        quantityVariesPerPeriod: false,
      }),
    ]);
    expect(v.contracted?.monthlyPence).toBe(2_000);
    expect(v.expected?.monthlyPence).toBe(6_000);
    expect(v.unknown).toEqual([{ id: 's2', name: 'Payroll', gap: 'quantity' }]);
  });
  it('takes a price of nothing as a fee only when it was set for the client', () => {
    expect(value([service({ price: 0, effectivePrice: 0 })]).unknown).toHaveLength(1);
    expect(
      value([service({ price: 0, effectivePrice: 0, overridePricing: true })]).contracted,
    ).toEqual({ monthlyPence: 0, annualPence: 0 });
  });
  it('does not take a package with no price for a free one', () => {
    const inPack = service({
      servicePackage: { code: 'gold', name: 'Gold' },
      servicePackageUsePackagePricing: true,
      servicePackagePrice: 0,
      servicePackageBillingFrequency: 'Monthly',
    });
    expect(value([inPack])).toMatchObject({
      contracted: null,
      unknown: [{ name: 'Gold', gap: 'price' }],
    });
  });
  it('follows a service that another took the place of, and asks about two at once', () => {
    const old = { endDate: '2026-12-14T00:00:00' };
    const next = { code: 's2', effectivePrice: 60, startDate: '2026-12-15T00:00:00' };
    const { terms, doubts } = sodiumTerms([service(old), service(next)], '2026-12-20');
    expect(doubts).toEqual([]);
    const pays = (m: string) => agreedValue(terms, m).contracted?.monthlyPence;
    expect([pays('2026-11'), pays('2026-12'), pays('2027-01')]).toEqual([5_000, 6_000, 6_000]);
    const why = (...all: object[]) => sodiumTerms(all, '2026-12-20').doubts.map((d) => d.why);
    expect(why(service(), service({ code: 's2', effectivePrice: 60 }))).toEqual(['service-twice']);
    expect(why(service(), service({ code: 's2' }))).toEqual(['service-both']);
    // One that ended long ago, and a different service, are nothing to ask about.
    expect(why(service({ endDate: '2026-03-31' }), service({ code: 's2' }))).toEqual([]);
    expect(
      why(service(), service({ code: 's2', billableService: { code: 'vat', name: 'VAT' } })),
    ).toEqual([]);
  });
  it('counts a package with one price once', () => {
    const pack = {
      servicePackage: { code: 'gold', name: 'Gold' },
      servicePackageUsePackagePricing: true,
      servicePackagePrice: 300,
      servicePackageBillingFrequency: 'Monthly',
    };
    const both = [service(pack), service({ ...pack, code: 's2', effectivePrice: 100 })];
    expect(value(both).contracted?.monthlyPence).toBe(30_000);
    expect(
      value(both.map((s) => ({ ...s, servicePackageUsePackagePricing: false }))).contracted
        ?.monthlyPence,
    ).toBe(15_000);
    expect(
      sodiumTerms([both[0] as object, { ...both[1], servicePackagePrice: 250 }]).doubts,
    ).toEqual([{ why: 'service-twice', service: 'Gold' }]);
  });
  it('leaves an answer it does not understand as not known', () => {
    expect(value([service({ pricingBasis: 'PerMoon' })]).unknown).toHaveLength(1);
    expect(value([service({ billingFrequency: 'Fortnightly' })]).unknown).toHaveLength(1);
    expect(value([service({ billingFrequency: 'constructor' })]).unknown).toHaveLength(1);
    expect(sodiumTerms([null, 4, {}]).terms).toEqual([]);
  });
  it('follows services that start or end', () => {
    const { terms } = sodiumTerms([
      service({ endDate: '2027-01-31T00:00:00' }),
      service({ code: 's2', startDate: '2027-03-01T00:00:00', effectivePrice: 70 }),
    ]);
    const monthly = (m: string) => agreedValue(terms, m).contracted?.monthlyPence ?? null;
    expect(['2026-12', '2027-02', '2027-03'].map(monthly)).toEqual([5_000, null, 7_000]);
  });
});

const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

/** A stand-in for Sodium with `count` clients, each with one service. */
function stand(count: number, answer: (url: URL, n: number) => Response | null = () => null) {
  const calls: { url: URL; init: RequestInit }[] = [];
  let open = 0;
  let most = 0;
  vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
    const url = new URL(address);
    calls.push({ url, init });
    most = Math.max(most, ++open);
    await Promise.resolve();
    open--;
    const own = answer(url, calls.length);
    if (own) return own;
    const offset = Number(url.searchParams.get('offset'));
    if (url.pathname === '/tenants') return json([{ code: 'acme', name: 'Acme' }]);
    if (url.pathname.endsWith('/clients')) {
      const data = Array.from({ length: Math.min(50, count - offset) }, (_, i) => ({
        code: `c${offset + i}`,
        name: `Client ${offset + i}`,
        type: 'PrivateLimitedCompany',
        email: 'private@example.com',
      }));
      return json({ data, hasMore: offset + 50 < count });
    }
    if (url.pathname.endsWith('/businessdetails'))
      return json({
        company: { number: '1234567', authenticationCode: 'SECRET' },
        utr: '1111111111',
      });
    return json({ data: [service({ notes: 'private note' })], hasMore: false });
  });
  return { calls, most: () => most };
}
/** A clock that only waiting moves. */
const clock = () => {
  let t = 0;
  const wait = async (ms: number) => {
    t += ms;
  };
  return { now: () => t, wait, at: () => t };
};
afterEach(() => vi.unstubAllGlobals());
const acme = { id: 'acme', name: 'Acme' };

describe('reading from Sodium', () => {
  it('reads every page, only ever asks to read, and keeps nothing it does not need', async () => {
    const s = stand(120);
    const c = clock();
    const reader = sodiumReader('the-key', c);
    expect(await sodiumPractices(reader)).toEqual([acme]);
    const found = await readSodium(reader, acme, { companies: true });
    expect(found).toMatchObject({ source: 'sodium', complete: true, issues: [] });
    expect(found.clients).toHaveLength(120);
    expect(found.clients[0]).toMatchObject({
      key: 'id:c0',
      name: 'Client 0',
      type: 'Private Limited Company',
      company: '01234567',
    });
    expect(JSON.stringify(found)).not.toMatch(/SECRET|1111111111|private|the-key/);
    for (const { url, init } of s.calls) {
      expect(init).toMatchObject({ method: 'GET', redirect: 'error', credentials: 'omit' });
      expect(init.body).toBeUndefined();
      expect(url.origin).toBe('https://api.sodiumhq.com');
      expect(url.href).not.toContain('the-key');
    }
  });
  it('stays inside the limits for a practice of 600', async () => {
    const s = stand(600);
    const c = clock();
    await readSodium(sodiumReader('k', c), acme);
    // 13 pages of each list, with one client in common between each two pages, and 600 clients.
    expect(s.calls.length).toBe(626);
    expect(s.most()).toBeLessThanOrEqual(6);
    // 180 a minute at most, so it takes a little over three minutes.
    expect(c.at()).toBeGreaterThanOrEqual(180_000);
    expect(c.at()).toBeLessThan(250_000);
  });
  it('waits when it is told to, and gives up when told to wait too long', async () => {
    const c = clock();
    stand(1, (_, n) => (n === 1 ? json({}, 429, { 'Retry-After': '7' }) : null));
    await sodiumReader('k', c).practices();
    expect(c.at()).toBeGreaterThanOrEqual(7_000);
    stand(1, () => json({}, 429, { 'Retry-After': '600' }));
    await expect(sodiumReader('k', clock()).practices()).rejects.toMatchObject({ fault: 'busy' });
  });
  it.each([
    [401, 'key'],
    [403, 'permission'],
    [404, 'changed'],
    [503, 'offline'],
  ])('says what a %i means', async (status, fault) => {
    stand(1, () => json({}, status));
    await expect(sodiumReader('k', clock()).practices()).rejects.toMatchObject({ fault });
  });
  it('asks for nothing more once the key is refused', async () => {
    const s = stand(300, (url) => (url.pathname.includes('/services/') ? json({}, 403) : null));
    await expect(readSodium(sodiumReader('k', clock()), acme)).rejects.toMatchObject({
      fault: 'permission',
    });
    expect(s.calls.length).toBeLessThan(25);
  });
  it('asks for nothing more once it is told to wait too long', async () => {
    const s = stand(600, (url) =>
      url.pathname.includes('/services/') ? json({}, 429, { 'Retry-After': '600' }) : null,
    );
    await expect(readSodium(sodiumReader('k', clock()), acme)).rejects.toMatchObject({
      fault: 'busy',
    });
    const asked = s.calls.length;
    await new Promise((done) => setTimeout(done, 20));
    expect(s.calls.length).toBe(asked);
    expect(asked).toBeLessThan(40);
  });
  /** A list of 120 from which `when` takes one away as it is read. */
  const moving = (when: (n: number) => boolean, size = 50) => {
    let n = 0;
    let codes = Array.from({ length: 120 }, (_, i) => `c${i}`);
    return stand(0, (url) => {
      if (!url.pathname.endsWith('/clients') || url.searchParams.has('serviceStatus')) {
        if (url.pathname.endsWith('/clients')) return json({ data: [], hasMore: false });
        return null;
      }
      if (when(++n)) codes = codes.slice(1);
      const offset = Number(url.searchParams.get('offset'));
      const data = codes.slice(offset, offset + size).map((code) => ({ code, name: code }));
      return json({ data, hasMore: offset + data.length < codes.length });
    });
  };
  it('ends when the connection is lost, rather than trying every client', async () => {
    let asked = 0;
    const s = stand(600, () => {
      if (++asked > 60) throw new TypeError('Failed to fetch');
      return null;
    });
    await expect(
      readSodium(sodiumReader('k', clock()), acme, { companies: true }),
    ).rejects.toMatchObject({ fault: 'offline' });
    expect(s.calls.length).toBeLessThan(120);
  });
  it('comes through a short loss of the connection with nothing missing', async () => {
    const c = clock();
    stand(60, () => {
      if (c.now() === 0 && ++n > 40) down = true;
      if (down && c.now() < 3_000) throw new TypeError('Failed to fetch');
      return null;
    });
    let n = 0;
    let down = false;
    const found = await readSodium(sodiumReader('k', c), acme);
    expect(found.clients).toHaveLength(60);
    expect(found).toMatchObject({ complete: true, issues: [] });
  });
  it('answers Stop while it waits to try again', async () => {
    const control = new AbortController();
    const { now, wait } = clock();
    stand(0, () => {
      throw new TypeError('Failed to fetch');
    });
    let waited = 0;
    const reader = sodiumReader('k', {
      now,
      signal: control.signal,
      wait: async (ms) => {
        waited += ms;
        if (waited >= 3_000) control.abort();
        await wait(ms);
      },
    });
    await expect(reader.practices()).rejects.toMatchObject({ fault: 'stopped' });
    expect(waited).toBeLessThan(3_500);
  });
  it('has read everything a client pays even without its company number', async () => {
    stand(3, (url) => (url.pathname.endsWith('/businessdetails') ? json({}, 404) : null));
    const found = await readSodium(sodiumReader('k', clock()), acme, { companies: true });
    expect(found.complete).toBe(true);
    expect(found.issues).toMatchObject([{ kind: 'no-number', where: { length: 3 } }]);
  });
  it('gives up on company numbers, and not on the clients, when only those fail', async () => {
    for (const n of [20, 100, 300]) {
      const c = clock();
      const s = stand(n, (url) =>
        url.pathname.endsWith('/businessdetails') ? json({}, 500) : null,
      );
      const found = await readSodium(sodiumReader('k', c), acme, { companies: true });
      expect(found.clients).toHaveLength(n);
      expect(found.complete).toBe(true);
      expect(found.clients.every((x) => x.companyUnread)).toBe(true);
      expect(found.issues).toMatchObject([{ kind: 'no-number', where: { length: n } }]);
      // Not four tries for each of them.
      const asked = s.calls.filter((x) => x.url.pathname.endsWith('/businessdetails'));
      expect(asked.length).toBeLessThan(30);
    }
  });
  it('reads a list again when it moves, so that no client is lost', async () => {
    moving((n) => n === 2);
    const found = await readSodium(sodiumReader('k', clock()), acme);
    expect(found.clients.some((c) => c.name === 'c50')).toBe(true);
    expect(found).toMatchObject({ complete: true, issues: [] });
  });
  it('says so when a list will not hold still, and is then not complete', async () => {
    moving((n) => n % 2 === 0);
    const found = await readSodium(sodiumReader('k', clock()), acme);
    expect(found.complete).toBe(false);
    expect(found.issues.map((i) => i.kind)).toEqual(['list-moved']);
  });
  it('reads all of a list that comes in smaller pages than it asked for', async () => {
    moving(() => false, 7);
    const found = await readSodium(sodiumReader('k', clock()), acme);
    expect(found.clients).toHaveLength(120);
    expect(found.complete).toBe(true);
  });
  it('keeps the rest when one client cannot be read, and says which', async () => {
    stand(3, (url) => (url.pathname.includes('/c1/') ? json({}, 500) : null));
    const found = await readSodium(sodiumReader('k', clock()), acme);
    expect(found.complete).toBe(false);
    expect(found.issues).toEqual([{ kind: 'not-read', where: ['Client 1'] }]);
    expect(found.clients.map((c) => c.doubts)).toEqual([[], [{ why: 'not-read' }], []]);
  });
  it('stops when asked', async () => {
    stand(300);
    const stop = new AbortController();
    const reading = readSodium(sodiumReader('k', { ...clock(), signal: stop.signal }), acme, {
      onProgress: ({ done }) => done === 5 && stop.abort(),
    });
    await expect(reading).rejects.toMatchObject({ fault: 'stopped' });
  });
  it('never leaves the addresses it is allowed', async () => {
    const s = stand(1);
    const reader = sodiumReader('k', clock());
    await reader.services('../admin', 'a/b?x=1');
    expect(s.calls[0]?.url.pathname).toBe(
      '/tenants/..%2Fadmin/clients/a%2Fb%3Fx%3D1/services/clientbillableservice',
    );
    await expect(reader.services('..', 'a')).rejects.toBeInstanceOf(SodiumError);
  });
});
