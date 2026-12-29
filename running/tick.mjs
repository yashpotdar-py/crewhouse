// The one trigger. An Orca automation runs this as its --precheck: it does everything that needs no model,
// and exits 0 only when the assistant has something to say or do (it then runs bot.mjs next). Exit 1 = let it sleep.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { bare, delivered, items, orca, open, config, hours, minute, change, readState, queue, stateDir, house, line, why, now, day, MIN, HOUR } from './lib.mjs';
import { quota, mayStart, ready, agentOf, liveWorkers } from './quota.mjs';
import { stalls, reminders, send } from './watch.mjs';
import { door } from './door.mjs';
import { clear, found, start, tidy } from './desk.mjs';
import { backup } from './backup.mjs'; import { dress } from '../room-template/room.mjs';

export const PARK = 'Closing time: finish the step you are on, write it in steps.md, then stop. Start nothing new and leave the item in progress. You will be told to carry on.';
export const RESUME = 'The laptop is open again: carry on from the first missing step in steps.md.';
const REOFFER = 60 * MIN, AGAIN = 10 * MIN, TRIES = 3;
// Is this entry to be handed out? Something not confirmed is offered once more, never a third time.
// An order stays until its item exists, so it gets one try more, an hour apart.
export function offer(x, t, gap) {
  if (!x.given) return true;
  if (x.kind === 'order') return (x.tries || 0) < TRIES && t - x.given > REOFFER;
  // Known not to have been said: again at once.
  if (x.missed) return x.tries < TRIES;
  return !x.done && x.tries < 2 && t - x.given >= gap;
}
// At night only what the user just wrote is answered.
const night = d => minute(d) >= hours().night || minute(d) < hours().morning;
export const asleep = (x, s, t) => night(new Date(t)) && !['order', 'note'].includes(x.kind) && !(x.kind === 'answer' && x.at - x.asked < HOUR) && !(x.kind === 'closing' && s.closing && t - s.closing.at < HOUR);
const at = (t, m) => new Date(t).setHours(0, m, 0, 0);
const workDay = ms => day(new Date(ms - 5 * HOUR));
// How much of the daytime passed between two looks.
function unwatched(from, to) {
  const { morning, night } = hours(); let lost = 0;
  for (let d = from, i = 0; i < 8 && at(d, 0) <= to; i++, d += 24 * HOUR) lost += Math.max(0, Math.min(to, at(d, night)) - Math.max(from, at(d, morning + 30)));
  return lost;
}

export function look() {
  const problems = {}; let all = null, agents = null;
  try { all = items(); agents = orca('agent', 'list').agents; } catch (e) { problems.orca = `Orca did not answer (${why(e)}).`; }
  return { all, agents, problems };
}
const working = (all, agents) => (all || []).filter(i => open(i) && i.bot.toLowerCase() !== config().chief && (liveWorkers(i).length || i.status === 'in_progress' && agentOf(agents || [], i)?.state === 'working'));

export function reopen(all, agents) {
  const parked = readState().closing?.parked || [];
  change(s => { delete s.closing; s.queue = s.queue.filter(q => q.kind !== 'closing'); for (const uid of parked) delete s.stall[uid]?.since; });
  // Seen live: a bot set its parked item to waiting "until told to carry on". What was parked is told, whichever of the two it says.
  for (const i of (all || []).filter(i => parked.includes(i.uid) && ['in_progress', 'waiting'].includes(i.status) && agentOf(agents || [], i)?.state !== 'working'))
    try { send(i, agentOf(agents || [], i), RESUME); } catch { /* the stall check will find it */ }
}

