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

test('4: old figures: one may start only while nobody is at work, and nothing is remembered', t => {
  const w = world(undefined, t); const old = Date.parse(process.env.RUNNING_NOW) - 5 * HOUR;
  w.set(d => { d.claudeOverride = d.claude = claude(95, 30, old); });
  w.item({});
  assert.match(startAnswer(), /^YES/); assert.match(startAnswer(), /^YES/); assert.equal(readState().blind, undefined);
  w.set(d => { d.items[0].status = 'in_progress'; }); w.agent(1, 'working'); w.item({});
  assert.match(startAnswer(), /^NO/);
  w.set(d => { d.claude = claude(10, 85, old - HOUR); d.items[0].status = 'done'; }); assert.match(startAnswer(), /^NO/);
});

test('5: a held file that keeps changing alarms once a day', async t => {
  const w = world('2026-12-25T09:00:00', t); quiet(); change(s => { delete s.backup; });
  let alarms = 0, n;
  for (let i = 0; i < 6; i++) {
    put(w.house, 'rules/odd.txt', `${i} ${KEY}\n`);
    change(s => { if (s.backup) s.backup.again = true; });
    await tick(); const text = hear(); if (/Held back/.test(text)) { alarms++; n ??= /(\d+)\. /.exec(text)[1]; }
    w.later(HOUR);
  }
  assert.equal(alarms, 1); assert.equal(String(readState().backup.held[0].n), n, 'and keeps its number');
});

test('6: restore says what it could not restore; a bot with a space in its name; files added by force', t => {
  const w = world(undefined, t);
  const code = path.join(w.house, 'rooms/alpha-shard/code');
  put(code, '.gitignore', '*.dat\n'); put(code, 'app.js', 'one\n'); git(code, 'init', '-q', '-b', 'main'); git(code, 'add', '-A'); git(code, 'commit', '-q', '-m', 'first');
  put(code, 'forced.dat', 'forced\n'); git(code, 'add', '-f', 'forced.dat');
  const far = path.join(w.remotes, 'alpha-shard-code.git'); bare(far);
  put(w.house, '.gitignore', 'rooms/*/code/\n*.dat\n'); put(w.house, 'rules/seed.dat', 'seed\n'); git(w.house, 'init', '-q'); git(w.house, 'add', '-f', 'rules/seed.dat');
  put(w.root, 'bots/Alpha Shard/MEMORY.md', 'remember\n');
  assert.deepEqual(backup().problems, []);
  const to = path.join(w.root, 'back'); const got = restore('alpha-shard', to);
  assert.deepEqual(got.wrong, []);
  assert.equal(fs.readFileSync(path.join(to, 'code/forced.dat'), 'utf8'), 'forced\n');
  assert.equal(fs.readFileSync(path.join(to, '_from-orca/bot-memory/MEMORY.md'), 'utf8'), 'remember\n');
  restore('house', path.join(w.root, 'l')); assert.ok(fs.existsSync(path.join(w.root, 'l/rules/seed.dat')));
  fs.renameSync(far, far + '.gone');
  let out = '', code_ = 0;
  try { out = execFileSync(process.execPath, [script('restore.mjs'), 'alpha-shard', path.join(w.root, 'again')], { encoding: 'utf8' }); } catch (e) { out = String(e.stdout); code_ = e.status; }
  assert.equal(code_, 1); assert.match(out, /code could not be restored/); assert.doesNotMatch(out, /Identical/);
});

test('7: a day off is one plain line the next morning, and never a broken date', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet(); change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW), safe: true }; });
  await tick(); w.clock('2026-12-27T08:00:00'); await tick();
  const text = hear(); assert.match(text, /Nothing was watched from Sat 08:00 to Sun 08:00/); assert.doesNotMatch(text, /Inval|NaN|undefined/);
  w.clock('2026-12-27T18:00:00'); change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW), safe: true }; });
  await tick(); hear(); w.clock('2026-12-28T07:30:00'); await tick(); assert.doesNotMatch(hear(), /Nothing was watched/, 'an ordinary night');
});

test('8: the morning message is the reminder; a separate one only on a day without it', async t => {
  const w = world('2026-12-25T07:30:00', t);
  w.item({ status: 'needs_you', question: { eventId: 'q', text: 'Blue?' } });
  await tick(); hear();
  w.clock('2026-12-26T07:30:00'); await tick(); assert.match(hear(), /Blue\?/);
  w.clock('2026-12-26T09:05:00'); await tick(); const nine = next(); assert.doesNotMatch(nine, /Blue\?|not remind/);
  w.clock('2026-12-27T16:00:00'); await tick(); const late = next(); assert.match(late, /Still waiting[\s\S]*Blue\?/); assert.doesNotMatch(late, /not remind/);
});
