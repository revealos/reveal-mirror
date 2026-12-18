// Opens Chrome with the release build of Mirror loaded, for trying it by hand:
//   pnpm build && node e2e/trial.mjs
// Uses its own profile in e2e/.artifacts/trial-profile, so your usual Chrome is untouched, and
// listens on a local debugging port (9333 by default) so a test script can look at what it does.
// Close the window to finish. To try a new build, close the window and run this again: an
// extension loaded this way does not survive being reloaded from inside Chrome.
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { artifacts } from './browser.mjs';

const root = join(artifacts, '..', '..');
const port = process.env.TRIAL_PORT ?? '9333';
const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  pipe: true,
  enableExtensions: true,
  defaultViewport: null,
  userDataDir: join(artifacts, 'trial-profile'),
  args: [
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    '--no-first-run',
    '--window-size=1400,950',
  ],
});

const extension = await browser.installExtension(join(root, 'apps/extension/.output/chrome-mv3'));
const id = typeof extension === 'string' ? extension : extension.id;
console.log(`Mirror loaded: chrome-extension://${id}/`);

const [first] = await browser.pages();
const setup = first ?? (await browser.newPage());
await setup.goto(`chrome-extension://${id}/popup.html`);
const xero = await browser.newPage();
await xero.goto('https://login.xero.com/');
console.log(`Debugging port ${port}. Close the Chrome window to finish.`);

await new Promise((resolve) => browser.on('disconnected', resolve));
