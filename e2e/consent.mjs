// End-to-end check that Mirror reads nothing before it is allowed, and stops when it is removed:
//   pnpm e2e
// Xero, Sage and QuickBooks have a small script that reads which business a page is for. First the
// extension is installed as people get it, allowed nowhere, and their pages are opened. Then the
// sites are allowed and removed through Chrome's own site access setting, since a test cannot
// press the permission prompt.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extensionPath, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const APPS = [
  {
    name: 'Xero',
    id: 'xero',
    third: '!CCCC!',
    page: 'https://go.xero.com/app/!AAAA!/homepage',
    origins: [
      'https://go.xero.com/*',
      'https://reporting.xero.com/*',
      'https://payroll.xero.com/*',
    ],
    /** Runs in the page: shows another business without loading a new page. */
    another: () =>
      document.querySelector('nav a').setAttribute('href', 'https://go.xero.com/app/!BBBB!/x'),
  },
  {
    name: 'Sage',
    id: 'sage',
    third: 'eeeeeeee-5e6f-47a8-b9c0-d1e2f3a4b5c6',
    page: 'https://app.sbc.sage.com/home',
    origins: [
      'https://app.sbc.sage.com/*',
      'https://accounts.sageone.com/*',
      'https://accounts-extra.sageone.com/*',
      'https://payroll.sageone.com/*',
    ],
    another: () => {
      for (const a of document.querySelectorAll('a')) {
        a.setAttribute('href', '/x?bid=ffffffff-5e6f-47a8-b9c0-d1e2f3a4b5c6');
      }
    },
  },
  {
    name: 'QuickBooks',
    id: 'quickbooks',
    third: '9130350000000003',
    page: 'https://qbo.intuit.com/app/homepage',
    origins: ['https://qbo.intuit.com/*', 'https://app.qbo.intuit.com/*'],
    another: () => {
      // biome-ignore lint/suspicious/noDocumentCookie: stands in for QuickBooks changing company.
      document.cookie = 'qbo.currentcompanyid=9130350000000002; Path=/; Secure';
    },
  },
];
const HOSTS = ['go.xero.com', 'app.sbc.sage.com', 'qbo.intuit.com', 'other.test'];

const copies = mkdtempSync(join(tmpdir(), 'mirror-e2e-'));
process.on('exit', () => rmSync(copies, { recursive: true, force: true }));

/** A copy of the test build with its manifest changed. */
function variant(name, change) {
  const path = join(copies, name);
  cpSync(extensionPath, path, { recursive: true });
  const file = join(path, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  change(manifest);
  writeFileSync(file, JSON.stringify(manifest));
  return path;
}

const { server, port } = await startFakeXero();
const args = [
  `--host-resolver-rules=${HOSTS.map((h) => `MAP ${h} 127.0.0.1:${port}`).join(', ')}`,
  TRUST_STAND_IN,
];

/** How many clients Mirror has stored. */
const clients = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const count = open.result.transaction('clients').objectStore('clients').count();
          count.onsuccess = () => {
            open.result.close();
            resolve(count.result);
          };
        };
      }),
  );

/** Waits up to 8 seconds for the number of clients, and returns the last number seen. */
async function clientsReach(page, wanted) {
  let count = await clients(page);
  for (let i = 0; i < 32 && count !== wanted; i++) {
    await sleep(250);
    count = await clients(page);
  }
  return count;
}

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

