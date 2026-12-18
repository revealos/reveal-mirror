# Mirror

**Understand your practice. Improve your margins.**

Free, privacy-first operational intelligence for accounting and bookkeeping practices.
Built by [Reveal](https://www.revealos.com).

[Website](https://www.revealos.com/mirror) · [Reveal](https://www.revealos.com) · [Issues](https://github.com/revealos/reveal-mirror/issues)

> [!NOTE]
> **Status: in development.** Mirror is currently being designed and developed. The functionality
> described below is our intended direction and may change as implementation progresses.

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

The repository structure and licensing will be finalised as development progresses.

## Planned architecture

The initial architecture being investigated:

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

Potential supported providers include Xero, QuickBooks Online, FreeAgent and Sage Accounting,
subject to technical feasibility and applicable platform requirements. The project will initially
prioritise a narrow provider scope to validate reliable client attribution, activity measurement
and data minimisation.

## How does Mirror relate to Reveal?

Mirror and Reveal solve complementary problems. Mirror helps practices understand where their
capacity goes. Reveal helps practices recover capacity by automating financial document retrieval.

Mirror is free and designed to provide value on its own. Using Mirror does not require purchasing
Reveal. Find out more at [revealos.com](https://www.revealos.com).

## Project status

Mirror is in the technical discovery and early development stage. Current areas of investigation
include:

- Browser extension architecture.
- Accounting application instrumentation.
- Automatic client attribution.
- Local-first activity measurement.
- Privacy-preserving classification.
- Client profitability calculations.
- Reporting and dashboards.
- Practice-wide aggregation.
- Optional on-device intelligence.

No production-ready extension has been released through this repository yet. Installation
instructions and supported platforms will be published when release builds are available.

## Security and responsible disclosure

Security and confidentiality are central to Mirror's design.

If you discover a potential security issue, please **do not** open a public GitHub issue. Report it
privately through GitHub's [private vulnerability reporting](https://github.com/revealos/reveal-mirror/security/advisories/new).

Please do not share client information, credentials or confidential financial records in public
issues.

## Feedback

We are particularly interested in hearing from accounting practice owners, bookkeepers, accounting
technology developers, security professionals and open-source contributors.

If you have feedback on the proposed capabilities, privacy model or technical architecture, please
[open an issue](https://github.com/revealos/reveal-mirror/issues). For commercial or product
enquiries, visit [Reveal](https://www.revealos.com).

## Licence

An open-source licence will be selected and published before the first public source release.
Until a licence is added, do not assume that this repository grants permission to copy,
redistribute or commercially reuse its contents.

---

**Mirror by Reveal** · Understand your practice. Improve your margins.
