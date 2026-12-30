// End-to-end check of filling in: Mirror suggests a client for time that shows none, learns from the
// answers, offers to fill in what it is sure of, and every fill can be changed. Run by `pnpm e2e`.
import assert from 'node:assert/strict';
import { launch, step } from './browser.mjs';
import { A, B, everyday, example } from './example-data.mjs';
import { loadExample } from './load-example.mjs';

const NOW = new Date(2026, 11, 22, 18).getTime();
const { browser, id } = await launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.evaluateOnNewDocument((now) => {
    const Real = Date;
    const ahead = now - Real.now();
    globalThis.Date = class extends Real {
      constructor(...args) {
        if (args.length) super(...args);
        else super(Real.now() + ahead);
      }
      static now() {
        return Real.now() + ahead;
      }
    };
  }, NOW);
  await page.goto(`chrome-extension://${id}/dashboard.html`);
  await page.waitForSelector('h1');
  // Twelve weekdays of receipts, the last two of them kept back.
  const all = everyday(NOW);
  const later = [...new Set(all.map((o) => new Date(o.ts).toDateString()))].slice(-2);
  const isLater = (o) => later.includes(new Date(o.ts).toDateString());
  const data = example(NOW);
  data.observations.push(...all.filter((o) => !isLater(o)));
  await loadExample(page, data);
  await page.reload();

  const press = async (label) => {
    await page.waitForFunction(
      (l) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === l),
      {},
      label,
    );
    await page.evaluate((l) => {
      [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === l).click();
    }, label);
  };
  const says = (words) =>
    page
      .waitForFunction((w) => document.body.textContent.includes(w), {}, words)
      .catch(async () => {
        const card = await page.evaluate(
          () => document.querySelector('.fill-part')?.closest('section')?.textContent,
        );
        assert.fail(`never said "${words}". The card said: ${card}. Errors: ${problems}`);
      });

  step('a guess is chosen for each, with its reason');
  await says('was open before and after it.');
  assert.equal(await page.$$eval('.checks > li', (e) => e.length), 4);
  await press('All 10');
  const picked = await page.$$eval('.checks select[aria-label^="Client"]', (all) =>
    all.map((s) => s.value),
  );
  assert.equal(picked.length, 10);
  assert.ok(picked.every((v) => v === A || v === B));

  step('one press places them all');
  await (await page.$('.checks')).screenshot({ path: 'e2e/.artifacts/fill-suggested.png' });
  await press('Save these 10 as shown');
  await says('suggestions matched your answer 10 times');
  assert.equal(await page.$('.checks'), null, 'nothing waits');

  step('it fills in only after being asked, and says so');
  await loadExample(page, {
    observations: all.filter(isLater),
    facts: [],
    clients: [],
    fees: [],
    meta: {},
  });
  await page.reload();
  await page.waitForSelector('.checks > li');
  assert.equal(await page.$$eval('.checks > li', (e) => e.length), 2, 'both wait to be told');
  await press('Fill in for me');
  await says('Mirror filled in 50m 00s from your earlier answers.');
  assert.equal(await page.$('.checks'), null);

  step('a fill can be changed and taken back, and filling in can be stopped');
  await press('Check it');
  const fills = '.fill-part .service-list li';
  assert.equal(await page.$$eval(fills, (e) => e.length), 2);
  const card = await page.evaluateHandle(() =>
    document.querySelector('.fill-part').closest('section'),
  );
  await card.screenshot({ path: 'e2e/.artifacts/fill-done.png' });
  const other = await page.$eval(`${fills} select`, (s, [a, b]) => (s.value === a ? b : a), [A, B]);
  await page.select(`${fills} select`, other);
  await says('Mirror filled in 25m 00s');
  await press('Leave unplaced');
  await says('Nothing yet this month.');
  await press('Stop filling in');
  // Saved before the page is opened again.
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].some((b) => b.textContent === 'Stop filling in'),
  );
  await page.reload();
  await page.waitForSelector('h1');
  await says('To check');
  assert.equal(await page.$('.fill-part'), null, 'two wrong of twelve: no longer offered');
  assert.deepEqual(problems, []);
  step('filling in checks passed');
} finally {
  await browser.close();
}
