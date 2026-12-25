import {
  APP_GROUPS,
  GROUPS_ALLOWED_TOGETHER,
  PROVIDERS,
  providerById,
  SMART_GROUPS,
  smartModeMayRead,
} from '@mirror/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import approved from '../../../scripts/approved-permissions.json';
import { appMatches } from './AppList.tsx';
import { allowedAt, dropSentaAccess, withSentaAccess } from './apps.ts';
import { SODIUM } from './clients/connectors.ts';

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
    // Those it measures, and the one it can read a client list from.
    const asked = [...PROVIDERS.flatMap((p) => p.origins), SODIUM.origin];
    expect(new Set(asked)).toEqual(new Set(approved.optional_host_permissions));
    for (const origin of asked) {
      // A wildcard covers one maker's subdomains, never a whole top-level domain.
      expect(origin, origin).toMatch(/^https:\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\*$/);
      if (origin.includes('*.')) expect(origin.split('.').length, origin).toBeGreaterThan(2);
    }
  });
});

describe('a Senta address allowed only to read a client list', () => {
  const OWN = 'https://example.senta.co/*';
  const APP = 'https://*.senta.co/*';
  const PAGE = 'https://example.senta.co/c/v/5f1a2b3c4d5e';
  let origins: Set<string>;
  let agree: boolean;
  beforeEach(() => {
    origins = new Set();
    agree = true;
    // As the browser answers: leave for every address under a name is leave for each of them.
    const has = (o: string) =>
      origins.has(o) || (/^https:\/\/[a-z0-9-]+\.senta\.co\//.test(o) && origins.has(APP));
    vi.stubGlobal('browser', {
      permissions: {
        contains: async (p: { origins: string[] }) => p.origins.every(has),
        getAll: async () => ({ origins: [...origins] }),
        request: async (p: { origins: string[] }) => {
          if (agree) for (const o of p.origins) if (!has(o)) origins.add(o);
          return agree;
        },
        remove: async (p: { origins: string[] }) => {
          for (const o of p.origins) origins.delete(o);
          return true;
        },
      },
    });
    let held = 0;
    vi.stubGlobal('navigator', {
      locks: {
        request: async (
          _name: string,
          options: { ifAvailable?: boolean },
          work: (lock: object | null) => Promise<unknown>,
        ) => {
          if (options.ifAvailable && held > 0) return work(null);
          held += 1;
          return work({}).finally(() => {
            held -= 1;
          });
        },
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is not leave to measure Senta, which is asked for by its own name', async () => {
    origins.add(OWN);
    expect(await allowedAt(PAGE)).toBe(false);
    origins.add(APP);
    expect(await allowedAt(PAGE)).toBe(true);
    origins.add('https://go.xero.com/*');
    expect(await allowedAt('https://go.xero.com/app')).toBe(true);
    expect(await allowedAt('https://qbo.intuit.com/app')).toBe(false);
  });

  it('is given up when the list is read, or could not be', async () => {
    let during = false;
    const read = async () => {
      during = origins.has(OWN);
    };
    expect(await withSentaAccess('example', read)).toBe(true);
    expect([during, origins.size]).toEqual([true, 0]);
    const failed = withSentaAccess('example', async () => {
      throw new Error('no answer');
    });
    await expect(failed).rejects.toThrow('no answer');
    expect(origins.size).toBe(0);
  });

  it('reads nothing when the person does not agree', async () => {
    agree = false;
    const read = vi.fn(async () => {});
    expect(await withSentaAccess('example', read)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('is given up later when a closed page left it, and not while a list is read', async () => {
    origins.add(OWN);
    await dropSentaAccess();
    expect(origins.size).toBe(0);
    await withSentaAccess('example', async () => {
      // As when agreeing starts the background.
      await dropSentaAccess();
      expect(origins.has(OWN)).toBe(true);
    });
    expect(origins.size).toBe(0);
  });

  it('leaves Senta allowed as an application', async () => {
    origins.add(APP).add(OWN);
    await dropSentaAccess();
    expect([...origins]).toEqual([APP]);
    await withSentaAccess('example', async () => {});
    expect([...origins]).toEqual([APP]);
  });
});
