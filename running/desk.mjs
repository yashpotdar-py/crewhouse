// Rooms that work in the terminal: their tickets are folders, and each ticket under way has its own Claude Code session
// in the room's workspace. A room is one of these when its folder holds the lock (.claude/settings.json).
// Orca lets only its bots write items, so nothing here is an Orca item. A ticket is given out in the shape of one,
// so that the checks, the messages and the allowance treat both alike; `desk` tells them apart.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { house, orca, readState, change, line, day, now, config, MIN } from './lib.mjs';
import { check, head } from '../gates/check-format.mjs';
import { secretIn } from '../gates/journal.mjs';

const rooms = () => path.join(house(), 'rooms'), text = f => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch { return ''; } };
const save = (f, t) => { fs.writeFileSync(f + '.tmp', t); fs.renameSync(f + '.tmp', f); };
const mtime = f => { try { return Math.round(fs.statSync(f).mtimeMs); } catch { return 0; } };
const slash = p => p.replace(/\\/g, '/');
export const isDesk = room => /^[a-z0-9-]+$/.test(room || '') && fs.existsSync(path.join(rooms(), room, '.claude', 'settings.json'));
export const deskRooms = () => { try { return fs.readdirSync(rooms()).filter(isDesk); } catch { return []; } };
const ID = /^([a-z0-9-]+)-(\d+)$/;
export const folder = id => { const m = ID.exec(id || ''); return m && path.join(rooms(), m[1], 'tickets', id); };

