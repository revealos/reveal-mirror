// Puts the questions to a language model in a real browser and scores what it chose in the same
// way as Mirror's own reader. Fetch a model first (fetch.mjs), then:
//   node eval/model/run.mjs qwen-2b                 the final set
//   node eval/model/run.mjs qwen-2b --set=held-out  another set
//   node eval/model/run.mjs qwen-2b --most=5        the first few, to see whether it runs at all
//   --every=2 asks every second case; --skip=10 leaves out the first ten cases; --minutes=5 stops asking after five minutes
// CHROME_PATH chooses the browser, such as Edge. Results are kept in lab-data/results/.

import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as FINAL from '../final.mjs';
import * as FOURTEENTH from '../fourteenth.mjs';
import * as HELD_OUT from '../held-out.mjs';
import * as KNOWN from '../questions.mjs';
import * as THIRTEENTH from '../thirteenth.mjs';
import * as TWELFTH from '../twelfth.mjs';
import { openModelPage } from './browser.mjs';
import { MODELS } from './models.mjs';
import { messages, opening, read, settled } from './reader.mjs';

const lib = new URL('../../apps/extension/lib/', import.meta.url);
const { answer, contextAfter, NO_CONTEXT } = await import(new URL('ask.ts', lib));
const { interpret } = await import(new URL('interpret.ts', lib));
const { monthsOf } = await import(new URL('made-up.ts', lib));

const root = fileURLToPath(new URL('../..', import.meta.url));
const option = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const model = MODELS[process.argv[2]];
if (!model) throw new Error(`Say which model: ${Object.keys(MODELS).join(', ')}`);
const set = option('set', 'final');
const SETS = {
  final: FINAL,
  'held-out': HELD_OUT,
  questions: KNOWN,
  twelfth: TWELFTH,
  thirteenth: THIRTEENTH,
  fourteenth: FOURTEENTH,
};
// Every second conversation, say, so that a short run still hears each voice in the set.
const every = Number(option('every', 1));
const CASES = SETS[set].CASES.filter((_, i) => i % every === 0);
// The later sets are asked on a day, with November shown.
const ASKED = ['twelfth', 'thirteenth', 'fourteenth'].includes(set)
  ? Date.UTC(2026, 11, 23, 10)
  : undefined;
const most = Number(option('most', Number.POSITIVE_INFINITY));
const skip = Number(option('skip', 0));
const minutes = Number(option('minutes', 20));

const { browser, page, memory, close } = await openModelPage();

const results = {
  model: model.id,
  revision: model.revision,
  set,
  browser: await browser.version(),
  device: `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()}`,
  graphics: await page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter();
    return a ? `${a.info.vendor} ${a.info.architecture}` : 'none';
  }),
  turns: [],
};
try {
  const before = memory();
  results.loadMs = Math.round(
    await page.evaluate(
      (id, kind, dtype) => window.start(id, kind, dtype),
      model.id,
      model.kind,
      model.dtype,
    ),
  );
  results.memoryMb = { before, loaded: memory() };
  console.log(`loaded in ${(results.loadMs / 1000).toFixed(1)} s`);
  if (model.keeps) {
    const month = monthsOf(KNOWN.SCENES.fixed, 'device').now;
    results.opening = await page.evaluate((m) => window.open(m), opening(month));
    console.log(
      `read what every question starts with in ${(results.opening.ms / 1000).toFixed(1)} s`,
    );
  }
  const until = Date.now() + minutes * 60_000;
  let count = 0;
  for (const c of CASES.slice(skip)) {
    const months = monthsOf(KNOWN.SCENES[c.scene], c.scope === 'practice' ? 'practice' : 'device');
    // Two arrangements: the model reads every question, or only those Mirror can't read itself.
    const context = { every: NO_CONTEXT, rest: NO_CONTEXT };
    for (const t of c.turns) {
      if (count >= most || Date.now() > until) break;
      count++;
      const turn = { ask: t.ask };
      for (const way of ['every', 'rest']) {
        const own = interpret(t.ask, context[way], months.now, ASKED);
        const mirror = settled(t.ask, context[way], months.now, ASKED);
        let operation = mirror ?? own;
        if (!mirror && (way === 'every' || own.op === 'unclear')) {
          const said = await page.evaluate(
            (m) => window.ask(m),
            messages(t.ask, context[way], months.now),
          );
          const chosen = read(said.reply, months.now);
          turn[way] = { ...said, allowed: chosen !== null };
          operation = chosen ?? { op: 'unclear' };
        }
        const a = answer(operation, months);
        context[way] = contextAfter(operation, a, context[way]);
        const wrong = KNOWN.faults(t, a);
        turn[way] = { ...turn[way], right: wrong.length === 0, wrong, lead: a.lead };
      }
      results.turns.push(turn);
      results.memoryMb.most = Math.max(results.memoryMb.most ?? 0, memory() ?? 0);
      const e = turn.every;
      console.log(
        `${e.right ? '✓' : '✗'}${turn.rest.right ? '✓' : '✗'} ${t.ask}${e.first ? `  [${(e.first / 1000).toFixed(1)} s, ${(e.all / 1000).toFixed(1)} s]` : ''}${e.right ? '' : `\n     ${e.reply ?? ''}`}`,
      );
    }
  }
} catch (e) {
  results.failed = String(e).slice(0, 500);
  console.log(`stopped: ${results.failed}`);
} finally {
  await close();
}

const total = CASES.reduce((n, c) => n + c.turns.length, 0);
const timed = results.turns.map((t) => t.every).filter((e) => e.first);
const at = (list, p) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length
    ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))])
    : null;
};
// The first question also prepares the graphics card, so it is counted apart.
const warm = timed.slice(1);
results.summary = {
  asked: results.turns.length,
  of: total,
  everyQuestion: results.turns.filter((t) => t.every.right).length,
  whenMirrorCannot: results.turns.filter((t) => t.rest.right).length,
  notAllowed: timed.filter((e) => !e.allowed).length,
  loadMs: results.loadMs,
  memoryMb: results.memoryMb,
  coldMs: timed[0] ? Math.round(timed[0].all) : null,
  firstTokenMedianMs: at(
    warm.map((e) => e.first),
    0.5,
  ),
  answerMedianMs: at(
    warm.map((e) => e.all),
    0.5,
  ),
  answerP95Ms: at(
    warm.map((e) => e.all),
    0.95,
  ),
};
mkdirSync(join(root, 'lab-data/results'), { recursive: true });
writeFileSync(
  join(root, 'lab-data/results', `${process.argv[2]}-${set}.json`),
  JSON.stringify(results, null, 2),
);
console.log(JSON.stringify(results.summary, null, 2));
process.exit(results.failed ? 1 : 0);
