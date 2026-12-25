// End-to-end check of the built extension in a real Chrome:
//   pnpm e2e
// Loads the test build, browses a stand-in for Xero's address structure, stops the background
// worker part-way, and checks what was recorded.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIntervals, rollup } from '../packages/core/src/index.ts';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=MAP go.xero.com 127.0.0.1:${port}, MAP reporting.xero.com 127.0.0.1:${port}, MAP other.test 127.0.0.1:${port}`,
  TRUST_STAND_IN,
]);

try {
  step(`extension loaded (${id})`);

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
    // Chrome sizes the popup window to the page, which is 272 pixels wide.
    await page.setViewport({ width: 272, height: 600, deviceScaleFactor: 2 });
    await page.reload({ waitUntil: 'load' });
    await sleep(800);
    const height = await page.evaluate(() =>
      Math.ceil(document.body.getBoundingClientRect().height),
    );
    await page.screenshot({
      path: join(artifacts, `popup-${name}.png`),
      clip: { x: 0, y: 0, width: 272, height },
    });
    await page.close();
  };

  // Reads the log and the clients from one of Mirror's own pages.
  const readLog = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('mirror');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(['observations', 'clients'], 'readonly');
            const obs = tx.objectStore('observations').getAll();
            const clients = tx.objectStore('clients').getAll();
            tx.oncomplete = () => {
              open.result.close();
              resolve({ observations: obs.result, clients: clients.result });
            };
          };
        }),
    );

  const INVOICE_ID = '1f0c9d2e-4b5a-4c3d-9e8f-0a1b2c3d4e5f';
  const tabA = (await browser.pages())[0] ?? (await browser.newPage());
  await tabA.bringToFront();

  step('client A: page with the organisation in the address');
  await tabA.goto('https://go.xero.com/app/!AAAA!/homepage');
  await sleep(12_000);

  step('client A: legacy bank reconciliation page, organisation read from the navigation link');
  await tabA.goto('https://go.xero.com/BankRec/BankRec.aspx?accountID=1');
  await sleep(12_000);
  await snapPopup('on-client');

  step('marking the task in front of the person as done from the popup');
  {
    const { targetId } = await browserCdp.send('Target.createTarget', {
      url: `chrome-extension://${id}/popup.html`,
      background: true,
    });
    const target = await browser.waitForTarget((t) => t._targetId === targetId);
    const page = await target.page();
    await page.waitForSelector('.mark');
    const marked = await page.evaluate(() => {
      const done = [...document.querySelectorAll('.mark')].find((b) => b.textContent === 'Done');
      done?.click();
      return Boolean(done);
    });
    assert(marked, 'the popup offers Done for the client in front of the person');
    await sleep(800);
    await page.close();
  }

  step('pausing from the popup: it says when measuring starts again, and Resume ends it');
  {
    const { targetId } = await browserCdp.send('Target.createTarget', {
      url: `chrome-extension://${id}/popup.html`,
      background: true,
    });
    const target = await browser.waitForTarget((t) => t._targetId === targetId);
    const page = await target.page();
    await page.waitForSelector('.actions button');
    const click = (label) =>
      page.evaluate((text) => {
        const b = [...document.querySelectorAll('.actions button')].find(
          (x) => x.textContent === text,
        );
        b?.click();
        return Boolean(b);
      }, label);
    assert(await click('Pause'), 'the popup offers Pause');
    await sleep(1500);
    const until = await page.evaluate(
      async () => (await chrome.storage.local.get('paused')).paused,
    );
    assert(
      typeof until === 'number' &&
        until - Date.now() > 55 * 60_000 &&
        until - Date.now() <= 60 * 60_000,
      'a pause ends by itself within the hour',
    );
    const alarm = await page.evaluate(() => chrome.alarms.get('mirror-resume'));
    assert(alarm && Math.abs(alarm.scheduledTime - until) < 1000, 'measuring is set to resume');
    const line = await page.evaluate(() => document.querySelector('.now-line')?.textContent ?? '');
    assert(/^Paused until \d\d:\d\d$/.test(line.trim()), `says when it resumes: ${line}`);

    step('while paused: another client, a second tab and a worker restart leave no trace');
    const before = await readLog(page);
    const pausedAt = before.observations.findLast((o) => o.event === 'pause')?.ts;
    assert(pausedAt, 'the pause itself is noted');
    await tabA.goto('https://go.xero.com/app/!DDDD!/bills/list/draft');
    await sleep(1500);
    const cdp = await page.createCDPSession();
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    const other = await browser.newPage();
    await other.goto('https://go.xero.com/app/!EEEE!/contacts');
    await sleep(3000);
    await other.close();
    await tabA.bringToFront();
    await tabA.goto('https://go.xero.com/app/!AAAA!/homepage');
    // The page open when measuring starts again shows no client.
    await tabA.goto('https://go.xero.com/no-nav');
    await sleep(2500);
    const during = await readLog(page);
    const noted = during.observations.filter((o) => o.ts >= pausedAt);
    assert.deepEqual(
      noted.filter((o) => o.kind !== 'lifecycle'),
      [],
      'nothing but the pause and worker starts is kept while paused',
    );
    assert(
      noted.some((o) => o.event === 'sw-start'),
      'the worker did restart during the pause',
    );
    assert.equal(during.clients.length, before.clients.length, 'no client is added while paused');

    assert(await click('Resume'), 'the popup offers Resume');
    /** Reads the log until what is looked for is in it, or fails after 15 seconds. */
    const until15 = async (what, find) => {
      for (const from = Date.now(); Date.now() - from < 15_000; await sleep(250)) {
        const log = (await readLog(page)).observations;
        const found = find(log);
        if (found) return { log, found };
      }
      assert.fail(what);
    };
    const lastResume = (log) => log.findLast((o) => o.event === 'resume')?.ts ?? Infinity;
    const contextAfter = (log, ts, test) =>
      log.find((o) => o.kind === 'context' && o.ts >= ts && test(o));
    await until15('measuring starts again after Resume', (log) =>
      contextAfter(log, lastResume(log), (o) => o.provider === 'xero'),
    );
    await sleep(3000);
    const { observations } = await readLog(page);
    const back = lastResume(observations);
    observations.push({ kind: 'checkpoint', ts: Date.now() });
    const since = buildIntervals(observations).filter((i) => i.end > back);
    assert(since.length > 0, 'time counts again after Resume');
    assert(
      since.every((i) => i.orgKey === null),
      'time after a pause is never put on the client open before it',
    );
    await tabA.goto('https://go.xero.com/app/!AAAA!/homepage');
    await tabA.goto('https://go.xero.com/BankRec/BankRec.aspx?accountID=2');
    await until15('the client on the page now open is measured', (log) =>
      contextAfter(log, back, (o) => o.source === 'page' && o.orgKey === before.clients[0].orgKey),
    );
    const after = await page.evaluate(
      async () => (await chrome.storage.local.get('paused')).paused,
    );
    assert.equal(after, false, 'Resume ends the pause');

    step('a pause that ran out while the worker was stopped ends when it was set to');
    assert(await click('Pause'), 'the popup offers Pause again');
    await sleep(1500);
    const ended = await page.evaluate(async () => {
      const paused = Date.now() - 500;
      await chrome.alarms.clear('mirror-resume');
      await chrome.storage.local.set({ paused });
      return paused;
    });
    await cdp.send('ServiceWorker.stopAllWorkers');
    await sleep(1000);
    await tabA.reload();
    const { log } = await until15('measuring starts again by itself', (log) =>
      contextAfter(log, ended + 500, (o) => o.source === 'page'),
    );
    assert.equal(lastResume(log), ended, 'the pause ends when it was set to, not when noticed');
    await page.close();
  }

  step('an invoice in Xero: only its kind and a hashed key are kept');
  await tabA.goto(`https://go.xero.com/app/!AAAA!/invoicing/view/${INVOICE_ID}`);
  await sleep(6_000);

  step('stopping the background worker');
  const stoppedAt = Date.now();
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
  const elsewhere = Date.now();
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
          const tx = db.transaction(['observations', 'clients', 'facts'], 'readonly');
          const obs = tx.objectStore('observations').getAll();
          const clients = tx.objectStore('clients').getAll();
          const facts = tx.objectStore('facts').getAll();
          tx.oncomplete = () =>
            resolve({ observations: obs.result, clients: clients.result, facts: facts.result });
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
    INVOICE_ID,
    '1f0c9d2e',
  ]) {
    assert(!everything.includes(secret), `stored data must not contain "${secret}"`);
  }
  step('no organisation codes, addresses or hosts in storage');

  const contexts = stored.observations.filter((o) => o.kind === 'context');
  assert(
    contexts.every((o) => o.v === 3 && typeof o.taskSource === 'string'),
    'every context record says its format and where its task came from',
  );
  assert(
    contexts.some((o) => o.provider && o.taskSource === 'address'),
    'tasks read from the address are marked as such',
  );
  const invoice = contexts.find((o) => o.record);
  assert(
    invoice?.record.type === 'invoice' && /^xero\./.test(invoice.record.key),
    'invoice kept as a hashed key',
  );
  assert(
    stored.observations.some((o) => o.kind === 'checkpoint' && o.input === true),
    'each minute notes whether there was input',
  );
  step('records carry their format, task source, input each minute and hashed record keys');

  assert.equal(stored.facts.length, 1, 'one status given');
  assert.equal(stored.facts[0].state, 'done');
  assert.equal(stored.facts[0].workflow, 'bank_reconciliation');
  step('the status the person gave is kept apart from what was observed');

  const kinds = new Set(stored.observations.map((o) => o.kind));
  for (const k of ['lifecycle', 'focus', 'activeTab', 'idle', 'context']) {
    assert(kinds.has(k), `expected ${k} observations`);
  }
  const starts = stored.observations.filter(
    (o) => o.kind === 'lifecycle' && o.event === 'sw-start',
  );
  assert(
    starts.some((o) => o.ts >= stoppedAt),
    'the worker restart should be recorded',
  );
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
  // The 6 seconds on a site that is not enabled must not be counted at all, however long the pages
  // before it took to open. Hearing of the new page can take a moment.
  const counted = intervals.reduce(
    (sum, i) =>
      sum + Math.max(0, Math.min(i.end, elsewhere + 6_000) - Math.max(i.start, elsewhere)),
    0,
  );
  assert(counted < 1_000, `time on a site that is not enabled was counted (${counted}ms)`);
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
