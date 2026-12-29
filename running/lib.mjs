// Shared by the running scripts: settings, the clock, saved state, and calls to orca and gh.
// For tests only: RUNNING_NOW, RUNNING_STATE, RUNNING_CONFIG, RUNNING_ORCA and RUNNING_GH (a .mjs that stands in), HOUSE_ROOT.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { tickets } from './desk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const house = () => process.env.HOUSE_ROOT || path.resolve(here, '..');
// chief: the assistant's bot in Orca. A remote or repo that is null is off. allowance false: this account shows no usage figures.
const DEFAULT = { chief: 'assistant', owner: null, repo: null, mainRemote: null, codeRemote: null, pictureRemote: null, keepHome: [], allowance: true };
export const config = () => ({ ...DEFAULT, ...JSON.parse(fs.readFileSync(process.env.RUNNING_CONFIG || path.join(here, 'config.json'), 'utf8')) });
// The names, the tone and the look: running/theme.json, made at setup from one of themes/.
export const theme = () => JSON.parse(fs.readFileSync(path.join(house(), 'running', 'theme.json'), 'utf8'));
// The hours, in minutes of the day: before `morning` and from `night` on only what the user just wrote is answered.
export const hours = () => { const h = { morning: '07:30', evening: '19:00', night: '22:00', ...config().hours }, m = s => { const [a, b] = s.split(':'); return a * 60 + +b; }; return { morning: m(h.morning), evening: m(h.evening), night: m(h.night) }; };
export const minute = d => d.getHours() * 60 + d.getMinutes();
// Outside the repository and outside every folder a locked bot may write.
export const stateDir = () => {
  const d = process.env.RUNNING_STATE || path.join(process.env.LOCALAPPDATA || os.homedir(), 'crewhouse', 'running');
  fs.mkdirSync(d, { recursive: true }); return d;
};
export const now = () => process.env.RUNNING_NOW ? new Date(process.env.RUNNING_NOW) : new Date();
export const MIN = 60_000, HOUR = 60 * MIN;
export const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const line = (s, n = 100) => { const t = String(s ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n - 3), w = c.replace(/[\s,;:·]+\S*$/, ''); return (w.length > n * 0.6 ? w : c) + '...'; };
// A longer note, cut after its last whole sentence that fits.
export const brief = (s, n) => { const t = line(s, 1e5); if (t.length <= n) return t; const at = Math.max(...['. ', '? ', '! '].map(p => t.lastIndexOf(p, n - 1))); return at > n * 0.3 ? t.slice(0, at + 1) + ' ...' : line(t, n); };
export const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// A lock file, so two scripts never work on the same thing at once. One left by a dead script is taken over.
export function locked(name, fn, { wait = 10_000, stale = 15 * MIN } = {}) {
  const file = path.join(stateDir(), name + '.lock'), until = Date.now() + wait;
  for (;;) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      try {
        const pid = Number(fs.readFileSync(file, 'utf8')); let alive = true;
        if (pid) try { process.kill(pid, 0); } catch (k) { alive = k.code === 'EPERM'; }
        if (!alive || Date.now() - fs.statSync(file).mtimeMs > stale) { fs.rmSync(file, { force: true }); continue; }
      } catch { /* just released */ }
      if (Date.now() > until) return null;
      sleep(50);
    }
  }
  try { return fn(); } finally { fs.rmSync(file, { force: true }); }
}

// The saved state and what it may hold: a name is a kind of value, [x] a list of x, '*' any key, '!' must be there.
// A time or day in the future is as wrong as any other value. A state that does not fit is set aside whole.
const EMPTY = () => ({ queue: [], orders: {}, told: {}, stall: {}, asked: {}, problems: {}, said: {}, held: {}, seq: 0 });
const HELD = [{ 'file!': 's', 'why!': 's', 'n!': 'n' }], NOT = { problems: ['s'], left: ['s'], unread: ['s'], changed: ['s'], held: HELD, home: ['s'] };
const STATE = {
  queue: [{ 'id!': 'n', 'kind!': 's', 'key!': 's', text: 's', at: 't', given: 't', tries: 'n', done: 'b', head: 's', missed: 'b', uid: 's', bot: 's', number: 'n', issue: 'n', working: [{ title: 's' }], backup: NOT, home: ['s'], seen: 's' }],
  orders: { '*': { title: 's', body: 's', item: 's', written: 't' } }, told: 'o', said: 'o', held: { '*': 'n' }, problems: { '*': 's' }, seq: 'n', sessions: { '*': 's' },
  stall: { '*': { since: 't', nudged: 't', escalated: 't', again: 't', failed: 's' } }, asked: { '*': { at: 't', reminded: 't' } },
  backup: { ...NOT, seen: 's', triedAt: 't', startedAt: 't', okAt: 't', main: ['s'], pictures: { '*': 's' }, again: 'b' },
  closing: { 'at!': 't', again: 'n', parked: ['s'], safe: 'b', said: 's' }, woke: { 'id!': 'n', 'n!': 'n', 'at!': 't' }, gap: { 'from!': 't', 'to!': 't' },
  news: ['s'], lessons: ['s'], looked: 't', seenAt: 't', morning: 'd', evening: 'd',
};
const obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const KIND = { n: Number.isFinite, s: v => typeof v === 'string', b: v => typeof v === 'boolean', o: obj,
  t: v => Number.isFinite(v) && v <= now().getTime() + 10 * MIN, d: v => typeof v === 'string' && v <= day(now()) };
