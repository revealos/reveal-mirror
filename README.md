# Mirror

**Understand your practice. Improve your margins.**

Free, privacy-first operational intelligence for accounting and bookkeeping practices.
Built by [Reveal](https://www.revealos.com).

[Website](https://www.revealos.com/mirror) · [Reveal](https://www.revealos.com) · [Issues](https://github.com/revealos/reveal-mirror/issues)

> [!NOTE]
> **Status: first version ready, not yet in the browser stores.** Until it is, you can build Mirror
> from this repository. What it observes, stores and sends is set out in the
> [privacy model](docs/PRIVACY-MODEL.md).

## What is Mirror?

Mirror is a free tool designed to help accounting and bookkeeping practices understand where their
time goes, which clients consume the most capacity, and how they can improve profitability.

Most practices know how much they charge their clients. Fewer have a reliable picture of how much
operational effort each client requires. Mirror aims to make that picture clearer without
introducing unnecessary administration, manual timesheets or intrusive monitoring.

The idea is simple: **install once, work normally, understand your practice.**

## What will Mirror help you understand?

- **Client profitability.** How much recorded working time different clients consume, compared
  against fees, to identify potential recovery and repricing opportunities.
- **Bookkeeping efficiency.** How time is distributed across supported accounting workflows,
  including reconciliation, transaction review and document processing.
- **Month-end performance.** Reconciliation cycles, repeated work sessions and patterns that may
  warrant further investigation.
- **Practice capacity.** Activities consuming disproportionate attention, and opportunities to
  improve workflow efficiency.

Mirror will distinguish observed activity from inferred classifications and estimates. It will not
claim to measure work it cannot observe.

## Designed for minimal effort

Mirror is being designed around progressive adoption:

1. **Explore.** Start with a free browser-based diagnostic using anonymised inputs or existing
   practice data.
2. **Measure.** Optionally install a lightweight collector that measures supported accounting
   activity automatically, once you have authorised it.
3. **Understand.** Explore operational insights through a dashboard and downloadable reports.
4. **Go deeper.** Optionally add client fees, labour costs, practice targets or additional context
   to unlock more detailed analysis.

The initial focus is browser-based accounting workflows, with Chrome and Microsoft Edge being
investigated first.

## Privacy by design

Accounting practices handle confidential information. Mirror's collection architecture is being
designed around data minimisation and local processing. Our intended safeguards include:

- Local storage and analysis by default.
- No screenshots or screen recordings.
- No keystroke logging.
- No collection of invoice or receipt contents.
- No collection of email contents.
- No credential collection.
- No unnecessary browsing history collection.
- Narrowly scoped browser permissions.
- Transparent activity records.
- User-controlled pause, export and deletion.
- No automatic transfer of individual activity records to Reveal.

Mirror is intended to measure operational activity, not the contents of financial work.

The collector's source code will be available for independent inspection. Open source does not
automatically guarantee security, so actual permissions, data flows and security behaviour will be
documented and tested before public release. Any future optional synchronisation or practice-wide
reporting will require separate, transparent authorisation.

## Open-source architecture

Mirror is being designed with an open-source local collection component. This repository is
intended to include:

- Browser activity collection.
- Provider-specific instrumentation.
- Local event processing.
- Session reconstruction.
- Local data storage.
- Basic measurement logic.
- Transparent permission handling.
- Documentation of collected information.

Some optional future capabilities, such as advanced diagnostic intelligence or Reveal-specific
integrations, may remain proprietary. The collector's security-relevant behaviour will remain
independently inspectable.

The repository structure will be finalised as development progresses.

## Architecture

```
Supported accounting applications
               │
               ▼
     Local browser collector
               │
               ▼
     Activity classification
               │
               ▼
    Local measurement engine
               │
               ▼
Dashboard and diagnostic reports
```

Mirror tells clients and tasks apart in Xero, QuickBooks Online, FreeAgent and Sage Accounting. It
can also count time in many other applications a practice uses. The
[privacy model](docs/PRIVACY-MODEL.md) lists each one and what is read from it.

## How does Mirror relate to Reveal?

Mirror and Reveal solve complementary problems. Mirror helps practices understand where their
capacity goes. Reveal helps practices recover capacity by automating financial document retrieval.

Mirror is free and designed to provide value on its own. Using Mirror does not require purchasing
Reveal. Find out more at [revealos.com](https://www.revealos.com).

## Project status

Version 1.0.0 is the first version of Mirror. It is not in the Chrome Web Store or Microsoft Edge
Add-ons yet.

To try it now, follow [CONTRIBUTING.md](CONTRIBUTING.md) to build it. Then open
`chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select
`apps/extension/.output/chrome-mv3`. The [changelog](CHANGELOG.md) lists what each version adds.

## Security and responsible disclosure

Security and confidentiality are central to Mirror's design.

If you discover a potential security issue, please **do not** open a public GitHub issue. Report it
privately through GitHub's [private vulnerability reporting](https://github.com/revealos/reveal-mirror/security/advisories/new),
or email [hello@revealos.com](mailto:hello@revealos.com) with "Security" in the subject.

Please do not share client information, credentials or confidential financial records in public
issues.

## Feedback

We are particularly interested in hearing from accounting practice owners, bookkeepers, accounting
technology developers, security professionals and open-source contributors.

If you have feedback on the proposed capabilities, privacy model or technical architecture, please
[open an issue](https://github.com/revealos/reveal-mirror/issues). For commercial or product
enquiries, visit [Reveal](https://www.revealos.com).

## Licence

Mirror is open source under the [MIT Licence](LICENSE).

---

**Mirror by Reveal** · Understand your practice. Improve your margins.
