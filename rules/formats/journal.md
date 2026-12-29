# Format: the Journal

What happened, in order. One JSON object per line, in `rooms/<room>/journal/<year>-<month>.jsonl`. Scripts write it. Lines are only added, never changed.

| Field | Holds |
| :- | :- |
| `at` | Time with offset |
| `room` | The room |
| `ticket` | The ticket, or `-` |
| `who` | Role or name: `engineer`, `final-check`, `user` |
| `event` | One word from the list |
| `note` | One plain sentence, 200 characters at most |
| `proof` | A path or link, if there is one |

Events: `opened, approved, started, step, checked, returned, passed, served, learned, waiting, answered, reminded, stalled, nudged, stepped-in, sealed, quota, backup, cancelled`

`stepped-in` is written whenever the user had to help outside a planned question. It is the measure of babysitting.
Never write secrets, or message contents that belong to someone else.

## Example
```
{"at":"2026-12-24T23:28:12+05:30","room":"website","ticket":"website-12","who":"final-check","event":"nudged","note":"In progress, but its agent had stopped.","proof":"tickets/website-12/steps.md"}
```
