// End-to-end check of the panel Mirror shows over a page:
//   pnpm e2e
// The toolbar button cannot be clicked from a test, so the test puts the panel's script into the
// page the same way the button does.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=MAP go.xero.com 127.0.0.1:${port}, MAP other.test 127.0.0.1:${port}`,
  TRUST_STAND_IN,
]);

try {
  const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
  const tabId = (pattern) =>
    worker.evaluate(async (url) => (await chrome.tabs.query({ url }))[0].id, pattern);
  const click = (id) =>
    worker.evaluate(
      (tab) => chrome.scripting.executeScript({ target: { tabId: tab }, files: ['/panel.js'] }),
      id,
    );

  const page = (await browser.pages())[0] ?? (await browser.newPage());
  await page.setViewport({ width: 1280, height: 760, deviceScaleFactor: 2 });
  await page.bringToFront();

  step('the toolbar button has no popup of its own');
  assert.equal(await worker.evaluate(() => chrome.action.getPopup({})), '');
  await page.goto('https://go.xero.com/app/!AAAA!/homepage');
  // Something busy behind the panel, so the screenshot shows the glass.
  await page.evaluate(() => {
    // Built with style properties: the page forbids style attributes, like a strict real site.
    const el = (css, parent = document.body, text = '') => {
      const node = document.createElement('div');
      node.style.cssText = css;
      node.textContent = text;
      parent.append(node);
      return node;
    };
    document.body.style.cssText = 'margin:0;font:15px system-ui;background:#eef1f5';
    el('background:#1c52de;height:64px');
    const grid = el('display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:24px');
    for (const colour of ['#13b5ea', '#ff6b9d', '#7c4dff', '#ffb020', '#22c55e', '#13b5ea']) {
      const card = el('background:#fff;border-radius:10px;padding:18px;height:180px', grid);
      el('font-weight:700', card, 'Bank account');
      el('margin:10px 0', card, 'Reconcile 14 items');
      el(`background:${colour};height:70px;border-radius:8px`, card);
    }
  });
  await sleep(2500);
  const xero = await tabId('https://go.xero.com/*');

  step('the panel opens over the page');
  await click(xero);
  await sleep(2500);
  assert.ok(await page.$('mirror-panel'), 'panel shown');
  await page.screenshot({ path: join(artifacts, 'panel.png') });
  await page.screenshot({
    path: join(artifacts, 'panel-close-up.png'),
    clip: { x: 900, y: 0, width: 380, height: 440 },
  });

  step('Escape closes it, and so does clicking the page');
  await page.keyboard.press('Escape');
  await sleep(300);
  assert.equal(await page.$('mirror-panel'), null, 'Escape closes the panel');
  await click(xero);
  await sleep(500);
  await page.mouse.click(200, 400);
  await sleep(300);
  assert.equal(await page.$('mirror-panel'), null, 'clicking outside closes the panel');

  step('a second click closes it');
  await click(xero);
  await sleep(300);
  assert.ok(await page.$('mirror-panel'), 'first click opens');
  await click(xero);
  await sleep(300);
  assert.equal(await page.$('mirror-panel'), null, 'second click closes');

  step('a client is named from the panel');
  /** Runs `look` on the panel, which is closed to the page and so is reached as developer tools do. */
  const inPanel = async (look, arg) => {
    const cdp = await page.createCDPSession();
    try {
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      const find = (node) =>
        node.nodeName === 'MIRROR-PANEL'
          ? node
          : (node.children ?? []).reduce((hit, child) => hit ?? find(child), null);
      const { object } = await cdp.send('DOM.resolveNode', {
        backendNodeId: find(root).shadowRoots[0].backendNodeId,
      });
      const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: look.toString(),
        arguments: [{ value: arg }],
        returnByValue: true,
      });
      assert.equal(exceptionDetails, undefined);
      return result.value;
    } finally {
      await cdp.detach();
    }
  };
  /** The client's line: its words, or what is in the box when that is open. */
  const line = () =>
    inPanel(function () {
      const row = this.querySelector('.now-client');
      const box = row.querySelector('input');
      const rest = [...row.children].filter((e) => e !== box).map((e) => e.textContent);
      return box ? { box: box.value, hint: box.placeholder, rest } : { rest };
    });
  const lineBecomes = async (wanted) => {
    let last;
    for (let i = 0; i < 24; i++) {
      last = await line();
      if (JSON.stringify(last) === JSON.stringify(wanted)) return;
      await sleep(250);
    }
    assert.deepEqual(last, wanted);
  };
  const press = (words) =>
    inPanel(function (words) {
      [...this.querySelectorAll('.now-client button')].find((b) => b.textContent === words).click();
    }, words);
  const open = (name) => ({ box: name, hint: 'Client name', rest: ['Save', 'Cancel'] });
  // Stands in for an application with shortcut keys, and a dialog that holds on to the keyboard.
  await page.evaluate(() => {
    window.heard = [];
    const field = document.createElement('input');
    field.id = 'field';
    document.body.append(field);
    const hold = (event) => {
      const to = event.type === 'focusout' ? event.relatedTarget : event.target;
      if (to && to !== field) field.focus();
    };
    for (const first of [true, false]) {
      document.addEventListener('focusin', hold, first);
      document.addEventListener('focusout', hold, first);
    }
    field.focus();
    for (const type of ['keydown', 'keypress', 'keyup', 'input']) {
      document.addEventListener(type, () => window.heard.push(type));
      document.addEventListener(type, () => window.heard.push(`${type} first`), true);
    }
  });
  await click(xero);
  await sleep(1000);
  await lineBecomes({ rest: ['Client 001'] });
  await press('Client 001');
  await lineBecomes(open(''));
  await page.keyboard.type('Harbour Bakery');
  await sleep(2500);
  await lineBecomes(open('Harbour Bakery'));
  await page.keyboard.press('Enter');
  await lineBecomes({ rest: ['Client 001', 'Harbour Bakery'] });
  assert.deepEqual(
    (await page.evaluate(() => window.heard)).filter((type) => type !== 'input first'),
    [],
    'the page acted on what was typed',
  );
  assert.equal(await page.$eval('#field', (f) => f.value), '', 'the page took what was typed');

  step('Escape and Cancel leave the name as it was, and an empty box takes it away');
  await press('Client 001');
  await page.keyboard.type(' and more');
  await lineBecomes(open('Harbour Bakery and more'));
  await page.keyboard.press('Escape');
  await lineBecomes({ rest: ['Client 001', 'Harbour Bakery'] });
  await press('Client 001');
  await page.keyboard.type('!');
  await press('Cancel');
  await lineBecomes({ rest: ['Client 001', 'Harbour Bakery'] });
  await press('Client 001');
  for (const _ of 'Harbour Bakery') await page.keyboard.press('Backspace');
  await press('Save');
  await lineBecomes({ rest: ['Client 001'] });

  step('the box and its text stay while another tab is looked at');
  await press('Client 001');
  await page.keyboard.type('Harbour');
  const other = await browser.newPage();
  await other.goto('https://go.xero.com/app/!BBBB!/homepage');
  await sleep(5000);
  await page.bringToFront();
  await sleep(2500);
  await lineBecomes(open('Harbour'));
  await page.keyboard.type(' Bak');
  await lineBecomes(open('Harbour Bak'));
  await other.close();

  step('the box is put away while the page shows another client, and comes back with its text');
  await page.evaluate(() => history.pushState(null, '', '/app/!BBBB!/homepage'));
  await lineBecomes({ rest: ['Client 002'] });
  await page.evaluate(() => history.pushState(null, '', '/app/!AAAA!/homepage'));
  await lineBecomes(open('Harbour Bak'));
  await press('Cancel');
  await page.evaluate(() => history.pushState(null, '', '/app/!BBBB!/homepage'));
  await lineBecomes({ rest: ['Client 002'] });
  await page.keyboard.press('Escape');
  await sleep(300);
  assert.equal(await page.$('mirror-panel'), null, 'Escape closes the panel again');

  step('the popup names a client too');
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await page.bringToFront();
  // Asked on a timer: Chrome does not draw a tab that is behind another.
  const patiently = { timeout: 15_000, polling: 250 };
  await popup.waitForFunction(() => document.querySelector('.client-number'), patiently);
  await popup.evaluate(() => document.querySelector('.client-number').click());
  await popup.type('.name-box input', 'Alder Joinery');
  await popup.evaluate(() => document.querySelector('.name-box .save').click());
  await popup.waitForFunction(
    () => document.querySelector('.now-client').textContent === 'Client 002Alder Joinery',
    patiently,
  );

  step('a slow save leaves a box opened after it alone');
  // Keeps the client records busy for a while, so the save has to wait its turn.
  await popup.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('mirror');
      open.onsuccess = () => resolve(open.result);
    });
    const store = db.transaction('clients', 'readwrite').objectStore('clients');
    const until = Date.now() + 2500;
    window.held = new Promise((resolve) => {
      const hold = () => {
        store.count().onsuccess = () => (Date.now() < until ? hold() : resolve(db.close()));
      };
      hold();
    });
  });
  const pressIn = (selector) => popup.evaluate((s) => document.querySelector(s).click(), selector);
  await pressIn('.client-number');
  await popup.type('.name-box input', ' Ltd');
  await pressIn('.name-box .save');
  await pressIn('.name-box .mark:not(.save)');
  await popup.waitForFunction(() => document.querySelector('.client-number'), patiently);
  await pressIn('.client-number');
  await popup.type('.name-box input', '?');
  await popup.evaluate(() => window.held.then(() => {}));
  await sleep(1500);
  assert.match(await popup.$eval('.name-box input', (box) => box.value), /\?/);

  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
