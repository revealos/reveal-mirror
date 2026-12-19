#!/usr/bin/env node
// Captures one benchmark page from a Chrome started with remote debugging, such as the trial
// window from e2e/trial.mjs. Use demo or trial accounts only.
//
// Saves the page's structure, with the short text of headings and controls, to pages/<id>.json
// in a private folder outside version control, then prints what the page reader keeps of it.
// scripts/lab/extract.mjs turns the saved pages into benchmark fixtures, so the reader can be
// improved and rerun without visiting the sites again.
//
//   node scripts/lab/capture.mjs <app> <page id> <group> <part of the page address> [port]
//   LAB_DIR=.private/lab LAB_BLOCKLIST="name one,name two" node scripts/lab/capture.mjs ...
//
// LAB_BLOCKLIST stops the capture when the page mentions any listed text, as a guard against
// capturing a real organisation by mistake.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { extractFeatures } from '../../packages/core/src/predict/extract.ts';

const [app, id, group, match, port = '9333'] = process.argv.slice(2);
if (!app || !id || !group || !match) {
  console.error('Usage: capture.mjs <app> <page id> <group> <part of the page address> [port]');
  process.exit(2);
}
const dir = process.env.LAB_DIR ?? '.private/lab';
const blocklist = (process.env.LAB_BLOCKLIST ?? '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const browser = await puppeteer.connect({
  browserURL: `http://127.0.0.1:${port}`,
  // Keep the window's real size; the default would render pages at 800 by 600.
  defaultViewport: null,
});
try {
  const page = (await browser.pages()).find((p) => p.url().includes(match));
  if (!page) throw new Error(`No open tab whose address contains "${match}"`);
  const blocked = await page.evaluate(
    (words) => words.some((w) => (document.body.textContent ?? '').toLowerCase().includes(w)),
    blocklist,
  );
  if (blocked) throw new Error('The page mentions a blocked name; nothing was captured.');

  const { host, pathname, skeleton } = await page.evaluate(() => {
    const ATTRS = [
      'class',
      'role',
      'aria-haspopup',
      'aria-current',
      'aria-selected',
      'aria-hidden',
      'hidden',
    ];
    const KIND = /^(button|a|h1|h2|h3)$/i;
    const ROLES = /^(button|menuitem|link|tab|heading|combobox|listbox)$/;
    const strip = (el) => {
      const a = {};
      // Elements not on screen (closed dialogs and menus) are marked hidden and not walked.
      // A box-less wrapper (display: contents) reports itself not visible even when its
      // children are on screen, so it is walked like any other element.
      const wrapper = getComputedStyle(el).display === 'contents';
      if (!wrapper && el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) {
        return { t: el.tagName, a: { hidden: '' }, x: null, k: [] };
      }
      for (const name of ATTRS) {
        const v = el.getAttribute(name);
        if (v !== null) a[name] = v;
      }
      const readsText = KIND.test(el.tagName) || ROLES.test(a.role ?? '');
      return {
        t: el.tagName,
        a,
        x: readsText ? (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) : null,
        k: [...el.children].map(strip),
      };
    };
    return { host: location.host, pathname: location.pathname, skeleton: strip(document.body) };
  });

  const toNode = (s) => ({
    tagName: s.t,
    getAttribute: (name) => s.a[name] ?? null,
    children: s.k.map(toNode),
    textContent: s.x,
  });
  const features = extractFeatures(app, host, pathname, toNode(skeleton));

  mkdirSync(join(dir, 'pages'), { recursive: true });
  writeFileSync(
    join(dir, 'pages', `${id}.json`),
    JSON.stringify({ id, app, group, host, pathname, skeleton }),
  );
  console.log(
    `${id}: ${features.route} · ${features.landmarks.length} labels · ${features.candidates.length} candidates`,
  );
} finally {
  await browser.disconnect();
}
