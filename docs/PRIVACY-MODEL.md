# Privacy model

This document describes what the Mirror browser extension observes, what it stores and what it
never collects. It is the reference for contributors and reviewers. If the code and this document
ever disagree, that is a bug.

> This document describes Mirror as it is built in this repository, and changes with it. It
> matches version 1.3.0, and may run ahead of the version you have installed.

## Principles

1. **Local by default.** All measurement data stays in the browser profile on your device. Mirror
   sends nothing unless you ask it to. It can make two kinds of request to Reveal, each to one
   address: when you press Send on a form to contact Reveal; and, only if your practice has chosen
   to bring its time together, once a day to add to the practice's sealed total, which Reveal
   cannot open. It can make one other kind, to Sodium or Senta and not to Reveal: when you press a button
   to read your own client list there, with a key you made (see Bringing in your clients).
   CI fails the build if network code appears anywhere else, and the extension's content security
   policy makes the browser refuse any other connection from Mirror's pages.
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
| `offscreen` | Open the hidden extension page where smart mode's model, and the one that reads typed questions, run. It gives no access to any site. |
| Optional host access, per application | Recognise when the active tab is a supported accounting application. Requested only when you enable that application, or a whole kind of accounting application with "Allow all"; the browser's prompt names every site. Email, files, payments, sales platforms, government and identity checks are allowed one at a time. |
| Optional host access, `api.sodiumhq.com` | Read your client list from Sodium. Requested only when you connect Sodium, and given up when you disconnect it. |
| Optional host access, your practice's own `senta.co` address | Read one client list from Senta. Requested when you press to read it, and given up as soon as it is read, unless you have allowed Senta as an application Mirror measures. It does not let Mirror measure time in Senta. If the page is closed part way, it is given up the next time Mirror starts in the background or that page is opened. |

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

No time is counted for background tabs, even one playing sound, or for unsupported websites.

While Mirror is paused it notes nothing about your work: no application, client, task, tab or
keyboard and mouse use, and smart mode reads no page. It keeps only when the pause began and ended
and when Mirror itself started. The small scripts on Xero, Sage and QuickBooks pages may still look
for the client's code; what they find is dropped. When the pause ends Mirror starts afresh from what
is then open.

When a page shows no client, Mirror suggests the client last seen in the same tab or, for up to
five minutes after you last worked on a client, the client you were working on in any enabled
application, unless you paused Mirror in between. Suggested time is kept apart until you confirm it
on the dashboard.

You can also say who the work is for and what it is, in the panel, while you do it. Mirror keeps the
client you gave for that tab until a page there shows one, and the task while the pages give the same
task and client. Both end when the tab leaves the application, you pause, or no time has counted for
half an hour. They can end after three minutes in which the browser was silent, such as while the
computer sleeps, as it may have been closed. To let you choose, the panel is given the names and
numbers of your clients, only while it is open over the page being measured and that page does not
show its own client. The page cannot reach into the panel, but the panel is drawn inside it, so that
site's own scripts could in principle read the list, or a name you type (see Mirror's panel).

Mirror also works out how long the computer was in use while the open tab was not on an application
you allowed. It uses only what is already kept, as listed below, and never knows which site or program
it was. The figure is shown to you alone, is in none of your totals, and is not sent anywhere,
including to a practice, unless you add the time as work.

## What is stored

- Timestamped activity intervals: start, end, application, area of work and where it came from,
  hashed organisation key and how the client was determined (observed, inferred, confirmed or
  unknown), and the hashed key of a published kind of record when one was open.
- For fourteen kinds of page whose address does not say the task, such as Xero's files pages, which
  kind it was, from a fixed list in `packages/core/src/providers/families.ts`. Mirror works it out
  from the address and keeps the kind, never the address or anything that tells one page from another.
- A yes or no each minute for whether there was keyboard or mouse use anywhere on the computer.
- When you switch tabs, when a browser window gains or loses focus, and when the open tab is not on
  an application you allowed: the time and the browser's own number for the tab, never the site or
  its address. Like the rest, these are kept until you delete them.
- What you say in the panel about the work in front of you: when, the application, the browser's number
  for the tab, the hashed or random key of the client, and the task from Mirror's fixed list.
- Mappings you create between a hashed organisation key and a label you choose. A client you add by
  name has a random key instead, which is joined to a page's client when you give that one the same name.
- Information you enter yourself: monthly fees, your target hourly rate, the hours you usually
  work in a week, the practice's time zone, stretches of time you place with a client (with when
  you did, and the task if you gave one, so that a correction made earlier does not move them) or
  choose to leave out, and
  the status you give a client's task (such as done, or waiting on the client). Mirror never sets a
  status itself; it is kept apart from what Mirror observed and never changes it.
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
    not measured. With a start time, it takes the place of any measured time in the same span.
    Time added from "Active outside your applications" also keeps the times it stands for, so that
    you are not asked about them again;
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
  owner's Mirror only, the practice's months as last read, for six months. On other Mirrors, the
  owner's names for clients, shown where you have not named a client yourself.
