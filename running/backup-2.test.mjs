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

test('a key in committed code stays blocked until history is dealt with', t => {
  const w = world(undefined, t); const { code } = room(w); pictures(w);
  put(code, 'secret.js', `const a = '${KEY}';\n`); git(code, 'add', 'secret.js'); git(code, 'commit', '-q', '-m', 'oops');
  const r = backup(); assert.equal(r.keys, true);
  assert.equal(git(path.join(w.remotes, 'shop-code.git'), 'for-each-ref', 'refs/heads/main'), '');
});

test('a refused push, no network, a missing repository: each is reported, the rest still goes', t => {
  const w = world(undefined, t); room(w); pictures(w);
  git(w.cfg.mainRemote, 'config', 'receive.maxInputSize', '1');
  let r = backup(); assert.equal(r.ok, false); assert.match(r.problems.join(), /notes and the pictures: the push was refused or failed/);
  assert.ok(git(path.join(w.remotes, 'shop-code.git'), 'for-each-ref'));
  git(w.cfg.mainRemote, 'config', '--unset', 'receive.maxInputSize');
  fs.rmSync(path.join(w.remotes, 'shop-code.git'), { recursive: true, force: true });
  r = backup(); assert.match(r.problems.join(), /shop's code/); assert.ok(git(w.cfg.mainRemote, 'rev-parse', 'backup'));
  w.config(c => { c.mainRemote = 'ssh://nobody.invalid/x.git'; });
  process.env.GIT_SSH_COMMAND = 'false';
  try { r = backup(); } finally { delete process.env.GIT_SSH_COMMAND; }
  assert.equal(r.ok, false);
});

test('a GitHub repository that is not private gets nothing', t => {
  const w = world(undefined, t); put(w.house, 'rooms/shop/a.md', 'a\n');
  w.set(d => { d.visibility = 'PUBLIC'; }); w.config(c => { c.mainRemote = 'git@github.com:me/house.git'; });
  assert.match(backup().problems.join(), /me\/house is not private/);
});

test('a missing repository of the owner is made, private; one of somebody else never', t => {
  const w = world(undefined, t); put(w.house, 'rooms/shop/a.md', 'a\n'); w.config(c => { c.owner = 'me'; c.mainRemote = 'git@github.com:me/house.git'; });
  // Public here, so that the run ends before it would reach the network.
  w.set(d => { d.visibility = 'PUBLIC'; d.missing = ['me/house', 'other/house']; });
  assert.match(backup().problems.join(), /me\/house is not private/); assert.deepEqual(w.get().made, [['me/house', '--private']]);
  w.set(d => { d.missing = ['me/house', 'other/house']; d.made = []; d.createFails = true; }); assert.match(backup().problems.join(), /could not be made/);
  w.config(c => { c.mainRemote = 'git@github.com:other/house.git'; }); assert.match(backup().problems.join(), /other\/house does not exist/); assert.deepEqual(w.get().made, []);
  w.set(d => { d.ghDown = true; }); assert.match(backup().problems.join(), /GitHub did not answer/);
});

test('a room marked as not allowed out stays out, everywhere', t => {
  const w = world(undefined, t); room(w, 'client'); put(w.house, 'rooms/client/stays-home', ''); put(w.house, 'rooms/open/a.md', 'a\n');
  const r = backup(); assert.deepEqual(r.home, ['client']); assert.equal(r.ok, true);
  assert.ok(!remoteFiles(w.cfg.mainRemote, 'backup').some(f => f.startsWith('rooms/client')));
  assert.equal(git(path.join(w.remotes, 'client-code.git'), 'for-each-ref'), '');
  assert.ok(!fs.existsSync(path.join(w.remotes, 'pictures-2026.git')));
});

test('a short gap in the connection is waited out; anything else is reported at once', async () => {
  const { patient } = await import('./backup.mjs'); let n = 0;
  const fail = (text, times) => () => { n++; if (n <= times) throw Object.assign(new Error('Command failed'), { stderr: text }); return 'sent'; };
  assert.equal(patient(fail('ssh: Could not resolve hostname github.com: Name or service not known\nfatal: Could not read from remote repository.', 2), [1, 1, 1]), 'sent'); assert.equal(n, 3);
  n = 0; assert.throws(() => patient(fail('ssh: connect to host github.com port 22: Connection timed out', 9), [1, 1, 1])); assert.equal(n, 4);
  for (const text of ['GraphQL: Could not resolve to a Repository with the name', '! [rejected] main -> main (fetch first)', 'fatal: Could not read from remote repository.', 'Permission denied (publickey).']) { n = 0; assert.throws(() => patient(fail(text, 9), [1])); assert.equal(n, 1, text); }
});
