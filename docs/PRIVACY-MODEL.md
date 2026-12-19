# Privacy model

This document describes what the Mirror browser extension observes, what it stores and what it
never collects. It is the reference for contributors and reviewers. If the code and this document
ever disagree, that is a bug.

> Mirror is under active development. This document describes the intended design and will be
> updated as features are built.

## Principles

1. **Local by default.** All measurement data stays in the browser profile on your device. Mirror
   makes no network requests, and CI fails the build if a network API appears in the extension.
2. **Least privilege.** Mirror requests only the browser permissions it needs, and access to each
   accounting application is granted separately by you.
3. **Minimum data.** Signals are reduced to the smallest useful form as soon as they are observed.
4. **Honest about uncertainty.** Time that cannot be attributed to a client with confidence is
   shown as unattributed rather than guessed.
5. **You are in control.** You can pause recording, review what has been recorded, export it and
   delete it at any time.

## Browser permissions

| Permission | Why it is needed |
| --- | --- |
| `storage` | Keep settings and measurement data on your device. |
| `idle` | Stop counting time when you step away or lock your screen. |
| `alarms` | Periodically save progress so time is not lost if the browser restarts. |
| `activeTab` | When you click Mirror's toolbar button, lend Mirror the tab you clicked on, once, so its panel can be shown there. Chrome shows no install warning for it. |
| `scripting` | Put Mirror's panel into that tab. It gives no access to any site by itself. |
| Optional host access, per application | Recognise when the active tab is a supported accounting application. Requested only when you enable that application. |

Mirror does not request the `tabs`, `history`, `webNavigation`, `cookies` or `<all_urls>`
permissions. The approved list is enforced in CI by `scripts/check-manifest.mjs`.

## What is observed

While recording is on, Mirror considers only the open tab in your browser, and only when it is on
an application you have enabled. Time keeps counting while you work in another app beside it, and
stops after 10 minutes without keyboard or mouse use, or when you lock your screen. From that tab it derives:

- which supported application is in use;
- the broad area of work, such as bank reconciliation or reporting, derived from the page address.
  Where the address does not say, the page's layout is compared with known pages that ship with
  Mirror. The comparison uses only element types, roles and layout class names, never text,
  values or links, and only the matching area of work is kept;
- an identifier for the organisation or client file, taken from the page address or, where the
  address has none, from a single identifier on the page. It is immediately replaced by a keyed
  hash generated on your device, and nothing else on the page is read; and
- whether you are active or idle, from the browser's idle detection.

Background tabs, audio-playing tabs and unsupported websites are not measured.

When a page shows no client, Mirror suggests the client last seen in the same tab or, for up to
five minutes after you last worked on a client, the client you were working on in any enabled
application. Suggested time is kept apart until you confirm it on the dashboard.

## What is stored

- Timestamped activity intervals: start, end, application, area of work, hashed organisation key
  and how the client was determined (observed, inferred, confirmed or unknown).
- Mappings you create between a hashed organisation key and a label you choose.
- Information you enter yourself: monthly fees, your target hourly rate, and stretches of time you
  place with a client or choose to leave unplaced.

## What is never collected

- Full page addresses, query strings or record identifiers.
- Page titles, page content, screenshots, keystrokes or form contents.
- Financial data, such as transactions, balances or invoices.
- Passwords, cookies or session tokens.
- Browsing activity on any website you have not enabled.

## How each provider is read

**Xero.** Mirror records on `go.xero.com`, `reporting.xero.com` and `payroll.xero.com` once you
enable Xero. Most Xero addresses contain the organisation's short code. Where an address does not,
a small script on those three sites reads the address of one Xero navigation link, which contains
the same code. That script reads nothing else on the page and sends only the code to the
extension, which hashes it before storing anything. Account pages on `my.xero.com` are not
recorded.

**Mirror's panel.** Clicking Mirror's toolbar button shows Mirror's panel over the page you are
on. Chrome lends Mirror that one tab for the click; nothing is put into a page until you click.
The panel shows the same figures as the dashboard summary: today's time, the current client and
any name you gave that client. It reads nothing from the page and records nothing about it. Its
typeface is carried inside the extension, so showing it makes no network request. Because the
panel is drawn inside the page, that site's own scripts could in principle read what it shows
while it is open. It is removed when you close it. On pages Chrome closes to every extension, such
as its own settings, the button opens a small popup instead, which web pages cannot read.

Other providers are added here as they are supported.

## Export and deletion

Fee spreadsheets you import are read inside the extension page; only the fees you choose to save
are kept. Monthly reports are produced on your device and list clients by reference unless you
choose to include the names you gave them.

You can export your data as a file you control, and delete all data held by Mirror from within the
extension. Uninstalling the extension also removes its stored data from the browser profile.