- What an hour of staff time costs the practice, if you give it, used to work out the labour
  cost of each client's time. It is one figure for the practice, kept apart from your target
  hourly rate, and is never tied to a person.
- Your target hourly rate, with the month each one applies from and when you set it. Setting it again
  for the same month replaces it.
- What you say about fees and services: the month each fee or staff cost applies from, how a fee
  divides between services, which service a task was for, which entries are one client, and which
  with the same name are not. The names of services you add are the only words typed here. Each is
  kept with when you said it, and can be undone.
- If you bring in your clients: what the spreadsheet, Sodium or Senta gave for each one, which is its name,
  trading name, company number, type, status, its code there, its services and their prices, and
  any amount invoiced or paid; which client in Mirror it is, and how that was decided; where each fee
  came from; which columns of your spreadsheet mean what, and whether its prices have VAT in them;
  and which service each of your services
  is; and, for Senta, the address of the list, so that it can be read again. For a client that is left
  out, only its name, company number and status are kept.
  See "Bringing in your clients".
- Findings you dismiss or put off, by what they are about and how large they were, so that one comes
  back only if it grows.
- What you ask Mirror to remember for a kind of page, and whether you said a suggested task was
  right, that you were not sure, or that none of the tasks fits. See "Learning from your answers".
- On a practice owner's Mirror: whether you say time spent finding and chasing was marked for a
  month; what kind of practice it is, its size, its rough number of bills and the application that
  reads them, if you say; and, for an action you choose to measure, the kind of change and its day,
  the clients it was for, the practice's monthly totals for every client in the months compared,
  before and after the change, any numbers you give for how much work came in, and the first result.
  In a practice of one Mirror the totals include how many waits you confirmed for each client. They
  are kept up to date while Mirror still holds the months, and kept with the action so that it can
  still be compared when the months themselves have gone. They go with it when you remove it.
- For each month, the clients you say only you work on. Only for those does Mirror show the
  contribution (the fee less labour) and the margin, since for any other client time recorded on this device may not
  be all the work. Nothing about who else works on a client is stored.

## What is never collected

- Full page addresses, query strings, or record identifiers as they are. Only the published kinds
  of record above are read, and only as a keyed hash.
- Page titles, page content, screenshots, keystrokes or form contents.
- Financial data, such as transactions, balances or invoices, from any page. If you bring in a client
  list yourself, the fees in it and any total it gives of what was invoiced or paid are kept on this
  computer, as described under "Bringing in your clients".
- Passwords, sign-in cookies or session tokens. The one exception is described under QuickBooks
  below: a company number, which is hashed and never kept as it is.
- Browsing activity on any website you have not enabled.

## How each provider is read

Xero, QuickBooks and Sage each need a small script on their pages, described below. Mirror gives
these scripts to the browser only for sites you have allowed. None is listed in the extension's
manifest, because the browser would then run it from the moment Mirror is installed. When you
remove an application its script stops, in tabs already open too, and anything it was still
sending is dropped. CI fails the build if the manifest lists a script for any site. With the code,
each script says since when the page has been for that client, so that time counts from when the
page opened and not from when it had finished loading.

**Xero.** Mirror measures on `go.xero.com`, `reporting.xero.com` and `payroll.xero.com` once you
enable Xero. Most Xero addresses contain the organisation's short code. For those that do not, a
small script on every page of those three sites reads the address of one Xero navigation link, which
contains the same code. It is used only where the page's own address has none. To find it, the
script reads nothing else on the page, and sends only the code and that time to the extension, which
hashes the code before storing anything. The same script is the one that would compare the page's
layout with known pages, as described above; Mirror ships no known pages yet, so today it does not.
Account pages on `my.xero.com` are not measured.

**QuickBooks Online.** Mirror measures on `qbo.intuit.com` and `app.qbo.intuit.com` once you allow
QuickBooks. The task comes from the page address (`/app/invoices`, `/app/reconcile` and so on).
QuickBooks addresses do not say which company is open, but QuickBooks keeps the open company's
number in one cookie of its own, `qbo.currentcompanyid`. A small script on those sites looks for
that cookie. The browser hands a script all the cookies it may see on a page in one piece, so the
script picks out that one and drops the rest at once. It sends only the number and that time to the
extension, which hashes the number before storing anything. All tabs share that cookie, so the script
also says when its page arrived and when another tab could have changed it, and time whose company
cannot be known that way is given no client. To tell, Mirror notes for each QuickBooks tab its number
in the browser, when its page opened, since when another tab could have changed what it read, and
when it was closed, left QuickBooks or was put to sleep, with the hashed company it was found to be
for and any other tabs still to be read before that is known. These notes are kept in the browser's
memory, never on disk, until the browser closes. Nothing is noted while Mirror is paused; when a
pause ends, Mirror notes when it did, as another tab may have changed the company until then. If you
delete everything, the companies go from them at once and only the tab numbers and times stay until
the browser closes. The script keeps and sends no other cookie, and reads nothing on the page itself.

