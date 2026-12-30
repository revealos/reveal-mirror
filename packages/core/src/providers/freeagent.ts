import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface FreeAgentPage {
  /** The account's subdomain, which names one business, or null on shared FreeAgent pages. */
  orgCode: string | null;
  workflow: WorkflowId;
}

/** Each FreeAgent business has its own subdomain, including test accounts on the sandbox. */
const ACCOUNT_HOST = /^([a-z0-9][a-z0-9-]{1,62})\.(sandbox\.)?freeagent\.com$/;
/** FreeAgent's own subdomains, which belong to no business. */
const SHARED = new Set([
  'www',
  'api',
  'login',
  'signup',
  'support',
  'blog',
  'status',
  'help',
  'dev',
]);

/** The match pattern for the extension's permission: every FreeAgent account. */
export const FREEAGENT_ORIGINS = ['https://*.freeagent.com/*'] as const;

/** Ordered: the first pattern that matches the path decides. */
const RULES: readonly [RegExp, WorkflowId][] = [
  [/\/explain|\/bank_transactions\/.*unexplained|reconcil/, 'bank_reconciliation'],
  [/^\/tax\/paye|\/payroll|\/salary\b|\/payslips/, 'payroll'],
  [/^\/tax\b|^\/company\/tax_timeline|\/vat_returns|\/self_assessment/, 'tax'],
  [
    /\/journal_sets|\/find_and_fix|^\/bank_accounts|\/bank_transactions|\/opening_balances|^\/accounting_categories/,
    'transactions',
  ],
  [/^\/accounting\/final_accounts/, 'filing'],
  [/^\/banking\/cashflow|^\/accounting\b|^\/reports?\b|^\/insights/, 'reporting'],
  [/^\/invoices|^\/estimates|^\/credit_notes|^\/sales/, 'sales'],
  [/^\/bills|\/expenses|^\/smart_capture|^\/purchases/, 'purchases'],
  [/^\/contacts/, 'contacts'],
  [
    /^\/settings|^\/addons_and_connections|^\/users\/?$|^\/company\/users|^\/subscription/,
    'settings',
  ],
];

/** Classifies a FreeAgent page; the business is the account's subdomain. */
export function classifyFreeAgent(loc: PageLocation): FreeAgentPage | null {
  const host = loc.host.toLowerCase();
  const m = ACCOUNT_HOST.exec(host);
  if (!m) return null;
  const sub = m[1] as string;
  // The accountant's own list of clients, whichever address it is opened on, is no one client.
  if (/^\/practice_dashboard(\/|$)/i.test(loc.pathname))
    return { orgCode: null, workflow: 'practice' };
  if (SHARED.has(sub)) return null;
  const path = loc.pathname.toLowerCase();
  let workflow: WorkflowId = 'other';
  for (const [pattern, task] of RULES) {
    if (pattern.test(path)) {
      workflow = task;
      break;
    }
  }
  return { orgCode: m[2] ? `sandbox:${sub}` : sub, workflow };
}
