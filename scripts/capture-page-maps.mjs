#!/usr/bin/env node
// Captures the layout signature of a page open in a Chrome started with remote debugging (for
// example the trial window from e2e/trial.mjs), for adding to apps/extension/lib/page-maps.ts.
// Use demo or trial accounts only. Only element types, roles and layout class names leave the
// page; no text, values or links are read.
//
//   node scripts/capture-page-maps.mjs <provider> <task> <part of the page address> [port]
//   node scripts/capture-page-maps.mjs xero reporting go.xero.com/app/ 9333
import puppeteer from 'puppeteer-core';
import { shapeSignature, shapeTokens } from '../packages/core/src/pagemap.ts';

const [provider, workflow, match, port = '9333'] = process.argv.slice(2);
if (!provider || !workflow || !match) {
  console.error('Usage: capture-page-maps.mjs <provider> <task> <part of the page address> [port]');
  process.exit(2);
}

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}` });
try {
  const page = (await browser.pages()).find((p) => p.url().includes(match));
  if (!page) throw new Error(`No open tab whose address contains "${match}"`);
  const skeleton = await page.evaluate(() => {
    const strip = (el) => ({
      t: el.tagName,
      r: el.getAttribute('role'),
      c: el.getAttribute('class'),
      k: [...el.children].map(strip),
    });
    return strip(document.body);
  });
  const toNode = (s) => ({
    tagName: s.t,
    getAttribute: (name) => (name === 'role' ? s.r : name === 'class' ? s.c : null),
    children: s.k.map(toNode),
  });
  const signature = shapeSignature(shapeTokens(toNode(skeleton)));
  console.log(JSON.stringify({ provider, workflow, signature }));
} finally {
  await browser.disconnect();
}
