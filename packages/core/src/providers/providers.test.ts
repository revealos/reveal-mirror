import { describe, expect, it } from 'vitest';
import { classifyPage } from './index.ts';
import { quickBooksCompanyFromCookies } from './quickbooks.ts';
import { sageBusinessIdFromHref, sageBusinessIdFromHrefs } from './sage.ts';

const BID = '1b2c3d4e-0000-4a7a-8f24-123456789abc';
/** Splits an address the way the extension does, without a URL parser. */
const at = (url: string) => {
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?/.exec(url);
  return classifyPage({
    host: m?.[1] ?? '',
    pathname: m?.[2] || '/',
    search: m?.[3] ?? '',
    hash: m?.[4] ?? '',
  });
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

describe('Companies House', () => {
  const CH = 'https://find-and-update.company-information.service.gov.uk';

  it.each([
    [`${CH}/company/99999990`, '99999990'],
    [`${CH}/company/99999990/filing-history`, '99999990'],
    [`${CH}/company/sc123456/officers`, 'SC123456'],
    [`${CH}/company/OC301234/authorise`, 'OC301234'],
    [`${CH}/confirmation-statement/company/12345678/task-list`, '12345678'],
  ])('reads %s as company filings for %s', (url, company) => {
    expect(at(url)).toEqual({ provider: 'companies_house', orgCode: company, workflow: 'filing' });
  });

  it('counts pages about no one company, and the older WebFiling, without a company', () => {
    expect(at(`${CH}/search?q=harbour`)).toEqual({
      provider: 'companies_house',
      orgCode: null,
      workflow: 'filing',
    });
    expect(at('https://ewf.companieshouse.gov.uk/seclogin')).toBeNull();
  });

  it('takes only a whole company number, and leaves other services alone', () => {
    expect(at(`${CH}/company/1234567/officers`)?.orgCode).toBeNull();
    expect(at(`${CH}/company/123456789`)?.orgCode).toBeNull();
    expect(at('https://follow.company-information.service.gov.uk/company/99999990')).toBeNull();
    expect(at('https://idam-ui.company-information.service.gov.uk/')).toBeNull();
    expect(at('https://www.gov.uk/government/organisations/companies-house')).toBeNull();
  });
});

describe('practice tools', () => {
  it.each([
    ['https://go.ignitionapp.com/clients/45741/proposals/prop_mcbdkqo2bj7q', 'ignition', '45741'],
    ['https://go.ignitionapp.com/proposals', 'ignition', null],
    [
      'https://harbour.senta.co/c/v/5f1a2b3c4d5e6f7a8b9c0d1e',
      'senta',
      'harbour:5f1a2b3c4d5e6f7a8b9c0d1e',
    ],
    ['https://harbour.senta.co/work', 'senta', null],
    ['https://practicemanager.xero.com/Client/123/Detail', 'xpm', '123'],
    ['https://app.practicemanager.xero.com/job/jobview.aspx?id=J000309', 'xpm', null],
    [
      'https://app2.karbonhq.com/KWfygPgepa#/contacts/4xT9kQ2mWz',
      'karbon',
      'KWfygPgepa:4xT9kQ2mWz',
    ],
    ['https://uk2.karbonhq.com/KWfygPgepa#/triage', 'karbon', null],
  ])('reads %s as practice work in %s, client %s', (url, provider, client) => {
    expect(at(url)).toEqual({ provider, orgCode: client, workflow: 'practice' });
  });

  it('counts their settings as settings', () => {
    expect(at('https://go.ignitionapp.com/settings/billing')?.workflow).toBe('settings');
    expect(at('https://uk3.karbonhq.com/KWfygPgepa#/settings/users')?.workflow).toBe('settings');
  });

  it('leaves their own sites and other Xero addresses alone', () => {
    for (const url of [
      'https://www.senta.co/pricing',
      'https://app.senta.co/login',
      'https://www.karbonhq.com/',
      'https://developers.karbonhq.com/issues/',
      'https://www.ignitionapp.com/',
    ]) {
      expect(at(url)).toBeNull();
    }
    expect(at('https://go.xero.com/app/!xkcd1/dashboard')?.provider).toBe('xero');
  });
});

describe('tools read by host alone', () => {
  it.each([
    ['https://app.dext.com/costs/inbox', 'dext', 'purchases'],
    ['https://app.hubdoc.com/documents', 'hubdoc', 'purchases'],
    ['https://data.autoentry.com/purchases', 'autoentry', 'purchases'],
    ['https://app.fathomhq.com/analysis', 'fathom', 'reporting'],
    ['https://go.spotlightreporting.com/Dashboard', 'spotlight', 'reporting'],
    ['https://app.staffology.co.uk/home/dashboard', 'staffology', 'payroll'],
    ['https://brightpay.cloud/employers', 'brightpay', 'payroll'],
    ['https://elements.iris.co.uk/clients', 'iris_elements', 'other'],
    ['https://app.briefcase.so/tasks', 'briefcase', 'other'],
    ['https://app.dext.com/practice/settings', 'dext', 'settings'],
    ['https://books.zoho.eu/app/20071234#/invoices', 'zoho_books', 'other'],
    ['https://kfc-app.kashflow.com/', 'kashflow', 'other'],
    ['https://acme.engager.app/jobs', 'engager', 'practice'],
    ['https://acme.taxdome.com/app/jobs', 'taxdome', 'practice'],
    ['https://acme.eu.taxdome.com/app/jobs', 'taxdome', 'practice'],
    ['https://app.sageone.com/accountants/clients', 'sage_accountants', 'practice'],
    ['https://tax.brightsg.com/returns', 'brighttax', 'tax'],
    ['https://manager.brightsg.com/clients', 'brightmanager', 'practice'],
    ['https://live.nomi.co.uk/SSOUI/AgentList.aspx', 'nomi', 'filing'],
    ['https://precision.dext.com/', 'dext_precision', 'transactions'],
    ['https://acme.eu3.blackline.com/recs', 'blackline', 'bank_reconciliation'],
    ['https://uk-26-27.brightpay.com/employers', 'brightpay', 'payroll'],
    ['https://secure.eu2.adobesign.com/account/homeJS', 'adobe_sign', 'practice'],
    ['https://acme.harvestapp.com/time', 'harvest', 'practice'],
    ['https://app.a2xaccounting.com/', 'a2x', 'sales'],
    ['https://mail.google.com/mail/u/0/#search/harbour', 'gmail', 'communication'],
    ['https://outlook.office.com/mail/inbox/id/AAQkAD', 'outlook', 'communication'],
    ['https://app.zoom.us/wc/81234567890/join', 'zoom', 'communication'],
    [
      'https://harbour-my.sharepoint.com/personal/a_b/Documents/VAT.xlsx',
      'microsoft_365',
      'documents',
    ],
    ['https://docs.google.com/spreadsheets/d/1AbC/edit', 'google_workspace', 'documents'],
    ['https://www.dropbox.com/home/Clients/Harbour', 'dropbox', 'documents'],
    ['https://www.ebay.co.uk/sh/ord', 'ebay', 'sales'],
    ['https://dashboard.stripe.com/acct_1Ab/payments', 'stripe', 'sales'],
    ['https://portal.thirdfort.com/matters', 'thirdfort', 'compliance'],
    ['https://www.tax.service.gov.uk/agent-services-account/home', 'hmrc', 'tax'],
    ['https://www.tax.service.gov.uk/self-assessment/ind/1234567890/account', 'hmrc', 'tax'],
    ['https://www.tax.service.gov.uk/vat-through-software/vat-overview', 'hmrc', 'tax'],
    ['https://www.tax.service.gov.uk/vat-through-software/sign-up/client', 'hmrc', 'tax'],
    ['https://books.zoho.eu/app/20071234#/settings/orgprofile', 'zoho_books', 'settings'],
    [
      'https://harbour-my.sharepoint.com/personal/a_b/Documents/signups.xlsx',
      'microsoft_365',
      'documents',
    ],
    [
      'https://harbour-my.sharepoint.com/personal/a_b/Documents/Settings/VAT.xlsx',
      'microsoft_365',
      'documents',
    ],
    ['https://www.dropbox.com/home/Clients/Login', 'dropbox', 'documents'],
    ['https://www.dropbox.com/home/Clients/reset-password', 'dropbox', 'documents'],
    ['https://www.dropbox.com/scl/fi/abc123/login.pdf', 'dropbox', 'documents'],
    ['https://app.fathomhq.com/company/12/asset-register', 'fathom', 'reporting'],
  ])('reads %s as %s, %s, with no client', (url, provider, workflow) => {
    expect(at(url)).toEqual({ provider, orgCode: null, workflow });
  });

  it('reads the business from Employment Hero’s address, and only that', () => {
    expect(at('https://employmenthero.yourpayroll.co.uk/Business/402113/PayRun')).toEqual({
      provider: 'employment_hero',
      orgCode: '402113',
      workflow: 'payroll',
    });
    expect(at('https://secure.employmenthero.com/app/v2/organisations/9/dashboard')).toEqual({
      provider: 'employment_hero',
      orgCode: null,
      workflow: 'payroll',
    });
  });

  it('does not count signing in or up, or the tools’ own sites', () => {
    for (const url of [
      'https://app.dext.com/sign/in',
      'https://app.dext.com/signups',
      'https://data.autoentry.com/login2',
      'https://go.spotlightreporting.com/Member/Login',
      'https://app.fathomhq.com/signup',
      'https://dext.com/uk',
      'https://www.fathomhq.com/',
      'https://client.brightpay.com/',
      'https://employee.brightpay.com/',
      'https://www.taxdome.com/pricing',
      'https://help.taxdome.com/article/197',
      'https://login.engager.app/',
      'https://app.sageone.com/',
      'https://app.sageone.com/accountantsx',
      'https://info.blackline.com/',
      'https://www.adobesign.com/',
      'https://id.getharvest.com/sessions/new',
      'https://www.harvestapp.com/',
      'https://app.capium.com/sign-in.aspx',
      'https://live.nomi.co.uk/SSOUI/Signin.aspx',
      'https://taxdome.com/',
      'https://mail.google.com/chat/u/0/',
      'https://app.zoom.us/profile',
      'https://www.dropbox.com/business/pricing',
      'https://www.ebay.co.uk/itm/12345',
      'https://bank.barclays.co.uk/olb/balances',
      'https://app.starlingbank.com/',
      'https://app.squareup.com/login',
      'https://www.tax.service.gov.uk/personal-account',
      'https://www.tax.service.gov.uk/bas-gateway/sign-in',
      'https://www.tax.service.gov.uk/estimate-paye-take-home-pay',
      'https://www.gov.uk/guidance/vat',
      'https://my.freshbooks.com/#/login',
      'https://my.freshbooks.com/#/signup',
      'https://dashboard.stripe.com/register',
      'https://dashboard.stripe.com/reset',
      'https://app.pleo.io/register',
      'https://app.timecamp.com/auth/register',
      'https://app.kashflow.com/Account/LogOn',
      'https://app.dext.com/session/new',
      'https://app.dext.com/signin-oidc',
      'https://app.dext.com/login;jsessionid=1',
      'https://app.capium.com/users/password/reset',
      'https://www.notion.so/pricing',
      'https://www.office.com/',
      'https://app.dext.com/reset-password',
      'https://app.dext.com/forgotten-password',
      'https://app.dext.com/Account/ResetPassword',
      'https://app.capium.com/users/password/edit',
      'https://dashboard.stripe.com/reset_password',
      'https://go.spotlightreporting.com/Member/ForgotPassword',
      'https://live.nomi.co.uk/SSOUI/ForgotPassword.aspx',
      'https://app.notion.com/login',
      'https://acrobat.adobe.com/login',
      'https://onedrive.live.com/logout',
      'https://harbour.sharepoint.com/_layouts/15/SignOut.aspx',
      'https://app.sageone.com/accountants/login',
      'https://app.squareup.com/dashboard/login',
      'https://www.tax.service.gov.uk/business-account/sso-sign-out',
      'https://www.tax.service.gov.uk/vat-through-software/sign-out',
    ]) {
      expect(at(url), url).toBeNull();
    }
  });
});

describe('signing in', () => {
  it('is not counted in any application, whichever way its address is read', () => {
    for (const url of [
      'https://acme.freeagent.com/login',
      'https://acme.freeagent.com/reset-password',
      'https://qbo.intuit.com/reset-password',
      'https://harbour.senta.co/login',
      'https://go.ignitionapp.com/sign-in',
      'https://app2.karbonhq.com/signin',
      'https://app2.karbonhq.com/KWfygPgepa#/login',
      'https://ewf.companieshouse.gov.uk/seclogin?tc=1',
      'https://find-and-update.company-information.service.gov.uk/signin',
      'https://practicemanager.xero.com/Access/Logout',
    ]) {
      expect(at(url), url).toBeNull();
    }
  });

  it('does not mistake work for signing in', () => {
    expect(at('https://acme.freeagent.com/overview')?.provider).toBe('freeagent');
    expect(at('https://app2.karbonhq.com/KWfygPgepa#/contacts/4xT9kQ2mWz')?.provider).toBe(
      'karbon',
    );
    expect(at('https://go.ignitionapp.com/clients/45741/design/inbox')?.provider).toBe('ignition');
    expect(
      at('https://find-and-update.company-information.service.gov.uk/company/99999990/registers'),
    ).toEqual({ provider: 'companies_house', orgCode: '99999990', workflow: 'filing' });
  });
});
