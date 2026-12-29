import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, put, git, bare } from './pretend/world.mjs';
import { backup } from './backup.mjs';
import { restore } from './restore.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 1, 2, 255]);
// Put together here so that this file holds nothing the key check would stop.
const KEY = ['sk', 'ant', 'api03', 'A'.repeat(30)].join('-');

function room(w, name = 'shop') {
  const r = path.join(w.house, 'rooms', name), code = path.join(r, 'code');
  put(r, 'charter.md', 'The shop.\r\nTwo lines, Windows ends.\r\n');
  put(r, 'tickets/shop-1/ticket.md', '---\nticket: shop-1\n---\n'); put(r, 'research/name with spaces.txt', 'found\n');
  put(r, 'tickets/shop-1/result/screen.png', PNG);
  fs.utimesSync(path.join(r, 'tickets/shop-1/result/screen.png'), new Date('2026-03-04T10:00:00'), new Date('2026-03-04T10:00:00'));
  put(code, 'app.js', 'one\n'); put(code, 'old.txt', 'goes\n'); put(code, '.gitignore', 'node_modules/\n');
  git(code, 'init', '-q', '-b', 'main'); git(code, 'add', '-A'); git(code, 'commit', '-q', '-m', 'first');
  put(code, '.git/info/exclude', '.work/\n');
  git(code, 'worktree', 'add', '-q', '-b', 'ticket/shop-2', path.join(code, '.work', 'shop-2'));
  put(code, '.work/shop-2/half.js', 'not committed yet\n');
  put(code, 'app.js', 'two, not committed\r\n'); fs.rmSync(path.join(code, 'old.txt'));
  put(code, 'node_modules/big.js', 'rebuilt');
  bare(path.join(w.remotes, `${name}-code.git`));
  return { r, code };
}
function all(dir, rel = '') {
  const out = {};
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const f = rel ? `${rel}/${e.name}` : e.name;
    if (e.name === '.git' || e.name === 'node_modules') continue;
    if (e.isDirectory()) Object.assign(out, all(dir, f)); else out[f] = fs.readFileSync(path.join(dir, f)).toString('base64');
  }
  return out;
}
const remoteFiles = (url, ref) => git(url, 'ls-tree', '-r', '--name-only', ref).split('\n');
const pictures = w => bare(path.join(w.remotes, 'pictures-2026.git'));

test('rewritten history is kept beside the old, never forced over it', t => {
  const w = world(undefined, t); const { code } = room(w); pictures(w); backup();
  const remote = path.join(w.remotes, 'shop-code.git'), old = git(remote, 'rev-parse', 'main');
  git(code, 'commit', '-q', '--amend', '-m', 'first, reworded');
  assert.equal(backup().ok, true);
  assert.equal(git(remote, 'rev-parse', 'main'), old); assert.match(git(remote, 'for-each-ref'), /refs\/heads\/rewritten\/main-/);
});

test('Orca items and bot memory go into the backup only, survive Orca forgetting them, and come back', t => {
  const w = world(undefined, t); put(w.house, 'rooms/shop/a.md', 'a\n');
  const bots = process.env.RUNNING_BOTS;
  put(bots, 'shop/SOUL.md', 'I run the shop.\r\n'); put(bots, 'shop/memory/likes.md', 'blue\n'); put(bots, 'shop/.claude/settings.json', '{}'); put(bots, 'client/MEMORY.md', 'private client');
  put(w.house, 'rooms/client/stays-home', '');
  w.item({ title: 'Price list', description: 'All prices', doneMeans: '1. Every price is there', version: 1 });
  w.item({ title: 'Client thing', owner: { name: 'client' } });
  assert.deepEqual(backup().problems, []);
  let files = remoteFiles(w.cfg.mainRemote, 'backup');
  assert.deepEqual(files.filter(f => f.startsWith('orca-export/')), ['orca-export/bots/shop/SOUL.md', 'orca-export/bots/shop/memory/likes.md', 'orca-export/items/shop/1-u1-v1.md']);
  assert.ok(!fs.existsSync(path.join(w.house, 'orca-export')));
  const text = git(w.cfg.mainRemote, 'show', 'backup:orca-export/items/shop/1-u1-v1.md');
  for (const s of ['Price list', 'All prices', 'Every price is there', 'said on item 1', 'State: planned']) assert.ok(text.includes(s), s);
  // The bot and its items are removed from Orca: the last copy stays.
  w.set(d => { d.items = []; }); fs.rmSync(path.join(bots, 'shop'), { recursive: true });
  assert.equal(backup().ok, true);
  assert.equal(remoteFiles(w.cfg.mainRemote, 'backup').filter(f => f.startsWith('orca-export/')).length, 3);
  w.set(d => { d.orcaDown = true; });
  assert.match(backup().problems.join(), /tickets in Orca could not be read/);
  assert.equal(remoteFiles(w.cfg.mainRemote, 'backup').filter(f => f.startsWith('orca-export/')).length, 3);
  const to = path.join(w.root, 'back'); const got = restore('shop', to);
  assert.deepEqual(got.wrong, []); assert.equal(got.orca, 3);
  assert.equal(fs.readFileSync(path.join(to, '_from-orca/bot-memory/SOUL.md'), 'utf8'), 'I run the shop.\r\n');
  put(bots, 'shop/MEMORY.md', `key ${KEY}\n`); assert.match(backup().held.map(h => h.file).join(), /bots\/shop\/MEMORY\.md/, 'the key check covers memory');
});

test('the restore command says identical in plain words', t => {
  const w = world(undefined, t); put(w.house, 'rooms/shop/a.md', 'a\n'); backup();
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./restore.mjs', import.meta.url)), 'shop', path.join(w.root, 'r')], { encoding: 'utf8' });
  assert.match(out, /Identical to the backup: 1 files/);
});
