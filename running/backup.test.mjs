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

test('a room restored into an empty folder is identical, file by file', t => {
  const w = world(undefined, t); const { r } = room(w); pictures(w);
  const r1 = backup(); assert.deepEqual(r1.problems, []);
  const to = path.join(w.root, 'back here');
  const got = restore('shop', to);
  assert.deepEqual(got.wrong, []); assert.equal(got.code, true);
  assert.deepEqual(all(to), all(r));
  assert.equal(git(path.join(to, 'code'), 'log', '-1', '--format=%s'), 'first');
  assert.equal(git(path.join(to, 'code', '.work', 'shop-2'), 'rev-parse', '--abbrev-ref', 'HEAD'), 'ticket/shop-2');
  assert.throws(() => restore('shop', to), /must be empty/);
});

test('pictures go to the year\'s own repository by month, never into the main history; the work repositories are not touched', t => {
  const w = world(undefined, t); const { code } = room(w); const pics = pictures(w);
  git(w.house, 'init', '-q', '-b', 'main'); git(w.house, 'add', '.gitignore'); git(w.house, 'commit', '-q', '-m', 'start');
  const before = [git(w.house, 'log', '--format=%H'), git(w.house, 'status', '--porcelain'), git(code, 'status', '--porcelain'), git(code, 'for-each-ref')];
  assert.equal(backup().ok, true);
  assert.deepEqual([git(w.house, 'log', '--format=%H'), git(w.house, 'status', '--porcelain'), git(code, 'status', '--porcelain'), git(code, 'for-each-ref')], before);
  const main = remoteFiles(w.cfg.mainRemote, 'backup');
  assert.ok(main.includes('rooms/shop/charter.md') && main.includes('rules/law.md'));
  assert.ok(!main.some(f => f.endsWith('.png') || f.includes('/code/')));
  assert.deepEqual(remoteFiles(pics, 'main'), ['03/rooms/shop/tickets/shop-1/result/screen.png']);
  const head = git(w.cfg.mainRemote, 'rev-parse', 'backup');
  assert.equal(backup().ok, true); assert.equal(git(w.cfg.mainRemote, 'rev-parse', 'backup'), head, 'nothing changed, nothing added');
});

test('a key in a file holds that file back, without printing it, and it goes once the key is gone', t => {
  const w = world(undefined, t); put(w.house, 'rooms/shop/notes.md', 'fine\n');
  assert.equal(backup().ok, true);
  put(w.house, 'rooms/shop/oops.md', `token ${KEY}\n`); put(w.house, 'rooms/shop/notes.md', 'newer\n');
  const r = backup();
  assert.deepEqual(r.problems, []); assert.match(r.held[0].file, /oops\.md/); assert.ok(!JSON.stringify(r).includes(KEY));
  assert.ok(!remoteFiles(w.cfg.mainRemote, 'backup').includes('rooms/shop/oops.md'));
  assert.equal(git(w.cfg.mainRemote, 'show', 'backup:rooms/shop/notes.md'), 'newer');
  put(w.house, 'rooms/shop/oops.md', 'clean\n');
  assert.deepEqual(backup().held, []); assert.ok(remoteFiles(w.cfg.mainRemote, 'backup').includes('rooms/shop/oops.md'));
});
