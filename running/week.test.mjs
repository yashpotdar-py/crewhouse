// Seven days, a look every quarter of an hour, and a pretend the assistant who reads whenever he is woken.
import test from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path';
import { world, put, bare, inProcess, MIN } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, make, startAnswer, delivered } from './bot.mjs';
import { readState } from './lib.mjs';

test('a simulated week: few messages, none at night, none twice', { timeout: 90_000 }, async t => {
  const w = world('2026-12-21T00:00:00', t); inProcess();
  bare(path.join(w.remotes, 'pictures-2026.git'));
  put(w.house, 'rooms/shop/charter.md', 'shop\n');
  const messages = [], wakes = Array(7).fill(0), count = Array(7).fill(0);
  const set = (n, o) => w.set(d => Object.assign(d.items[n - 1], o));
  const events = {
    '0 09:00': () => w.issue(1),
    '0 11:00': () => { set(1, { status: 'in_progress', owner: { name: 'shop' } }); w.agent(1, 'working'); },
    '1 10:00': () => { set(1, { status: 'needs_you', question: { eventId: 'q1', text: 'Blue or red?' } }); w.agent(1, 'done'); },
    '1 14:00': () => put(w.house, 'rooms/shop/odd.txt', ['sk', 'ant', 'api03', 'C'.repeat(30)].join('-')),
    '2 10:00': () => w.item({ createdAt: Date.parse(process.env.RUNNING_NOW) }),
    '3 11:00': () => set(1, { status: 'done', question: null, closedAt: Date.parse(process.env.RUNNING_NOW), closeNote: 'Blue it is.' }),
    '4 10:00': () => { set(2, { status: 'in_progress' }); w.agent(2, 'done'); },
    '5 23:00': () => w.issue(2),
  };
  for (let i = 0; i < 7 * 96; i++) {
    const d = Math.floor(i / 96), hm = new Date(process.env.RUNNING_NOW).toTimeString().slice(0, 5);
    events[`${d} ${hm}`]?.();
    if (await tick()) {
      wakes[d]++;
      const text = next();
      const order = /bot\.mjs" make (\d+)/.exec(text); if (order) make(Number(order[1]));
      if (/may-start/.test(text)) startAnswer();
      const said = /-----\n([\s\S]*)\n-----/.exec(text)?.[1];
      if (said) { count[d]++; messages.push({ d, hm, said }); }
      delivered(readState().queue.filter(q => q.given).map(q => q.id));
    }
    w.later(15 * MIN);
  }
  t.diagnostic(`messages per day: ${count.join(' ')}; wakings per day: ${wakes.join(' ')}; messages at: ${messages.map(m => `${m.d}/${m.hm}`).join(' ')}`);
  assert.deepEqual(messages.filter(m => m.hm >= '22:00' || m.hm < '07:30'), [], 'none at night');
  assert.ok(!messages.some(m => /damaged|Nothing was watched/.test(m.said)), 'the state always fits');
  assert.equal(new Set(messages.map(m => m.said)).size, messages.length, 'none twice');
  assert.equal(messages.filter(m => /^Held back/m.test(m.said)).length, 1, 'the alarm once');
  assert.ok(Math.max(...count) <= 4); assert.ok(Math.max(...wakes) <= 8);
});
