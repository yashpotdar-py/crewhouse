import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, claude, put, HOUR, MIN } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, make, startAnswer, delivered } from './bot.mjs';
import { served } from './views.mjs';
import { quota, mayStart, rank } from './quota.mjs';
import { readState, change } from './lib.mjs';

const ticks = async (w, ms, n) => { for (let i = 0; i < n; i++) { w.later(ms); await tick(); } };
const sent = w => w.get().sent;
// What the assistant does: read, then confirm as his last step.
const hear = () => { const text = next(); delivered(readState().queue.filter(q => q.given).map(q => q.id)); return text; };
const stuck = () => readState().queue.filter(q => q.kind === 'stuck');
// Morning already said, so only what the test causes is waiting.
const quiet = () => change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; });

test('no network: the door says so, and tries again', async t => {
  const w = world(undefined, t); quiet(); w.issue(1); w.set(d => { d.ghDown = true; });
  await tick(); assert.match(readState().problems.door, /connecting/); assert.equal(w.get().items.length, 0);
  w.set(d => { d.ghDown = false; }); await tick(); assert.equal(readState().problems.door, undefined); assert.equal(readState().queue.filter(q => q.kind === 'order').length, 1);
});

test('morning and evening are right when nothing happened, and say so when tickets cannot be read', async t => {
  const w = world('2026-12-25T07:30:00', t);
  assert.equal(await tick(), true);
  const morning = hear();
  assert.match(morning, /Good morning, Friday 25 December/); assert.match(morning, /Nothing needs you/); assert.match(morning, /80% of this 5-hour block, 70% of the week/);
  assert.equal(await tick(), false, 'said once');
  w.clock('2026-12-25T19:05:00'); await tick(); const evening = hear();
  assert.match(evening, /Good evening[\s\S]*Nothing needs you/); assert.match(evening, /Backup: done at/);
  w.clock('2026-12-26T07:30:00'); w.set(d => { d.orcaDown = true; }); await tick(); const blind = hear();
  assert.match(blind, /could not read the tickets/); assert.doesNotMatch(blind, /Nothing needs you/);
});

test('the morning message carries the question and the result with its place', async t => {
  const w = world('2026-12-25T07:30:00', t); const at = Date.parse('2026-12-25T02:00:00');
  w.item({ title: 'Contact form sends a real message', status: 'needs_you', question: { eventId: 'e', text: 'May messages be stored outside?\n   - No (recommended)\n   - Yes' } });
  w.item({ title: 'Split the bill page', status: 'done', closedAt: at, closeNote: 'Open it and type the total.', links: [{ kind: 'url', ref: 'https://example.com/split' }] });
  w.item({ title: 'Kitchen list', status: 'planned', owner: { name: 'assistant' } });
  await tick(); const text = hear();
  for (const re of [/1\. Contact form/, /May messages be stored outside\?/, /Split the bill page/, /https:\/\/example\.com\/split/, /Ready to start:\n- Kitchen list/]) assert.match(text, re);
  assert.match(text, /answer 1: orca orchestration send --to bot:shop --item 1 /);
});

test('closing time: asks work to stop, waits, backs up, and only then says safe; carries on next day', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet();
  w.item({ status: 'in_progress', title: 'Long job' }); w.agent(1, 'working');
  change(s => { s.closing = { at: Date.now() && Date.parse(process.env.RUNNING_NOW) }; });
  await tick(); assert.match(sent(w)[0].join(' '), /Closing time/); assert.equal(readState().queue.length, 0, 'still working');
  assert.match(startAnswer(), /^NO: it is closing time/);
  w.agent(1, 'done'); await ticks(w, 5 * MIN, 2);
  assert.match(hear(), /Safe to turn off/);
  await ticks(w, 30 * MIN, 2); assert.equal(sent(w).length, 1, 'parked work is not a stall');
  w.clock('2026-12-26T08:00:00'); await tick();
  assert.match(sent(w)[1].join(' '), /carry on/); assert.equal(readState().closing, undefined);
});

test('closing time: an item its bot set to waiting is carried on too; one answered or done meanwhile is not', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet();
  for (const n of [1, 2, 3]) { w.item({ status: 'in_progress', title: `Job ${n}` }); w.agent(n, 'working'); }
  change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW) }; }); await tick();
  w.set(d => { d.items[0].status = 'waiting'; d.items[1].status = 'done'; d.items[2].status = 'needs_you'; }); for (const n of [1, 2, 3]) w.agent(n, 'done');
  const before = sent(w).length; w.clock('2026-12-26T08:00:00'); await tick();
  const told = sent(w).slice(before).map(x => x.join(' ')).filter(x => /carry on/.test(x)); assert.equal(told.length, 1); assert.match(told[0], /--item 1 |chat-1/);
});

test('closing time never says safe when the backup failed', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet();
  w.config(c => { c.mainRemote = path.join(w.root, 'nowhere.git'); });
  change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW) }; });
  await tick(); await tick(); const text = hear();
  assert.match(text, /NOT all safe yet/); assert.doesNotMatch(text, /Safe to turn off/);
});

test('wakings nobody answers slow down to once an hour', async t => {
  const w = world(undefined, t); quiet(); w.issue(1);
  const woke = [];
  for (let i = 0; i < 6; i++) { woke.push(await tick()); w.later(5 * MIN); }
  assert.deepEqual(woke, [true, true, true, false, false, false]);
  w.later(HOUR); assert.equal(await tick(), true);
});

