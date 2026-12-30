# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- A list with a very long heading is read without holding up the page.

## [1.3.0]

### Added

- Say who your work is for, and what it is, in Mirror's panel while you work. Where a page does not show the
  client, the panel asks. The time just before can be included.
- To check on the dashboard asks for the client and the task together, on one line, with one Save and an Undo.
  A client Mirror does not have yet can be added there by name.
- To check shows how long you were active outside the applications you allowed, so that you can add what was
  work. Mirror does not know where you were, and says so.
- The client is also read in Socket, Content Snare and Xama. More pages of Xero, QuickBooks, Sage, FreeAgent and
  KashFlow are given a task. FreeAgent's practice dashboard counts as practice work for no client, and HMRC's pages
  for filing a Self Assessment return and for Making Tax Digital for Income Tax are measured.
- Mirror says when a new version is ready, in the panel and at the top of its pages, with Update now. Settings shows
  the version you have and can check for a newer one. A version that is waiting is also put in place while you are
  away, where it could wait until the browser was next restarted.
- The client is read from the address in Engager, Pixie, Sodium, FYI, IRIS Elements, BrightTax, BrightPay,
  AutoEntry, Apron, Briefcase, Reveal, Mayday, Silverfin and Joiin, on the pages that name one. In many of
  them, and in Dext, FloQast, XBert and Link My Books, pages for another kind of work, such as email, sales or
  tax, count as that work. These come from what each maker publishes, not from a practice's account.

### Fixed

- Xero organisations with a `-` in their code are recognised. Their time was always left without a client.
- In a practice, time you give a client in your own list counts towards the shared total once a page's client is
  joined to it.
- A check-in the browser held back no longer loses the minutes around it. Up to three minutes between two
  check-ins now count, where it was a minute and a half. Time already measured is not changed.
- Prices in dollars, euros or other money are no longer read as pounds when you bring in clients. They are shown as
  not in pounds, for you to enter, whether the currency is in the cell, its Excel format or the column's heading.
  Fees already brought in are not changed, so check any that came from a list in another currency.
- A new hourly target applies from the month shown. Earlier months keep the one they were counted against, where
  changing it used to change their count of clients below target too.
- The chat answers questions about the target: what it is, which clients are below it and how to change it.
- The chat no longer takes an amount in dollars or euros for pounds in a "what if". It asks for it in pounds.

## [1.2.0] - 2026-12-28

The first version in the Chrome Web Store and Microsoft Edge Add-ons.

### Added

- Bring in your clients, from Setup, Settings or the dashboard: names, services and agreed fees from a CSV or
  Excel file, or from Sodium or Senta with a key you make there. Mirror works out the columns, shows what would
  change and changes nothing until you confirm. Reading from Sodium and Senta is new and was built from their own
  documentation, not with a practice's account, so check what it shows.
- Steps for exporting a client list from Engager, BrightManager and ten other applications.
- Fees charged weekly, quarterly or yearly are turned into a monthly figure, and one-off charges are shown apart.
  A price that is missing, or depends on a quantity Mirror does not have, is shown as not known rather
  than as nothing. A client's own fee and the fees for its services are never added together.
- The same list can be read again without making copies. A fee you typed is kept unless you choose the new one, and
  a fee that has ended there is ended in Mirror only if you say so.
- Naming a client offers the names you brought in, and puts its time and its fee together.
- The chat says what it took a typed question to mean, with up to three other readings to change it to in one press.
- A small language model inside Mirror helps read typed questions. It runs on your computer and writes nothing: it helps choose which calculation was asked for. `eval/README.md` has the scores.
- The chat suggests questions as you type. One you pick is answered as it stands, without being read.
- The chat answers questions about Mirror itself, such as what margin means, how time is counted or where to
  add a fee, and can put you in touch with a person.
- The chat can do things when asked: set a fee, name a client, set what staff time costs, set a time budget, add work
  away from the browser, pause, export, open the report and make a reminder. It says what would change first,
  does it only when you press the button, and can undo a change to your records.
- You can help Mirror learn from the questions you typed. It takes out the client names and amounts it knows, shows
  you the text to check, and writes an email for you to send or not. You can save the text as a file instead.

### Changed

- "Import fees" on the dashboard is replaced by "Bring in clients".

## [1.1.3]

Never released in a store.

### Fixed

- The printed monthly report no longer ends with a page that has only its foot. Client names have more room, so
  most take one or two lines.

## [1.1.2]

Never released in a store.

### Fixed

- The monthly report totals contribution and margin when every client in the row has them, as the dashboard
  does. One client without a figure still leaves the total out.
- The note under the report's client table no longer splits across two printed pages.
- The report says "None of the 7 clients" rather than "0 of the 7 clients".

## [1.1.1]

Never released in a store.

### Changed

