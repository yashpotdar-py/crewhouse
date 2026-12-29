# Setting up a house

For the AI agent that does the installing. The person who asked may never have seen a terminal: speak plainly, one thing at a time.

The person's part is small: answer a few questions, press a few things in Orca. The rest is yours. Give them no commands to type, except the one in step 5 that has to come from them.

Run everything from the kit's folder. `setup.mjs` changes nothing outside the house folder until step 5.

## 1. Look

```
node setup.mjs check
```

```
node setup.mjs try
```

This asks Claude three words, to see two things no file shows: that hooks run on this computer (the locks are hooks, and a company can switch them off), and that the models the crew uses are there for this account. `MISSING` in either: stop and tell the person who can change it, usually whoever manages Claude at their company. Never work around a company's policy. `unknown` because it is not signed in: normal when the sign-in is a token. Have the person open a terminal of their own in this folder and run the same line there.

Something else is missing: say what and what it is for, and offer to help. Install nothing without a yes. If Claude Code is there but not signed in, they sign in themselves, the way they always do.

Read the last line too: it names a good folder for the house.

## 2. Ask

Put these to them together, each with your pick, so that "all fine" is a full answer. Use what they have already told you.

1. **What is it for?** Work, private life, or both. This decides your picks below.
2. **Names.** For work: `professional`. Otherwise `professional`, `lantern-keep`, or a theme of their own.
3. **What is the assistant called?** Any name that begins with a letter.
4. **When does their day begin and end?** For the morning and evening message, and the time after which no big work is started.
5. **Which folder?** The one `check` named. Not in OneDrive, Dropbox or another synchronised folder, not in the Temp folder, and with no spaces.

Do not ask about a backup or notes from GitHub. Say in one line that both are off and can be switched on later.

**If it is a work computer, ask this too, and wait for the answer:** does the company allow Claude Code and Orca on its files, and with which Claude account? If they do not know, they find out before a work file goes in. You can still set up the house and leave it empty.

## 3. A theme of their own

Skip this if they took a ready one. Copy `themes/professional.json` to a place outside this kit and change it with them.

| Field | What it is |
| :- | :- |
| `title` | The name of the house |
| `assistant` | The assistant's name |
| `tone` | One to three sentences on how the assistant speaks |
| `words` | What a person hears for each part: `room`, `rooms`, `lead` in small letters; `library`, `research`, `librarian`, `advocate`, `done` |
| `leads` | Names given to new leads in turn, or `[]` for none |
| `look` | `plain` (a table) or `tree` (a tree at dusk, a branch for each room) |

Ask for the feeling they want, propose the whole list, let them change what they like. A word must still tell what the thing is: someone who comes back after a month should know what "the Archive" does. A name taken from a book, film or game is fine in their own house. It does not belong in this public kit.

## 4. Make the house

Write their answers to a file outside the kit, for example in the temporary folder:

```json
{
  "theme": "professional",
  "assistant": "Robin",
  "hours": { "morning": "08:30", "evening": "18:00", "night": "20:00" },
  "backup": null,
  "notes": null,
  "allowance": true
}
```

- `theme`: a name from `themes/`, or the full path of their own file.
- `allowance`: what `check` said about usage figures. `false` if Orca shows none for their account, as with a company key: the crew then works without looking at limits.

```
node setup.mjs new <folder> <answers.json>
node setup.mjs test <folder>
```

The test takes several minutes: run it in the background and go on when it is done. If one fails, it names the file: run that file by itself (`node --test <folder>/<file>`), because a slow computer can trip a test. If it passes alone, run `test` once more. If it fails again, stop and tell them: `next` does not go on until all have passed.

## 5. Connect it

```
node setup.mjs next <folder>
```

It does all it can, then ends with `NOW THE PERSON:` and one thing to do. Tell them that thing in your own words, wait until they say it is done, note it with the `said` command it names, and run `next` again. Repeat until it says `Finished`. Running it twice does no harm.

What comes up:

- **The live page.** Optional. If yes, Orca must be told by the person that this small program may run. They type the command themselves (`! ` in front of it, here in Claude Code), read what Orca shows, and decide. You never run the command with the approval in it.
- **The assistant's bot.** They make it in Orca. Two settings matter: the name exactly as given, and permissions on **"Ask for approval"**. You cannot see these settings from outside, so ask them to read both back to you.
- **"not ours":** an agent page of theirs has the same name as one of the crew's. Show them which. Nothing of theirs is overwritten: they choose whether to rename it.

## 6. Hand it over

Have them write to the assistant in Orca: "Hello. How do things stand?" If Orca asks to run a script from the house's `running` folder, that is expected.

Then tell them, in a few lines:
- Say anything to the assistant, in any words. It finds the right place.
- "Closing time" before turning the computer off, and wait for "Safe to turn off".
- When the crew asks for something, Deny is always safe.
- What is off (backup, notes), and that everything exists only on this computer until a backup is on.

A first small wish of their own is the best test. Do not invent one for them.

## Later

| They want | You do |
| :- | :- |
| Other names, tone or hours | `node <house>/gates/seal.mjs off`, change `<house>/running/theme.json` or `config.json`, then `node setup.mjs restyle <house>`, and `next` if there is a live page. When one word changes, ask about the words that go with it: a "fair manager" does not lead an "event". The assistant's name can change, its bot's name (`chief`) cannot |
| A backup | Ask where. For work, only a place the company allows, never a personal account. `node setup.mjs backup <house> <full path of a folder>`, for example on another drive, or `github:<account>`. It makes the first backup and says whether it is complete; after that it runs by itself. On GitHub it makes private repositories and refuses any that is not private. `backup <house> off` turns it off |
| Notes from the phone | A private GitHub repository. Open the seal as above, set `repo` to `owner/name` and `owner` in `config.json`, then `restyle`. An issue written there is a note to the assistant |
| A newer kit | `git pull` here, `node setup.mjs update <house>`, then `test`, then `next`. It lists what they changed themselves and leaves it as it is: compare those with them |
| To take it out | `node setup.mjs remove <house>`. The folder with their work stays. Say what is left for them to do |

**Something is wrong.** Look before you change anything:
- `node <house>/running/bot.mjs view`: how things stand, and known problems.
- `node <house>/gates/seal.mjs status`: sealed or open.
- `orca automations list`, then `orca automations runs`: whether the daily round runs.
- A bot page that Orca changed: `node setup.mjs next <house>` puts it right.
- The assistant says it may not do something: read the reason it was given. The lock is probably right. Do not loosen it to get rid of a message.
