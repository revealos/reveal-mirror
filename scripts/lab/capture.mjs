#!/usr/bin/env node
// Captures one benchmark page from a Chrome started with remote debugging, such as the trial
// window from e2e/trial.mjs. Use demo or trial accounts only.
//
// Writes the page's allowed features (see packages/core/src/predict) to fixtures.json, and a
// review note listing each client candidate's visible text to review.json so a person can mark
// the right one when labelling. Both files go to a private folder outside version control.
//
//   node scripts/lab/capture.mjs <app> <page id> <group> <part of the page address> [port]
//   LAB_DIR=.private/lab LAB_BLOCKLIST="name one,name two" node scripts/lab/capture.mjs ...
//
// LAB_BLOCKLIST stops the capture when the page mentions any listed text, as a guard against
// capturing a real organisation by mistake.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}` });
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

  // The candidates' visible text, in the same order, for the person labelling the page only.
  const texts = [];
  const collect = (s, inChrome) => {
    const role = s.a.role ?? '';
    const here = inChrome || /^(header|nav)$/i.test(s.t) || /^(banner|navigation)$/.test(role);
    if (s.x !== null && s.x) texts.push({ text: s.x, inChrome: here });
    for (const k of s.k) collect(k, here);
  };
  collect(skeleton, false);

  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const read = (file) =>
    existsSync(join(dir, file)) ? JSON.parse(readFileSync(join(dir, file), 'utf8')) : [];
  const fixtures = read('fixtures.json').filter((f) => f.id !== id);
  fixtures.push({ id, app, group, features });
  writeFileSync(join(dir, 'fixtures.json'), JSON.stringify(fixtures, null, 1));
  const review = read('review.json').filter((r) => r.id !== id);
  review.push({
    id,
    route: features.route,
    landmarks: features.landmarks,
    candidates: features.candidates,
    texts,
  });
  writeFileSync(join(dir, 'review.json'), JSON.stringify(review, null, 1));
  console.log(
    `${id}: ${features.route} · ${features.landmarks.length} labels · ${features.candidates.length} candidates`,
  );
} finally {
  await browser.disconnect();
}