- Typed questions are read better, mostly in short or unusual wording: "wot", "avg", "hrs per wk", "gp%". The table
  of weights is learnt from about twice as many example questions. `eval/README.md` has the scores.
- "Who made the least?" and the like offer the clients, beside saying that Mirror has no figures for one person.

### Fixed

- A name Mirror does not have is said to be missing when it is also an everyday word, or is close to a
  client's name, rather than answered with other figures.
- "And hours?" after a list of clients is about the client that led it.
- "Average rate" gives the fee for each hour.
- "Enter", "copy" and "fill in" are declined as requests to change records.

## [1.1.0]

Never released in a store.

### Added

- Profit and time on the dashboard, by practice, client, service or activity, with a choice of
  measure and a comparison with the month before or a year ago.
- Fees divided between services in pounds or percentages, with a preview of what a change does.
  Fees, splits and staff costs apply from the month you give them, so earlier months keep theirs.
- Services for tasks, including your own, confirmed together rather than visit by visit.
- One client in two applications can be counted as one, when you say so.
- Findings worth a look, each with its breakdown, a comparison and, where it helps, a what-if.
- Questions about the figures, answered on your computer without a language model. A typed question is read by
  rules and by a small table of weights learnt from example questions. Typed questions are
  experimental: Mirror can misread one, so check that the answer is about what you asked.
- When Mirror is not sure what a typed question asks, it offers up to three readings to choose from
  and gives no figure until one is chosen.
- "Anything else?" after a suggestion gives the next one, and two months can be compared by their hours when
  a fee is missing.
- Suggestions for the client, task and service of your time that improve with your answers. Several
  can be placed with one press, and Mirror can fill in the ones it is sure of if you ask it to.
- The week's one line says when a client took much more time than the week before, or when a lot
  of it went on documents, from your own hours only.
- What the figures are made of: time measured, split, entered and left out, with checks for time
  entered twice and other things worth a second look.
- Services in the printed report, and a spreadsheet by client and service.
- A practice's services and activities, however few Mirrors have added to the total. In a practice of two
  the owner can work out what the other person's time went on, and joining a practice says so.
- The practice review shows the practice's own figures month by month, each with how it was worked
  out, and says what is missing rather than showing nothing.
- "Measure the impact" on an action in the practice review: the same clients and the same number of
  whole months before and after, with the whole job counted, so that work moved elsewhere is not
  mistaken for work saved. It can say that nothing changed, that things got worse, or that there is not
  enough to tell. The dashboard says when a result is ready.
- "What should I do first?" on the dashboard, and a "Worth doing" step beside answers and findings, with
  what it rests on. Each is something to check, fill in or try. Mirror never says what to charge, whether
  to keep a client, or anything about a member of staff.
- "What changed after we…?" on the dashboard, answered with that same result.
- "Remember this for similar pages" when you put a task right, for time from then on, with
  a list in Settings where each can be undone. You can also say that a task is right, that you are not sure, or that none fits.
- "Forget what Mirror has learned" in Settings.
- Recommend Mirror, in Help: a short message to copy or put in an email. Mirror sends nothing itself.
- Comparisons with other practices, **switched off**. The code is here to be read and tested; no release
  has an address for it. See `docs/proposals/comparisons.md`.

### Changed

- "Fee less labour" is now called contribution. It is the same figure.
- The practice review no longer shows what one client's time went on, because in a small practice it
  could be one colleague's work.

### Fixed

- One sitting on a page without a client is one thing to answer, not two.
- Losses in the monthly spreadsheet are now numbers rather than text.
- Time entered by hand twice for the same moment is counted once.
- "Waiting" or "Done" pressed as the page changes is kept for the client you were looking at, and a
  status set on an older piece of work stays with it.
- Two QuickBooks companies open in two tabs are no longer mixed up. Where Mirror cannot tell which one a
  page is for, its time has no client until the page is loaded again.
- Time moved to a client who had nothing open that day is listed when it has no task.
- Corrections keep their day after the practice's time zone is changed.
- Moving time to another client and back returns only what was moved.
- The lower half of the dashboard no longer moves as the page loads.

## [1.0.0]

The first version, for Chrome and Microsoft Edge 120 and later. Never released in a store.

### Added

- Measures time per client and task in Xero, QuickBooks, Sage and FreeAgent, and time in many other
  applications a practice uses. Each is read only once you allow it.
- A panel with today's time, where you can name the client, mark its task and pause.
- A dashboard with earnings per hour, fees, costs and time to check, and a monthly report.
- A timesheet for the week, with corrections that keep what was measured.
- Smart mode, which recognises tasks with a model that runs on your computer.
- A practice total, encrypted so that only the practice can open it, and a practice review for its
  owner.
- Forms to contact Reveal, which send only what they show, when you press Send.
- Checks on every change that Mirror asks only for approved permissions and contacts only approved
  addresses.
