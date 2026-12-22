# Privacy model

This document describes what the Mirror browser extension observes, what it stores and what it
never collects. It is the reference for contributors and reviewers. If the code and this document
ever disagree, that is a bug.

> This document describes Mirror as it is built in this repository, and changes with it.

## Principles

1. **Local by default.** All measurement data stays in the browser profile on your device. Mirror
   sends nothing unless you ask it to. It can make three kinds of request, each to one address:
   when you press Send on a form to contact Reveal; only if your practice has chosen to bring its
   time together, once a day to add to the practice's sealed total, which Reveal cannot open; and
   only if the practice owner switches it on, once a month to share the practice's hours per
   activity, with no clients or people in them. CI fails the build if network code appears
   anywhere else, and the extension's content security policy makes the browser refuse any
   other connection from Mirror's pages.
2. **Least privilege.** Mirror requests only the browser permissions it needs, and has no access
   to an application until you allow it: one at a time, or a whole kind of accounting application
   at once.
3. **Minimum data.** Signals are reduced to the smallest useful form as soon as they are observed.
4. **Honest about uncertainty.** Time that cannot be attributed to a client with confidence is
   shown as unattributed rather than guessed.
5. **You are in control.** You can pause measuring, review what has been measured, export it and
   delete it at any time. A pause lasts an hour and then measuring starts again by itself, so it
   is never left off by mistake; you can resume sooner, or pause again for another hour.

## Browser permissions

| Permission | Why it is needed |
| --- | --- |
| `storage` | Keep settings and measurement data on your device. |
| `idle` | Stop counting time when you step away or lock your screen. |
| `alarms` | Periodically save progress so time is not lost if the browser restarts. |
| `activeTab` | When you click Mirror's toolbar button, lend Mirror the tab you clicked on, once, so its panel can be shown there. Chrome shows no install warning for it. |
| `scripting` | Put Mirror's panel into that tab. Add the small scripts that read which business a Xero, Sage or QuickBooks page is for, only once you have allowed that application (see How each provider is read). In smart mode, also read the short interface labels of a page in an application you have allowed, when its address does not say the task (see Smart mode). It gives no access to any site by itself. |
| `offscreen` | Open the hidden extension page where smart mode's model runs. It gives no access to any site. |
| Optional host access, per application | Recognise when the active tab is a supported accounting application. Requested only when you enable that application, or a whole kind of accounting application with "Allow all"; the browser's prompt names every site. Email, files, payments, sales platforms, government and identity checks are allowed one at a time. |

Mirror does not request the `tabs`, `history`, `webNavigation`, `cookies` or `<all_urls>`
permissions. The approved list is enforced in CI by `scripts/check-manifest.mjs`.

## What is observed

While measuring is on, Mirror counts time only for the open tab in your browser, and only when it is
on an application you have enabled. Time keeps counting while you work in another app beside it, and
stops after 10 minutes without keyboard or mouse use, or when you lock your screen.

When a page of an enabled application loads in any tab, including one in the background, Mirror
derives and notes:

- which supported application is in use;
- the broad area of work, such as bank reconciliation or reporting, derived from the page address.
  Some applications route their pages after a `#` in the address; that part is read in the same
  way, to classify the page, and is not kept.
  Where the address does not say, the page's layout is compared with known pages that ship with
  Mirror. The comparison uses only element types, roles and layout class names, never text,
  values or links, and only the matching area of work is kept. Mirror ships no known pages yet,
  so today nothing is compared;
- an identifier for the organisation or client file, taken from the page address or, where the
  address has none, from the page itself (see How each provider is read). It is immediately
  replaced by a keyed hash generated on your device;
- for a few published kinds of record only, listed below, the record's identifier from the page
  address, replaced at once by a keyed hash in the same way. It lets Mirror tell when the same
  record is opened again, without keeping which record it was;
- where the area of work came from: the address, the page layout, or smart mode (with the version
  of its model); and
- whether you are active or idle, from the browser's idle detection, and, once a minute, whether
  there was any keyboard or mouse use in that minute. This is for the computer as a whole,
  whichever application is in use. Only yes or no is kept, never what was typed or where. Minutes
  without input are shown apart because they may be reading, or time away.

### Kinds of record

| Application | Record | Read from |
| --- | --- | --- |
| Xero | A sales invoice | `/app/…/invoicing/view/<id>` |
| Sage | A bank account | `/banking/bank_accounts/<id>` |
| FreeAgent | An income tax return | `/tax/income_tax/<id>` |

A kind is added to this list, and to `RECORD_TYPES` in the code, only after its address has been
seen in a demo account. Nothing that identifies a person, such as a member of staff or an
employee, is ever on it.

No time is counted for background tabs, audio-playing tabs or unsupported websites.

