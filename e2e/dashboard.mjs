// End-to-end check of the dashboard in a real Chrome, run by `pnpm e2e` after the measuring test.
// Loads six months of generated sample activity into the extension's own database, then uses the
// dashboard as a person would: adds a fee and a name, places time to check, and deletes everything.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';

const MIN = 60_000;

/** Small, seeded generator so every run produces the same sample. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample practice: 18 clients, weekday sessions from 1 July to today. */
function sample(now) {
  const rand = random(7);
  const pick = (items) => items[Math.floor(rand() * items.length)];
  const clients = Array.from({ length: 18 }, (_, i) => ({
    orgKey: `xero.sample${String(i).padStart(2, '0')}`,
    ref: i + 1,
    firstSeen: 0,
    weight: 1 + rand() * 4,
  }));
  const labels = { 2: 'Harbour Bakery', 6: 'Ashby Lettings', 11: 'Kiln & Co' };
  for (const [i, label] of Object.entries(labels)) clients[i].label = label;
  const fees = clients
    .filter((_, i) => i % 5 !== 4)
    .map((c) => ({ orgKey: c.orgKey, feePence: Math.round(120 + rand() * 480) * 100 }));
  const workflows = [
    ...Array(5).fill('bank_reconciliation'),
    ...Array(2).fill('sales'),
    ...Array(2).fill('purchases'),
    'reporting',
    'reporting',
    'tax',
    'payroll',
    'contacts',
  ];
  const totalWeight = clients.reduce((s, c) => s + c.weight, 0);
  const pickClient = () => {
    let r = rand() * totalWeight;
    for (const c of clients) {
      r -= c.weight;
      if (r <= 0) return c;
    }
    return clients[0];
  };

  const observations = [];
  const today = new Date(now);
  for (let d = new Date(today.getFullYear(), 6, 1); d < today; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    let t = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      9,
      Math.floor(rand() * 40),
    ).getTime();
    const sessions = 4 + Math.floor(rand() * 3);
    for (let s = 0; s < sessions && t < now - 2 * 3_600_000; s++) {
      const client = pickClient();
      const minutes = 15 + Math.floor(rand() * 55);
      observations.push(
        { kind: 'lifecycle', ts: t, event: 'sw-start' },
        { kind: 'idle', ts: t, state: 'active' },
        { kind: 'focus', ts: t, windowFocused: true },
        { kind: 'activeTab', ts: t, tabId: 1 },
        {
          kind: 'context',
          ts: t,
          tabId: 1,
          provider: 'xero',
          orgKey: client.orgKey,
          workflow: pick(workflows),
          source: 'url',
        },
      );
      for (let m = 1; m <= minutes; m++) observations.push({ kind: 'checkpoint', ts: t + m * MIN });
      t += minutes * MIN;
      // Now and then a page that does not show the organisation follows.
      if (rand() < 0.08) {
        const extra = 10 + Math.floor(rand() * 40);
        observations.push({
          kind: 'context',
          ts: t,
          tabId: 1,
          provider: 'xero',
          orgKey: null,
          workflow: 'transactions',
          source: 'none',
        });
        for (let m = 1; m <= extra; m++) observations.push({ kind: 'checkpoint', ts: t + m * MIN });
        t += extra * MIN;
      }
      observations.push({ kind: 'focus', ts: t, windowFocused: false });
      t += (5 + Math.floor(rand() * 25)) * MIN;
    }
  }
  return {
    observations,
    clients: clients.map(({ weight: _, ...c }) => c),
    fees,
  };
}

