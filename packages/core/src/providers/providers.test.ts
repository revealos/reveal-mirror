import { describe, expect, it } from 'vitest';
import { classifyPage, PROVIDERS } from './index.ts';
import { quickBooksCompanyFromCookies } from './quickbooks.ts';
import { sageBusinessIdFromHref, sageBusinessIdFromHrefs } from './sage.ts';

const BID = '1b2c3d4e-0000-4a7a-8f24-123456789abc';
/** Splits an address the way the extension does, without a URL parser. */
const at = (url: string) => {
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/.exec(url);
  return classifyPage({ host: m?.[1] ?? '', pathname: m?.[2] || '/', search: m?.[3] ?? '' });
};

describe('classifyPage', () => {
  it.each([
    ['https://qbo.intuit.com/app/reconcile', 'bank_reconciliation'],
    ['https://qbo.intuit.com/app/banking', 'bank_reconciliation'],
    ['https://qbo.intuit.com/app/invoices', 'sales'],
    ['https://qbo.intuit.com/app/paybills', 'purchases'],
    ['https://qbo.intuit.com/app/chartofaccounts', 'transactions'],
    ['https://qbo.intuit.com/app/report/builder', 'reporting'],
    ['https://qbo.intuit.com/app/employees', 'payroll'],
    ['https://qbo.intuit.com/app/vendors', 'contacts'],
    ['https://qbo.intuit.com/app/accountsettings', 'settings'],
    ['https://qbo.intuit.com/app/homepage', 'other'],
  ])('reads QuickBooks %s as %s', (url, workflow) => {
    expect(at(url)).toEqual({ provider: 'quickbooks', orgCode: null, workflow });
  });

  it.each([
    [`https://accounts-extra.sageone.com/advanced_uk/sales_artefacts?bid=${BID}`, 'sales'],
    [`https://accounts-extra.sageone.com/invoicing/purchase_invoices?bid=${BID}`, 'purchases'],
    [
      `https://accounts-extra.sageone.com/banking/bank_accounts/123456?bid=${BID}`,
      'bank_reconciliation',
    ],
    [`https://accounts-extra.sageone.com/banking/bank_accounts?bid=${BID}`, 'transactions'],
    [`https://accounts-extra.sageone.com/reports/sales_day_book?bid=${BID}`, 'reporting'],
    [`https://app.sbc.sage.com/accounting/tax?bid=${BID}`, 'tax'],
    [`https://payroll.sageone.com/?bid=${BID}`, 'payroll'],
    [`https://accounts-extra.sageone.com/settings?bid=${BID}`, 'settings'],
  ])('reads Sage %s as %s, with the business from the address', (url, workflow) => {
    expect(at(url)).toEqual({ provider: 'sage', orgCode: BID, workflow });
  });

  it('leaves the Sage business unknown when the address has no valid id', () => {
    expect(at('https://accounts-extra.sageone.com/contacts/contacts')?.orgCode).toBeNull();
    expect(
      at('https://accounts-extra.sageone.com/contacts/contacts?bid=12345')?.orgCode,
    ).toBeNull();
  });

  it.each([
    ['https://acme.freeagent.com/bills/new', 'purchases'],
    ['https://acme.freeagent.com/users/1234/expenses', 'purchases'],
    ['https://acme.freeagent.com/tax/paye/2026-04-06_2027-04-05', 'payroll'],
    ['https://acme.freeagent.com/tax/corporation_tax_returns', 'tax'],
    ['https://acme.freeagent.com/accounting/journal_sets', 'transactions'],
    ['https://acme.freeagent.com/accounting/end_of_year/2027-08-31', 'reporting'],
    ['https://acme.freeagent.com/banking/cashflow', 'reporting'],
    ['https://acme.freeagent.com/invoices/recurring', 'sales'],
    ['https://acme.freeagent.com/projects', 'other'],
  ])('reads FreeAgent %s as %s, with the business from the subdomain', (url, workflow) => {
    expect(at(url)).toEqual({ provider: 'freeagent', orgCode: 'acme', workflow });
  });

  it('keeps sandbox accounts apart from live ones of the same name', () => {
    expect(at('https://acme.sandbox.freeagent.com/bills')?.orgCode).toBe('sandbox:acme');
  });

  it('measures nothing on shared or unrelated pages', () => {
    for (const url of [
      'https://www.freeagent.com/pricing',
      'https://login.freeagent.com/',
      'https://accounts.intuit.com/app/sign-in',
      'https://id.sage.com/login',
      'https://my.xero.com/',
      'https://example.com/app/invoices',
    ]) {
      expect(at(url)).toBeNull();
    }
  });

  it('still reads Xero as before', () => {
    expect(at('https://go.xero.com/app/!xkcd1/bank-rec')).toEqual({
      provider: 'xero',
      orgCode: '!xkcd1',
      workflow: 'bank_reconciliation',
    });
  });
});

describe('sageBusinessIdFromHref', () => {
  it('reads the business id from a Sage link', () => {
    expect(sageBusinessIdFromHref(`/contacts/contacts?bid=${BID}&x=1`)).toBe(BID);
    expect(sageBusinessIdFromHref('/contacts/contacts')).toBeNull();
    expect(sageBusinessIdFromHref('/contacts?bid=not-an-id')).toBeNull();
  });
});

describe('PROVIDERS', () => {
  it('asks only for the providers’ own sites', () => {
    for (const p of PROVIDERS) {
      for (const origin of p.origins) {
        expect(origin).toMatch(
          /^https:\/\/[a-z0-9.*-]+\.(xero|intuit|sage|sageone|freeagent)\.com\/\*$/,
        );
      }
    }
  });
});

describe('sageBusinessIdFromHrefs', () => {
  const OTHER = '9f8e7d6c-1111-4b2b-9c3c-abcdefabcdef';
  const link = (id: string) => `/contacts/contacts?bid=${id}`;

  it('takes the business most links point to, not one listed in a switcher', () => {
    expect(sageBusinessIdFromHrefs([link(BID), link(OTHER), link(BID), link(BID)])).toBe(BID);
  });

  it('leaves the business unknown when links disagree evenly or carry none', () => {
    expect(sageBusinessIdFromHrefs([link(BID), link(OTHER)])).toBeNull();
    expect(sageBusinessIdFromHrefs(['/contacts/contacts', '/home'])).toBeNull();
  });
});

describe('quickBooksCompanyFromCookies', () => {
  it('reads only the open company number', () => {
    const cookies =
      'userIdentifier=1111222233334444; qbo.currentcompanyid=9876543210123456; other=x';
    expect(quickBooksCompanyFromCookies(cookies)).toBe('9876543210123456');
  });

  it('ignores look-alike names and values that are not company numbers', () => {
    expect(quickBooksCompanyFromCookies('x.qbo.currentcompanyid=123')).toBeNull();
    expect(quickBooksCompanyFromCookies('qbo.currentcompanyid=abc')).toBeNull();
    expect(quickBooksCompanyFromCookies('')).toBeNull();
  });
});
