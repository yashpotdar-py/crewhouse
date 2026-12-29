# Format: lesson

One lesson, one file, in `library/lessons/<id>.md`. New ones go to `library/inbox/` and only the librarian moves them.
`status: offered | active | replaced | withdrawn`. A replaced lesson says by which one in `replaced-by`.
`check-after` is when to ask whether it is still true.

A fact is the same file in `library/facts/` with `kind: fact`, and its proof is the source link and the date it was read.

## Example
```
---
id: stalled-ticket-after-crash
kind: lesson
status: active
learned: 2026-12-24
check-after: 2027-06-24
from: phase-1
applies-when: an agent is stopped in the middle of a ticket
---
**What happened:** An agent was ended mid-ticket. The ticket still said "in progress" and nothing raised an alarm.
**Lesson:** Compare the ticket's state with whether its agent is working. If they disagree, nudge once.
**Proof:** Phase 1, test 7b. One nudge made it continue at the right step, with nothing repeated.
```
No names, client details, data or code that belongs to someone else.