function fits(v, rule) {
  if (typeof rule === 'string') return KIND[rule](v);
  if (Array.isArray(rule)) return Array.isArray(v) && v.every(x => fits(x, rule[0]));
  return obj(v) && (rule['*'] ? Object.values(v).every(x => fits(x, rule['*'])) : Object.entries(rule).every(([k, r]) =>
    k.endsWith('!') ? fits(v[k.slice(0, -1)], r) : v[k] === undefined || fits(v[k], r)));
}
const stateFile = () => path.join(stateDir(), 'state.json');
// The closing mark is kept in a small file of its own too, so that a state set aside does not forget closing time.
const markFile = () => path.join(stateDir(), 'closing.json');
function marked() {
  try { const c = JSON.parse(fs.readFileSync(markFile(), 'utf8')); if (fits(c, STATE.closing)) { delete c.safe; delete c.said; return { closing: c }; } } catch { /* not closing */ }
  return {};
}
export function readState() {
  let text; try { text = fs.readFileSync(stateFile(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return EMPTY(); throw e; }
  try { const j = JSON.parse(text), s = { ...EMPTY(), ...j }; if (obj(j) && fits(s, STATE)) return s; } catch { /* not JSON */ }
  return { ...EMPTY(), ...marked(), damaged: true };
}
// Read, change and save in one go.
export function change(fn) {
  const out = locked('state', () => {
    const s = readState(), file = stateFile(), tmp = `${file}.${process.pid}.tmp`;
    if (s.damaged) {
      delete s.damaged; fs.copyFileSync(file, path.join(stateDir(), `state.broken-${Date.now()}.json`));
      queue(s, 'alarm', `damaged ${now().getTime()}`, 'My own saved notes were damaged (or dated in the future). I set them aside and started again from what Orca holds, so a message may come twice.');
    }
    const r = fn(s);
    if (s.closing) fs.writeFileSync(markFile(), JSON.stringify(s.closing)); else fs.rmSync(markFile(), { force: true });
    fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
    for (let i = 0; ; i++) try { fs.renameSync(tmp, file); break; } catch (e) { if (i > 40) throw e; sleep(50); }
    return { r };
  }, { stale: MIN });
  if (!out) throw new Error('the saved state is busy');
  return out.r;
}
// One thing to tell the assistant. The same key is never queued twice, not even after it was delivered.
export const queue = (s, kind, key, text, extra = {}) => {
  if (s.said[key] || s.queue.some(q => q.key === key)) return;
  s.queue.push({ id: ++s.seq, kind, key, text, at: now().getTime(), ...extra });
};

// The first line of a message, bare of marks and spacing: how it is found again in the chat.
export const bare = s => String(s).replace(/[*_`#>\s]+/g, ' ').trim();
export const headOf = text => bare(text.trim().split('\n')[0]).slice(0, 120);

export function delivered(ids) {
  return change(s => {
    const got = s.queue.filter(q => ids.includes(q.id) && q.given);
    const full = got.find(q => q.kind === 'morning' || q.kind === 'evening');
    // Only now are "served since" and the strangers' notes counted as seen.
    if (full) { s.seenAt = full.given; s.news = []; }
    for (const q of got) if (q.kind !== 'order') s.said[q.key] = now().getTime();
    if (got.some(q => ['morning', 'evening', 'remind', 'closing', 'alarm'].includes(q.kind))) delete s.gap;
    s.queue = s.queue.filter(q => !got.includes(q) || q.kind === 'order');
    for (const q of s.queue) if (ids.includes(q.id)) q.done = true;
    return got.length;
  });
}

function program(env, name, args, opt = {}) {
  if (globalThis.pretend) return globalThis.pretend(name, args, opt); // tests only
  const fake = process.env[env];
  return execFileSync(fake ? process.execPath : name, fake ? [fake, ...args] : args,
    { encoding: 'utf8', windowsHide: true, timeout: 45_000, maxBuffer: 1 << 26, stdio: [opt.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...opt });
}
export const why = e => line(String(e.stderr || '').trim().split('\n').pop() || e.message, 160);
export function orca(...args) {
  let out; try { out = program('RUNNING_ORCA', 'orca', [...args, '--json']); } catch (e) { out = e.stdout; if (!out) throw new Error(why(e)); }
  const j = JSON.parse(out); if (!j.ok) throw new Error(line(j.error?.message || 'orca refused', 160));
  return j.result;
}
export const gh = (args, opt) => program('RUNNING_GH', 'gh', args, opt);

// Every bot's items and every terminal room's tickets, open and closed, each once. `bot` is who has it now.
export function items(extra = []) {
  const all = new Map(tickets().filter(i => !extra.length || i.links.some(l => l.ref === extra[1])).map(i => [i.uid, i]));
  for (const bot of orca('bot', 'list').bots) {
    let cursor;
    for (let page = 0; page < 10; page++) {
      const r = orca('bot', 'item', 'list', '--bot', bot.name, '--all', '--limit', '100', ...extra, ...(cursor ? ['--cursor', cursor] : []));
      for (const i of r.items) all.set(i.uid, { ...i, bot: i.assignee?.kind === 'bot' && i.assignee.name || i.owner?.name || bot.name, paused: !!bot.paused });
      cursor = r.nextCursor || r.nextClosedCursor; if (!cursor) break;
    }
  }
  return [...all.values()];
}
export const open = i => !['done', 'canceled'].includes(i.status);
export const field = (i, name) => new RegExp(`^\\s*(?:[-*]\\s*)?\`?${name}:\\s*([^\\n\`]*)`, 'mi').exec(i.description || '')?.[1].trim() || '';
export const roomOf = bot => { const n = String(bot || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, ''); return n || 'running'; };

export async function journal(bot, event, note, number) {
  try {
    const { add } = await import('../gates/journal.mjs'); const room = roomOf(bot);
    add({ room, ticket: number ? `${room}-${number}` : '-', who: 'running', event, note: line(note, 200) });
  } catch { /* a refused note must not stop the work */ }
}
