// End-to-end check that Mirror's pages contact nothing until a person presses Send, and that Send
// makes exactly one request, to the one approved address, with only what the form says it sends.
// The request is answered inside the test browser; nothing reaches the real address.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';

const REQUESTS_URL = 'https://api.revealos.com/mirror/v1/requests';
const PAGES = ['dashboard', 'help', 'reveal', 'settings'];

const { browser, id } = await launch();
const outside = [];
const sent = [];

/** Watches a page: every request that leaves the extension is recorded, and the approved one is answered. */
async function watch(page) {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith(`chrome-extension://${id}/`) || url.startsWith('data:')) {
      request.continue();
      return;
    }
    outside.push(`${request.method()} ${url}`);
    if (url === REQUESTS_URL && request.method() === 'POST') {
      sent.push(request.postData());
      request.respond({
        status: 202,
        headers: { 'Access-Control-Allow-Origin': `chrome-extension://${id}` },
        body: '',
      });
    } else {
      request.abort();
    }
  });
}

try {
  step('every page opens without contacting anything');
  const page = await browser.newPage();
  await watch(page);
  for (const name of PAGES) {
    await page.goto(`chrome-extension://${id}/${name}.html`);
    await page.waitForSelector('.site-foot');
    await page.click('.menu-button');
    await page.waitForSelector('.menu');
    await page.keyboard.press('Escape');
  }
  await sleep(500);
  assert.deepEqual(outside, [], `requests before Send: ${outside.join(', ')}`);

  step('the help page form says what it sends, then sends only that');
  await page.goto(`chrome-extension://${id}/help.html`);
  await page.waitForSelector('#setup');
  const [callback] = await page.$$('#setup button');
  await callback.click();
  await page.waitForSelector('dialog.sheet[open] #rq-name');
  await page.type('#rq-name', 'Test Person');
  await page.type('#rq-phone', '07700 900123');
  const sends = await page.$eval('.sends .hint', (el) => el.textContent);
  assert.match(sends, /name, phone number and best time/);
  assert.match(sends, /where in Mirror you asked, and Mirror’s version number/);
  await page.screenshot({ path: join(artifacts, 'request-sheet.png') });
  assert.deepEqual(outside, [], 'filling in the form sent nothing');
  await page.click('dialog.sheet button[type="submit"]');
  await page.waitForFunction(() =>
    document.querySelector('.done')?.textContent?.includes('Request sent'),
  );

  assert.equal(sent.length, 1, 'exactly one request');
  assert.deepEqual(outside, [`POST ${REQUESTS_URL}`]);
  const body = JSON.parse(sent[0]);
  assert.deepEqual(Object.keys(body).sort(), [
    'bestTime',
    'kind',
    'mirrorVersion',
    'mode',
    'name',
    'phone',
    'research',
    'schema',
    'source',
  ]);
  assert.equal(body.kind, 'setup');
  assert.equal(body.mode, 'callback');
  assert.equal(body.research, false, 'the research box starts unticked');

  step('Settings lists the request and the details kept on this computer');
  await page.goto(`chrome-extension://${id}/settings.html`);
  await page.waitForFunction(() =>
    document.body.textContent.includes('Your request for setup help'),
  );
  const text = await page.$eval('body', (el) => el.textContent);
  assert.match(text, /Your request for setup help \(callback\)/);
  assert.match(text, /Test Person/);
  await page.screenshot({ path: join(artifacts, 'settings.png'), fullPage: true });

  step('Clear removes the stored details');
  const clear = await page.waitForSelector(
    'xpath/.//button[contains(., "Clear from this computer")]',
  );
  await clear.click();
  await page.waitForFunction(() => document.body.textContent.includes('None stored.'));
  assert.equal(outside.length, 1, 'nothing else was sent');

  step('Mirror can be recommended without sending anything');
  await page.goto(`chrome-extension://${id}/help.html#recommend`);
  await page.waitForSelector('#recommend-message');
  const recommended = await page.$eval('#recommend-message', (el) => el.value);
  assert.equal(recommended.split(/\s+/).at(-1), 'https://revealos.com/mirror');
  const email = await page.$eval('#recommend a[href^="mailto:"]', (el) => el.href);
  assert.equal(new URL(email).searchParams.get('body'), recommended);
  assert.equal(outside.length, 1, 'nothing was sent');

  step('a work email address with Practice left blank sends no practice name');
  await page.goto(`chrome-extension://${id}/help.html`);
  await page.waitForSelector('#setup');
  await (await page.$('#setup button')).click();
  await page.waitForSelector('dialog.sheet[open] #rq-name');
  await page.click('dialog.sheet input[name="mode"][value="video"]');
  await page.type('#rq-name', 'Test Person');
  await page.type('#rq-email', 'test@example-accounts.co.uk');
  assert.equal(
    await page.$eval('#rq-practice', (el) => el.placeholder),
    'Your practice',
    'no practice name is guessed',
  );
  await page.click('dialog.sheet button[type="submit"]');
  await page.waitForFunction(() =>
    document.querySelector('.done')?.textContent?.includes('Request sent'),
  );
  assert.equal(sent.length, 2, 'one more request');
  const blank = JSON.parse(sent[1]);
  assert.equal(blank.email, 'test@example-accounts.co.uk');
  assert(!('practice' in blank), 'a practice left blank is not sent');
  console.log('✓ requests: nothing sent until Send, one request to the approved address');
} finally {
  await browser.close();
}
