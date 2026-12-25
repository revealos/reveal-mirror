// End-to-end check of bringing in clients: from a spreadsheet of 520, again without repeats, and
// from a stand-in for Sodium that answers inside the test browser. Every client here is made up,
// and the columns are ones chosen for this test, not any maker's export.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifacts, launch, step } from './browser.mjs';

const KEY = 'made-up-key-for-this-test';
const SODIUM = 'https://api.sodiumhq.com';
const SENTA = 'https://example.senta.co/api/clients/v0example01';
/** Rows named by the titles of a saved list, as Senta's published description says. */
const SENTA_LIST = [
  ['Senta Example One', 120, 'Monthly'],
  ['Senta Example Two', 1200, 'Annually'],
  ['Senta Example Three', null, ''],
].map(([name, fee, paid]) => ({
  'Client name': name,
  State: 'Client',
  'Accounting fees': fee,
  'Payment method': paid,
  total: 98765.43,
}));
const { browser, id } = await launch();
const errors = [];
const url = (page) => `chrome-extension://${id}/${page}.html`;
const asked = [];
const elsewhere = [];

/** Sodium as its published description says it answers, with 60 made-up clients. */
function sodium(at) {
  if (at.pathname === '/tenants') return [{ code: 'acme', name: 'Acme' }];
  const offset = Number(at.searchParams.get('offset') ?? 0);
  if (at.pathname === '/tenants/acme/clients')
    return {
      data: Array.from({ length: Math.min(50, 60 - offset) }, (_, i) => ({
        code: `c${offset + i}`,
        // The first is also in the spreadsheet.
        name: offset + i === 0 ? 'Example Client 0001 Ltd' : `Sodium Example ${offset + i}`,
        type: 'PrivateLimitedCompany',
      })),
      hasMore: offset + 50 < 60,
    };
  if (at.pathname.endsWith('/businessdetails')) return { company: null, utr: 'private' };
  return {
    data: [
      {
        code: 's1',
        billableService: { code: 'p', name: 'Payroll' },
        billingFrequency: 'Monthly',
        effectivePrice: 75,
        overridePricing: true,
        pricingBasis: 'Fixed',
        status: 'Active',
        startDate: '2026-01-01T00:00:00',
      },
    ],
    hasMore: false,
  };
}

async function open(name) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const at = request.url();
    if (/^(chrome-extension|data|blob):/.test(at)) return request.continue();
    if (at === SENTA) {
      asked.push({ method: request.method(), at, key: request.headers()['x-auth'] });
      return request.respond({
        status: request.headers()['x-auth'] === KEY ? 200 : 401,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ docs: SENTA_LIST }),
      });
    }
    if (!at.startsWith(`${SODIUM}/`)) {
      elsewhere.push(at);
      return request.abort();
    }
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: cors });
    asked.push({ method: request.method(), at, key: request.headers()['x-api-key'] });
    return request.respond({
      status: request.headers()['x-api-key'] === KEY ? 200 : 401,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify(sodium(new URL(at))),
    });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(12_000);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(url(name));
  return page;
}
const button = async (page, words) => {
  const handle = await page.waitForFunction(
    (w) =>
      [...document.querySelectorAll('button, a.button, a.small-button')].find(
        (b) => b.textContent.trim().startsWith(w) && !b.disabled,
      ),
    { timeout: 10_000 },
    words,
  );
  await handle.click();
};
const heading = (page, words) =>
  page.waitForFunction((w) => document.querySelector('h1')?.textContent === w, {}, words);
const main = (page) => page.$eval('main', (e) => e.innerText);
/** Everything Mirror has stored, as text. */
const stored = (page) =>
  page.evaluate(async () => {
    const [{ name }] = await indexedDB.databases();
    const db = await new Promise((done) => {
      indexedDB.open(name).onsuccess = (e) => done(e.target.result);
    });
    const out = {};
    for (const s of db.objectStoreNames)
      out[s] = await new Promise((done) => {
        db.transaction(s).objectStore(s).getAll().onsuccess = (e) => done(e.target.result);
      });
    db.close();
    return out;
  });
