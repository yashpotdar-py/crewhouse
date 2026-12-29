// Really uses the Recycle Bin of this computer, with small files made here. They stay in the bin.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { bin } from '../bin.mjs';
const T = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bin test ')));
const put = (f, t = 'x') => { const p = path.join(T, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
test.after(() => fs.rmSync(T, { recursive: true, force: true }));
test('a folder with an awkward name goes to the bin and is found there', () => { const f = path.dirname(put("it's [old] & \$home ü/a/b.txt")); const out = bin(path.dirname(f)); assert.match(out, /^In the Recycle Bin: .*\(1 file, 1 KB\)/); assert.ok(!fs.existsSync(path.dirname(f))); });
test('what cannot go is left alone and said plainly', () => {
  assert.match(bin('relative'), /^NO/); assert.match(bin(path.join(T, 'nothing')), /^NO there is nothing/);
  const real = path.dirname(put('real/a.txt')); fs.symlinkSync(real, path.join(T, 'link'), 'junction'); assert.match(bin(path.join(T, 'link')), /^NO this is a link/); assert.ok(fs.existsSync(path.join(real, 'a.txt')));
  const long = path.join(T, 'long'); fs.mkdirSync(path.join(long, 'n'.repeat(120), 'm'.repeat(120)), { recursive: true }); assert.match(bin(long), /^NO it holds paths too long/); assert.ok(fs.existsSync(long));
});
