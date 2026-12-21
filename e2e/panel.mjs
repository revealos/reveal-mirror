// End-to-end check of the panel Mirror shows over a page:
//   pnpm e2e
// The toolbar button cannot be clicked from a test, so the test puts the panel's script into the
// page the same way the button does.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const { server, port } = await startFakeXero();
const { browser } = await launch([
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

  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
