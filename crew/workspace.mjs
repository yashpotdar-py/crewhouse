// Makes or finds the engineer's own copy of a room's code for one ticket. Safe to run again: it never discards work.
// Use: node crew/workspace.mjs <ticket folder>
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';

const stop = why => { console.error(`STOP: ${why}`); process.exit(1); };
const folder = path.resolve(process.argv[2] || stop('give the ticket folder'));
const ticket = path.basename(folder), room = path.resolve(folder, '..', '..'), code = path.join(room, 'code');
if (!/^[a-z0-9-]+-\d+$/.test(ticket) || path.basename(path.dirname(folder)) !== 'tickets' || !fs.existsSync(path.join(folder, 'ticket.md'))) stop(`${folder} is not a ticket folder`);

const git = (...a) => execFileSync('git', ['-C', code, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const works = (...a) => { try { git(...a); return true; } catch { return false; } };
try {
  fs.mkdirSync(code, { recursive: true });
  if (!fs.existsSync(path.join(code, '.git'))) {
    if (fs.readdirSync(code).length) stop('the code folder has files but no Git history. Ask before touching it');
    git('init', '-q', '-b', 'main');
  }
  if (!works('rev-parse', '--verify', 'HEAD')) git('commit', '-q', '--allow-empty', '-m', 'Start');

  const exclude = path.resolve(code, git('rev-parse', '--git-path', 'info/exclude'));
  const lines = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (!lines.split(/\r?\n/).includes('.work/')) { fs.mkdirSync(path.dirname(exclude), { recursive: true }); fs.writeFileSync(exclude, `${lines}${lines && !lines.endsWith('\n') ? '\n' : ''}.work/\n`); }

  const copy = path.join(code, '.work', ticket), branch = `ticket/${ticket}`;
  const found = fs.existsSync(path.join(copy, '.git'));
  if (!found) {
    if (fs.existsSync(copy) && fs.readdirSync(copy).length) stop(`${copy} has files but is not a working copy. Ask before touching it`);
    git('worktree', 'prune');
    if (works('rev-parse', '--verify', `refs/heads/${branch}`)) git('worktree', 'add', '-q', copy, branch); else git('worktree', 'add', '-q', '-b', branch, copy);
  }
  console.log(`${found ? 'FOUND, work has begun' : 'NEW'}\ncopy: ${copy}\nbranch: ${branch}`);
  if (found) console.log(`last commit: ${git('-C', copy, 'log', '-1', '--format=%h %s')}\nnot committed: ${git('-C', copy, 'status', '--short') || 'nothing'}`);
} catch (e) { stop(String(e.stderr || e.message).trim()); }