// Writes down what a backup did. It runs on its own, after the answer to Orca, so it can never silence the rest.
export function runBackup() {
  const r = backup(); if (r.busy) return;
  const t = now().getTime();
  change(s => {
    const b = s.backup ||= {}; delete b.again;
    const before = new Set((b.held || []).map(h => h.at));
    const held = r.held.map(h => ({ ...h, n: s.held[h.at] ||= Object.keys(s.held).length + 1 }));
    Object.assign(b, { triedAt: t, startedAt: r.startedAt, seen: r.seen, problems: r.problems, changed: r.changed, held, left: r.left, unread: r.unread, home: r.home });
    if (r.ok) b.okAt = t;
    if (r.sent?.main) b.main = r.sent.main;
    b.pictures = { ...b.pictures, ...r.sent?.pictures };
    // Said once, and at most once a day for one path; afterwards it stands in each morning message until it is gone.
    const fresh = held.filter(h => !before.has(h.at) && s.told[`held ${h.at}`] !== day(new Date(t)));
    for (const h of fresh) s.told[`held ${h.at}`] = day(new Date(t));
    if (fresh.length) queue(s, 'alarm', `held ${t}`, `Held back from the backup. Everything else went.\n${fresh.map(h => `${h.n}. ${h.file}: ${h.why}`).join('\n')}\nIf one of these is safe to send, write "allow" and its number.`);
    const history = r.keys && `history ${r.problems.join()}`;
    if (history && !s.told[history]) { s.told[history] = 1; queue(s, 'alarm', history, `Part of the backup was stopped.\n- ${r.problems.join('\n- ')}\nReplace the key if it may have left this laptop.`); }
  });
}
function backupWanted(all, agents) {
  const s = readState(), b = s.backup || {}, c = s.closing, t = now().getTime();
  const retry = !!(b.problems?.length || c && b.changed?.length) && t - (b.triedAt || 0) >= (c && t - c.at < HOUR ? 4 : 30) * MIN; // somebody is waiting to turn off
  if (c) return !c.safe && !(working(all, agents).length && t - c.at < 15 * MIN) && (!(b.startedAt >= c.at) || retry);
  if (b.problems?.length) return retry;
  const finished = Math.max(0, ...(all || []).map(i => i.closedAt || 0).filter(x => x <= t)), late = at(t, hours().night - 60);
  return !b.okAt || !!b.again || finished > b.okAt || t - b.okAt > 24 * HOUR || t >= late && b.okAt < late;
}
function startBackup() {
  if (process.env.RUNNING_BACKUP_INLINE) return runBackup(); // tests only
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'backup'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

function closingStep(all, agents) {
  const c = readState().closing, t = now().getTime();
  const busy = working(all, agents);
  if (!c.parked) {
    const parked = (all || []).filter(i => i.status === 'in_progress' && i.bot.toLowerCase() !== config().chief);
    for (const i of busy) try { send(i, agentOf(agents, i), PARK); } catch { /* reported below as still working */ }
    change(s => { s.closing.parked = parked.map(i => i.uid); });
  }
  // Give them a quarter of an hour to reach the end of a step, and the backup half an hour to finish.
  if (busy.length && t - c.at < 15 * MIN || c.safe) return;
  // Only a backup that started after the request counts.
  const b = readState().backup || {}, ran = b.startedAt >= c.at;
  if (!ran && t - c.at < 30 * MIN) return;
  const problems = [...(all ? [] : ['Orca did not answer, so I could not check what is still working']), ...(ran ? [...b.problems || [], ...b.changed || []] : ['the backup has not finished'])];
  const ok = !problems.length && !busy.length;
  const state = JSON.stringify([ok, busy.map(i => i.uid), problems]);
  change(s => {
    s.closing.safe = ok;
    if (s.closing.said === state) return;
    s.closing.said = state;
    s.queue = s.queue.filter(q => q.kind !== 'closing');
    queue(s, 'closing', `closing ${t} ${state}`, '', { working: busy.map(i => ({ title: i.title })), backup: { ok: !problems.length, problems, held: b.held, left: b.left, unread: b.unread }, home: b.home || [], seen: b.seen });
  });
}

// Broken or missing lessons, from whoever keeps them.
async function lessons() {
  const file = path.join(house(), 'library-tools', 'librarian.mjs');
  if (!fs.existsSync(file)) return [];
  try { return (await import(pathToFileURL(file).href)).problems(); } catch { return ['The saved lessons cannot be checked.']; }
}

// Was a message really said? Looked up in the assistant's chat, after the last wake-up, instead of taking its word for it.
export function confirm(agents) {
  const open = readState().queue.filter(q => q.given && q.head && !q.missed); if (!open.length || !agents) return;
  const chief = config().chief.toLowerCase(), said = []; let over = false, busy = false;
  for (const a of agents.filter(a => a.kind === 'chat' && String(a.workspace || '').toLowerCase() === chief)) try {
    const { entries, state } = orca('agent', 'read', a.orcaSessionId, '--limit', '100');
    const from = entries.findLastIndex(e => e.role === 'user' && /bot\.mjs\W+next\b/.test(e.text)); if (from < 0) continue;
    if (state === 'working') busy = true; else over = true;
    said.push(...entries.slice(from).filter(e => e.role === 'assistant').map(e => bare(e.text)));
  } catch { /* not known now: looked at again next time */ }
  const got = open.filter(q => said.some(x => x.includes(q.head))).map(q => q.id);
  if (got.length) delivered(got);
  const missed = over && !busy ? open.filter(q => !got.includes(q.id)).map(q => q.id) : [];
  if (missed.length) change(s => { for (const q of s.queue) if (missed.includes(q.id)) q.missed = true; });
}

export async function tick() {
  const cfg = config();
  const { all, agents, problems } = look();
  confirm(agents);
  const q = quota(), t = now(), ms = t.getTime();
  change(s => {
    // Orca closed or the laptop asleep for over an hour of the day: said with the next message.
    // After closing time the laptop is meant to be off that evening: only the days after count.
    const from = s.closing ? at((s.looked || ms) + 24 * HOUR, hours().morning + 30) : Math.max(s.looked || ms, at(s.looked || ms, hours().morning + 30));
    if (unwatched(from, ms) > HOUR) s.gap = { from: s.gap?.from ?? from, to: ms };
    s.looked = ms; s.problems = problems;
  });
  // A new room whose setting up did not work at once.
  try { const made = dress(); if (made.length) change(s => { for (const n of made) queue(s, 'note', `dressed ${n}`, `The room ${n} is ready. Give it the tickets that wait for it: bot.mjs ticket ${n}, as your page says. Tell the user in one line.`); }); }
  catch (e) { change(s => { s.problems.room = `A new room could not be made ready (${why(e)}).`; }); }
  // Without the items it cannot be known which issues are already tickets, so the door waits.
  if (all) try { door(all); }
  catch (e) { change(s => { s.problems.door = `New issues could not be read or answered (${why(e)}). I will keep trying.`; }); }

  if (readState().closing && workDay(ms) !== workDay(readState().closing.at)) reopen(all, agents);
  const closing = !!readState().closing;
  if (closing) {
    // Whoever waits to go home should not wait a further round for a backup that takes seconds.
    if (backupWanted(all, agents)) { startBackup(); const at = readState().closing.at, end = Date.now() + 90_000; while (Date.now() < end && !(readState().backup?.startedAt >= at)) await new Promise(r => setTimeout(r, 1000)); }
    closingStep(all, agents);
  }
  else if (all && agents) {
    await stalls(all, agents, q);
    const waiting = ready(all), next = waiting[0];
    const r = mayStart({ all, agents, q, chief: cfg.chief });
    // A terminal room needs nobody to hand it its ticket.
    if (r.yes && next?.desk) try { start(next); } catch (e) { change(s => { s.problems.start = `A session could not be started for "${line(next.title, 80)}" (${why(e)}). I will keep trying.`; }); }
    change(s => {
      // A ticket is offered once. It is offered again only after it left the line, or there really was no room.
      const gone = uid => !r.yes && !r.unknown || !waiting.some(i => i.uid === uid);
      for (const k of Object.keys(s.said)) if (k.startsWith('start ') && gone(k.slice(6))) delete s.said[k];
      s.queue = s.queue.filter(x => x.kind !== 'start' || !gone(x.uid));
      // A ticket just made is still in the assistant's hands: it is only brought up once it has sat for a while.
      if (r.yes && next && !next.desk && ms - next.createdAt > 30 * MIN) queue(s, 'start', `start ${next.uid}`, `There is room to start: item ${next.number} of ${next.bot}, "${line(next.title)}".`, { uid: next.uid });
    });
  }
  const s = readState();
  if (!closing) {
    const notFull = x => !['morning', 'evening'].includes(x.kind);
    const set = (kind, more = {}) => change(s => { s[kind] = day(t); Object.assign(s, more); s.queue = s.queue.filter(notFull); queue(s, kind, `${kind} ${day(t)}`, ''); });
    if (!night(t) && t.getHours() < 15 && s.morning !== day(t)) set('morning', { lessons: await lessons() });
    else if (minute(t) >= hours().evening && !night(t) && s.evening !== day(t)) set('evening');
  }
  // A question is asked to be answered, so its answer does not wait for the evening.
  for (const i of (all || []).filter(i => i.closedAt > ms - 24 * HOUR)) { const a = found(i); if (a) change(s => queue(s, 'answer', `answer ${i.uid}`, /^From: issue/m.test(i.description) ? `You left a note, and it was looked into: ${line(i.title, 150)}\n\n${a}\n\nShall we make something of it, keep it for later, or let it go?` : `You asked: ${line(i.title, 150)}\n\n${a}`, { asked: i.createdAt })); }
  if (all) await reminders(all);
  if (all) try { tidy(all, agents); clear(agents || []); } catch { /* next time */ }
  const woke = wake();
  if (!closing && backupWanted(all, agents)) startBackup();
  return woke;
}

// If three wakings in a row go unread (quota gone, the script not allowed), try once an hour, not every few minutes.
function wake() {
  const t = now().getTime();
  return change(s => {
    const due = s.queue.filter(x => offer(x, t, AGAIN) && !asleep(x, s, t));
    if (!due.length) return false;
    const newest = Math.max(...due.map(x => x.id)), w = s.woke?.id === newest ? s.woke : { id: newest, n: 0 };
    if (w.n >= TRIES && t - w.at < REOFFER) return false;
    s.woke = { id: newest, n: w.n + 1, at: t };
    return true;
  });
}

// One tick at a time: a second one started while the first is still backing up does nothing.
export async function once() {
  const file = path.join(stateDir(), 'tick.running');
  const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  try { if (Date.now() - fs.statSync(file).mtimeMs < 12 * MIN && alive(Number(fs.readFileSync(file, 'utf8')))) return false; } catch { /* none */ }
  fs.writeFileSync(file, String(process.pid));
  try { return await tick(); } finally { fs.rmSync(file, { force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'backup') { runBackup(); const b = readState().backup || {}, off = !config().mainRemote; console.log(off ? 'The backup is off.' : b.problems?.length ? `Not complete:\n- ${b.problems.join('\n- ')}` : 'The backup is complete.'); process.exitCode = !off && b.problems?.length ? 1 : 0; } else
  try { const wake = await once(); console.log(wake ? 'something for the assistant' : 'nothing for the assistant'); process.exitCode = wake ? 0 : 1; }
  catch (e) { console.error('tick: ' + why(e)); process.exitCode = 2; }
}
