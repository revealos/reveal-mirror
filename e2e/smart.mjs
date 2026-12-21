// End-to-end check of smart mode: a page whose address does not say the task is recognised from
// what it shows, by the model shipped inside the extension, with no request leaving the browser.
import assert from 'node:assert/strict';
import { launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=MAP go.xero.com 127.0.0.1:${port}`,
  TRUST_STAND_IN,
]);

try {
  const outside = [];
  browser.on('targetcreated', async (target) => {
    if (!target.url().includes('offscreen.html')) return;
    const session = await target.createCDPSession();
    await session.send('Network.enable');
    session.on('Network.requestWillBeSent', ({ request }) => {
      if (!request.url.startsWith(`chrome-extension://${id}/`)) outside.push(request.url);
    });
  });

  const tab = (await browser.pages())[0] ?? (await browser.newPage());
  step('a Xero page whose address says nothing about the task');
  await tab.goto('https://go.xero.com/app/!AAAA!/workspace');
  await sleep(3_000);

  const ext = await browser.newPage();
  await ext.goto(`chrome-extension://${id}/settings.html`);
  const tabId = await ext.evaluate(async () => {
    const [t] = await chrome.tabs.query({ url: 'https://go.xero.com/*' });
    return t?.id;
  });
  // Loading the model takes a few seconds, and longer on a busy machine.
  let session = {};
  for (let i = 0; i < 40 && !session.pageTasks?.[tabId]; i++) {
    await sleep(1_000);
    session = await ext.evaluate(() => chrome.storage.session.get(['pageTasks', 'smartTasks']));
  }
  step(`recognised: ${JSON.stringify(session)}`);
  assert.equal(session.pageTasks?.[tabId], 'purchases', 'smart mode recognises a bills page');
  assert.equal(session.smartTasks?.[tabId], true, 'the task is marked as recognised by smart mode');
  assert.deepEqual(outside, [], 'the model page contacts nothing outside the extension');

  step('smart mode switched off: a new page is left unrecognised');
  await ext.evaluate(() => chrome.storage.local.set({ smartMode: false }));
  await tab.bringToFront();
  await tab.goto('https://go.xero.com/app/!BBBB!/workspace');
  await sleep(8_000);
  const after = await ext.evaluate(() => chrome.storage.session.get(['pageTasks']));
  assert.equal(after.pageTasks?.[tabId], undefined, 'nothing is recognised with smart mode off');
  step('smart mode checks passed');
} finally {
  await browser.close();
  server.close();
}