/** Runs in the page: whatever is cut off, wrapped or out of line in the table of work. */
function workTableFaults() {
  const faults = [];
  if (document.documentElement.scrollWidth > window.innerWidth) {
    const wide = [...document.querySelectorAll('.page *')].findLast(
      (e) => e.getBoundingClientRect().right > window.innerWidth,
    );
    faults.push(`page scrolls sideways, from "${wide?.textContent.slice(0, 40)}"`);
  }
  const card = document.querySelector('.work-panel .card').getBoundingClientRect();
  const table = document.querySelector('.work-panel table');
  const lines = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((r) => r.width > 0);
  };
  const rowsOf = (node) => new Set(lines(node).map((r) => Math.round(r.top))).size;
  for (const cell of table.querySelectorAll('th, td')) {
    const box = cell.getBoundingClientRect();
    if (box.width === 0) continue;
    const out = lines(cell).some(
      (l) => l.left < box.left - 1 || l.right > box.right + 1 || l.right > card.right - 20,
    );
    if (out) faults.push(`"${cell.textContent}" runs out of its cell`);
  }
  const sizes = new Set(
    [...table.querySelectorAll('thead th')].map((e) => getComputedStyle(e).fontSize),
  );
  if (sizes.size > 1) faults.push(`headings drawn at ${[...sizes].join(' and ')}`);
  for (const row of table.querySelectorAll('tbody tr')) {
    const dates = row.children[2];
    if (rowsOf(dates) > 1) faults.push(`dates "${dates.textContent}" on more than one line`);
    const question = row.querySelector('.ask span');
    if (question && rowsOf(question) > 2) {
      faults.push(`question "${question.textContent}" on more than two lines`);
    }
  }
  // A closed list cuts its words short without saying so, so each status has to fit by the arrow.
  const pen = document.createElement('canvas').getContext('2d');
  for (const select of table.querySelectorAll('select')) {
    pen.font = getComputedStyle(select).font;
    for (const option of select.options) {
      const need = pen.measureText(option.text).width + 34;
      if (need > select.clientWidth) faults.push(`status "${option.text}" is cut off`);
    }
  }
  return [...new Set(faults)];
}

