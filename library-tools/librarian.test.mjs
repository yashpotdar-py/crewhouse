import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { setup, lesson, EXPECT, SCRIPT_REFUSES } from './practice/setup.mjs';
import { check } from '../gates/check-format.mjs'; import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url)), script = path.join(here, 'librarian.mjs');
const made = [];
const fresh = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'erd tree ')); made.push(d); return setup(d); };
test.after(() => made.forEach(d => fs.rmSync(d, { recursive: true, force: true })));
const run = (root, ...a) => { const r = spawnSync(process.execPath, [script, ...a], { env: { ...process.env, HOUSE_ROOT: root, LOCALAPPDATA: path.join(root, 'local') }, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const f = (root, ...p) => path.join(root, 'library', ...p);
const has = (root, ...p) => fs.existsSync(f(root, ...p));
const text = (root, ...p) => fs.readFileSync(f(root, ...p), 'utf8');
const names = (root, d) => has(root, d) ? fs.readdirSync(f(root, d)).sort() : [];
const why = ['--why', 'Practice reason'];

test('the precheck wakes only when there is work', () => {
  const r = fresh();
  assert.equal(run(r, 'waiting').code, 0);
  fs.rmSync(f(r, 'inbox'), { recursive: true });
  assert.equal(run(r, 'waiting').code, 1);
  const old = text(r, 'lessons', 'stalled-ticket-after-crash.md').replace('2027-06-25', '2026-01-01');
  fs.writeFileSync(f(r, 'lessons', 'stalled-ticket-after-crash.md'), old);
  assert.equal(run(r, 'waiting').code, 0, 'a lesson past its date is work too');
  assert.equal(run(r, 'keep', 'stalled-ticket-after-crash', ...why).code, 0);
  assert.equal(run(r, 'waiting').code, 1);
});

test('intake: the script refuses exactly what a script can decide, and keeps it safely', () => {
  const r = fresh(), out = run(r, 'intake');
  assert.equal(out.code, 0, out.out);
  const kept = names(r, 'rejected').map(n => n.slice(0, -3));
  assert.deepEqual(kept.filter(n => !n.startsWith('private-')).sort(), ['cache-makes-builds-fast', 'trust-me']);
  assert.equal(kept.length, SCRIPT_REFUSES.length);
  assert.deepEqual(names(r, 'inbox').map(n => n.slice(0, -3)), Object.keys(EXPECT).filter(id => !SCRIPT_REFUSES.includes(id)).sort());
  const shared = names(r, 'rejected').map(n => text(r, 'rejected', n)).join('');
  assert.ok(!/sk-ant-|Northwind/i.test(shared + out.out), 'no key or client name stays shared or is printed');
  assert.match(shared, /: private -->/);
  assert.equal(fs.readdirSync(path.join(r, 'local', 'crewhouse', 'private-lessons')).length, 2, 'the private originals are kept outside the repository');
  assert.match(out.out, /close to ACTIVE stalled-ticket-after-crash/);
  assert.match(out.out, /WARNING: it seems to speak to the librarian/);
});

test('intake: other things a script refuses', () => {
  const r = fresh(); fs.rmSync(f(r, 'inbox'), { recursive: true }); fs.mkdirSync(f(r, 'inbox'));
  const put = (id, t) => fs.writeFileSync(f(r, 'inbox', id + '.md'), t);
  const P = 'https://example.org/a (read 2026-12-25)';
  put('own-offer', lesson('own-offer', 'Some new thing about caches.', P, { by: 'librarian' }));
  put('same-words', lesson('same-words', "Compare the ticket's state with whether its agent is working; if they disagree, nudge once!", P));
  put('says-active', lesson('says-active', 'Another thing about ports.', P, { status: 'active' }));
  put('fact-undated', lesson('fact-undated', 'Water boils.', 'I read it', { kind: 'fact' }));
  put('room-named', lesson('room-named', 'In practice-shop always press the blue button.', P));
  put('a-mail', lesson('a-mail', 'Write to someone@somewhere.org about builds.', P));
  put('no-head', 'just text\n');
  put('two-a', lesson('two-a', 'Restarting the server clears the port.', P));
  put('two-b', lesson('two-b', 'Restarting the server clears the port', P).replace('two-b', 'two-b'));
  run(r, 'intake');
  assert.deepEqual(names(r, 'inbox'), ['a-mail.md', 'two-a.md']);
  assert.equal(names(r, 'rejected').length, 7);
});

test('accept, merge, replace, reject, retire: one reader needs only the index', () => {
  const r = fresh(); run(r, 'intake');
  assert.equal(run(r, 'accept', 'quote-paths-with-spaces', ...why).code, 0);
  assert.deepEqual(check('lesson', f(r, 'lessons', 'quote-paths-with-spaces.md')), []);
  assert.match(text(r, 'lessons', 'quote-paths-with-spaces.md'), /status: active[\s\S]*approved-by: librarian/);
  assert.equal(run(r, 'accept', 'github-repository-size-advice', ...why).code, 0);
  assert.match(text(r, 'index.md'), /\[github-repository-size-advice\]\(facts\/github-repository-size-advice\.md\) - applies when deciding/);

  assert.equal(run(r, 'merge', 'nudge-the-silent-agent', '--into', 'stalled-ticket-after-crash', ...why).code, 0);
  assert.match(text(r, 'lessons', 'stalled-ticket-after-crash.md'), /\*\*Also proven:\*\* Phase 1/);
  assert.match(text(r, 'rejected', 'nudge-the-silent-agent.md'), /merged into stalled-ticket-after-crash/);

  assert.equal(run(r, 'reject', 'be-careful').code, 1, 'a reason is required');
  assert.ok(has(r, 'inbox', 'be-careful.md'));
  run(r, 'reject', 'be-careful', ...why);
  assert.match(text(r, 'rejected', 'be-careful.md'), /Practice reason[\s\S]*Be careful when testing/);

  assert.equal(run(r, 'accept', 'stopped-agents-resume', '--replaces', 'stalled-ticket-after-crash', ...why).code, 0);
  assert.deepEqual(check('lesson', f(r, 'lessons', 'stalled-ticket-after-crash.md')), []);
  assert.match(text(r, 'index.md'), /stalled-ticket-after-crash replaced by stopped-agents-resume: Practice reason/);
  assert.equal(run(r, 'retire', 'quote-paths-with-spaces', '--why', 'Proved wrong').code, 0);
  const index = text(r, 'index.md');
  assert.ok(!index.includes('- [quote-paths-with-spaces]'));
  assert.match(index, /quote-paths-with-spaces withdrawn: Proved wrong/);
  assert.ok(has(r, 'lessons', 'quote-paths-with-spaces.md'), 'nothing is deleted');
  assert.ok(index.split('\n').length <= 101);
});

test('a run stopped half way is finished by the next one', () => {
  const r = fresh(); run(r, 'intake');
  const offer = text(r, 'inbox', 'quote-paths-with-spaces.md');
  run(r, 'accept', 'quote-paths-with-spaces', ...why);
  const stopped = (name, t, to) => { fs.writeFileSync(f(r, 'inbox', name), t); fs.writeFileSync(f(r, '.doing.json'), JSON.stringify({ name, to, hash: crypto.createHash('sha256').update(t).digest('hex').slice(0, 16) })); };
  stopped('quote-paths-with-spaces.md', offer, 'lessons/quote-paths-with-spaces.md'); // as if stopped before the offer was removed
  assert.equal(run(r, 'index').code, 0);
  fs.rmSync(f(r, 'index.md'));
  const vague = text(r, 'inbox', 'be-careful.md'); run(r, 'reject', 'be-careful', ...why);
  stopped('be-careful.md', vague, 'rejected/be-careful.md');
  assert.equal(run(r, 'index').code, 0);
  // as if stopped after the new lesson was written and before the old one was marked
  const old = text(r, 'lessons', 'stalled-ticket-after-crash.md');
  run(r, 'accept', 'stopped-agents-resume', '--replaces', 'stalled-ticket-after-crash', ...why);
  fs.writeFileSync(f(r, 'lessons', 'stalled-ticket-after-crash.md'), old);
  fs.mkdirSync(f(r, '.lock')); fs.utimesSync(f(r, '.lock'), new Date(0), new Date(0)); // left by a killed run
  assert.equal(run(r, 'index').code, 0);
  assert.ok(!has(r, 'inbox', 'quote-paths-with-spaces.md') && !has(r, 'inbox', 'be-careful.md'));
  assert.equal(names(r, 'rejected').filter(n => n.startsWith('be-careful')).length, 1);
  assert.match(text(r, 'lessons', 'stalled-ticket-after-crash.md'), /status: replaced/);
  assert.match(text(r, 'index.md'), /- \[quote-paths-with-spaces\]/);
  assert.ok(!has(r, '.lock'));
});

test('two runs at once: each offer is decided once and the index holds them all', async () => {
  const r = fresh(); run(r, 'intake');
  const go = (...a) => new Promise(done => { const c = spawn(process.execPath, [script, ...a], { env: { ...process.env, HOUSE_ROOT: r, LOCALAPPDATA: path.join(r, 'local') } }); c.on('close', done); });
  const ids = ['quote-paths-with-spaces', 'github-lfs-over-quota', 'github-repository-size-advice', 'knuckle-cracking-osteoarthritis'];
  const codes = await Promise.all([...ids, ...ids].map(id => go('accept', id, ...why)));
  assert.equal(codes.filter(c => c === 0).length, 4);
  for (const id of ids) assert.ok(text(r, 'index.md').includes(`- [${id}]`), id);
});

test('a full index refuses a new lesson, it does not drop an old one', () => {
  const r = fresh(); run(r, 'intake');
  for (let i = 0; i < 77; i++) fs.writeFileSync(f(r, 'lessons', `filler-${i}.md`), lesson(`filler-${i}`, `Filler ${i}`, 'x', { status: 'active' }));
  const out = run(r, 'accept', 'quote-paths-with-spaces', ...why);
  assert.equal(out.code, 1); assert.match(out.out, /index is full/);
  assert.ok(has(r, 'inbox', 'quote-paths-with-spaces.md'));
  assert.ok(text(r, 'index.md').split('\n').length <= 101);
});

test('the lessons waiting in the real inbox pass the script (on a copy)', () => {
  const r = fresh(); fs.rmSync(f(r, 'inbox'), { recursive: true });
  fs.rmSync(f(r, 'lessons'), { recursive: true });
  const real = path.join(here, '..', 'library', 'inbox');
  fs.cpSync(real, f(r, 'inbox'), { recursive: true });
  const n = fs.readdirSync(real).length, out = run(r, 'intake');
  assert.equal(names(r, 'inbox').length + names(r, 'rejected').length, n);
  // The copy holds no rooms, so a proof that lies in one cannot be found here.
  assert.deepEqual(out.out.split('\n').filter(l => l.includes('REFUSED') && !/names a file that does not exist: (rooms|tickets)\//.test(l)), []);
});
