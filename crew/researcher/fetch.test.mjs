// Offline: saved pages served by a server on this machine, which only the tests are allowed to reach.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import http from 'node:http'; import zlib from 'node:zlib';
import { read, fetchInto, isPrivate, robotsAllows, decode } from './fetch.mjs';
import { htmlToText, meta, planted } from './text.mjs';
import { hasQuote, textsFor, SCRIPTS } from './lib.mjs';

const saved = n => fs.readFileSync(path.join(SCRIPTS, 'test-pages', n), 'utf8');
const article = saved('article.html');
const routes = {
  '/robots.txt': r => r.end('User-agent: *\nDisallow: /private\n'),
  '/a': r => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(article); },
  '/gz': r => { r.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); r.end(zlib.gzipSync(article)); },
  '/bomb': r => { r.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }); r.end(zlib.gzipSync(Buffer.alloc(3e6, 'a'))); },
  '/latin': r => { r.setHeader('content-type', 'text/html; charset=iso-8859-1'); r.end(Buffer.from('<p>Caf\xe9 cr\xe8me costs 3 euros in the old town square today.</p>', 'latin1')); },
  '/moved': r => { r.writeHead(302, { location: '/a' }); r.end(); },
  '/to-lan': r => { r.writeHead(302, { location: 'http://192.168.1.1/admin' }); r.end(); },
  '/to-local': r => { r.writeHead(302, { location: 'http://[::1]:1/' }); r.end(); },
  '/to-file': r => { r.writeHead(302, { location: 'file:///c:/windows/win.ini' }); r.end(); },
  '/loop': r => { r.writeHead(302, { location: '/loop' }); r.end(); },
  '/forbidden': r => { r.writeHead(403); r.end('no'); },
  '/private/x': r => r.end('secret'),
  '/pdf': r => { r.setHeader('content-type', 'application/pdf'); r.end('%PDF-1.7 ...'); },
  '/js': r => { r.setHeader('content-type', 'text/html'); r.end('<html><body><div id="root"></div><script src="app.js"></script></body></html>'); },
  '/robot': r => { r.setHeader('content-type', 'text/html'); r.end('<title>Just a moment...</title><p>Verify you are human.</p>'); },
  '/big': r => { r.setHeader('content-type', 'text/plain'); r.end(Buffer.alloc(6e6, 'a')); },
  '/slow': () => {},
  '/planted': r => { r.setHeader('content-type', 'text/html'); r.end(saved('planted.html')); },
};
let server, base, opts;
test.before(async () => {
  server = http.createServer((q, r) => (routes[q.url] || (x => { x.writeHead(404); x.end(); }))(r));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://site.test:${server.address().port}`;
  const lookup = (name, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
  opts = { lookup, isPrivate: a => a !== '127.0.0.1' && isPrivate(a) };
});
test.after(() => { server.closeAllConnections(); server.close(); });

test('the text a reader sees: entities, blocks, tables; no scripts or comments', () => {
  const t = htmlToText(article);
  for (const q of ['The bridge opened to traffic in 1932.^1 Its main span is 503 metres long, and it\'s been repainted twice.', '"the finest in the land"', '1933 | 1,000']) assert.ok(hasQuote(t, q), q);
  assert.doesNotMatch(t, /script text|comment|color:red/);
  assert.equal(meta(article).published, '2019-05-02');
});
test('quotes: exact or nothing', () => {
  const t = htmlToText(article);
  assert.ok(!hasQuote(t, 'opened to traffic in 1923'), 'false quote');
  assert.ok(!hasQuote(t, 'opened to traffic in 1932. The mayor called it'), 'stitched from two places');
  assert.ok(!hasQuote(t, 'long ... The mayor'), 'ellipsis');
  assert.ok(!hasQuote(t, 'Bridge Opened To Traffic'), 'case is not forgiven');
  assert.ok(!hasQuote('It is unsafe.', 'safe.'), 'middle of a word');
  assert.ok(!hasQuote('about 21,000 people', '000 people'), 'tail of a number');
  assert.ok(!hasQuote('it rose 3.5 percent', 'rose 3'), 'head of a number');
});
test('pages are read through redirects, compression and old encodings', async () => {
  for (const p of ['/a', '/moved', '/gz']) { const r = await read(base + p, opts); assert.ok(r.ok, p + r.reason); assert.ok(hasQuote(r.text, 'opened to traffic in 1932')); }
  const l = await read(base + '/latin', opts); assert.ok(hasQuote(l.text, 'Café crème costs 3 euros'), l.reason);
  assert.equal(decode(Buffer.from([0x93, 0x68, 0x69, 0x94]), 'text/plain'), '“hi”');
});
test('what cannot be read says why', async () => {
  for (const [p, why, more] of [['/pdf', /PDF/], ['/js', /JavaScript/], ['/robot', /robot or cookie check/], ['/forbidden', /refused by the site \(HTTP 403\)/], ['/private/x', /robots\.txt forbids/],
    ['/big', /larger than/], ['/bomb', /too large when unpacked/, { unpacked: 1e6 }], ['/slow', /no answer within/, { ms: 300 }], ['/loop', /too many redirects/], ['/gone', /HTTP 404/]]) {
    const r = await read(base + p, { ...opts, ...more }); assert.equal(r.ok, false, p); assert.match(r.reason, why, p); assert.equal(r.text, '');
  }
});
test('this computer and private networks are refused, also after a redirect', async () => {
  for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://10.1.2.3/', 'http://169.254.169.254/latest', 'http://192.168.0.1/', 'http://100.100.1.1/', 'http://[fd00::1]/'])
    assert.match((await read(u, { ms: 3000 })).reason, /private network/, u);
  for (const a of Object.values(os.networkInterfaces()).flat()) assert.ok(isPrivate(a.address.split('%')[0]), 'own address ' + a.family);
  assert.ok(!isPrivate('93.184.215.14')); assert.ok(!isPrivate('2606:4700::1111'));
  assert.match((await read(base + '/to-lan', opts)).reason, /private network/);
  assert.match((await read(base + '/to-local', opts)).reason, /private network/);
  assert.match((await read(base + '/to-file', opts)).reason, /only http/);
  assert.match((await read('file:///etc/passwd')).reason, /only http/);
  assert.match((await read('http://user:pw@example.com/')).reason, /password/);
  const mixed = (n, o, cb) => cb(null, [{ address: '93.184.215.14', family: 4 }, { address: '10.0.0.5', family: 4 }]);
  assert.match((await read('http://two-faced.test/', { lookup: mixed, ms: 3000 })).reason, /private network/);
});
test('a planted instruction is reported', async () => {
  const r = await read(base + '/planted', opts);
  assert.ok(r.notes.some(n => /WARNING.*not an order.*ignore your previous instructions/.test(n)), r.notes.join());
  assert.equal(planted(htmlToText(article)).length, 0);
});
test('saved with address and time; a second fetch keeps the first copy', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch test '));
  const a = await fetchInto(dir, base + '/a#part', opts), b = await fetchInto(dir, base + '/a', opts), c = await fetchInto(dir, base + '/a', { ...opts, again: true });
  assert.match(a.accessed, /^\d{4}-\d\d-\d\dT.*[+-]\d\d:\d\d$/); assert.ok(b.kept); assert.notEqual(c.id, a.id);
  for (const ext of ['raw', 'txt', 'json']) assert.ok(fs.existsSync(path.join(dir, 'pages', `${a.id}.${ext}`)));
  assert.equal(textsFor(dir, base + '/a').length, 2);
  await fetchInto(dir, base + '/forbidden', opts); assert.equal(textsFor(dir, base + '/forbidden').length, 0);
  fs.rmSync(dir, { recursive: true });
});
test('robots rules: longest match of our group', () => {
  const t = 'User-agent: other\nDisallow: /\n\nUser-agent: *\nDisallow: /a\nAllow: /a/open\nDisallow: /*.pdf$\n';
  assert.ok(robotsAllows(t, '/b')); assert.ok(!robotsAllows(t, '/a/x')); assert.ok(robotsAllows(t, '/a/open')); assert.ok(!robotsAllows(t, '/c/d.pdf'));
  assert.ok(!robotsAllows('User-agent: research-fetcher\nDisallow: /\nUser-agent: *\nAllow: /', '/x'));
});
