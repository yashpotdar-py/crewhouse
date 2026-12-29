---
id: own-issues-do-not-wake-a-bot
kind: lesson
status: active
learned: 2026-12-24
check-after: 2027-06-24
from: the-builders
applies-when: a GitHub or Linear issue should start work
approved-by: librarian
approved: 2026-12-25
why: Seen while this system was being built and tried, and still useful.
offer: d648cf0de46301bc
---
**What happened:** Orca's event list says changes made by the owner start nothing, because the bot works as the owner.
**Lesson:** Look for new issues with a scheduled script that skips the run when there are none. Do not rely on the event.
**Proof:** Seen on practice work while this system was built, before it was shared. The work itself is not included.
