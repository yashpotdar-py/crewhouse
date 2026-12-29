# Format: ticket

The live ticket is an Orca item. While work runs, the item is the truth. A GitHub issue may be where it came from; the result is written back there once, at the end.

**On the Orca item**
- Title: the result in plain words.
- Description: what is wanted and why, then these lines:
  - `Size: small | normal | large`
  - `Kind: others | own`
  - `For: <the person who will hold the result>`, or `nobody` when no one will ever see or touch it
  - `From: chat | issue #<n>`
- Done means: numbered checks, each one something a stranger could check with yes or no.

**In a room that works in the terminal** there is no Orca item: the folder below is the whole ticket, made by `running/bot.mjs ticket`, and its number counts within the room. Its session, its questions and its end are handled by `running/desk.mjs`.

**In the room:** `tickets/<room>-<item number>/`

| File | Written by | Holds |
| :- | :- | :- |
| `ticket.md` | Lead | What is wanted, and the checks with their state |
| `steps.md` | Whoever works | One line as each step ends. How work survives a stop. Lines signed `lead r<round>` are written by `crew/ticket.mjs` only |
| `person.md` | Advocate | Who will hold the result. Only when a person will |
| `person-verdict.md`, `walk/` | Advocate | First line `PERSON: PASS` or `PERSON: FAIL`, second `Work: <commit>`. The walk through the result, after the reviewer has passed it |
| `plan.md` | Planner | Normal and large tickets. Proposes the checks, which are copied word for word into ticket.md, and names who makes it (`CREW:`) |
| `architecture.md`, `design.md` | Architect, designer | Only when they were called |
| `result/` | Writer, designer | Results that are not code, and pictures of screens. On a code ticket the engineer puts its text into the code. Code stays in `<room>/code/.work/<ticket>` until it is passed |
| `verdict.md` | Reviewer | Starts with `VERDICT: PASS` or `VERDICT: FAIL`, then why |
| `question.md`, `closing.md` | `crew/ticket.mjs` | Only in a room that works in the terminal: the question that waits for the user (gone once answered), and what they were told at the end, with the file or page to open |
| `proof/` | Whoever checks | Output, pictures, files |

Checks may be missing until the plan is made. Only the reviewer ticks a check. `crew/ticket.mjs` raises `round` each time work goes back after a FAIL, and moves the stage.
The user's decisions go under `## Answers` (optional), one line each: `- <date>: <question or approval asked> -> <what the user said>`. A plan that ends in needs-approval or needs-answer is not built before there is such a line. Every ticked check names a proof file that exists.
Stages: `note, ready, plan, work, check, served, learned`. Side states: `waiting`, `cancelled`.

## Example of ticket.md
```
---
ticket: website-12
title: The contact form sends a real message
stage: check
size: normal
kind: own
for: a visitor on a phone who is in a hurry
from: issue #7
round: 1
---
## Wanted
Visitors write through the form and nothing arrives. They should be able to reach the owner without leaving the page.
## Answers
- 2026-12-25: May messages be stored with an outside form service? -> No, send them by mail only
## Done means
- [x] 1. A message sent from the form arrives in the inbox | proof: proof/inbox.txt
- [ ] 2. An empty message is refused in plain words | proof: proof/empty.txt
```
