// A room that works in the terminal: its tickets, its sessions, its questions. With a pretend Orca.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { world, inProcess, put, MIN, HOUR } from './pretend/world.mjs';
import { tick } from './tick.mjs'; import * as bot from './bot.mjs'; import * as desk from './desk.mjs';
import { readState, change, items } from './lib.mjs'; import { orcaExport } from './export.mjs';

const R = 'ferry';
const setup = (t, at) => { const w = world(at, t); inProcess(); put(w.house, `rooms/${R}/charter.md`, `# ${R}\n\nFor: A ferry timetable\nKind: build\n`); put(w.house, `rooms/${R}/.claude/settings.json`, '{}');
  change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; }); return w; };
const at = (w, id, f) => path.join(w.house, 'rooms', R, 'tickets', id, f), read = (w, id, f) => fs.readFileSync(at(w, id, f), 'utf8');
const stage = (w, id, s) => fs.writeFileSync(at(w, id, 'ticket.md'), read(w, id, 'ticket.md').replace(/^stage: .*$/m, `stage: ${s}`));
const cli = w => w.get().terminals || [], mails = w => w.get().sent.filter(s => s[0] === 'orchestration');
const state = (w, n, s) => w.set(d => { Object.assign(d.agents.find(a => a.orcaSessionId === `cli-${n}`), { state: s, updatedAt: Date.parse(process.env.RUNNING_NOW) }); });
const make = (title = 'Late boats are shown') => bot.ticket(R, 'small', 'own', title, 'People wait in the rain', 'They see how late it is', 'someone on the pier');

