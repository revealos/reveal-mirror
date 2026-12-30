// A new version: said when one is waiting, put in place in one press, with everything kept.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';

const { browser, id } = await launch();
const at = (page) => `chrome-extension://${id}/${page}.html`;
const worker = async () =>
  (
    await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(id))
  ).worker();
/** What the browser tells Mirror once it has fetched a version. */
const arrive = async () =>
  (await worker()).evaluate(() => chrome.storage.session.set({ updateReady: '99.0.0' }));

try {
  const page = await browser.newPage();
  // An unpacked extension stays off after it restarts unless this is on. One from a store does not.
  await page.goto('chrome://extensions');
  await page.evaluate(() =>
    chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }),
  );
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  step('nothing is said while there is no new version, and Settings can look for one');
  await page.goto(at('settings'));
  await page.waitForSelector('#version');
  assert.equal(await page.$('.update-line'), null);
  const version = () =>
    page.$eval('section[aria-labelledby="version"]', (s) => s.innerText.replace(/\s+/g, ' '));
  const mine = await page.evaluate(() => chrome.runtime.getManifest().version);
  assert.match(await version(), new RegExp(`You have version ${mine.replaceAll('.', '\\.')}`));
  await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .find((b) => b.textContent === 'Check for updates')
      .click(),
  );
  await page.waitForFunction(() =>
    /newest version|could not look|moment ago/.test(document.body.innerText),
  );
  await (await page.$('section[aria-labelledby="version"]')).screenshot({
    path: join(artifacts, 'update-settings.png'),
  });

  step('one that is waiting is shown on every page of Mirror, as soon as it is there');
  await page.goto(at('dashboard'));
  await page.waitForSelector('h1');
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction('clients', 'readwrite');
          tx.objectStore('clients').put({ orgKey: 'xero.a', ref: 1, firstSeen: 0, label: 'Alder' });
          tx.oncomplete = () => resolve(open.result.close());
        };
      }),
  );
  await arrive();
  await page.waitForSelector('.update-line');
  await page.screenshot({ path: join(artifacts, 'update-dashboard.png') });
  const popup = await browser.newPage();
  await popup.setViewport({ width: 320, height: 480, deviceScaleFactor: 2 });
  // The button opens the panel over a page. This is the same view, on its own.
  await popup.goto(at('popup'));
  await popup.waitForSelector('main');
  await sleep(500);
  await popup.screenshot({ path: join(artifacts, 'update-popup.png') });
  await popup.close();

  step('Update now starts Mirror again and brings the page back, with everything kept');
  await page.bringToFront();
  const again = browser.waitForTarget(
    (t) => t.type() === 'page' && t.url() === at('dashboard') && t !== page.target(),
    {
      timeout: 20_000,
    },
  );
  // The page closes with the old version, so it never says that the press is done.
  page.evaluate(() => document.querySelector('.update-line button').click()).catch(() => {});
  const back = await (await again).page();
  await back.waitForSelector('h1');
  await sleep(1000);
  assert.equal(await back.$('.update-line'), null, 'nothing is waiting any more');
  const clients = await back.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const all = open.result.transaction('clients').objectStore('clients').getAll();
          all.onsuccess = () => resolve(all.result.map((c) => c.label));
        };
      }),
  );
  assert.deepEqual(clients, ['Alder']);
  const started = await back.evaluate(() => chrome.alarms.get('checkpoint'));
  assert(started, 'measuring goes on');
  console.log('PASS');
} finally {
  await browser.close();
}
