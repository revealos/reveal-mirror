import {
  APP_GROUPS,
  GROUPS_ALLOWED_TOGETHER,
  PROVIDERS,
  providerById,
  SMART_GROUPS,
  smartModeMayRead,
} from '@mirror/core';
import { describe, expect, it } from 'vitest';
import approved from '../../../scripts/approved-permissions.json';
import { appMatches } from './AppList.tsx';

const named = (id: string) => {
  const p = providerById(id as never);
  if (!p) throw new Error(id);
  return p;
};

describe('the application list', () => {
  it('offers every application once, grouped by kind in the order of the groups', () => {
    const ids = PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const order = PROVIDERS.map((p) => APP_GROUPS.indexOf(p.group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);
  });

  it('finds an application by any word of its name or another name for it', () => {
    expect(appMatches(named('xpm'), 'practice')).toBe(true);
    expect(appMatches(named('xpm'), 'XPM')).toBe(true);
    expect(appMatches(named('iris_elements'), 'taxfiler')).toBe(true);
    expect(appMatches(named('sage'), 'sage payroll')).toBe(true);
    expect(appMatches(named('dext'), 'xero')).toBe(false);
    expect(appMatches(named('dext'), '  ')).toBe(true);
  });

  it('never lets smart mode read, or a whole kind allow, pages about people and money', () => {
    for (const group of [
      'communication',
      'files',
      'portals',
      'payments',
      'government',
      'compliance',
    ] as const) {
      expect(SMART_GROUPS.has(group), group).toBe(false);
      expect(GROUPS_ALLOWED_TOGETHER.has(group), group).toBe(false);
      for (const p of PROVIDERS.filter((p) => p.group === group)) {
        expect(smartModeMayRead(p), p.id).toBe(false);
      }
    }
  });

  it('keeps smart mode to accounting work, away from email, files, payments and government', () => {
    expect(smartModeMayRead(named('xero'))).toBe(true);
    expect(smartModeMayRead(named('briefcase'))).toBe(true);
    expect(smartModeMayRead(named('companies_house'))).toBe(false);
    for (const id of ['gmail', 'microsoft_365', 'stripe', 'hmrc', 'thirdfort', 'shopify']) {
      expect(smartModeMayRead(named(id)), id).toBe(false);
    }
  });
});

describe('the sites Mirror may ask for', () => {
  it('are exactly the reviewed ones, each a named site', () => {
    const asked = PROVIDERS.flatMap((p) => p.origins);
    expect(new Set(asked)).toEqual(new Set(approved.optional_host_permissions));
    for (const origin of asked) {
      // A wildcard covers one maker's subdomains, never a whole top-level domain.
      expect(origin, origin).toMatch(/^https:\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\*$/);
      if (origin.includes('*.')) expect(origin.split('.').length, origin).toBeGreaterThan(2);
    }
  });
});
