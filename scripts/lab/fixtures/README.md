# Made-up pages

Every address, account and label here was invented for tests. The pages are marked `made-up`, and
`scripts/lab/gate.mjs` counts none of them in favour of a mapping that would ship: they can show
that a mapping breaks something, never that it is right about an application.

- `made-up-pages.json`: addresses with a label, a group (one invented account) and a day. Those
  marked `protected` must never stop being right.
- `made-up-mappings.json`: a list of mappings for trying the gate with. Mirror never reads it.

Pages collected from real accounts are labelled the same way with `"pages": "real"`. They are kept
out of this repository.
