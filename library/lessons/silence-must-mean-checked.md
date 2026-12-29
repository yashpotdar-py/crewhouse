---
id: silence-must-mean-checked
kind: lesson
status: active
learned: 2026-12-25
check-after: 2027-06-25
from: the-builders
applies-when: a tool warns about some entries and stays quiet about the rest
approved-by: librarian
approved: 2026-12-26
why: Seen while this system was being built and tried, and still useful.
offer: 22b414f3ab33ab6e
---
**What happened:** A page warned about risky entries. Twice it was quiet where it had not checked: once when the real entry differed from the planned one, and once after a repair that accepted more spellings and dropped the part it did not know. All listed checks had passed both times.
**Lesson:** Quiet must mean "checked and fine". Test that every part of what is typed is either checked or named as not checked, at every place the entry can be made. Test it again after any repair that makes the input more forgiving.
**Proof:** Seen on practice work while this system was built, before it was shared. The work itself is not included.
