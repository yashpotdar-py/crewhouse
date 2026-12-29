import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, put, git, bare } from './pretend/world.mjs';
const node = (f, ...a) => { const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), f), ...a], { encoding: 'utf8', env: process.env }); return { code: r.status, out: r.stdout + r.stderr }; };
const read = (d, f) => { try { return fs.readFileSync(path.join(d, f), 'utf8'); } catch { return null; } };

test('everything lost: one command brings back the shared part and every room, each in its place', t => {
  const w = world(undefined, t), y = new Date().getFullYear(); bare(path.join(w.remotes, `pictures-${y}.git`)); bare(path.join(w.remotes, 'shop-code.git'));
  const all = { 'rules/law.md': 'law\n', 'rooms/shop/notes.md': 'shop\n', 'rooms/shop/pic.png': 'PNGDATA', 'rooms/garden/plan.md': 'garden\n', 'outside.png': 'PNGOUT' };
  for (const [f, x] of Object.entries(all)) put(w.house, f, x);
  for (const b of ['assistant', 'shop']) put(w.root, `bots/${b}/MEMORY.md`, `${b} remembers\n`);
  const code = path.join(w.house, 'rooms/shop/code'); put(code, 'app.js', 'one\n'); git(code, 'init', '-q', '-b', 'main'); git(code, 'add', '.'); git(code, 'commit', '-qm', 'one'); put(code, 'app.js', 'two, not committed\n');
  const b = node('backup.mjs'); assert.equal(b.code, 0, b.out);
  const to = path.join(w.root, 'back'), r = node('restore.mjs', 'everything', to); assert.equal(r.code, 0, r.out); assert.match(r.out, /garden/); assert.match(r.out, /shop/);
  for (const [f, x] of Object.entries(all)) assert.equal(read(to, f), x, f);
  assert.equal(read(to, 'rooms/shop/code/app.js'), 'two, not committed\n');
  // A bot without a room of its own is not forgotten.
  const found = fs.readdirSync(to, { recursive: true }).filter(f => /MEMORY\.md$/.test(f)).map(f => read(to, f)).sort(); assert.deepEqual(found, ['assistant remembers\n', 'shop remembers\n']);
  // The shared part alone says what it leaves out.
  const part = node('restore.mjs', 'house', path.join(w.root, 'part')); assert.match(part.out, /not included: assistant, garden, shop/i);
  // One part that fails is named, the rest still comes back.
  fs.renameSync(path.join(w.remotes, `pictures-${y}.git`), path.join(w.remotes, 'away'));
  const half = path.join(w.root, 'half'), h = node('restore.mjs', 'everything', half); assert.equal(h.code, 1); assert.match(h.out, /shop[\s\S]*pictures of/); assert.equal(read(half, 'rooms/garden/plan.md'), 'garden\n');
});
