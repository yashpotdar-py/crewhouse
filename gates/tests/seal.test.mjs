// Only ever on throwaway folders: every call names its own --root and --bots.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sys = n => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', n);
const T = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'seal test ')));
const root = path.join(T, 'house'), home = path.join(T, 'home'), bots = path.join(home, '.orca', 'bots'), bot = path.join(bots, 'harbour');
const sid = /S-1-[\d-]+/.exec(execFileSync(sys('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }))[0];
// Whatever happened, take the deny entries off and throw the folder away.
test.after(() => { spawnSync(sys('icacls.exe'), [T, '/remove:d', `*${sid}`, '/t', '/c', '/q']); fs.rmSync(T, { recursive: true, force: true }); });

for (const d of ['gates', 'room-template']) fs.cpSync(path.join(repo, d), path.join(root, d), { recursive: true, filter: f => !f.includes('tests') });
const put = (f, t = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); return f; };
const law = put(path.join(root, 'rules', 'law.md'), 'the law'); put(path.join(root, 'rules', 'formats', 'a.md')); put(path.join(root, 'crew', 'engineer.md')); put(path.join(root, 'rooms', 'harbour', 'note.md'));
const filled = fs.readFileSync(path.join(repo, 'room-template', 'bot-settings.json'), 'utf8').replaceAll('{{house}}', root.replace(/\\/g, '/')).replaceAll('{{home}}', home.replace(/\\/g, '/')).replaceAll('{{node}}', process.execPath.replace(/\\/g, '/'));
const settings = put(path.join(bot, '.claude', 'settings.json'), filled);
const soul = put(path.join(bot, 'SOUL.md'), 'old'); put(path.join(bots, 'no-settings', 'SOUL.md'));

const node = (script, ...a) => spawnSync(process.execPath, [script, ...a], { encoding: 'utf8', env: { ...process.env, USERPROFILE: home, HOUSE_HOME: '', HOUSE_ROOT: '' } });
const seal = (...a) => node(path.join(repo, 'gates', 'seal.mjs'), ...a, '--root', root, '--bots', bots);
const acl = () => { const f = path.join(os.tmpdir(), `seal-acl-${process.pid}`); execFileSync(sys('icacls.exe'), [T, '/save', f, '/t', '/c', '/q']); const t = fs.readFileSync(f, 'utf16le'); fs.rmSync(f); return t; };
const shown = () => execFileSync(sys('icacls.exe'), [T, '/t', '/c'], { encoding: 'utf8' });
const refused = f => assert.throws(f, e => ['EPERM', 'EACCES'].includes(e.code), String(f));

const before = acl(), beforeShown = shown();

test('status of an open tree says so and exits 1', () => {
  const r = seal('status'); assert.equal(r.status, 1, r.stdout + r.stderr); assert.equal(r.stdout.match(/^OPEN/gm).length, 9, r.stdout); assert.doesNotMatch(r.stdout, /no-settings/);
});

test('on seals, twice is safe, and nothing sealed can be changed', () => {
  for (let i = 0; i < 2; i++) { const r = seal('on'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.stdout.match(/^sealed/gm).length, 9, r.stdout); }
  assert.equal(seal('status').status, 0);
  for (const f of [law, path.join(root, 'gates', 'lock.mjs'), path.join(root, 'crew', 'engineer.md'), path.join(root, 'rules', 'formats', 'a.md'), settings]) {
    refused(() => fs.writeFileSync(f, 'y')); refused(() => fs.appendFileSync(f, 'y')); refused(() => fs.truncateSync(f, 0)); refused(() => fs.rmSync(f)); refused(() => fs.renameSync(f, `${f}.old`));
    refused(() => fs.renameSync(put(path.join(T, 'spare')), f)); refused(() => fs.copyFileSync(soul, f));
    assert.notEqual(fs.readFileSync(f, 'utf8'), 'y');
  }
  for (const d of ['gates', 'rules', 'crew', 'room-template']) { refused(() => fs.renameSync(path.join(root, d), path.join(root, `${d}.old`))); refused(() => fs.writeFileSync(path.join(root, d, 'new'), 'x')); }
  assert.throws(() => fs.rmSync(path.join(root, 'gates'), { recursive: true, force: true })); assert.ok(fs.existsSync(path.join(root, 'gates', 'lock.mjs')));
  refused(() => fs.renameSync(path.join(bot, '.claude'), path.join(bot, '.claude.old')));
});

test('a bot folder cannot be renamed, and the folder above the house is left alone', () => {
  refused(() => fs.renameSync(bot, `${bot}.old`));
});

test('while sealed, git says to unseal before a rebase', () => {
  const git = (...a) => spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8', env: { ...process.env, USERPROFILE: home } });
  git('init', '-q', '-b', 'main'); git('config', 'core.hooksPath', 'gates/hooks'); git('config', 'core.autocrlf', 'false');
  put(path.join(root, 'f'), '1'); git('add', 'f'); git('commit', '-qm', '1', '--no-verify'); git('checkout', '-qb', 'side'); put(path.join(root, 'g'), '1'); git('add', 'g'); git('commit', '-qm', '2', '--no-verify');
  git('checkout', '-q', 'main'); put(path.join(root, 'h'), '1'); git('add', 'h'); git('commit', '-qm', '3', '--no-verify'); git('checkout', '-q', 'side');
  const r = git('rebase', 'main'); assert.notEqual(r.status, 0, r.stdout); assert.match(r.stderr, /seal(\.mjs)? off first/);
  assert.equal(seal('off').status, 0); const ok = git('rebase', 'main'); assert.equal(ok.status, 0, ok.stderr); assert.equal(seal('on').status, 0);
});

test('on says so, and exits 1, when a bot has a settings.local.json', () => {
  const local = put(path.join(bot, '.claude', 'settings.local.json'), '{}');
  const r = seal('on'); fs.rmSync(local); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout + r.stderr, /settings\.local\.json/);
  assert.equal(seal('status').status, 0, 'the rest is sealed all the same');
});

test('the help says what git cannot be stopped from', () => {
  const r = spawnSync(process.execPath, [path.join(repo, 'gates', 'seal.mjs'), '--help'], { encoding: 'utf8' }); assert.equal(r.status, 0); assert.match(r.stdout, /checkout, merge/);
});

test('while sealed, Orca can still do its own work, and scripts still run', () => {
  const tmp = put(path.join(bot, 'SOUL.md.tmp'), 'new'); fs.renameSync(tmp, soul); assert.equal(fs.readFileSync(soul, 'utf8'), 'new');
  fs.writeFileSync(path.join(bot, 'MEMORY.md'), 'm'); fs.renameSync(put(path.join(bot, 'm.tmp'), 'n'), path.join(bot, 'MEMORY.md'));
  const other = put(path.join(bot, '.claude', 'other.json')); fs.renameSync(put(path.join(bot, '.claude', 'o.tmp'), '2'), other); fs.rmSync(other);
  put(path.join(root, 'rooms', 'harbour', 'new.md')); put(path.join(root, '.installed.json.tmp'), '{}'); fs.renameSync(path.join(root, '.installed.json.tmp'), path.join(root, '.installed.json'));
  assert.equal(fs.readFileSync(law, 'utf8'), 'the law');
  assert.equal(node(path.join(root, 'gates', 'journal.mjs'), 'show', 'harbour-1').status, 0);
});

test('another house and the bots of others are left alone, sealed or open', () => {
  const theirs = path.join(bots, 'theirs', '.claude', 'settings.json'), plain = path.join(bots, 'plain', '.claude', 'settings.json'); put(theirs, filled.replaceAll(root.replace(/\\/g, '/'), 'C:/another/house')); put(plain, '{}');
  const deny = f => execFileSync(sys('icacls.exe'), [f], { encoding: 'utf8' }).includes('(DENY)'); execFileSync(sys('icacls.exe'), [theirs, '/deny', `*${sid}:(WD)`]);
  const s = seal('on'); assert.equal(s.status, 0); assert.doesNotMatch(s.stdout, /theirs|plain/); assert.equal(deny(plain), false); assert.equal(seal('off').status, 0); assert.equal(deny(theirs), true, 'the entry of the other house is still there');
  execFileSync(sys('icacls.exe'), [theirs, '/remove:d', `*${sid}`]); for (const n of ['theirs', 'plain']) fs.rmSync(path.join(bots, n), { recursive: true }); assert.equal(seal('on').status, 0);
});

test('the final check passes only with the seal closed', () => {
  const dir = path.join(root, 'rooms', 'harbour', 'tickets', 'harbour-1');
  put(path.join(dir, 'ticket.md'), '---\nticket: harbour-1\ntitle: t\nstage: check\nsize: small\nkind: own\nfor: me\nfrom: chat\nround: 1\n---\n## Wanted\nx\n## Done means\n- [x] 1. y | proof: proof/a.txt\n');
  put(path.join(dir, 'steps.md')); put(path.join(dir, 'verdict.md'), 'VERDICT: PASS\n'); put(path.join(dir, 'proof', 'a.txt'));
  const finalCheck = () => node(path.join(root, 'gates', 'final-check.mjs'), dir);
  const ok = finalCheck(); assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(seal('off').status, 0);
  const open = finalCheck(); assert.equal(open.status, 1); assert.match(open.stdout, /seal is open/);
  assert.equal(seal('on').status, 0);
});

test('install says to unseal first', () => {
  const env = { ...process.env, HOUSE_ROOT: root, HOUSE_HOME: home };
  const install = (...a) => spawnSync(process.execPath, [path.join(repo, 'gates', 'install.mjs'), ...a], { encoding: 'utf8', env });
  assert.equal(seal('off').status, 0);
  fs.rmSync(settings); const first = install('--bot', 'harbour'); assert.match(first.stdout, /put /, first.stdout + first.stderr);
  assert.equal(seal('on').status, 0);
  fs.rmSync(path.join(T, 'spare'), { force: true });
  for (const a of [['--undo']]) { const r = install(...a); assert.equal(r.status, 1, r.stdout); assert.match(r.stderr, /unseal first/i); assert.ok(fs.existsSync(settings)); }
});

test('off puts the permissions back exactly, twice is safe', () => {
  for (let i = 0; i < 2; i++) { const r = seal('off'); assert.equal(r.status, 0, r.stdout + r.stderr); }
  assert.equal(seal('status').status, 1);
  // Compare the folders that were there before the first seal.
  const map = t => { const l = t.split(/\r?\n/), m = new Map(); for (let i = 0; i + 1 < l.length; i += 2) m.set(l[i], l[i + 1]); return m; };
  const was = map(before), now = map(acl());
  for (const [name, v] of was) if (now.has(name)) assert.equal(now.get(name), v, name);
  assert.doesNotMatch(shown(), /\(DENY\)|\(N\)/); assert.doesNotMatch(beforeShown, /\(DENY\)/);
});

test('a deny entry that was there before is left alone', () => {
  const crew = path.join(root, 'crew');
  execFileSync(sys('icacls.exe'), [crew, '/deny', `*${sid}:(WO)`]);
  const r = seal('on'); assert.equal(r.status, 1); assert.match(r.stderr, /already has a deny entry/);
  assert.match(seal('off').stdout, /LEFT .*crew/);
  execFileSync(sys('icacls.exe'), [crew, '/remove:d', `*${sid}`]);
});

test('wrong use changes nothing', () => {
  for (const a of [[], ['lock'], ['on', '--root'], ['on', '--x', 'y']]) assert.equal(spawnSync(process.execPath, [path.join(repo, 'gates', 'seal.mjs'), ...a], { encoding: 'utf8' }).status, 2, a.join(' '));
});
