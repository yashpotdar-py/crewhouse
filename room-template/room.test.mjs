import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'room test '))), root = path.join(base, 'house'), home = path.join(base, 'home'), bots = path.join(home, '.orca', 'bots');
process.env.HOUSE_ROOT = root; process.env.HOUSE_HOME = home;
for (const d of ['gates', 'room-template', 'rules', 'crew', 'staff', 'running']) fs.cpSync(path.join(repo, d), path.join(root, d), { recursive: true, filter: p => path.basename(p) !== '.claude' });
fs.copyFileSync(path.join(repo, 'running/pretend/theme.json'), path.join(root, 'running/theme.json')); // the same names whatever the house is called
fs.mkdirSync(bots, { recursive: true });
const calls = []; let down = false; globalThis.pretend = (n, a) => { calls.push(a.join(' ')); if (down) throw new Error('Orca is not running'); return '{"ok":true,"result":{}}'; };
const R = await import('./room.mjs'), seal = (...a) => spawnSync(process.execPath, [path.join(root, 'gates/seal.mjs'), ...a, '--root', root, '--bots', bots], { encoding: 'utf8' });
after(() => { seal('off'); fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); });

test('a room is founded once, with a good name only, and is ready at once', () => {
  assert.match(R.list(), /No rooms yet/); for (const [n, k, w] of [['Website', 'build', 'x'], ['a', 'build', 'x'], ['assistant', 'build', 'x'], ['research', 'build', 'x'], ['report-3', 'build', 'x'], ['web-', 'build', 'x'], ['web', 'shop', 'x'], ['web', 'build', ''], ['../x', 'build', 'x'], ['web', 'build', 'two\nlines']]) assert.throws(() => R.found(n, k, w), undefined, n);
  const out = R.found('lighthouse', 'build', 'The "keepers" log $(calc) `x`'); assert.match(out, /^lighthouse is ready\.[\s\S]*running\/bot\.mjs" ticket lighthouse /); assert.ok(!/\$\(|`x`|offer|Create bot/.test(out)); assert.ok(calls.some(c => /worktree set .*Lighthouse/.test(c)));
  const charter = path.join(root, 'rooms/lighthouse/charter.md'); fs.appendFileSync(charter, 'kept'); R.found('lighthouse', 'build', 'other'); assert.match(fs.readFileSync(charter, 'utf8'), /keepers[\s\S]*kept/); assert.match(R.list(), /\(ready, works in the terminal/); assert.ok(!/^Lead: /m.test(fs.readFileSync(charter, 'utf8')), 'this theme names no leads');
});
test('dress: what did not work the first time is set up later; twice changes nothing', () => {
  assert.deepEqual(R.dress(), []); down = true; const out = R.found('harbour', 'writing', 'Harbour notices'); assert.match(out, /not its workspace yet[\s\S]*tried again by itself/); assert.ok(!/is ready\. Give/.test(out));
  assert.throws(() => R.dress(), /Orca/); down = false; assert.deepEqual(R.dress(), ['harbour']); assert.deepEqual(R.dress(), []);
  fs.mkdirSync(path.join(root, 'rooms/old'), { recursive: true }); fs.writeFileSync(path.join(root, 'rooms/old/charter.md'), 'For: Old\n'); assert.deepEqual(R.dress(), ['old'], 'a room brought back from the backup has no lock yet'); assert.equal(seal('status').status, 1, 'the open seal stays open');
});
test('under the closed seal: a new room is set up and sealed too', () => {
  assert.equal(seal('on').status, 0); assert.match(R.found('orchard', 'build', 'Apples'), /is ready/); const st = seal('status'); assert.equal(st.status, 0, st.stdout + st.stderr);
  assert.throws(() => fs.writeFileSync(path.join(root, 'rooms/orchard/.claude/settings.json'), '{}')); fs.writeFileSync(path.join(root, 'rooms/orchard/tickets/x.md'), 'x');
});
test('a theme may give each lead a name: the first that is free, on its charter, its page and its workspace', () => {
  assert.equal(seal('off').status, 0); const f = path.join(root, 'running/theme.json'), t = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...t, leads: ['Alder', 'Bryony'], words: { ...t.words, lead: 'warden' } }));
  R.found('bell-tower', 'build', 'Bells'); R.found('clock', 'build', 'Time'); R.found('sundial', 'build', 'Sun'); const c = n => fs.readFileSync(path.join(root, 'rooms', n, 'charter.md'), 'utf8');
  assert.match(c('bell-tower'), /^Lead: Alder$/m); assert.match(c('clock'), /^Lead: Bryony$/m); assert.doesNotMatch(c('sundial'), /^Lead: /m); assert.ok(calls.some(x => /--display-name Alder · Bell tower/.test(x)));
  assert.match(fs.readFileSync(path.join(root, 'rooms/bell-tower/.claude/output-styles/lead.md'), 'utf8'), /# Alder, warden of bell-tower/);
});
