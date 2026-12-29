// A room that works in the terminal gets its page and its lock in its own folder, sealed, and the lock knows it there.
import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'seat test '))), root = path.join(base, 'house'), home = path.join(base, 'home'), bots = path.join(home, '.orca', 'bots');
process.env.HOUSE_ROOT = root; process.env.HOUSE_HOME = home; for (const d of ['gates', 'room-template', 'rules', 'crew', 'staff', 'running']) fs.cpSync(path.join(repo, d), path.join(root, d), { recursive: true, filter: p => path.basename(p) !== '.claude' });
fs.copyFileSync(path.join(repo, 'running/pretend/theme.json'), path.join(root, 'running/theme.json')); // the same names whatever the house is called
fs.mkdirSync(bots, { recursive: true }); const calls = []; globalThis.pretend = (n, a) => { calls.push(a.join(' ')); return '{"ok":true,"result":{}}'; };
const R = await import('./room.mjs'), { decide } = await import('../gates/lock.mjs'), seal = (...a) => spawnSync(process.execPath, [path.join(root, 'gates/seal.mjs'), ...a, '--root', root, '--bots', bots], { encoding: 'utf8' });
after(() => { seal('off'); fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); });
const N = 'choir', at = path.join(root, 'rooms', N), json = f => JSON.parse(fs.readFileSync(f, 'utf8'));

