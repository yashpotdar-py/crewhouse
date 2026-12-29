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

test('3: a memory or an item changed during the push is noticed', t => {
  const w = world(undefined, t); const memory = put(w.root, 'bots/shop/MEMORY.md', 'one\n'); w.item({ title: 'Old title' });
  // Changes both while every push is under way.
  const change_ = put(w.root, 'change.cjs', `const fs = require('fs'); fs.appendFileSync(${JSON.stringify(memory)}, 'more\\n');
const w = JSON.parse(fs.readFileSync(${JSON.stringify(w.file)})); w.items[0].title += '!'; fs.writeFileSync(${JSON.stringify(w.file)}, JSON.stringify(w));`);
  const sh = put(w.root, 'ssh.sh', `shift\ncase "$1" in git-receive-pack*) '${process.execPath.replace(/\\/g, '/')}' '${change_.replace(/\\/g, '/')}';; esac\neval "$1"\n`);
  w.config(c => { c.mainRemote = 'slow:' + c.mainRemote; });
  Object.assign(process.env, { GIT_SSH_COMMAND: `sh '${sh.replace(/\\/g, '/')}'`, GIT_SSH_VARIANT: 'simple' });
  let r; try { r = backup(); } finally { delete process.env.GIT_SSH_COMMAND; delete process.env.GIT_SSH_VARIANT; }
  assert.match(r.changed.join('\n'), /MEMORY\.md/); assert.match(r.changed.join('\n'), /item 1/);
});

test('4: a damaged state while closing stays closed: nobody is told to carry on, and it ends in safe or not', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet(); w.item({ status: 'in_progress' }); w.agent(1, 'working');
  close(); await looks(w, 1); w.agent(1, 'done');
  fs.writeFileSync(path.join(stateDir(), 'state.json'), '{');
  await looks(w, 6);
  assert.ok(readState().closing); assert.equal(w.get().sent.length, 1, 'only the request to stop');
  assert.match(hear(), /Safe to turn off|NOT all safe/);
});

test('5: restore names what was held back and what was never saved', t => {
  const w = world(undefined, t);
  put(w.house, 'rooms/shop/charter.md', 'shop\n'); put(w.house, 'rooms/shop/odd.txt', KEY + '\n');
  const code = path.join(w.house, 'rooms/shop/code'); put(code, 'app.js', 'one\n'); git(code, 'init', '-q', '-b', 'main'); git(code, 'add', '-A'); git(code, 'commit', '-q', '-m', 'first');
  put(code, 'app.js', 'two\n'); git(code, 'stash', '-q'); bare(path.join(w.remotes, 'shop-code.git'));
  backup();
  const out = execFileSync(process.execPath, [script('restore.mjs'), 'shop', path.join(w.root, 'r')], { encoding: 'utf8' });
  assert.match(out, /odd\.txt/); assert.match(out, /stash/);
});