While Mirror is paused it notes nothing about your work: no application, client, task, tab or
keyboard and mouse use, and smart mode reads no page. It keeps only when the pause began and ended
and when Mirror itself started. The small scripts on Xero, Sage and QuickBooks pages may still look
for the client's code; what they find is dropped. When the pause ends Mirror starts afresh from what
is then open.

When a page shows no client, Mirror suggests the client last seen in the same tab or, for up to
five minutes after you last worked on a client, the client you were working on in any enabled
application, unless you paused Mirror in between. Suggested time is kept apart until you confirm it
on the dashboard.

## What is stored

- Timestamped activity intervals: start, end, application, area of work and where it came from,
  hashed organisation key and how the client was determined (observed, inferred, confirmed or
  unknown), and the hashed key of a published kind of record when one was open.
- A yes or no each minute for whether there was keyboard or mouse use anywhere on the computer.
- When you switch tabs, when a browser window gains or loses focus, and when the open tab is not on
  an application you allowed: the time and the browser's own number for the tab, never the site or
  its address. Like the rest, these are kept until you delete them.
- Mappings you create between a hashed organisation key and a label you choose.
- Information you enter yourself: monthly fees, your target hourly rate, the hours you usually
  work in a week, the practice's time zone, stretches of time you place with a client or choose
  to leave unplaced, and the status you give a client's task (such as done, or waiting on the
  client). Mirror never sets a status itself; it is kept apart from what Mirror observed and
  never changes it.
- Your answers to Mirror's questions about a client's task: whether a pause of several days was
  spent waiting on the client, and whether a task left alone for a week is finished. Mirror asks
  only from when work happened, never from what a page said, and changes nothing unless you
  answer yes. A no is kept so the same question is not asked again.
- Corrections you make on the weekly timesheet. Each keeps the day it applies to, the start
  time if you give one, what it changed (a hashed client key and a task), how long, and the
  activity or reason you chose. Activities and reasons are chosen from fixed lists: there is no
  box to type into, so nothing written about a client or a colleague can be stored. A correction
  is kept apart from what Mirror observed and never changes it; undoing one is itself recorded,
  and the figures go back. The kinds are:
  - splitting part of a day's time off to an activity Mirror cannot see, such as finding
    invoices, which leaves the day's total unchanged;
  - moving a day's time on a client's task to another client or task;
  - leaving time out of the figures;
  - adding work done away from the browser, such as a call. It is shown as entered by you,
    not measured. With a start time, it takes the place of any measured time in the same span;
  - a reason a client's work was returned to, which adds no time.
- Time budgets you set for a client: hours a week or a month.
- On a practice owner's Mirror, actions written down in the practice review: the client, the
  decision, who will do it as you wrote it, a due date and whether it is done. They are never
  sent anywhere.
- In a practice (see below): the practice id, key and client salt, whether this Mirror runs the
  practice or joined it, and when it joined; for each client seen since joining, the client's
  practice key beside its device key; and, for each month of the last six, the time this
  Mirror has added to the practice total, with its return visits and reasons, so that only the
  difference is added each day. On the
  owner's Mirror only, the practice's months as last read, for six months, and, if the owner
  shares hours with Reveal, the random id and token for them and which months have been sent.
  On other Mirrors, the owner's names for clients, shown where you have not named a client
  yourself.
- What an hour of staff time costs the practice, if you give it, used to work out the labour
  cost of each client's time. It is one figure for the practice, kept apart from your target
  hourly rate, and is never tied to a person.
- For each month, the clients you say only you work on. Only for those does Mirror show the fee
  less labour and the margin, since for any other client time recorded on this device may not
  be all the work. Nothing about who else works on a client is stored.

## What is never collected

- Full page addresses, query strings, or record identifiers as they are. Only the published kinds
  of record above are read, and only as a keyed hash.
- Page titles, page content, screenshots, keystrokes or form contents.
- Financial data, such as transactions, balances or invoices.
- Passwords, sign-in cookies or session tokens. The one exception is described under QuickBooks
  below: a company number, which is hashed and never kept as it is.
- Browsing activity on any website you have not enabled.

## How each provider is read

Xero, QuickBooks and Sage each need a small script on their pages, described below. Mirror gives
these scripts to the browser only for sites you have allowed. None is listed in the extension's
manifest, because the browser would then run it from the moment Mirror is installed. When you
remove an application its script stops, in tabs already open too, and anything it was still
sending is dropped. CI fails the build if the manifest lists a script for any site.