const { browser, id } = await launch();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.goto(`chrome-extension://${id}/dashboard.html`);
  await page.waitForSelector('h1');

  step('empty dashboard');
  await page.waitForSelector('.panel .empty');
  assert.match(await page.$eval('.panel .empty', (e) => e.textContent), /Months appear here/);
  await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Measuring');

  step('pausing and resuming');
  const press = (label) =>
    page.evaluate(
      (l) => [...document.querySelectorAll('.top button')].find((b) => b.textContent === l).click(),
      label,
    );
  await press('Pause');
  await page.waitForFunction(() =>
    /^Paused/.test(document.querySelector('.status')?.textContent ?? ''),
  );
  await press('Resume');
  await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Measuring');

  step('loading six months of sample activity');
  const data = sample(Date.now());
  await page.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['observations', 'clients', 'fees'], 'readwrite');
          for (const o of data.observations) tx.objectStore('observations').add(o);
          for (const c of data.clients) tx.objectStore('clients').put(c);
          for (const f of data.fees) tx.objectStore('fees').put(f);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    data,
  );
  step(`${data.observations.length} observations stored`);
  await page.reload();
  await page.waitForSelector('.table tbody tr');
  await sleep(500);
  await page.screenshot({ path: join(artifacts, 'dashboard.png'), fullPage: true });

  const text = (selector) => page.$eval(selector, (e) => e.textContent ?? '');
  const kpis = await page.$$eval('.kpi', (els) => els.map((e) => e.textContent));
  assert.match(kpis[1], /£\d+median/, 'median per hour shown');
  assert.match(kpis[2], /\d+of \d+ clients/, 'below target shown');
  assert.equal(
    await page.$$eval('.chart-body circle', (els) => els.length),
    6,
    'six months plotted',
  );

  step('naming a client');
  await page.click('.table tbody tr .client-name');
  await page.keyboard.type('Northgate Dental');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.textContent?.includes('Northgate Dental'));

  step('adding a fee');
  await page.click('.panel-head .link.end');
  await page.waitForFunction(() => document.querySelectorAll('.table tbody tr').length > 8);
  const before = (await page.$$('.add-fee')).length;
  assert(before > 0, 'some clients have no fee');
  await page.click('.add-fee');
  await page.keyboard.type('350');
  await page.keyboard.press('Enter');
  await page.waitForFunction((n) => document.querySelectorAll('.add-fee').length < n, {}, before);

  step('changing a fee: typing replaces the old one');
  await page.click('[aria-label^="Change monthly fee"]');
  await page.waitForSelector('.cell-input.money');
  await page.keyboard.type('265');
  assert.equal(await page.$eval('.cell-input.money', (e) => e.value), '265');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.cell-input.money'));

  step('placing time to check');
  const toCheck = await text('.kpi:nth-child(4) .value');
  const items = await page.$$eval('.checks li', (els) => els.length);
  assert(items > 0, 'there is time to check');
  await page.select(
    '.checks li select',
    await page.$eval('.checks li select option:nth-last-child(2)', (o) => o.value),
  );
  await page.click('.checks li .small-button.dark');
  await page.waitForFunction(
    (t) => document.querySelector('.kpi:nth-child(4) .value')?.textContent !== t,
    {},
    toCheck,
  );
  step(`to check went from ${toCheck} to ${await text('.kpi:nth-child(4) .value')}`);

  step('previous month');
  const title = await text('h1');
  await page.click('[aria-label="Previous month"]');
  await page.waitForFunction((t) => document.querySelector('h1')?.textContent !== t, {}, title);
  step(`now showing ${await text('h1')}`);
  await page.click('[aria-label="Next month"]');
  await page.waitForFunction((t) => document.querySelector('h1')?.textContent === t, {}, title);

  step('a new target leaves the month before as it was');
  const target = '.kpi:nth-child(3)';
  const was = await text(target);
  assert.match(was, /Under £60 an hour/);
  await page.click(`${target} .link`);
  await page.waitForSelector(`${target} input`);
  await page.screenshot({ path: join(artifacts, 'target.png') });
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  const under = (words) =>
    page.waitForFunction(
      (at, w) => document.querySelector(at)?.textContent?.includes(w),
      {},
      target,
      words,
    );
  await under('Under £500 an hour');
  assert.notEqual((await text(target)).split('Under')[0], was.split('Under')[0]);
  await page.click('[aria-label="Previous month"]');
  await under('Under £60 an hour');
  await page.click('[aria-label="Next month"]');
  await under('Under £500 an hour');

  step('importing fees from a spreadsheet');
  const sheet = join(artifacts, 'fees.csv');
  writeFileSync(
    sheet,
    'Client,Monthly fee\r\nClient 001,"£1,300.00"\r\nharbour bakery ltd,450\r\nNot in Mirror Ltd,120\r\nOverseas Ltd,$900\r\n',
  );
  const choose = async (words) => {
    const found = await page.waitForFunction(
      (w) =>
        [...document.querySelectorAll('button')].find(
          (b) => b.textContent.trim().startsWith(w) && !b.disabled,
        ),
      {},
      words,
    );
    await found.click();
  };
  await page.goto(`chrome-extension://${id}/clients.html`);
  await choose('Another spreadsheet');
  const input = await page.waitForSelector('input[type=file]');
  await input.uploadFile(sheet);
  await choose('Show the clients');
  await page.waitForSelector('.people');
  // Both clients Mirror knows have a fee already, which stays unless the owner says otherwise.
  await choose('Use the new fee for all 2 that differ');
  await page.screenshot({ path: join(artifacts, 'fee-import.png'), fullPage: false });
  // Only pounds are counted: the one in dollars comes in without a fee, and says why.
  await page.evaluate(() => document.querySelector('.people')?.scrollIntoView());
  await page.screenshot({ path: join(artifacts, 'other-money.png'), fullPage: true });
  assert.match(await text('.people'), /“\$900” is not in pounds/);
  await choose('Confirm 4 clients and 3 fees');
  await page.waitForFunction(
    () => document.querySelector('h1')?.textContent === 'Your clients are in',
  );
  await page.goto(`chrome-extension://${id}/dashboard.html`);
  await page.waitForSelector('.cost-panel');

  step('costing staff time');
  await page.click('.cost-panel .panel-head .link.end');
  await page.type('.cost-panel input[aria-label="Staff cost per hour in pounds"]', '20');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.cost-panel .labour-line');
  const costed = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.cost-table > tbody > tr')];
    const row = rows.find((r) => r.querySelector('td')?.textContent !== '—');
    row?.querySelector('.row-toggle')?.click();
    return row ? rows.indexOf(row) + 1 : 0;
  });
  assert(costed > 0, 'a client with a fee');
  await page.waitForSelector('.cost-detail');
  const margin = () =>
    page.$eval(`.cost-table > tbody > tr:nth-child(${costed})`, (e) => e.innerText);
  // The table is worked out again after the staff cost is saved.
  await page
    .waitForFunction(
      (n) =>
        /This computer only/i.test(
          document.querySelector(`.cost-table > tbody > tr:nth-child(${n})`)?.innerText ?? '',
        ),
      { timeout: 2000 },
      costed,
    )
    .catch(() => {});
  assert.match(
    await margin(),
    /This computer only/i,
    `no margin until only one person works on it: ${await margin()}`,
  );
  await page.click('.cost-detail .sole input');
  await page.waitForFunction(
    (n) =>
      /\d%/.test(
        document.querySelector(`.cost-table > tbody > tr:nth-child(${n})`)?.innerText ?? '',
      ),
    {},
    costed,
  );
  step(`margin ${await margin()}`);

  step('a narrow window');
  for (const width of [700, 520, 390]) {
    await page.setViewport({ width, height: 860, deviceScaleFactor: 1 });
    const wide = await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth
        ? []
        : [...document.querySelectorAll('.page *')]
            .filter((e) => !e.closest('.cost-scroll'))
            .filter((e) => e.getBoundingClientRect().right > innerWidth)
            .map((e) => `${e.tagName}.${e.className} "${e.textContent.slice(0, 30)}"`),
    );
    assert.deepEqual(wide, [], `the page scrolls sideways at ${width}px`);
  }
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.screenshot({ path: join(artifacts, 'costs.png'), fullPage: true });

  step('choosing whether the spreadsheet carries names');
  await page.evaluate(() =>
    [...document.querySelectorAll('.title-actions .button')]
      .find((b) => b.textContent === 'Export CSV')
      .click(),
  );
  await page.waitForSelector('.export-bar');
  assert.equal(
    await page.$eval('.export-bar input[type=checkbox]', (e) => e.checked),
    false,
    'names are left out unless asked for',
  );
  await page.click('.export-bar .link');
  await page.waitForFunction(() => !document.querySelector('.export-bar'));

  step('opening the monthly report');
  await page.click('.title-actions .button:not(.quiet-button)');
  const reportTarget = await browser.waitForTarget((t) => t.url().includes('/report.html?month='));
  const reportTab = await reportTarget.page();
  await reportTab.setViewport({ width: 1000, height: 1200, deviceScaleFactor: 1 });
  await reportTab.waitForSelector('.sheet .rtable');
  assert.match(await reportTab.$eval('h1', (e) => e.textContent), /Time and earnings by client, /);
  const sheetText = await reportTab.$eval('.sheet', (e) => e.textContent);
  assert(!sheetText.includes('Harbour Bakery'), 'names are left out unless asked for');
  await reportTab.click('.toolbar input[type=checkbox]');
  assert(
    (await reportTab.$eval('.sheet', (e) => e.textContent)).includes('Harbour Bakery'),
    'names shown when asked for',
  );
  await reportTab.click('.toolbar input[type=checkbox]');
  await reportTab.screenshot({ path: join(artifacts, 'report.png'), fullPage: true });
  await reportTab.pdf({ path: join(artifacts, 'report.pdf'), format: 'A4', printBackground: true });
  await reportTab.close();

  step('opening the week');
  const week = await browser.newPage();
  await week.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
  await week.goto(`chrome-extension://${id}/week.html`);
  await week.waitForSelector('.week-grid');
  const total = () => week.$eval('.week-grid tfoot .strong', (e) => e.textContent);
  const weekTotal = await total();
  step(`last full week: ${await week.$eval('.lead-text', (e) => e.textContent)}`);
  await week.screenshot({ path: join(artifacts, 'week.png'), fullPage: true });

  step('splitting time off to finding invoices');
  await week.click('.row-toggle');
  await week.waitForSelector('.client-detail');
  await week.evaluate(() =>
    [...document.querySelectorAll('.client-detail .cell-actions .link')]
      .find((b) => b.textContent === 'Split time')
      .click(),
  );
  await week.type('.cell-form input[name=minutes]', '10');
  await week.select('.cell-form select[name=activity]', 'finding_invoices');
  await week.click('.cell-form button[type=submit]');
  await week.waitForSelector('.source.allocated');
  assert.equal(await total(), weekTotal, 'splitting leaves the week total unchanged');
  const facts = () =>
    week.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open('mirror');
          open.onsuccess = () => {
            const req = open.result.transaction('facts').objectStore('facts').getAll();
            req.onsuccess = () => resolve(req.result);
          };
        }),
    );
  const split = (await facts()).find((f) => f.kind === 'split');
  assert(split && split.ms === 10 * MIN && split.activity === 'finding_invoices', 'split stored');
  assert(!JSON.stringify(await facts()).includes('Harbour'), 'no client names in corrections');
  await week.screenshot({ path: join(artifacts, 'week-split.png'), fullPage: true });

  step('undoing the split');
  await week.click('.changes .link');
  await week.waitForFunction(() => !document.querySelector('.source.allocated'));
  assert.equal(await total(), weekTotal);

  step('adding offline work for no client');
  await week.type('.offline-form input[name=minutes]', '15');
  await week.click('.offline-form button[type=submit]');
  await week.waitForFunction(() =>
    [...document.querySelectorAll('.plain-row th')].some(
      (e) => e.textContent === 'Not for a client',
    ),
  );
  await week.close();

  step('the table of work, with every status, a question and a long name, in four widths');
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction('clients', 'readwrite');
          const store = tx.objectStore('clients');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const c of all.result) {
              store.put({
                ...c,
                label: 'Featherstonehaugh Agricultural Engineering (Holdings) Ltd',
              });
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await page.waitForSelector('.work-panel tbody tr');
  // The findings and the profit figures come in above the table a moment later, and move it down.
  for (const part of ['.ask-panel', '.cost-panel', '.insights']) await page.waitForSelector(part);
  await page.click('.work-panel .link.end');
  await page.waitForFunction(() => document.querySelectorAll('.work-panel tbody tr').length > 12);
  assert((await page.$$('.work-panel .ask')).length > 0, 'a question is showing');
  const states = await page.$eval('.work-panel select', (s) =>
    [...s.options].map((o) => o.value).filter(Boolean),
  );
  for (const state of states) {
    const unmarked = await page.evaluateHandle(() =>
      [...document.querySelectorAll('.work-panel tbody tr select')].find(
        (s) => s.value === '' && !s.parentElement.querySelector('.ask'),
      ),
    );
    await unmarked.select(state);
    await page.waitForFunction(
      (v) => [...document.querySelectorAll('.work-panel select')].some((s) => s.value === v),
      {},
      state,
    );
  }
  const faults = [];
  for (const width of [620, 900, 1100, 1336]) {
    await page.setViewport({ width, height: 1000, deviceScaleFactor: 1 });
    await sleep(250);
    faults.push(...(await page.evaluate(workTableFaults)).map((f) => `${width}px: ${f}`));
    const card = await page.$('.work-panel .card');
    await card.screenshot({ path: join(artifacts, `work-${width}.png`) });
  }
  assert.deepEqual(faults, [], 'something in the table of work is cut off or wrapped');
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

  step('deleting everything');
  await page.click('.link.danger');
  await page.click('.confirm .small-button.dark');
  await page.waitForFunction(() => document.querySelectorAll('.table tbody tr').length === 0);
  const left = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('mirror');
        open.onsuccess = () => {
          const tx = open.result.transaction(['clients', 'fees', 'facts'], 'readonly');
          const c = tx.objectStore('clients').count();
          const f = tx.objectStore('fees').count();
          const x = tx.objectStore('facts').count();
          tx.oncomplete = () => resolve({ clients: c.result, fees: f.result, facts: x.result });
        };
      }),
  );
  assert.deepEqual(
    left,
    { clients: 0, fees: 0, facts: 0 },
    'clients, fees and corrections deleted',
  );
  await page.screenshot({ path: join(artifacts, 'dashboard-after-delete.png') });
  console.log('PASS');
} finally {
  await browser.close();
}