test('a ticket becomes a folder and starts its own session; its title never reaches the shell', t => {
  const w = setup(t); assert.match(make('Late "boats" $(calc) & more'), /has begun/);
  const [c] = cli(w); assert.match(c.title, /^1 · Late "boats"/); assert.ok(!/boats|calc/.test(c.command), c.command); assert.match(c.command, /--permission-mode default .*open ferry-1"$/);
  assert.match(read(w, `${R}-1`, 'ticket.md'), /^title: Late "boats"[\s\S]*for: someone on the pier\nfrom: chat[\s\S]*People wait in the rain[\s\S]*Asked for as done/m);
  const [i] = items(); assert.equal(i.status, 'in_progress'); assert.equal(i.uid, `${R}-1`);
  assert.throws(() => desk.create('shop', { title: 'x' }), /not a room that works in the terminal/); assert.throws(() => desk.create(R, { title: 'x', size: 'huge' }), /size/);
  assert.throws(() => desk.create(R, { title: 'x', wanted: ['sk', 'ant', 'api03', 'E'.repeat(30)].join('-') }), /key/);
  assert.equal(orcaExport([], () => false).made[`orca-export/items/${R}/1-ferryfer-v0.md`], undefined, 'files are not exported twice');
});
test('with no room it waits, and the tick starts it once when there is room', async t => {
  const w = setup(t); w.set(d => { d.claudeOverride = { ...d.claude, session: { ...d.claude.session, usedPercent: 90 } }; d.claude = d.claudeOverride; });
  assert.match(make(), /It waits/); assert.equal(cli(w).length, 0); await tick(); assert.equal(cli(w).length, 0);
  w.set(d => { delete d.claudeOverride; }); w.later(5 * MIN); await tick(); assert.equal(cli(w).length, 1); w.later(5 * MIN); await tick(); assert.equal(cli(w).length, 1);
  assert.equal(readState().queue.length, 0, 'the assistant is not woken for it');
});
test('a session that cannot be started is said, and tried again', async t => {
  const w = setup(t); w.set(d => { d.startFails = true; }); assert.match(make(), /tried again by itself/); await tick(); assert.match(readState().problems.start, /could not be started/);
  w.set(d => { d.startFails = false; }); w.later(5 * MIN); await tick(); assert.equal(cli(w).length, 1); assert.equal(readState().problems.start, undefined);
});
test('a question reaches the phone once; the answer goes into the ticket word for word and wakes the session', async t => {
  const w = setup(t); make(); const id = `${R}-1`; stage(w, id, 'waiting');
  desk.ask(path.dirname(at(w, id, 'x')), 'The old sign is blue.', 'Which colour?', ['Blue', 'Red']); state(w, 1, 'done');
  await tick(); const said = bot.next(); assert.match(said, /Waiting for your answer:\n1\. Late boats are shown\n +The old sign is blue\.\n +Which colour\?\n +- Blue \(recommended\)\n +- Red/); assert.match(said, new RegExp(`answer 1: node ".*bot.mjs" answer ${id} `));
  change(s => { for (const q of s.queue) q.done = true; }); bot.delivered(readState().queue.map(q => q.id)); w.later(5 * MIN); await tick(); assert.equal(readState().queue.length, 0, 'once');
  assert.equal(items()[0].status, 'needs_you'); assert.match(bot.answered(id, 'Red, but -> darker'), /Passed on/);
  assert.match(read(w, id, 'ticket.md'), /## Answers\n- 2026-12-25: Which colour\? \(Blue \(recommended\), Red\) -> Red, but -> darker\n## Done means/); assert.equal(items()[0].status, 'in_progress');
  assert.equal(mails(w).length, 1); assert.deepEqual(mails(w)[0].slice(2, 4), ['--to', 'term_1']); assert.throws(() => bot.answered(id, 'again'), /no question/);
});
test('a stopped session is nudged once; one that is gone is started anew in its place', async t => {
  const w = setup(t); make(); stage(w, `${R}-1`, 'work'); state(w, 1, 'done');
  await tick(); w.later(5 * MIN); await tick(); assert.equal(mails(w).length, 1); assert.equal(cli(w).length, 1);
  const v = setup(t); make(); stage(v, `${R}-1`, 'work'); v.set(d => { d.agents = []; });
  await tick(); v.later(5 * MIN); await tick(); assert.equal(cli(v).length, 1, 'the dead tab is gone'); assert.equal(cli(v)[0].handle, 'term_2'); assert.equal(items()[0].tab, 'tab2');
});
test('a lost note of the tab: the session is known by its name and gets no twin', t => {
  const w = setup(t); make(); change(s => { delete s.sessions; }); assert.match(bot.rouse(`${R}-1`), /awake/); assert.equal(cli(w).length, 1); assert.equal(readState().sessions[`${R}-1`], 'tab1');
});
test('a finished ticket is served with its note, and its session is closed after an hour alone', async t => {
  const w = setup(t); make(); const id = `${R}-1`; stage(w, id, 'served'); state(w, 1, 'done'); assert.equal(items()[0].status, 'in_progress', 'no note yet');
  put(w.house, `rooms/${R}/tickets/${id}/closing.md`, 'The board shows late boats.\nhttps://example.com/board\n'); stage(w, id, 'learned');
  const [i] = items(); assert.equal(i.status, 'done'); assert.equal(i.closeNote, 'The board shows late boats.'); assert.equal(i.links[0].ref, 'https://example.com/board');
  const copy = path.join(w.house, `rooms/${R}/code/.work`); fs.mkdirSync(path.join(copy, id), { recursive: true }); put(w.house, `rooms/${R}/code/.work/${R}-2/unsaved.txt`, 'x');
  w.later(50 * MIN); await tick(); assert.equal(cli(w).length, 1); assert.deepEqual(fs.readdirSync(copy), [`${R}-2`], 'only the empty copy goes'); w.later(20 * MIN); await tick(); assert.equal(cli(w).length, 0); assert.deepEqual(readState().sessions, {});
});
test('a program that a helper left running does not keep a finished session open; somebody writing in it does', async t => {
  const w = setup(t); make(); const id = `${R}-1`; put(w.house, `rooms/${R}/tickets/${id}/closing.md`, 'Done.\n'); stage(w, id, 'learned'); state(w, 1, 'working');
  w.later(70 * MIN); await tick(); assert.equal(cli(w).length, 1, 'at work itself'); w.set(d => { d.agents.find(a => a.orcaSessionId === 'cli-1').mainAgentState = 'done'; }); await tick(); assert.equal(cli(w).length, 0);
});
test('an issue becomes one ticket, whichever way it is asked for, and is found again', t => {
  const w = setup(t); change(s => { s.orders = { 7: { title: 'Show the tide', body: 'On the same board' } }; });
  assert.equal(bot.make(7, R).made, true); assert.equal(bot.make(7, R).made, false); assert.equal(bot.make(7).made, false); assert.match(read(w, `${R}-1`, 'ticket.md'), /from: issue #7/);
});
test('closing time parks a session at work and wakes it the next morning', async t => {
  const w = setup(t, '2026-12-25T18:00:00'); make(); stage(w, `${R}-1`, 'work'); change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW) }; }); await tick(); assert.match(mails(w).at(-1).at(-1), /^Closing time/);
  state(w, 1, 'done'); w.clock('2026-12-26T08:30:00'); await tick(); assert.match(mails(w).at(-1).at(-1), /open again/);
});
test('a note to be looked into: his question, their words, and the finding goes to the phone and back to the note', async t => {
  const N = 'research', w = setup(t); put(w.house, `rooms/${N}/charter.md`, 'For: questions\nKind: research\n'); put(w.house, `rooms/${N}/.claude/settings.json`, '{}'); w.issue(4, { title: 'tide clocks??', body: 'saw one in a shop' }); await tick();
  const { item } = bot.make(4, N, { title: 'Is a tide clock worth making?', wanted: 'A project idea.', done: 'Yes or no, and the first step' }), f = path.join(w.house, 'rooms', N, 'tickets', item.uid), text = fs.readFileSync(path.join(f, 'ticket.md'), 'utf8'); assert.match(text, /title: Is a tide clock worth making\?[\s\S]*A project idea\.\n\nTheir note, word for word:\ntide clocks\?\?\nsaw one in a shop[\s\S]*Asked for as done: Yes or no/);
  put(w.house, `rooms/${N}/tickets/${item.uid}/result/answer.md`, 'No, three good ones exist.\n\nHow sure: fairly.\nhttps://example.com/t\n'); put(w.house, `rooms/${N}/tickets/${item.uid}/closing.md`, 'No.\n'); fs.writeFileSync(path.join(f, 'ticket.md'), text.replace(/^stage: .*$/m, 'stage: learned')); const n = new Date(process.env.RUNNING_NOW); for (const x of [path.join(f, 'closing.md'), f]) fs.utimesSync(x, n, n);
  await tick(); assert.match(bot.next(), /You left a note, and it was looked into: Is a tide clock worth making\?\n\nNo, three good ones exist[\s\S]*make something of it, keep it for later, or let it go\?/); const i = w.get().issues[0]; assert.equal(i.state, 'CLOSED'); assert.match(i.comments[0].body, /^Done\.\nNo, three good ones exist[\s\S]*example\.com\/t/);
});
test('an answer from the research room reaches the user by itself, once, at night only if they just asked', async t => {
  const N = 'research', w = setup(t, '2026-12-25T22:30:00'); put(w.house, `rooms/${N}/charter.md`, 'For: questions\nKind: research\n'); put(w.house, `rooms/${N}/.claude/settings.json`, '{}');
  const end = n => { const d = `rooms/${N}/tickets/${N}-${n}`; put(w.house, `${d}/result/answer.md`, `Seldom, no ${n}.\n\nHow sure: fairly sure.\nhttps://example.com/bells\n`); put(w.house, `${d}/closing.md`, 'Seldom.\n'); const f = path.join(w.house, d, 'ticket.md'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^stage: .*$/m, 'stage: learned')); for (const x of ['closing.md']) fs.utimesSync(path.join(w.house, d, x), new Date(process.env.RUNNING_NOW), new Date(process.env.RUNNING_NOW)); fs.utimesSync(path.join(w.house, d), new Date(process.env.RUNNING_NOW), new Date(process.env.RUNNING_NOW)); };
  const i = desk.create(N, { title: 'Why do bells crack?', size: 'small' }); assert.ok(!desk.found(desk.one(i.uid))); end(1); assert.match(desk.found(desk.one(i.uid)), /^Seldom/);
  assert.equal(await tick(), true); const said = bot.next(); assert.match(said, /-----\nYou asked: Why do bells crack\?\n\nSeldom, no 1\.[\s\S]*example\.com\/bells\n-----/); bot.delivered(readState().queue.map(q => q.id)); w.later(5 * MIN); assert.equal(await tick(), false, 'once');
  const { asleep } = await import('./tick.mjs'), late = new Date('2026-12-25T23:30:00').getTime(); assert.equal(asleep({ kind: 'answer', at: late, asked: late - 10 * MIN }, {}, late), false); assert.equal(asleep({ kind: 'answer', at: late, asked: late - 2 * HOUR }, {}, late), true);
  make(); stage(w, `${R}-1`, 'learned'); put(w.house, `rooms/${R}/tickets/${R}-1/result/answer.md`, 'x'); assert.ok(!desk.found(desk.one(`${R}-1`)), 'other rooms wait for the evening');
});
test('the librarian\'s finished session is closed after an hour; one at work, or anybody else\'s, stays', t => {
  const w = setup(t), h = Date.parse(process.env.RUNNING_NOW); w.set(d => { d.terminals = ['a', 'b', 'c'].map(x => ({ handle: 'h' + x, tabId: 't' + x, title: x, worktreePath: 'C:/l' })); });
  const a = (x, at, state, ago) => ({ kind: 'terminal', worktreeId: `x::C:\\house\\${at}`, paneKey: `t${x}:1`, state, updatedAt: h - ago * MIN });
  desk.clear([a('a', 'staff\\librarian', 'done', 59), a('b', 'staff\\librarian', 'working', 90), a('c', 'rooms\\librarian', 'done', 90)]); assert.equal(cli(w).length, 3); desk.clear([a('a', 'staff\\librarian', 'done', 61)]); assert.deepEqual(cli(w).map(t => t.tabId), ['tb', 'tc']);
  // Seen live: after a restart Orca shows the tab, but no session in it any more. One that is only starting has not ended.
  w.set(d => { d.terminals = [['d', 'staff\\librarian', 'exited'], ['e', 'staff\\librarian', undefined], ['f', 'rooms\\shop', 'exited']].map(([x, p, verdict]) => ({ handle: 'h' + x, tabId: 't' + x, title: x, worktreePath: 'C:\\house\\' + p, verdict })); });
  desk.clear([]); assert.deepEqual(cli(w).map(t => t.tabId), ['te', 'tf']);
});
