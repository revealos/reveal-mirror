// Shared set-up for the end-to-end tests: launches Chrome with the test build of the extension.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The test build, which is allowed on its stand-in hosts from the start. */
export const extensionPath = join(root, 'apps/extension/.output-e2e/chrome-mv3');
export const artifacts = join(root, 'e2e/.artifacts');
mkdirSync(artifacts, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const step = (text) => console.log(`· ${text}`);

/** Starts Chrome, installs the extension and waits for its worker. Set CHROME_PATH to override. */
export async function launch(args = [], path = extensionPath) {
  const browser = await puppeteer.launch({
    executablePath:
      process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: !process.env.HEADFUL,
    pipe: true,
    enableExtensions: true,
    // As in ordinary use, the Back button brings a page back as it was, scripts and all.
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
    args: [
      ...args,
      '--no-first-run',
      '--window-size=1280,900',
      // CI runners do not allow Chrome's sandbox; local runs keep it.
      ...(process.env.CI ? ['--no-sandbox'] : []),
    ],
  });
  const extension = await browser.installExtension(path);
  const id = typeof extension === 'string' ? extension : extension.id;
  await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`),
  );
  await sleep(1500);
  return { browser, id };
}
