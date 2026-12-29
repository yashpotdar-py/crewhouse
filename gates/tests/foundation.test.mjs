import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { check } from '../check-format.mjs';
const gates = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const root = path.dirname(gates);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'house-')); const put = (d, f, t) => { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
const example = k => fs.readFileSync(path.join(root, 'rules/formats', k + '.md'), 'utf8').replace(/\r\n/g, '\n').split('## Example')[1].match(/```\n([\s\S]*?)```/)[1];
const names = { ticket: 'ticket.md', lesson: 'stalled-ticket-after-crash.md', journal: 'x.jsonl', role: 'reviewer.md' };
const good = Object.fromEntries(Object.keys(names).map(k => [k, example(k)]));
const probs = (k, t, f = names[k]) => { const d = tmp(); try { return check(k, put(d, f, t)); } finally { fs.rmSync(d, { recursive: true }); } };

for (const k of Object.keys(names)) test(`${k}: the example in the format page is good, with Windows line ends and a byte mark too`, () => { assert.deepEqual(probs(k, good[k]), []); assert.deepEqual(probs(k, good[k].replace(/\n/g, '\r\n')), []); if (k !== 'journal') assert.deepEqual(probs(k, '\uFEFF' + good[k]), []); });
const wrong = [
  ['ticket', t => t.replace('size: normal', 'size: huge')], ['ticket', t => t.replace(/^- .*$/gm, '')], ['ticket', t => t.replace(' | proof: proof/empty.txt', '')], ['ticket', t => t.replace('proof/empty.txt', '../../other/x.txt')], ['ticket', t => t.replace('proof/empty.txt', 'C:/x.txt')], ['ticket', t => t.replace('- [ ] 2.', '- [ ] 3.')], ['ticket', t => t.replace('- [ ]', '- []')], ['ticket', t => t.replace('## Wanted\n', '')], ['ticket', t => t.replace(/Visitors.*\n/, '')],
  ['lesson', t => t.replace('status: active', 'status: replaced')], ['lesson', t => t.replace('2027-06-24', '2027-02-31')], ['lesson', t => t.replace(/\*\*Proof:\*\*.*/, '**Proof:**')], ['lesson', t => t.replace(/^id: .*/m, 'id: other')],
  ['journal', t => t.replace('nudged', 'poked')], ['journal', t => t.replace('+05:30', '')], ['journal', t => t + 'not json\n'], ['journal', t => t + 'null\n'], ['journal', t => t.replace('In progress', 'x'.repeat(201))],
  ['role', t => t.replace('## What you never do\n', '')], ['role', t => t.replace('reviewer', 'other')], ['role', t => t + ' word'.repeat(700)], ['role', t => t.replace(/A fresh pair.*\n/, '')] ];
wrong.forEach(([k, f], i) => test(`${k}: mistake ${i + 1} is caught`, () => { assert.notEqual(f(good[k]), good[k]); assert.ok(probs(k, f(good[k])).length); }));

test('ticket: checks may be missing until the plan is made, never after', () => { const bare = good.ticket.replace(/^- \[.*$/gm, ''); for (const [st, ok] of [['plan', 1], ['ready', 1], ['work', 0], ['served', 0]]) assert.equal(probs('ticket', bare.replace('stage: check', `stage: ${st}`)).length === 0, !!ok, st); });

const install = (d, ...a) => spawnSync(process.execPath, [path.join(gates, 'install.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, HOUSE_ROOT: path.join(d, 'r'), HOUSE_HOME: path.join(d, 'h') } });
test('installer: put, same, update, status, undo', () => { const d = tmp(); const m = put(d, 'r/crew/reviewer.md', good.role); const to = path.join(d, 'h/.claude/agents/reviewer.md');
  assert.equal(install(d).status, 0); assert.equal(fs.readFileSync(to, 'utf8'), good.role); assert.match(install(d).stdout, /same/);
  fs.writeFileSync(m, good.role.replace('A fresh', 'A very fresh')); assert.match(install(d, '--status').stdout, /old/); assert.equal(install(d).status, 0); assert.match(fs.readFileSync(to, 'utf8'), /very fresh/);
  assert.equal(install(d, '--status').status, 0); assert.equal(install(d, '--undo').status, 0); assert.ok(!fs.existsSync(to)); fs.rmSync(d, { recursive: true }); });
test('installer: leaves files it did not write, or that were changed by hand', () => { const d = tmp(); put(d, 'r/crew/reviewer.md', good.role); const to = put(d, 'h/.claude/agents/reviewer.md', 'mine');
  assert.equal(install(d).status, 1); assert.equal(fs.readFileSync(to, 'utf8'), 'mine'); install(d, '--undo'); assert.equal(fs.readFileSync(to, 'utf8'), 'mine');
  fs.rmSync(to); install(d); fs.appendFileSync(to, 'edited'); assert.equal(install(d).status, 1); assert.equal(install(d, '--undo').status, 1); assert.match(fs.readFileSync(to, 'utf8'), /edited/); fs.rmSync(d, { recursive: true }); });
test('installer: refuses a bad role, an unknown bot, a strange bot name', () => { const d = tmp(); put(d, 'r/crew/bad.md', 'x'); assert.equal(install(d).status, 1); assert.ok(!fs.existsSync(path.join(d, 'h/.claude/agents/bad.md')));
  put(d, 'r/room-template/bot-settings.json', '{}'); assert.match(install(d, '--bot', 'nobody').stdout, /no Orca bot/); assert.equal(install(d, '--bot', '../x').status, 2); assert.equal(install(d, '--bot').status, 2);
  fs.rmSync(path.join(d, 'r/crew/bad.md')); fs.mkdirSync(path.join(d, 'h/.orca/bots/harbour'), { recursive: true }); assert.match(install(d, '--bot', 'harbour').stdout, /has no page/); fs.rmSync(path.join(d, 'h/.orca/bots/harbour/.claude'), { recursive: true, force: true }); put(d, 'r/staff/harbour/SOUL.md', 'x'); assert.equal(install(d, '--bot', 'harbour').status, 0); assert.ok(fs.existsSync(path.join(d, 'h/.orca/bots/harbour/.claude/settings.json'))); fs.rmSync(d, { recursive: true }); });

// Fake keys are glued together here so this file does not set off the check itself.
const fakes = { anthropic: 'sk-' + 'ant-' + 'a1B2'.repeat(8), github: 'gh' + 'p_' + 'aB3d'.repeat(9), aws: 'AK' + 'IA' + 'ABCD1234EFGH5678', pem: '-----BEGIN ' + 'PRIVATE KEY-----', password: 'pass' + 'word = "correct-horse-battery"', link: 'postgres' + '://me:' + 'longsecret@host/db' };
const repo = () => { const d = tmp(); const g = (...a) => spawnSync('git', ['-C', d, ...a], { encoding: 'utf8' }); g('init', '-q'); g('config', 'user.name', 't'); g('config', 'user.email', 't@example.com'); return { d, g }; };
const keys = (d, a = [], env = {}) => spawnSync(process.execPath, [path.join(gates, 'key-check.mjs'), ...a], { cwd: d, encoding: 'utf8', env: { ...process.env, ...env } });
test('key check: finds each kind, never prints it, passes clean text', () => { const { d, g } = repo(); put(d, 'ok.md', 'The password is never written here. token: <yours>\nsecret = process.env.SECRET_VALUE_NAME\n'); g('add', '.'); assert.equal(keys(d).status, 0, keys(d).stdout);
  for (const [n, v] of Object.entries(fakes)) { put(d, 'note.txt', `hello\n${v}\n`); g('add', '.'); const r = keys(d); assert.equal(r.status, 1, n); assert.match(r.stdout, /note\.txt:2/); assert.ok(!(r.stdout + r.stderr).includes(v), n + ' was printed'); } fs.rmSync(d, { recursive: true }); });
test('key check: knows the real values on this computer, whatever their shape', () => { const { d, g } = repo(); const v = 'plainlookingvalue0099'; put(d, 'a.txt', `x ${v} y`); g('add', '.'); assert.equal(keys(d).status, 0); const r = keys(d, [], { SOME_API_KEY: v }); assert.equal(r.status, 1); assert.ok(!r.stdout.includes(v)); fs.rmSync(d, { recursive: true }); });
test('key check: key files are stopped by name', () => { const { d, g } = repo(); put(d, 'x/server.key', 'abc'); g('add', '-f', '.'); assert.equal(keys(d).status, 1); fs.rmSync(d, { recursive: true }); });
test('push: a key that was added and then deleted is still caught, and outside Git it refuses', () => { const { d, g } = repo(); const bare = tmp(); spawnSync('git', ['init', '-q', '--bare', bare]); fs.cpSync(gates, path.join(d, 'gates'), { recursive: true });
  put(d, 'a.txt', 'clean'); g('add', '.'); g('commit', '-qm', '1'); g('config', 'core.hooksPath', 'gates/hooks'); g('remote', 'add', 'o', bare); assert.equal(g('push', '-q', 'o', 'HEAD:main').status, 0);
  put(d, 'a b.txt', fakes.github); g('add', '.'); assert.notEqual(g('commit', '-qm', '2').status, 0, 'commit should be stopped'); g('commit', '-qm', '2', '--no-verify'); g('rm', '-q', 'a b.txt'); g('commit', '-qm', '3');
  assert.equal(keys(d).status, 0); const r = g('push', 'o', 'HEAD:main'); assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /SEALED/); assert.equal(spawnSync('git', ['--git-dir', bare, 'rev-list', '--count', 'main'], { encoding: 'utf8' }).stdout.trim(), '1');
  const e = tmp(); assert.equal(keys(e).status, 1); for (const x of [d, bare, e]) fs.rmSync(x, { recursive: true, force: true }); });

// A false alarm holds back honest work, so ordinary code must pass. The pieces are joined here so that this file passes the check itself.
test('key check: code that only names a password passes, a real one does not', async () => {
  const { SHAPES } = await import('../key-check.mjs'); const hit = t => SHAPES.some(([, re]) => re.test(t));
  const P = 'pass' + 'word', S = 'sec' + 'ret', T = 'access_' + 'token', K = 'api_' + 'key';
  for (const t of [`const ${P} = event.target.value;`, `${S}: clientSecret`, `${S}: clientSecret,`, `const ${P} = await readPassword(user);`, `${T} = session.tokens[current];`, `if (${P} === confirmPassword) {`, `this.${P} = this.form.passwordField;`, `postgres://user:${P}@localhost/db`, `${K}: config.serviceKey }`])
    assert.equal(hit(t), false, t);
  for (const t of [`${P}: correcthorsebattery`, `${P} = "correct` + `HorseBattery"`, `${P}: correct` + `Horse7Battery`, `${S}=abcdefABCDEF` + `ghijkl`, `${P.toUpperCase()}=Correct` + `HorseBattery`, `${K}: a8f3` + `k2m9q7x1z5`, `"${S}": "qwertyuiop` + `asdf"`, `postgres://app:tr0ub4` + `dor3@db.example.com/x`, `${P} = 'event.target` + `.value'`])
    assert.equal(hit(t), true, t);
});
test('key check: a key in a file name, a commit or tag message, or UTF-16 text is found and not printed', () => {
  const { d, g } = repo(); const k = fakes.github; put(d, 'a.txt', 'clean'); g('add', '.'); g('commit', '-qm', 'one'); const from = g('rev-parse', 'HEAD').stdout.trim();
  const caught = (r, re, n) => { assert.equal(r.status, 1, n); assert.match(r.stdout, re, n); assert.ok(!(r.stdout + r.stderr).includes(k), n + ' was printed'); };
  put(d, `shot-${k}.png`, 'x'); g('add', '.'); caught(keys(d), /file name/, 'name'); g('reset', '-q', '--hard');
  fs.writeFileSync(path.join(d, 'w.txt'), Buffer.from('\ufeffkey ' + k, 'utf16le')); g('add', '.'); caught(keys(d), /w\.txt/, 'utf-16'); g('reset', '-q', '--hard');
  g('commit', '-q', '--allow-empty', '-m', 'use ' + k); caught(keys(d, ['--range', `${from}..HEAD`]), /message/, 'commit message');
  g('reset', '-q', '--hard', from); g('commit', '-q', '--allow-empty', '-m', 'two'); assert.equal(keys(d, ['--range', `${from}..HEAD`]).status, 0);
  g('tag', '-a', 'v1', '-m', 'made with ' + k); caught(keys(d, ['--range', `${from}..v1`]), /message/, 'tag message'); fs.rmSync(d, { recursive: true, force: true });
});
