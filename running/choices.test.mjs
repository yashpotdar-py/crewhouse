// What setup lets a person choose: no backup, no notes on GitHub, an account without usage figures, other hours, a backup in a folder.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { world, put, inProcess, git } from './pretend/world.mjs'; import { tick } from './tick.mjs'; import { next } from './bot.mjs'; import * as B from './bot.mjs'; import { backup, stamp } from './backup.mjs'; import { quota, mayStart } from './quota.mjs'; import { summary } from './views.mjs'; import { readState, change, now } from './lib.mjs';
const view = kind => summary(kind, { all: [], agents: [], q: quota(), state: readState(), backup: readState().backup, since: 0 }).text;

test('nothing connected: no word to GitHub, nothing leaves, and closing time still ends in "safe", in true words', async t => {
  const w = world('2026-12-25T18:00:00', t); inProcess(); w.config(c => { for (const k of ['owner', 'repo', 'mainRemote', 'codeRemote', 'pictureRemote']) c[k] = null; }); w.issue(1);
  await tick(); assert.ok(!w.get().sent.length); assert.deepEqual(readState().orders, {}); assert.equal(readState().problems.door, undefined); assert.equal(backup().off, true); assert.equal(stamp(), 'off'); assert.equal(git(w.cfg.mainRemote || path.join(w.remotes, 'main.git'), 'for-each-ref'), '');
  change(s => { s.closing = { at: now().getTime(), again: 0 }; }); w.later(60_000); await tick(); const out = next(); assert.match(out, /Safe to turn off\. Work is saved on this laptop; the backup is off\./); assert.doesNotMatch(out, /backed up/);
  assert.match(view('now'), /Backup: off\. Everything is on this laptop only\./); assert.doesNotMatch(view('evening'), /Backup/);
});
test('an account that shows no usage figures: work starts all the same, three at most', t => {
  const w = world(undefined, t); inProcess(); w.set(d => { d.claudeOverride = null; d.claude = null; }); assert.equal(mayStart({ all: [], agents: [], chief: 'assistant' }).yes, false, 'unknown is no by itself');
  w.config(c => { c.allowance = false; }); assert.equal(mayStart({ all: [], agents: [], chief: 'assistant' }).yes, true); assert.doesNotMatch(view('now'), /allowance/i);
  const all = [1, 2, 3].map(n => ({ uid: `u${n}`, bot: 'shop', number: n, status: 'in_progress', chat: { id: `c${n}` }, links: [] })), agents = [1, 2, 3].map(n => ({ orcaSessionId: `c${n}`, state: 'working', kind: 'chat' })); assert.match(mayStart({ all, agents, chief: 'assistant' }).why, /3 are already/);
});
test('office hours: the messages keep to them', async t => {
  const w = world('2026-12-28T08:30:00', t); inProcess(); w.config(c => { c.hours = { morning: '09:00', evening: '17:30', night: '19:00' }; }); const kinds = () => readState().queue.map(q => q.kind);
  await tick(); assert.ok(!kinds().includes('morning'), 'before nine nothing is said'); w.clock('2026-12-28T09:01:00'); await tick(); assert.ok(kinds().includes('morning'));
  w.clock('2026-12-28T17:20:00'); await tick(); assert.ok(!kinds().includes('evening')); w.clock('2026-12-28T17:31:00'); await tick(); assert.ok(kinds().includes('evening')); assert.match(next(), /Good evening/);
});
test('a backup in a folder: made the first time, complete, and a drive that is not there is named', t => {
  const w = world(undefined, t); inProcess(); const to = path.join(w.root, 'drive', 'copy').replace(/\\/g, '/'); w.config(c => { Object.assign(c, { owner: null, repo: null, makeFolders: true, mainRemote: `${to}/house.git`, codeRemote: `${to}/{room}-code.git`, pictureRemote: `${to}/pictures-{year}.git` }); });
  put(w.house, 'rooms/shop/tickets/shop-1/ticket.md', 'words'); put(w.house, 'rooms/shop/code/a.txt', 'code'); const r = backup(); assert.deepEqual(r.problems, []); assert.equal(git(`${to}/house.git`, 'show', 'backup:rooms/shop/tickets/shop-1/ticket.md'), 'words'); assert.match(git(`${to}/shop-code.git`, 'for-each-ref'), /unsaved\/main/);
  w.config(c => { c.mainRemote = 'Q:/nowhere/house.git'; }); if (!fs.existsSync('Q:/')) assert.ok(backup().problems.length);
});
