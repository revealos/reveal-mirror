#!/usr/bin/env node
// Tries a proposed mapping from a kind of page to a task against the mappings Mirror has now, on
// labelled pages it was not made from. It changes no file: when the mapping passes, it prints the
// change for a person to make and review.
//
//   node scripts/lab/gate.mjs <family> <task> <made from pages up to, 2026-12-31> <pages.json>
//     [more pages.json...] [--list mappings.json]   try it on another list, such as the made-up one
//
// Without --list it is judged for the list Mirror ships, and made-up pages do not support it.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { PAGE_FAMILIES, TASK_ANSWERS } from '../../packages/core/src/bench/contract.ts';
import { answerFor, gate, promoted } from '../../packages/core/src/predict/gate.ts';
import { MAPPINGS } from '../../packages/core/src/providers/mappings.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--list');
const listFile = at >= 0 ? args.splice(at, 2)[1] : null;
const [family, task, madeFrom, ...files] = args;
const known = PAGE_FAMILIES.includes(family) && TASK_ANSWERS.includes(task) && task !== 'other';
if (
  !known ||
  !/^\d{4}-\d{2}-\d{2}$/.test(madeFrom ?? '') ||
  files.length === 0 ||
  (at >= 0 && !listFile)
) {
  console.error(
    'Usage: gate.mjs <family> <task> <made from pages up to> <pages.json> [more...] [--list mappings.json]',
  );
  process.exit(2);
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const pages = files.flatMap(json);
const real = listFile === null;
const list = real ? MAPPINGS : json(listFile);
const candidate = { family, task, madeFrom };
const result = gate(candidate, list, pages, { real });
const next = promoted(list, candidate, {
  pages: real ? 'real' : 'made-up',
  on: new Date().toISOString().slice(0, 10),
  tried: result.tried,
  right: result.right,
});

/** Microseconds for one answer, and the size of the list in memory as text. */
const cost = (l) => {
  const ROUNDS = 200;
  for (const p of pages) answerFor(p, l);
  const start = performance.now();
  for (let k = 0; k < ROUNDS; k++) for (const p of pages) answerFor(p, l);
  const us = ((performance.now() - start) * 1000) / (ROUNDS * pages.length);
  return { us, bytes: JSON.stringify(l).length };
};
const [costNow, costThen] = [cost(list), cost(next)];

const percent = (n) => (n === null ? '-' : `${Math.round(n * 100)}%`);
const row = (s) =>
  s
    ? `${percent(s.precision).padStart(5)} ${percent(s.recall).padStart(5)} ${percent(s.coverage).padStart(5)} ${String(s.abstained).padStart(5)} ${String(s.wrongClient).padStart(5)}`
    : ' '.repeat(29);
console.log(`${family} as ${task}, ${real ? 'for the list Mirror ships' : `for ${listFile}`}`);
console.log(
  `${pages.length} pages, ${pages.filter((p) => p.pages === 'real').length} of them real. Smart mode is not run.\n`,
);
console.log(`${' '.repeat(32)}${'now'.padEnd(32)}with the mapping`);
const heads = ' prec   rec cover  none wrong client'.slice(0, 29);
console.log(`${' '.repeat(32)}${heads}   ${heads}`);
for (const s of result.after)
  console.log(`${s.of.padEnd(32)}${row(result.before.find((b) => b.of === s.of))}   ${row(s)}`);
console.log('\nprec: right when it answers. rec: of the pages for the task, how many it named.');
console.log('cover: answered at all. none: left without a task. wrong: given to a wrong client.');
console.log(
  `\nTime for one answer: ${costNow.us.toFixed(1)} µs now, ${costThen.us.toFixed(1)} µs with it. Size of the list: ${costNow.bytes} bytes now, ${costThen.bytes} with it.`,
);
console.log(`Would put right: ${result.fixes.join(', ') || 'nothing'}`);
console.log(`Would break: ${result.breaks.join(', ') || 'nothing'}`);

if (!result.passes) {
  console.log(`\nREFUSED\n${result.refused.map((r) => `- ${r}`).join('\n')}`);
  process.exit(1);
}
const added = next.sets.at(-1);
console.log(
  `\nPASSED on later pages from ${result.tried} accounts, ${result.right} of them all right. Nothing was changed. To use it, add this set to ${real ? 'packages/core/src/providers/mappings.ts' : listFile} and set "current" to ${added.version}. To go back, set "current" to ${list.current}.\n`,
);
console.log(JSON.stringify(added, null, 2));
