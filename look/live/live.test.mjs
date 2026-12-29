// The live page: what it makes of the crew's files, and that it never changes one. No Orca needed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { reader, events, short, KEEP } from './read.mjs'; import { scene, ticket, happened, lastDay, doing, told } from './page/state.js'; import activate from './worker.mjs'; import { T } from './page/theme.js';

const DAY = '2026-12-25', NOW = new Date(`${DAY}T12:00`).getTime(), s = 'lead r1: ', at = (m, l) => `${DAY} 11:${m} ${l}`;
const world = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (f, x) => { const a = path.join(root, 'rooms', f); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, x); };
  const job = (id, stage, steps, more = {}) => { const d = `${id.replace(/-\d+$/, '')}/tickets/${id}/`; put(`${d}ticket.md`, `---\nticket: ${id}\ntitle: Late boats\nstage: ${stage}\nsize: small\nround: 1\n---\n${more.body || ''}## Done means\n- [ ] 1. a | proof: x\n- [ ] 2. b | proof: y\n`); put(`${d}steps.md`, steps.join('\n') + '\n'); for (const [f, x] of Object.entries(more)) if (f !== 'body') put(d + f, x); };
  put('ferry/charter.md', '# x\n\nFor: the ferry\n'); put('ferry/.claude/settings.json', '{}'); return { root, put, job, look: (o = {}) => scene({ ...reader(root)(), at: o.at }, { now: NOW, ...o }) }; };

