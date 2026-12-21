// End-to-end check of a practice in two real Chromes, one per computer, run by `pnpm e2e`. The
// owner starts a practice, a colleague joins with the code, both add their time, and the owner's
// dashboard shows the sum. Requests are answered here by a stand-in for Reveal's server, which
// keeps what it is sent so the test can check it cannot be read.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';

const PRACTICE_URL = 'https://api.revealos.com/mirror/v1/practice';
const MIN = 60_000;

/** Reveal's server as far as Mirror can tell: one sealed month per practice and month. */
const months = new Map();
const tokens = new Map();
const closed = new Set();
const received = [];
function answer(body) {
  received.push(body);
  const call = JSON.parse(body);
  const known = tokens.get(call.practice);
  if (known && known !== call.token) return [403, { error: 'token' }];
  if (closed.has(call.practice)) return [410, { error: 'closed' }];
  if (call.op === 'close') {
    closed.add(call.practice);
    for (const key of months.keys()) if (key.startsWith(call.practice)) months.delete(key);
    return [200, { version: 0 }];
  }
  const key = `${call.practice}/${call.month}`;
  const month = months.get(key);
  if (call.op === 'read') {
    return [200, { version: month?.version ?? 0, ciphertext: month?.ciphertext ?? null }];
  }
  if (call.version !== (month?.version ?? 0)) return [409, { error: 'version' }];
  tokens.set(call.practice, call.token);
  months.set(key, { version: call.version + 1, ciphertext: call.ciphertext });
  return [200, { version: call.version + 1 }];
}

async function serve(page, id) {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith(`chrome-extension://${id}/`) || url.startsWith('data:')) {
      request.continue();
      return;
    }
    if (url === PRACTICE_URL && request.method() === 'POST') {
      const [status, body] = answer(request.postData());
      request.respond({
        status,
        headers: { 'Access-Control-Allow-Origin': `chrome-extension://${id}` },
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
      return;
    }
    request.abort();
  });
}

/** Time on one client, recorded this morning, and the client's practice key as if seen after joining. */
async function seed(page, orgKey, minutes, workflow) {
  const start = Math.max(Date.now() - 4 * 60 * MIN, new Date().setHours(0, 5, 0, 0));
  const observations = [
    { kind: 'lifecycle', ts: start, event: 'sw-start' },
    { kind: 'focus', ts: start, windowFocused: true },
    { kind: 'idle', ts: start, state: 'active' },
    { kind: 'activeTab', ts: start, tabId: 1 },
    { kind: 'context', ts: start, tabId: 1, provider: 'xero', orgKey, workflow, source: 'url' },
    ...Array.from({ length: minutes }, (_, i) => ({
      kind: 'checkpoint',
      ts: start + (i + 1) * MIN,
    })),
    { kind: 'focus', ts: start + minutes * MIN, windowFocused: false },
  ];
  await page.evaluate(
    (observations, orgKey, start) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction(['observations', 'clients', 'meta'], 'readwrite');
          for (const o of observations) tx.objectStore('observations').add(o);
          tx.objectStore('clients').put({ orgKey, ref: 1, firstSeen: start });
          // Both computers have read the same organisation, so it has the same practice key.
          tx.objectStore('meta').put({ [orgKey]: 'xero.harbourInPractice' }, 'practiceOrgs');
          const meta = tx.objectStore('meta');
          const req = meta.get('practice');
          req.onsuccess = () => meta.put({ ...req.result, joinedAt: start - 60_000 }, 'practice');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
        setTimeout(() => reject(new Error('seed did not finish')), 5000);
      }),
    observations,
    orgKey,
    start,
  );
}

