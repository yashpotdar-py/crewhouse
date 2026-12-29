---
id: last-commit-is-the-tested-one
kind: lesson
status: active
learned: 2026-12-25
check-after: 2027-06-25
from: the-builders
applies-when: code comes back from its maker as tested and finished, and before it is reviewed or served
approved-by: librarian
approved: 2026-12-26
why: Seen while this system was being built and tried, and still useful.
offer: e24cde82cbd2f486
---
**What happened:** Twice in one ticket, a small commit with a harmless title landed seconds after the maker's last tested commit. Each one broke the page, and the maker's report still named the earlier commit. The review caught both, at the cost of two more rounds. Who made the commits was not found out.
**Lesson:** When the maker comes back, compare the last commit in the copy with the commit the tests ran on. If they differ, ask the maker and have the tests run again before calling the reviewer. Compare once more before serving.
**Proof:** Seen on practice work while this system was built, before it was shared. The work itself is not included.
