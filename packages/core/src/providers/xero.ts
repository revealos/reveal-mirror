import type { WorkflowId } from '../types.ts';

/** The parts of a page address Mirror looks at. Nothing else is read from the address. */
export interface PageLocation {
  host: string;
  pathname: string;
  search: string;
  /** The part after `#`, for applications that route by it. Used to classify, never kept. */
  hash?: string;
}

export interface XeroPage {
  /** The organisation's short code, or null when the address does not carry it. */
  orgCode: string | null;
  workflow: WorkflowId;
}

/** Hosts that make up a Xero session. Account pages on my.xero.com are deliberately absent. */
export const XERO_HOSTS = ['go.xero.com', 'reporting.xero.com', 'payroll.xero.com'] as const;

/** Xero short codes start with "!" and contain letters, digits, "-" and further "!". */
const CODE = /^![A-Za-z0-9!-]{3,12}$/;

function codeOrNull(value: string | undefined | null): string | null {
  // Some addresses write "!" as %21. It is the same organisation.
  const code = value?.replaceAll('%21', '!');
  return code && CODE.test(code) ? code : null;
}

/**
 * Reads the organisation short code from a Xero page address, where present:
 * - go.xero.com/app/!code/… and go.xero.com/app/expenses/!code/…
 * - reporting.xero.com/!code/…
 * - payroll.xero.com/…?CID=!code
 *
 * Returns null for hosts that are not part of a Xero session.
 */
export function classifyXero(loc: PageLocation): XeroPage | null {
  const host = loc.host.toLowerCase();
  if (!(XERO_HOSTS as readonly string[]).includes(host)) return null;
  const segments = loc.pathname.split('/').filter(Boolean);

  let orgCode: string | null = null;
  if (host === 'go.xero.com' && segments[0]?.toLowerCase() === 'app') {
    orgCode = codeOrNull(segments[segments[1]?.toLowerCase() === 'expenses' ? 2 : 1]);
  } else if (host === 'reporting.xero.com') {
    orgCode = codeOrNull(segments[0]);
  } else if (host === 'payroll.xero.com') {
    orgCode = codeOrNull(queryValue(loc.search, 'CID'));
  }

  return { orgCode, workflow: xeroWorkflow(host, segments) };
}

/** One raw query value. */
function queryValue(search: string, name: string): string | null {
  for (const pair of search.replace(/^\?/, '').split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0 && pair.slice(0, eq) === name) return pair.slice(eq + 1);
  }
  return null;
}

/**
 * Reads the short code from the href of Xero's navigation links (`a[href*="/app/!"]`), which are
 * present on every Xero page, including legacy pages whose address carries no organisation.
 */
export function xeroCodeFromNavHref(href: string): string | null {
  const absolute = /^https:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(href);
  let path: string;
  if (absolute) {
    if ((absolute[1] ?? '').toLowerCase() !== 'go.xero.com') return null;
    path = absolute[2] ?? '/';
  } else if (href.startsWith('/') && !href.startsWith('//')) {
    path = href.split(/[?#]/)[0] ?? '';
  } else {
    return null;
  }
  const segments = path.split('/').filter(Boolean);
  return segments[0]?.toLowerCase() === 'app' ? codeOrNull(segments[1]) : null;
}

const RULES: readonly [RegExp, WorkflowId][] = [
  [/^(add-bank-account|financial-connect)/, 'settings'],
  [/^fixed-assets/, 'transactions'],
  [/^files$/, 'documents'],
  [/^(bankrec|bank-rec|bank-rules|reconcil)/, 'bank_reconciliation'],
  [
    /^(bank|banking|manage-bank-accounts|manual-transaction-upload|journal|generalledger|recoding)/,
    'transactions',
  ],
  [
    /^(accountsreceivable|receivable|sales|invoicing|invoices|quotes|payment-links|payment-services)/,
    'sales',
  ],
  [
    /^(accountspayable|payable|bills|purchase-orders|purchaseorders|expenses|payments)/,
    'purchases',
  ],
  [/^(vatuk|vat|mtd|tax|bas$)/, 'tax'],
  [/^(payroll|payrun|timesheets|leave|employees)/, 'payroll'],
  [/^(reports?|business-snapshot|cashflow|activity-summary|assurance-dashboard)/, 'reporting'],
  [/^(contacts?)/, 'contacts'],
  [/^(settings|organisation-details|setup)/, 'settings'],
];

function xeroWorkflow(host: string, segments: readonly string[]): WorkflowId {
  if (host === 'reporting.xero.com') return 'reporting';
  if (host === 'payroll.xero.com') return 'payroll';
  // Skip "app" and the short code so the first meaningful segment decides.
  const meaningful = segments.filter((s) => s.toLowerCase() !== 'app' && !/^(!|%21)/.test(s));
  const head = meaningful.slice(0, 2).map((s) => s.toLowerCase());
  // The older page for reconciling one bank account is under /Bank.
  if (head[0] === 'bank' && head[1] === 'bankrec.aspx') return 'bank_reconciliation';
  // Legacy paths such as /Accounts/Receivable/… put the area in the second segment.
  const candidates = head[0] === 'accounts' ? head.slice(1) : head.slice(0, 1);
  for (const segment of candidates) {
    for (const [pattern, workflow] of RULES) {
      if (pattern.test(segment)) return workflow;
    }
  }
  return 'other';
}
