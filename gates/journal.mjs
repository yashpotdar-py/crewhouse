// The Journal: what happened, in order (rules/formats/journal.md). Lines are only added.
//   node gates/journal.mjs add --room R --ticket T|- --who W --event E --note "one sentence" [--proof P]
//   node gates/journal.mjs show <ticket>
//   node gates/journal.mjs summary --since <2026-12-24 | 7d | 12h>
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { EVENTS } from './check-format.mjs'; import { SHAPES, real } from './key-check.mjs';

const roomsDir = () => path.join(process.env.HOUSE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'rooms');
const NAME = /^[a-z0-9][a-z0-9-]*$/;

// Passwords and tokens as people write them in a sentence or a command.
const SAID = [
  ['a password in words', /\b(password|passwd|passcode|secret|token|api[ _-]?key)\s+(is|was)\b\s*[:=]?\s*(?!(wrong|not|required|missing|empty|stored|set|hidden|too|now|never|needed|incorrect|valid|invalid|checked|hashed|shown|refused|rejected|accepted|the|a|an|in|on|to)\b)\S{4,}/i],
  ['a password assignment', /(pass|password|passwd|pwd|secret|token|api_?key)=[^\s'"]{4,}/i],
  ['a bearer token', /\bbearer\s+((?=[\w.~+/=-]*\d)[\w.~+/=-]{8,}|[\w.~+/=-]{20,})/i],
];

export function secretIn(text) {
  const said = SAID.find(([, re]) => re.test(text)); if (said) return said[0];
  const hit = SHAPES.find(([, re]) => re.test(text)); if (hit) return hit[0];
  const known = real.find(([, v]) => text.includes(v)); return known ? `real value of ${known[0]}` : null;
}

export function stamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0'); const o = -d.getTimezoneOffset();
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(Math.floor(Math.abs(o) / 60))}:${p(Math.abs(o) % 60)}`;
}

export function add({ room, ticket = '-', who, event, note, proof }) {
  const bad = [];
  if (!NAME.test(room || '')) bad.push('room must be a plain lower-case name');
  if (ticket !== '-' && !NAME.test(ticket || '')) bad.push('ticket must look like room-12, or -');
  if (!/^[\w .:-]{1,40}$/.test(who || '')) bad.push('who is missing or too long');
  if (!EVENTS.includes(event)) bad.push(`event must be one of: ${EVENTS.join(', ')}`);
  if (typeof note !== 'string' || !note.trim() || note.length > 200 || /[\r\n\u2028\u2029]/.test(note)) bad.push('note must be one line, 1 to 200 characters');
  if (proof !== undefined && (typeof proof !== 'string' || !proof || proof.length > 300 || /[\r\n]/.test(proof))) bad.push('proof must be one short path or link');
  if (bad.length) throw new Error(bad.join('; '));
  const e = { at: stamp(), room, ticket, who, event, note, ...(proof && { proof }) };
  const found = secretIn([room, ticket, who, note, proof].join('\n')); if (found) throw new Error(`refused: looks like a secret (${found})`);
  const dir = path.join(roomsDir(), room, 'journal'); fs.mkdirSync(dir, { recursive: true });
  // One append of one whole line: Windows and Linux both keep such writes apart, however many processes write.
  const file = path.join(dir, `${e.at.slice(0, 7)}.jsonl`);
  fs.appendFileSync(file, (cutShort(file) ? '\n' : '') + JSON.stringify(e) + '\n');
  return e;
}

// A writer stopped in mid-line must not swallow the next entry.
function cutShort(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return false; }
  try { const size = fs.fstatSync(fd).size; const b = Buffer.alloc(1); return size > 0 && fs.readSync(fd, b, 0, 1, size - 1) === 1 && b[0] !== 10; } finally { fs.closeSync(fd); }
}

export function read() {
  const out = []; let broken = 0; let rooms = []; try { rooms = fs.readdirSync(roomsDir()); } catch { /* none yet */ }
  for (const r of rooms) {
    const dir = path.join(roomsDir(), r, 'journal'); let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort(); } catch { continue; }
    for (const f of files) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!l.trim()) continue;
      try { const e = JSON.parse(l); if (typeof e.at !== 'string' || typeof e.event !== 'string') throw 0; out.push({ ...e, room: e.room || r }); } catch { broken++; }
    }
  }
  out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { events: out, broken };
}

export function show(ticket) {
  const { events, broken } = read(); const mine = events.filter(e => e.ticket === ticket);
  const lines = mine.map(e => `${e.at.slice(0, 10)} ${e.at.slice(11, 16)}  ${e.who} ${e.event}: ${e.note}${e.proof ? ` (${e.proof})` : ''}`);
  if (!mine.length) lines.push(`nothing written about ${ticket}`);
  if (broken) lines.push(`(${broken} unreadable line(s) in the Journal)`);
  return lines.join('\n');
}

export function since(text, now = Date.now()) {
  const m = /^(\d+)([dh])$/.exec(text || ''); if (m) return now - m[1] * (m[2] === 'd' ? 864e5 : 36e5);
  const d = /^\d{4}-\d{2}-\d{2}(T[\d:+.Z-]+)?$/.test(text || '') ? Date.parse(text.includes('T') ? text : `${text}T00:00:00`) : NaN;
  if (Number.isNaN(d)) throw new Error('since must be a date like 2026-12-24, or 7d, or 12h'); return d;
}

// Events that change where a ticket stands. Others (sealed, quota, learned...) leave it where it is.
const MOVES = new Set('opened approved started step checked returned passed served waiting answered nudged stalled cancelled'.split(' '));
export function summary(from) {
  const { events, broken } = read(); const rooms = {};
  const R = r => rooms[r] ??= { served: new Set(), waiting: new Set(), stalled: new Set(), sealed: 0, steppedIn: 0, last: {} };
  for (const e of events) {
    const r = R(e.room); const recent = Date.parse(e.at) >= from;
    if (e.ticket !== '-' && MOVES.has(e.event)) r.last[e.ticket] = e.event;
    if (!recent) continue;
    if (e.event === 'served') r.served.add(e.ticket); if (e.event === 'stalled') r.stalled.add(e.ticket);
    if (e.event === 'sealed') r.sealed++; if (e.event === 'stepped-in') r.steppedIn++;
  }
  const lines = [];
  for (const [name, r] of Object.entries(rooms).sort()) {
    const waiting = Object.keys(r.last).filter(t => r.last[t] === 'waiting');
    const list = s => s.length ? `${s.length} (${s.join(', ')})` : '0';
    if (r.served.size || waiting.length || r.stalled.size || r.sealed || r.steppedIn)
      lines.push(`${name}: served ${list([...r.served])}; waiting ${list(waiting)}; sealed ${r.sealed}; stalled ${list([...r.stalled])}; you had to step in ${r.steppedIn}`);
  }
  if (!lines.length) lines.push('nothing to report');
  if (broken) lines.push(`(${broken} unreadable line(s) in the Journal)`);
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...a] = process.argv.slice(2);
  try {
    if (cmd === 'add') {
      const o = {}; for (let i = 0; i < a.length; i += 2) { const k = a[i].replace(/^--/, ''); if (!['room', 'ticket', 'who', 'event', 'note', 'proof'].includes(k) || !a[i].startsWith('--') || a[i + 1] === undefined) throw new Error(`not understood: ${a[i]}`); o[k] = a[i + 1]; }
      // These sign a judgement: only the final check, the lock and the user's own notices write them.
      if (/\b(user|final[ -]?check|lock)\b/i.test(o.who || '')) throw new Error(`no agent writes as "${o.who}": use your own role`);
      if (['passed', 'sealed'].includes(o.event)) throw new Error(`only the gates write "${o.event}"`);
      console.log(JSON.stringify(add(o)));
    } else if (cmd === 'show' && a.length === 1) console.log(show(a[0]));
    else if (cmd === 'summary' && a[0] === '--since' && a.length === 2) console.log(summary(since(a[1])));
    else { console.error('Usage: journal.mjs add --room R --ticket T --who W --event E --note N [--proof P] | show <ticket> | summary --since <date|7d|12h>'); process.exit(2); }
  } catch (e) { console.error('Journal: ' + e.message); process.exit(1); }
}
