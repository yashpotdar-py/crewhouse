// The project's own check at the engineer's return, and the second look after a repair.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
process.env.HOUSE_CHECK_LIMIT = '3000';
const { T, make, build, judge, small, git, ready, PLAN } = await import('./ticket-world.mjs'); const { projectCheck } = await import('../again.mjs');
const start = room => { const x = make('Size: small\nFor: nobody', room); small(x); T.next(x.dir); return x; };
const copyOf = x => path.join(x.room, 'code', '.work', path.basename(x.dir));
const many = n => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n') + '\n';

test('a project without CHECK is sent back once, then goes on', () => {
  const x = start('no-check'); build(x, 'one'); fs.rmSync(path.join(copyOf(x), 'CHECK')); git(copyOf(x), 'commit', '-qam', 'gone');
  assert.match(T.back(x.dir, 'engineer'), /NOT FINISHED: the project has no check of its own/); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/);
});
test('while the check fails nobody is asked to look; after three times the reviewer decides', () => {
  const x = start('red-check'), c = copyOf(x); build(x, 'one'); fs.writeFileSync(path.join(c, 'CHECK'), 'node t.mjs\n'); build(x, 'console.log("the fifth lamp is dark"); process.exit(1)', 't.mjs');
  for (let i = 0; i < 3; i++) assert.match(T.back(x.dir, 'engineer'), /NOT FINISHED: the project's own check fails[\s\S]*the fifth lamp is dark/);
  assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/);
});
test('a check that passes lets the work through, and one that leaves files behind does not', () => {
  const x = start('green-check'), c = copyOf(x); build(x, 'one'); fs.writeFileSync(path.join(c, 'CHECK'), 'node t.mjs\nOpen a.txt.\n'); build(x, 'import fs from "node:fs"; fs.writeFileSync("left.txt", "x")', 't.mjs');
  assert.match(T.back(x.dir, 'engineer'), /leaves files behind[\s\S]*left\.txt/); fs.rmSync(path.join(c, 'left.txt')); build(x, 'console.log("ok")', 't.mjs'); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/);
});
test('CHECK runs test runners only, without a shell, and not for ever', () => {
  const x = start('odd-check'), c = copyOf(x); build(x, 'setTimeout(() => {}, 60000)', 't.mjs'); const says = l => { fs.writeFileSync(path.join(c, 'CHECK'), l + '\n'); return projectCheck(c)?.why || 'fine'; };
  for (const l of ['git push', 'node t.mjs && git push', 'node -e "1"', 'node --eval 1', 'node -p 1', 'node ../../x.mjs', 'node C:/x.mjs', 'node /x.mjs', 'npm publish', 'npm run a; b', 'curl x', 'node --import ./x.mjs t.mjs', 'node -r ./x t.mjs', 'python -c 1', 'cargo publish', 'none:', 'node t.mjs | more', 'node --require=./x t.mjs']) assert.match(says(l), /not a command this script runs/, l);
  assert.match(says('node t.mjs'), /not done after 3 seconds/); assert.equal(says('none: a picture'), 'fine'); assert.equal(projectCheck(path.join(c, 'nowhere')).missing, true);
});
test('keys in the environment do not reach the check', () => {
  const x = start('key-check'), c = copyOf(x); build(x, 'process.exit(Object.keys(process.env).some(k => /TOKEN/.test(k)) ? 1 : 0)', 't.mjs'); fs.writeFileSync(path.join(c, 'CHECK'), 'node t.mjs\n');
  process.env.MADE_UP_TOKEN = 'x'; try { assert.equal(projectCheck(c), null); } finally { delete process.env.MADE_UP_TOKEN; }
});
test('after a small repair the next reviewer is told what changed, with the old verdict kept', () => {
  const x = start('small-repair'); build(x, many(100)); const old = git(copyOf(x), 'rev-parse', '--short=12', 'HEAD'); T.back(x.dir, 'engineer'); assert.ok(!fs.existsSync(path.join(x.dir, 'repair.md')));
  judge(x, 'FAIL'); T.back(x.dir, 'reviewer'); build(x, many(100) + 'mended\n'); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/);
  const r = x.get('repair.md'), now = git(copyOf(x), 'rev-parse', '--short=12', 'HEAD'); for (const w of [`Before: ${old}, FAIL`, `Now: ${now}`, 'the reviewer found something to repair', '- a.txt +1 -0', `diff ${old} ${now}`]) assert.ok(r.includes(w), `${w}\n${r}`);
  assert.match(x.get(`proof/reviews/${old}.md`), /^VERDICT: FAIL/);
});
test('a mended flaw is named to the next reviewer', () => {
  const x = start('mended'); build(x, many(100)); T.back(x.dir, 'engineer'); judge(x, 'PASS'); T.back(x.dir, 'reviewer'); T.mend(x.dir, 'the lamp can be told from the toaster'); build(x, many(101)); T.back(x.dir, 'engineer');
  assert.match(x.get('repair.md'), /, PASS\. [\s\S]*Sent back for: the lamp can be told from the toaster/);
});
test('a large repair gets a full look, and an old repair.md does not stay to mislead', () => {
  const x = start('large-repair'); build(x, many(100)); T.back(x.dir, 'engineer'); judge(x, 'FAIL'); T.back(x.dir, 'reviewer'); x.put('repair.md', 'old'); build(x, many(100).replaceAll('line', 'row')); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/); assert.ok(!fs.existsSync(path.join(x.dir, 'repair.md')));
});
test('a review that was sent back is done again in full', () => {
  const x = start('redone'); build(x, many(100)); T.back(x.dir, 'engineer'); judge(x, 'PASS'); fs.rmSync(path.join(x.dir, 'proof/a.txt')); T.back(x.dir, 'reviewer'); assert.match(T.serve(x.dir), /RETURNED[\s\S]*Call: reviewer/); assert.ok(!fs.existsSync(path.join(x.dir, 'repair.md')));
});
const show = (room, look = 'LOOK: showpiece\n') => { const x = make('Size: normal\nFor: nobody', room); T.next(x.dir); ready(x, PLAN, look); T.back(x.dir, 'planner'); build(x, 'one'); fs.writeFileSync(path.join(copyOf(x), 'CHECK'), 'node t.mjs\n'); build(x, 'console.log("ok")', 't.mjs'); return x; };
test('a showpiece gets one polish after the building and before the review; its changes are saved', () => {
  const x = show('show-one'), c = copyOf(x); assert.match(T.back(x.dir, 'engineer'), /Call: advocate[^\n]*"look"/); assert.match(T.back(x.dir, 'advocate'), /NOT FINISHED: there is no looks\.md/);
  x.put('looks.md', 'Nobody is in it. 6 of 10'); assert.match(T.back(x.dir, 'advocate'), /Call: designer[^\n]*polish/);
  fs.writeFileSync(path.join(c, 'a.txt'), 'finer'); const old = git(c, 'rev-parse', 'HEAD'); assert.match(T.back(x.dir, 'designer'), /Call: reviewer/); assert.notEqual(git(c, 'rev-parse', 'HEAD'), old); assert.equal(git(c, 'status', '--porcelain'), '');
  judge(x, 'FAIL'); T.back(x.dir, 'reviewer'); build(x, 'mended'); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/);
});
test('everything else goes straight to the review', () => { const x = show('show-none', ''); assert.match(T.back(x.dir, 'engineer'), /Call: reviewer/); });
test('a polish that breaks the tests is sent back twice, then put aside, and the work goes on as it was', () => {
  const x = show('show-red'), c = copyOf(x); T.back(x.dir, 'engineer'); x.put('looks.md', '6 of 10'); T.back(x.dir, 'advocate'); const old = git(c, 'rev-parse', 'HEAD'); fs.writeFileSync(path.join(c, 't.mjs'), 'process.exit(1)');
  for (let i = 0; i < 2; i++) assert.match(T.back(x.dir, 'designer'), /NOT FINISHED: after the polish/);
  assert.match(T.back(x.dir, 'designer'), /Call: reviewer/); assert.equal(git(c, 'rev-parse', 'HEAD'), old); assert.equal(git(c, 'status', '--porcelain'), ''); assert.match(git(c, 'stash', 'list'), /polish that broke the tests/);
});
