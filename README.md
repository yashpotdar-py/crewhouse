# Crewhouse

A crew of AI workers on your own Windows computer, run by [Claude Code](https://code.claude.com/docs) inside [Orca](https://github.com/stablyai/orca). You talk to one assistant. It hands your wishes to projects, watches over them, and comes back with finished work.

You bring the names. The same house can be a plain office (projects, project leads, a research desk) or a castle (halls, wardens, a watchtower).

## Set it up

You need Windows, [Node.js](https://nodejs.org) 22 or newer, Git, Orca, and Claude Code signed in.

```
git clone https://github.com/yashpotdar-py/crewhouse
cd crewhouse
claude
```

Then say:

> Set this up.

Claude reads [SETUP.md](SETUP.md), asks you a few questions, does the work, and tells you the few things only you can press. Your house is made in a folder of its own, outside this one, so nothing of yours can end up in here.

## How it works

```mermaid
flowchart LR
  You <--> Assistant
  Assistant -- ticket --> Lead[Project lead]
  Lead --> Crew[Planner, designer, writer, engineer]
  Crew --> Reviewer
  Reviewer -- not good enough --> Crew
  Reviewer --> Check{Final check}
  Check -- proof is there --> Assistant
```

- **The assistant** takes anything you say and turns it into a ticket for the right project, or founds a new one.
- **A project lead** runs each ticket. It calls only the crew the ticket needs: planner, architect, designer, writer, engineer, researcher, and an advocate for whoever will use the result.
- **The reviewer** never sees how the work was made, only what was asked for and what is there. Three rounds, then you are asked.
- **The final check** is a script, not an AI. No proof for a point means the ticket is not done.
- **The research desk** answers questions of fact from pages it really read, and says how sure it is.
- **The knowledge base** keeps what was learned, so that a mistake in one project is not repeated in the next. Private details stay in their project.
- **The daily round** is a script that runs every five minutes and wakes the assistant only when there is something. It gives you a morning and an evening message, and "closing time" stops everything without losing work.

## What it may do

A lock looks at every tool call of the crew. Deleting, sending, publishing, paying, installing and anything with a key is refused or asked of you first. The rules, the lock and the crew's own pages are sealed with Windows permissions, so an agent cannot change them by accident.

This guards against mistakes. It is not a sandbox against an attacker: the crew works under your Windows account, on your computer.

## What it puts on your computer

| Where | What |
| :- | :- |
| The house folder you choose | All work, notes, rules and settings, with its own Git history and no remote |
| `~/.claude/agents` | The crew's pages. Your other Claude Code sessions can see these agents too |
| `~/.orca/bots/<assistant>` | The assistant's page and its lock |
| Orca | A few workspaces, two schedules and, if you want it, a live page that shows who works on what |

Nothing leaves the computer except what Claude Code itself sends to Anthropic, and the web pages the crew looks up. A backup and notes from your phone through GitHub are both off until you ask for them.

`node setup.mjs remove <folder>` takes it out again and leaves your work where it is. Your own bots, agents and other houses are never touched.

## At work

Ask first whether your company allows Claude Code and Orca on its files, and with which account. Keep the backup off until you know a place the company accepts.

## Make it yours

A theme is one small file: names, a tone, a look. Two are in [`themes/`](themes): `professional` and `lantern-keep`. To make your own, tell Claude what you have in mind during setup, or copy one and change it. The rules and the locks are the same under every theme.

## Good to know

- It uses your Claude allowance. The crew runs on Opus, Sonnet and Haiku, each where it did best for its cost. The daily round costs nothing when nothing happened.
- The computer has to be on, with Orca open. What was missed while it was off is caught up.
- It has only been run on Windows. The locks need Windows permissions.
- It is new. Its maker uses the system behind it, and the setup has been tried from start to end, but so far with a stand-in for Orca. If something does not fit on your computer, open an issue.
- A newer version of this kit: `git pull`, then ask Claude to update your house. What you changed yourself is left alone.

MIT licence. Not connected to Anthropic or Orca.
