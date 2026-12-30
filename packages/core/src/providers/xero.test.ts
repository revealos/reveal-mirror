import { describe, expect, it } from 'vitest';
import { classifyXero, xeroCodeFromNavHref } from './xero.ts';

const page = (href: string) => {
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/.exec(href);
  if (!m) throw new Error(`bad test href ${href}`);
  return classifyXero({ host: m[1] ?? '', pathname: m[2] || '/', search: m[3] ?? '' });
};

describe('classifyXero', () => {
  it.each([
    ['https://go.xero.com/app/!K7PQ!/homepage', '!K7PQ!', 'other'],
    ['https://go.xero.com/app/!K7PQ!/bills/list/draft', '!K7PQ!', 'purchases'],
    [
      'https://go.xero.com/app/!K7PQ!/bank-rec/reconciled-transactions/x',
      '!K7PQ!',
      'bank_reconciliation',
    ],
    ['https://go.xero.com/app/!K7PQ!/vatuk/list', '!K7PQ!', 'tax'],
    ['https://go.xero.com/app/!K7PQ!/payroll/overview', '!K7PQ!', 'payroll'],
    ['https://go.xero.com/app/!K7PQ!/contacts/all', '!K7PQ!', 'contacts'],
    ['https://go.xero.com/app/!!9TwZ/sales/overview', '!!9TwZ', 'sales'],
    // Some organisations have a "-" in its code, and some addresses write "!" as %21.
    ['https://go.xero.com/app/!K7-PQ/invoicing/list', '!K7-PQ', 'sales'],
    ['https://go.xero.com/app/%21K7-PQ/invoicing/list', '!K7-PQ', 'sales'],
    ['https://go.xero.com/app/expenses/!K7-PQ/all', '!K7-PQ', 'purchases'],
    ['https://go.xero.com/app/!K7PQR/files/inbox', '!K7PQR', 'documents'],
    ['https://go.xero.com/Bank/BankRec.aspx?accountID=x', null, 'bank_reconciliation'],
    ['https://reporting.xero.com/!K7PQ!/v1/Run/1200', '!K7PQ!', 'reporting'],
    ['https://payroll.xero.com/PayRun?CID=!K7PQ!', '!K7PQ!', 'payroll'],
  ])('%s', (href, orgCode, workflow) => {
    expect(page(href)).toEqual({ orgCode, workflow });
  });

  it('finds no organisation on legacy pages, but still the area of work', () => {
    expect(page('https://go.xero.com/BankRec/BankRec.aspx?accountID=ABC')).toEqual({
      orgCode: null,
      workflow: 'bank_reconciliation',
    });
    expect(page('https://go.xero.com/Accounts/Receivable/Quotes/Search')).toEqual({
      orgCode: null,
      workflow: 'sales',
    });
    expect(page('https://go.xero.com/Journal/Search.aspx')).toEqual({
      orgCode: null,
      workflow: 'transactions',
    });
    expect(page('https://go.xero.com/app/bills/list/draft')).toEqual({
      orgCode: null,
      workflow: 'purchases',
    });
  });

  it('ignores account pages and other hosts', () => {
    expect(page('https://my.xero.com/!mAcc/Dashboard')).toBeNull();
    expect(page('https://login.xero.com/identity/user/login')).toBeNull();
    expect(page('https://example.com/app/!K7PQ!/homepage')).toBeNull();
  });

  it('does not take anything that only looks like a code', () => {
    expect(page('https://go.xero.com/app/homepage')?.orgCode).toBeNull();
    expect(page('https://payroll.xero.com/PayRun?CID=K7PQ')?.orgCode).toBeNull();
    expect(page('https://reporting.xero.com/!a/v1/Run/1')?.orgCode).toBeNull();
  });
});

describe('xeroCodeFromNavHref', () => {
  it('reads the code from a navigation link', () => {
    expect(xeroCodeFromNavHref('https://go.xero.com/app/!K7PQ!/settings')).toBe('!K7PQ!');
    expect(xeroCodeFromNavHref('/app/!K7PQ!/settings#sales')).toBe('!K7PQ!');
    expect(xeroCodeFromNavHref('/app/%21K-7PQ/settings')).toBe('!K-7PQ');
  });

  it('rejects links elsewhere or without a code', () => {
    expect(xeroCodeFromNavHref('https://my.xero.com/app/!mAcc/x')).toBeNull();
    expect(xeroCodeFromNavHref('https://go.xero.com/Dashboard')).toBeNull();
    expect(xeroCodeFromNavHref('not a url ::')).toBeNull();
  });
});
