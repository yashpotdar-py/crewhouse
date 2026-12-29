// The road of a question in the research room: look, the researcher, a short answer; a reviewer when much hangs on it.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { T, base, calls } from './ticket-world.mjs'; import { render } from '../../gates/render.mjs';
process.env.RUNNING_STATE = path.join(base, 'state');
const desk = await import('../../running/desk.mjs'), R = 'research', room = path.join(base, 'rooms', R);
const page = fs.readFileSync(new URL('../../room-template/session-settings.json', import.meta.url), 'utf8');
for (const [to, x] of [[path.join(room, '.claude/settings.json'), render(page, base)], [path.join(base, 'room-template/session-settings.json'), page]]) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, x); }
fs.writeFileSync(path.join(room, 'charter.md'), 'For: questions\nKind: research\n');
const fresh = size => { const i = desk.create(R, { title: 'Why do church bells crack?', wanted: 'Is cold the reason?', done: 'A yes or no, and why', size }), dir = desk.folder(i.uid);
  return { id: i.uid, dir, get: f => fs.readFileSync(path.join(dir, f), 'utf8'), put: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } }; };
const GOOD = 'Seldom. Most crack where the clapper strikes.\n\n**How sure:** fairly sure, two foundries say so.\n\nhttps://example.com/bells\n', CHECKS = '- [ ] 1. Says yes or no, and why | proof: proof/a.txt\n';
const checksIn = x => x.put('ticket.md', x.get('ticket.md') + CHECKS), judge = (x, w) => { x.put('verdict.md', `VERDICT: ${w}\n`); if (w === 'PASS') { x.put('proof/a.txt', 'yes'); x.put('ticket.md', x.get('ticket.md').replace('- [ ]', '- [x]')); } };

test('a plain question: researcher, answer, done; the answer is what the user reads', () => {
  const x = fresh('small'); calls.length = 0; const out = T.open(x.id); assert.match(out, /Call: researcher[^\n]*scout/); assert.match(out, /already/); assert.ok(!/planner|advocate|engineer/i.test(out), out); assert.match(T.serve(x.dir), /^Not yet/);
  assert.match(T.back(x.dir, 'researcher'), /result\/answer\.md/); x.put('result/answer.md', GOOD); const end = T.next(x.dir); assert.match(end, /Run: node .* serve /); assert.ok(!/reviewer/.test(end));
  const done = T.serve(x.dir); assert.match(done, /served[\s\S]*Finished[\s\S]*word for word/); const i = desk.one(x.id); assert.equal(i.status, 'done'); assert.match(i.closeNote, /^Seldom\. Most crack/); assert.match(i.links[0].ref, /result\/answer\.md$/);
  assert.ok(calls.some(c => /worktree set .*--unread/.test(c))); assert.match(T.next(x.dir), /^Finished/); assert.match(T.serve(x.dir), /^Finished/);
});
test('an answer that the room holds already needs no new search, but it is held to the same form', () => {
  const x = fresh('small'); T.open(x.id); const bad = (t, re) => { x.put('result/answer.md', t); const o = T.next(x.dir); assert.match(o, re); assert.ok(!/ serve /.test(o), o); };
  bad(GOOD.replace(/\*\*How.*\n/, ''), /How sure/); bad(GOOD.replace(/https.*/, ''), /link/); bad(GOOD + 'word '.repeat(150), /long/); bad(GOOD + 'See C:\\Users\\me\\report.md\n', /laptop/);
  x.put('result/answer.md', 'Not found. No source tells it.\n\nHow sure: very sure that the usual places are silent.\n'); assert.match(T.next(x.dir), / serve /);
});
test('a full question: its own checks first, always the researcher, a reviewer, and at most three rounds', () => {
  const x = fresh('normal'); assert.match(T.open(x.id), /full question[\s\S]*Done means/); assert.match(x.get('ticket.md'), /size: small/); x.put('result/answer.md', GOOD); checksIn(x); assert.match(T.next(x.dir), /Call: researcher/);
  assert.match(T.back(x.dir, 'researcher'), /Call: reviewer/); judge(x, 'FAIL'); assert.match(T.back(x.dir, 'reviewer'), /Round 2[\s\S]*verdict\.md/); assert.ok(!/Call: reviewer/.test(T.next(x.dir)), 'the same answer is not judged twice');
  x.put('result/answer.md', GOOD.replace('Seldom', 'Hardly ever')); assert.match(T.next(x.dir), /Call: reviewer/); judge(x, 'FAIL'); assert.match(T.back(x.dir, 'reviewer'), /Round 3/); x.put('result/answer.md', GOOD.replace('Seldom', 'Rarely')); judge(x, 'FAIL');
  assert.match(T.back(x.dir, 'reviewer'), /hree rounds[\s\S]* ask /); T.put(x.dir, 'It failed three times.', 'Go on?', ['One more round', 'Drop it'], true); assert.match(T.reply(x.dir, 'One more round'), /Round 4/);
  x.put('result/answer.md', GOOD); judge(x, 'PASS'); assert.match(T.back(x.dir, 'reviewer'), / serve /); assert.match(T.serve(x.dir), /Finished/); assert.equal(desk.one(x.id).status, 'done');
});
test('a small question with checks of its own is a full one too; an answer changed after it passed is judged again', () => {
  const x = fresh('small'); T.open(x.id); checksIn(x); T.back(x.dir, 'researcher'); x.put('result/answer.md', GOOD); assert.match(T.next(x.dir), /Call: reviewer/); judge(x, 'PASS'); assert.match(T.back(x.dir, 'reviewer'), / serve /);
  x.put('result/answer.md', GOOD.replace('Seldom', 'Often')); assert.match(T.serve(x.dir), /^Not yet[\s\S]*Call: reviewer/); T.put(x.dir, 'w', 'Go on?', ['Yes', 'Drop it'], true); assert.match(T.reply(x.dir, 'Drop it'), / cancel /);
});
