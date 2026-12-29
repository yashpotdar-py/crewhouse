import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const gates = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'finalCheck test '));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
let n = 0;
const head = o => Object.entries({ ticket: 'harbour-1', title: 'The form sends', stage: 'check', size: 'normal', kind: 'own', for: 'a visitor', from: 'chat', round: '1', ...o }).map(([k, v]) => `${k}: ${v}`).join('\n');
const ticket = (o = {}, lines = ['- [x] 1. A message arrives | proof: proof/inbox.txt', '- [x] 2. Empty is refused | proof: proof/empty.txt']) => `---\n${head(o)}\n---\n## Wanted\nA form that really sends.\n## Done means\n${lines.join('\n')}\n`;
function make(changes = {}) {
  const house = path.join(base, `l${++n}`); const dir = path.join(house, 'rooms', 'harbour', 'tickets', 'harbour-1');
  const files = { 'ticket.md': ticket(), 'steps.md': 'built\n', 'plan.md': 'plan\n', 'person.md': 'A visitor.\n', 'person-verdict.md': 'PERSON: PASS\nWork: 1234abcd\n', 'verdict.md': 'VERDICT: PASS\nTried it.\n', 'proof/inbox.txt': 'arrived', 'proof/empty.txt': 'refused', ...changes };
  for (const [f, t] of Object.entries(files)) if (t !== null) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); }
  return { house, dir };
}
const finalCheck = ({ house, dir }, ...more) => spawnSync(process.execPath, [path.join(gates, 'final-check.mjs'), dir, ...more], { encoding: 'utf8', env: { ...process.env, HOUSE_ROOT: house } });
const events = house => { const d = path.join(house, 'rooms', 'harbour', 'journal'); return fs.readdirSync(d).flatMap(f => fs.readFileSync(path.join(d, f), 'utf8').trim().split('\n')).map(JSON.parse); };

test('a kept ticket passes, with Windows line ends and a BOM too, and it is written down', () => {
  for (const crlf of [false, true]) {
    const t = make(crlf ? { 'ticket.md': ticket().replace(/\n/g, '\r\n'), 'verdict.md': '\uFEFFVERDICT: PASS\r\nok\r\n' } : {});
    const r = finalCheck(t); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /^PASSED: harbour-1/);
    const [e] = events(t.house); assert.equal(e.event, 'passed'); assert.equal(e.who, 'final-check'); assert.equal(e.ticket, 'harbour-1');
  }
  assert.equal(finalCheck(make({ 'ticket.md': ticket({ size: 'small' }), 'plan.md': null })).status, 0, 'small needs no plan');
});

