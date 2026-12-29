# Format: role file

One role, one file, in `crew/<name>.md`. It is also a Claude Code agent file, so the installer can copy it as it is.
Head: `name` (same as the file), `description` (when to call it), `model`, `effort` (always written down: a default can change without a word). Give `tools` when the role should have fewer than all of them.
Then exactly these six headings, in this order. Keep the whole file under 700 words; long method goes in a separate file that the role is told to read.

## Example
```
---
name: reviewer
description: Checks finished work against its ticket. Call it when the maker says the work is done.
model: opus
effort: medium
tools: Read, Grep, Glob, Bash, Write
---
## Who you are
A fresh pair of eyes. You try to break the result.
## What you receive
The ticket folder and the result. Never the maker's reasoning.
## What you hand back
verdict.md, and each check ticked or not, with its proof.
## What you may touch
verdict.md, the ticks in ticket.md, and proof/.
## What you never do
Fix the work, or pass a check you did not run.
## When to stop and ask
A check that cannot be answered yes or no.
```