const owner = await launch();
const member = await launch();
try {
  step('owner starts a practice');
  const ownerPage = await owner.browser.newPage();
  await ownerPage.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 1 });
  await serve(ownerPage, owner.id);
  await ownerPage.goto(`chrome-extension://${owner.id}/settings.html`);
  await ownerPage.waitForSelector('#practice');
  await ownerPage.evaluate(() =>
    [...document.querySelectorAll('button')]
      .find((b) => b.textContent === 'Start a practice')
      .click(),
  );
  await ownerPage.waitForSelector('.practice-link input');
  const link = await ownerPage.$eval('.practice-link input', (e) => e.value);
  assert.match(link, /^mirror-practice:[\w-]{22}\.[\w-]{43}\.[\w-]{43}$/);
  await seed(ownerPage, 'xero.ownerDevice', 90, 'bank_reconciliation');

  step('a colleague joins with the code and is told at once');
  const memberPage = await member.browser.newPage();
  await memberPage.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 1 });
  await serve(memberPage, member.id);
  await memberPage.goto(`chrome-extension://${member.id}/settings.html`);
  await memberPage.waitForSelector('.practice-join input');
  await memberPage.type('.practice-join input', 'not a link');
  await memberPage.click('.practice-join button');
  await memberPage.waitForSelector('.practice-wrong');
  await memberPage.$eval('.practice-join input', (e) => {
    e.value = '';
  });
  await memberPage.click('.practice-join input', { clickCount: 3 });
  await memberPage.keyboard.press('Backspace');
  await memberPage.type('.practice-join input', link);
  await memberPage.click('.practice-join button');
  await memberPage.waitForSelector('.practice-notice');
  assert.match(
    await memberPage.$eval('.practice-notice', (e) => e.textContent),
    /holds no figure for you alone/,
  );
  await memberPage.screenshot({ path: join(artifacts, 'practice-joined.png'), fullPage: true });
  await seed(memberPage, 'xero.memberDevice', 45, 'sales');

  const addNow = async (page) => {
    await page.evaluate(() =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add now').click(),
    );
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some(
        (b) => b.textContent === 'Add now' && !b.disabled,
      ),
    );
    await sleep(200);
  };

  step('both add their time');
  await addNow(memberPage);
  await addNow(ownerPage);
  assert.match(
    await ownerPage.$eval(
      '#requests ~ table, section[aria-labelledby=requests]',
      (e) => e.textContent,
    ),
    /Practice total, sealed.*Sent/,
  );

  step('nothing the server keeps can be read');
  const kept = JSON.stringify([...months.values()]) + received.join('');
  for (const text of ['bank_reconciliation', 'sales', 'ownerDevice', 'memberDevice', 'harbour']) {
    assert(!kept.includes(text), `server never sees "${text}"`);
  }
  assert.equal(months.size, 1, 'one month for the practice');

  step("owner's dashboard shows the sum");
  await ownerPage.goto(`chrome-extension://${owner.id}/dashboard.html`);
  await ownerPage.waitForSelector('.practice-panel');
  const meta = await ownerPage.$eval('.practice-panel .meta', (e) => e.textContent);
  assert.equal(meta, '2h 15m from 2 Mirrors, added up');
  await ownerPage.screenshot({ path: join(artifacts, 'practice-dashboard.png'), fullPage: true });

  const click = (page, selector, text) =>
    page.evaluate(
      (selector, text) =>
        [...document.querySelectorAll(selector)].find((b) => b.textContent === text).click(),
      selector,
      text,
    );

  step('owner gives the practice a new code and the colleague carries on with it');
  await ownerPage.goto(`chrome-extension://${owner.id}/settings.html`);
  await ownerPage.waitForSelector('.practice-link');
  await click(ownerPage, 'button', 'Give the practice a new code');
  await ownerPage.screenshot({ path: join(artifacts, 'practice-new-code.png'), fullPage: true });
  await click(ownerPage, '.confirm button', 'New code');
  await ownerPage.waitForFunction(
    (old) => {
      const input = document.querySelector('.practice-link input');
      return input && input.value !== old && !document.querySelector('.confirm');
    },
    {},
    link,
  );
  const renewed = await ownerPage.$eval('.practice-link input', (e) => e.value);
  assert.notEqual(renewed, link);
  assert.equal(renewed.split('.')[2], link.split('.')[2], 'clients keep their keys');
  assert.equal(months.size, 1, "the old code's month is gone; the new one holds the owner's time");
  await click(memberPage, 'button', 'I’ve read this');
  await click(memberPage, 'button', 'Add now');
  await memberPage.waitForSelector('.practice-note');
  assert.match(
    await memberPage.$eval('.practice-note', (e) => e.textContent),
    /gave it a new code/,
  );
  await memberPage.type('.practice-join input', renewed);
  await memberPage.click('.practice-join button');
  await memberPage.waitForFunction(() =>
    /carries on with the new code/.test(document.querySelector('.practice-note')?.textContent),
  );
  await memberPage.screenshot({ path: join(artifacts, 'practice-carried-on.png'), fullPage: true });
  assert(!(await memberPage.$('.practice-notice')), 'no second notice for the same practice');
  await addNow(memberPage);
  await addNow(ownerPage);
  await ownerPage.goto(`chrome-extension://${owner.id}/dashboard.html`);
  await ownerPage.waitForSelector('.practice-panel');
  assert.equal(
    await ownerPage.$eval('.practice-panel .meta', (e) => e.textContent),
    '2h 15m from 2 Mirrors, added up',
  );

  step('owner closes the practice and the colleague stops adding');
  await ownerPage.goto(`chrome-extension://${owner.id}/settings.html`);
  await ownerPage.waitForSelector('.practice-link');
  await ownerPage.evaluate(() =>
    [...document.querySelectorAll('button')]
      .find((b) => b.textContent === 'Close the practice')
      .click(),
  );
  await ownerPage.evaluate(() =>
    [...document.querySelectorAll('.confirm button')]
      .find((b) => b.textContent === 'Close it')
      .click(),
  );
  await ownerPage.waitForFunction(() =>
    [...document.querySelectorAll('button')].some((b) => b.textContent === 'Start a practice'),
  );
  assert.equal(months.size, 0, 'the total is removed');
  await memberPage.evaluate(() =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add now').click(),
  );
  await memberPage.waitForSelector('.practice-note');
  assert.match(
    await memberPage.$eval('.practice-note', (e) => e.textContent),
    /closed the practice/,
  );
  console.log('PASS');
} finally {
  await owner.browser.close();
  await member.browser.close();
}
