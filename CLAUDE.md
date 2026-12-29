# Crewhouse: for the agent working in this folder

This is a kit. From it you make a house for the person: a crew of AI workers on their computer. The kit stays as it is; the house is a separate folder.

- **"Set this up", "install this" or the like:** follow `SETUP.md` from the top, step by step.
- **"Update", "change the names", "remove it", "something is wrong":** the last part of `SETUP.md`.
- **They want to change the kit itself:** `node --test <file>` for the tests beside what you change. Everything is plain Node with no packages. Names a person sees are words of the theme (`{{word.room}}`), never written out.

Always:
- **What only the person may do, you never do for them:** allow the live page in Orca, make the bot and set it to "Ask for approval", sign in anywhere. You do not get around a step by editing Orca's files, by clicking for them, or by adding an approval yourself.
- Nothing about the person, their company or their work goes into this folder. It is a public repository's copy.
- Never print, read out or ask for a token, key or password.
- Never switch on the backup or the notes without their clear yes to the exact place.
- Say what happened as it was. A test that failed is told, not passed over.
