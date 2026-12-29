// One test for each fault the fresh review found (2026-12-25).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import crypto from 'node:crypto';
import { lesson } from './practice/setup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), house = path.join(here, '..'), script = path.join(here, 'librarian.mjs');
const made = []; test.after(() => made.forEach(d => fs.rmSync(d, { recursive: true, force: true })));
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'repair ')); made.push(d); return d; };
const WEB = 'https://example.org/a (read 2026-12-25)';
function room() {
  const r = temp(); fs.mkdirSync(path.join(r, 'library', 'inbox'), { recursive: true });
  const f = (...p) => path.join(r, 'library', ...p);
  const put = (rel, t) => { const p = f(rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  const offer = (id, rule, proof = WEB, more) => put(`inbox/${id}.md`, lesson(id, rule, proof, more));
  const run = (...a) => { const x = spawnSync(process.execPath, [script, ...a], { env: { ...process.env, HOUSE_ROOT: r, LOCALAPPDATA: path.join(r, 'local') }, encoding: 'utf8' }); return { code: x.status, out: x.stdout + x.stderr }; };
  const read = rel => fs.readFileSync(f(rel), 'utf8');
  const names = d => fs.existsSync(f(d)) ? fs.readdirSync(f(d)).sort() : [];
  const shared = () => names('rejected').map(n => n + '\n' + read(`rejected/${n}`)).join('\n');
  const priv = () => { const d = path.join(r, 'local', 'crewhouse', 'private-lessons'); return fs.existsSync(d) ? fs.readdirSync(d).map(n => fs.readFileSync(path.join(d, n), 'utf8')).join('\n') : ''; };
  return { r, f, put, offer, run, read, names, shared, priv };
}
const why = ['--why', 'Practice reason'];
const ok = (id, rule, proof) => lesson(id, rule, proof || WEB, { status: 'active' });

test('1: offered again after its proof appeared, an offer is judged, not deleted', () => {
  const t = room(); t.offer('late-proof', 'Clear the port before a restart.', 'proof/late.txt'); const same = t.read('inbox/late-proof.md');
  t.run('intake');
  assert.deepEqual(t.names('inbox'), []);
  fs.mkdirSync(path.join(t.r, 'proof'), { recursive: true }); fs.writeFileSync(path.join(t.r, 'proof', 'late.txt'), 'x');
  t.put('inbox/late-proof.md', same);
  const out = t.run('intake').out;
  assert.deepEqual(t.names('inbox'), ['late-proof.md'], out);
  assert.match(out, /WAITING: late-proof/);
});

test('1: an interrupted run is finished, and says so; nothing else removes a repeat', () => {
  const t = room(); t.offer('some-lesson', 'Clear the port before a restart.'); const text = t.read('inbox/some-lesson.md');
  t.run('reject', 'some-lesson', ...why);
  const to = t.names('rejected')[0], h = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  t.put('inbox/some-lesson.md', text);
  t.put('.doing.json', JSON.stringify({ name: 'some-lesson.md', hash: h, to: `rejected/${to}` })); // as a stopped run leaves it
  const out = t.run('index').out;
  assert.deepEqual(t.names('inbox'), []); assert.match(out, /FINISHED.*some-lesson/);
  t.put('inbox/some-lesson.md', text); t.run('index');
  assert.deepEqual(t.names('inbox'), ['some-lesson.md'], 'with no interrupted run it stays');
  t.run('reject', 'some-lesson', ...why); t.put('inbox/some-lesson.md', text); t.run('reject', 'some-lesson', ...why);
  assert.equal(t.names('rejected').length, 3, 'every rejection keeps its own record');
});

test('2: the name of a retired lesson is never used again', () => {
  const t = room(); t.put('lessons/old-name.md', ok('old-name', 'Restart the server after a change.'));
  t.run('retire', 'old-name', '--why', 'Proved wrong');
  const record = t.read('lessons/old-name.md');
  for (const more of [{}, { kind: 'fact' }]) {
    t.offer('old-name', 'Something entirely different about fonts.', WEB, more);
    const acc = t.run('accept', 'old-name', ...why); assert.equal(acc.code, 1, acc.out);
    assert.match(t.run('intake').out, /REFUSED old-name.*taken/);
  }
  assert.equal(t.read('lessons/old-name.md'), record);
  assert.deepEqual(t.names('facts'), []);
  assert.match(t.read('index.md'), /old-name withdrawn: Proved wrong/);
});

test('3: a hand-edited lesson never leaves the index quietly', () => {
  const t = room(), line = id => `- [${id}](lessons/${id}.md)`;
  const ids = ['blank-above', 'capital-status', 'wide-chars', 'spaced-rule', 'no-applies', 'no-head', 'renamed'];
  ids.forEach(id => t.put(`lessons/${id}.md`, ok(id, `Lesson ${id}.`)));
  t.run('index');
  const edit = (id, fn) => t.put(`lessons/${id}.md`, fn(t.read(`lessons/${id}.md`)));
  edit('blank-above', s => '\n\n' + s); edit('capital-status', s => s.replace('status: active', 'status: Active'));
  edit('wide-chars', s => Buffer.from('\ufeff' + s, 'utf16le')); edit('spaced-rule', s => s.replace(/^---$/gm, '--- '));
  edit('no-applies', s => s.replace(/^applies-when.*\n/m, '')); edit('no-head', () => 'rewritten by hand\n');
  fs.renameSync(t.f('lessons', 'renamed.md'), t.f('lessons', 'renamed.txt'));
  for (const cmd of ['index', 'waiting', 'intake']) {
    const x = t.run(cmd);
    assert.equal(x.code, 0, `${cmd}: ${x.out}`);
    for (const id of ['no-applies', 'no-head', 'renamed']) assert.match(x.out, new RegExp(`BROKEN.*${id}`), cmd);
    assert.doesNotMatch(x.out, /BROKEN.*(blank-above|capital-status|wide-chars|spaced-rule)/, cmd);
    for (const id of ids) assert.ok(t.read('index.md').includes(line(id)), `${cmd} lost ${id}`);
  }
});

test('4: waiting sees everything in the inbox, and a crash wakes him', () => {
  for (const [rel, body] of [['inbox/X.MD', 'x'], ['inbox/x.txt', 'x'], ['inbox/folder/y.md', 'x']]) {
    const t = room(); t.put(rel, body);
    assert.equal(t.run('waiting').code, 0, rel);
    const out = t.run('intake').out;
    assert.deepEqual(t.names('inbox'), [], out); assert.match(out, /REFUSED/);
    assert.ok(t.names('rejected').length === 1, 'kept on record');
    assert.equal(t.run('waiting').code, 1, 'dealt with');
  }
  const t = room(); fs.rmSync(t.f('inbox'), { recursive: true }); fs.writeFileSync(t.f('inbox'), 'not a folder');
  const x = t.run('waiting'); assert.equal(x.code, 0, x.out); assert.match(x.out, /ERROR/);
  // Even when the gates it leans on will not load.
  const c = temp(); fs.mkdirSync(path.join(c, 'library-tools')); fs.copyFileSync(script, path.join(c, 'library-tools', 'librarian.mjs'));
  assert.equal(spawnSync(process.execPath, [path.join(c, 'library-tools', 'librarian.mjs'), 'waiting']).status, 0);
});

test('5: a private rejection leaves no detail in the repository', () => {
  const t = room(); t.offer('meera-reminder', 'Meera Iyer wants reminders at night.');
  assert.equal(t.run('reject', 'meera-reminder', '--private', '--why', 'Names Meera Iyer').code, 0);
  assert.equal(t.names('rejected').length, 1);
  assert.doesNotMatch(t.shared(), /meera|iyer|reminder/i);
  assert.match(t.priv(), /Meera Iyer wants reminders/); assert.match(t.priv(), /Names Meera Iyer/);
});

// In two pieces, so that this file passes the backup's key check itself.
const LONG = 'correct' + 'horsebattery';
test('6: only what is certain is refused; what looks private is shown to the librarian with the words', () => {
  const t = room(); fs.mkdirSync(path.join(t.r, 'staff', 'librarian'), { recursive: true }); fs.writeFileSync(path.join(t.r, 'staff', 'librarian', 'private-names.txt'), 'Zed Traders\n');
  fs.mkdirSync(path.join(t.r, 'rooms', 'blue-shop'), { recursive: true });
  const refused = { 'real-key': 'Set ' + 'ghp_' + 'a'.repeat(36) + ' first.', client: 'Zed Traders wants blue.', room: 'In blue-shop press save twice.' };
  const shown = {
    phone: ['Ring +91 98765 43210 when a build fails.', '+91 98765 43210'], big: ['The counter wraps at 7000000000 rows.', '7000000000'],
    address: ['Post the drive to 42 Baker Street soon.', '42 Baker Street'], panel: ['Log in first, password for the panel: Sunshine', 'password for the panel: Sunshine'],
    door: ['The door PIN is 4821 at the office.', 'PIN is 4821'], ports: ['Filter by name, not by PIN; ports above 1024 are free.', 'PIN; ports above 1024'],
    noreply: ['Commit as 1234+bot@users.noreply.github.com on forks.', '1234+bot@users.noreply.github.com'], path: ['Never hard-code C:\\Users\\ravi\\tools in a script.', 'C:\\Users\\ravi'],
    health: ['Ravi has diabetes, so book mornings.', 'diabetes'], person: ['Mrs Kapoor prefers printed reports.', 'Mrs Kapoor'], field: ['Pass it as secret: clientSecret in the call.', 'secret: clientSecret'],
    pass: [`Log in with pass${''}word: ${LONG} on the box.`, LONG],
  };
  for (const [id, l] of Object.entries(refused)) t.offer(id, l);
  for (const [id, [l]] of Object.entries(shown)) t.offer(id, l);
  const out = t.run('intake').out;
  assert.deepEqual(t.names('inbox').map(n => n.slice(0, -3)), Object.keys(shown).sort(), out);
  for (const [id, [, words]] of Object.entries(shown)) assert.ok(out.split('WAITING: ' + id)[1].split('===== WAITING')[0].split('\n').some(l => l.startsWith('LOOK CLOSELY') && l.includes(words)), id + ' ' + out);
  assert.equal((out.match(/^REFUSED .*: \S/gm) || []).length, 3, 'every refusal shows its reason');
  // What the backup's own key check would stop can never be written where the backup reads.
  const acc = t.run('accept', 'pass', ...why); assert.equal(acc.code, 1); assert.match(acc.out, /backup/);
  t.run('reject', 'pass', ...why);
  assert.ok(!t.shared().includes(LONG)); assert.ok(t.priv().includes(LONG));
  // Code that only names a secret is no key, so the librarian may let it in.
  assert.equal(t.run('accept', 'field', ...why).code, 0);
});

test('7: leftovers of a stopped write are cleaned up', () => {
  const t = room(); const left = ['index.md.lb-123.tmp', 'lessons/a-lesson.md.lb-9.tmp', 'rejected/b.md.lb-77.tmp'];
  left.forEach(p => t.put(p, 'half'));
  assert.equal(t.run('waiting').code, 1, 'a leftover is not work');
  t.run('index');
  assert.deepEqual(left.filter(p => fs.existsSync(t.f(p))), []);
});

const soul = n => fs.readFileSync(path.join(house, 'staff', n, 'lead.md'), 'utf8');

test('8: a full question written as the research desk is told passes the final check', () => {
  const s = soul('research');
  assert.match(s, /- \[ \] 1\. Says yes or no, and why \| proof: proof\/check-1\.txt/); // the rest of the road is the script's, see crew/practice/ticket-6.test.mjs
  const root = temp(), dir = path.join(root, 'rooms', 'research', 'tickets', 'research-4');
  const put = (p, x) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), x); };
  put('ticket.md', '---\nticket: research-4\ntitle: Is it safe\nstage: check\nsize: small\nkind: own\nfor: the user\nfrom: chat\nround: 1\n---\n## Wanted\nAn answer.\n## Done means\n- [x] 1. Says yes or no, and why | proof: proof/check-1.txt\n');
  put('steps.md', 'step\n'); put('proof/check-1.txt', 'seen\n'); put('verdict.md', 'VERDICT: PASS\n');
  const x = spawnSync(process.execPath, [path.join(house, 'gates', 'final-check.mjs'), dir], { env: { ...process.env, HOUSE_ROOT: root, HOUSE_HOME: root }, encoding: 'utf8' });
  assert.match(x.stdout, /^PASSED/, x.stdout + x.stderr);
});

