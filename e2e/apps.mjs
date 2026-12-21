// End-to-end check that applications read from the address alone are measured in a real Chrome:
//   pnpm e2e
// Each application's hosts point at a local stand-in, so no real site is visited.
import assert from 'node:assert/strict';
import { launch, sleep, step } from './browser.mjs';
import { startFakeXero } from './fake-xero.mjs';

const CH = 'find-and-update.company-information.service.gov.uk';

const { server, port } = await startFakeXero();
const { browser, id } = await launch([
  `--host-resolver-rules=MAP ${CH} 127.0.0.1:${port}`,
  '--ignore-certificate-errors',
]);

try {
  step(`extension loaded (${id})`);
  const tab = (await browser.pages())[0] ?? (await browser.newPage());
  await tab.bringToFront();

  step('Companies House: a company’s filing history, then a search');
  await tab.goto(`https://${CH}/company/00445790/filing-history`);
  await sleep(8_000);
  await tab.goto(`https://${CH}/search?q=harbour`);
  await sleep(8_000);

  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const observations = await popup.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('mirror');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('observations').objectStore('observations').getAll();
          all.onsuccess = () => resolve(all.result);
        };
      }),
  );
  const everything = JSON.stringify(observations);
  for (const secret of ['00445790', 'harbour', 'company-information', 'filing-history']) {
    assert(!everything.includes(secret), `stored data must not contain "${secret}"`);
  }
  const ch = observations.filter((o) => o.kind === 'context' && o.provider === 'companies_house');
  assert(ch.length >= 2, 'both Companies House pages are recorded');
  assert(
    ch.every((o) => o.workflow === 'filing' && o.taskSource === 'address'),
    'Companies House pages count as company filings, read from the address',
  );
  assert(ch[0].orgKey && ch[0].source !== 'none', 'the company is kept, as a hashed key');
  assert(!ch.at(-1).orgKey, 'a search is about no one company');
  step('Companies House measured, with the company hashed and nothing of the address kept');
  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
