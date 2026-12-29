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

test('12 and 13: a silent hour in the day and a broken lesson are told in one line each', async t => {
  const w = world('2026-12-25T09:00:00', t); put(w.house, 'library-tools/librarian.mjs', "export function problems() { return ['A saved lesson cannot be read: x.']; }\n");
  await tick(); assert.match(hear(), /A saved lesson cannot be read/);
  w.clock('2026-12-25T13:00:00'); await tick();
  w.clock('2026-12-25T19:00:00'); change(s => { s.looked = Date.parse(process.env.RUNNING_NOW) - 5 * MIN; }); await tick();
  assert.match(hear(), /Nothing was watched from 09:00 to 13:00/);
});
