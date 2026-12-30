import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface QuickBooksPage {
  /** QuickBooks addresses never say which company is open; the page's reader reports it. */
  orgCode: null;
  workflow: WorkflowId;
}

/** Hosts that make up a QuickBooks Online session. */
export const QUICKBOOKS_HOSTS = ['qbo.intuit.com', 'app.qbo.intuit.com'] as const;

const RULES: readonly [RegExp, WorkflowId][] = [
  [
    /^(reconcile|reconcileaccount|banking|bankfeeds|bankfileupload|advancedmatch|rules|olbrules)$/,
    'bank_reconciliation',
  ],
  [/^(chartofaccounts|journal|register|deposit|transfer|recurring)$/, 'transactions'],
  [
    /^(invoices?|sales|estimates?|salesreceipt|receivepayment|creditmemo|refundreceipt|delayedcharge|products|recvpayment|recurringinvoice|recurringsales|salesorders|statements)$/,
    'sales',
  ],
  [
    /^(expenses?|bills?|paybills|purchaseorders?|vendorcredit|check|creditcardcredit|creditcardexpense|mileage|receipts|billpayment|bill-payments|billpay|billpay-payments|expense-overview|expense-claims)$/,
    'purchases',
  ],
  [/^(tax|salestax|vat|mtd|cis)$/, 'tax'],
  [
    /^(payroll|employees|employee|timeactivities|time|contractors|payrollhome|runpayroll|payrolltax|timeactivity|timetracking)$/,
    'payroll',
  ],
  [
    /^(standardreports|reports?|reportv2|customreports?|trialbalance|reportlist|budgets|auditlog|managementreports)$/,
    'reporting',
  ],
  [/^(customers|vendors|customerdetail|vendordetail|contacts)$/, 'contacts'],
  [/^(clients|clientdetail)$/, 'practice'],
  [
    /^(accountsettings|settings|companysettings|usermngmt|usermgt|importdata|dataimport|bankconnect|managepartners)$/,
    'settings',
  ],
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

/** The name of the value QuickBooks keeps for the company open in its pages. */
export const QUICKBOOKS_COMPANY_COOKIE = 'qbo.currentcompanyid';

/** QuickBooks company numbers are digits only. */
export function quickBooksCompanyId(value: string | null | undefined): string | null {
  return value && /^\d{1,20}$/.test(value) ? value : null;
}

/**
 * The open company's number from the page's cookie string. Only the one named value is looked at;
 * everything else in the string is skipped without being kept.
 */
export function quickBooksCompanyFromCookies(cookies: string): string | null {
  for (const part of cookies.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === QUICKBOOKS_COMPANY_COOKIE) {
      return quickBooksCompanyId(part.slice(eq + 1).trim());
    }
  }
  return null;
}
