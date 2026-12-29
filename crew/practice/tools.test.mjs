import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import zlib from 'node:zlib';
import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const crew = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'crew tools ')));
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));
const run = (script, ...a) => new Promise(done => { const p = spawn(process.execPath, [path.join(crew, script), ...a]); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', status => done({ status, out })); });
const room = name => { const r = path.join(base, 'rooms', name), t = path.join(r, 'tickets', `${name}-1`); fs.mkdirSync(t, { recursive: true }); fs.writeFileSync(path.join(t, 'ticket.md'), 'x'); return { r, t, code: path.join(r, 'code'), copy: path.join(r, 'code', '.work', `${name}-1`) }; };
const git = (d, ...a) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8' }).trim();

test('workspace: new room, then the same copy again with unfinished work kept', async () => {
  const x = room('harbour'); const a = await run('workspace.mjs', x.t); assert.equal(a.status, 0, a.out); assert.match(a.out, /^NEW/);
  assert.equal(git(x.copy, 'branch', '--show-current'), 'ticket/harbour-1'); assert.equal(git(x.code, 'status', '--short'), '');
  fs.writeFileSync(path.join(x.copy, 'half.txt'), 'half'); const b = await run('workspace.mjs', x.t);
  assert.equal(b.status, 0, b.out); assert.match(b.out, /^FOUND[\s\S]*half\.txt/); assert.equal(fs.readFileSync(path.join(x.copy, 'half.txt'), 'utf8'), 'half');
  assert.equal(fs.readFileSync(path.join(x.code, '.git', 'info', 'exclude'), 'utf8').match(/^\.work\/$/gm).length, 1);
});
test('workspace: a copy that was deleted comes back with its commits', async () => {
  const x = room('orchard'); await run('workspace.mjs', x.t); fs.writeFileSync(path.join(x.copy, 'a.txt'), 'a'); git(x.copy, 'add', '.'); git(x.copy, 'commit', '-qm', 'one');
  fs.rmSync(x.copy, { recursive: true, force: true }); const r = await run('workspace.mjs', x.t); assert.equal(r.status, 0, r.out); assert.ok(fs.existsSync(path.join(x.copy, 'a.txt')));
});
test('workspace: files without history, and a folder that is not a ticket, are left alone', async () => {
  const x = room('quarry'); fs.mkdirSync(x.code); fs.writeFileSync(path.join(x.code, 'old.txt'), 'old');
  const r = await run('workspace.mjs', x.t); assert.equal(r.status, 1); assert.match(r.out, /no Git history/); assert.deepEqual(fs.readdirSync(x.code), ['old.txt']);
  assert.equal((await run('workspace.mjs', x.r)).status, 1); assert.equal((await run('workspace.mjs')).status, 1);
});
test('look: phone and desktop pictures, from a file and from localhost', async () => {
  const x = room('mill'); fs.mkdirSync(path.join(x.t, 'result')); const page = path.join(x.t, 'result', 'a page.html'); fs.writeFileSync(page, '<h1>Your next dose is at 8</h1>');
  const server = http.createServer((q, s) => s.end('<h1>local</h1>')); await new Promise(d => server.listen(0, '127.0.0.1', d));
  try {
    const shots = [[page, 'phone.png', 'phone', 500], [page, 'desk.png', 'desktop', 1366], [`http://127.0.0.1:${server.address().port}/?a=1&b=2`, 'local.png', 'desktop', 1366]];
    await Promise.all(shots.map(async ([p, name, size, width]) => { const out = path.join(x.t, 'proof', name), r = await run('look.mjs', p, out, size); assert.equal(r.status, 0, r.out); const b = fs.readFileSync(out); assert.equal(b.toString('latin1', 1, 4), 'PNG'); assert.equal(b.readUInt32BE(16), width); assert.ok(b.length > 1500); }));
  } finally { server.close(); }
});
test('look: refuses the internet, other files, and pictures outside a ticket', async () => {
  const x = room('cellar'), y = room('tower'), pic = path.join(x.t, 'p.png'), other = path.join(y.t, 'b.html'); fs.writeFileSync(other, 'x'); fs.writeFileSync(path.join(x.t, 'a.html'), 'x');
  const bad = [['https://example.com', pic], ['http://localhost.example.com', pic], ['http://localhost@example.com', pic], ['file:///C:/Windows/win.ini', pic], [other, pic], [path.join(x.t, 'ticket.md'), pic], [path.join(x.t, 'a.html'), path.join(base, 'p.png')], [path.join(x.t, 'a.html'), path.join(x.t, '..', '..', 'p.png')]];
  for (const a of bad) { const r = await run('look.mjs', ...a); assert.equal(r.status, 1, a.join(' ')); assert.match(r.out, /STOP/); }
});
test('look: a set clock, taps and typing change the picture, and what is missing is shown, never skipped', async () => {
  const x = room('deep'), page = path.join(x.t, 'a.html'); fs.writeFileSync(path.join(x.t, 'side.css'), 'body{background:#0a0}');
  // The page paints a colour for each thing that worked, so that the pictures can be told apart by their pixels.
  fs.writeFileSync(page, `<!doctype html><html><head><link rel="stylesheet" href="side.css"></head><body><label>Name <input id="n"></label><button onclick="document.body.style.background='#00f'">Save it</button><script>if(new Date().getHours()===17&&new Date().getMinutes()===40)document.body.style.background='#ff0';n.oninput=()=>{if(n.value==='Asha')document.body.style.background='#f0f'}</script></body></html>`);
  const colour = async (...steps) => { const out = path.join(x.t, 'proof', `${Math.random()}.png`), r = await run('look.mjs', page, out, 'desktop', ...steps); assert.equal(r.status, 0, r.out); return pixel(fs.readFileSync(out)); };
  const [plain, at, tap, type, missing] = await Promise.all([colour(), colour('at=17:40'), colour('tap=Save it'), colour('type=Name: Asha'), colour('tap=Nothing here')]);
  assert.deepEqual([plain, at, tap, type], ['0,170,0', '255,255,0', '0,0,255', '255,0,255']); assert.equal(missing, '204,0,0');
  for (const bad of [['at=25:00'], ['tap='], ['type=Name'], ['zoom=2']]) assert.equal((await run('look.mjs', page, path.join(x.t, 'p.png'), 'phone', ...bad)).status, 1, bad[0]);
  assert.equal((await run('look.mjs', 'http://localhost:1/', path.join(x.t, 'p.png'), 'phone', 'at=17:40')).status, 1);
  assert.deepEqual(fs.readdirSync(x.t).filter(f => f.endsWith('.html')), ['a.html']);
});
// The colour at the right end of the third row of a PNG: enough to know what the page painted there.
function pixel(b) {
  let at = 8, w, ch, data = []; while (at < b.length) { const n = b.readUInt32BE(at), kind = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + n); if (kind === 'IHDR') { w = d.readUInt32BE(0); ch = d[9] === 6 ? 4 : 3; } if (kind === 'IDAT') data.push(d); at += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(data)), row = w * ch; let up = Buffer.alloc(row);
  for (let y = 0; y < 3; y++) { const f = raw[y * (row + 1)], line = Buffer.from(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)));
    for (let i = 0; i < row; i++) { const a = i < ch ? 0 : line[i - ch], u = up[i], c = i < ch ? 0 : up[i - ch], p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); line[i] = line[i] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f] & 255; } up = line; }
  return [...up.subarray(row - 2 * ch, row - 2 * ch + 3)].join(',');
}
test('film: a sheet in order, a hitch and a jump are said, what is missing is said', async () => {
  const x = room('film'); fs.mkdirSync(path.join(x.t, 'result')); const page = path.join(x.t, 'result', 'p.html'), out = path.join(x.t, 'walk', 'film.png');
  fs.writeFileSync(page, `<!doctype html><body style="margin:0"><button onclick="const t = performance.now(); while (performance.now() - t < 300); document.body.style.background='#0a0'; setTimeout(() => { late.style.height = '200px'; }, 560)">Ring</button><div id="late"></div><p id="below" style="font-size:90px;margin:0">below below below below below below below below</p><div style="height:3000px"></div><script>addEventListener('scroll', () => { if (scrollY > 300) undefinedThing(); })</script>`);
  const [a, b, c] = await Promise.all([run('film.mjs', page, out, 'desktop', 'tap=Ring', 'scroll=600', 'tap=Nowhere', 'frames=6'), run('film.mjs', page, path.join(x.t, 'walk', 'phone.png'), 'phone', 'tap=Ring', 'close=1', 'frames=6', 'reduced'), run('film.mjs', 'https://example.com', out)]);
  assert.equal(a.status, 0, a.out); assert.match(a.out, /1\. tap Ring: .*longest wait (2[5-9]|3\d|4\d)\d ms, \d hitch/); assert.match(a.out, /NOT FOUND: tap Nowhere/); assert.match(a.out, /Jumped by itself:[\s\S]*below/); assert.match(a.out, /Errors in the page:[\s\S]*undefinedThing/);
  assert.equal(fs.readFileSync(out).toString('latin1', 1, 4), 'PNG'); assert.equal(b.status, 0, b.out); assert.ok(fs.existsSync(path.join(x.t, 'walk', 'phone.png'))); assert.equal(c.status, 1); assert.match(c.out, /STOP: only pages on this computer/);
  for (const bad of [['scroll=far'], ['drag=1>2'], ['close=3', 'wait=10'], ['spin=3']]) assert.equal((await run('film.mjs', page, out, 'desktop', ...bad)).status, 1, bad[0]);
});
test('look: a page with 3D gives a picture too, also when the 3D sits in a script beside it', async () => {
  const x = room('ferry'); fs.mkdirSync(path.join(x.t, 'result')); const page = path.join(x.t, 'result', 'p.html'), out = path.join(x.t, 'proof', 'a.png');
  fs.writeFileSync(path.join(x.t, 'result', 'd.js'), "const g = c.getContext('webgl'); const f = t => { g.clearColor(0, 0.6, 0, 1); g.clear(g.COLOR_BUFFER_BIT); requestAnimationFrame(f); }; f();"); fs.writeFileSync(page, '<!doctype html><body style="margin:0"><canvas id="c" style="width:100vw;height:100vh;display:block"></canvas><script src="d.js"></script>');
  const r = await run('look.mjs', page, out, 'desktop'); assert.equal(r.status, 0, r.out); assert.match(r.out, /PICTURE/); const b = fs.readFileSync(out); assert.equal(b.readUInt32BE(16), 1366); assert.equal(pixel(b), '0,153,0');
  assert.equal((await run('look.mjs', page, out, 'desktop', 'at=17:40')).status, 1);
});