const bad = {
  'not ticked': [{ 'ticket.md': ticket({}, ['- [ ] 1. A | proof: proof/inbox.txt']) }, /check 1 is not ticked/],
  'no checks': [{ 'ticket.md': ticket({}, []) }, /no "done means" checks/],
  'bad format': [{ 'ticket.md': ticket({ size: 'huge' }) }, /"size" is "huge"/],
  'no head': [{ 'ticket.md': 'hello' }, /no --- head/],
  'wrong stage': [{ 'ticket.md': ticket({ stage: 'work' }) }, /stage is "work"/],
  'proof missing': [{ 'proof/inbox.txt': null }, /inbox\.txt does not exist/],
  'proof empty': [{ 'proof/inbox.txt': '' }, /inbox\.txt is empty/],
  'proof blank': [{ 'proof/inbox.txt': ' \r\n\n' }, /inbox\.txt is empty/],
  'proof is a folder': [{ 'ticket.md': ticket({}, ['- [x] 1. A | proof: proof/sub']), 'proof/sub/x.txt': 'x' }, /is not a file/],
  'proof outside': [{ 'ticket.md': ticket({}, ['- [x] 1. A | proof: ../x.txt']) }, /outside the ticket folder/],
  'proof absolute': [{ 'ticket.md': ticket({}, ['- [x] 1. A | proof: C:/Windows/win.ini']) }, /outside the ticket folder/],
  'no steps': [{ 'steps.md': null }, /steps\.md is missing/],
  'no verdict': [{ 'verdict.md': null }, /verdict\.md is missing/],
  'verdict FAIL': [{ 'verdict.md': 'VERDICT: FAIL\n' }, /does not begin/],
  'verdict undecided': [{ 'verdict.md': 'VERDICT: PASS/FAIL\n' }, /does not begin/],
  'verdict PASS but': [{ 'verdict.md': 'VERDICT: PASS except check 2\n' }, /does not begin/],
  'PASS further down': [{ 'verdict.md': 'Notes\nVERDICT: PASS\n' }, /does not begin/],
  'no plan': [{ 'plan.md': null }, /plan\.md is missing/],
  'no plan, large': [{ 'ticket.md': ticket({ size: 'large' }), 'plan.md': '  \n' }, /plan\.md is missing/],
  'round 4': [{ 'ticket.md': ticket({ round: '4' }) }, /only three/],
  'wrong folder': [{ 'ticket.md': ticket({ ticket: 'harbour-2' }) }, /folder is "harbour-1"/],
};
for (const [name, [changes, want]] of Object.entries(bad)) test(`returned: ${name}`, () => {
  const t = make(changes); const r = finalCheck(t); assert.notEqual(r.status, 0, r.stdout); assert.match(r.stdout, /^RETURNED/); assert.match(r.stdout, want);
});

test('a proof behind a junction that leads outside is refused', () => {
  const t = make({ 'ticket.md': ticket({}, ['- [x] 1. A | proof: proof/link/a.txt']) }); const out = path.join(base, 'elsewhere'); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'a.txt'), 'x');
  fs.symlinkSync(out, path.join(t.dir, 'proof', 'link'), 'junction');
  const r = finalCheck(t); fs.rmSync(path.join(t.dir, 'proof', 'link')); assert.equal(r.status, 1); assert.match(r.stdout, /through a link/);
});

test('everything missing is said at once, and it is written as returned', () => {
  const t = make({ 'ticket.md': ticket({ stage: 'work' }, ['- [ ] 1. A | proof: proof/a.txt', '- [ ] 2. B | proof: proof/b.txt']), 'steps.md': null, 'verdict.md': null, 'plan.md': null });
  const r = finalCheck(t); assert.equal(r.status, 1); assert.equal(r.stdout.split('\n').filter(l => l.startsWith('- ')).length, 8, r.stdout);
  const [e] = events(t.house); assert.equal(e.event, 'returned'); assert.ok(e.note.length <= 200);
});

test('round 3 failing goes to the user; round 3 passing passes', () => {
  const r = finalCheck(make({ 'ticket.md': ticket({ round: '3' }), 'verdict.md': 'VERDICT: FAIL\n' })); assert.equal(r.status, 3); assert.match(r.stdout, /take it to the user/);
  assert.equal(finalCheck(make({ 'ticket.md': ticket({ round: '3' }) })).status, 0);
});

test('nothing passes if the Journal cannot be written; wrong use is not a pass', () => {
  const t = make(); fs.writeFileSync(path.join(t.house, 'rooms', 'harbour', 'journal'), 'in the way');
  const r = finalCheck(t); assert.equal(r.status, 1); assert.match(r.stdout, /could not be written/);
  assert.equal(finalCheck(make(), 'extra').status, 2); assert.equal(finalCheck({ house: base, dir: path.join(base, 'nothing') }).status, 1);
});

// ======== repair round ========
const two = '- [x] 1. A | proof: proof/inbox.txt';
for (const [name, line] of Object.entries({ indented: '  - [ ] 2. B | proof: proof/empty.txt', star: '* [ ] 2. B | proof: proof/empty.txt', 'double space': '-  [ ] 2. B | proof: proof/empty.txt', numbered: '2. [ ] B | proof: proof/empty.txt', plus: '+ [ ] 2. B | proof: proof/empty.txt', 'no space': '-[ ] 2. B | proof: proof/empty.txt', capital: '- [X] 2. B | proof: proof/empty.txt' }))
  test(`returned: a checkbox written another way is not ignored (${name})`, () => { const r = finalCheck(make({ 'ticket.md': ticket({}, [two, line]) })); assert.equal(r.status, 1, r.stdout); });

