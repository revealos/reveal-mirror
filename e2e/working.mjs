// End-to-end check of saying who work is for and what it is, in an application that shows Mirror
// neither: from the panel while working, and from the dashboard afterwards. Also of time in use
// outside the allowed applications, which can be added as work. Run by `pnpm e2e`.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';
import { loadExample } from './load-example.mjs';

const MIN = 60_000;
const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=MAP example.engager.app 127.0.0.1:${port}, MAP other.test 127.0.0.1:${port}, MAP go.xero.com 127.0.0.1:${port}, MAP app.dext.com 127.0.0.1:${port}`,
  TRUST_STAND_IN,
]);
const problems = [];

/** Runs `look` on the panel, which is closed to the page and so is reached as developer tools do. */
const inPanel = async (page, look, arg) => {
  const cdp = await page.createCDPSession();
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node) =>
      node.nodeName === 'MIRROR-PANEL'
        ? node
        : (node.children ?? []).reduce((hit, child) => hit ?? find(child), null);
    const host = find(root);
    if (!host) return null;
    const { object } = await cdp.send('DOM.resolveNode', {
      backendNodeId: host.shadowRoots[0].backendNodeId,
    });
    const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: look.toString(),
      arguments: [{ value: arg }],
      returnByValue: true,
    });
    assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description);
    return result.value;
  } finally {
    await cdp.detach();
  }
};
const words = (page) =>
  inPanel(page, function () {
    const seen = this.querySelector('.now');
    return seen ? seen.innerText.replace(/\s+/g, ' ') : '';
  });
const until = async (page, wanted) => {
  let last;
  for (let i = 0; i < 40; i++) {
    last = await words(page);
    if (last?.includes(wanted)) return last;
    await sleep(250);
  }
  assert.fail(`the panel never said "${wanted}". It said: ${last}`);
};
/** Chooses the option with these words in the list with this label. */
const choose = (page, label, option) =>
  inPanel(
    page,
    function ([label, option]) {
      const list = this.querySelector(`select[aria-label="${label}"]`);
      const found = [...list.options].find((o) => o.textContent === option);
      if (!found)
        throw new Error(`no "${option}" in ${[...list.options].map((o) => o.textContent)}`);
      list.value = found.value;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [label, option],
  );
const press = (page, name) =>
  inPanel(
    page,
    function (name) {
      [...this.querySelectorAll('button')].find((b) => b.textContent === name).click();
    },
    name,
  );
const CLIENT = 'Client you are working on';
const TASK = 'What you are doing';

try {
  const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
  const openPanel = async (url) =>
    worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['/panel.js'] });
    }, url);
  const log = () =>
    worker.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open('mirror');
          open.onsuccess = () => {
            const all = open.result
              .transaction('observations')
              .objectStore('observations')
              .getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(all.result);
            };
          };
        }),
    );
  const page = (await browser.pages())[0] ?? (await browser.newPage());
  await page.setViewport({ width: 1100, height: 700, deviceScaleFactor: 2 });
  await page.bringToFront();
  const ENGAGER = 'https://example.engager.app/*';
  const picture = (name) =>
    page.screenshot({
      path: join(artifacts, `working-${name}.png`),
      clip: { x: 760, y: 0, width: 340, height: 520 },
    });

  step('the panel asks who the work is for, where the page does not say');
  await page.goto('https://example.engager.app/home');
  await sleep(2500);
  await openPanel(ENGAGER);
  await until(page, 'Who is this for?');
  await picture('first');

  step('a client Mirror does not have is added by name, with the task, in one go');
  assert.equal(
    await inPanel(page, function () {
      return this.querySelector('.say').disabled;
    }),
    true,
    'nothing to save yet',
  );
  await inPanel(page, function () {
    this.querySelector('.new-client').focus();
  });
  await page.keyboard.type('Harbour Bakery Ltd');
  await choose(page, TASK, 'Sales');
  await sleep(2500);
  await press(page, 'Save');
  const said = await until(page, 'Harbour Bakery Ltd');
  await picture('said');
  assert.match(said, /Now · Engager · Sales/);

  step('it holds on the next page there, and a page that shows a client speaks for itself');
  await page.goto('https://example.engager.app/invoices');
  await sleep(2500);
  await openPanel(ENGAGER);
  assert.match(await until(page, 'Harbour Bakery Ltd'), /Now · Engager · Sales/);
  await page.goto('https://go.xero.com/app/!AAAA!/bank/reconcile');
  await sleep(2500);
  await openPanel('https://go.xero.com/*');
  assert.doesNotMatch(await until(page, 'Client 002'), /Harbour|Who is this for/);
  await picture('shown');

  step('the task alone can be changed there, and never the client');
  await press(page, 'Change task');
  assert.equal(
    await inPanel(
      page,
      function (label) {
        return this.querySelector(`select[aria-label="${label}"]`);
      },
      CLIENT,
    ),
    null,
  );
  await choose(page, TASK, 'Reports');
  await press(page, 'Save');
  assert.match(await until(page, 'Xero · Reports'), /Client 002/);

  step('another application asks again, with the client just worked on suggested');
  await page.goto('https://app.dext.com/costs/inbox');
  await sleep(2500);
  await openPanel('https://app.dext.com/*');
  await until(page, 'Who is this for?');
  assert.equal(
    await inPanel(
      page,
      function (label) {
        return this.querySelector(`select[aria-label="${label}"]`).selectedOptions[0].textContent;
      },
      CLIENT,
    ),
    'Client 002',
  );
  await picture('suggested');
  // A panel left open over another page is not given the list.
  const other = await browser.newPage();
  await other.goto('https://go.xero.com/app/!AAAA!/bank/reconcile');
  await sleep(1500);
  await page.bringToFront();
  await sleep(1500);
  const given = (url) =>
    worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => chrome.runtime.sendMessage({ type: 'panel-state' }),
      });
      return { app: result.summary.current?.provider, clients: result.clients };
    }, url);
  assert.deepEqual(await given('https://go.xero.com/*'), { app: 'dext', clients: null });
  assert.equal((await given('https://app.dext.com/*')).clients.length, 2);
  await other.close();
  await page.bringToFront();
  await sleep(1000);
  await choose(page, CLIENT, 'Harbour Bakery Ltd');
  await press(page, 'Save');
  await until(page, 'Harbour Bakery Ltd');

  step('Engager’s own page for a client is read, and needs no answer');
  await page.goto('https://example.engager.app/clients/hub/1234/messages');
  await sleep(2500);
  await openPanel(ENGAGER);
  assert.match(await until(page, 'Client 003'), /Engager · Email and calls/);
  await picture('engager-client');

  step('a site that is not allowed is noted as that alone, and minutes there are still checked');
  await page.goto('https://other.test/private/page');
  await sleep(1500);
  const elsewhere = (await log()).filter((o) => o.kind === 'context').at(-1);
  assert.equal(elsewhere.provider, null);
  assert.equal(elsewhere.orgKey, null);
  const since = Date.now();
  let checked;
  for (let i = 0; i < 70 && !checked; i++) {
    await sleep(1000);
    checked = (await log()).find((o) => o.kind === 'checkpoint' && o.ts > since);
  }
  assert(checked, 'no check-in was kept while on a site that is not allowed');
  assert.deepEqual(
    Object.keys(checked).filter((key) => !['kind', 'ts', 'v', 'input', 'id', 'seq'].includes(key)),
    [],
  );

  step('nothing kept names the client, the site or the address');
  const kept = await log();
  const statements = kept.filter((o) => o.kind === 'working');
  assert.equal(statements.length, 3);
  assert.doesNotMatch(
    JSON.stringify(kept),
    /harbour|https|engager\.app|invoices|1234|other\.test|private/i,
  );
  await page.keyboard.press('Escape');

  // ---- Afterwards, on the dashboard ----
  const NOW = new Date(2026, 10, 12, 17).getTime();
  const NINE = new Date(2026, 10, 12, 9).getTime();
  const dash = await browser.newPage();
  dash.setDefaultTimeout(15_000);
  await dash.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
  dash.on('pageerror', (e) => problems.push(e.message));
  dash.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await dash.evaluateOnNewDocument((now) => {
    const Real = Date;
    const ahead = now - Real.now();
    globalThis.Date = class extends Real {
      constructor(...args) {
        if (args.length) super(...args);
        else super(Real.now() + ahead);
      }
      static now() {
        return Real.now() + ahead;
      }
    };
  }, NOW);
  await dash.goto(`chrome-extension://${id}/dashboard.html`);
  await dash.waitForSelector('h1');
  await dash.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const stores = ['observations', 'resolutions', 'facts', 'clients'];
          const tx = open.result.transaction(stores, 'readwrite');
          for (const s of stores) tx.objectStore(s).clear();
          tx.oncomplete = () => resolve(open.result.close());
        };
      }),
  );
  // Three hours: five minutes in an application that never shows the client, then four on a site
  // that is not allowed, over and over.
  const context = (ts, tabId, provider, workflow) => ({
    kind: 'context',
    ts,
    tabId,
    provider,
    orgKey: null,
    workflow,
    source: 'none',
    v: 4,
    taskSource: provider ? 'address' : 'none',
  });
  const observations = [
    { kind: 'lifecycle', ts: NINE, event: 'sw-start' },
    { kind: 'idle', ts: NINE, state: 'active' },
    context(NINE, 1, 'taxdome', 'practice'),
    context(NINE, 2, null, 'other'),
    ...Array.from({ length: 20 }, (_, k) => [
      { kind: 'activeTab', ts: NINE + k * 9 * MIN, tabId: 1 },
      { kind: 'activeTab', ts: NINE + (k * 9 + 5) * MIN, tabId: 2 },
    ]).flat(),
    ...Array.from({ length: 180 }, (_, m) => ({
      kind: 'checkpoint',
      ts: NINE + (m + 1) * MIN,
      v: 4,
      input: true,
    })),
  ];
  await loadExample(dash, {
    observations,
    facts: [],
    clients: [{ orgKey: 'xero.example-a', ref: 1, firstSeen: 0, label: 'Alder Joinery' }],
    fees: [],
    meta: {},
  });
  await dash.reload();
  await dash.waitForSelector('.checks > li');
  const card = async () =>
    dash.evaluateHandle(() =>
      [...document.querySelectorAll('section')].find(
        (s) => s.querySelector('h2')?.textContent === 'To check',
      ),
    );
  const says = (text) =>
    dash
      .waitForFunction(
        (t) => document.body.innerText.replace(/\s+/g, ' ').toLowerCase().includes(t.toLowerCase()),
        {},
        text,
      )
      .catch(async () =>
        assert.fail(
          `never said "${text}": ${await dash.evaluate(() => [...document.querySelectorAll('.elsewhere-part, .elsewhere-part p')].map((e) => e.innerText.slice(0, 300)).join(' | '))}`,
        ),
      );
  const pick = async (label, option) =>
    dash.evaluate(
      ([label, option]) => {
        const list = document.querySelector(`select[aria-label^="${label}"]`);
        list.value = [...list.options].find((o) => o.textContent === option).value;
        list.dispatchEvent(new Event('change', { bubbles: true }));
      },
      [label, option],
    );
  const clickIn = (within, name) =>
    dash.evaluate(
      ([within, name]) => {
        const [box] = document.querySelectorAll(within);
        [...box.querySelectorAll('button')].find((b) => b.textContent === name).click();
      },
      [within, name],
    );

  step('the dashboard asks for client and task together, and shows the time it could not see');
  await says('1h 40m TaxDome');
  await says('You were active for 1h 20m more, outside the applications you allowed.');
  await (await card()).screenshot({ path: join(artifacts, 'working-dashboard.png') });

  step('one press keeps both, and one takes them back');
  await pick('Client for 1h 40m', 'Alder Joinery');
  await pick('Task for 1h 40m', 'Sales');
  await (await card()).screenshot({ path: join(artifacts, 'working-dashboard-chosen.png') });
  await clickIn('.checks > li', 'Save');
  await says('Saved 1h 40m.');
  await says('Nothing to check.');
  const table = () => dash.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  assert.match(await table(), /Sales 1h 40m/i);
  await clickIn('.done-line', 'Undo');
  await says('1h 40m TaxDome');
  assert.match(await table(), /Practice work 1h 40m/i);
  await pick('Client for 1h 40m', 'Alder Joinery');
  await pick('Task for 1h 40m', 'Sales');
  await clickIn('.checks > li', 'Save');
  await says('Saved 1h 40m.');

  step('time outside the applications is added with a client and a task, once');
  const adding = () =>
    dash.$eval('.elsewhere-part button[type="submit"]', (button) => !button.disabled);
  assert.equal(await adding(), false, 'nothing is added until both are chosen');
  await pick('Client for 1h 20m', 'Alder Joinery');
  await pick('What 1h 20m', 'Sales');
  // Pressed twice in a row, it is added once.
  await dash.evaluate(() => {
    const add = document.querySelector('.elsewhere-part button[type="submit"]');
    add.click();
    add.click();
  });
  await says('Added 1h 20m.');
  assert.equal(await dash.$('.elsewhere-part'), null, 'it is not asked about again');
  assert.match(await table(), /3h 00m/);
  await (await card()).screenshot({ path: join(artifacts, 'working-dashboard-done.png') });
  await dash.goto(`chrome-extension://${id}/week.html?week=this`);
  await dash.waitForSelector('.week-grid');
  assert.match(await table(), /Alder Joinery.*3h 00m/);
  await dash.screenshot({ path: join(artifacts, 'working-week.png') });

  assert.deepEqual(problems, []);
  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
