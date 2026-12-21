import { providerById } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import approved from '../../../scripts/approved-permissions.json';
import { mustStop, READERS } from './readers.ts';

describe('page readers', () => {
  it('run only on sites of their own application that the browser asks about', () => {
    for (const { id, file, sites } of READERS) {
      expect(sites.length, id).toBeGreaterThan(0);
      expect(file).toBe(`/content-scripts/${id}.js`);
      for (const site of sites) {
        expect(providerById(id)?.origins, site).toContain(site);
        expect(approved.optional_host_permissions, site).toContain(site);
      }
    }
  });

  it('stop on a site that is no longer allowed, and only then', () => {
    const allowed = { type: 'allowed-sites', sites: ['https://go.xero.com/*'] };
    expect(mustStop(allowed, 'go.xero.com')).toBe(false);
    expect(mustStop(allowed, 'qbo.intuit.com')).toBe(true);
    expect(mustStop({ type: 'allowed-sites', sites: [] }, 'go.xero.com')).toBe(true);
    expect(mustStop({ type: 'report-org' }, 'go.xero.com')).toBe(false);
    expect(mustStop(null, 'go.xero.com')).toBe(false);
  });
});
