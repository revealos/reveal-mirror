// Prints the monthly report as a PDF for practices of several sizes, with and without names and
// staff cost. The foot of the report must never be on a page by itself.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifacts, launch, sleep } from './browser.mjs';
import { example, keyOf, stretch } from './example-data.mjs';
import { loadExample } from './load-example.mjs';

const MINUTE = 60_000;
const NAMES = [
  'Ashby Lettings',
  'Kiln & Co',
  'Millbrook Joinery',
  'Tidewater Boats',
  'Oakhurst Vets',
  'Fenwick and Daughters Funeral Directors',
  'Larkspur Nurseries',
  'Coldharbour Coffee',
  'Pennine Roofing',
  'Saltmarsh Studios',
];
const APPS = ['xero', 'quickbooks', 'sage'];

/** The example practice of two clients, with more added up to `size`. All of it is made up. */
function practice(now, size, costed) {
  const data = example(now);
  const d = new Date(now);
  const month = (back) => new Date(d.getFullYear(), d.getMonth() - back, 1);
  NAMES.slice(0, size - 2).forEach((label, i) => {
    const provider = APPS[i % APPS.length];
    const orgKey = `${provider}.more-${i}`;
    const start = month(1).getTime() + (8 + i) * 86_400_000 + 9 * 60 * MINUTE;
    for (const [k, task] of ['bank_reconciliation', 'purchases'].entries())
      data.observations.push(
        ...stretch(start + k * 150 * MINUTE, 60 + 7 * i, orgKey, task).map((o) =>
          o.kind === 'context' ? { ...o, provider } : o,
        ),
      );
    data.clients.push({ orgKey, ref: i + 3, firstSeen: 0, label });
    data.fees.push({ orgKey, feePence: 30_000 + 4_000 * i, set: keyOf(month(2)) });
    data.meta.soleClients.push(`${orgKey}|${keyOf(month(1))}`);
  });
  if (!costed) {
    delete data.meta.labourPence;
    data.facts = data.facts.filter((f) => f.kind !== 'labour');
  }
  return { data, month: keyOf(month(1)) };
}

const pagesIn = (pdf) =>
  (
    Buffer.from(pdf)
      .toString('latin1')
      .match(/\/Type\s*\/Page\b/g) ?? []
  ).length;

const { browser, id } = await launch();
try {
  const now = Date.now();
  const faults = [];
  for (const size of [2, 7, 8, 12])
    for (const costed of [true, false]) {
      const page = await browser.newPage();
      await page.goto(`chrome-extension://${id}/report.html`);
      await page.evaluate(
        () =>
          new Promise((done, fail) => {
            const open = indexedDB.open('mirror');
            open.onerror = () => fail(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const names = ['observations', 'facts', 'clients', 'fees', 'meta'];
              const tx = db.transaction(names, 'readwrite');
              for (const n of names) tx.objectStore(n).clear();
              tx.oncomplete = () => {
                db.close();
                done();
              };
            };
          }),
      );
      const { data, month } = practice(now, size, costed);
      await loadExample(page, data);
      await page.goto(`chrome-extension://${id}/report.html?month=${month}`);
      await page.waitForSelector('.sheet .rtable');
      for (const named of [false, true]) {
        if (named) await page.click('.toolbar input[type=checkbox]');
        await sleep(100);
        const print = () =>
          page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
        const whole = await print();
        const hide = await page.addStyleTag({
          content: '.report-foot { display: none !important }',
        });
        const footless = pagesIn(await print());
        await hide.evaluate((e) => e.remove());
        const pages = pagesIn(whole);
        const what = `${size} clients, ${costed ? 'staff cost' : 'no staff cost'}, ${named ? 'names' : 'no names'}`;
        console.log(
          `· ${what}: ${pages} pages${pages > footless ? ', the last with only the foot' : ''}`,
        );
        if (pages > footless) faults.push(what);
        writeFileSync(
          join(
            artifacts,
            `report-${size}-${costed ? 'cost' : 'nocost'}-${named ? 'names' : 'refs'}.pdf`,
          ),
          whole,
        );
      }
      await page.close();
    }
  assert.deepEqual(faults, []);
  console.log('✓ the report prints without a page for its foot alone');
} finally {
  await browser.close();
}
