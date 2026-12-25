// End-to-end check of profit and time in a real Chrome, run by `pnpm e2e`. Loads the example
// practice, whose answers are known, and works through it as its owner would: reads the finding,
// follows it, switches views, tries another split, asks questions and undoes what was said.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { example, keyOf } from './example-data.mjs';
import { loadExample } from './load-example.mjs';

const { browser, id } = await launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const now = Date.now();
  const last = new Date(new Date(now).getFullYear(), new Date(now).getMonth() - 1, 1);
  const url = `chrome-extension://${id}/dashboard.html`;
  await page.goto(url);
  await page.waitForSelector('h1');
  step('the example practice');
  await loadExample(page, example(now));
  await page.goto('about:blank');
  await page.goto(`${url}#month=${keyOf(last)}`);
  await page.waitForSelector('.insight');
  const shot = (name) => page.screenshot({ path: join(artifacts, `${name}.png`), fullPage: true });
  const text = (selector) => page.$eval(selector, (e) => e.innerText);
  const press = async (label, within = 'body') => {
    const hit = await page.evaluate(
      (l, w) => {
        const b = [...document.querySelectorAll(`${w} button`)].find(
          (x) => x.innerText.trim() === l,
        );
        b?.click();
        return Boolean(b);
      },
      label,
      within,
    );
    assert.ok(hit, `a button “${label}”`);
    await sleep(150);
  };
  const pick = async (label, value) => {
    const sel = await page.evaluateHandle(
      (l) =>
        [...document.querySelectorAll('.view-bar .pick')]
          .find((p) => p.innerText.startsWith(l))
          .querySelector('select'),
      label,
    );
    await sel.select(value);
    await sleep(150);
  };
  const rows = () =>
    page.$$eval('.cost-panel .cost-table tr', (all) =>
      all.map((r) => [...r.children].map((c) => c.innerText.trim())),
    );
  const row = async (name) => (await rows()).find((r) => r[0] === name);
  const until = (f, ...args) => page.waitForFunction(f, { timeout: 20_000 }, ...args);

  step('the finding, before anything is asked');
  const finding = await text('.insight');
  for (const said of [
    'Client A contributed £270 overall.',
    'Its bookkeeping cost £550 against £400 of the package fee.',
    '3 hours went on chasing documents, costing £150 in labour.',
    'Were those hours typical for Client A?',
  ])
    assert.ok(finding.includes(said), said);
  await press('What if chasing took half as long?');
  const what = await text('.insight-more');
  assert.match(what, /1\.5 hours would be free, worth £75/);
  assert.match(what, /shortfall would fall from £150 to £75/);
  assert.match(what, /not known/);
  await press('Compare months');
  assert.match(
    await text('.insight-more'),
    /^Client A’s bookkeeping: hours went from 8h 00m in \w+ \d+ to 11h 00m\. Contribution went from £0 in \w+ \d+ to −£150\.$/,
  );
  await shot('profit-finding');

  step('every way to a figure agrees');
  await pick('View by', 'client');
  await pick('Compare with', 'none');
  assert.deepEqual((await row('Client A')).slice(1), [
    '14h 36m',
    '£730',
    '£1,000',
    '£68.49',
    '£270',
    '27%',
  ]);
  assert.deepEqual((await row('Total')).slice(5), ['£570', '35.6%']);
  await press('Client A', '.cost-panel');
  const inA = (await rows()).find((r) => r[0] === 'Bookkeeping');
  await shot('profit-client');
  await pick('View by', 'service');
  assert.deepEqual((await row('Bookkeeping')).slice(5), ['£150', '15%']);
  await press('Bookkeeping', '.cost-panel');
  assert.deepEqual((await row('Client A')).slice(1), inA.slice(1));
  assert.deepEqual(inA.slice(5), ['−£150', '−37.5%']);
  await shot('profit-service');
  await pick('View by', 'practice');
  assert.equal((await row('Margin'))[1], '35.6%');
  await shot('profit-practice');

  step('following the finding, and clearing what it chose');
  await press('Show the breakdown', '.insight');
  await until(() => location.hash.includes('client=001'));
  assert.match(page.url(), /view=activity.*client=001.*service=bookkeeping/);
  assert.equal((await row('Chasing documents'))[1], '3h 00m');
  assert.match(await text('.cost-panel .table-note'), /Activities have no fee of their own/);
  await pick('View by', 'client');
  assert.match(await text('.filters'), /Client A, bookkeeping/, 'the filter stays');
  await page.reload();
  await page.waitForSelector('.filters');
  assert.match(await text('.filters'), /Client A, bookkeeping/, 'and is in the address');
  await press('Clear all filters');
  assert.equal(await page.$('.filters'), null);

  step('trying another split without saving it');
  await pick('Compare with', 'none');
  await press('Client A', '.cost-panel');
  await press('Change how the fee is split');
  const type = async (name, value) => {
    const box = await page.evaluateHandle(
      (n) =>
        [...document.querySelectorAll('.split-rows label')]
          .find((l) => l.innerText.startsWith(n))
          .querySelector('input'),
      name,
    );
    await box.focus();
    await box.evaluate((b) => b.select());
    await box.type(value);
  };
  await type('Bookkeeping', '550');
  assert.match(await text('.split-left'), /£150 more than the fee/);
  assert.equal(await page.$eval('.split-actions .dark', (b) => b.disabled), true);
  await type('Advisory', '250');
  const preview = await text('.split-preview');
  assert.match(preview, /Bookkeeping: −£150 to £0, breaking even/);
  assert.match(preview, /the practice at £570/);
  assert.match(preview, /doesn’t earn another pound/);
  await shot('profit-split');
  await press('Cancel', '.split');
  assert.equal((await rows()).find((r) => r[0] === 'Bookkeeping')[5], '−£150', 'nothing was saved');

  step('taking the split away and putting it back');
  await press('Change how the fee is split');
  await press('Stop splitting this fee');
  await until(() =>
    [...document.querySelectorAll('.inner')].some((r) =>
      /^Bookkeeping[\s\S]*Fee not split/.test(r.innerText),
    ),
  );
  assert.equal((await row('Client A'))[5], '£270', 'the client’s total holds');
  assert.match(await text('.insights'), /bookkeeping needs £550 of the £1,000 fee/);
  await shot('profit-unsplit');
  await press('Show what these figures are made of');
  await until(() => document.querySelectorAll('.record-body .record-list li').length > 0);
  await page.evaluate(() =>
    [...document.querySelectorAll('.record-body li')]
      .find((l) => l.innerText.includes('fee not split'))
      .querySelector('button')
      .click(),
  );
  await until(() =>
    [...document.querySelectorAll('.inner')].some((r) =>
      /^Bookkeeping[\s\S]*−£150/.test(r.innerText),
    ),
  );
  await shot('profit-records');

  step('questions, one following from another');
  const ask = async (q) => {
    const before = await page.$$eval('.turn', (t) => t.length);
    await page.type('.ask-form input', q);
    await page.keyboard.press('Enter');
    await until((n) => document.querySelectorAll('.turn').length > n, before);
    await sleep(100);
    return page.$$eval('.turn', (t) => t.at(-1).innerText);
  };
  assert.match(
    await ask("Is Client A's bookkeeping profitable?"),
    /cost £150 more than its fee[\s\S]*Worth doing/,
  );
  assert.match(await ask('Across all clients?'), /Bookkeeping contributed £150/);
  assert.match(await ask('Which one drove it?'), /Client A \(−£150\)/);
  assert.match(await ask('How sure are you?'), /Nothing known is missing/);
  assert.match(await ask('Should I drop Client A?'), /your decision[\s\S]*contributed £270/);
  const advice = await ask('What should I do first?');
  assert.match(advice, /one request on a set day/);
  assert.match(advice, /things to check or try/);
  // It was the tip beside the first answer, so it is not said again.
  assert.doesNotMatch(await ask('How much did Client A contribute?'), /Worth doing/);
  assert.match(await ask('Who is gaming their timesheet?'), /can’t tell that, and won’t guess/);
  // The rules alone stop at a word they do not know. The weights that come with Mirror read it.
  assert.match(
    await ask(
      'i used to do the books so i know they take forever lol, how long are they taking us in total',
    ),
    /took \d/,
  );
  await shot('profit-ask');

  step('asking which was meant');
  const offered = () =>
    page.$$eval('.turn', (all) =>
      [...all.at(-1).querySelectorAll('.reply-next button')].map((b) => b.textContent),
    );
  const unclear = 'client b dragging';
  await press('Clear', '.ask-panel');
  await until(() => document.querySelectorAll('.turn').length === 0);
  assert.match(await ask(unclear), /[Dd]id you mean (this|one of these)\?/);
  const choices = await offered();
  assert.ok(choices.length >= 2 && choices.length <= 4, choices.join(' / '));
  assert.equal(choices.at(-1), 'None of these');
  await shot('profit-which');
  const turns = await page.$$eval('.turn', (t) => t.length);
  await press(choices[0], '.turn:last-child .reply-next');
  await until((n) => document.querySelectorAll('.turn').length > n, turns);
  const chosen = await page.$$eval('.turn', (t) => t.at(-1).innerText);
  assert.ok(chosen.includes(choices[0]));
  assert.match(chosen, /Client B/);
  assert.doesNotMatch(chosen, /[Dd]id you mean/);
  // Typed instead of pressed.
  await press('Clear', '.ask-panel');
  await until(() => document.querySelectorAll('.turn').length === 0);
  assert.match(await ask(unclear), /[Dd]id you mean/);
  assert.doesNotMatch(await ask('the first one'), /[Dd]id you mean|didn’t follow/);
  await press('Clear', '.ask-panel');
  await until(() => document.querySelectorAll('.turn').length === 0);
  assert.match(await ask(unclear), /[Dd]id you mean/);
  assert.match(await ask('none of these'), /Try naming a client or a service/);

  step('saying what was understood, and changing it with one press');
  const fresh = async () => {
    await press('Clear', '.ask-panel');
    await until(() => document.querySelectorAll('.turn').length === 0);
  };
  const lastTurn = () => page.$$eval('.turn', (t) => t.at(-1).innerText);
  await fresh();
  assert.match(await ask('client a hours?'), /Taken as: How much time went on Client A\?/);
  const wasRead = await lastTurn();
  assert.match(wasRead, /Meant something else\?[\s\S]*All clients/);
  await shot('profit-taken');
  await press('All clients', '.turn:last-child .reply-changes');
  await until(() =>
    /How much time was there in total/.test(document.querySelector('.turn:last-child').innerText),
  );
  assert.equal(await page.$$eval('.turn', (t) => t.length), 1, 'put right in its place');

  step('questions suggested while typing');
  await page.type('.ask-form input', 'client a marg');
  await until(() => document.querySelectorAll('.ask-ideas [role=option]').length > 0);
  await shot('profit-ideas');
  await page.keyboard.press('ArrowDown');
  assert.equal(
    await page.$eval('.ask-form input', (i) => i.getAttribute('aria-activedescendant')),
    'ask-idea-0',
  );
  await page.keyboard.press('Enter');
  await until(() => document.querySelectorAll('.turn').length === 2);
  assert.match(await lastTurn(), /What was Client A’s margin\?/);
  assert.equal(await page.$('.ask-ideas'), null, 'the list goes');

  step('help, and a call about Reveal');
  assert.match(await ask('what does margin mean on here'), /share of the fee that is left/);
  assert.match(await ask('can i book a call about reveal'), /Miles, the founder of Reveal/);
  assert.equal(
    await page.$eval('.turn:last-child .reply-go a', (l) => new URL(l.href).host),
    'cal.com',
  );
  await shot('profit-call');
  await press('Ask Miles to get in touch', '.turn:last-child');
  await page.waitForSelector('dialog[open], [role=dialog]');
  await shot('profit-call-form');
  await page.keyboard.press('Escape');
  await until(() => !document.querySelector('dialog[open], [role=dialog]'));

  step('doing something only when its button is pressed');
  const feeOf = () => page.$$eval('.inner', (all) => all.map((r) => r.innerText).join('\n'));
  const fees = async () =>
    page.evaluate(async () => {
      const d = await new Promise((ok, no) => {
        const r = indexedDB.open('mirror');
        r.onsuccess = () => ok(r.result);
        r.onerror = no;
      });
      const read = (name) =>
        new Promise((ok) => {
          const r = d.transaction(name).objectStore(name).getAll();
          r.onsuccess = () => ok(r.result);
        });
      const all = [
        await read('fees'),
        (await read('facts')).filter((f) => ['fee', 'withdraw'].includes(f.kind)),
      ];
      d.close();
      return JSON.stringify(all);
    });
  const untouched = await fees();
  const table = await feeOf();
  assert.match(await ask('set client a to £1,250 a month'), /Set Client A’s fee to £1,250 a month/);
  assert.equal(await fees(), untouched, 'asking changes nothing');
  await shot('profit-offer');
  await press('No, leave it', '.turn:last-child');
  await until(() => /Left as it was/.test(document.querySelector('.turn:last-child').innerText));
  assert.equal(await fees(), untouched, 'nor does no');
  await ask('set client a to £1,250 a month');
  await press('Set the fee', '.turn:last-child');
  await until(() =>
    /Done\. The fee is £1,250/.test(document.querySelector('.turn:last-child').innerText),
  );
  assert.notEqual(await fees(), untouched);
  assert.match(await ask('what is the fee for client a'), /£1,250/);
  await shot('profit-done');
  await page.type('.ask-form input', 'undo that');
  await page.keyboard.press('Enter');
  await until(() => /Undone/.test(document.querySelector('.thread').innerText));
  await sleep(500);
  assert.equal(await feeOf(), table, 'every figure is as it was');

  step('a file of the questions, for the person to share or not');
  await press('Help Mirror learn from these questions', '.ask-panel');
  await page.waitForSelector('.ask-file textarea');
  const kept = await page.$eval('.ask-file textarea', (t) => t.value);
  assert.match(kept, /\[client\]/);
  assert.doesNotMatch(kept, /Client A|£1,250/);
  assert.match(kept, /put right to this/);
  const letter = () =>
    page.evaluate(() => document.querySelector('.ask-file a[href^="mailto:"]')?.href ?? null);
  await page.$eval('.ask-file textarea', (t) => t.select());
  await page.keyboard.type('1. how is [client] doing');
  assert.equal(
    await letter(),
    'mailto:hello@revealos.com?subject=Questions%20for%20Mirror&body=1.%20how%20is%20%5Bclient%5D%20doing',
    'what was changed is what goes in the email',
  );
  await shot('profit-file');
  await press('Close', '.ask-file');

  step('a question about Reveal, at most one a week');
  const chasing = 'How much time went on chasing documents?';
  const aboutReveal = () =>
    page.$$eval('.ask-panel button', (all) =>
      all.some((b) => b.innerText.trim() === 'Could Reveal do the chasing?'),
    );
  const invitedAt = (lastShownAt) =>
    page.evaluate(async (at) => {
      const d = await new Promise((ok, no) => {
        const r = indexedDB.open('mirror');
        r.onsuccess = () => ok(r.result);
        r.onerror = no;
      });
      const t = d.transaction('meta', 'readwrite');
      const kept = t.objectStore('meta').get('invitations');
      kept.onsuccess = () =>
        t.objectStore('meta').put({ ...kept.result, lastShownAt: at }, 'invitations');
      await new Promise((ok) => {
        t.oncomplete = ok;
      });
      d.close();
    }, lastShownAt);
  const DAY = 86_400_000;
  await press('Clear', '.ask-panel');
  await invitedAt(Date.now() - 6 * DAY);
  await ask(chasing);
  await sleep(500);
  assert.equal(await aboutReveal(), false, 'not within a week of an invitation');
  await press('Clear', '.ask-panel');
  await invitedAt(Date.now() - 8 * DAY);
  await ask(chasing);
  await page.waitForFunction(() =>
    document.querySelector('.ask-panel').innerText.includes('Could Reveal do the chasing?'),
  );
  await press('Clear', '.ask-panel');
  await ask(chasing);
  await sleep(500);
  assert.equal(await aboutReveal(), false, 'nor again after it was offered');

  step('putting a finding away');
  await press('Yes, that’s usual', '.insight');
  await until(
    () => !document.querySelector('.insights')?.innerText.includes('Client A’s bookkeeping cost'),
  );
  await page.reload();
  await page.waitForSelector('.cost-panel');
  await sleep(400);
  assert.ok(!(await text('body')).includes('Client A’s bookkeeping cost £150'));

  step('narrow window, keyboard and names');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(200);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `the page is ${wide}px too wide`);
  await shot('profit-narrow');
  const unnamed = await page.$$eval(
    '.cost-panel select, .cost-panel input, .ask-form input',
    (all) =>
      all.filter((e) => !e.labels?.length && !e.getAttribute('aria-label')).map((e) => e.outerHTML),
  );
  assert.deepEqual(unnamed, []);
  assert.deepEqual(errors, []);
  console.log('✓ profit and time work in Chrome');
} finally {
  await browser.close();
}
