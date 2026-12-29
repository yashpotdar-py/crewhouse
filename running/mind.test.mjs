// One the assistant in every chat.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mind test ')); Object.assign(process.env, { HOUSE_HOME: base, RUNNING_STATE: path.join(base, 'state'), RUNNING_NOW: '2026-12-28T12:00:00' }); fs.mkdirSync(process.env.RUNNING_STATE, { recursive: true }); delete process.env.CLAUDE_PROJECT_DIR;
const CONFIG = process.env.RUNNING_CONFIG = path.join(base, 'config.json'), opening = o => fs.writeFileSync(CONFIG, JSON.stringify({ opened: o })); opening();
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const { said, recall, isHis } = await import('./mind.mjs');
const CHAT = 'C--Users-x--orca-bots-assistant', chat = 'C:\\Users\\x\\.orca\\bots\\assistant';
const write = (dir, id, rows) => { const f = path.join(base, '.claude/projects', dir, id + '.jsonl'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map(([at, type, text, more]) => JSON.stringify({ type, timestamp: new Date(`2026-12-28T${at}:00`).toISOString(), message: { content: type === 'user' ? text : [{ type: 'text', text }] }, ...more })).join('\n') + '\n{half a line'); };
const at = t => { process.env.RUNNING_NOW = `2026-12-28T${t}:00`; };
write(CHAT, 'c1', [['08:42', 'user', 'Run: node C:/l/running/bot.mjs next  and do exactly what it prints.'], ['08:43', 'assistant', 'Good morning. Which colour? 1. Blue'], ['09:00', 'user', 'Run: node "C:/l/running/bot.mjs" next'], ['09:00', 'assistant', 'NO_REPLY'],
  ['10:00', 'user', 'My sister visits on Friday, keep it free'], ['10:01', 'assistant', 'Let me look.'], ['10:02', 'assistant', 'Friday stays free.'], ['10:03', 'user', '[Your SOUL.md was updated]'], ['10:04', 'user', 'secret helper words', { isSidechain: true }]]);
write('C--Users-x-crewhouse-rooms-garden', 'g1', [['10:00', 'user', 'not his']]);

test('what was said: their words and his last ones, no machine talk, nobody else', () => {
  const s = said(0); assert.deepEqual(s.map(x => [x.they, x.you]), [['', 'Good morning. Which colour? 1. Blue'], ['My sister visits on Friday, keep it free', 'Friday stays free.']]);
  assert.ok(isHis(chat)); assert.ok(!isHis('C:/l/staff/librarian') && !isHis('C:/l/rooms/assistant-x'));
});
test('a new conversation knows memory and the last days; each hears once of the other', () => {
  fs.mkdirSync(path.join(base, '.orca/bots/assistant'), { recursive: true }); fs.writeFileSync(path.join(base, '.orca/bots/assistant/MEMORY.md'), '# Memory\n- 2026-12-20: likes short answers\n');
  const hook = (hook_event_name, session_id, cwd, more) => recall({ hook_event_name, session_id, cwd, ...more });
  const first = hook('SessionStart', 'd1', chat, { source: 'startup' }); assert.match(first, /likes short answers[\s\S]*08:42\n  You: Good morning[\s\S]*They: My sister visits[\s\S]*not a new request/);
  assert.equal(hook('UserPromptSubmit', 'd1', chat), '', 'nothing new'); write(CHAT, 'd1', [['12:05', 'user', 'Blue, please'], ['12:06', 'assistant', 'Blue it is.']]); at('12:10');
  assert.equal(hook('UserPromptSubmit', 'd1', chat), '', 'its own words are not told to it'); const c = hook('UserPromptSubmit', 'c1', chat); assert.match(c, /12:05\n  They: Blue, please\n  You: Blue it is/); assert.ok(!/sister/.test(c)); at('12:11'); assert.equal(hook('UserPromptSubmit', 'c1', chat), '');
  assert.match(hook('SessionStart', 'c1', chat, { source: 'compact' }), /sister visits[\s\S]*Blue it is/, 'after a long chat was shortened, all of it again');
  assert.equal(hook('SessionStart', 'g1', 'C:/l/rooms/garden', { source: 'startup' }), '', 'nobody else is told');
});
test('as a hook: JSON for Claude, and silence instead of an error', () => {
  const run = input => spawnSync(process.execPath, [fileURLToPath(new URL('./mind.mjs', import.meta.url))], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: chat } });
  const r = run(JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 'n1' })); assert.equal(r.status, 0); assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /sister/);
  for (const bad of ['', 'x', '{}']) { const b = run(bad); assert.equal(b.status, 0); assert.equal(b.stderr, ''); }
});
test('what was said before the opening is never brought up again', () => {
  assert.match(JSON.stringify(said(0)), /sister/); opening('2026-12-28T11:00:00'); assert.doesNotMatch(JSON.stringify(said(0)), /sister|Which colour/); assert.doesNotMatch(recall({ hook_event_name: 'SessionStart', session_id: 'new1', source: 'clear', cwd: chat }), /sister/); opening();
});