// ---------- the ticket ----------
const BOX = /^(\s*(?:[-*+]|\d+[.)])\s*)\[\s*[^\]\s]?\s*\]/;
// The first ticket.md, for both kinds of room. Headings and boxes in the wish are kept from being read as the file's own.
export function firstText({ id, title, wanted, done, size, kind, who, from }) {
  const wish = String(wanted || '').replace(/\r/g, '').split('\n').map(l => l.replace(/^(#+ |---)/, '  $1').replace(BOX, '$1( )')).join('\n').trim();
  return `---\nticket: ${id}\ntitle: ${line(title, 150)}\nstage: ready\nsize: ${size}\nkind: ${kind}\nfor: ${line(who || 'the user', 150)}\nfrom: ${from}\nround: 1\n---\n## Wanted\n${wish || line(title, 150)}\n${done ? `\nAsked for as done: ${line(done, 1500)}\n` : ''}## Answers\n## Done means\n`;
}
export function create(room, { title, wanted, done, size = 'normal', kind = 'own', who, from = 'chat' }) {
  const no = m => { throw new Error(m); };
  if (!isDesk(room)) no(`${line(room, 40)} is not a room that works in the terminal`);
  if (!line(title)) no('the ticket needs a title');
  if (!['small', 'normal', 'large'].includes(size)) no('the size is small, normal or large'); if (!['others', 'own'].includes(kind)) no('the kind is others or own');
  if (secretIn([title, wanted, done, who].join('\n'))) no('that looks like it holds a key; leave the key out');
  const dir = path.join(rooms(), room, 'tickets'); fs.mkdirSync(dir, { recursive: true });
  let n = 1 + Math.max(0, ...fs.readdirSync(dir).map(d => ID.exec(d)?.[1] === room ? +ID.exec(d)[2] : 0));
  for (;; n++) try { fs.mkdirSync(path.join(dir, `${room}-${n}`)); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const id = `${room}-${n}`, file = path.join(dir, id, 'ticket.md'); save(file, firstText({ id, title, wanted, done, size, kind, who, from }));
  const bad = check('ticket', file); if (bad.length) no(`${file} needs repair by hand: ${bad.join('; ')}`);
  return one(id);
}

const issue = h => /^issue #(\d+)$/.exec(h.from || '')?.[1];
export function one(id, sessions = readState().sessions || {}) {
  const dir = folder(id), file = dir && path.join(dir, 'ticket.md'), p = file && head(text(file)); if (!p) return null;
  const { h } = p, [, room, n] = ID.exec(id), steps = text(path.join(dir, 'steps.md')), end = path.join(dir, 'closing.md'), note = text(end).trim().split('\n'), asks = text(path.join(dir, 'question.md')).trim();
  const last = what => { const m = [...steps.matchAll(new RegExp(`^(\\d{4}-\\d\\d-\\d\\d) (\\d\\d:\\d\\d) lead r\\d+: ${what}\\b`, 'gm'))].at(-1); return m ? new Date(`${m[1]}T${m[2]}`).getTime() : 0; };
  const over = h.stage === 'cancelled' ? 'canceled' : h.stage === 'learned' || h.stage === 'served' && note[0] ? 'done' : '';
  return { desk: true, uid: id, number: +n, bot: room, title: h.title || id, stage: h.stage, dir: slash(dir), tab: sessions[id],
    status: over || (asks ? 'needs_you' : ['note', 'ready'].includes(h.stage) && !sessions[id] ? 'planned' : 'in_progress'),
    description: `Size: ${h.size}\nKind: ${h.kind}\nFor: ${h.for}\nFrom: ${h.from}`, createdAt: Math.round(fs.statSync(dir).birthtimeMs), updatedAt: Math.max(mtime(file), mtime(path.join(dir, 'steps.md'))), version: mtime(file),
    ...(over && { closedAt: over === 'canceled' ? last('cancelled') : mtime(end) || last('served'), closeNote: note[0] }), ...(!over && asks && { question: { eventId: crypto.createHash('sha256').update(asks).digest('hex').slice(0, 8), text: asks } }),
    links: [...(issue(h) ? [{ kind: 'url', ref: `https://github.com/${config().repo}/issues/${issue(h)}` }] : []), ...(over && note[1] ? [{ kind: /^https?:/.test(note[1]) ? 'url' : 'file', ref: note[1] }] : [])] };
}
export function tickets() {
  const sessions = readState().sessions || {}, out = [];
  for (const r of deskRooms()) { let names = []; try { names = fs.readdirSync(path.join(rooms(), r, 'tickets')); } catch { /* none yet */ } for (const n of names) if (ID.exec(n)?.[1] === r) { const t = one(n, sessions); if (t) out.push(t); } }
  return out;
}

// What a research room found out for the user, asked in the chat or in a note.
export const found = i => i.desk && i.status === 'done' && /^Kind: research/m.test(text(path.join(rooms(), i.bot, 'charter.md'))) && /^From: (chat|issue)/m.test(i.description) && text(path.join(i.dir, 'result', 'answer.md')).trim();

// The librarian's scheduled session has nobody in it: it is closed an hour after it ended.
export function clear(agents, who = 'librarian') {
  const his = x => slash(String(x.worktreeId || x.worktreePath || '')).toLowerCase().endsWith(`/staff/${who}`);
  const over = agents.filter(a => a.kind === 'terminal' && his(a) && (a.mainAgentState || a.state) === 'done' && now().getTime() - a.updatedAt >= 60 * MIN);
  // After a restart of Orca the tab is still there, but its session has ended.
  for (const t of terminals()) if (his(t) && t.verdict === 'exited' || over.some(a => String(a.paneKey).startsWith(t.tabId + ':'))) orca('terminal', 'close', '--terminal', t.handle, '--tab');
}

// A question stands in question.md until it is answered; the answer goes into the ticket in the user's own words.
export function ask(dir, why, question, choices) {
  if (!line(question) || choices.length < 2) throw new Error('give the reason, the question, and at least two choices, the one you recommend first');
  save(path.join(dir, 'question.md'), `${line(why, 300)}\n${line(question, 200)}\n${choices.map((c, i) => `- ${line(c, 120)}${i ? '' : ' (recommended)'}`).join('\n')}\n`);
}
export function answer(id, words) {
  const dir = folder(id), file = dir && path.join(dir, 'ticket.md'), had = file && text(file), q = dir && path.join(dir, 'question.md'), asked = q && text(q).trim().split('\n');
  if (!had) throw new Error(`there is no ticket ${line(id, 60)}`); if (!asked[0]) throw new Error(`${id} has no question waiting`); if (!line(words)) throw new Error('give the answer in the user\'s own words');
  const row = `- ${day(now())}: ${line(asked[1], 200)} (${asked.slice(2).map(c => c.replace(/^- /, '')).join(', ')}) -> ${line(words, 1500)}`;
  save(file, had.replace(/^## Answers[ \t]*\n((?:(?!## ).*\n)*)/m, (m, rows) => `## Answers\n${rows.trimEnd() ? rows.trimEnd() + '\n' : ''}${row}\n`)); fs.rmSync(q);
}

// ---------- its session ----------
// The manager follows a script and never judges the work itself. Its level is written here: a default can change without a word.
const MANAGER = '--model claude-sonnet-5-6 --effort medium';
const place = r => `path:${slash(path.join(rooms(), r))}`, label = i => `${i.number} · ${line(i.title, 48)}`;
const script = () => slash(path.join(house(), 'crew', 'ticket.mjs'));
const inRoom = (i, a) => slash(String(a.worktreeId || a.worktreePath || '')).toLowerCase().endsWith(`/rooms/${i.bot}`);
// Orca keeps a tab's id over a restart. A tab whose id was lost is known again by its name.
export const sessionOf = (agents, i) => { const all = (agents || []).filter(a => a.kind === 'terminal' && inRoom(i, a)); return all.find(a => i.tab && String(a.paneKey).startsWith(i.tab + ':')) || all.find(a => String(a.title || '').startsWith(`${i.number} · `)); };
const terminals = () => orca('terminal', 'list', '--limit', '200').terminals;
const forget = id => change(s => { if (s.sessions) delete s.sessions[id]; });
const shut = (i, all) => { const old = i.tab && all.find(t => t.tabId === i.tab); if (old) orca('terminal', 'close', '--terminal', old.handle, '--tab'); };

export function start(i) {
  shut(i, terminals()); // a tab whose Claude has ended
  // Only the ticket's id goes into the command: its title is somebody's words, and this is a shell.
  const r = orca('terminal', 'create', '--worktree', place(i.bot), '--title', label(i), '--command',
    `claude --permission-mode default ${MANAGER} --name ${i.uid} "Your ticket is ${i.uid}. Run: node ${script()} open ${i.uid}"`).terminal;
  const tab = r.tabId || terminals().find(t => t.handle === r.handle)?.tabId; if (!tab) throw new Error(`the session of ${i.uid} was started, but its tab cannot be found`);
  change(s => { (s.sessions ||= {})[i.uid] = tab; }); sign(i.bot, `${label(i)}: starting`, 'in-progress');
}
// Tells a ticket's session something, or starts one: a new session finds its place from the files.
export function wake(i, agents, words) {
  const a = sessionOf(agents, i); if (!a) return start(i);
  const t = terminals().find(t => String(a.paneKey).startsWith(t.tabId + ':')); if (!t) return start(i);
  if (i.tab !== t.tabId) change(s => { (s.sessions ||= {})[i.uid] = t.tabId; });
  orca('orchestration', 'send', '--to', t.handle, '--type', 'handoff', '--subject', `Ticket ${i.uid}`, '--body', words);
}
// What the workspace says beside its name. A silent Orca never stops the work.
export function sign(room, words, status, unread) {
  try { orca('worktree', 'set', '--worktree', place(room), '--comment', line(words, 120), ...(status ? ['--workspace-status', status] : []), ...(unread ? ['--unread'] : [])); } catch { /* the files are the truth */ }
}
// The session of a finished ticket is closed once nobody has used it for an hour, also if a helper left a program
// running in it (seen live: a loop that waited for a file for ever). It can still be resumed from Claude's own list.
// Windows keeps the folder of its code copy while the session stands in it; rmdir takes it only when it is empty.
export function tidy(all, agents) {
  const past = all.filter(i => i.desk && ['done', 'canceled'].includes(i.status)), over = past.filter(i => i.tab);
  for (const i of past) try { fs.rmdirSync(path.join(rooms(), i.bot, 'code', '.work', i.uid)); } catch { /* gone, in use, or not empty */ }
  if (!over.length || !agents) return;
  const list = terminals();
  for (const i of over) { const a = sessionOf(agents, i); if (a && ((a.mainAgentState || a.state) !== 'done' || now().getTime() - a.updatedAt < 60 * MIN)) continue; shut(i, list); forget(i.uid); }
}
