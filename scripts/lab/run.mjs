#!/usr/bin/env node
// Runs a predictor over captured benchmark pages and writes results in the evaluation kit's
// run format. Learned predictors are scored out of fold: each page is predicted by a model
// trained without any page from its group.
//
//   node scripts/lab/run.mjs <fixtures.json> <labels.json> <out.json> [--no-rules] [--folds 5]
//     [--min-confidence 0.5]   below this the predictor answers unknown; 0 always answers
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { trainBaseline } from '../../packages/core/src/predict/baseline.ts';
import { TASKS } from '../../packages/core/src/predict/features.ts';

const args = process.argv.slice(2);
const [fixturesFile, labelsFile, outFile] = args;
if (!fixturesFile || !labelsFile || !outFile) {
  console.error(
    'Usage: run.mjs <fixtures.json> <labels.json> <out.json> [--no-rules] [--folds 5] [--min-confidence 0.5]',
  );
  process.exit(2);
}
const useRules = !args.includes('--no-rules');
const confArg = args.indexOf('--min-confidence');
const minConfidence = confArg >= 0 ? Number(args[confArg + 1]) : undefined;
const foldsArg = args.indexOf('--folds');
const wantFolds = foldsArg >= 0 ? Number(args[foldsArg + 1]) : 5;

const fixtures = new Map(JSON.parse(readFileSync(fixturesFile, 'utf8')).map((f) => [f.id, f]));
const labels = JSON.parse(readFileSync(labelsFile, 'utf8'));
const missing = labels.filter((l) => !fixtures.has(l.id)).map((l) => l.id);
if (missing.length) {
  console.error(`No captured page for: ${missing.join(', ')}`);
  process.exit(1);
}

// Whole groups go to one fold, so near-identical pages never sit on both sides.
const groups = [...new Set(labels.map((l) => l.group ?? l.id))].sort();
const folds = Math.max(2, Math.min(wantFolds, groups.length));
const foldOf = new Map(groups.map((g, i) => [g, i % folds]));

const predictions = new Map();
let name = 'baseline';
for (let fold = 0; fold < folds; fold++) {
  const isTest = (l) => foldOf.get(l.group ?? l.id) === fold;
  const training = labels
    .filter((l) => !isTest(l) && TASKS.includes(l.task))
    .map((l) => ({ features: fixtures.get(l.id).features, task: l.task, group: l.group ?? l.id }));
  const predictor = trainBaseline(training, { useRules, minConfidence });
  name = predictor.name;
  for (const l of labels.filter(isTest)) {
    const features = fixtures.get(l.id).features;
    const start = performance.now();
    let row;
    try {
      const p = predictor.predict(features);
      row = {
        id: l.id,
        status: 'ok',
        app: features.app,
        task: p.task,
        candidateIds: features.candidates.map((c) => c.id),
        clientCandidateId: p.clientCandidateId,
        // Mirror never assigns a client automatically from a prediction; people confirm.
        autoClient: null,
        elapsedMs: performance.now() - start,
        taskConfidence: p.taskConfidence,
        clientConfidence: p.clientConfidence,
      };
    } catch {
      row = {
        id: l.id,
        status: 'error',
        app: null,
        task: null,
        candidateIds: features.candidates.map((c) => c.id),
        clientCandidateId: null,
        autoClient: null,
        elapsedMs: performance.now() - start,
        taskConfidence: null,
        clientConfidence: null,
      };
    }
    predictions.set(l.id, row);
  }
}

const run = {
  model: name,
  backend: 'node',
  mode: `grouped-${folds}-fold`,
  downloadBytes: null,
  peakIncrementalBytes: null,
  pairedEnergy: [],
  predictions: labels.map((l) => predictions.get(l.id)),
};
writeFileSync(outFile, JSON.stringify(run, null, 1));
console.log(`${name}: ${labels.length} pages, ${folds} folds → ${outFile}`);
