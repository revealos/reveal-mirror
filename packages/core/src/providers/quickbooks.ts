import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface QuickBooksPage {
  /** QuickBooks addresses never say which company is open; the page is read for that. */
  orgCode: null;
  workflow: WorkflowId;
}

/** Hosts that make up a QuickBooks Online session. */
export const QUICKBOOKS_HOSTS = ['qbo.intuit.com', 'app.qbo.intuit.com'] as const;

const RULES: readonly [RegExp, WorkflowId][] = [
  [/^(reconcile|banking|bankfeeds|rules)$/, 'bank_reconciliation'],
  [/^(chartofaccounts|journal|register|deposit|transfer|recurring)$/, 'transactions'],
  [
    /^(invoices?|sales|estimates?|salesreceipt|receivepayment|creditmemo|refundreceipt|delayedcharge|products)$/,
    'sales',
  ],
  [
    /^(expenses?|bills?|paybills|purchaseorders?|vendorcredit|check|creditcardcredit|mileage|receipts)$/,
    'purchases',
  ],
  [/^(tax|salestax|vat|mtd)$/, 'tax'],
  [/^(payroll|employees|employee|timeactivities|time|contractors|payrollhome)$/, 'payroll'],
  [/^(standardreports|reports?|reportlist|budgets|auditlog|managementreports)$/, 'reporting'],
  [/^(customers|vendors|customerdetail|vendordetail|contacts)$/, 'contacts'],
  [/^(accountsettings|settings|companysettings|usermngmt|managepartners)$/, 'settings'],
];

/** Classifies a QuickBooks Online page from its address (`/app/<page>`). */
export function classifyQuickBooks(loc: PageLocation): QuickBooksPage | null {
  const host = loc.host.toLowerCase();
  if (!(QUICKBOOKS_HOSTS as readonly string[]).includes(host)) return null;
  const segments = loc.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  const page = segments[0] === 'app' ? segments[1] : undefined;
  let workflow: WorkflowId = 'other';
  if (page) {
    for (const [pattern, task] of RULES) {
      if (pattern.test(page)) {
        workflow = task;
        break;
      }
    }
  }
  return { orgCode: null, workflow };
}