step('as installed, with nothing allowed');
{
  const { browser, id } = await launch(
    args,
    variant('installed', (m) => {
      delete m.host_permissions;
    }),
  );
  try {
    const own = await browser.newPage();
    await own.goto(`chrome-extension://${id}/help.html`);
    const held = await own.evaluate(async () => (await chrome.permissions.getAll()).origins);
    check(held.length === 0, `installed with access to ${held.length} sites`);
    const dashboard = await browser.newPage();
    await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
    const says = await dashboard
      .waitForFunction(() => document.querySelector('.status')?.textContent, { timeout: 8000 })
      .then((h) => h.jsonValue());
    check(says === 'Not set up', `with nothing allowed the dashboard says "${says}"`);
    check(
      await dashboard.$('.top a[href$="/welcome.html"]'),
      'with nothing allowed the dashboard does not offer to set Mirror up',
    );
    await dashboard.close();
    for (const app of APPS) {
      const before = await clients(own);
      const tab = await browser.newPage();
      await tab.goto(app.page);
      // Long enough for a script in the page to look twice.
      await sleep(4000);
      check((await clients(own)) === before, `${app.name} was read before it was allowed`);
      const removed = await own.evaluate(
        (origins) => chrome.permissions.remove({ origins }).catch((e) => e.message),
        app.origins,
      );
      check(removed === true, `Chrome will not remove ${app.name}: ${removed}`);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
}

step('allowed, then removed, then allowed again');
{
  const { browser, id } = await launch(
    args,
    variant('allowed', (m) => {
      m.host_permissions = APPS.flatMap((a) => a.origins);
    }),
  );
  try {
    const settings = await browser.newPage();
    await settings.goto('chrome://extensions');
    await sleep(500);
    const access = (method, host) =>
      settings.evaluate(
        (id, method, host) =>
          new Promise((resolve) => {
            chrome.developerPrivate[method](id, host, () => resolve(chrome.runtime.lastError));
          }),
        id,
        method,
        host,
      );
    await settings.evaluate(
      (extensionId) =>
        new Promise((resolve) => {
          chrome.developerPrivate.updateExtensionConfiguration(
            { extensionId, hostAccess: 'ON_SPECIFIC_SITES' },
            () => resolve(),
          );
        }),
      id,
    );
    const own = await browser.newPage();
    await own.goto(`chrome-extension://${id}/help.html`);
    const tabIds = () => own.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id));
    /** Whether a reader is running in the tab: it answers when asked to report. */
    const running = (tabId) =>
      own.evaluate(
        (tabId) => chrome.tabs.sendMessage(tabId, { type: 'report-org' }).catch(() => null),
        tabId,
      );
    /** Whether Mirror knows which business the tab shows. */
    const placed = (tabId) =>
      own.evaluate(
        async (tabId) => Boolean((await chrome.storage.session.get('pageKeys')).pageKeys?.[tabId]),
        tabId,
      );
    const reaches = async (look, wanted) => {
      for (let i = 0; i < 32; i++) {
        if ((await look()) === wanted) return true;
        await sleep(250);
      }
      return false;
    };
    /** Leaves the page for another site, does something there, and presses Back. */
    const awayAndBack = async (tab, meanwhile) => {
      await tab.evaluate(() => {
        window.sameAsBefore = true;
      });
      await tab.goto('https://other.test/');
      await meanwhile?.();
      await sleep(500);
      await tab.goBack();
      await sleep(1000);
      return tab.evaluate(() => window.sameAsBefore === true);
    };
    let known = 0;
    for (const app of APPS) {
      const others = await tabIds();
      const tab = await browser.newPage();
      const tabId = (await tabIds()).find((t) => !others.includes(t));
      // Where Mirror's scripts run in the page, so the test can speak as one of them.
      const inPage = await tab.createCDPSession();
      let world;
      inPage.on('Runtime.executionContextCreated', ({ context }) => {
        if (context.origin === `chrome-extension://${id}`) world = context.id;
      });
      await inPage.send('Runtime.enable');
      await tab.goto(app.page);
      await sleep(1000);
      check((await clients(own)) === known, `${app.name} was read before it was allowed`);

      await access('addHostPermission', app.origins[0]);
      known += 1;
      const read = await clientsReach(own, known);
      check(read === known, `${app.name} was not read once allowed, in a tab already open`);
      known = read;
      check((await running(tabId)) === true, `${app.name}'s script did not answer once allowed`);

      await access('removeHostPermission', app.origins[0]);
      await sleep(500);
      check((await running(tabId)) !== true, `${app.name}'s script still ran once removed`);
      const sent = await inPage.send('Runtime.evaluate', {
        contextId: world,
        expression: `chrome.runtime.sendMessage(${JSON.stringify({ type: 'page-org', provider: app.id, code: app.third })}); true`,
      });
      check(sent.result.value === true, `${app.name}: the test could not send from the page`);
      await sleep(1000);
      check((await clients(own)) === known, `${app.name} was kept though it is not allowed`);
      await tab.evaluate(app.another);
      await sleep(4000);
      check((await clients(own)) === known, `${app.name} was still read after it was removed`);
      await tab.reload();
      await sleep(4000);
      check((await clients(own)) === known, `${app.name} was read after a reload once removed`);
      await tab.evaluate(app.another);

      await access('addHostPermission', app.origins[0]);
      known += 1;
      const again = await clientsReach(own, known);
      check(again === known, `${app.name} was not read when allowed again`);
      known = again;

      const cached = `${app.name}: Chrome loaded the page afresh, so the Back button is not tested`;
      check(await awayAndBack(tab), cached);
      check(await reaches(() => placed(tabId), true), `${app.name} had no client after Back`);
      const removing = () => access('removeHostPermission', app.origins[0]);
      check(await awayAndBack(tab, removing), cached);
      check((await running(tabId)) !== true, `${app.name} was read after Back once removed`);
      const allowing = () => access('addHostPermission', app.origins[0]);
      check(await awayAndBack(tab, allowing), cached);
      check(await reaches(() => placed(tabId), true), `${app.name} was not read after Back`);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
}

server.close();
assert.deepEqual(failures, []);
console.log('PASS');
process.exit(0);
