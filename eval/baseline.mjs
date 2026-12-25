// Scores what Mirror makes of each set of questions:
//   node eval/baseline.mjs            the totals, by the rules alone and with the weights, and every miss
import { readFileSync } from 'node:fs';
import { SETS } from './advice.mjs';
import * as EIGHTH from './eighth.mjs';
import * as ELEVENTH from './eleventh.mjs';
import * as FIFTEENTH from './fifteenth.mjs';
import * as FIFTH from './fifth.mjs';
import * as FINAL from './final.mjs';
import * as FOURTEENTH from './fourteenth.mjs';
import * as FRESH from './fresh.mjs';
import * as HELD_OUT from './held-out.mjs';
import * as NINTH from './ninth.mjs';
import * as KNOWN from './questions.mjs';
import * as SEVENTH from './seventh.mjs';
import * as SIXTH from './sixth.mjs';
import * as TENTH from './tenth.mjs';
import * as THIRTEENTH from './thirteenth.mjs';
import * as TWELFTH from './twelfth.mjs';

const lib = new URL('../apps/extension/lib/', import.meta.url);
const { answer, contextAfter, NO_CONTEXT } = await import(new URL('ask.ts', lib));
const { adviceAnswer, asksForAdvice, NOTHING_KNOWN } = await import(new URL('advice.ts', lib));
const { adviceMeant, choicesFor } = await import(new URL('did-you-mean.ts', lib));
const { interpret } = await import(new URL('interpret.ts', lib));
const { monthsOf } = await import(new URL('made-up.ts', lib));
const { readTwice, readyWeights } = await import(new URL('second-reader.ts', lib));
const weights = readyWeights(JSON.parse(readFileSync(new URL('reader-weights.json', lib), 'utf8')));

/** The day the later sets are asked on, with November shown. The others were written without one. */
const ASKED = Date.UTC(2026, 11, 23, 10);
const DATED = new Set([
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
]);

for (const [name, { CASES }] of [
  ['questions', KNOWN],
  ['held-out', HELD_OUT],
  ['final', FINAL],
  ['fresh', FRESH],
  ['fifth', FIFTH],
  ['sixth', SIXTH],
  ['seventh', SEVENTH],
  ['eighth', EIGHTH],
  ['ninth', NINTH],
  ['tenth', TENTH],
  ['eleventh', ELEVENTH],
  ['twelfth', TWELFTH],
  ['thirteenth', THIRTEENTH],
  ['fourteenth', FOURTEENTH],
  ['fifteenth', FIFTEENTH],
]) {
  let count = 0;
  let byRules = 0;
  /** What Mirror asks back about: how often, how often the right reading is there, and what for. */
  const asked = { times: 0, there: 0, needless: 0 };
  const missed = [];
  for (const c of CASES) {
    const months = monthsOf(KNOWN.SCENES[c.scene], c.scope === 'practice' ? 'practice' : 'device');
    let context = NO_CONTEXT;
    let alone = NO_CONTEXT;
    const at = DATED.has(name) ? ASKED : undefined;
    for (const t of c.turns) {
      count++;
      const rules = interpret(t.ask, alone, months.now, at);
      const first = answer(rules, months);
      alone = contextAfter(rules, first, alone);
      if (KNOWN.faults(t, first).length === 0) byRules++;
      const was = context;
      const operation = readTwice(t.ask, context, months.now, at, weights);
      const a = answer(operation, months);
      context = contextAfter(operation, a, context);
      const wrong = KNOWN.faults(t, a);
      const seen = [t.ask, operation, was, months.now, null, at, weights];
      const back =
        asksForAdvice(t.ask, was, months) || adviceMeant(...seen) ? null : choicesFor(...seen);
      if (back) {
        const given = back.choices.map((ch) =>
          ch.advise ? adviceAnswer(months, ch.advise, NOTHING_KNOWN) : answer(ch.operation, months),
        );
        if (back.note) given.push(answer(back.note, months));
        asked.times++;
        if (!wrong.length) asked.needless++;
        if (given.some((g) => KNOWN.faults(t, g).length === 0)) asked.there++;
      }
      if (wrong.length)
        missed.push(`  ${t.ask}\n    ${wrong.join('; ')}\n    ${a.lead} ${a.support.join(' ')}`);
    }
  }
  const right = count - missed.length;
  console.log(
    `${name}: ${right} of ${count} (${((100 * right) / count).toFixed(1)}%), by the rules alone ${byRules}. ` +
      `Asked back ${asked.times} times: the right reading was there for ${asked.there}, and ${asked.needless} were right already`,
  );
  for (const m of missed) console.log(m);
}

// Asking what to do next. The last thing talked about is Client B.
const about = { all: {}, a: { client: 'a' }, b: { client: 'b' }, previous: { client: 'b' } };
SETS.forEach(({ asks, others }, i) => {
  const months = monthsOf(KNOWN.SCENES.fixed);
  const context = { ...NO_CONTEXT, focus: { client: 'b' } };
  const read = (text) => asksForAdvice(text, context, months);
  const missed = asks.filter(({ text, about: what }) => {
    const wanted = JSON.stringify(about[what] ?? { service: what });
    return JSON.stringify(read(text)?.where) !== wanted;
  });
  const taken = others.filter((text) => read(text) !== null);
  console.log(
    `advice ${i + 1}: ${asks.length - missed.length} of ${asks.length} read, ${others.length - taken.length} of ${others.length} left alone`,
  );
  for (const { text } of missed) console.log(`  not read: ${text}`);
  for (const text of taken) console.log(`  taken: ${text}`);
});
