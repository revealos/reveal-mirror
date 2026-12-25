// End-to-end check of comparisons between practices, run by `pnpm e2e:bench` on a build that has an
// address for the service on this computer. The service is the real one, with made-up practices, and
// each request from Mirror's page is passed on to it by hand so that the test can read what was sent.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { artifacts, launch, sleep, step } from './browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const PORT = 4391;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PLANTED = ['Harbour Cafe', 'xero.harbour', 'M. Colleague', '4400'];

const service = spawn(process.execPath, ['scripts/bench/demo.mjs', '--serve', String(PORT)], {
  cwd: root,
  stdio: ['pipe', 'pipe', 'inherit'],
});
const said = [];
const started = new Promise((resolve, reject) => {
  createInterface({ input: service.stdout }).on('line', (line) => {
    if (line.startsWith('{')) resolve(JSON.parse(line));
    said.push(line);
  });
  service.once('exit', () => reject(new Error('the service stopped')));
});
/** Moves the service's day, or runs one of the operator's commands. */
async function operator(line) {
  const from = said.length;
  service.stdin.write(`${line}\n`);
  while (said.length === from) await sleep(50);
  return said.slice(from).join('\n');
}

const demo = await started;
const { browser, id } = await launch([], join(root, 'apps/extension/.output-bench/chrome-mv3'));
const requests = [];
const url = (page) => `chrome-extension://${id}/${page}`;

/** A page of Mirror's, on a computer whose clock is `ahead` of this one's. */
async function open(path, ahead = 0) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => assert.fail(`an error on ${path}: ${e.message}`));
  await page.setViewport({ width: 1100, height: 1200, deviceScaleFactor: 1 });
  if (ahead)
    await page.evaluateOnNewDocument((ms) => {
      const RealDate = Date;
      const now = () => RealDate.now() + ms;
      globalThis.Date = class extends RealDate {
        constructor(...args) {
          super(...(args.length ? args : [now()]));
        }
        static now() {
          return now();
        }
      };
    }, ahead);
  await page.setRequestInterception(true);
  page.on('request', async (request) => {
    const to = request.url();
    if (to.startsWith(`chrome-extension://${id}/`) || to.startsWith('data:')) {
      request.continue();
      return;
    }
    if (!to.startsWith(demo.url)) {
      request.abort();
      return;
    }
    const method = request.method();
    const body = request.postData();
    const origin = `chrome-extension://${id}`;
    const response = await fetch(to, { method, headers: { Origin: origin }, body });
    requests.push({ to: to.slice(demo.url.length), method, body, status: response.status });
    await request.respond({
      status: response.status,
      headers: { 'Access-Control-Allow-Origin': origin },
      contentType: 'application/json',
      body: await response.text(),
    });
  });
  await page.goto(url(path));
  return page;
}

const press = (page, text, within = 'body') =>
  page.evaluate(
    (text, within) => {
      const button = [...document.querySelectorAll(`${within} button`)].find(
        (b) => b.textContent.trim() === text,
      );
      if (!button) throw new Error(`no button "${text}"`);
      if (button.disabled) throw new Error(`"${text}" cannot be pressed`);
      button.click();
    },
    text,
    within,
  );
const shows = (page, text, within = 'body') =>
  page.waitForFunction(
    (text, within) => document.querySelector(within)?.textContent.includes(text),
    { timeout: 10_000 },
    text,
    within,
  );
const choose = (page, label, value) =>
  page.evaluate(
    (label, value) => {
      const select = [...document.querySelectorAll('.about-practice label')]
        .find((l) => l.textContent.startsWith(label))
        .querySelector('select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
    label,
    value,
  );
/** Reads or changes what Mirror keeps in its `meta` store. */
const meta = (page, puts = {}) =>
  page.evaluate(
    (puts) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('meta', 'readwrite');
          const store = tx.objectStore('meta');
          const out = {};
          for (const [key, value] of Object.entries(puts)) store.put(value, key);
          const cursor = store.openCursor();
          cursor.onsuccess = () => {
            const at = cursor.result;
            if (!at) return;
            out[at.key] = at.value;
            at.continue();
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    puts,
  );

/** A whole month of a practice of three: 40 hours on six clients, 6 of them chasing. */
const wholeMonth = (month) => ({
  v: 1,
  month,
  clients: Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `xero.harbour${i}`,
      {
        chasing_documents: HOUR,
        bank_reconciliation: 2 * HOUR,
        purchases: (i < 4 ? 4 : 3) * HOUR,
      },
    ]),
  ),
  counts: Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [`xero.harbour${i}`, { revisits: 3 }]),
  ),
  labels: { 'xero.harbour0': 'Harbour Cafe' },
  contributors: 3,
  asks: true,
  agreed: 3,
});

