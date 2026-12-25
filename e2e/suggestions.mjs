// End-to-end check of what Mirror asks and suggests, run by `pnpm e2e` after the dashboard test.
// Known work is put into the extension's own database and the dashboard's clock is set to a fixed
// day, so every question and every figure can be worked out by hand.
import assert from 'node:assert/strict';
import { launch, sleep, step } from './browser.mjs';

const MIN = 60_000;
const at = (day, hour, minute = 0) => Date.UTC(2026, 11, day, hour, minute);
const NOW = at(22, 12);

const observations = [];
/** A sitting on one task, with a checkpoint every minute, as the recorder writes it. */
function sitting(start, orgKey, workflow, minutes, fresh = true) {
  if (fresh) {
    observations.push(
      { kind: 'lifecycle', ts: start, event: 'sw-start' },
      { kind: 'idle', ts: start, state: 'active' },
      { kind: 'activeTab', ts: start, tabId: 9001 },
    );
  }
  observations.push({
    kind: 'context',
    ts: start,
    tabId: 9001,
    provider: 'xero',
    orgKey,
    workflow,
    source: orgKey ? 'url' : 'none',
  });
  for (let m = 1; m <= minutes; m++) {
    observations.push({ kind: 'checkpoint', ts: start + m * MIN });
  }
}
sitting(at(1, 10), 'xero.a', 'purchases', 60);
sitting(at(10, 10), 'xero.b', 'bank_reconciliation', 45);
sitting(at(18, 10), 'xero.b', 'bank_reconciliation', 30);
sitting(at(21, 9), 'xero.c', 'tax', 90);
sitting(at(21, 10, 30), null, 'transactions', 20, false);

const data = {
  observations,
  clients: ['a', 'b', 'c'].map((k, i) => ({ orgKey: `xero.${k}`, ref: i + 1, firstSeen: 0 })),
  fees: [
    { orgKey: 'xero.a', feePence: 20_000 },
    { orgKey: 'xero.b', feePence: 30_000 },
    { orgKey: 'xero.c', feePence: 50_000 },
  ],
};

const { browser, id } = await launch();
try {
  const page = await browser.newPage();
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
  const url = `chrome-extension://${id}/dashboard.html`;
  await page.goto(url);
  await page.evaluate(
    (d) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const stores = Object.keys(d);
          const tx = open.result.transaction(stores, 'readwrite');
          for (const name of stores) for (const v of d[name]) tx.objectStore(name).add(v);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    data,
  );
  await page.reload();

  /** The page's text on one line, in lower case: some labels are shown in capitals by style. */
  const text = async () =>
    (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').toLowerCase();
  const until = async (what, test) => {
    let seen = '';
    for (let i = 0; i < 40; i++) {
      seen = await text();
      if (test(seen)) return seen;
      await sleep(250);
    }
    assert.fail(`${what}. The page said: ${seen.slice(0, 1500)}`);
  };
  const answer = async (question, label) => {
    const pressed = await page.evaluate(
      (q, l) => {
        const ask = [...document.querySelectorAll('.ask')].find((e) => e.textContent.includes(q));
        const button = [...(ask?.querySelectorAll('button') ?? [])].find(
          (b) => b.textContent === l,
        );
        button?.click();
        return !!button;
      },
      question,
      label,
    );
    assert.ok(pressed, `${label} can be pressed on "${question}"`);
  };

  step('asks about a long pause and a quiet task, and nothing else');
  // The profit section is worked out after the list of work, so both are waited for.
  const first = await until(
    'the work and what it made are listed',
    (t) => t.includes('finished?') && t.includes('days of each fee'),
  );
  assert.match(first, /paused 7 days\. waiting on the client\?/);
  assert.match(first, /nothing for 21 days\. finished\?/);
  assert.equal(await page.$$eval('.ask', (e) => e.length), 2, 'two questions only');
  assert.match(first, /observed hours 4h 05m 3h 45m placed/);

  step('a month still running uses the days of each fee it says it uses');
  assert.match(first, /22 of 31 days of each fee/);
  // £200 × 22/31 for one hour, £300 × 22/31 for 1h 15m and £500 × 22/31 for 1h 30m.
  for (const rate of ['£142', '£170', '£237']) assert.ok(first.includes(rate), `${rate} an hour`);

  step('answers are kept and change no hours');
  await answer('Waiting on the client?', 'Yes');
  await until('the wait is shown', (t) => t.includes('7 days waiting'));
  await answer('Finished?', 'No');
  await until('the question goes', (t) => !t.includes('finished?'));
  await page.reload();
  const kept = await until('the wait is kept', (t) => t.includes('7 days waiting'));
  assert.equal(await page.$$eval('.ask', (e) => e.length), 0, 'neither is asked again');
  assert.match(kept, /observed hours 4h 05m 3h 45m placed/);

  step('time with no client suggests the one before it, and waits to be told');
  assert.match(kept, /before it: client 003/);
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Assign')?.click();
  });
  const placed = await until('all time is placed', (t) => t.includes('4h 05m placed'));
  assert.match(placed, /observed hours 4h 05m 4h 05m placed/);
  step('suggestion checks passed');
} finally {
  await browser.close();
}