test('who was called has the ticket, from the call and not only from what they say later', t => {
  const w = world(t); w.job('ferry-1', 'work', [at(40, s + 'opened'), at(41, s + 'calls engineer')]);
  let j = w.look().open[0]; assert.equal(j.holder, 'engineer'); assert.equal(doing(j), 'building'); assert.equal(j.since, new Date(`${DAY}T11:41`).getTime());
  w.job('ferry-1', 'check', [at(40, s + 'opened'), at(41, s + 'calls engineer'), at(50, s + 'engineer-back'), at(50, s + 'calls reviewer'), 'reviewer r1: check 1 pass, work 1234567', 'reviewer r1: check 2 pass, work 1234567']);
  j = w.look().open[0]; assert.equal(j.holder, 'reviewer'); assert.equal(j.text, '2 of 2 checks passed so far'); assert.ok(j.seen.has('engineer'));
});
test('a question shows itself, its choices, and who waits; the answer sends it back to work', t => {
  const w = world(t), Q = 'Which colour?'; w.job('ferry-1', 'waiting', [at(40, s + 'opened'), at(41, s + 'calls planner'), at(42, s + 'asked abc')], { 'question.md': `The old sign is blue.\n${Q}\n- Blue (recommended)\n- Red\n` });
  let x = w.look(); assert.equal(x.need.length, 1); assert.equal(x.need[0].text, Q); assert.equal(x.need[0].holder, 'planner'); assert.deepEqual(x.need[0].t.ask.choices, ['Blue (recommended)', 'Red']); assert.equal(x.work.length, 0);
  w.job('ferry-1', 'work', [at(40, s + 'opened'), at(41, s + 'calls planner'), at(42, s + 'asked abc'), at(50, s + 'answered f00'), at(50, s + 'calls engineer')], { 'question.md': '', body: `## Answers\n- ${DAY}: ${Q} (Blue (recommended), Red) -> red, but darker\n` });
  x = w.look(); assert.equal(x.need.length, 0); assert.equal(x.work[0].holder, 'engineer'); assert.deepEqual(x.events.filter(e => /ask|answer/.test(e.k)).map(e => e.x), [Q, 'Red, but darker']);
  // A question whose words are only in a chat never shows an older remark in its place.
  w.job('ferry-2', 'waiting', [at(40, s + 'opened'), at(41, 'planner: three ways compared'), at(42, s + 'asked abc')]); assert.equal(w.look().need[0].text, '');
});
test('sent back, repaired, served: rounds, reasons and the closing words', t => {
  const w = world(t); w.job('ferry-1', 'learned', [at(10, s + 'opened'), at(10, s + 'calls writer'), at(12, s + 'writer-back'), at(12, s + 'calls reviewer'), 'reviewer r1: verdict FAIL, work 1', at(14, s + 'reviewer-back FAIL 1 1'), at(14, 'lead r2: again the reviewer found something to repair, see verdict.md'), at(14, 'lead r2: calls writer'), at(20, 'lead r2: served'), at(20, 'lead r2: learned nothing')], { 'closing.md': 'The board shows late boats.\nx\n' });
  const x = w.look(), back = x.events.find(e => e.k === 'back'); assert.equal(back.who, 'writer', 'to the one who made it'); assert.equal(back.x, 'The reviewer found something to repair');
  assert.equal(x.served.length, 1); assert.equal(x.served[0].text, 'The board shows late boats'); assert.equal(x.open.length, 0); assert.equal(x.rooms[0].main.done, true);
  assert.equal(scene(reader(w.root)(), { now: NOW + 864e5 }).served.length, 0, 'yesterday is not today'); assert.deepEqual(told(back, x.events[x.events.indexOf(back) - 1]), ['Reviewer', 'sent it back to', 'Writer']);
});
test('a stopped session and a wish for permission are not shown as work', t => {
  const w = world(t), run = () => w.job('ferry-1', 'work', [at(40, s + 'opened'), at(41, s + 'calls engineer')]); run();
  assert.equal(w.look({ at: { 'ferry': 'active' } }).still.length, 1); assert.equal(w.look({ at: { 'ferry': 'working' } }).work.length, 1); assert.equal(w.look({ at: { 'ferry': 'permission' } }).need[0].permit, true);
  assert.equal(w.look({ at: { 'ferry': 'active' }, now: new Date(`${DAY}T11:43`).getTime() }).still.length, 0, 'between two steps is not a stop');
  w.job('ferry-2', 'ready', []); assert.equal(w.look({ at: { 'ferry': 'active' } }).wait.length, 1);
});
test('watching again shows only what had happened by then', t => {
  const w = world(t); w.job('ferry-1', 'learned', [at(10, s + 'opened'), at(11, s + 'calls engineer'), at(20, s + 'served')], { 'closing.md': 'Done.\n' }); w.job('ferry-2', 'work', [at(30, s + 'opened')]);
  const data = reader(w.root)(), day = lastDay(happened(data.rooms)); assert.equal(day.length, 4); const x = scene(data, { now: NOW, past: day.slice(0, 2) }); assert.equal(x.jobs.length, 1); assert.equal(x.open[0].holder, 'engineer'); assert.equal(x.served.length, 0);
});
test('the words of the crew are made plain, and odd files break nothing', t => {
  assert.equal(short('built and committed 21e3885 (stand.mjs, tests, README); node --test 132 of 132 pass'), 'Built and committed'); assert.equal(short('person.md written; Joost reads it'), 'Wrote down who this is for');
  assert.equal(short('plan.md finished, STATUS: ready, CREW: engineer'), 'The plan finished'); assert.equal(short('Friday 25 December 2026 is the first day'), 'Friday 25 December 2026 is the first day'); assert.ok(short('word '.repeat(90)).length < 160); assert.equal(short(''), '');
  assert.deepEqual(events('nonsense\n\n- a list\nhttps://x: y\n'), []); const w = world(t); w.put('ferry/tickets/ferry-9/steps.md', 'x'); w.put('ferry/tickets/notes/ticket.md', 'x'); assert.equal(w.look().jobs.length, 0); assert.equal(reader(path.join(w.root, 'none'))().rooms.length, 0);
  for (let i = 1; i < 30; i++) w.job(`ferry-${i}`, 'learned', [at(10, s + 'served')]); assert.equal(w.look().jobs.length, KEEP, 'old tickets do not pile up');
});
test('the part inside Orca: answers only news, opens a session, and writes nothing', async t => {
  const w = world(t); w.job('ferry-1', 'work', [at(40, s + 'opened'), at(41, s + 'calls engineer')]); fs.mkdirSync(path.join(w.root, 'look')); for (const f of ['Tasks.house', 'Overview.house']) fs.writeFileSync(path.join(w.root, 'look', f), 'x'); process.env.HOUSE_ROOT = w.root;
  const before = JSON.stringify(fs.readdirSync(w.root, { recursive: true }).map(f => [f, fs.statSync(path.join(w.root, f)).mtimeMs])), calls = [], on = {}, cmd = {}; let title = '1 · Late boats';
  const host = { 'workspace.list': () => ({ workspaces: [{ id: 'home', path: w.root }, { id: 'ferry', path: path.join(w.root, 'rooms', 'ferry').toUpperCase(), status: { state: 'working' } }] }), 'editor.open': p => { if (path.isAbsolute(p.path) || !fs.existsSync(path.join(w.root, p.path))) throw new Error('Orca could not complete this action'); return { opened: true }; }, 'terminal.list': () => ({ terminals: [{ id: 'no', title: '11 · Another' }, { id: 'yes', title }] }) };
  activate({ log() {}, commands: { register: (n, f) => { cmd[n] = f; } }, panels: { handle: (n, f) => { on[n] = f; } }, host: { call: async (m, p) => { calls.push([m, p]); return host[m]?.(p) || {}; } } });
  const a = await on.look({}); assert.equal(a.data.at['ferry'], 'working'); assert.equal(await on.look({ seen: a.seen }), null);
  assert.deepEqual(await on.go({ id: 'ferry-1' }), {}); assert.deepEqual(calls.at(-1), ['terminal.focus', { terminalId: 'yes' }]); title = 'pwsh'; assert.match((await on.go({ id: 'ferry-1' })).sorry, /closed/); assert.deepEqual(calls.at(-1), ['workspace.open', { workspaceId: 'ferry' }]);
  assert.ok((await on.go({ id: '../x-1' })).sorry); assert.match((await on.go({ id: 'garden-1' })).sorry, /no workspace/); // Orca wants the place inside the workspace, never a full path.
  await cmd.desks(); assert.deepEqual(calls.at(-1), ['editor.open', { workspaceId: 'home', path: 'look/Tasks.house' }]); if (T.look === 'tree') { await cmd.tree(); assert.equal(calls.at(-1)[1].path, 'look/Overview.house'); } else assert.equal(cmd.tree, undefined, 'the plain look has no tree');
  assert.ok(calls.some(c => c[0] === 'statusBar.update' && c[1].text === '1 at work'));
  assert.equal(JSON.stringify(fs.readdirSync(w.root, { recursive: true }).map(f => [f, fs.statSync(path.join(w.root, f)).mtimeMs])), before);
  w.job('ferry-2', 'waiting', [at(40, s + 'opened'), at(42, s + 'asked abc')]); const bar = []; activate({ log() {}, commands: { register() {} }, panels: { handle() {} }, host: { call: async (m, p) => { if (m === 'statusBar.update') bar.push(p.text); return host[m]?.(p) || {}; } } }); await new Promise(f => setTimeout(f, 100)); assert.deepEqual(bar, ['Ferry needs you · 1 at work']);
  for (const f of ['read.mjs', 'worker.mjs']) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /writeFile|appendFile|rmSync|unlink|rename|child_process|fetch\(/);
});