**Sage Accounting.** Mirror measures on `app.sbc.sage.com`, `accounts.sageone.com`,
`accounts-extra.sageone.com` and `payroll.sageone.com` once you allow Sage. Sage identifies the
business by an id in the address (`bid`). For addresses that leave it out, a small script on every
page of those sites reads the business id that more of the page's Sage links carry than any other.
It is used only where the page's own address has none. The script reads nothing else, and sends only
that id and the time above to the extension, which hashes the id before storing anything.

**FreeAgent.** Mirror measures on FreeAgent account pages (`*.freeagent.com`) once you allow
FreeAgent. Each FreeAgent business has its own address, such as `yourbusiness.freeagent.com`, and
that part of the address is hashed to tell businesses apart. FreeAgent's own pages, such as
`www.freeagent.com`, are not measured. The practice dashboard, `/practice_dashboard`, counts as
practice work for no client.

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
table says so, so time there usually has no client of its own: you can say who it is for in the panel,
or the client you last worked on, in any tab or application, is suggested for it and kept out of client
figures until you confirm it, or ask Mirror to fill in what it is sure of (see Learning from your
answers). Where the table does name a client's address, the identifier in it is hashed like any other
and the rest is dropped.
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
| Document capture | Dext | `app.dext.com` | Purchases; customers as sales; bank transactions as transactions; the client list as practice work |
| Document capture | Hubdoc | `app.hubdoc.com` | Purchases |
| Document capture | Apron | `app.getapron.com`; the client from `/companies/<id>`, hashed like any client identifier | Purchases; pages for sales, bank, payroll and contacts as those; the practice’s own area as practice work |
| Document capture | AutoEntry | `data.autoentry.com`; the client from `/invoices/<id>` and similar pages, such as `/statements/<id>` and `/supplierstatement/view/<id>`, hashed like any client identifier | Purchases; sales pages as sales; statements as transactions |
| Document capture | Briefcase | `app.briefcase.so`; the client from `/business/<id>`, hashed like any client identifier | By the page’s section, such as sales, purchases, tax or payroll. Elsewhere other, unless smart mode recognises the task |
| Document capture | Lightyear | `app.lightyear.cloud` | Purchases |
| Document capture | WellyBox | `app.wellybox.com` | Purchases |
| Document capture | GetMyInvoices | `login.getmyinvoices.com` | Purchases |
| Document capture | Datamolino | `app.datamolino.com` | Purchases |
| Document capture | Receipt Bot | `app.receipt-bot.com` | Purchases |
| Document capture | Otto Capture | `capture.withotto.app`, `portal.withotto.app` | Purchases |
| Document capture | Reveal | `app.revealos.com`; the client from `/v3/clients/<id>`, hashed like any client identifier | Purchases |
| Practice management | BrightManager | `manager.brightsg.com` | Practice work |
| Practice management | Engager | `<practice>.engager.app`; the client from `/clients/hub/<id>`, hashed like any client identifier | Practice work; emails, messages and meetings as email and calls; checks as compliance; files as documents |
| Practice management | Pixie | `usepixie.net`, `app.usepixie.net`; the client from `/clients/<id>`, hashed like any client identifier | Practice work; the inbox as email and calls |
| Practice management | Sodium | `app.sodiumhq.com`; the client from `/clients/<code>`, hashed like any client identifier | Practice work; email and messages as email and calls; payroll as payroll; tax pages as tax; files as documents |
| Practice management | TaxDome | `<practice>.taxdome.com` | Practice work |
| Practice management | Glide | `gapp.glideworkpm.com` | Practice work |
| Practice management | FYI | `go.fyi.app`; the client from `/search/<group>/<client>`, hashed like any client identifier | Practice work; documents as documents |
| Practice management | CCH iFirm | `ukie.cchifirm.com`, `uk.cchifirm.com` | Practice work |
| Practice management | CCH OneClick | `<practice>.accountantspace.co.uk` | Practice work |
| Practice management | IRIS OpenSpace | `www.irisopenspace.co.uk` | Practice work |
| Practice management | Sage for Accountants | `app.sageone.com` (under `/accountants` only) | Practice work |
| Practice management | Vinyl | `app.usevinyl.com` | Practice work |
| Accounts production and tax | IRIS Elements | `elements.iris.co.uk`, `www.irishub.co.uk`; the client from `/client-management/client/<id>` and similar pages under `/accounts-production`, `/capital-assets`, `/corporation-tax`, `/external` and `/mtd`, hashed like any client identifier | By area: tax, company filings, compliance checks or practice work. Elsewhere other, unless smart mode recognises the task |
| Accounts production and tax | BrightTax | `tax.brightsg.com`; the client from `/client/<kind>/<id>`, `/task/new/<id>` and the pages of each return, such as `/vat/<id>`, hashed like any client identifier | Tax and VAT; accounts as company filings; client and task lists as practice work |
| Accounts production and tax | Capium | `app.capium.com`, `appv4.capium.com`, `account.capium.com` | Company filings |
| Accounts production and tax | Nomi | `live.nomi.co.uk` | Company filings |
| Accounts production and tax | GoSimpleTax | `accounts.gosimpletax.com` | Tax and VAT |
| Review and month-end close | Xenon Connect | `app.xenonconnect.com` | Transactions |
| Review and month-end close | XBert | `app.xbert.io` | Transactions; receipts clients send as purchases |
| Review and month-end close | Dext Precision | `precision.dext.com`, `app.xavier-analytics.com` | Transactions |
| Review and month-end close | Mayday | `my.getmayday.com`; the client from `/groups/<group>/entities/<id>`, hashed like any client identifier | Transactions; reconciliations, variance pages and workflow as bank reconciliation, reporting and practice work |
| Review and month-end close | Silverfin | `live.getsilverfin.com`; the client from `/f/<firm>/<id>/ledgers`, hashed like any client identifier | Company filings |
| Review and month-end close | Caseware Cloud | `uk.casewarecloud.com`, `eu.casewarecloud.com` | Company filings |
| Review and month-end close | BlackLine | the company's own address on its region, such as `acme.eu3.blackline.com` | Bank reconciliation |
| Review and month-end close | FloQast | `www.floqast.app`, `eu.floqast.app` | Bank reconciliation; the checklist as practice work, analysis as reporting, amortisation as transactions |
| Payroll | Staffology | `app.staffology.co.uk` | Payroll |
| Payroll | BrightPay | `brightpay.cloud`, and `uk-<year>-<year>.brightpay.com` for each tax year; the employer from `/<id>/payroll` and similar pages, hashed like any client identifier | Payroll |
| Payroll | Employment Hero | `<payroll provider>.yourpayroll.co.uk`, `secure.employmenthero.com`; the business from `/Business/<number>`, hashed like any client identifier | Payroll |
| Payroll | FreshPay | `app.freshpay.cloud` | Payroll |
| Payroll | PayFit | `app.payfit.com` | Payroll |
| Reporting and forecasting | Fathom | `app.fathomhq.com` | Reports |
| Reporting and forecasting | Spotlight Reporting | `go.spotlightreporting.com` | Reports |
| Reporting and forecasting | Float | `my.floatapp.com` | Reports |
| Reporting and forecasting | Futrli | `do.futrli.com`, `app.futrli.com` | Reports |
| Reporting and forecasting | Joiin | `app.joiin.co`; the client from `/companies/<id>` and similar pages, such as `/adjustments/<id>`, hashed like any client identifier | Reports |
| Reporting and forecasting | Calxa | `cloud.calxa.com` | Reports |
| Proposals and onboarding | GoProposal | `app.goproposal.com` | Practice work |
| Proposals and onboarding | Socket | `app.usesocket.com`; the client from `/client/<id>`, hashed like any client identifier | Practice work; money laundering checks as compliance |
| Proposals and onboarding | Content Snare | `app.contentsnare.com`; the client from `/clients/<id>`, hashed like any client identifier | Practice work; money laundering checks as compliance |
| Proposals and onboarding | DocuSign | `app.docusign.com`, `apps.docusign.com` | Practice work |
| Proposals and onboarding | Adobe Acrobat Sign | `secure.adobesign.com` (and the account's own address on its region) | Practice work |
| E-commerce accounting | A2X | `app.a2xaccounting.com` | Sales |
| E-commerce accounting | Link My Books | `app.linkmybooks.com` | Sales; VAT reports as tax and VAT |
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
Document tools are used for sales documents as well as purchases; unless the table says otherwise, all
their time is counted as purchases. Like the practice tools, these addresses come from published pages and have not yet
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
| Compliance and AML | Xama | `platform.xamatech.com`; the client from `/portal/hub/clients/<id>` and `/portal/crm/clients/<id>`, hashed like any client identifier | Compliance checks |
| Compliance and AML | Credas | `portal.credas.com` | Compliance checks |
| Compliance and AML | Thirdfort | `portal.thirdfort.com` | Compliance checks |
| Compliance and AML | Veriphy | `secure.veriphy.co.uk` | Compliance checks |
| Government | HMRC online services | `www.tax.service.gov.uk` (under `/agent-services-account`, `/agent-client-relationships`, `/agent-subscription`, `/business-account`, `/vat-through-software`, `/self-assessment`, `/self-assessment-file`, `/manage-self-assessment/agents`, `/report-quarterly/income-and-expenses/view/agents` and `/update-and-submit-income-tax-return` only) | Tax and VAT |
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
name: yours, or in a practice the owner's where you gave none. Where the page does not show its
client, the panel also lists your clients to choose from, with a box to add one, and it shows how long
you were active outside your applications today. It reads nothing from the page and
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
  Reveal, Sodium and Senta addresses described below, and `scripts/check-network.mjs` checks that only that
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
  `apps/extension/lib/net/requests.ts`, for a practice `net/practice.ts` and, for a client list,
  `net/sodium.ts` and `net/senta.ts`.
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
- **Links.** Links to revealos.com, the calendar on cal.com, the guides and email addresses open in your browser or mail
  app. Mirror sends nothing when you follow them.
- **Calendar reminder.** While figures are still early, Mirror may offer a calendar file for the
  day they should firm up. It is saved on your computer; nothing is sent.

## Bringing in your clients

You can give Mirror your client list and what each client has agreed to pay, from a spreadsheet,
from Sodium or from Senta. It is optional. In a practice, only the owner can do it.

- **Spreadsheets.** A CSV or Excel file you choose is read inside the extension page. The file is not
  kept or sent. Its rows are kept only when you confirm them.
- **Sodium.** You make a key in Sodium and give it to Mirror. When you press "Read my clients" or
  "Read again", Mirror asks `https://api.sodiumhq.com` for the practices the key can see, then for
  the active clients of the one you choose, their services and prices and, unless you untick it, their
  company numbers. Every request only reads. The key goes to that address and to no other, and
  Mirror sends nothing about your work there. Sodium can see that the key was used, when, and the
  internet address it was used from. Its answers can hold more than Mirror uses, such as tax
  references, contact details and notes. Those reach the extension page and are not kept. The Settings page lists each reading. The code is in
  `apps/extension/lib/net/sodium.ts`.
- **Senta.** You give Mirror the address of one client list in your Senta and a key you make there. Each time
  you press "Read my clients", Mirror makes one request, to that list at your practice's own
  `senta.co` address, which only reads. It is not made as whoever is signed in to Senta in the browser. The
  key goes to that address and to no other. Senta has no key that can only read, so the key itself
  could change or delete clients if someone else had it; Mirror has no code that does. The answer has
  every column of your list. You say which columns are used, and the rest are not kept. A client's ID
  in Senta can match it to one Mirror has already seen there. The code is
  in `apps/extension/lib/net/senta.ts`.
- **The key.** It is forgotten when the browser closes. If you ask Mirror to keep it, it is stored
  encrypted on this computer until you untick that or disconnect. What unlocks it is in the same
  browser profile, so someone who can use or copy your browser profile could use the key. "Disconnect"
  removes it from Mirror, for every practice it reads, and gives up access to Sodium's address once
  no key is left. Deleting it in Sodium, or deactivating the integration in Senta, stops it working everywhere.
- **Before anything changes.** Mirror shows which clients it would match, add or leave alone. Names
  that are only alike are never matched for you, and a fee you typed is kept unless you choose
  the other. If something in Mirror changes while you are looking, it is worked out again.
- **Clients left out.** Mirror leaves out archived clients and prospects unless you say otherwise, and any
  you choose to. It keeps the name, company number and status of each, so that it does not ask again, and
  nothing about its services or fees. Where a list gives nothing but a name, a keyed hash of what it said
  is kept as well, to tell it from another client of that name.
- **A second list from one place.** To tell it from the first, Mirror keeps the name of its file or sheet
  on this computer and shows it to you.
- **What Reveal sees.** Nothing. Client lists, fees, keys and file names are never sent to Reveal, and
  no language model reads them. If you own a practice, the names clients have in Mirror are shared
  with the practice, sealed, as described in the next section.
- **Taking it out.** "Remove" takes out the clients, names and fees an import gave, and keeps what
  you gave yourself and any time measured. A client that another import also gave stays until that
  one is removed. For Sodium and Senta it also forgets the key. Which columns of a spreadsheet mean what, and which
  service each of yours is, are kept for the next list until you use "Delete all data". Leaving out a client you brought in before removes it too, if nothing was done with it.
  Someone who has since joined a practice can still disconnect and remove. "Delete all data" removes
  everything, keys included.

## A practice's shared total

A practice owner can bring the practice's time together. The owner starts a practice in
Settings, which makes a practice key on the owner's computer, and gives the code Mirror shows to
the practice's other computers. On each, the code is pasted into Settings; that Mirror joins, and
says so at once. People in the practice cannot turn it down or leave: only the owner can close
the practice. Nothing changes for anyone until the owner starts a practice.

- **What is added.** Once a day, at a time each Mirror picks at random, each Mirror adds the client
  time since joining to one total per month: time per client and activity, after your own timesheet
  corrections; per client, the number of return visits (each sitting of a minute or more after your
  first on the client that month, after a break of over 30 minutes); and how many times each reason
  for going back to the work was given. Reasons are chosen from a fixed list; nothing typed is
  added. It adds only the change since the day before, so a correction can take time away. Time you
  enter by hand on the timesheet is included, and for the day you joined it counts whatever time of
  day you give it. Paused time was never measured, so it is never added. Time not given to a client,
  and time measured before joining, is not added. Time for a client not opened on that computer
  since joining is added once the client is next opened there, and so is the owner's name for a
  client. Time for a client you added by name or brought in is added once a page's client is joined to
  it, and not before.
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
- **If the practice takes part in comparisons.** Then the total also holds a mark that the owner
  asks for this, and a count of how many of the Mirrors in it agreed. It says how many, not who. No
  released version of Mirror can take part, so neither is there: see "Comparisons with other
  practices" below.
- **Who can see it.** Every Mirror in the practice holds the key and opens the month when it
  adds to it, but only the owner's dashboard and practice review show the total; other Mirrors
  keep only the owner's names for clients from it. While an addition waits for the server's
  answer, the Mirror that sent it also keeps a sealed copy, to send again if it did not arrive.
  Anyone given the code could read the total, so it should stay inside the practice. In a practice
  of two the owner can work out the other person's time, and the services and activities it went on, by
  taking away their own. If only one person has added to a month, the total is that person's. For a client
  only one other person works on, the owner can work out that person's time. Mirror shows
  the total however few people are in it, and does not hide small practices. Adding once a day at a random time, with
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

## Connection records

This applies to both kinds of request to Reveal: the form and a practice's shared total.

- **At the host.** Railway hosts the service and logs each connection to it: the internet address it
  came from, the time, which of the service's addresses was called, the type of browser and the size.
  It does not log what was sent. Reveal can see these logs. Railway removes them after a period set by
  its plan, never more than 90 days.
- **In the service.** To stop abuse, the service holds a scrambled form of the internet address in
  memory, with the times of its recent requests, and drops it about a day after the last one. It never
  writes the address to disk.
- **What this means.** A practice's sealed total carries a random id, not a name. While the connection
  logs last, someone with access to them could still use the address and time to work out which
  connection a request or a sealed total came from. They could not open a sealed total.

## Learning from your answers

When you place time with a client or give it a task, Mirror uses the answer to suggest better next
time. It counts how often each clue was right for each application: the client open before the time,
the one open after it, and the client or task you usually choose. It works this out afresh from your
answers whenever a page opens. Nothing more is stored for it, no page is read for it, nothing is
sent, and what one Mirror learns stays with it. Deleting your data deletes what was learned.

You can also ask it to remember a task for similar pages: the same kind of page in the same
application, on this computer. It applies only to time from then on. It never sets the
client, and never changes other time you already have. You can undo it in Settings, and it also ends
when you undo every correction you made in the same press. Undoing it in Settings leaves your own
answer, and any time Mirror has already filled in, as they are; you can undo those separately. When your
answers disagree, it stops using what it remembered and asks. Settings shows what is remembered, and
"Forget what Mirror has learned" stops every earlier answer counting without changing your records.
Mirror's own list of tasks for kinds of page ships inside the extension and is the same for everyone.
It is empty today.

If you ask it to, Mirror fills in the ones it is sure of. It offers this only once at least nine in
ten of its latest suggestions, and no fewer than ten, matched your answers. It is off until you
choose it and you can stop it at any time. What it fills in is kept apart from your own answers,
marked as filled in by Mirror wherever you see it, and can be changed or taken back. Its own answers
never count as evidence for the next ones. In a practice, time filled in is part of the time added to
the practice total, like time you placed yourself.

## Questions about your figures

You can type a question on the dashboard. Mirror reads it on your computer with fixed rules, a small
table of learnt weights and a small language model, which help it tell what kind of question it is.
Both come with Mirror. The table was learnt from made-up example questions. The model started as a
public one, BGE small English v1.5 (MIT), which its makers had trained on other text, and was trained
further on made-up example questions. Neither was given data from anyone who uses Mirror, and neither
learns from what you type. The model runs in Mirror's hidden page, as smart mode's does. It is given
your question and the one before it, with the names of clients Mirror recognises replaced, what the
rules made of the question, and in a few words what the last answer was about. It writes nothing: it
only says which kind of question is likely. It opens when the question box is ready to type in, which
is when you go to it or press one of the questions offered, whether or not smart mode is on. What it
reads and gives back is not stored. Mirror picks one of a fixed set of calculations and works out the
answer from the figures on the page. The question is not sent anywhere, stored or logged, and is gone
when you clear it, change month or leave the page. Mirror says what it took a typed question to mean,
and you can change that with one press. The questions it suggests while you type are worked out from
what is on the page. An answer changes nothing in your records. A question about what happened after a
change you are measuring is answered with the same result as the practice review. What Mirror
recommends comes from the same figures, by fixed rules, on your computer. It leaves out findings you
put away.

**Asking Mirror to do something.** You can also ask it to set or remove a client's fee, name a client, set
what an hour of staff time costs, give a client a time budget, add work you did away from the browser, pause
or resume, save the month as a spreadsheet, open the report or make a calendar reminder. Mirror
first says exactly what it would change and what it is now. Nothing is done until you press the button, or
type yes to it. What is saved is the same as if you had done it on the page. A change to your records
can be undone from the same conversation, until you clear it, change month or leave the page; after that,
change it back on the page. The chat cannot change measured time, delete your records or email anyone.
Asking sends nothing. In a practice, time you add this way and, on the owner's Mirror, names given to
clients go into the sealed total later, as they do from the page (see "A practice's shared total").
Files are saved on your computer.

**Questions about Mirror, and calls.** Answers about how Mirror works are fixed text that comes with it. If you
ask about Reveal, or to speak to someone, it offers two ways: a calendar on cal.com, which opens in a new tab
as an ordinary link, and the form described under "Contacting Reveal", which sends only what you type when you
press Send. Where time went on finding or chasing documents, it may offer a question about what Reveal does.
That counts as an invitation, with the same limits: at most one a week of any kind, and none in the first
three days. Hiding Reveal or its invitations in Settings stops it.

**Sharing your questions.** If you want to help improve how questions are read, you can turn those on the page
into a text file. It has each question, how Mirror read it and whether you put that right, and no answers.
Names of clients that Mirror knows, in full or in part, amounts of money, email and web addresses, and long numbers are taken
out first. A name or an amount written in a way Mirror does not recognise can still be there; you see
the text and can change it first. You can save it as a file, or press Write the email, which opens an email to
us with that text in it in your own email program. Mirror does not send it, and nothing goes until you send that
email yourself.

We use the questions only to teach Mirror to read questions better, and may make examples from them to
train later versions. The examples leave out who sent the question and any names we find in it. They are
not published, but what Mirror learns from them is part of each version released. The email is kept for
as long as it is used to improve Mirror, or until you ask for it to be deleted. The examples may be kept
for longer. While we have your email, you can write to hello@revealos.com to have the examples made from
it deleted too, and they are left out the next time Mirror is trained. Once the email is deleted,
nothing connects the examples to you, so they cannot be picked out. A version already released stays as
it is.

The page's address keeps what you are looking at, so that going back to it works: the month, the
view and a client's number, such as 001, never a name. Like any address, it is in your browser's
history.

Mirror does not answer questions about a person, and has no figures for one. A practice's services and
activities are shown however few Mirrors have added to the total, so in a practice of two the owner can
work out what the other person's time went on by taking away their own. Services that fewer than three
clients have are shown together as one. The total itself holds activities, not services: the owner's Mirror works services out
from them, on the owner's computer. Neither is shown for one client in the practice total.

## Comparisons with other practices

**No released version of Mirror can do this.** The code is here so that it can be read and tested, but
a released build has no address for it, shows no setting for it and makes no request for it. The browser
would refuse one, because the address is not in the content security policy. This section says what
would happen if it were switched on, which needs the review described in
[the proposal](proposals/comparisons.md), a new version and your agreement.

**Why we ask.** Mirror works on your computer, so it only knows your practice. It can't tell you whether
your figures are usual, or learn from a mistake it made somewhere else. If practices choose to share a few
rounded figures and corrections, everyone gets fairer comparisons and better suggestions. It never includes
client names, staff, fees or page contents. You can use Mirror fully without taking part.

- **Looking.** The practice review can set your practice's figures beside a summary of others like it.
  Pressing "Compare with similar practices" reads one file, the same for everyone. Nothing about the
  practice is in the request, and the comparison is worked out on your computer. You need not take part
  to look.
- **Taking part.** Only the owner of a practice can agree, with an invitation given after Reveal has
  checked that the practice is real. One screen says what is sent and shows an example and your own
  figures first. The button agrees to all three parts named on it; you can tick single parts instead,
  and none is ticked for you.
- **Everyone is asked.** Once the service has accepted the practice, each other person in it is asked
  by their own Mirror, with neither answer chosen: a line on the dashboard leads to the question in
  Settings. A figure made from people's time leaves only when everyone whose time is in it had
  agreed. If someone changes their mind about a month before the month after it is over, what was sent
  for it is taken back once the owner's Mirror hears of it, even if that is later because it was not
  opened, unless a summary has already been made from it. If their Mirror cannot send the no at the
  time, it tries again at every daily turn until six months after the month in question, which is
  longer than monthly figures are kept. At every turn the owner's Mirror looks again at each month it
  sent figures for that it still holds, which is the last five and the one under way. This ends
  if the practice is given a new code, or that person deletes everything, before the no has arrived:
  then what was sent stays until its time is up. If the service cannot be reached, the owner's Mirror
  tries again. The owner's own answers about pages, and a change whose months Mirror does not
  have, have nobody's time in them and do not wait. The owner sees whether everyone has agreed, not who has
  not, though in a small practice they may be able to guess.
- **What is sent.** Monthly figures and counts once a month, results of changes twice a year, in January
  and July, and again if a figure is corrected in the week for sending. The complete list is `packages/core/src/bench/contract.ts`; both sides refuse anything else.
  - *Monthly figures:* the month; the kind and size of practice you gave, with the rough number of bills
    and the application that reads them if you said; and up to five rounded figures for the whole
    practice. A month needs at least five clients, 20 hours, and either three Mirrors or only the owner's.
    A Mirror is one browser profile, not one person, so someone who uses two counts twice.
  - *Results of changes:* the half-year, the kind of practice you gave, the kind of change, what was measured, how far it moved to the
    nearest 5%, or why there is no result; for software, which application you moved from and to.
  - *Counts of suggestions put right:* the month and, for each known kind of page, what Mirror suggested,
    what you said (right, wrong and what it was, not sure, or that none fits), how sure
    Mirror was, the version of its list of tasks, and how many times, from 3 to 20. From the owner's computer only.
- **What is never sent.** Names, clients, staff, fees, costs, notes, addresses, page contents, the dates
  or times of any work, and anything made from them.
- **Who it is under.** A random token made for this alone. It is not the practice's id or key. Reveal
  knows which practice was given each invitation, so to Reveal the figures are not anonymous.
- **What others see.** The summaries can be read by anyone who has the service's address, not only by practices. A summary only once at least 20 different practices are in a group, and the range
  of the middle half once there are 50, with the number of practices given roughly. When one group could
  be worked out by taking others away, it is held back too. This makes it very hard to tell what one
  practice sent, not impossible: nineteen practices acting together could work out the twentieth.
- **What they are used for.** Making Mirror better for everyone who uses it: the comparisons it shows, and
  finding pages it gets wrong. Reveal runs the service. The figures are not used for its other products,
  sold or used for marketing or advertising, and no practice's own figures are published.
- **How long.** Monthly figures are kept for 120 days after the month, and results and counts for 400 days.
  A practice not heard from for 400 days is forgotten.
- **Stopping.** You can pause, turn a part off, or stop. Turning a part off removes what was sent for
  it, and stopping removes everything. Summaries already made are not taken back; those made afterwards
  leave you out. Mirror keeps the token, with the invitation if nobody had answered it, until the
  service says it is done, and that stays through "Delete everything". If Mirror is uninstalled first, write to Reveal, or the
  figures go when their time is up.
- **Where it is kept.** By a service with its own process, storage and address, apart from requests and
  practice totals (`apps/requests/src/bench`). It keeps the figures and their
  period and, for each practice, a reference with no name, whether it was invited, takes part or has left
  and since when, hashes of its invitation, its token and its last request, the number of that request
  and the day it came.
  It does not log or store the sender's internet address or what was sent.

## New versions

Your browser looks for new versions of Mirror in the store it came from, as it does for every
extension. Mirror sends nothing to do this. "Check for updates" in Settings asks the browser to look
now. When the browser has fetched a new version, Mirror keeps its number until it starts again, to
show that it is ready. It is put in place when you press "Update now", or while you are away and none of
Mirror's pages is open. "Update now" closes those that are open, so Mirror keeps which they were
until it has opened them again. What is stored on your computer stays as it is.

## Export and deletion

Monthly reports, the monthly spreadsheet and the weekly timesheet are produced on your
device and list clients by reference unless you choose to include the names you gave them.

You can export your data as a file you control, and delete all data held by Mirror from within the
extension, including stored contact details and the request log. Reveal keeps what you sent in
each request; to have it deleted, write to hello@revealos.com. Uninstalling the extension also removes its stored data from the browser profile.
