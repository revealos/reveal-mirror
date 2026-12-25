import { type FamilyId, type Ledger, ledgerOf, PAGE_FAMILIES } from '../bench/contract.ts';
import type { ProviderId } from '../types.ts';
import type { PageLocation } from './xero.ts';

/**
 * Kinds of page whose address gives no task. Each is recognised by its whole path, written out
 * here, and only its name is ever kept: a page that is none of them stays unnamed.
 */
interface Family {
  /** The kind of page in words, as in "Xero’s files pages". */
  name: string;
  /**
   * How its path is known. `test`: this repository's tests already had it. `demo`: it was seen on a
   * demo account of the application. `unverified`: nobody has seen it, so no page is ever
   * recognised as one, whatever `at` says.
   */
  seen: 'test' | 'demo' | 'unverified';
  /** `path` is in lower case, one part for each slash. */
  at(host: string, path: readonly string[]): boolean;
}

const is = (path: readonly string[], ...parts: string[]) => path.join('/') === parts.join('/');

/** A Xero page inside one organisation: /app/!code/… */
const inXero = (host: string, path: readonly string[], ...parts: string[]) =>
  host === 'go.xero.com' &&
  path[0] === 'app' &&
  (path[1] ?? '').startsWith('!') &&
  is(path.slice(2), ...parts);

export const FAMILIES: Readonly<Record<FamilyId, Family>> = {
  xero_home: { name: 'home', seen: 'test', at: (h, p) => inXero(h, p, 'homepage') },
  xero_files: {
    name: 'files',
    seen: 'demo',
    at: (h, p) => h === 'go.xero.com' && is(p, 'docs', 'folders'),
  },
  xero_projects: {
    name: 'projects',
    seen: 'demo',
    at: (h, p) => inXero(h, p, 'projects') || inXero(h, p, 'projects', 'time-entries'),
  },
  xero_products: {
    name: 'products and services',
    seen: 'demo',
    at: (h, p) => h === 'go.xero.com' && is(p, 'accounts', 'inventory'),
  },
  quickbooks_home: { name: 'home', seen: 'test', at: (_, p) => is(p, 'app', 'homepage') },
  quickbooks_items: {
    name: 'products and services',
    seen: 'demo',
    at: (_, p) => is(p, 'app', 'items'),
  },
  quickbooks_projects: { name: 'projects', seen: 'demo', at: (_, p) => is(p, 'app', 'projects') },
  quickbooks_attachments: {
    name: 'attachments',
    seen: 'demo',
    at: (_, p) => is(p, 'app', 'attachments'),
  },
  sage_home: {
    name: 'home',
    seen: 'demo',
    at: (h, p) => h === 'app.sbc.sage.com' && is(p, 'home'),
  },
  sage_products: {
    name: 'products and services',
    seen: 'demo',
    at: (h, p) => h === 'accounts-extra.sageone.com' && is(p, 'advanced_uk', 'products_services'),
  },
  freeagent_files: { name: 'files', seen: 'demo', at: (_, p) => is(p, 'files') },
  freeagent_projects: { name: 'projects', seen: 'test', at: (_, p) => is(p, 'projects') },
  freeagent_timeslips: { name: 'timeslips', seen: 'demo', at: (_, p) => is(p, 'timeslips') },
  freeagent_dividends: {
    name: 'dividends',
    seen: 'demo',
    // The number is the person's in FreeAgent. It is looked past, never kept.
    at: (_, p) => /^\d+$/.test(p[1] ?? '') && is(p, 'my_money', p[1] ?? '', 'dividends'),
  },
};

const BY_LEDGER = new Map<ProviderId, FamilyId[]>();
for (const id of PAGE_FAMILIES) {
  const ledger: Ledger = ledgerOf(id);
  BY_LEDGER.set(ledger, [...(BY_LEDGER.get(ledger) ?? []), id]);
}

/** The kind of page at an address `classifyPage` found no task for, or null when it is not known. */
export function familyOf(
  provider: ProviderId,
  loc: Pick<PageLocation, 'host' | 'pathname'>,
): FamilyId | null {
  const path = loc.pathname.toLowerCase().split('/').filter(Boolean);
  const host = loc.host.toLowerCase();
  return (
    BY_LEDGER.get(provider)?.find(
      (id) => FAMILIES[id].seen !== 'unverified' && FAMILIES[id].at(host, path),
    ) ?? null
  );
}