test('the session settings are those of the bots, and only add the page and the way of asking', () => {
  const { outputStyle, autoMemoryEnabled, skillOverrides, ...s } = json(path.join(repo, 'room-template/session-settings.json')), { defaultMode, ...permissions } = s.permissions; const bots = json(path.join(repo, 'room-template/bot-settings.json')); for (const e of ['SessionStart', 'UserPromptSubmit']) { assert.match(bots.hooks[e][0].hooks[0].args[0], /running\/mind\.mjs$/); delete bots.hooks[e]; } // only the assistant has a chat to remember
  assert.deepEqual({ ...s, permissions }, bots); assert.deepEqual(Object.values(skillOverrides), ["off", "off", "off"]); assert.deepEqual([outputStyle, autoMemoryEnabled, defaultMode], ['lead', false, 'default']);
});
test('seat: page, lock and workspace; the list says how to reach it; the seal closes over it', () => {
  R.found(N, 'build', 'Sheet music'); assert.throws(() => R.seat('none'), /no room/); assert.match(R.seat(N), /works in the terminal now\.$/);
  const page = fs.readFileSync(path.join(at, '.claude/output-styles/lead.md'), 'utf8'); assert.match(page, /^---\nname: lead\n[\s\S]*# project lead of choir[\s\S]*Sheet music/); assert.ok(!page.includes('{{'));
  assert.ok(calls.some(c => /worktree set .*--display-name Choir/.test(c)), calls.join('\n')); assert.match(R.list(), /choir: Sheet music \(ready, works in the terminal/); assert.deepEqual(R.dress(), []);
  const old = path.join(bots, N, '.claude'); fs.mkdirSync(old, { recursive: true }); fs.writeFileSync(path.join(old, 'settings.json'), '{}');
  const on = seal('on'); assert.equal(on.status, 0, on.stdout + on.stderr);
  for (const f of ['.claude/settings.json', '.claude/settings.local.json', '.claude/output-styles/lead.md']) assert.throws(() => fs.writeFileSync(path.join(at, f), '{}'), e => ['EPERM', 'EACCES'].includes(e.code), f);
  fs.rmSync(path.join(bots, N), { recursive: true }); assert.ok(!fs.existsSync(path.join(bots, N)), 'the old bot can go while the seal is on'); assert.throws(() => fs.renameSync(at, at + 'x')); fs.writeFileSync(path.join(at, 'tickets/note.md'), 'x'); fs.renameSync(path.join(at, 'tickets/note.md'), path.join(at, 'tickets/b.md')); fs.rmSync(path.join(at, 'tickets/b.md'));
  assert.equal(seal('off').status, 0); fs.writeFileSync(path.join(at, 'x.md'), 'x');
});
test('the lock knows the session by its folder: its own room yes, others and its own settings no', () => {
  for (const d of ['gates', 'crew']) fs.mkdirSync(path.join(root, d), { recursive: true }); fs.mkdirSync(path.join(root, 'rooms/other'), { recursive: true }); fs.writeFileSync(path.join(root, 'rooms/other/a.md'), 'x');
  const ctx = { house: root, home, temp: fs.realpathSync.native(os.tmpdir()), project: at, cfg: json(path.join(root, 'gates/lock.json')) }, L = root.replace(/\\/g, '/'), run = (tool, input, role) => decide({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: at, ...(role && { agent_type: role }) }, ctx).verdict;
  assert.equal(run('Bash', { command: `node "${L}/crew/ticket.mjs" open ${N}-1` }), 'allow'); assert.equal(run('Read', { file_path: path.join(at, 'charter.md') }), 'allow'); assert.equal(run('Write', { file_path: path.join(at, 'tickets', `${N}-1`, 'note.md'), content: 'x' }), 'allow');
  for (const [t, i] of [['Read', { file_path: path.join(root, 'rooms/other/a.md') }], ['Write', { file_path: path.join(at, '.claude/settings.json'), content: '{}' }], ['Write', { file_path: path.join(at, 'CLAUDE.md'), content: 'x' }], ['Bash', { command: `node "${L}/running/bot.mjs" view` }], ['Bash', { command: 'git push' }], ['Bash', { command: 'orca terminal send --text y --enter' }]]) assert.notEqual(run(t, i), 'allow', JSON.stringify(i));
  assert.notEqual(run('Read', { file_path: path.join(root, 'rooms/other/a.md') }, 'engineer'), 'allow'); assert.notEqual(run('Write', { file_path: path.join(at, 'CLAUDE.md'), content: 'x' }, 'engineer'), 'allow');
});
test('the final check does not trust a session whose settings differ from the master', async () => {
  const { pass } = await import(`file://${path.join(root, 'gates/final-check.mjs').replace(/\\/g, '/')}`), dir = path.join(at, 'tickets', `${N}-1`); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'ticket.md'), 'x');
  assert.ok(!pass(dir).lines.some(l => /lock cannot be trusted/.test(l))); fs.writeFileSync(path.join(at, '.claude/settings.json'), '{}'); assert.ok(pass(dir).lines.some(l => /differ from the master/.test(l)));
});
test('the research desk is seated with its own page, and like the others', () => {
  const n = 'research', d = path.join(root, 'rooms', n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'charter.md'), 'For: Questions of fact\nKind: research\n'); assert.match(R.seat(n), /works in the terminal now/);
  const page = fs.readFileSync(path.join(d, '.claude/output-styles/lead.md'), 'utf8'); assert.match(page, /^---\nname: lead\n[\s\S]*# Research desk/); assert.ok(!/orca bot item/.test(page)); assert.match(R.list(), /research: Questions of fact \(ready, works in the terminal/);
});
test('the librarian is seated in a folder of its own; the lock knows it there, and the seal closes over it', () => {
  assert.match(R.seat('librarian'), /works in the terminal now/); assert.throws(() => R.seat('final-check'), /no room/); assert.ok(calls.some(c => /worktree set .*staff\/librarian --display-name Knowledge base --comment/.test(c)), calls.join('\n')); assert.ok(!/librarian/.test(R.list()));
  const d = path.join(root, 'staff/librarian'), G = root.replace(/\\/g, '/'), ctx = { house: root, home, temp: fs.realpathSync.native(os.tmpdir()), project: d, cfg: json(path.join(root, 'gates/lock.json')) }, run = (tool, input) => decide({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: d }, ctx).verdict;
  assert.match(fs.readFileSync(path.join(d, '.claude/output-styles/lead.md'), 'utf8'), /^---\nname: lead\n[\s\S]*# Knowledge base/); fs.mkdirSync(path.join(root, 'library-tools'), { recursive: true }); fs.copyFileSync(path.join(repo, 'library-tools/librarian.mjs'), path.join(root, 'library-tools/librarian.mjs')); fs.mkdirSync(path.join(root, 'library/inbox'), { recursive: true });
  assert.equal(run('Bash', { command: `node "${G}/library-tools/librarian.mjs" intake` }), 'allow'); for (const [t, i] of [['Write', { file_path: path.join(root, 'library/inbox/a.md'), content: 'x' }], ['Write', { file_path: path.join(d, 'lead.md'), content: 'x' }], ['Write', { file_path: path.join(d, '.claude/settings.json'), content: '{}' }], ['Bash', { command: `node "${G}/running/bot.mjs" view` }]]) assert.notEqual(run(t, i), 'allow', JSON.stringify(i));
  const old = path.join(bots, 'librarian'); fs.mkdirSync(path.join(old, '.claude'), { recursive: true }); fs.writeFileSync(path.join(old, '.claude/settings.json'), '{}'); const on = seal('on'); assert.equal(on.status, 0, on.stdout + on.stderr);
  assert.throws(() => fs.writeFileSync(path.join(d, '.claude/settings.json'), '{}')); fs.rmSync(old, { recursive: true }); assert.ok(!fs.existsSync(old), 'its old bot can go'); assert.equal(seal('off').status, 0);
});