try {
  step('a practice that has agreed to nothing sends nothing');
  let page = await open('settings.html');
  await page.waitForSelector('#comparisons');
  await shows(page, 'For the owner of a practice');
  await press(page, 'Start a practice');
  await page.waitForSelector('.practice-link input');
  const { practice } = await meta(page);
  await meta(page, {
    practice: { ...practice, joinedAt: Date.now() - 200 * DAY },
    practiceView: { [demo.peer]: wholeMonth(demo.peer) },
    practiceAdded: { [demo.peer]: { counted: true } },
    practiceSync: { at: Date.now(), ok: true },
    marked: { [demo.peer]: 'all' },
  });
  await page.reload();
  await page.waitForSelector('.about-practice');
  const boxes = await page.$$eval('.part-choices input', (all) => all.map((b) => b.checked));
  assert.deepEqual(boxes, [false, false, false], 'no part is ticked beforehand');
  assert.deepEqual(requests, []);

  step('the review sets it beside similar practices, and looking says nothing about it');
  await choose(page, 'Mostly', 'both');
  await choose(page, 'People who do', '2-5');
  await sleep(300);
  const review = await open(`review.html?month=${demo.peer}`);
  await shows(review, 'Nothing about your practice is sent');
  assert.deepEqual(requests, [], 'opening the review asks for nothing');
  await press(review, 'Compare with similar practices');
  await shows(review, 'Middle practice');
  assert.deepEqual(requests, [{ to: '/releases', method: 'GET', body: undefined, status: 200 }]);
  const compared = await review.evaluate(() => document.body.innerText);
  assert.match(compared, /15%/);
  assert.match(compared, /points? (above|below) the middle practice/);
  await review.screenshot({ path: join(artifacts, 'bench-review.png'), fullPage: true });
  await review.close();

  step('one screen says what is sent, and one press agrees to it');
  await page.reload();
  await shows(page, 'What yours would look like', '#comparisons, body');
  await page.evaluate(() => {
    for (const d of document.querySelectorAll('details')) d.open = true;
  });
  await page.screenshot({ path: join(artifacts, 'bench-agree.png'), fullPage: true });
  await page.setViewport({ width: 375, height: 800, deviceScaleFactor: 1 });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  await page.screenshot({ path: join(artifacts, 'bench-agree-phone.png'), fullPage: true });
  assert.ok(wide <= 375, `the page is ${wide} wide on a phone`);
  await page.setViewport({ width: 1100, height: 1200, deviceScaleFactor: 1 });
  requests.length = 0;
  await page.type('input[name="bench-invite"]', demo.invite);
  await press(page, 'Agree and take part in all three');
  await shows(page, 'Your practice takes part.');
  assert.deepEqual(
    requests.map((r) => [r.to, r.status, Object.keys(JSON.parse(r.body)).sort()]),
    [['/contribute', 200, ['invite', 'op', 'token']]],
    'agreeing sends the invitation and a random token, and no figure',
  );
  await shows(page, 'Taking part in comparisons');
  await page.close();

  step('after the next whole month, what is shown is what is sent');
  const d = new Date();
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const month = next.toISOString().slice(0, 7);
  const then = Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 10, 12);
  await operator(new Date(then).toISOString().slice(0, 10));
  page = await open('settings.html', then - Date.now());
  await page.waitForSelector('.about-practice');
  await meta(page, {
    practiceView: { [month]: wholeMonth(month) },
    practiceAdded: { [month]: { counted: true } },
    practiceSync: { at: then - HOUR, ok: true },
    marked: { [month]: 'all' },
  });
  await page.reload();
  await shows(page, 'What is due next');
  await page.evaluate(() => {
    for (const s of document.querySelectorAll('summary'))
      if (/due next|as sent/.test(s.textContent)) s.parentElement.open = true;
  });
  // The figures are worked out after the rest of the page is drawn.
  await page.waitForSelector('.sent-body pre');
  const shown = JSON.parse(await page.$eval('.sent-body pre', (e) => e.textContent));
  await page.screenshot({ path: join(artifacts, 'bench-due.png'), fullPage: true });
  requests.length = 0;
  await press(page, 'Send it now');
  await shows(page, 'Sent on');
  const puts = requests.map((r) => ({ status: r.status, ...JSON.parse(r.body) }));
  assert.equal(puts.length, 1, 'one purpose is due, so there is one request');
  const { status, op, token, n, consent, ...sent } = puts[0];
  assert.deepEqual([status, op, consent], [200, 'put', 1]);
  assert.ok(n > 0 && /^[\w-]{43}$/.test(token));
  assert.deepEqual(sent, shown);
  assert.equal(sent.body.values['chasing_share@1'], 15);
  for (const word of PLANTED) assert.ok(!requests[0].body.includes(word), `"${word}" was sent`);
  await page.reload();
  await shows(page, 'What has been sent');
  assert.equal(requests.length, 1, 'opening the page again sends nothing');

  step('stopping removes it, and the service agrees that it is gone');
  requests.length = 0;
  await press(page, 'Stop and remove what was sent');
  await press(page, 'Stop and remove');
  await page.waitForSelector('input[name="bench-invite"]');
  assert.deepEqual(
    requests.map((r) => [JSON.parse(r.body).op, r.status]),
    [['leave', 200]],
  );
  assert.equal((await meta(page)).takingPart, undefined);
  const again = await fetch(`${demo.url}/contribute`, {
    method: 'POST',
    headers: { Origin: `chrome-extension://${id}` },
    body: JSON.stringify({ op: 'put', token, n: n + 5, consent, ...sent }),
  });
  assert.equal(again.status, 403, 'a copy of the old request is not taken');

  step('a colleague is asked, with neither answer chosen');
  const kept = await meta(page);
  await meta(page, {
    practice: { ...kept.practice, role: 'member', noticeSeen: true },
    peerAsked: true,
    // The owner's own yes is not the colleague's.
    peerAnswer: null,
  });
  await page.reload();
  await shows(page, 'Can your time count when the practice compares itself with others?');
  await page.screenshot({ path: join(artifacts, 'bench-colleague.png') });
  await press(page, 'No', '.practice-notice');
  await shows(page, 'You said no to your time counting');
  assert.equal((await meta(page)).peerAnswer.agreed, false);
  console.log('PASS');
} finally {
  await browser.close();
  service.kill('SIGTERM');
}
