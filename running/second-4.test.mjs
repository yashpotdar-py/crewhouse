// The second review's cases. The first two run the real scripts as real processes, with a push that is slow.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, claude, put, git, bare, HOUR, MIN } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, delivered, startAnswer } from './bot.mjs';
import { backup } from './backup.mjs';
import { restore } from './restore.mjs';
import { readState, change, stateDir } from './lib.mjs';
import { idle } from './watch.mjs';

const script = name => fileURLToPath(new URL(name, import.meta.url));
const hear = () => { const text = next(); delivered(readState().queue.filter(q => q.given).map(q => q.id)); return text; };
const quiet = () => change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; });
const pause = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, ms = 60_000) => { for (const end = Date.now() + ms; !what(); await pause(200)) assert.ok(Date.now() < end, 'waited too long'); };
const KEY = ['sk', 'ant', 'api03', 'D'.repeat(30)].join('-');

// A remote reached through a pretend ssh that takes its time over a push, and can do something while it does.
function slow(w, seconds, meanwhile = ':') {
  const flag = path.join(w.root, 'pushing').replace(/\\/g, '/'), sh = put(w.root, 'ssh.sh', `shift\ncase "$1" in git-receive-pack*) ${meanwhile}; touch '${flag}'; sleep ${seconds};; esac\neval "$1"\n`);
  w.config(c => { c.mainRemote = 'slow:' + c.mainRemote; });
  const env = { ...process.env, GIT_SSH_COMMAND: `sh '${sh.replace(/\\/g, '/')}'`, GIT_SSH_VARIANT: 'simple' }; delete env.RUNNING_BACKUP_INLINE;
  return { flag, env };
}
const run = (env, name, ...args) => new Promise(done => { const p = spawn(process.execPath, [script(name), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', code => done({ code, out })); });
const onRemote = (w, f) => { try { return git(w.cfg.mainRemote.replace('slow:', ''), 'show', `backup:${f}`); } catch { return null; } };

test('9: hashing does not start one Git per file', t => {
  const w = world(undefined, t); for (let i = 0; i < 60; i++) put(w.house, `rules/n${i}.md`, `note ${i}\n`);
  const trace = path.join(w.root, 'trace.txt'); process.env.GIT_TRACE = trace;
  try { assert.deepEqual(backup().problems, []); } finally { delete process.env.GIT_TRACE; }
  const count = (fs.readFileSync(trace, 'utf8').match(/built-in: git hash-object/g) || []).length;
  assert.ok(count && count < 10, `${count} hash-object runs`);
});

test('an in-progress item whose agent was killed (Orca says done) counts as stopped', t => {
  const w = world(undefined, t); const i = w.item({ status: 'in_progress', bot: 'shop' });
  assert.equal(idle(i, [{ orcaSessionId: 'chat-1', kind: 'chat', state: 'done' }]), true);
});
