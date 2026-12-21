// End-to-end check that applications read from the address alone are measured in a real Chrome:
//   pnpm e2e
// Each application's hosts point at a local stand-in, so no real site is visited.
import assert from 'node:assert/strict';
import { launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const CH = 'find-and-update.company-information.service.gov.uk';
const HOSTS = [
  CH,
  'go.ignitionapp.com',
  'harbour.senta.co',
  'app2.karbonhq.com',
  'app.dext.com',
  'app.staffology.co.uk',
  'harbour.taxdome.com',
  'www.taxdome.com',
  'employmenthero.yourpayroll.co.uk',
  'mail.google.com',
  'harbour-my.sharepoint.com',
  'www.tax.service.gov.uk',
  'dashboard.stripe.com',
];

const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=${HOSTS.map((h) => `MAP ${h} 127.0.0.1:${port}`).join(', ')}`,
  TRUST_STAND_IN,
]);

try {
  step(`extension loaded (${id})`);
  const tab = (await browser.pages())[0] ?? (await browser.newPage());
  await tab.bringToFront();

  step('Companies House: a company’s filing history, then a search');
  await tab.goto(`https://${CH}/company/99999990/filing-history`);
  await sleep(8_000);
  await tab.goto(`https://${CH}/search?q=harbour`);
  await sleep(8_000);

  step('Ignition and Senta: a client in the address');
  await tab.goto('https://go.ignitionapp.com/clients/45741/proposals');
  await sleep(6_000);
  await tab.goto('https://harbour.senta.co/c/v/5f1a2b3c4d5e6f7a8b9c0d1e');
  await sleep(6_000);

  step('Karbon: routed after #, from the triage list to a client within the page');
  await tab.goto('https://app2.karbonhq.com/KWfygPgepa#/triage');
  await sleep(6_000);
  await tab.evaluate(() => {
    location.hash = '#/contacts/4xT9kQ2mWz';
  });
  await sleep(6_000);

  step('Dext and Staffology: the area of work from the application, no client read');
  await tab.goto('https://app.dext.com/sign/in');
  await sleep(4_000);
  await tab.goto('https://app.dext.com/costs/inbox');
  await sleep(6_000);
  await tab.goto('https://app.staffology.co.uk/home/dashboard');
  await sleep(6_000);

  step('TaxDome on a practice’s own address, and Employment Hero with a business number');
  await tab.goto('https://www.taxdome.com/pricing');
  await sleep(3_000);
  await tab.goto('https://harbour.taxdome.com/app/jobs');
  await sleep(6_000);
  await tab.goto('https://employmenthero.yourpayroll.co.uk/Business/402113/PayRun');
  await sleep(6_000);

  step('HMRC: a Self Assessment account with a UTR in its address, then the personal tax account');
  await tab.goto('https://www.tax.service.gov.uk/self-assessment/ind/8642097531/account');
  await sleep(6_000);
  await tab.goto('https://www.tax.service.gov.uk/personal-account');
  await sleep(4_000);

  step('Gmail with a search, and a spreadsheet on SharePoint named in its address');
  await tab.goto('https://mail.google.com/mail/u/0/#search/quarterly+vat+harbourside');
  await sleep(6_000);
  await tab.goto(
    'https://harbour-my.sharepoint.com/personal/sam_harbour_co_uk/Documents/Payroll%20March.xlsx',
  );
  await sleep(6_000);

  step('Stripe, never allowed: the toolbar button is clicked there, then the page changes');
  await tab.goto('https://dashboard.stripe.com/payments');
  await sleep(2_000);
  await tab.triggerExtensionAction((await browser.extensions()).get(id));
  await sleep(1_500);
  assert(await tab.$('mirror-panel'), 'the panel opens there, so Chrome has lent Mirror the tab');
  const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
  const lent = await worker.evaluate(
    async () => (await chrome.tabs.query({ active: true }))[0].url,
  );
  assert.equal(lent, 'https://dashboard.stripe.com/payments', 'the lent tab shows its address');
  await tab.evaluate(() => history.pushState({}, '', '/invoices'));
  await sleep(2_000);

  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  // Everything Mirror keeps: every store of its database, and both of the extension's stores.
  const stored = await popup.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const names = [...open.result.objectStoreNames];
          const tx = open.result.transaction(names);
          const all = {};
          for (const name of names) {
            const rows = tx.objectStore(name).getAll();
            rows.onsuccess = () => {
              all[name] = rows.result;
            };
          }
          tx.oncomplete = () => resolve(all);
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  const kept = await popup.evaluate(async () => ({
    session: await chrome.storage.session.get(null),
    local: await chrome.storage.local.get(null),
  }));
  const observations = stored.observations;
  assert(stored.clients.length >= 4, 'clients were kept, so their store is part of the check');
  const everything = JSON.stringify({ stored, kept });
  for (const secret of [
    '99999990',
    'harbour',
    'company-information',
    'filing-history',
    '45741',
    '5f1a2b3c',
    'KWfygPgepa',
    '4xT9kQ2mWz',
    'contacts',
    'costs',
    'inbox',
    'dext.com',
    'staffology.co.uk',
    'home/dashboard',
    'harbour',
    'taxdome.com',
    '402113',
    'PayRun',
    'yourpayroll',
    'harbourside',
    'quarterly',
    'mail.google',
    'sharepoint',
    'sam_harbour',
    'Payroll%20March',
    'Payroll March',
    '8642097531',
    'dashboard.stripe',
    'self-assessment',
    'personal-account',
    'tax.service',
  ]) {
    assert(!everything.includes(secret), `stored data must not contain "${secret}"`);
  }
  const ch = observations.filter((o) => o.kind === 'context' && o.provider === 'companies_house');
  assert(ch.length >= 2, 'both Companies House pages are recorded');
  assert(
    ch.every((o) => o.workflow === 'filing' && o.taskSource === 'address'),
    'Companies House pages count as company filings, read from the address',
  );
  assert(ch[0].orgKey && ch[0].source !== 'none', 'the company is kept, as a hashed key');
  assert(!ch.at(-1).orgKey, 'a search is about no one company');
  step('Companies House measured, with the company hashed and nothing of the address kept');

  // Pages in the order they were seen. A page Mirror does not measure is recorded with no
  // application, so one seen between two applications shows as a gap between them.
  const pages = observations.filter((o) => o.kind === 'context').sort((a, b) => a.ts - b.ts);
  const leftOutBetween = (before, after) => {
    const from = pages.findLastIndex((o) => o.provider === before);
    const to = pages.findIndex((o) => o.provider === after);
    return from >= 0 && to > from && pages.slice(from + 1, to).some((o) => !o.provider);
  };

  const of = (provider) =>
    observations.filter((o) => o.kind === 'context' && o.provider === provider);
  for (const provider of ['ignition', 'senta']) {
    const seen = of(provider);
    assert(seen.length >= 1 && seen.every((o) => o.workflow === 'practice'), `${provider}`);
    assert(seen[0].orgKey, `${provider} client kept as a hashed key`);
  }
  const karbon = of('karbon');
  assert(karbon.length >= 2, 'Karbon is classified again when the part after # changes');
  assert(!karbon[0].orgKey && karbon.at(-1).orgKey, 'the client comes from the # route');
  step('Ignition, Senta and Karbon measured as practice work, clients hashed');

  const dext = of('dext');
  assert(
    dext.length >= 1 && dext.every((o) => o.workflow === 'purchases' && !o.orgKey),
    'Dext counts as purchases with no client read',
  );
  assert(leftOutBetween('karbon', 'dext'), 'Dext’s sign-in page is not counted as Dext');
  assert(
    of('staffology').some((o) => o.workflow === 'payroll' && !o.orgKey),
    'Staffology counts as payroll with no client read',
  );
  step('Dext and Staffology measured by application, with no client read');

  assert(
    of('taxdome').some((o) => o.workflow === 'practice' && !o.orgKey),
    'TaxDome on a practice’s address counts as practice work',
  );
  assert(leftOutBetween('staffology', 'taxdome'), 'TaxDome’s own website is not counted');
  const hero = of('employment_hero');
  assert(
    hero.some((o) => o.workflow === 'payroll' && o.orgKey),
    'Employment Hero counts as payroll, with the business kept as a hashed key',
  );
  step('TaxDome and Employment Hero measured, the practice and business not kept as written');

  assert(
    of('gmail').some((o) => o.workflow === 'communication' && o.taskSource === 'address'),
    'Gmail counts as email and calls, from the application alone',
  );
  assert(
    of('microsoft_365').some((o) => o.workflow === 'documents' && !o.orgKey),
    'a SharePoint spreadsheet counts as documents, with no client read from it',
  );
  step('Gmail and SharePoint measured, the search and the file name not kept');

  const hmrc = of('hmrc');
  assert(
    hmrc.length >= 1 && hmrc.every((o) => o.workflow === 'tax' && !o.orgKey),
    'HMRC counts as tax, with no client read from the UTR',
  );
  assert(leftOutBetween('hmrc', 'gmail'), 'the personal tax account is not counted');
  step('HMRC measured by address alone, the UTR not kept');

  assert.equal(of('stripe').length, 0, 'an application never allowed is not measured');
  step('Stripe not measured, though the toolbar button had lent Mirror the tab');
  step('Allow all: one prompt for a whole accounting kind, none for email or files');
  const welcome = await browser.newPage();
  await welcome.goto(`chrome-extension://${id}/welcome.html`);
  await sleep(1_500);
  await welcome.evaluate(() => {
    // The browser's own prompt cannot be clicked here, so record what it would have been asked.
    chrome.permissions.request = async (asked) => {
      window.mirrorAsked = asked.origins;
      return false;
    };
  });
  assert.equal(await welcome.$$eval('.app-list', (l) => l.length), 0, 'every kind starts closed');
  await welcome.click('section[aria-label="Payroll"] .app-group-toggle');
  assert.equal(
    (await welcome.$$eval('section[aria-label="Payroll"] .app-list li', (l) => l.length)) > 1,
    true,
    'a kind opens to show its applications',
  );
  const groupButton = async (name) => welcome.$(`section[aria-label="${name}"] .app-allow-group`);
  assert(!(await groupButton('Email, chat and calls')), 'email is never allowed as a kind');
  assert(!(await groupButton('Documents, spreadsheets and files')), 'nor are files');
  assert(!(await groupButton('Payments and spend')), 'nor are payments');
  const listed = (name) =>
    welcome.$$eval(`section[aria-label="${name}"] .app-list li`, (l) => l.length);
  assert.equal(await listed('Practice management'), 0, 'Practice management is still closed');
  await (await groupButton('Practice management')).click();
  await sleep(500);
  assert(
    (await listed('Practice management')) > 10,
    'allowing a kind opens it, to show what was asked',
  );
  const asked = await welcome.evaluate(() => window.mirrorAsked);
  assert(asked.includes('https://go.fyi.app/*'), 'FYI is in the one prompt');
  assert(asked.includes('https://manager.brightsg.com/*'), 'so is BrightManager');
  for (const done of ['https://*.karbonhq.com/*', 'https://*.taxdome.com/*']) {
    assert(!asked.includes(done), `${done}, already allowed, is not asked again`);
  }
  assert(!asked.some((o) => o.includes('google') || o.includes('dext')), 'only that kind is asked');
  const TAX = 'Accounts production and tax';
  assert(await groupButton(TAX), 'the tax kind offers Allow all before a search');
  await welcome.type('.app-search-input', 'tax');
  await sleep(300);
  assert((await listed(TAX)) >= 3, 'the search finds several tax applications, none allowed');
  assert(!(await groupButton(TAX)), 'but offers no Allow all while only part of a kind shows');
  assert(
    await welcome.$eval(`section[aria-label="${TAX}"] .app-group-toggle`, (b) => b.disabled),
    'and the heading does not open or close during a search',
  );
  await welcome.close();
  step('Allow all asks for one accounting kind in one prompt; sensitive kinds have no such button');
  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
