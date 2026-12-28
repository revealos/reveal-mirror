# Proposal: let practices compare themselves with others

Status: **for discussion**. The code is in the repository and is switched off. No released build has an
address for the service, so none can send or read anything described here.

This is the text for the issue that [CONTRIBUTING.md](../../CONTRIBUTING.md) asks for before a network
request is added.

## What it is for

A practice's owner can already see where the practice's time goes. They cannot tell whether that is
usual. With this, the practice review shows a figure beside the middle value for at least 20 similar
practices, and what happened in other practices after the same kind of change.

## What would change

| | Now | Proposed |
| --- | --- | --- |
| Addresses Mirror can contact | Two, both at `api.revealos.com` | Four: those two, and two at a separate `benchmarks.revealos.com` |
| Browser permissions | As approved | No change |
| Sites Mirror can be allowed on | As approved | No change |
| Network code | `net/requests.ts`, `net/practice.ts` | And `net/benchmarks.ts`, already listed and without an address |

The exact additions are in
[`scripts/proposed-benchmarks.json`](../../scripts/proposed-benchmarks.json). `node
scripts/bench/check-proposal.mjs` applies them to a copy of the approved list and fails if they would
change anything else. The approved list and the content security policy themselves are unchanged.

The two addresses do different things and are kept apart:

- `POST /contribute` is used only by the owner of a practice that has agreed and holds an invitation.
- `GET /releases` returns one file, the same for everyone. It is asked for when somebody presses the
  button, with nothing in the request about who is asking or why.

## What is sent

Once a month, and again if a figure is corrected, from the 8th to the 15th, about the month before.
Results of changes go only in January and July, about the half-year before. Every field is a fixed word, a month or a rounded number:
the whole list is [`packages/core/src/bench/contract.ts`](../../packages/core/src/bench/contract.ts),
and anything else is refused by both sides.

Names, clients, staff, fees, costs, notes, addresses, page contents, dates and times of work, and
anything made from them, are not sent and have no field to go in.

## Things to settle first

1. **Consent.** One screen covers three parts. The first button agrees to all three by name; the parts
   can also be ticked one at a time, and none is ticked beforehand. Is that clear enough?
2. **People in the practice.** No figure made from people's time is sent until everyone whose time is in
   it has agreed. If someone changes their mind, last month's is taken back once the owner's Mirror
   hears of it, unless a summary has already been made. A no that cannot be sent at the time is tried
   again every day, for longer than the month's figures are kept, unless the practice is given a new
   code or that person deletes everything first.
   In a practice of two or three, the owner can guess who has not agreed. Is the wording fair about that?
3. **What remains possible.** The figures are linked to a practice by a random token, and Reveal knows
   which practice each invitation went to. They are not anonymous to Reveal. Nineteen practices acting
   together could work out the twentieth's figure in a group of 20. Is that acceptable for figures this
   coarse?
4. **Store rules.** Chrome's and Microsoft's rules limit what an extension's data may be used for, even
   once it is combined. The figures are used only inside Mirror, for the comparison and for finding
   pages Mirror gets wrong. The published listings and the privacy page need the wording below before comparisons are switched on.
5. **Keeping it separate.** The service has its own process, storage and address, so that nothing sent
   by the request form or a practice's sealed total can be joined to it.

## Wording proposed for the store listings and the privacy page

> **Comparisons with other practices (optional, off until you agree).** If the owner of a practice
> takes part and everyone in it agrees, Mirror sends a few rounded monthly figures about the whole
> practice, the results of changes the owner measured, and counts of page suggestions put right. They
> are used only for the comparisons shown in Mirror and to improve how it recognises pages. They are
> never sold, published, or used for marketing or advertising. Stopping removes what was sent.
>
> Mirror's use of information it receives follows the Chrome Web Store User Data Policy, including the
> Limited Use requirements.

## Before the first practice takes part

- This discussion settled, and a privacy review of re-identification and of monitoring at work.
- The service running at its own address, with logs that keep no request bodies, a stated period for
  the host's own connection records, and backups that expire no later than the figures do.
- The privacy page, both store listings and the in-app wording updated together.
- Practices checked by hand before each is given an invitation.
- At least 20 of them, before anything can be shown. Until then Mirror says that there are not enough.

## Going back

Turning it off again is one release without the addresses. A release after practices have taken part
must keep the way to stop and remove, or nobody could withdraw from inside Mirror.