const shot = (page, name) => page.screenshot({ path: join(artifacts, name), fullPage: true });

const clients = Array.from({ length: 520 }, (_, i) => {
  const n = String(i + 1).padStart(4, '0');
  return [
    n,
    `Example Client ${n} Ltd`,
    String(10_000_000 + i),
    i % 100 === 99 ? 'Archived' : 'Active',
    i % 7 === 0 ? '1800' : '',
    i % 10 === 0 ? '' : String(100 + i),
  ];
});
const sheet = join(artifacts, 'clients.csv');
writeFileSync(
  sheet,
  [
    [
      'Client ID',
      'Client name',
      'Company number',
      'Status',
      'Year end accounts annual fee',
      'Bookkeeping monthly fee',
    ],
    ...clients,
  ]
    .map((r) => r.join(','))
    .join('\r\n'),
);

try {
  step('Setup offers it and does not need it');
  const page = await open('welcome');
  await page.waitForSelector('.bring');
  await shot(page, 'clients-setup.png');
  await button(page, 'Bring in your clients');
  await heading(page, 'Bring in your clients');
  const broken = await page.$$eval('.logo img', async (all) => {
    await Promise.all(all.map((i) => i.decode().catch(() => undefined)));
    return all.filter((i) => i.naturalWidth === 0).map((i) => i.src);
  });
  assert.deepEqual(broken, [], 'every logo is shown');
  await shot(page, 'clients-start.png');
  await page.setViewport({ width: 390, height: 844 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'nothing is wider than a narrow window',
  );
  await shot(page, 'clients-start-narrow.png');
  await page.setViewport({ width: 1280, height: 900 });

  const upload = async (file) => {
    await button(page, 'Another spreadsheet');
    await heading(page, 'Another spreadsheet');
    await (await page.$('input[type=file]')).uploadFile(file);
    await heading(page, 'Check the columns');
  };

  step('520 clients from a spreadsheet');
  const began = Date.now();
  await upload(sheet);
  await shot(page, 'clients-columns.png');
  await button(page, 'Show the clients');
  await heading(page, 'Check your clients');
  await shot(page, 'clients-review.png');
  assert.equal((await stored(page)).clients.length, 0, 'nothing is stored before it is confirmed');
  await button(page, 'Confirm');
  await heading(page, 'Your clients are in');
  const took = Date.now() - began;
  console.log(
    `  ${took} ms from choosing the file to confirmed, without the person's reading time`,
  );
  assert(took < 15_000, `took ${took} ms`);
  let kept = await stored(page);
  assert.equal(kept.clients.length, 515, 'the five archived ones are left out');
  const fees = clients.filter((c) => c[3] === 'Active' && (c[4] || c[5])).length;
  assert.equal(kept.fees.length, fees, 'a client with no price has no fee, not a fee of nothing');
  const both = kept.clients.find((c) => c.label === 'Example Client 0008 Ltd');
  assert.equal(kept.fees.find((f) => f.orgKey === both.orgKey).feePence, 15_000 + 10_700);
  await shot(page, 'clients-done.png');

  step('the same file again changes nothing');
  await button(page, 'Bring in more');
  await button(page, 'Use a newer file');
  await heading(page, 'Another spreadsheet');
  await (await page.$('input[type=file]')).uploadFile(sheet);
  await heading(page, 'Check the columns');
  assert.match(await main(page), /as you confirmed them last time/);
  await button(page, 'Show the clients');
  await heading(page, 'Check your clients');
  assert.match(await main(page), /Nothing new\s*515/);
  await button(page, 'Confirm');
  await heading(page, 'Your clients are in');
  const after = await stored(page);
  assert.equal(after.clients.length, 515);
  assert.deepEqual(after.fees, kept.fees);
  assert.equal(after.facts.length, kept.facts.length);

  step('a wrong key is refused and nothing is kept');
  await button(page, 'Bring in more');
  await button(page, 'Sodium');
  await heading(page, 'Connect Sodium');
  assert.deepEqual(asked, [], 'nothing is asked before the owner presses');
  await page.type('#key', 'not-the-right-key');
  await button(page, 'Read my clients');
  await page.waitForSelector('#key-error');
  assert.match(await page.$eval('#key-error', (e) => e.textContent), /did not accept this key/);
  await shot(page, 'clients-sodium.png');

  step('60 clients from Sodium, one of them known');
  asked.length = 0;
  await page.$eval('#key', (e) => e.select());
  await page.type('#key', KEY);
  await button(page, 'Read my clients');
  await heading(page, 'Check your clients');
  assert.equal(asked.length, 1 + 2 + 2 + 60 + 60);
  assert(asked.every((a) => a.method === 'GET' && a.key === KEY && !a.at.includes(KEY)));
  const text = await main(page);
  assert.match(text, /For you to check\s*1\b/i);
  await shot(page, 'clients-sodium-review.png');
  await button(page, 'Confirm');
  await heading(page, 'Your clients are in');
  kept = await stored(page);
  assert.equal(kept.clients.length, 515 + 59);
  const known = kept.clients.find((c) => c.label === 'Example Client 0001 Ltd');
  assert.equal(
    kept.fees.find((f) => f.orgKey === known.orgKey).feePence,
    15_000,
    'the fee from the spreadsheet stays until the owner says otherwise',
  );
  assert(!JSON.stringify(kept).includes(KEY), 'the key is not written down');
  assert(!JSON.stringify(kept).includes('private'), 'nor anything Mirror does not need');

  step('Settings lists what was asked, and disconnecting forgets the key');
  const settings = await open('settings');
  await settings.waitForFunction(() => /api\.sodiumhq\.com/.test(document.body.innerText));
  assert.match(
    await settings.$eval('table', (e) => e.innerText),
    /Your client list, with 125 requests\s+Read/,
  );
  await settings.close();
  await page.bringToFront();
  await button(page, 'Bring in more');
  await page.waitForSelector('.source');
  await shot(page, 'clients-sources.png');
  await button(page, 'Disconnect');
  await page.waitForFunction(() => /no longer has the key/.test(document.body.innerText));
  const held = await page.evaluate(async () => JSON.stringify(await chrome.storage.session.get()));
  assert(!held.includes(KEY));

  step('removing an import takes out only what it brought in');
  await page.evaluate(() =>
    [...document.querySelectorAll('.source')]
      .find((s) => s.innerText.includes('Sodium'))
      .querySelector('.link.danger')
      .click(),
  );
  await button(page, 'Remove them');
  await page.waitForFunction(() =>
    /Removed what Sodium, Acme brought in/.test(document.body.innerText),
  );
  kept = await stored(page);
  assert.equal(kept.clients.length, 515);
  assert.equal(kept.fees.length, fees);

  step('a client list from Senta, with its columns confirmed');
  asked.length = 0;
  await page.evaluate(() => scrollTo(0, 0));
  await button(page, 'Senta');
  await heading(page, 'Connect Senta');
  await page.type('#list', 'https://example.senta.co/c/l/c0example01');
  await page.type('#key', KEY);
  await button(page, 'Read my clients');
  await page.waitForSelector('#key-error');
  assert.deepEqual(asked, [], 'a page that is no list is never asked for');
  await page.$eval('#list', (e) => e.select());
  await page.type('#list', 'https://example.senta.co/c/l/v0example01');
  assert.equal(await page.$eval('#key', (e) => e.value), KEY, 'the key is still in its box');
  await page.type('#key', 'wrong');
  await button(page, 'Read my clients');
  await page.waitForFunction(() => document.querySelector('#key[aria-invalid=true]'));
  assert.equal(await page.$('#list[aria-invalid=true]'), null, 'the address is not at fault');
  await page.$eval('#key', (e) => e.select());
  await page.type('#key', KEY);
  asked.length = 0;
  await shot(page, 'clients-senta.png');
  await button(page, 'Read my clients');
  await page.waitForFunction(() => /Show the clients/.test(document.body.innerText));
  assert.deepEqual(
    asked.map((a) => [a.method, a.at]),
    [['GET', SENTA]],
  );
  await shot(page, 'clients-senta-columns.png');
  await button(page, 'Back');
  await heading(page, 'Connect Senta');
  assert.equal(await page.$eval('#key', (e) => e.value), KEY, 'going back loses nothing');
  assert.match(await page.$eval('#list', (e) => e.value), /v0example01/);
  await button(page, 'Read my clients');
  await page.waitForFunction(() => /Show the clients/.test(document.body.innerText));
  await button(page, 'Show the clients');
  await heading(page, 'Check your clients');
  await shot(page, 'clients-senta-review.png');
  await button(page, 'Confirm');
  await heading(page, 'Your clients are in');
  kept = await stored(page);
  assert.equal(kept.clients.length, 515 + 3);
  const paid = (name) => {
    const { orgKey } = kept.clients.find((c) => c.label === name);
    return kept.fees.find((f) => f.orgKey === orgKey)?.feePence;
  };
  assert.equal(paid('Senta Example One'), 12_000);
  assert.equal(paid('Senta Example Two'), 10_000, 'a yearly fee is a twelfth of it a month');
  assert.equal(paid('Senta Example Three'), undefined, 'one it does not say is not known');
  assert(!JSON.stringify(kept).includes(KEY), 'the key is not written down');
  assert.doesNotMatch(JSON.stringify(kept), /98765\.?43/, 'nor the total Senta does not explain');
  await button(page, 'Bring in more');
  await page.waitForSelector('.source');
  // Its own address is known, so the key held until the browser closes is used again.
  await page.evaluate(() => scrollTo(0, 0));
  await button(page, 'Senta');
  await heading(page, 'Connect Senta');
  await page.type('#list', 'https://example.senta.co/c/l/v0example01');
  await page.waitForFunction(() => /still has the key/.test(document.body.innerText));
  await button(page, 'Back');
  await page.waitForSelector('.source');
  await button(page, 'Disconnect');
  await page.waitForFunction(() =>
    /deactivate the integration in Senta/.test(document.body.innerText),
  );

  await page.evaluate(() =>
    [...document.querySelectorAll('.source')]
      .find((s) => s.innerText.includes('Senta'))
      .querySelector('.link.danger')
      .click(),
  );
  await button(page, 'Remove them');
  await page.waitForFunction(() =>
    /Removed what Senta, example brought in: 3 clients/.test(document.body.innerText),
  );
  assert.equal((await stored(page)).clients.length, 515);

  step('the dashboard opens with the clients in it');
  const opened = Date.now();
  const dashboard = await open('dashboard');
  await dashboard.waitForSelector('.page-title, h1');
  console.log(`  ${Date.now() - opened} ms`);
  await shot(dashboard, 'clients-dashboard.png');

  step('someone who joined a practice cannot bring in clients');
  await page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('meta', 'readwrite');
          tx.objectStore('meta').put(
            { id: 'p', key: 'k', role: 'member', joinedAt: 1 },
            'practice',
          );
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
  );
  await page.bringToFront();
  await page.reload();
  await page.waitForFunction(() => /Only the owner of your practice/.test(document.body.innerText));
  assert.equal(await page.$('input[type=file], .choice'), null);
  // What was brought in before can still be taken away.
  await button(page, 'Remove');
  await button(page, 'Remove them');
  await page.waitForFunction(() => /brought in: 515 clients/.test(document.body.innerText));
  assert.deepEqual((await stored(page)).clients, []);

  assert.deepEqual(errors, []);
  assert.deepEqual(elsewhere, [], `asked elsewhere: ${elsewhere.join(', ')}`);
  console.log('✓ clients brought in, matched, read again, disconnected and removed');
} finally {
  await browser.close();
}
