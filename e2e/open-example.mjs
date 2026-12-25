// Opens Chrome with Mirror and an example practice in it, to try by hand: `pnpm example`. It uses a
// profile of its own, which is deleted when the window is closed, and nothing in it is real.
// `pnpm example:all` adds a practice of three with a change to look at, and comparisons with sixty
// made-up practices, from a service that runs on this computer for as long as the window is open.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { everyday, example, keyOf, wholePractice } from './example-data.mjs';
import { loadExample } from './load-example.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const all = process.argv.includes('--all');

/** The comparison service with its made-up practices. Its first line says where it is. */
async function comparisons() {
  const service = spawn(process.execPath, ['scripts/bench/demo.mjs', '--serve', '4391'], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  // However this ends, the service must not be left holding its port.
  process.once('exit', () => service.kill());
  const said = await new Promise((resolve, reject) => {
    createInterface({ input: service.stdout }).on('line', (line) => {
      if (line.startsWith('{')) resolve(JSON.parse(line));
    });
    service.once('exit', () => reject(new Error('the comparison service stopped')));
  });
  return { ...said, stop: () => service.kill() };
}

const demo = all ? await comparisons() : null;
process.env.HEADFUL = '1';
const { browser, id } = await launch(
  // The example must never reach the real service with its made-up practice.
  ['--window-size=1440,1000', '--host-resolver-rules=MAP api.revealos.com 127.0.0.1:9'],
  all ? join(root, 'apps/extension/.output-bench/chrome-mv3') : undefined,
);
const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.setViewport(null);
const url = (path) => `chrome-extension://${id}/${path}`;
await page.goto(url('dashboard.html'));
await page.waitForSelector('h1');
const now = Date.now();
const data = example(now);
data.observations.push(...everyday(now));
if (all) Object.assign(data.meta, wholePractice(now));
await loadExample(page, data);
const today = new Date(now);
const month = keyOf(new Date(today.getFullYear(), today.getMonth() - 1, 1));
await page.goto('about:blank');
await page.goto(url(`dashboard.html#month=${month}`));
if (all)
  for (const path of [`review.html?month=${month}`, 'settings.html#comparisons']) {
    const tab = await browser.newPage();
    await tab.setViewport(null);
    await tab.goto(url(path));
  }
await page.bringToFront();
console.log('The example is open in Chrome. Close the window to finish.');
if (demo) console.log(`To try taking part, paste this invitation in Settings: ${demo.invite}`);
await new Promise((done) => browser.once('disconnected', done));
demo?.stop();
