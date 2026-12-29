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

test('6: an alarm is said once; nothing from 22:00 to 07:30; the morning message is due at 07:30', async t => {
  const w = world('2026-12-25T21:30:00', t); quiet();
  put(w.house, 'rules/odd.txt', KEY + '\n');
  change(s => { delete s.backup; });
  await tick(); assert.equal(await tick(), true); assert.match(hear(), /odd\.txt/);
  w.clock('2026-12-25T22:00:00');
  const at = [];
  for (let i = 0; i < 40; i++) { w.later(15 * MIN); if (await tick()) { at.push(new Date(process.env.RUNNING_NOW).toTimeString().slice(0, 5)); hear(); } }
  assert.deepEqual(at, ['07:30']);
});

test('7: room to start is what may-start says, and a ticket is offered once per change of state', async t => {
  const w = world(undefined, t); quiet();
  w.item({ createdAt: 0 });
  w.set(d => { d.claudeOverride = d.claude = null; });
  assert.equal(await ticks(w, 15 * MIN, 8), 0); assert.match(startAnswer(), /^NO/);
  const figures = five => w.set(d => { d.claudeOverride = undefined; d.claude = claude(five, 30, Date.parse(process.env.RUNNING_NOW)); });
  let woke = 0; for (let i = 0; i < 12; i++) { w.later(5 * MIN); figures(20); if (await tick()) { woke++; hear(); } }
  assert.equal(woke, 1);
  w.later(5 * MIN); figures(90); await tick();
  w.later(5 * MIN); figures(20); assert.equal(await tick(), true, 'room came back');
});
