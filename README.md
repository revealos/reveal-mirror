# Mirror

**Understand your practice. Improve your margins.**

Free, privacy-first operational intelligence for accounting and bookkeeping practices.
Built by [Reveal](https://www.revealos.com).

[Add to Chrome](https://chromewebstore.google.com/detail/mirror-by-reveal/ikmhilpbgkmojkoncnckioicglnbibfo) ·
[Add to Edge](https://microsoftedge.microsoft.com/addons/detail/mirror-by-reveal/apnpkkhoalnnppfedeapkhkciembfpce) ·
[Mirror](https://www.revealos.com/mirror) · [Reveal](https://www.revealos.com) ·
[Issues](https://github.com/revealos/reveal-mirror/issues)

> [!NOTE]
> Mirror is free, and each released version is built from this repository. What it observes, stores
> and sends is set out in the [privacy model](docs/PRIVACY-MODEL.md).

## What is Mirror?

Mirror is a free browser extension that helps accounting and bookkeeping practices understand where
their time goes, which clients consume the most capacity, and how they can improve profitability.

Most practices know how much they charge their clients. Fewer have a reliable picture of how much
operational effort each client requires. Mirror makes that picture clearer without a timer to start
or a timesheet to fill in.

The idea is simple: **install once, work normally, understand your practice.**

## What does Mirror help you understand?

- **Client profitability.** How much observed time each client takes, compared with their fee.
- **Where the time goes.** Time by client and task, such as bank reconciliation, purchases or
  reporting.
- **Repeated work.** Clients and tasks you return to, and the reasons you give for going back.
- **Practice capacity.** What the practice's time adds up to, if its owner chooses to bring it
  together.

Mirror shows what it observed apart from what it worked out, and leaves time it cannot place as
unplaced. It does not claim to measure work it cannot see.

## How it works

1. **Allow the applications you use.** Mirror reads nothing until you allow an application.
2. **Work normally.** Time counts while the open tab is on an application you allowed.
3. **Look when you want to.** A panel shows today. The dashboard, weekly timesheet and monthly report
   show more, and can be printed or exported.
4. **Add more if it helps.** Client names, fees, staff costs and time budgets are optional.

Mirror runs in Chrome and Microsoft Edge, version 120 or later.

## Privacy by design

- Measurements are stored and worked out on your own computer.
- No screenshots, screen recordings or record of what you type.
- No contents of invoices, receipts, emails or files, and no passwords.
- No browsing history: pages outside the applications you allowed are not identified.
- Mirror's two small language models ship inside it and run on your computer: one helps read the questions you
  type, and one recognises pages in smart mode.
- You can pause, correct, export and delete.

Mirror sends something in three cases only:

- **You press Send** on a form to contact Reveal. The form has none of your figures in it.
- **Your practice's owner starts a practice total.** Once a day each Mirror in the practice adds its
  client time to a total, with the owner's names for clients. It is encrypted so that Reveal cannot
  open it.
- **You ask it to read your client list from Sodium or Senta.** It asks Sodium for your clients,
  services and prices, or your practice's own Senta address for one saved list, with a key you made
  there. Reveal is sent none of it.

The [privacy model](docs/PRIVACY-MODEL.md) sets out exactly what is read, stored and sent. Checks on
every change compare the permissions Mirror asks for, and the addresses it can contact, with an
approved list.

## Architecture

| Folder | What it holds |
| --- | --- |
| `apps/extension` | The extension: what it observes, stores and shows. |
| `packages/core` | Measurement, classification and calculation, with no browser code. |
| `apps/requests` | The server that receives forms and practice totals. |

```
Supported accounting applications
               │
               ▼
    Extension in your browser
               │
               ▼
     Activity classification
               │
               ▼
    Local measurement engine
               │
               ▼
Panel, dashboard and reports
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

The current version is 1.2.0, released in both stores on 28 December 2026:

- [Chrome Web Store](https://chromewebstore.google.com/detail/mirror-by-reveal/ikmhilpbgkmojkoncnckioicglnbibfo), for Chrome
- [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/mirror-by-reveal/apnpkkhoalnnppfedeapkhkciembfpce), for Edge

Your browser keeps Mirror up to date. The [changelog](CHANGELOG.md) lists what each version adds.

To build it from this repository instead, follow [CONTRIBUTING.md](CONTRIBUTING.md). Then open
`chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select
`apps/extension/.output/chrome-mv3`.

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

If you have feedback on what Mirror does, its privacy model or its architecture, please
[open an issue](https://github.com/revealos/reveal-mirror/issues). For commercial or product
enquiries, visit [Reveal](https://www.revealos.com).

## Licence

Mirror is open source under the [MIT Licence](LICENSE).

---

**Mirror by Reveal** · Understand your practice. Improve your margins.
