// End-to-end check of a practice in two real Chromes, one per computer, run by `pnpm e2e`. The
// owner starts a practice, a colleague joins with the code, both add their time, and the owner's
// dashboard shows the sum. Requests are answered here by a stand-in for Reveal's server, which
// keeps what it is sent so the test can check it cannot be read.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';

const PRACTICE_URL = 'https://api.revealos.com/mirror/v1/practice';
const SHARED_URL = 'https://api.revealos.com/mirror/v1/shared';
/** What the owner's Mirror sent to Reveal's shared route, if anything. */
const sharedCalls = [];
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
    if (url === SHARED_URL && request.method() === 'POST') {
      sharedCalls.push(JSON.parse(request.postData()));
      request.respond({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': `chrome-extension://${id}` },
        contentType: 'application/json',
        body: '{"ok":true}',
      });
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

// Both computers are in a time zone where it is about midday, so that the morning's time below is
// already past and in this month, whatever hour the test is run.
const ahead = 12 - new Date().getUTCHours();
process.env.TZ = `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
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
    /holds no figure for you alone.*the owner can work out your time from it/,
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

  step('deleting everything says what it leaves behind in the practice');
  const deleteWarning = async ({ browser, id }, words) => {
    const page = await browser.newPage();
    await serve(page, id);
    await page.goto(`chrome-extension://${id}/dashboard.html`);
    const open = await page.waitForSelector('xpath/.//button[contains(., "Delete all data")]');
    // The practice's part of the warning needs the report, which is still loading at first.
    await page.waitForFunction(() => document.body.textContent.includes('shared with your'));
    await open.click();
    const warning = await page.waitForSelector('.foot-links .confirm');
    assert.match(await warning.evaluate((e) => e.textContent), words);
    await page.close();
  };
  await deleteWarning(owner, /This does not close your practice\. Close it in Settings first/);
  await deleteWarning(member, /Time already added stays in the practice total/);

  step('each Mirror says what it shares with the practice');
  const says = async ({ browser, id }, name) => {
    const page = await browser.newPage();
    await serve(page, id);
    await page.goto(`chrome-extension://${id}/${name}.html`);
    await page.waitForSelector(name === 'popup' ? '.footnote' : '.site-foot');
    await page.waitForFunction(() => document.body.textContent.includes('shared with your'));
    const text = await page.evaluate(() => document.body.textContent.replaceAll(/\s+/g, ' '));
    await page.close();
    return text;
  };
  for (const mirror of [owner, member]) {
    const popup = await says(mirror, 'popup');
    assert.match(popup, /Client time is shared with your practice/);
    assert.doesNotMatch(popup, /this device only/);
    const dashboard = await says(mirror, 'dashboard');
    assert.match(dashboard, /measured on this computer; client time is shared with your practice/);
    // Only the owner's names for clients go to the others.
    const [shared, kept] = [/Names you give clients are shared/, /names and fees stay on this/];
    assert.match(dashboard, mirror === owner ? shared : kept);
    assert.doesNotMatch(dashboard, mirror === owner ? kept : shared);
  }

  step('owner reviews the month and writes down an action');
  await ownerPage.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction('meta', 'readwrite');
          tx.objectStore('meta').put(
            [{ orgKey: 'xero.ownerDevice', period: 'month', minutes: 60 }],
            'budgets',
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await ownerPage.goto(`chrome-extension://${owner.id}/review.html`);
  await ownerPage.waitForSelector('.review-table');
  assert.match(await ownerPage.$eval('h1', (e) => e.textContent), /so far$/);
  assert.match(
    await ownerPage.$eval('.report-head .label', (e) => e.textContent),
    /from 2 Mirrors/,
  );
  assert.match(
    await ownerPage.$eval('.review-table tbody.job', (e) => e.textContent),
    /over budget/,
  );
  await ownerPage.type('.action-form input[name=decision]', 'Agree a monthly paperwork day');
  await ownerPage.type('.action-form input[name=who]', 'Sam');
  await ownerPage.click('.action-form button[type=submit]');
  await ownerPage.waitForFunction(() =>
    /Agree a monthly paperwork day/.test(document.querySelector('.actions table')?.textContent),
  );
  await ownerPage.screenshot({ path: join(artifacts, 'practice-review.png'), fullPage: true });
  await ownerPage.reload();
  await ownerPage.waitForSelector('.actions table');
  assert.match(
    await ownerPage.$eval('.actions table', (e) => e.textContent),
    /Agree a monthly paperwork day.*Sam/,
  );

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
  await memberPage.waitForFunction(() =>
    /gave it a new code/.test(document.querySelector('.practice-note')?.textContent),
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

  step('owner shares monthly hours per activity with Reveal, and nothing else');
  await ownerPage.goto(`chrome-extension://${owner.id}/settings.html`);
  await ownerPage.waitForSelector('.practice-share input');
  assert.equal(await ownerPage.$eval('.practice-share input', (e) => e.checked), false, 'off');
  await ownerPage.click('.practice-share input');
  await ownerPage.waitForFunction(() => document.querySelector('.practice-share input').checked);
  assert.equal(sharedCalls.length, 0, 'nothing is sent on switching on');
  // Last month as the owner last read it, as if the practice had run then.
  await ownerPage.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const d = new Date();
        const last = new Date(d.getFullYear(), d.getMonth() - 1, 15);
        const month = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`;
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction('meta', 'readwrite');
          const meta = tx.objectStore('meta');
          const req = meta.get('practiceView');
          req.onsuccess = () =>
            meta.put(
              {
                ...req.result,
                [month]: {
                  v: 1,
                  month,
                  clients: { 'xero.harbourInPractice': { sales: 5_400_000, payroll: 1_800_000 } },
                  contributors: 2,
                  labels: { 'xero.harbourInPractice': 'Harbour Bakery' },
                },
              },
              'practiceView',
            );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await ownerPage.screenshot({ path: join(artifacts, 'practice-sharing.png'), fullPage: true });
  await addNow(ownerPage);
  const day = new Date().getDate();
  // Last month goes once the 7th of this month has passed; on days near a month end or the 7th
  // the practice's time zone may disagree with this computer's, so only check where it cannot.
  if (day >= 8 && day <= 27) {
    assert.equal(sharedCalls.length, 1, 'last month is shared once');
    const [put] = sharedCalls;
    assert.deepEqual(Object.keys(put).sort(), ['hours', 'month', 'op', 'share', 'token']);
    assert.deepEqual(put.hours, { payroll: 0.5, sales: 1.5 });
    for (const text of ['xero', 'Harbour', 'harbour', link.split(':')[1].split('.')[0]]) {
      assert(!JSON.stringify(put).includes(text), `shared hours never carry "${text}"`);
    }
    await addNow(ownerPage);
    assert.equal(sharedCalls.length, 1, 'and only once');
  } else if (day < 7) {
    assert.equal(sharedCalls.length, 0, 'not before the 7th');
  }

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
  if (sharedCalls.length) {
    const remove = sharedCalls.at(-1);
    assert.deepEqual(remove, {
      op: 'remove',
      share: sharedCalls[0].share,
      token: sharedCalls[0].token,
    });
  }
  await memberPage.evaluate(() =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add now').click(),
  );
  await memberPage.waitForFunction(() =>
    /closed the practice/.test(document.querySelector('.practice-note')?.textContent),
  );
  console.log('PASS');
} finally {
  await owner.browser.close();
  await member.browser.close();
}
