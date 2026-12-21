import { APP_GROUPS, PROVIDERS, providerById, smartModeMayRead } from '@mirror/core';
import { describe, expect, it } from 'vitest';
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

  it('keeps smart mode to accounting work, away from email, files, banks and government', () => {
    expect(smartModeMayRead(named('xero'))).toBe(true);
    expect(smartModeMayRead(named('briefcase'))).toBe(true);
    expect(smartModeMayRead(named('companies_house'))).toBe(false);
  });
});
