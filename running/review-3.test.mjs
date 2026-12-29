// The failures a fresh reviewer found in a simulated week, one test or more for each.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, claude, put, git, bare, HOUR, MIN } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, make, startAnswer, delivered, allow } from './bot.mjs';
import { backup } from './backup.mjs';
import { restore } from './restore.mjs';
import { readState, change } from './lib.mjs';

const KEY = ['sk', 'ant', 'api03', 'B'.repeat(30)].join('-');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 1, 2, 255]);
const hear = () => { const text = next(); delivered(readState().queue.filter(q => q.given).map(q => q.id)); return text; };
const quiet = () => change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; });
const ticks = async (w, ms, n) => { let woke = 0; for (let i = 0; i < n; i++) { w.later(ms); if (await tick()) woke++; } return woke; };
const everything = url => git(url, 'log', '--all', '-p', '--text', '--format=%B') + git(url, 'log', '--all', '--name-only', '--format=') + git(url, 'for-each-ref', '--format=%(contents)', 'refs/tags');
const saved = w => git(w.cfg.mainRemote, 'ls-tree', '-r', '--name-only', 'backup').split('\n');
const repo = (w, room) => { const code = path.join(w.house, 'rooms', room, 'code'); put(code, 'app.js', 'one\n'); git(code, 'init', '-q', '-b', 'main'); git(code, 'add', '-A'); git(code, 'commit', '-q', '-m', 'first'); bare(path.join(w.remotes, `${room}-code.git`)); return code; };
const remote = (w, name) => path.join(w.remotes, name);
const evening = () => change(s => { s.queue.push({ id: ++s.seq, kind: 'evening', key: 'e' + s.seq, text: '', at: 0 }); });

test('9: an order that never starts is told; comments made early or on a reopened issue arrive', async t => {
  const w = world(undefined, t); quiet();
  const c = (body, url) => ({ author: { login: 'me' }, body, url, createdAt: '2020-01-01T00:00:00Z' });
  w.issue(1, { comments: [c('and make it blue', 'u1')] });
  await tick(); for (let i = 0; i < 4; i++) { hear(); w.later(2 * HOUR); await tick(); }
  evening(); assert.match(next(), /I could not start this[^\n]*Issue 1/);
  make(1); await tick(); assert.match(next(), /make it blue/);
  w.set(d => { d.items[0].status = 'done'; d.items[0].closedAt = Date.parse(process.env.RUNNING_NOW); }); await tick();
  w.set(d => { d.issues[0].state = 'OPEN'; d.issues[0].comments.push(c('it is not blue', 'u2')); }); await tick();
  assert.match(next(), /it is not blue/);
});

test('10: times in the future are unknown; a second stall is told', async t => {
  const w = world(undefined, t); const year = Date.parse('2027-12-25');
  change(s => { s.morning = '2027-12-25'; s.backup = { okAt: year, triedAt: year }; });
  await tick(); hear(); assert.ok(readState().backup.okAt <= Date.parse(process.env.RUNNING_NOW)); assert.equal(readState().morning, '2026-12-25');
  quiet(); w.item({ status: 'in_progress' }); w.agent(1, 'done');
  await ticks(w, 5 * MIN, 8); hear();
  w.agent(1, 'working'); await ticks(w, 5 * MIN, 2); w.agent(1, 'done'); await ticks(w, 5 * MIN, 3);
  w.agent(1, 'working'); await ticks(w, 5 * MIN, 1);
  evening(); assert.match(next(), /Ticket 1: it stopped again/);
});

test('11: the precheck answers while the backup is still stuck', async t => {
  const w = world(undefined, t); w.config(c => { c.mainRemote = 'git@example.invalid:me/x.git'; });
  const env = { ...process.env, GIT_SSH_COMMAND: 'sleep 12; false' }; delete env.RUNNING_BACKUP_INLINE;
  const started = Date.now();
  const code = await new Promise(done => { const p = spawn(process.execPath, [fileURLToPath(new URL('tick.mjs', import.meta.url))], { env, stdio: ['ignore', 'pipe', 'pipe'] }); p.stdout.resume(); p.stderr.resume(); p.on('close', done); });
  assert.equal(code, 0); assert.ok(Date.now() - started < 9000, `took ${Date.now() - started} ms`);
  for (let i = 0; i < 150 && !readState().backup?.triedAt; i++) await new Promise(r => setTimeout(r, 300));
  assert.ok(readState().backup.problems.length, 'the backup ran and reported');
  await new Promise(r => setTimeout(r, 500));
});
