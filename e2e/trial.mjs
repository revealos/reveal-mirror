// Opens Chrome with the release build of Mirror loaded, for trying it by hand:
//   pnpm build && node e2e/trial.mjs
// Uses its own profile in e2e/.artifacts/trial-profile, so your usual Chrome is untouched, and
// listens on a local debugging port (9333 by default) so a test script can look at what it does.
// Close the window to finish. To try a new build, close the window and run this again: an
// extension loaded this way does not survive being reloaded from inside Chrome.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { artifacts } from './browser.mjs';

const root = join(artifacts, '..', '..');
const port = process.env.TRIAL_PORT ?? '9333';
const profile = join(artifacts, 'trial-profile');
// Chrome keeps the previous build's background worker when a build with the same version number
// is loaded again. Clearing the stored worker makes each run use the build just made; sign-ins
// and Mirror's own data are kept.
rmSync(join(profile, 'Default', 'Service Worker'), { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  pipe: true,
  enableExtensions: true,
  defaultViewport: null,
  userDataDir: profile,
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

// Mirror opens its welcome page itself when first installed; open it here only if it did not.
await new Promise((r) => setTimeout(r, 1500));
const pages = await browser.pages();
if (!pages.some((p) => p.url().endsWith('/welcome.html'))) {
  const blank = pages.find((p) => p.url() === 'about:blank') ?? (await browser.newPage());
  await blank.goto(`chrome-extension://${id}/welcome.html`);
}
const xero =
  (await browser.pages()).find((p) => p.url() === 'about:blank') ?? (await browser.newPage());
await xero.goto('https://login.xero.com/');
console.log(`Debugging port ${port}. Close the Chrome window to finish.`);

await new Promise((resolve) => browser.on('disconnected', resolve));
