// End-to-end check of the built extension in a real Chrome:
//   pnpm e2e
// Loads the test build, browses a stand-in for Xero's address structure, stops the background
// worker part-way, and checks what was recorded. Set CHROME_PATH to use another Chrome binary.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { buildIntervals, rollup } from '../packages/core/src/index.ts';
import { startFakeXero } from './fake-xero.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extensionPath = join(root, 'apps/extension/.output-e2e/chrome-mv3');
const artifacts = join(root, 'e2e/.artifacts');
mkdirSync(artifacts, { recursive: true });

const chromePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (text) => console.log(`· ${text}`);

const { server, port } = await startFakeXero();
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: !process.env.HEADFUL,
  pipe: true,
  enableExtensions: true,
  args: [
    `--host-resolver-rules=MAP go.xero.com 127.0.0.1:${port}, MAP reporting.xero.com 127.0.0.1:${port}, MAP other.test 127.0.0.1:${port}`,
    '--ignore-certificate-errors',
    '--no-first-run',
    '--window-size=1280,900',
    // CI runners do not allow Chrome's sandbox; local runs keep it.
    ...(process.env.CI ? ['--no-sandbox'] : []),
  ],
});

try {
  const extension = await browser.installExtension(extensionPath);
  const id = typeof extension === 'string' ? extension : extension.id;
  step(`extension loaded (${id})`);
  await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`),
  );
  await sleep(1500);

  // Opens the popup in a background tab, so the tab being measured stays active, as it does when
  // the real popup opens from the toolbar.
  const browserCdp = await browser.target().createCDPSession();
  const snapPopup = async (name) => {
    const { targetId } = await browserCdp.send('Target.createTarget', {
      url: `chrome-extension://${id}/popup.html`,
      background: true,
    });
    const target = await browser.waitForTarget((t) => t._targetId === targetId);
    const page = await target.page();
    await page.setViewport({ width: 360, height: 400, deviceScaleFactor: 2 });
    await page.reload({ waitUntil: 'load' });
    await sleep(800);
    await page.screenshot({ path: join(artifacts, `popup-${name}.png`) });
    await page.close();
  };

  const tabA = (await browser.pages())[0] ?? (await browser.newPage());
  await tabA.bringToFront();

  step('client A: page with the organisation in the address');
  await tabA.goto('https://go.xero.com/app/!AAAA!/homepage');
  await sleep(12_000);

  step('client A: legacy bank reconciliation page, organisation read from the navigation link');
  await tabA.goto('https://go.xero.com/BankRec/BankRec.aspx?accountID=1');
  await sleep(12_000);
  await snapPopup('on-client');

  step('stopping the background worker');
  const ext = await browser.newPage();
  const extCdp = await ext.createCDPSession();
  await extCdp.send('ServiceWorker.enable');
  await extCdp.send('ServiceWorker.stopAllWorkers');
  await ext.close();
  await tabA.bringToFront();
  await sleep(2000);

  step('client B in a second tab, then reports');
  const tabB = await browser.newPage();
  await tabB.bringToFront();
  await tabB.goto('https://go.xero.com/app/!BBBB!/bills/list/draft');
  await sleep(10_000);
  await tabB.goto('https://reporting.xero.com/!BBBB!/v1/Run/1200');
  await sleep(8_000);

  step('a Xero page that shows no organisation at all');
  await tabB.goto('https://go.xero.com/no-nav');
  await sleep(8_000);
  await snapPopup('to-check');

  step('a site that is not enabled');
  await tabB.goto('https://other.test/anything');
  await sleep(6_000);
  await snapPopup('elsewhere');

  step('reading what the extension stored');
  const popup = await browser.newPage();
  await popup.setViewport({ width: 360, height: 520, deviceScaleFactor: 2 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const stored = await popup.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['observations', 'clients'], 'readonly');
          const obs = tx.objectStore('observations').getAll();
          const clients = tx.objectStore('clients').getAll();
          tx.oncomplete = () => resolve({ observations: obs.result, clients: clients.result });
        };
      }),
  );
  const session = await popup.evaluate(() => chrome.storage.session.get(null));
  writeFileSync(join(artifacts, 'stored.json'), JSON.stringify({ ...stored, session }, null, 2));

  // ---- Checks ----
  const everything = JSON.stringify({ stored, session });
  for (const secret of [
    '!AAAA!',
    '!BBBB!',
    'AAAA',
    'BBBB',
    'BankRec',
    'accountID',
    'other.test',
    'xero.com',
  ]) {
    assert(!everything.includes(secret), `stored data must not contain "${secret}"`);
  }
  step('no organisation codes, addresses or hosts in storage');

  const kinds = new Set(stored.observations.map((o) => o.kind));
  for (const k of ['lifecycle', 'focus', 'activeTab', 'idle', 'context']) {
    assert(kinds.has(k), `expected ${k} observations`);
  }
  const starts = stored.observations.filter(
    (o) => o.kind === 'lifecycle' && o.event === 'sw-start',
  );
  assert(starts.length >= 2, 'the worker restart should be recorded');
  step(`worker restarted and resumed (${starts.length} starts recorded)`);

  const sources = new Set(
    stored.observations.filter((o) => o.kind === 'context').map((o) => o.source),
  );
  assert(sources.has('url') && sources.has('page'), 'organisation read from both address and page');

  assert.equal(stored.clients.length, 2, 'two clients');
  const intervals = buildIntervals(stored.observations);
  const first = Math.min(...stored.observations.map((o) => o.ts));
  const r = rollup(intervals, first, Date.now());
  const byRef = new Map(stored.clients.map((c) => [c.orgKey, c.ref]));
  const perClient = Object.fromEntries(
    [...r.byClient].map(([k, ms]) => [`Client ${byRef.get(k)}`, Math.round(ms / 1000)]),
  );
  const byWorkflow = Object.fromEntries(
    [...r.byWorkflow].map(([k, ms]) => [k, Math.round(ms / 1000)]),
  );
  const attributions = Object.fromEntries(
    ['observed', 'inferred', 'unknown'].map((a) => [
      a,
      Math.round(
        intervals.filter((i) => i.attribution === a).reduce((s, i) => s + i.end - i.start, 0) /
          1000,
      ),
    ]),
  );
  const summary = {
    activeSeconds: Math.round(r.activeMs / 1000),
    placedSeconds: Math.round(r.placedMs / 1000),
    toCheckSeconds: Math.round(r.toCheckMs / 1000),
    perClient,
    byWorkflow,
    attributions,
  };
  console.log(JSON.stringify(summary, null, 2));
  writeFileSync(join(artifacts, 'summary.json'), JSON.stringify(summary, null, 2));

  assert(summary.activeSeconds > 40, 'active time recorded');
  assert(Object.keys(perClient).length === 2, 'time placed on both clients');
  assert(attributions.inferred > 0, 'the page without an organisation is inferred, not placed');
  // The last 6 seconds were on a site that is not enabled and must not be counted at all.
  assert(
    attributions.inferred <= 10,
    `time on a site that is not enabled was counted (${attributions.inferred}s inferred)`,
  );
  assert((byWorkflow.bank_reconciliation ?? 0) > 5, 'bank reconciliation time recorded');
  assert((byWorkflow.reporting ?? 0) > 3, 'reporting time recorded');

  await popup.reload();
  await sleep(800);
  await popup.screenshot({ path: join(artifacts, 'popup.png') });
  const dashboard = await browser.newPage();
  await dashboard.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
  await sleep(1200);
  await dashboard.screenshot({ path: join(artifacts, 'dashboard.png'), fullPage: true });
  step(`screenshots in ${artifacts}`);
  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