test('returned: a proof that is not inside proof/', () => {
  for (const p of ['steps.md', 'ticket.md', 'proof/../steps.md', 'Proofs/a.txt']) { const r = finalCheck(make({ 'ticket.md': ticket({}, [`- [x] 1. A | proof: ${p}`]) })); assert.equal(r.status, 1, p); assert.match(r.stdout, /proof\//, p); }
});

test('## Answers: accepted, and a plan that waits for one does not pass without it', () => {
  const answered = ticket().replace('## Done means', '## Answers\n- 2026-12-25: May it be stored? -> Yes\n## Done means');
  for (const status of ['needs-approval', 'needs-answer']) {
    const plan = `plan\nSTATUS: ${status}\n\n`;
    const r = finalCheck(make({ 'plan.md': plan })); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /Answers/);
    assert.equal(finalCheck(make({ 'plan.md': plan, 'ticket.md': ticket().replace('## Done means', '## Answers\n## Done means') })).status, 1, 'an empty section');
    const ok = finalCheck(make({ 'plan.md': plan, 'ticket.md': answered })); assert.equal(ok.status, 0, ok.stdout);
  }
  assert.equal(finalCheck(make({ 'plan.md': 'STATUS: ready\n', 'ticket.md': answered })).status, 0);
});

test("a bot whose settings differ from the master stops the pass; no bot folder is fine", () => {
  const page = fs.readFileSync(path.join(gates, '..', 'room-template', 'bot-settings.json'), 'utf8');
  const t = make(); const home = path.join(t.house, 'h'), master = page.replaceAll('{{house}}', path.resolve(t.house).replace(/\\/g, '/')).replaceAll('{{home}}', home.replace(/\\/g, '/')).replaceAll('{{node}}', process.execPath.replace(/\\/g, '/')); const dir = path.join(home, '.orca', 'bots', 'harbour', '.claude');
  fs.mkdirSync(path.join(t.house, 'room-template'), { recursive: true }); fs.writeFileSync(path.join(t.house, 'room-template', 'bot-settings.json'), page);
  const go = () => spawnSync(process.execPath, [path.join(gates, 'final-check.mjs'), t.dir], { encoding: 'utf8', env: { ...process.env, HOUSE_ROOT: t.house, HOUSE_HOME: home } });
  assert.equal(go().status, 0, 'no bot folder');
  fs.mkdirSync(dir, { recursive: true });
  const no = () => { const r = go(); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /settings/); };
  no(); // the folder is there, the settings are gone
  fs.writeFileSync(path.join(dir, 'settings.json'), master.replace(/\r?\n/g, '\r\n')); assert.equal(go().status, 0, 'same but for line ends');
  fs.writeFileSync(path.join(dir, 'settings.json'), '{}'); no();
  fs.writeFileSync(path.join(dir, 'settings.json'), master); fs.writeFileSync(path.join(dir, 'settings.local.json'), '{"disableAllHooks":true}'); no();
  fs.writeFileSync(path.join(dir, 'settings.local.json'), '{"permissions":{"allow":["Bash(ls)"]}}'); assert.equal(go().status, 0, 'a remembered permission is not tampering');
});

