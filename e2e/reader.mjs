// End-to-end check of the model that reads typed questions: it runs in Mirror's own hidden page,
// from the files shipped in the extension, is never given a client's name, and contacts nothing.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { extensionPath, launch, sleep, step } from './browser.mjs';
import { example, keyOf } from './example-data.mjs';
import { loadExample } from './load-example.mjs';

// A build without the model reads questions by the rules, and does not open the page for them.
const shipped = existsSync(join(extensionPath, 'models/mirror/question-reader/config.json'));
const { browser, id } = await launch();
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
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const now = Date.now();
  const last = new Date(new Date(now).getFullYear(), new Date(now).getMonth() - 1, 1);
  const url = `chrome-extension://${id}/dashboard.html`;
  await page.goto(url);
  await page.waitForSelector('h1');
  await loadExample(page, example(now));
  await page.goto('about:blank');
  await page.goto(`${url}#month=${keyOf(last)}`);
  await page.waitForSelector('.ask-form input');
  await page.evaluate(() => {
    window.given = [];
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...rest) => {
      if (message?.type !== 'reader-read') return send(message, ...rest);
      window.given.push(message);
      const held = window.hold;
      return held ? held.then(() => send(message, ...rest)) : send(message, ...rest);
    };
  });

  await page.focus('.ask-form input');
  if (shipped) {
    step('it opens when someone goes to type');
    await browser.waitForTarget((t) => t.url().includes('offscreen.html'), { timeout: 20_000 });
  }

  step('a typed question is read');
  const ask = async (q) => {
    const before = await page.$$eval('.turn', (t) => t.length);
    await page.type('.ask-form input', q);
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      (n) => document.querySelectorAll('.turn').length > n,
      { timeout: 25_000 },
      before,
    );
    return page.$$eval('.turn', (t) => t.at(-1).innerText);
  };
  assert.match(await ask('how long did Client A take?'), /Client A took \d/);
  assert.match(await ask('and what did that cost'), /£\d|Did you mean/);

  if (shipped) {
    const given = () => page.evaluate(() => window.given.length);
    assert.equal(await given(), 2);
    step('a question Mirror itself suggests is known when it is typed, and is not read');
    assert.match(await ask('how much time went on client a'), /Client A took \d/);
    assert.equal(await given(), 2);

    const read = await page.evaluate(() =>
      chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'reader-read',
        known: 'last: start ; rules: figure hours now named',
        question: 'how much time went on Client A?',
      }),
    );
    const { op, measure } = read;
    assert.equal(op.length, 27);
    assert.equal(op.indexOf(Math.max(...op)), 11, 'one figure is asked for');
    assert.equal(measure.indexOf(Math.max(...measure)), 2, 'of time');

    const box = () => page.$eval('.ask-form input', (i) => i.value);
    const hold = () =>
      page.evaluate(() => {
        window.hold = new Promise((done) => {
          window.letGo = () => {
            window.hold = null;
            done();
          };
        });
      });
    const waiting = '.turn-waiting .reading';

    step('what is typed while a question is being read is kept');
    await hold();
    const before = await page.$$eval('.turn', (t) => t.length);
    await page.type('.ask-form input', 'how long did Client B take?');
    await page.keyboard.press('Enter');
    await page.waitForSelector(waiting);
    const status = await page.$$eval('.ask-panel [role=status]', (all) => all[0].textContent);
    assert.equal(status, 'Reading your question…');
    await page.type('.ask-form input', 'and the fee');
    await page.keyboard.press('Enter');
    assert.ok(await page.$$eval('.turn button', (all) => all.every((b) => b.matches(':disabled'))));
    await page.evaluate(() => window.letGo());
    await page.waitForFunction(
      (n) => document.querySelectorAll('.turn').length > n,
      { timeout: 25_000 },
      before,
    );
    assert.match(await page.$$eval('.turn', (t) => t.at(-1).innerText), /Client B took \d/);
    assert.equal(await box(), 'and the fee');
    assert.equal(await page.$(waiting), null);
    await page.$eval('.ask-form input', (i) => i.select());

    step('a question cleared away while it is being read is not answered');
    await hold();
    await page.keyboard.type('and the cost');
    await page.keyboard.press('Enter');
    await page.waitForSelector(waiting);
    await page.$$eval('.ask-panel .link', (all) =>
      all.find((b) => b.textContent === 'Clear').click(),
    );
    assert.equal(await page.$(waiting), null);
    await page.evaluate(() => window.letGo());
    await sleep(1500);
    assert.equal((await page.$$('.turn')).length, 0);
    assert.match(await ask('how long did Client A take?'), /Client A took \d/);

    step('a question it cannot be asked for is refused, and Mirror still answers without it');
    assert.equal(
      await page.evaluate(() =>
        Promise.race([
          chrome.runtime.sendMessage({ target: 'offscreen', type: 'reader-read', known: 1 }),
          new Promise((done) => setTimeout(() => done('nothing'), 1500)),
        ]).then(
          (r) => r ?? 'nothing',
          () => 'nothing',
        ),
      ),
      'nothing',
    );
  } else {
    const open = browser.targets().some((t) => t.url().includes('offscreen.html'));
    assert.ok(!open, 'the model page stays closed in a build without the model');
    assert.deepEqual(await page.evaluate(() => window.given), []);
  }
  await page.evaluate(() => {
    chrome.runtime.sendMessage = () => Promise.reject(new Error('gone'));
  });
  assert.match(await ask('how much time went on Client B?'), /Client B took \d/);
  await sleep(300);
  assert.deepEqual(outside, [], 'the model page contacts nothing outside the extension');
  assert.deepEqual(errors, []);
  step('question reader checks passed');
} finally {
  await browser.close();
}
