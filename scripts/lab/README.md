# Page prediction lab

Tools for measuring how well a predictor recognises the task on a page and which element shows
the open client, using demo or trial accounts only.

What a predictor sees is defined in `packages/core/src/predict`: the page address as a template,
short interface labels that cannot carry client data, and the shape of elements that might show
the client. Names, amounts, identifiers and form values are never part of it.

1. Open the page in a Chrome started with remote debugging, for example with `e2e/trial.mjs`.
2. Capture it:
   `node scripts/lab/capture.mjs <app> <page id> <group> <part of the address>`
   This writes `fixtures.json` and `review.json` to `LAB_DIR` (default `.private/lab`), which
   must stay outside version control.
3. Label each page in a labels file, using the task codes in `TASKS` and the candidate ids
   shown in `review.json`.
4. Run a predictor and write results:
   `node scripts/lab/run.mjs fixtures.json labels.json run.json`
   Learned predictors are scored out of fold, with whole groups kept on one side.

Labels and results describe real screens of demo accounts and are kept out of this repository.
