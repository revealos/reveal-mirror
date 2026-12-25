import { describe, expect, it } from 'vitest';
import { type FamilyId, ledgerOf, PAGE_FAMILIES } from '../bench/contract.ts';
import { FAMILIES, familyOf } from './families.ts';
import { classifyPage } from './index.ts';
import { MAPPINGS, type MappingList, mappedTask, versionGiving } from './mappings.ts';

const at = (url: string) => {
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/.exec(url);
  return { host: m?.[1] ?? '', pathname: m?.[2] || '/', search: m?.[3] ?? '' };
};
const kind = (url: string) => {
  const page = classifyPage(at(url));
  return page && familyOf(page.provider, at(url));
};

const PAGES: [FamilyId, string][] = [
  ['xero_home', 'https://go.xero.com/app/!K7PQ!/homepage'],
  ['xero_files', 'https://go.xero.com/Docs/Folders'],
  ['xero_projects', 'https://go.xero.com/app/!K7PQ!/projects'],
  ['xero_projects', 'https://go.xero.com/app/!K7PQ!/projects/time-entries'],
  ['xero_products', 'https://go.xero.com/Accounts/Inventory'],
  ['quickbooks_home', 'https://qbo.intuit.com/app/homepage'],
  ['quickbooks_items', 'https://qbo.intuit.com/app/items'],
  ['quickbooks_projects', 'https://qbo.intuit.com/app/projects'],
  ['quickbooks_attachments', 'https://qbo.intuit.com/app/attachments'],
  ['sage_home', 'https://app.sbc.sage.com/home?bid=1'],
  ['sage_products', 'https://accounts-extra.sageone.com/advanced_uk/products_services'],
  ['freeagent_files', 'https://client-a.freeagent.com/files'],
  ['freeagent_projects', 'https://client-a.freeagent.com/projects/'],
  ['freeagent_timeslips', 'https://client-a.freeagent.com/timeslips'],
  ['freeagent_dividends', 'https://client-a.freeagent.com/my_money/12345/dividends'],
];

describe('kinds of page', () => {
  it.each(PAGES)('%s is %s, whose address gives no task', (family, url) => {
    expect(classifyPage(at(url))?.workflow).toBe('other');
    expect(kind(url)).toBe(family);
  });

  it('has a page above for every kind it recognises, and none for one nobody has seen', () => {
    const seen = new Set(PAGES.map(([family]) => family));
    for (const id of PAGE_FAMILIES)
      expect(seen.has(id), id).toBe(FAMILIES[id].seen !== 'unverified');
  });

  it.each([
    // Longer, shorter or merely similar.
    'https://go.xero.com/Docs/Folders/abc-123',
    'https://go.xero.com/Docs',
    'https://go.xero.com/app/!K7PQ!/homepage/x',
    'https://go.xero.com/app/homepage',
    'https://go.xero.com/app/!K7PQ!/projects/project/9cbbec73',
    'https://go.xero.com/app/!K7PQ!/workspace',
    'https://qbo.intuit.com/app/itemsx',
    'https://qbo.intuit.com/homepage',
    'https://app.sbc.sage.com/home/tasks',
    'https://accounts-extra.sageone.com/home',
    'https://client-a.freeagent.com/projects/42',
    'https://client-a.freeagent.com/my_money/name/dividends',
    'https://client-a.freeagent.com/overview',
  ])('leaves %s unnamed', (url) => {
    expect(kind(url)).toBeNull();
  });

  it('never takes one application’s page for another’s', () => {
    for (const [family, url] of PAGES)
      for (const provider of ['xero', 'quickbooks', 'sage', 'freeagent', 'dext'] as const)
        if (provider !== ledgerOf(family)) expect(familyOf(provider, at(url))).not.toBe(family);
  });
});

describe('mappings', () => {
  it('ships none, so nothing is active without a real validation', () => {
    expect(MAPPINGS).toEqual({ current: 1, sets: [{ version: 1, mappings: [] }] });
    for (const id of PAGE_FAMILIES) expect(mappedTask(id)).toBeNull();
    for (const { mappings } of MAPPINGS.sets)
      for (const m of mappings) expect(m.validation.pages).toBe('real');
  });

  it('goes back by changing one number', () => {
    const validation = { pages: 'made-up' as const, on: '2026-12-01', tried: 5, right: 5 };
    const list: MappingList = {
      current: 2,
      sets: [
        { version: 1, mappings: [] },
        { version: 2, mappings: [{ family: 'xero_files', task: 'purchases', validation }] },
      ],
    };
    expect(mappedTask('xero_files', list)).toBe('purchases');
    expect(mappedTask('xero_home', list)).toBeNull();
    expect(mappedTask('xero_files', { ...list, current: 1 })).toBeNull();
    // Time measured before a change still names the version that spoke.
    expect(versionGiving('xero_files', null, list)).toBe(1);
    expect(versionGiving('xero_files', 'purchases', { ...list, current: 1 })).toBe(2);
    expect(versionGiving('xero_files', 'sales', list)).toBeNull();
  });
});
