// The made-up room, helpers and Orca in which the ticket script is tried.
import { after } from 'node:test'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
export const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ticket road '))); process.env.HOUSE_ROOT = base; process.env.HOUSE_HOME = path.join(base, 'home');
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));
export const T = await import('../ticket.mjs'); const calls = [], items = {};
globalThis.pretend = (name, a) => { calls.push(a.join(' ')); if (a[2] === 'show') return JSON.stringify({ ok: true, result: { item: items[a[3]] } }); return '{"ok":true,"result":{}}'; };
export const git = (d, ...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8' }).trim();
let n = 0; export const count = () => ++n;
export const make = (description, bot = 'well') => { n++; items[n] = { number: n, title: `Ticket ${n}`, description, status: 'planned', assignee: { kind: 'bot', name: bot } };
  const room = path.join(base, 'rooms', bot); fs.mkdirSync(room, { recursive: true }); fs.writeFileSync(path.join(room, 'charter.md'), 'x'); const out = T.open(String(n)), dir = path.join(room, 'tickets', `${bot}-${n}`);
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }, get = f => fs.readFileSync(path.join(dir, f), 'utf8');
  return { out, dir, put, get, room, answer: l => put('ticket.md', get('ticket.md').replace('\n## Done means', `\n- 2026-12-25: ${l}\n## Done means`)) }; };
// The engineer's work, as workspace.mjs and a commit would leave it.
export const build = (x, text, file = 'a.txt') => { const code = path.join(x.room, 'code'), id = path.basename(x.dir), copy = path.join(code, '.work', id);
  if (!fs.existsSync(path.join(code, '.git'))) { fs.mkdirSync(code, { recursive: true }); git(code, 'init', '-q', '-b', 'main'); git(code, 'config', 'user.name', 't'); git(code, 'config', 'user.email', 't@example.com'); git(code, 'commit', '-q', '--allow-empty', '-m', 'Start'); fs.appendFileSync(path.join(code, '.git/info/exclude'), '.work/\n'); }
  if (!fs.existsSync(copy)) git(code, 'worktree', 'add', '-q', '-b', `ticket/${id}`, copy); fs.writeFileSync(path.join(copy, file), text); if (!fs.existsSync(path.join(copy, 'CHECK'))) fs.writeFileSync(path.join(copy, 'CHECK'), 'none: only words\n'); git(copy, 'add', '.'); git(copy, 'commit', '-q', '--allow-empty', '-m', text); return git(copy, 'rev-parse', '--short', 'HEAD'); };
export const PLAN = 'Done when\n- [ ] 1. It says 5 | proof: proof/a.txt\n- [ ] 2. Empty input says "nothing yet" | proof: proof/b.txt\n';
export const judge = (x, word, work) => { x.put('verdict.md', `VERDICT: ${word}\n`); if (word === 'PASS') { x.put('proof/a.txt', '5'); x.put('proof/b.txt', 'nothing yet'); x.put('ticket.md', x.get('ticket.md').replaceAll('- [ ]', '- [x]')); } };
export const small = (x, c = '- [ ] 1. It says 5 | proof: proof/a.txt\n') => x.put('ticket.md', x.get('ticket.md') + c), ready = (x, checks, more = '') => x.put('plan.md', `${checks}CREW: engineer\n${more}STATUS: ready\n`);
export { calls, items };
