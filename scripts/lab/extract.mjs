#!/usr/bin/env node
// Runs the page reader over every page saved by capture.mjs and writes the benchmark fixtures.
//
//   node scripts/lab/extract.mjs <lab folder> [more folders...]
//
// Writes, to the first folder: fixtures.json (what a predictor sees) and review.json (the same,
// plus each client candidate's text, for the person labelling the pages only).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractFeatures } from '../../packages/core/src/predict/extract.ts';

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error('Usage: extract.mjs <lab folder> [more folders...]');
  process.exit(2);
}
const toNode = (s) => ({
  tagName: s.t,
  getAttribute: (name) => s.a[name] ?? null,
  children: s.k.map(toNode),
  textContent: s.x,
});

const fixtures = [];
const review = [];
for (const dir of dirs) {
  const pages = join(dir, 'pages');
  if (!existsSync(pages)) continue;
  for (const file of readdirSync(pages)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const page = JSON.parse(readFileSync(join(pages, file), 'utf8'));
    const texts = {};
    const features = extractFeatures(page.app, page.host, page.pathname, toNode(page.skeleton), {
      onCandidate: (cid, text) => {
        texts[cid] = text;
      },
    });
    fixtures.push({ id: page.id, app: page.app, group: page.group, features });
    review.push({ id: page.id, ...features, texts });
  }
}
writeFileSync(join(dirs[0], 'fixtures.json'), JSON.stringify(fixtures, null, 1));
writeFileSync(join(dirs[0], 'review.json'), JSON.stringify(review, null, 1));
console.log(`${fixtures.length} pages → ${join(dirs[0], 'fixtures.json')}`);
