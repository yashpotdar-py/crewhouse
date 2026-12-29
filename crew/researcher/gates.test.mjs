import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawnSync, spawn } from 'node:child_process';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'house test '));
process.env.HOUSE_ROOT = path.join(root, 'house'); process.env.RESEARCH_GUARD_DIR = path.join(root, 'guard');
const { SCRIPTS } = await import('./lib.mjs');
const { sample, validate } = await import('./validate.mjs');
const { offer } = await import('./offer.mjs');
const { decide, words } = await import('./guard.mjs');
const { check } = await import('../../gates/check-format.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const make = name => { const d = path.join(root, 'room one', 'research', name); fs.mkdirSync(d, { recursive: true }); sample(d); return d; };
const node = (...a) => spawnSync(process.execPath, a, { encoding: 'utf8', env: process.env });
const script = n => path.join(SCRIPTS, n);

test('validator self-test', () => { const r = node(script('validate.mjs'), '--selftest'); assert.equal(r.status, 0, r.stdout + r.stderr); });
test('the role file passes the fixed format and points at things that exist', () => {
  const file = path.join(SCRIPTS, '..', 'researcher.md'), text = fs.readFileSync(file, 'utf8');
  assert.deepEqual(check('role', file), []);
  for (const m of text.matchAll(/[A-Z]:\/[^"'`\s]+\.(mjs|md)/g)) assert.ok(fs.existsSync(m[0]), m[0]);
  assert.doesNotMatch(text, /WebFetch/);
});
test('CRLF and BOM in the ledger are fine; --draft needs no report', () => {
  const d = make('crlf');
  for (const f of ['sources.jsonl', 'claims.jsonl', 'report.md', 'state.json']) fs.writeFileSync(path.join(d, f), '\ufeff' + fs.readFileSync(path.join(d, f), 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(validate(d).errors, []);
  fs.rmSync(path.join(d, 'report.md')); assert.deepEqual(validate(d, { draft: true }).errors, []); assert.ok(validate(d).errors.length);
});
test('copied words and one site count once; an invented report quote fails', () => {
  const d = make('copy'), edit = (f, a, b) => fs.writeFileSync(path.join(d, f), fs.readFileSync(path.join(d, f), 'utf8').replace(a, b));
  edit('report.md', 'Two pages only.', 'It said "this sentence was never written on any page we saved at all".');
  assert.match(validate(d).errors.join(), /neither a stored quote/);
});
test('quote script: FOUND, NOT_FOUND, FETCH_FAILED', () => {
  const d = make('quotes');
  assert.equal(node(script('quotes.mjs'), d).status, 0);
  fs.writeFileSync(path.join(d, 'claims.jsonl'), JSON.stringify({ id: 'C1', quote: { S1: 'never there at all', S9: 'opened to traffic' } }));
  const r = node(script('quotes.mjs'), d); assert.equal(r.status, 1); assert.match(r.stdout, /NOT_FOUND/); assert.match(r.stdout, /FETCH_FAILED/);
});
test('two validations at once both reach the index', async () => {
  const dirs = Array.from({ length: 6 }, (_, i) => make('par-' + i));
  await Promise.all(dirs.map(d => new Promise(ok => spawn(process.execPath, [script('validate.mjs'), d], { env: process.env }).on('close', ok))));
  const index = fs.readFileSync(path.join(path.dirname(dirs[0]), 'INDEX.md'), 'utf8');
  for (let i = 0; i < 6; i++) assert.match(index, new RegExp(`^par-${i} \\| standard \\| done \\|.*When did the bridge open`, 'm'));
});
test('offering a fact: lesson format, no overwrite, only checked claims', () => {
  const d = make('offer'), file = offer(d, 'C1', 'bridge-opened', 'someone asks when the bridge opened');
  assert.deepEqual(check('lesson', file), []); assert.match(fs.readFileSync(file, 'utf8'), /kind: fact[\s\S]*check-after: \d{4}[\s\S]*https:\/\/one\.example\/a \(read /);
  assert.throws(() => offer(d, 'C1', 'bridge-opened', 'again'), /already/);
  assert.throws(() => offer(d, 'C2', 'other-fact', 'x'), /no claim/);
  fs.writeFileSync(path.join(d, 'claims.jsonl'), fs.readFileSync(path.join(d, 'claims.jsonl'), 'utf8').replace('established', 'plausible'));
  assert.throws(() => offer(d, 'C1', 'weak-fact', 'x'), /only a fact/);
});

const at = n => path.join(SCRIPTS, n).replace(/\\/g, '/');
const call = (tool, input, who = {}) => decide({ session_id: 's', hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: root, ...who });
const bash = (command, who) => call('Bash', { command }, who);
const dirA = path.join(root, 'r', 'research', 'a'), dirB = path.join(root, 'r', 'research', 'b'), f = p => p.replace(/\\/g, '/');
const lead = { agent_id: 'lead' };

test('lock: nothing before the folder is opened', () => {
  for (const [t, i] of [['WebSearch', { query: 'x' }], ['Write', { file_path: path.join(dirA, 'brief.md') }], ['Agent', {}]]) assert.ok(call(t, i, lead).deny, t);
  assert.ok(bash(`node "${at('fetch.mjs')}" "${f(dirA)}" 'https://example.com'`, lead).deny);
  assert.ok(!call('Read', { file_path: at('method.md') }, lead).deny);
  assert.ok(bash(`node "${at('open.mjs')}" "${f(root)}/elsewhere"`, lead).deny, 'not a research folder');
  assert.ok(!bash(`node "${at('open.mjs')}" "${f(dirA)}"`, lead).deny);
  fs.mkdirSync(dirA, { recursive: true });
});
test('lock: only the named scripts, one plain command', () => {
  assert.ok(!bash(`node "${at('fetch.mjs')}" "${f(dirA)}" 'https://example.com/a?x=1&y=(2)#z' --again`, lead).deny);
  for (const c of ['ls', 'curl https://example.com', `node -e "1"`, `node "${at('live.mjs')}" "${f(dirA)}"`, `node "${at('fetch.mjs')}" "${f(dirA)}" https://e.com/?a&calc`,
    `node "${at('validate.mjs')}" "${f(dirA)}"; rm -rf x`, `node "${at('validate.mjs')}" "${f(dirA)}" > out.txt`, `node "${at('fetch.mjs')}" "${f(dirA)}" "$(cat ~/.ssh/id)"`, `node "${at('fetch.mjs')}" "${f(dirA)}" \`id\``,
    `X=1 node "${at('validate.mjs')}" "${f(dirA)}"`, `node "${at('validate.mjs')}" "${f(dirA)}"\nls`, `node "${at('validate.mjs')}" "${f(dirB)}"`, `node --require x "${at('validate.mjs')}" "${f(dirA)}"`]) assert.ok(bash(c, lead).deny, c);
  assert.ok(call('PowerShell', { command: 'ls' }, lead).deny);
  assert.ok(call('WebFetch', { url: 'https://example.com' }, lead).deny);
  assert.equal(words(`a "b$c"`), null);
});
test('lock: writes stay directly in the folder; evidence cannot be forged', () => {
  for (const n of ['brief.md', 'claims.jsonl', 'state.json', 'report.v1.md']) assert.ok(!call('Write', { file_path: path.join(dirA, n) }, lead).deny, n);
  for (const p of [path.join(dirB, 'brief.md'), path.join(dirA, 'pages', 'p-1.txt'), path.join(dirA, '..', 'INDEX.md'), dirA + '\\..\\..\\x.md', path.join(dirA, 'CLAUDE.md'), path.join(dirA, 'run.mjs'), path.join(dirA, '.claude', 'settings.json'), at('method.md')])
    assert.ok(call('Edit', { file_path: p }, lead).deny, p);
  assert.ok(bash(`node "${at('open.mjs')}" "${f(dirB)}"`, lead).deny, 'a second folder');
});
test('lock: reading is limited too', () => {
  assert.ok(!call('Read', { file_path: path.join(dirA, 'pages', 'p-1.txt') }, lead).deny);
  assert.ok(!call('Grep', { pattern: 'x', path: dirA }, lead).deny);
  for (const p of [path.join(os.homedir(), '.ssh', 'id_rsa'), path.join(os.homedir(), '.claude', 'settings.json'), path.join(root, 'notes.txt')]) assert.ok(call('Read', { file_path: p }, lead).deny, p);
  assert.ok(call('Grep', { pattern: 'x' }, lead).deny);
});
test('lock: research helpers are limited Haiku researchers that write nothing', () => {
  const ask = (more = {}) => call('Agent', { subagent_type: 'researcher', model: 'haiku', run_in_background: false, description: 'breadth', ...more }, lead);
  assert.ok(ask({ subagent_type: 'general-purpose' }).deny); assert.ok(ask({ model: 'opus' }).deny); assert.ok(ask({ run_in_background: true }).deny); assert.ok(ask({ run_in_background: 'true' }).deny);
  assert.ok(!ask().deny);
  const helper = { agent_id: 'h1' };
  assert.ok(!bash(`node "${at('open.mjs')}" "${f(dirA)}"`, helper).deny);
  assert.ok(!bash(`node "${at('fetch.mjs')}" "${f(dirA)}" 'https://example.com'`, helper).deny);
  for (const n of ['claims.jsonl', 'challenge-1.md', 'support-1.jsonl']) assert.ok(call('Write', { file_path: path.join(dirA, n) }, helper).deny, n);
  assert.ok(call('Agent', { subagent_type: 'researcher', model: 'haiku', run_in_background: false }, helper).deny);
  decide({ session_id: 's', agent_id: 'lead', hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: {} });
  const later = { agent_id: 'later' }; // a researcher called again on the same folder is a lead, not a helper
  bash(`node "${at('open.mjs')}" "${f(dirA)}"`, later);
  assert.ok(!call('Write', { file_path: path.join(dirA, 'claims.jsonl') }, later).deny);
  assert.ok(!ask().deny); assert.ok(!ask().deny); assert.ok(ask().deny, 'at most three');
});
test('lock as Claude Code runs it: exit 2 blocks, and a broken call is refused', () => {
  const run = input => spawnSync(process.execPath, [script('guard.mjs')], { input, encoding: 'utf8', env: process.env }).status;
  assert.equal(run(JSON.stringify({ session_id: 's', tool_name: 'Bash', tool_input: { command: 'ls' } })), 2);
  assert.equal(run('not json'), 2);
  assert.equal(run(JSON.stringify({ session_id: 's', tool_name: 'Read', tool_input: { file_path: at('method.md') } })), 0);
});
