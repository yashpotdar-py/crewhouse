// A made-up laptop for one test: its own house folder, saved state, pretend orca and gh, and clock.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { answer } from './fake.mjs';
// From here on orca and gh are answered inside this process.
export const inProcess = () => { globalThis.pretend = (name, args, opt = {}) => answer(name, args, opt.input); };

const here = path.dirname(fileURLToPath(import.meta.url)), repoRoot = path.resolve(here, '..', '..');
export const HOUR = 3_600_000, MIN = 60_000;
export const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const put = (root, file, text) => { const f = path.join(root, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
export const bare = (dir) => { fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q', '--bare', '-b', 'main'); return dir.replace(/\\/g, '/'); };

export function world(at = '2026-12-25T10:00:00', t = undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'run g-'));
  const house = path.join(root, 'house'), remotes = path.join(root, 'remotes');
  put(house, 'gates/key-check.mjs', fs.readFileSync(path.join(repoRoot, 'gates', 'key-check.mjs')));
  put(house, '.gitignore', 'rooms/*/code/\n.env\n'); put(house, '.gitattributes', '* text=auto eol=lf\n');
  put(house, 'rules/law.md', 'law\n');
  const cfg = { owner: 'me', repo: 'me/house', chief: 'assistant', mainRemote: bare(path.join(remotes, 'main.git')), codeRemote: remotes.replace(/\\/g, '/') + '/{room}-code.git', pictureRemote: remotes.replace(/\\/g, '/') + '/pictures-{year}.git', keepHome: [] };
  const w = {
    root, house, remotes, cfg, file: path.join(root, 'world.json'),
    data: {
      bots: ['assistant', 'shop'], items: [], agents: [], issues: [], sent: [], visibility: 'PRIVATE',
      template: { description: '', status: 'planned', owner: { name: 'assistant' }, assignee: null, chat: { id: 'chat-x' }, question: null, wait: null, links: [], closeNote: null, createdAt: 0, updatedAt: 0, closedAt: null, snoozedUntil: null },
    },
    set(fn) { if (fs.existsSync(w.file)) w.data = JSON.parse(fs.readFileSync(w.file, 'utf8')); fn(w.data); fs.writeFileSync(w.file, JSON.stringify(w.data)); return w; },
    get() { return JSON.parse(fs.readFileSync(w.file, 'utf8')); },
    clock(iso) {
      process.env.RUNNING_NOW = new Date(iso).toISOString();
      w.set(d => { d.claude = d.claudeOverride !== undefined ? d.claudeOverride : claude(20, 30, new Date(iso).getTime()); });
    },
    later(ms) { w.clock(new Date(new Date(process.env.RUNNING_NOW).getTime() + ms).toISOString()); },
    item(o) { let made; w.set(d => { const n = d.items.length + 1; made = { ...d.template, uid: `u${n}`, number: n, title: `Ticket ${n}`, owner: { name: 'shop' }, chat: { id: `chat-${n}` }, ...o }; d.items.push(made); }); return made; },
    agent(n, state, extra = {}) { w.set(d => { d.agents = d.agents.filter(a => a.orcaSessionId !== `chat-${n}`); d.agents.push({ orcaSessionId: `chat-${n}`, kind: 'chat', state, worktreeId: 'x::C:/u/.orca/bots/shop', ...extra }); }); },
    issue(number, o = {}) { w.set(d => d.issues.push({ number, title: `Issue ${number}`, body: 'please', state: 'OPEN', author: { login: 'me' }, comments: [], ...o })); },
  };
  fs.writeFileSync(w.file, '{}'); fs.writeFileSync(w.file, JSON.stringify(w.data));
  put(root, 'config.json', JSON.stringify(cfg));
  w.config = fn => { fn(cfg); put(root, 'config.json', JSON.stringify(cfg)); };
  Object.assign(process.env, { HOUSE_ROOT: house, RUNNING_STATE: path.join(root, 'state'), RUNNING_CONFIG: path.join(root, 'config.json'), RUNNING_BOTS: path.join(root, 'bots'), RUNNING_ORCA: path.join(here, 'orca.mjs'), RUNNING_GH: path.join(here, 'gh.mjs'), FAKE_WORLD: w.file, RUNNING_BACKUP_INLINE: '1' });
  delete globalThis.pretend;
  w.clock(at);
  t?.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  return w;
}
export const claude = (five, week, at) => ({ status: 'ok', updatedAt: at, session: { usedPercent: five, resetsAt: at + 2 * HOUR, resetDescription: '2:00 pm' }, weekly: { usedPercent: week, resetsAt: at + 48 * HOUR, resetDescription: 'Thu' } });
