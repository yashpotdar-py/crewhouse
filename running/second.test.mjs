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

test('1: close during a running backup: "safe" only once the late file is on the remote', async t => {
  const w = world(undefined, t); put(w.house, 'rules/law.md', 'law\n');
  const { flag, env } = slow(w, 4); const at = () => ({ ...env, RUNNING_NOW: process.env.RUNNING_NOW });
  const running = run(at(), 'tick.mjs', 'backup');
  await until(() => fs.existsSync(flag));
  put(w.house, 'LATE.md', 'written while it pushed\n');
  w.later(MIN); await run(at(), 'bot.mjs', 'close');
  await running;
  let said = '';
  for (let i = 0; i < 20 && !/safe/i.test(said); i++) {
    w.later(5 * MIN); await run(at(), 'tick.mjs');
    await until(() => readState().backup?.startedAt >= readState().closing.at);
    const r = await run(at(), 'bot.mjs', 'next'); said = r.out;
  }
  assert.match(said, /Safe to turn off/);
  assert.equal(onRemote(w, 'LATE.md'), 'written while it pushed');
});

test('1: something that changes under every run is named, and it is not called safe', async t => {
  const w = world(undefined, t);
  const { env } = slow(w, 0, `echo more >> '${put(w.house, 'busy.log.md', 'a\n').replace(/\\/g, '/')}'`);
  const r = await run(env, 'backup.mjs');
  assert.equal(r.code, 1, r.out); assert.match(r.out, /busy\.log\.md changed while the backup ran/);
});

test('2: a killed backup leaves locks behind; the next one still works, and leaves the user\'s own alone', async t => {
  const w = world(undefined, t); put(w.house, 'rules/law.md', 'law\n');
  const { flag, env } = slow(w, 5);
  const p = spawn(process.execPath, [script('backup.mjs')], { env, stdio: 'ignore' }), ended = new Promise(r => p.on('close', r));
  await until(() => fs.existsSync(flag));
  // Windows answers with an error when one of the children is already ending; what counts is that the backup is gone.
  try { execFileSync('taskkill', ['/t', '/f', '/pid', String(p.pid)], { stdio: 'ignore' }); } catch { p.kill(); } await ended;
  const mirrors = path.join(stateDir(), 'mirrors', 'main.git');
  for (const f of ['snap-index.lock', 'gate-index.lock', 'list-index.lock', 'refs/remotes/it/backup.lock', 'HEAD.lock']) put(mirrors, f, '');
  const own = put(w.house, 'rooms/shop/code/.git/index.lock', '');
  const r = await run(env, 'backup.mjs');
  assert.equal(onRemote(w, 'rules/law.md'), 'law', r.out);
  assert.ok(fs.existsSync(own));
});