test('returned: every line under "## Done means" must be a check, written exactly', () => {
  const two = '- [x] 1. A | proof: proof/inbox.txt';
  for (const line of ['[ ] 2. B | proof: proof/empty.txt', '- 2. B | proof: proof/empty.txt', '2. B is refused', '\u2610 2. B', '| 2 | B | open |', '- [x] 2. B', '### More', 'and it also works offline', '> - [ ] 2. B | proof: proof/empty.txt', '- **[ ]** 2. B']) {
    const r = finalCheck(make({ 'ticket.md': ticket({}, [two, line]) })); assert.equal(r.status, 1, `${line}\n${r.stdout}`); assert.match(r.stdout, /not readable/, line);
  }
  assert.equal(finalCheck(make({ 'ticket.md': ticket({}, ['', two, '  ', '']) + '## Notes\nfree text\n' })).status, 0, 'blank lines and later sections are fine');
});

test('returned: a check in plan.md that ticket.md lacks or words differently', () => {
  const plan = lines => `## Done when\n${lines.join('\n')}\nSTATUS: ready\n`;
  const same = ['- [ ] 1. A message arrives | proof: proof/inbox.txt', '- [ ] 2. Empty is refused | proof: proof/empty.txt'];
  assert.equal(finalCheck(make({ 'plan.md': plan(same) })).status, 0);
  for (const lines of [[...same, '- [ ] 3. It works offline | proof: proof/off.txt'], [same[0], '- [ ] 2. Empty is accepted | proof: proof/empty.txt']]) { const r = finalCheck(make({ 'plan.md': plan(lines) })); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /plan\.md/); }
});

test('returned: only "Yes" opens a plan that needs approval', () => {
  const answered = a => ticket().replace('## Done means', `## Answers\n${a}\n## Done means`);
  const go = a => finalCheck(make({ 'plan.md': 'x\nSTATUS: needs-approval\n', 'ticket.md': answered(a) })).status;
  for (const a of ['- 2026-12-25: Delete the old form? -> No', '- 2026-12-25: Delete? -> Not yet', '- 2026-12-25: Delete? -> Yesterday I said no', '- 2026-12-25: Delete? Yes', '- 2026-12-25: Colour? -> Yes\n- 2026-12-25: Delete the old form? -> No']) assert.equal(go(a), 1, a);
  for (const a of ['- 2026-12-25: Delete? -> Yes', '- 2026-12-25: Delete? -> yes, but keep a copy', '- 2026-12-25: Delete? -> No\n- 2026-12-26: Delete now? -> Yes']) assert.equal(go(a), 0, a);
});

test('a result for a person needs the advocate, on the version that is there now', () => {
  const git = (d, ...a) => { const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const says = (changes, re) => { const r = finalCheck(make(changes)); if (re) { assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, re); } else assert.equal(r.status, 0, r.stdout); };
  says({ 'person.md': null, 'person-verdict.md': null }, /the advocate was not called/);
  says({ 'person-verdict.md': null }, /has not walked/);
  says({ 'person-verdict.md': 'PERSON: FAIL\nWork: 1234abcd\n' }, /PERSON: PASS/);
  says({ 'person-verdict.md': 'PERSON: PASS but slow\n' }, /PERSON: PASS/);
  says({ 'person.md': null, 'person-verdict.md': null, 'ticket.md': ticket({ for: 'nobody' }) });
  says({ 'person.md': null, 'person-verdict.md': null, 'plan.md': null, 'ticket.md': ticket({ size: 'small' }) });
  says({ 'person-verdict.md': null, 'plan.md': null, 'ticket.md': ticket({ size: 'small' }) }, /has not walked/);
  const t = make(), copy = path.join(t.dir, '..', '..', 'code', '.work', 'harbour-1'); fs.mkdirSync(copy, { recursive: true });
  git(copy, 'init', '-q'); git(copy, 'commit', '-q', '--allow-empty', '-m', 'one'); const one = git(copy, 'rev-parse', '--short', 'HEAD');
  fs.writeFileSync(path.join(t.dir, 'person-verdict.md'), `PERSON: PASS\nWork: ${one}\n`); assert.equal(finalCheck(t).status, 0);
  git(copy, 'commit', '-q', '--allow-empty', '-m', 'two'); const r = finalCheck(t); assert.equal(r.status, 1); assert.match(r.stdout, /walked through/);
});
