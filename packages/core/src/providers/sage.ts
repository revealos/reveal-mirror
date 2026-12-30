import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface SagePage {
  /** The business id from the address (`bid`), or null when the address does not carry it. */
  orgCode: string | null;
  workflow: WorkflowId;
}

/**
 * Hosts that make up a Sage Accounting session in the UK: the home and tax pages, the accounts
 * themselves and payroll. Sage never shows the business name on screen, so the business is
 * identified by the `bid` in the address.
 */
export const SAGE_HOSTS = [
  'app.sbc.sage.com',
  'accounts.sageone.com',
  'accounts-extra.sageone.com',
  'payroll.sageone.com',
] as const;

/** Sage business ids are UUIDs. */
const BID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One raw query value, or null. Ids never need decoding, so anything encoded is rejected. */
function queryValue(search: string, name: string): string | null {
  for (const pair of search.replace(/^\?/, '').split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0 && pair.slice(0, eq) === name) return pair.slice(eq + 1);
  }
  return null;
}

/** A business id if the value is one, otherwise null. */
export function sageBusinessId(value: string | null | undefined): string | null {
  return value && BID.test(value) ? value.toLowerCase() : null;
}

/** Reads the business id from a link address on a Sage page, which carries `bid=` when present. */
export function sageBusinessIdFromHref(href: string): string | null {
  const query = href.split('#')[0]?.split('?')[1];
  return query ? sageBusinessId(queryValue(query, 'bid')) : null;
}

/**
 * The business a Sage page is for, from its links: the id more of them carry than any other. A
 * page that lists several businesses, such as a switcher, links each of those once, while the open
 * business is linked from every menu. If two ids tie for the most, the business is left unknown.
 */
export function sageBusinessIdFromHrefs(hrefs: Iterable<string>): string | null {
  const counts = new Map<string, number>();
  for (const href of hrefs) {
    const id = sageBusinessIdFromHref(href);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first) return null;
  return second && second[1] === first[1] ? null : first[0];
}

/** Ordered: the first pattern that matches the path decides. */
const RULES: readonly [RegExp, WorkflowId][] = [
  [/reconcil|\/banking\/bank_accounts\/\d+/, 'bank_reconciliation'],
  // Before sales and purchases: reports such as the sales day book are reporting.
  [/\/reports?\b|\/dashboards?\b|\/business_insights/, 'reporting'],
  [
    /\/banking|\/accounts\/transactions|\/bank_|\/journals?\b|\/opening_balances|\/chart_of_accounts|\/ledger/,
    'transactions',
  ],
  [/\/payments\/income|^\/accounts\/invoicing\/|\/sales_|\/customer|\/quotes|\/estimates/, 'sales'],
  [/\/payments\/expense|\/purchase_|\/supplier|\/expenses?\b/, 'purchases'],
  [/\/tax\b|\/partnership-tax|\/vat|\/mtd|\/tax_returns/, 'tax'],
  [/\/payroll|\/employees/, 'payroll'],
  [/^\/client-management/, 'practice'],
  [/\/contacts/, 'contacts'],
  [/\/settings|\/apps\b|\/subscription|\/users\b/, 'settings'],
];

/** Classifies a Sage Accounting page from its address. */
export function classifySage(loc: PageLocation): SagePage | null {
  const host = loc.host.toLowerCase();
  if (!(SAGE_HOSTS as readonly string[]).includes(host)) return null;
  const orgCode = sageBusinessId(queryValue(loc.search, 'bid'));
  if (host === 'payroll.sageone.com') return { orgCode, workflow: 'payroll' };
  const path = `${loc.pathname.toLowerCase().replace(/(?<!\/)\/+$/, '')}/`;
  let workflow: WorkflowId = 'other';
  for (const [pattern, task] of RULES) {
    if (pattern.test(path)) {
      workflow = task;
      break;
    }
  }
  return { orgCode, workflow };
}
