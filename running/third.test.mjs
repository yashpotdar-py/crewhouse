// The third look's cases.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, put, git, bare, MIN, HOUR } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, delivered } from './bot.mjs';
import { backup } from './backup.mjs';
import { restore } from './restore.mjs';
import { readState, stateDir, change } from './lib.mjs';

const KEY = ['sk', 'ant', 'api03', 'E'.repeat(30)].join('-');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 1, 2, 255]);
const hear = () => { const text = next(); delivered(readState().queue.filter(q => q.given).map(q => q.id)); return text; };
const quiet = () => change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; });
const script = name => fileURLToPath(new URL(name, import.meta.url));
const bot = (...a) => execFileSync(process.execPath, [script('bot.mjs'), ...a], { encoding: 'utf8' });
const looks = async (w, n = 2) => { for (let i = 0; i < n; i++) { w.later(5 * MIN); await tick(); } };
const onRemote = (w, f) => { try { return git(w.cfg.mainRemote, 'show', `backup:${f}`); } catch { return null; } };
// The close command as the assistant runs it, at the test's clock.
const close = () => bot('close');

test('1: an unread "safe" is dropped by close and open, and is not said over a newer file', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet(); put(w.house, 'rules/a.md', 'a\n');
  const queued = () => readState().queue.filter(q => q.kind === 'closing').length;
  close(); await looks(w); assert.equal(queued(), 1);
  put(w.house, 'rules/late.md', 'late\n'); close(); assert.equal(queued(), 0, 'close drops it');
  await looks(w); assert.match(hear(), /Safe to turn off/); assert.equal(onRemote(w, 'rules/late.md'), 'late');
  close(); await looks(w); bot('open'); assert.equal(queued(), 0, 'open drops it');
  close(); await looks(w); w.clock('2026-12-26T08:00:00'); await tick(); assert.equal(queued(), 0, 'so does the next morning');
  close(); await looks(w); put(w.house, 'rules/after.md', 'after\n');
  const said = hear(); assert.match(said, /A moment more/); assert.doesNotMatch(said, /Safe to turn off/);
  await looks(w); assert.match(hear(), /Safe to turn off/); assert.equal(onRemote(w, 'rules/after.md'), 'after');
});

test('2 and 6: a picture year that fails keeps its earlier entries, and says so in a whole sentence', t => {
  const w = world(undefined, t); const far = path.join(w.remotes, 'pictures-2026.git'); bare(far);
  put(w.house, 'rules/pic.png', PNG); fs.utimesSync(path.join(w.house, 'rules/pic.png'), new Date('2026-03-04'), new Date('2026-03-04'));
  assert.deepEqual(backup().problems, []);
  fs.renameSync(far, far + '.gone');
  assert.deepEqual(backup().problems, ['the pictures of 2026: its backup repository could not be reached']);
  fs.renameSync(far + '.gone', far);
  const to = path.join(w.root, 'back'); assert.deepEqual(restore('house', to).wrong, []);
  assert.deepEqual(fs.readFileSync(path.join(to, 'rules/pic.png')), PNG);
});