test('9 to 12: what the research desk is told, and both pages no longer than before', () => {
  const s = soul('research');
  assert.match(s, /begin with "not found"/i); assert.match(s, /do not fill the gap/); assert.match(s, /`ask <ticket folder>/); assert.doesNotMatch(s, /orca bot/);
  assert.match(s, /food safety, health, law (and|or) money are always/i);
  assert.match(s, /only for health, law (and|or) money/i);
  assert.match(s, /out of date.{0,80}offer the corrected/is);
  assert.match(s, /never a path on the laptop/i); assert.match(s, /the full report is on the laptop/i);
  const words = x => x.split(/\s+/).filter(Boolean).length;
  assert.ok(words(s) <= 860, `research ${words(s)}`); assert.ok(words(soul('librarian')) <= 660, `librarian ${words(soul('librarian'))}`);
});

// ---------- second review ----------
const problemsIn = t => spawnSync(process.execPath, ['--input-type=module', '-e', 'const m = await import(process.argv[1]); console.log(JSON.stringify(m.problems()))', new URL('./librarian.mjs', import.meta.url).href],
  { env: { ...process.env, HOUSE_ROOT: t.r, LOCALAPPDATA: path.join(t.r, 'local') }, encoding: 'utf8' });
const lines = t => { const x = problemsIn(t); return JSON.parse(x.stdout.trim().split('\n').at(-1)); };

test('s1: a proof path under the house is ordinary, in every spelling', () => {
  const t = room(); const base = fs.realpathSync.native(t.r);
  fs.mkdirSync(path.join(base, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(base, 'notes', 'n.txt'), 'x');
  const spell = p => [p, p.replace(/\\/g, '/'), p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase())];
  [...spell(path.join(base, 'notes', 'n.txt'))].forEach((p, i) => t.offer('path-' + i, 'Clear port number ' + 'abcdef'[i] + ' before a restart.', '`' + p + '`'));
  const out = t.run('intake').out;
  assert.equal(t.names('inbox').length, 3, out);
  for (let i = 0; i < 3; i++) { assert.equal(t.run('accept', 'path-' + i, ...why).code, 0); assert.doesNotMatch(t.read('lessons/path-' + i + '.md'), /Users|AppData/i, String(i)); }
  assert.match(t.read('lessons/path-1.md'), /notes\/n\.txt/);
});

test('s2: a broken lesson wakes him once per change, system files never, and problems() tells it', () => {
  const t = room(); t.put('lessons/a-lesson.md', ok('a-lesson', 'Restart after a change.')); t.run('index');
  for (const n of ['desktop.ini', '.DS_Store', 'old.md~']) { t.put('lessons/' + n, 'x'); t.put('inbox/' + n, 'x'); }
  assert.equal(t.run('waiting').code, 1); assert.deepEqual(lines(t), []);
  t.put('lessons/a-lesson.md', 'scribble');
  assert.equal(t.run('waiting').code, 0); t.run('intake');
  assert.equal(t.run('waiting').code, 1, 'he has seen this one');
  t.put('lessons/a-lesson.md', 'scribble again'); assert.equal(t.run('waiting').code, 0);
  const p = lines(t); assert.equal(p.length, 1); assert.match(p[0], /a-lesson/); assert.ok(p[0].length < 160);
});

test('s3: a lesson deleted or switched off by hand is reported until it is recorded', () => {
  const t = room(); for (const id of ['gone-one', 'off-one', 'retired-one']) t.put('lessons/' + id + '.md', ok(id, 'Lesson ' + id + '.'));
  t.run('index'); t.run('retire', 'retired-one', '--why', 'Old');
  fs.rmSync(t.f('lessons', 'gone-one.md')); t.put('lessons/off-one.md', t.read('lessons/off-one.md').replace('status: active', 'status: withdrawn'));
  assert.equal(t.run('waiting').code, 0);
  for (let i = 0; i < 2; i++) { t.run('intake'); const p = lines(t).join('\n'); assert.match(p, /gone-one/); assert.match(p, /off-one/); assert.doesNotMatch(p, /retired-one/); }
  assert.equal(t.run('retire', 'gone-one', '--why', 'Meant to').code, 0); t.run('retire', 'off-one', '--why', 'Meant to');
  assert.deepEqual(lines(t), []);
});

test('s4: only the script\'s own leftovers are removed', () => {
  const t = room(); t.put('inbox/x.2026.tmp', 'a lesson someone saved'); t.put('inbox/x.1.tmp/y.md', 'x'); t.put('lessons/notes.5.tmp', 'mine');
  const out = t.run('intake'); assert.equal(out.code, 0, out.out);
  assert.equal((out.out.match(/REFUSED/g) || []).length, 2, out.out); assert.ok(fs.existsSync(t.f('lessons', 'notes.5.tmp'))); assert.match(out.out, /BROKEN.*notes\.5\.tmp/);
  const left = path.join(t.r, 'local', 'crewhouse', 'private-lessons', 'abc.md.lb-4.tmp'); fs.mkdirSync(path.dirname(left), { recursive: true }); fs.writeFileSync(left, 'Meera');
  t.run('index'); assert.ok(!fs.existsSync(left));
});

test('s5: a correction takes the place of the lesson it corrects, and the old one is kept', () => {
  const t = room(); t.put('lessons/port-rule.md', ok('port-rule', 'Ports below 1000 need admin rights.'));
  t.offer('port-rule', 'Ports below 1024 need admin rights.', WEB, { replaces: 'port-rule' });
  const out = t.run('intake').out; assert.match(out, /REPLACEMENT[\s\S]*below 1000/); assert.deepEqual(t.names('inbox'), ['port-rule.md'], out);
  assert.equal(t.run('accept', 'port-rule', ...why).code, 0);
  assert.match(t.read('lessons/port-rule.md'), /below 1024/); assert.match(t.read('lessons/port-rule.md'), /status: active/);
  assert.match(t.read('replaced/' + t.names('replaced')[0]), /below 1000/);
  t.run('index'); assert.match(t.read('index.md'), /- \[port-rule\]/); assert.match(t.read('index.md'), /port-rule corrected: Practice reason/);
  assert.deepEqual(lines(t), []);
  t.offer('other-name', 'Something else entirely.', WEB, { replaces: 'port-rule' }); assert.match(t.run('intake').out, /REFUSED other-name/);
});

test('s6: two different lessons in another script are not the same words', () => {
  const t = room(); t.offer('hindi-one', 'सर्वर को दोबारा चालू करने से पहले पोर्ट खाली करें।'); t.offer('hindi-two', 'हर रात बैकअप की जाँच करें।'); t.offer('hindi-copy', 'हर रात बैकअप की जाँच करें');
  const out = t.run('intake').out; assert.deepEqual(t.names('inbox'), ['hindi-copy.md', 'hindi-one.md'], out);
});

test('s7: a proof link with brackets works', () => {
  const t = room(); t.offer('salt-fact', 'Table salt is mostly sodium chloride.', 'https://en.wikipedia.org/wiki/Salt_(chemistry)/a.html (read 2026-12-25)', { kind: 'fact' });
  t.offer('salt-lesson', 'Store salt dry.', 'See [the page](https://en.wikipedia.org/wiki/Salt_(chemistry)).');
  const out = t.run('intake').out; assert.equal(t.names('inbox').length, 2, out);
});
test('tell: one line for the user goes into the queue of messages, never with a key in it', () => {
  const t = room(), go = w => spawnSync(process.execPath, [path.join(house, 'library-tools/librarian.mjs'), 'tell', w], { env: { ...process.env, HOUSE_ROOT: t.r, RUNNING_STATE: path.join(t.r, 'state'), LOCALAPPDATA: path.join(t.r, 'local') }, encoding: 'utf8' });
  assert.match(go('An offer from garden held an order to approve it.').stdout, /will be told/); assert.match(go(['sk', 'ant', 'api03', 'E'.repeat(30)].join('-')).stdout, /REFUSED/); assert.match(go('').stdout, /REFUSED/);
  const all = fs.readdirSync(path.join(t.r, 'state')).map(f => { try { return fs.readFileSync(path.join(t.r, 'state', f), 'utf8'); } catch { return ''; } }).join(''); assert.match(all, /"kind": ?"alarm"[\s\S]*From the librarian[^"]*garden/); assert.ok(!/EEEEEE/.test(all));
});
