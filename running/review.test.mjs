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

test('1: what is not saved is named; code without git is saved; a picture outside the rooms can be restored', t => {
  const w = world(undefined, t); bare(remote(w, 'pictures-2026.git'));
  put(w.house, 'rooms/shop/charter.md', 'shop\n');
  const nested = path.join(w.house, 'rooms/shop/borrowed'); put(nested, 'x.txt', 'x\n'); git(nested, 'init', '-q');
  put(w.house, 'rooms/plain/code/tool.py', 'print(1)\n'); bare(remote(w, 'plain-code.git'));
  const code = repo(w, 'shop'); put(code, 'app.js', 'stashed\n'); git(code, 'stash', '-q');
  git(code, 'worktree', 'add', '-q', '-b', 'side', path.join(w.root, 'elsewhere'));
  put(w.house, 'rules/map.png', PNG); fs.utimesSync(path.join(w.house, 'rules/map.png'), new Date('2026-03-04'), new Date('2026-03-04'));
  const r = backup(); assert.deepEqual(r.problems, []);
  const left = r.left.join('\n');
  assert.match(left, /borrowed/); assert.match(left, /stash/i); assert.match(left, /elsewhere/);
  assert.match(git(remote(w, 'plain-code.git'), 'show', 'unsaved/main:tool.py'), /print/);
  const to = path.join(w.root, 'house back'); assert.deepEqual(restore('house', to).wrong, []);
  assert.deepEqual(fs.readFileSync(path.join(to, 'rules/map.png')), PNG);
});

test('2 and 3: one suspicious file is held back alone, named once, and the user can allow it', async t => {
  const w = world(undefined, t); put(w.house, '.gitignore', 'rooms/*/code/\n');
  put(w.house, 'rooms/shop/form.js', 'const password = event.target.value;\n');
  put(w.house, 'rooms/shop/db.md', 'postgres://user:password@localhost/shop\n');
  put(w.house, 'rooms/shop/.env', 'A=1\n');
  put(w.house, 'rooms/shop/odd.txt', `key ${KEY}\n`);
  await tick();
  assert.ok(saved(w).includes('rooms/shop/form.js') && saved(w).includes('rooms/shop/db.md'), 'the rest goes');
  assert.ok(!saved(w).some(f => /\.env$|odd\.txt/.test(f)));
  const said = hear(); assert.match(said, /odd\.txt/); assert.match(said, /\.env/); assert.ok(!said.includes(KEY));
  w.later(HOUR); await tick(); w.later(10 * MIN); await tick();
  assert.doesNotMatch(next(), /Held back[\s\S]*odd\.txt/, 'once');
  const n = Number(/(\d+)\. [^\n]*odd\.txt/.exec(said)[1]);
  assert.match(allow(n), /odd\.txt/);
  assert.deepEqual(backup().problems, []); assert.ok(saved(w).includes('rooms/shop/odd.txt'));
  put(w.house, 'rooms/shop/odd.txt', `another ${KEY}\n`); backup();
  assert.equal(JSON.parse(git(w.cfg.mainRemote, 'show', 'backup:backup-manifest.json')).files['rooms/shop/odd.txt'], undefined, 'a changed file is looked at again');
});

test('4: keys in names, messages and UTF-16 do not leave; archives are called not looked inside', t => {
  const w = world(undefined, t); const pics = bare(remote(w, 'pictures-2026.git'));
  put(w.house, `rules/shot ${KEY}.png`, PNG); put(w.house, 'rules/good.png', PNG);
  put(w.house, 'rules/wide.txt', Buffer.from('\ufeff' + KEY + '\n', 'utf16le'));
  put(w.house, 'rules/log.gz', zlib.gzipSync('lines\n'));
  put(w.house, 'rules/bundle.zip', Buffer.from([0x50, 0x4b, 3, 4, 0, 0]));
  const code = repo(w, 'shop');
  git(code, 'branch', 'clean'); git(code, 'commit', '-q', '--allow-empty', '-m', `token ${KEY}`);
  git(code, 'tag', '-a', 'v1', 'clean', '-m', `tag ${KEY}`);
  const r = backup();
  for (const url of [pics, w.cfg.mainRemote, remote(w, 'shop-code.git')]) assert.ok(!everything(url).includes(KEY), url);
  assert.ok(!saved(w).some(f => /wide|sk-ant/.test(f)));
  assert.match(git(pics, 'ls-tree', '-r', '--name-only', 'main'), /good\.png/);
  assert.equal(git(remote(w, 'shop-code.git'), 'show', 'clean:app.js'), 'one', 'a clean branch still goes');
  assert.match(r.unread.join(), /bundle\.zip/); assert.match(r.unread.join(), /log\.gz/);
  assert.ok(!JSON.stringify(r).includes(KEY), 'the report does not repeat it');
});

test('5: what belongs to a room that stays home does not leave in items, memory or notes', t => {
  const w = world(undefined, t); w.config(c => { c.keepHome = ['secretco']; });
  put(w.house, 'staff/librarian/private-names.txt', '# names\nAcme Holdings\n');
  put(w.house, 'rooms/secretco/charter.md', 'x\n');
  put(w.house, 'rules/notes.md', 'Call Acme Holdings on Friday\n');
  put(w.house, 'rules/other.md', 'secretco owes a reply\n');
  put(w.root, 'bots/assistant/MEMORY.md', 'The secretco launch is in May\n');
  put(w.root, 'bots/assistant/SOUL.md', 'I coordinate.\n');
  w.item({ owner: { name: 'assistant' }, title: 'Moved here', events: [{ id: 'e2', kind: 'assigned', data: { from: { name: 'secretco' }, to: { name: 'assistant' } }, at: 0 }] });
  w.item({ owner: { name: 'assistant' }, title: 'Invoice Acme Holdings', assignee: { kind: 'owner' } });
  w.item({ owner: { name: 'assistant' }, title: 'Water the plants' });
  const r = backup(); assert.deepEqual(r.problems, []);
  assert.doesNotMatch(git(w.cfg.mainRemote, 'log', '-p', 'backup', '--', '.', ':!staff/librarian/private-names.txt'), /secretco|Acme/i);
  const all = everything(w.cfg.mainRemote);
  assert.match(all, /Water the plants/); assert.match(all, /I coordinate/);
  assert.ok(r.held.length >= 4);
});
