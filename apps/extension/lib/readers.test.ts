import { providerById } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import approved from '../../../scripts/approved-permissions.json';
import { answerClock, mustStop, READERS } from './readers.ts';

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

describe('since when a page has been for a business', () => {
  const opened = performance.timeOrigin;

  it('is when the page arrived, for the first business it shows', () => {
    const clock = answerClock(() => 5_000);
    expect(clock.since(null)).toBe(opened);
    expect(clock.since('A')).toBe(opened);
    expect(clock.since(null)).toBe(opened);
    expect(clock.since('A')).toBe(opened);
  });

  it('is when it was seen, for another business later in the same page', () => {
    let now = 5_000;
    const clock = answerClock(() => now);
    clock.since('A');
    clock.since(null);
    expect(clock.since('B')).toBe(5_000);
    now = 9_000;
    expect(clock.since('B')).toBe(5_000);
    expect(clock.since('A')).toBe(9_000);
  });

  it('is when it was shown again, for a page brought back', () => {
    const clock = answerClock(() => 7_000);
    clock.since('A');
    clock.shownAgain();
    expect(clock.since('A')).toBe(7_000);
  });
});