**Xero.** Mirror measures on `go.xero.com`, `reporting.xero.com` and `payroll.xero.com` once you
enable Xero. Most Xero addresses contain the organisation's short code. For those that do not, a
small script on every page of those three sites reads the address of one Xero navigation link, which
contains the same code. It is used only where the page's own address has none. To find it, the
script reads nothing else on the page, and sends only the code to the extension, which hashes it
before storing anything. The same script is the one that would compare the page's layout with known
pages, as described above; Mirror ships no known pages yet, so today it does not. Account pages on
`my.xero.com` are not measured.

**QuickBooks Online.** Mirror measures on `qbo.intuit.com` and `app.qbo.intuit.com` once you allow
QuickBooks. The task comes from the page address (`/app/invoices`, `/app/reconcile` and so on).
QuickBooks addresses do not say which company is open, but QuickBooks keeps the open company's
number in one cookie of its own, `qbo.currentcompanyid`. A small script on those sites looks for
that cookie. The browser hands a script all the cookies it may see on a page in one piece, so the
script picks out that one and drops the rest at once. It sends only the number to the extension,
which hashes it before storing anything. It keeps and sends no other cookie, and reads nothing on
the page itself.

**Sage Accounting.** Mirror measures on `app.sbc.sage.com`, `accounts.sageone.com`,
`accounts-extra.sageone.com` and `payroll.sageone.com` once you allow Sage. Sage identifies the
business by an id in the address (`bid`). For addresses that leave it out, a small script on every
page of those sites reads the business id that more of the page's Sage links carry than any other.
It is used only where the page's own address has none. The script reads nothing else, and sends only
that id to the extension, which hashes it before storing anything.

**FreeAgent.** Mirror measures on FreeAgent account pages (`*.freeagent.com`) once you allow
FreeAgent. Each FreeAgent business has its own address, such as `yourbusiness.freeagent.com`, and
that part of the address is hashed to tell businesses apart. FreeAgent's own pages, such as
`www.freeagent.com`, are not measured.

**Companies House.** Mirror measures on `find-and-update.company-information.service.gov.uk`,
which holds both the public register and the services for filing for a company, and on the older
WebFiling service, `ewf.companieshouse.gov.uk`, once you allow Companies House. All of it counts
as company filings. The company is read from `/company/<number>` in the address and hashed like any
other client identifier; pages about no one company, such as a search, have none. Looking up a
company that is not a client, such as a supplier, is counted against that company too, and can be
excluded on the timesheet. Companies House's sign-in pages and the service for following a
company are not measured. No script is added to these pages to measure them.

**Practice tools.** Xero Practice Manager, Karbon, IRIS Senta and Ignition hold a practice's own
work about its clients: jobs, deadlines, proposals, time and billing. Time in them counts as
practice work, and time in their settings as settings. They are allowed one at a time or with the
rest of their kind, and no script is added to their pages to measure them. Their address rules
come from each application's published help and developer pages, and have not yet been checked
against the running applications; until they are,
a client may be missed or, if an application's addresses differ from what is published, counted
against the wrong client:

- Xero Practice Manager, on `practicemanager.xero.com` and `app.practicemanager.xero.com`: the
  client from `/Client/<number>`.
- Karbon, on its regional addresses such as `uk2.karbonhq.com`, and on `app.karbonhq.com` and
  `app2.karbonhq.com`: the client from `#/contacts/<key>` after the practice's key. Karbon's other
  sites, such as `www.karbonhq.com`, are not measured.
- IRIS Senta, on the practice's own address such as `yourpractice.senta.co`: the client from
  `/c/v/<id>`. Senta's own sites, such as `www.senta.co`, are not measured.
- Ignition, on `go.ignitionapp.com`: the client from `/clients/<number>`.

Each identifier is hashed like any other client identifier, so the same client in a practice tool
and in a ledger is shown as two clients, even if you give both the same name. Pages that show no client, such as a
list of jobs, have none.

**Other applications read by their address.** These are measured from the application's address
alone, once each is allowed. Mirror does not read which client is open in them, except where the
table says so, so time there usually has no client of its own: the client you last worked on, in
any tab or application, is suggested for it and kept out of client figures until you confirm it.
A page whose address shows that it is for signing in, signing up, signing out or resetting a
password is not counted, in these or any other application, nor is a maker's own website, help or
sign-in address beside the application. Signing a client up to an HMRC service is work, and is
counted. No script is added to their pages to measure them, with one exception: where the table says "unless smart mode
recognises the task" and smart mode is on, smart mode reads that page's interface labels, as
described under Smart mode. Each counts towards the area of work it is for, and its settings
pages as settings:

