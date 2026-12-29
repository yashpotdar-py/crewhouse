import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { T, base, calls, items, git, make, build, PLAN, judge, small, ready, count } from './ticket-world.mjs';

test('stopped at any write, and told to go on: the ticket still arrives', () => {
  const real = { append: fs.appendFileSync, rename: fs.renameSync }; let left = Infinity; const guard = f => (...a) => { if (left-- <= 0) { left = Infinity; throw new Error('power cut'); } return f(...a); };
  fs.appendFileSync = guard(real.append); fs.renameSync = guard(real.rename);
  try {
    let done = false;
    for (let cut = 0; !done && cut < 60; cut++) {
      const n = count(); items[n] = { number: n, title: 'Cut', description: 'x\nSize: normal\nFor: a guest', status: 'planned', assignee: { kind: 'bot', name: 'inn' } }; const room = path.join(base, 'rooms/inn'), dir = path.join(room, 'tickets', `inn-${n}`), x = { room, dir, put: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }, get: f => fs.readFileSync(path.join(dir, f), 'utf8') };
      fs.mkdirSync(room, { recursive: true }); fs.writeFileSync(path.join(room, 'charter.md'), 'x'); left = cut; let round = 0, out = '', turns = 0, stopped = false;
      // The Lead: does what is printed; after a power cut only "open" again.
      const run = f => { try { out = f(); } catch (e) { if (e.message !== 'power cut') throw e; stopped = true; out = T.open(String(items[n].number)); } }; run(() => T.open(String(n)));
      while (!/^Finished/.test(out)) { assert.ok(++turns < 30, `cut ${cut} goes round in circles: ${out}`); const role = /^Call: ([a-z]+)/m.exec(out)?.[1]; const keep = left; left = Infinity;
        if (role === 'advocate') { if (!fs.existsSync(path.join(dir, 'person.md'))) x.put('person.md', 'p'); else x.put('person-verdict.md', `PERSON: PASS\nWork: ${git(path.join(room, 'code'), 'rev-parse', '--short', `ticket/inn-${n}`)}\n`); }
        if (role === 'planner') ready(x, PLAN); if (role === 'engineer') build(x, `work ${n} ${++round}`); if (role === 'reviewer') judge(x, /round: 1/.test(x.get('ticket.md')) ? 'FAIL' : 'PASS'); left = keep;
        if (role) run(() => T.back(dir, role)); else if (/serve /.test(out)) run(() => T.serve(dir)); else if (/^(PASSED|Served)/m.test(out)) run(() => T.learned(dir, 'nothing')); else assert.fail(`cut ${cut}: ${out}`); }
      assert.equal(fs.readFileSync(path.join(room, 'code/a.txt'), 'utf8'), `work ${n} ${round}`); assert.match(x.get('ticket.md'), /round: 2/, `cut ${cut}`); if (!stopped) done = true; left = Infinity;
    }
    assert.ok(done, 'every write was cut once');
  } finally { fs.appendFileSync = real.append; fs.renameSync = real.rename; }
});

