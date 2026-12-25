import { describe, expect, it } from 'vitest';
import { companyNumber, type Identity, likeness, matchClients, nameKey } from './identity.ts';

const who = (key: string, names: string | string[], more: Partial<Identity> = {}): Identity => ({
  key,
  names: [names].flat(),
  company: null,
  ids: [],
  ...more,
});
const match = (f: Identity[], k: Identity[], said?: Map<string, string | null>) =>
  Object.fromEntries(matchClients(f, k, said));

describe('names and numbers', () => {
  it('compares names without case, accents, punctuation or company suffix', () => {
    for (const n of ["O'Brien & Sons Ltd", 'OBRIEN AND SONS LIMITED', 'O’Brien and Sons.'])
      expect(nameKey(n)).toBe('obrien and sons');
    expect(nameKey('Café Zoë')).toBe('cafe zoe');
    expect(nameKey('The Old Mill Ltd')).toBe('old mill');
    expect(nameKey('The Barn')).toBe('the barn');
  });

  it('puts back the zeros a spreadsheet drops from a company number', () => {
    expect(companyNumber('1234567')).toBe('01234567');
    expect(companyNumber('sc 123456')).toBe('SC123456');
    expect(companyNumber('12345')).toBeNull();
    expect(companyNumber('n/a')).toBeNull();
    expect(companyNumber(null)).toBeNull();
  });

  it('scores likeness', () => {
    expect(likeness('Harbour Bakery', 'Harbor Bakery Ltd')).toBeGreaterThan(0.85);
    expect(likeness('Harbour Bakery', 'Kiln & Co')).toBeLessThan(0.2);
  });
});

describe('matching clients', () => {
  it('trusts an identifier or a company number over a name', () => {
    const known = [who('a', 'Old Name', { company: '01234567' }), who('b', 'New Name')];
    expect(match([who('f', 'New Name', { company: '01234567' })], known).f).toEqual({
      kind: 'matched',
      key: 'a',
      basis: 'company',
    });
    expect(match([who('f', 'x', { ids: ['i'] })], [who('c', 'y', { ids: ['i'] })]).f).toMatchObject(
      { key: 'c', basis: 'id' },
    );
  });

  it('matches one name to one client, by its trading name too', () => {
    expect(
      match([who('f', ['JB Holdings Ltd', 'Harbour Bakery'])], [who('a', 'harbour bakery')]).f,
    ).toMatchObject({ kind: 'matched', key: 'a', basis: 'name' });
  });

  it('asks when a name is on either side more than once', () => {
    const smith = [who('a', 'J Smith'), who('b', 'J. Smith')];
    expect(match([who('f', 'J Smith')], smith).f).toEqual({
      kind: 'unsure',
      keys: ['a', 'b'],
      why: 'same-name',
    });
    const both = match([who('f', 'J Smith'), who('g', 'J Smith')], [who('a', 'J Smith')]);
    expect(both.f?.kind).toBe('unsure');
    expect(both.g?.kind).toBe('unsure');
  });

  it('never joins two companies with different numbers', () => {
    const known = [who('a', 'Apex Ltd', { company: '01111111' })];
    expect(match([who('f', 'Apex Ltd', { company: '02222222' })], known).f).toEqual({
      kind: 'none',
    });
  });

  it('only offers a similar name', () => {
    expect(match([who('f', 'Harbor Bakery')], [who('a', 'Harbour Bakery Ltd')]).f).toEqual({
      kind: 'unsure',
      keys: ['a'],
      why: 'similar',
    });
  });

  it('asks when two found clients reach the same one by different routes', () => {
    const known = [who('a', 'Kiln', { company: '01234567' })];
    const out = match([who('f', 'Kiln'), who('g', 'Other', { company: '01234567' })], known);
    expect(out.f?.kind).toBe('unsure');
    expect(out.g?.kind).toBe('unsure');
  });

  it('keeps what the person said, including no', () => {
    const known = [who('a', 'Kiln'), who('b', 'Forge')];
    const said = new Map([
      ['f', 'b'],
      ['g', null],
    ]);
    const out = match([who('f', 'Kiln'), who('g', 'Forge')], known, said);
    expect(out.f).toEqual({ kind: 'matched', key: 'b', basis: 'confirmed' });
    expect(out.g).toEqual({ kind: 'none' });
  });

  it('is quick for a practice of a thousand clients', () => {
    const many = Array.from({ length: 1000 }, (_, i) => who(`k${i}`, `Client ${i * 7919} Trading`));
    const start = Date.now();
    const out = matchClients(
      many.map((k) => ({ ...k, key: `f${k.key}` })),
      many,
    );
    expect([...out.values()].every((m) => m.kind === 'matched')).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