| Kind | Application | Address | Counted as |
| --- | --- | --- | --- |
| Accounting and bookkeeping | Zoho Books | `books.zoho.com`, `books.zoho.eu`, `books.zoho.uk` | Other, unless smart mode recognises the task |
| Accounting and bookkeeping | FreshBooks | `my.freshbooks.com` | Other, unless smart mode recognises the task |
| Accounting and bookkeeping | KashFlow | `app.kashflow.com`, `kfc-app.kashflow.com` | Other, unless smart mode recognises the task |
| Document capture | Dext | `app.dext.com` | Purchases |
| Document capture | Hubdoc | `app.hubdoc.com` | Purchases |
| Document capture | Apron | `app.getapron.com` | Purchases |
| Document capture | AutoEntry | `data.autoentry.com` | Purchases |
| Document capture | Briefcase | `app.briefcase.so` | Other, unless smart mode recognises the task |
| Document capture | Lightyear | `app.lightyear.cloud` | Purchases |
| Document capture | WellyBox | `app.wellybox.com` | Purchases |
| Document capture | GetMyInvoices | `login.getmyinvoices.com` | Purchases |
| Document capture | Datamolino | `app.datamolino.com` | Purchases |
| Document capture | Receipt Bot | `app.receipt-bot.com` | Purchases |
| Document capture | Otto Capture | `capture.withotto.app`, `portal.withotto.app` | Purchases |
| Document capture | Reveal | `app.revealos.com` | Purchases |
| Practice management | BrightManager | `manager.brightsg.com` | Practice work |
| Practice management | Engager | `<practice>.engager.app` | Practice work |
| Practice management | Pixie | `usepixie.net`, `app.usepixie.net` | Practice work |
| Practice management | Sodium | `app.sodiumhq.com` | Practice work |
| Practice management | TaxDome | `<practice>.taxdome.com` | Practice work |
| Practice management | Glide | `gapp.glideworkpm.com` | Practice work |
| Practice management | FYI | `go.fyi.app` | Practice work |
| Practice management | CCH iFirm | `ukie.cchifirm.com`, `uk.cchifirm.com` | Practice work |
| Practice management | CCH OneClick | `<practice>.accountantspace.co.uk` | Practice work |
| Practice management | IRIS OpenSpace | `www.irisopenspace.co.uk` | Practice work |
| Practice management | Sage for Accountants | `app.sageone.com` (under `/accountants` only) | Practice work |
| Practice management | Vinyl | `app.usevinyl.com` | Practice work |
| Accounts production and tax | IRIS Elements | `elements.iris.co.uk`, `www.irishub.co.uk` | Other, unless smart mode recognises the task |
| Accounts production and tax | BrightTax | `tax.brightsg.com` | Tax and VAT |
| Accounts production and tax | Capium | `app.capium.com`, `appv4.capium.com`, `account.capium.com` | Company filings |
| Accounts production and tax | Nomi | `live.nomi.co.uk` | Company filings |
| Accounts production and tax | GoSimpleTax | `accounts.gosimpletax.com` | Tax and VAT |
| Review and month-end close | Xenon Connect | `app.xenonconnect.com` | Transactions |
| Review and month-end close | XBert | `app.xbert.io` | Transactions |
| Review and month-end close | Dext Precision | `precision.dext.com`, `app.xavier-analytics.com` | Transactions |
| Review and month-end close | Mayday | `my.getmayday.com` | Transactions |
| Review and month-end close | Silverfin | `live.getsilverfin.com` | Company filings |
| Review and month-end close | Caseware Cloud | `uk.casewarecloud.com`, `eu.casewarecloud.com` | Company filings |
| Review and month-end close | BlackLine | the company's own address on its region, such as `acme.eu3.blackline.com` | Bank reconciliation |
| Review and month-end close | FloQast | `www.floqast.app`, `eu.floqast.app` | Bank reconciliation |
| Payroll | Staffology | `app.staffology.co.uk` | Payroll |
| Payroll | BrightPay | `brightpay.cloud`, and `uk-<year>-<year>.brightpay.com` for each tax year | Payroll |
| Payroll | Employment Hero | `<payroll provider>.yourpayroll.co.uk`, `secure.employmenthero.com`; the business from `/Business/<number>`, hashed like any client identifier | Payroll |
| Payroll | FreshPay | `app.freshpay.cloud` | Payroll |
| Payroll | PayFit | `app.payfit.com` | Payroll |
| Reporting and forecasting | Fathom | `app.fathomhq.com` | Reports |
| Reporting and forecasting | Spotlight Reporting | `go.spotlightreporting.com` | Reports |
| Reporting and forecasting | Float | `my.floatapp.com` | Reports |
| Reporting and forecasting | Futrli | `do.futrli.com`, `app.futrli.com` | Reports |
| Reporting and forecasting | Joiin | `app.joiin.co` | Reports |
| Reporting and forecasting | Calxa | `cloud.calxa.com` | Reports |
| Proposals and onboarding | GoProposal | `app.goproposal.com` | Practice work |
| Proposals and onboarding | Socket | `app.usesocket.com` | Practice work |
| Proposals and onboarding | Content Snare | `app.contentsnare.com` | Practice work |
| Proposals and onboarding | DocuSign | `app.docusign.com`, `apps.docusign.com` | Practice work |
| Proposals and onboarding | Adobe Acrobat Sign | `secure.adobesign.com` (and the account's own address on its region) | Practice work |
| E-commerce accounting | A2X | `app.a2xaccounting.com` | Sales |
| E-commerce accounting | Link My Books | `app.linkmybooks.com` | Sales |
| E-commerce accounting | Synder | `go.synder.com` | Sales |
| E-commerce accounting | Tradebox | `app.tradebox.co.uk` | Sales |
| E-commerce accounting | Webgility | `my.webgility.com`, `portal.webgility.com` | Sales |
| Time tracking | Clockify | `app.clockify.me` | Practice work |
| Time tracking | Toggl Track | `track.toggl.com` | Practice work |
| Time tracking | Harvest | `<practice>.harvestapp.com` | Practice work |
| Time tracking | TimeCamp | `app.timecamp.com` | Practice work |
| Time tracking | Timely | `app.timelyapp.com` | Practice work |
| Time tracking | Memtime | `portal.memtime.com` | Practice work |

Where a practice has its own address, such as `<practice>.taxdome.com`, the practice's name is in
the address but is not kept. A practice that runs TaxDome on its own domain is not measured there.
Document tools are used for sales documents as well as purchases; all their time is counted as
purchases. Like the practice tools, these addresses come from published pages and have not yet
been checked against the running applications.

**Email, files, payments, sales platforms, HMRC and identity checks.** These are measured the same
way, by address alone, and only once each is allowed, one at a time. Their addresses often hold
what Mirror must never keep, such as an email search, a file or folder name, a meeting passcode or
an account number, so each address is used only to name the application and to tell its settings
and sign-in pages from the rest, and is then dropped, as for every page. In document and file
applications, settings pages count as documents too. Smart mode never reads their pages. The client you last worked on is suggested for the time, as for any
page that shows none, and kept out of client figures until you confirm it:

| Kind | Application | Address | Counted as |
| --- | --- | --- | --- |
| Payments and spend | Adfin | `console.adfin.com` | Sales |
| Payments and spend | GoCardless | `manage.gocardless.com` | Sales |
| Payments and spend | Stripe | `dashboard.stripe.com` | Sales |
| Payments and spend | Telleroo | `app.telleroo.com` | Purchases |
| Payments and spend | Modulr | `secure.modulrfinance.com`, `app.modulrfinance.com` | Purchases |
| Payments and spend | ApprovalMax | `app.approvalmax.com` | Purchases |
| Payments and spend | Pleo | `app.pleo.io` | Purchases |
| Payments and spend | Soldo | `manage.soldo.com` | Purchases |
| Payments and spend | Spendesk | `app.spendesk.com` | Purchases |
| Compliance and AML | SmartSearch | `app.smartsearch.com` | Compliance checks |
| Compliance and AML | AMLCC | `1.amlcc.com` | Compliance checks |
| Compliance and AML | Xama | `platform.xamatech.com` | Compliance checks |
| Compliance and AML | Credas | `portal.credas.com` | Compliance checks |
| Compliance and AML | Thirdfort | `portal.thirdfort.com` | Compliance checks |
| Compliance and AML | Veriphy | `secure.veriphy.co.uk` | Compliance checks |
| Government | HMRC online services | `www.tax.service.gov.uk` (under `/agent-services-account`, `/agent-client-relationships`, `/agent-subscription`, `/business-account`, `/vat-through-software` and `/self-assessment` only) | Tax and VAT |
| Email, chat and calls | Gmail | `mail.google.com` (under `/mail` only) | Email and calls |
| Email, chat and calls | Outlook | `outlook.office.com`, `outlook.office365.com`, `outlook.cloud.microsoft`, `outlook.live.com` | Email and calls |
| Email, chat and calls | Microsoft Teams | `teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com` | Email and calls |
| Email, chat and calls | WhatsApp Web | `web.whatsapp.com` | Email and calls |
| Email, chat and calls | Slack | `app.slack.com` | Email and calls |
| Email, chat and calls | Zoom | `app.zoom.us` (under `/wc` only) | Email and calls |
| Email, chat and calls | Google Meet | `meet.google.com` | Email and calls |
| Email, chat and calls | RingCentral | `app.ringcentral.com` | Email and calls |
| Email, chat and calls | CircleLoop | `app.circleloop.com` | Email and calls |
| Documents, spreadsheets and files | Microsoft 365 | `<organisation>.sharepoint.com`, `excel.cloud.microsoft`, `word.cloud.microsoft`, `m365.cloud.microsoft`, `onedrive.cloud.microsoft`, `onedrive.live.com` | Documents and spreadsheets |
| Documents, spreadsheets and files | Google Docs, Sheets and Drive | `docs.google.com`, `drive.google.com` | Documents and spreadsheets |
| Documents, spreadsheets and files | Dropbox | `www.dropbox.com` (under `/home` or `/preview` or `/scl` only) | Documents and spreadsheets |
| Documents, spreadsheets and files | Adobe Acrobat | `acrobat.adobe.com`, `documentcloud.adobe.com` | Documents and spreadsheets |
| Documents, spreadsheets and files | Notion | `app.notion.com` | Documents and spreadsheets |
| Sales platforms | Shopify | `admin.shopify.com` | Sales |
| Sales platforms | eBay Seller Hub | `www.ebay.co.uk` (under `/sh` only) | Sales |
| Sales platforms | Square | `app.squareup.com` (under `/dashboard` only) | Sales |
| Sales platforms | SumUp | `me.sumup.com` | Sales |

Several of these addresses serve personal use as well as work, and Mirror cannot tell them apart:
personal email and chats, and personal files. Once one of these is allowed, time spent there on
your own email or files is counted too: as time and a task, never what was on the page. Choosing
what to allow is the control. Mirror has no standing access to an application you have not
allowed. Clicking Mirror's toolbar button lends it that one tab, to show Mirror's panel, until the
tab moves to another site. Mirror checks what you have allowed before it records anything, so an
application you have not allowed is not measured even then. Mirror's list of applications says this beside each of these kinds. Mirror does not measure online banking.

HMRC is recognised from its address alone: a UTR or VAT number in the address is never read or
kept, and the client is not taken from it. Its personal tax account pages are not measured. Its
Self Assessment and business tax account pages are measured whoever they belong to, so time on
your own is counted like a client's once HMRC is allowed.

**Mirror's panel.** Clicking Mirror's toolbar button shows Mirror's panel over the page you are on.
Chrome lends Mirror that one tab for the click; the panel is not in any page until you click. The
panel shows the same figures as the dashboard summary: today's time, the current client and its
name: yours, or in a practice the owner's where you gave none. It reads nothing from the page and
stores nothing about it. Its typeface is carried inside the extension, so showing it makes no
network request. You can name the client in the panel. The name is kept on this computer, as on the
dashboard; if you own a practice, it is also shared with the practice's other Mirrors, sealed (see A
practice's shared total). Because the panel is drawn inside the page, that site's own scripts could
in principle read what it shows, and see what you type in it, while it is open. It is removed when
you close it. On pages Chrome closes to every extension, such as its own settings, the button opens
a small popup instead, which web pages cannot read.


## Smart mode

Some pages do not say in their address what they are for. Smart mode, which set-up recommends
and Settings can turn off, recognises them on this computer:

- **When it runs.** Only on an allowed application's page whose address and layout do not say
  which task it is, once per page, a few seconds after it opens. If the tab has moved to another
  page by then, nothing is read.
- **Where it may run.** Only on the kinds of application it is listed for: accounting and
  bookkeeping, document capture, practice management, accounts production and tax, review and
  close, payroll, reporting, proposals and onboarding, e-commerce accounting and time tracking. A
  kind of application not on that list, including any added later, is never read. So email, chat
  and calls; documents, spreadsheets and files; payment services and sales platforms;
  government services; and identity and AML checks are never read, whatever is allowed.
- **What it reads.** The same short interface labels the page reader in
  `packages/core/src/predict` keeps: headings, menu items, buttons and the address with every
  identifier replaced. Labels with digits, amounts, email addresses or company markers such as Ltd
  are dropped. A person's or trading name in a heading can still be read; it is used on this
  computer to recognise the task and is not kept or sent. Form fields, and elements the page marks
  as hidden, are not read.
- **Where it runs.** A small language model (IBM Granite Embedding Small English R2, Apache 2.0)
  ships inside Mirror and runs in a hidden extension page. The page loads the model only from
  Mirror's own files. The content security policy blocks every address except those files and the
  three Reveal addresses described below, and `scripts/check-network.mjs` checks that only that
  page carries the model's code and that it names no public host for code.
- **What is kept.** Only the task it recognised, for that tab, until the tab moves to another
  page. The labels and the model's output are not stored. When it is not sure, it leaves the
  page as "other".

## Contacting Reveal

Mirror's Help menu, Help page and dashboard let you ask Reveal, the company that makes Mirror,
for a review of your results, help setting up or an answer by email. Nothing is sent until you
press Send on the form, and the form says exactly what will be sent.

- **Where it goes.** `https://api.revealos.com/mirror/v1/requests`, and nowhere else. The address
  is pinned in the manifest's content security policy and in `scripts/approved-permissions.json`;
  `scripts/check-network.mjs` checks that network code appears only in
  `apps/extension/lib/net/requests.ts` and, for a practice, `net/practice.ts`.
- **What is sent.** What you typed (your name and an email address or phone number, plus any
  optional practice name, role, team size, topics or message), which kind of help you asked for,
  how you would like to talk and, for a callback, the best time to call, where in Mirror you asked,
  whether you ticked the separate box for research emails, and Mirror's version number. No
  measurement data, client references, client names, fees or figures. No cookies or identifiers
  are attached.
- **What Reveal keeps.** The request exactly as sent, with the time it arrived, so that Miles can
  reply. The service refuses any field the form does not show, does not log what you sent and does
  not save your internet address with it. Connections are logged by the company that hosts the
  service: see "Connection records" below. Requests are removed after 12 months, or sooner if you
  ask at hello@revealos.com. The service's code is in `apps/requests`.
- **What is kept on your device.** The contact details you typed, so you need not type them
  again; you can clear them in Settings or with "Not you?" on the form. A log of each request
  (when, to which address, what it was for and whether it was received), kept for 90 days and
  shown in Settings.
- **Invitations.** Mirror may show an occasional invitation, such as a free review, on the
  dashboard: at most one a week, none in the first three days, and never in the panel. When they
  were shown and whether you closed them is stored on your device only, and Settings turns them
  off. A short note about Reveal at the foot of the dashboard can be hidden too.
- **Links.** Links to revealos.com, the guides and email addresses open in your browser or mail
  app. Mirror sends nothing when you follow them.
- **Calendar reminder.** While figures are still early, Mirror may offer a calendar file for the
  day they should firm up. It is saved on your computer; nothing is sent.

## A practice's shared total

A practice owner can bring the practice's time together. The owner starts a practice in
Settings, which makes a practice key on the owner's computer, and gives the code Mirror shows to
the practice's other computers. On each, the code is pasted into Settings; that Mirror joins, and
says so at once. People in the practice cannot turn it down or leave: only the owner can close
the practice. Nothing changes for anyone until the owner starts a practice.

- **What is added.** Once a day, at a time each Mirror picks at random, each Mirror adds the
  client time since joining to one total per month: time per client and
  activity, after your own timesheet corrections; per client, the number of return visits (each
  sitting after your first on the client that month, after a break of over 30 minutes); and how
  many times each reason for going back to the work was given. Reasons are chosen from a fixed
  list; nothing typed is added. It adds only the change since the day before, so a correction
  can take time away. Time you enter by hand on the timesheet is included, and for the day you
  joined it counts whatever time of day you give it. Paused time was never measured, so it is
  never added. Time not given to a client, and time measured before joining, is not added. Time
  for a client not opened on that computer since joining is added once the client is next opened
  there, and so is the owner's name for a client.
- **What the total holds.** Time per client and activity for the practice as a whole, return
  visits and reasons given per client, a count of how many Mirrors have added to that month,
  the owner's names for clients, and a random mark for each addition. A Mirror looks for its last
  mark to tell whether an addition arrived when the connection failed, so that time is never
  counted twice. Each mark is new, so together they show how many additions there were, not who
  made them. No per-person
  figure is kept anywhere: not on any computer, not on the server, not in the total. Clients are
  keyed by a value made from the organisation's code and a client salt that travels in the
  invite code, so the same client matches on every computer in the practice and means nothing
  outside it. The salt stays the same when the practice is given a new code; on its own it
  opens nothing.
- **Who can see it.** Every Mirror in the practice holds the key and opens the month when it
  adds to it, but only the owner's dashboard and practice review show the total; other Mirrors
  keep only the owner's names for clients from it. While an addition waits for the server's
  answer, the Mirror that sent it also keeps a sealed copy, to send again if it did not arrive.
  Anyone given the code could read the total, so it should stay inside the practice. In a practice
  of two, or for a client only one other person works on, the owner can work out that person's time by taking away their own; Mirror shows
  the total as it is rather than hiding small numbers. Adding once a day at a random time, with
  no past versions kept, makes it harder, but not impossible, to work out who added what by
  watching the total change.
- **What Reveal's server sees.** Each month is sealed on the device with AES-GCM under a key made
  from the practice key, before it is sent, and only Mirrors with the practice key can open it.
  The practice key travels in the invite code, which is pasted into Settings. It is deliberately
  not a web address: a key in a link would be readable by any script on the page the link
  opened, and would be copied into browser history, mail and chat scanners and link previews.
  Mirror never sends the code anywhere. The
  server at `https://api.revealos.com/mirror/v1/practice` receives the practice id, a write
  token made from the key, the month and the sealed month. It keeps a hash of the token, and
  each month's sealed text and version, overwritten in place with no past versions. It cannot
  read the time, the clients, the names or how many Mirrors there are. It sees when each request
  arrives, how big it is and the internet address it came from (see "Connection records" below).
  Months no Mirror has added to for 400 days are removed. The service's code is in
  `apps/requests`.
- **Requests.** Each daily turn, each "Add now", each new code and closing the practice are
  listed in Settings with the requests to Reveal, for 90 days.
- **A new code.** If the code reaches someone it should not have, the owner can give the
  practice a new code. The server removes the months held under the old code and refuses
  anything more for it, so the old code can no longer read or add to the total. Each other
  Mirror stops adding at its next turn and carries on, keeping its join date, once someone
  pastes the new code into its Settings; until then its time is missing from this month's and
  last month's total. Earlier months the owner's Mirror has already read stay on it.
- **Closing and deleting.** When the owner closes the practice, the server removes its months
  and refuses anything more for that practice, and each Mirror stops adding at its next turn.
  Delete everything on any computer removes what is held there, including the practice key;
  time that Mirror already added stays in the total until the owner closes the practice. Only the
  owner's Mirror can close it, so the owner should do that before deleting everything: afterwards
  nobody can, and each month goes only when it has not been added to for 400 days.

## Sharing the practice's hours with Reveal

A practice owner can choose, in Settings, to share the practice's monthly hours per activity with
Reveal. It is off until the owner switches it on, only the owner's Mirror can, and nobody else in
the practice is asked. The notice shown when a Mirror joins a practice says the owner can choose
this.

- **What is sent.** Once a month, from the 7th, the owner's Mirror sends last month's hours for
  each activity across the whole practice, to a tenth of an hour, such as "bank reconciliation,
  41.5". It is sent once per month and not updated afterwards. Nothing else is sent: no clients,
  client keys or names, no people or how many Mirrors added time, no visits, days or times, and
  nothing from earlier or later months. Months the owner's Mirror has not read are not sent.
- **How it is identified.** The figures go to `https://api.revealos.com/mirror/v1/shared` with a
  random id and token made on the owner's computer when sharing is switched on. They are
  unrelated to the practice id, key or code, so nothing in the figures ties them to the sealed
  total. The server keeps the figures per id and month and a hash of the token, and does not save
  where the request came from with them; the host's connection logs are described below. Reveal can
  read these figures: they are not sealed.
- **What Reveal uses them for.** Reveal uses the figures to compare how long accounting tasks
  take across practices. Anything Reveal publishes from them is combined from at least three
  practices; figures for any one practice are never published. Nothing built from them is
  published today.
- **What Reveal keeps.** The figures are kept for 400 days after they were sent, and Reveal's
  export of them numbers each sharer afresh rather than by id. In a small practice, hours per
  activity still say something about the people in it, such as how long one bookkeeper spent
  on payroll.
- **Stopping.** Switching sharing off, or closing the practice, asks the server to remove every
  month shared under that id, and nothing more is sent. If the request does not go through,
  Mirror sends nothing further and tries the removal again at its next turn. Delete everything
  asks for the removal first; if that does not go through, the id and token are gone from the
  computer and the figures stay until they are removed after 400 days.
- **Requests.** Each month shared and each removal are listed in Settings with the requests to
  Reveal, for 90 days.

## Connection records

This applies to all three kinds of request: the form, a practice's shared total and shared hours.

- **At the host.** Railway hosts the service and logs each connection to it: the internet address it
  came from, the time, which of the service's addresses was called, the type of browser and the size.
  It does not log what was sent. Reveal can see these logs. Railway removes them after a period set by
  its plan, never more than 90 days.
- **In the service.** To stop abuse, the service holds a scrambled form of the internet address in
  memory, with the times of its recent requests, and drops it about a day after the last one. It never
  writes the address to disk.
- **What this means.** A practice's sealed total and shared hours carry random ids, not names. While
  the connection logs last, someone with access to them could still use the address and time to work
  out which connection a request, a sealed total or shared hours came from. They could not open a
  sealed total.

## Export and deletion

Fee spreadsheets you import are read inside the extension page; only the fees you choose to save
are kept. Monthly reports, the monthly spreadsheet and the weekly timesheet are produced on your
device and list clients by reference unless you choose to include the names you gave them.

You can export your data as a file you control, and delete all data held by Mirror from within the
extension, including stored contact details and the request log. Reveal keeps what you sent in
each request; to have it deleted, write to hello@revealos.com. Uninstalling the extension also removes its stored data from the browser profile.
