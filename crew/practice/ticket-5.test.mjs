// The road of a ticket in a room that works in the terminal: no Orca item anywhere.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { T, base, calls, build, judge, PLAN } from './ticket-world.mjs'; import { render } from '../../gates/render.mjs';
process.env.RUNNING_STATE = path.join(base, 'state');
const desk = await import('../../running/desk.mjs'), R = 'tide', room = path.join(base, 'rooms', R);
const page = fs.readFileSync(new URL('../../room-template/session-settings.json', import.meta.url), 'utf8'); for (const [to, x] of [[path.join(room, '.claude/settings.json'), render(page, base)], [path.join(base, 'room-template/session-settings.json'), page]]) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, x); } fs.writeFileSync(path.join(room, 'charter.md'), 'For: tides\n');
const fresh = o => { const i = desk.create(R, { title: 'High water today', wanted: 'When may we sail?', done: 'One look tells it', who: 'nobody', ...o }), dir = desk.folder(i.uid);
  return { id: i.uid, dir, room, get: f => fs.readFileSync(path.join(dir, f), 'utf8'), put: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } }; };
const items = () => calls.filter(c => / ?bot item/.test(c)), signs = () => calls.filter(c => c.startsWith('worktree set'));

test('from the wish to the closing note, without one Orca item', () => {
  const x = fresh(); calls.length = 0; assert.match(T.open(x.id), /Call: planner/); assert.match(signs().at(-1), /planner: High water today .*--workspace-status in-progress/);
  x.put('plan.md', `${PLAN}CREW: engineer\nSTATUS: ready\n`); assert.match(T.back(x.dir, 'planner'), /Call: engineer/); build(x, '5'); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/); assert.match(signs().at(-1), /in-review/);
  judge(x, 'PASS'); assert.match(T.back(x.dir, 'reviewer'), /Everyone passed it/); const s = T.serve(x.dir); assert.match(s, /PASSED and served[\s\S]*write the closing note: node .* close /); assert.ok(!/orca bot/.test(s), s);
  assert.throws(() => T.learned(x.dir, 'nothing'), /closing note comes first/); assert.throws(() => T.close(x.dir, 'Done.', 'code/none.txt'), /nothing at/); assert.match(T.close(x.dir, 'High water stands on top.', 'code/a.txt'), /is written/);
  assert.match(T.learned(x.dir, 'nothing'), /Finished\. Say/); const i = desk.one(x.id); assert.equal(i.status, 'done'); assert.equal(i.links[0].ref, path.join(room, 'code/a.txt').replace(/\\/g, '/')); assert.deepEqual(items(), []);
});
test('a plan that needs a yes: asked, answered from the phone, built', () => {
  const x = fresh({ title: 'Send the tide by mail' }); T.open(x.id); x.put('plan.md', `${PLAN}CREW: engineer\nSTATUS: needs-approval\n`); calls.length = 0;
  assert.match(T.back(x.dir, 'planner'), /Ask the user: node .* ask .* "Yes" "No"/); assert.match(T.put(x.dir, 'It sends mail.', 'May it send one mail a day?', ['Yes', 'No'], true), /The ticket waits/);
  assert.match(signs().at(-1), /needs you.*--unread/); assert.equal(desk.one(x.id).status, 'needs_you'); assert.match(T.next(x.dir), /You are woken when they answer/); assert.equal(desk.one(x.id).status, 'needs_you');
  desk.answer(x.id, 'Yes'); assert.match(T.next(x.dir), /Call: engineer/); assert.deepEqual(items(), []);
});
test('answered in the session itself; dropped; and a question asked aside does not stop the work', () => {
  const x = fresh({ title: 'A bell at high water' }); T.open(x.id); x.put('plan.md', `${PLAN}CREW: engineer\nSTATUS: needs-answer\n`); T.back(x.dir, 'planner'); T.put(x.dir, 'It is loud.', 'A bell or a light?', ['Light', 'Bell'], true);
  assert.match(T.reply(x.dir, 'Drop it'), /cancel/); assert.match(T.cancel(x.dir), /^Cancelled\. Say so/); assert.equal(desk.one(x.id).status, 'canceled');
  const y = fresh({ title: 'A light at high water' }); T.open(y.id); assert.match(T.put(y.dir, 'Either works.', 'White or green?', ['White', 'Green'], false), /Go on/); assert.match(T.next(y.dir), /Call: planner/); assert.equal(desk.one(y.id).status, 'needs_you');
  assert.throws(() => T.put(y.dir, 'x', 'y?', ['one']), /two choices/);
});
test('who is called is written down once each time, and moves nothing', () => {
  const x = fresh(); T.open(x.id); T.open(x.id); const lines = () => x.get('steps.md').split('\n').filter(l => / calls /.test(l)); assert.equal(lines().length, 1); assert.match(lines()[0], /lead r1: calls planner$/);
  assert.ok(!T.load(x.dir).log.some(l => l.what === 'calls')); assert.deepEqual(T.load(x.dir).log.map(l => l.i), T.load(x.dir).log.map((l, i) => i));
});