test('closing time with the connection gone: tried again at each look, and safe is said once it worked', async t => {
  const w = world('2026-12-25T18:00:00', t); quiet(); const good = w.cfg.mainRemote;
  w.config(c => { c.mainRemote = path.join(w.root, 'nowhere.git'); }); change(s => { s.closing = { at: Date.parse(process.env.RUNNING_NOW) }; });
  await tick(); assert.match(hear(), /NOT all safe yet/); w.later(5 * MIN); assert.equal(await tick(), false, 'the same news is not told twice');
  w.config(c => { c.mainRemote = good; }); w.later(5 * MIN); await tick(); assert.match(hear(), /Safe to turn off/);
});

test('a message is delivered only when confirmed: offered once more, marked again, never a third time', async t => {
  const w = world('2026-12-25T07:30:00', t);
  await tick();
  const first = next(); assert.doesNotMatch(first, /again/); assert.doesNotMatch(first, /delivered/, 'a message is looked up, not claimed');
  w.later(5 * MIN); assert.equal(await tick(), false, 'his run may still be going');
  w.later(10 * MIN); assert.equal(await tick(), true);
  assert.match(next(), /Sending this again[^\n]*\nGood morning/);
  w.later(HOUR); assert.equal(await tick(), false); assert.match(next(), /Nothing to do/);
  w.clock('2026-12-25T19:05:00'); await tick(); hear(); w.later(HOUR); assert.match(next(), /Nothing to do/, 'confirmed once, never again');
});

test('a message counts as said only when it stands in the chat; one skipped comes again at the next look', async t => {
  const w = world('2026-12-25T07:30:00', t);
  const ask = { kind: 'message', role: 'user', text: 'Run: node C:/x/running/bot.mjs next  and do exactly what it prints.' }, says = text => ({ kind: 'message', role: 'assistant', text });
  const chat = (state, ...entries) => { w.agent('m', state, { workspace: 'assistant' }); w.set(d => { d.chats = { 'chat-m': entries }; }); };
  await tick(); let text = next(); const words = () => text.split('-----\n')[1].trim();
  chat('working', says(words()), ask); w.later(5 * MIN); assert.equal(await tick(), false, 'still writing, and the words before this run are an older message');
  chat('done', says(words()), ask, says('NO_REPLY')); w.later(5 * MIN); assert.equal(await tick(), true, 'he ended without saying it');
  text = next(); assert.match(text, /Good morning/); assert.doesNotMatch(text, /Sending this again/);
  chat('done', ask, says('**' + words().replace('\n', '**\n')), { kind: 'message', role: 'user', text: 'thanks' }, says('Fine.')); w.later(5 * MIN); assert.equal(await tick(), false);
  assert.equal(readState().queue.length, 0); assert.ok(readState().seenAt); w.later(HOUR); assert.equal(await tick(), false); assert.match(next(), /Nothing to do/);
});

test('usage figures gone old while nobody looks do not leave waiting work asleep', async t => {
  const w = world('2026-12-25T16:00:00', t); quiet();
  w.item({ status: 'planned', owner: { name: 'assistant' }, createdAt: 0 });
  w.set(d => { d.claudeOverride = claude(10, 10, 0); }); w.clock('2026-12-25T16:00:00');
  assert.equal(await tick(), true); assert.equal(readState().queue[0].kind, 'start');
});

test('a result is given as something a phone can open', t => {
  const w = world(undefined, t); w.config(c => { c.mainRemote = 'git@github.com:me/house.git'; });
  const at = 'rooms/shop/tickets/shop-1';
  const i = { bot: 'shop', number: 1, links: [] };
  put(w.house, `${at}/result/hours.html`, '<h1>hours</h1>');
  assert.match(served(i, {}), /^On the laptop: .*hours\.html$/);
  put(w.house, `${at}/walk/first screen.png`, 'png');
  const backup = { main: [], pictures: { [`${at}/walk/first screen.png`]: `git@github.com:me/pics-2026.git|12/${at}/walk/first screen.png` } };
  assert.equal(served(i, backup), 'Picture: https://github.com/me/pics-2026/blob/main/12/rooms/shop/tickets/shop-1/walk/first%20screen.png');
  put(w.house, `${at}/result/note.md`, 'Open Monday to Friday, 9 to 5.\n');
  assert.equal(served(i, backup), 'Open Monday to Friday, 9 to 5.');
  put(w.house, `${at}/result/note.md`, 'long '.repeat(300));
  assert.equal(served({ ...i, number: 2 }, backup), '');
  assert.match(served({ ...i, links: [{ kind: 'file', ref: path.join(w.house, at, 'result/note.md') }] }, { main: [`${at}/result/note.md`] }), /^Read it: https:\/\/github\.com\/me\/house\/blob\/backup\/.*note\.md$/);
});

test('as a precheck it exits 1 when there is nothing for a model, 0 when there is', t => {
  const w = world('2026-12-25T16:00:00', t);
  const script = fileURLToPath(new URL('./tick.mjs', import.meta.url));
  const code = () => { try { execFileSync(process.execPath, [script], { stdio: 'pipe' }); return 0; } catch (e) { return e.status; } };
  change(s => { s.morning = '2026-12-25'; });
  assert.equal(code(), 1);
  w.issue(1); assert.equal(code(), 0);
});

test('after a full day only the four newest served tickets stand in the message, the rest is a number', async t => {
  const w = world('2026-12-25T19:05:00', t), at = Date.parse(process.env.RUNNING_NOW);
  for (let n = 1; n <= 9; n++) w.item({ status: 'done', title: `Job ${n}`, closedAt: at - (10 - n) * MIN, closeNote: 'Ready.' });
  await tick(); const text = hear(); for (const n of [6, 7, 8, 9]) assert.match(text, new RegExp(`- Job ${n}\\n`)); assert.doesNotMatch(text, /Job [1-5]\b/); assert.match(text, /and 5 more, in Orca/); assert.ok(text.indexOf('Job 9') < text.indexOf('Job 6'));
});
