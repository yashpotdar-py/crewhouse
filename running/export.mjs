// What Orca holds that no folder does: every item, and each bot's SOUL.md, MEMORY.md and memory/.
// It is written straight into the backup, never into the working tree. Items are for reading only;
// the bots' files can be copied back into a new bot's folder of the same name.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { orca, items, roomOf, why, day } from './lib.mjs';

export const EXPORT = 'orca-export';
export const botsDir = () => process.env.RUNNING_BOTS || path.join(os.homedir(), '.orca', 'bots');
const when = ms => ms ? `${day(new Date(ms))} ${new Date(ms).toTimeString().slice(0, 5)}` : '';
const itemPath = i => `${EXPORT}/items/${roomOf(i.bot)}/${i.number}-${String(i.uid).replace(/[^\w]/g, '').slice(0, 8)}-v${i.version || 0}.md`;

export function itemText(i, events) {
  const out = [`# Item ${i.number}: ${i.title}`, '', `State: ${i.status}`, `Bot: ${i.bot}`, `Made: ${when(i.createdAt)}`, ...(i.closedAt ? [`Closed: ${when(i.closedAt)}`] : []), '',
    '## Description', i.description || '(none)', '', '## Done means (checks)', i.doneMeans || '(none)'];
  if (i.question) out.push('', '## Open question', i.question.text);
  if (i.closeNote) out.push('', '## Closing note', i.closeNote);
  if (i.links?.length) out.push('', '## Links', ...i.links.map(l => `- ${l.kind}: ${l.ref}`));
  out.push('', '## History', ...events.map(e => {
    const d = e.data || {}, who = e.actor?.kind === 'owner' ? 'you' : e.actor?.kind || '';
    const rest = d.text || d.note || d.title || (d.from !== undefined ? `${d.from?.name || d.from?.kind || d.from} -> ${d.to?.name || d.to?.kind || d.to}` : JSON.stringify(d));
    return `- ${when(e.at)} ${who} ${e.kind}: ${rest}${d.ask ? `\n${JSON.stringify(d.ask)}` : ''}`;
  }), '');
  return out.join('\n');
}

function history(number) {
  const events = []; let after = 'e0';
  for (let page = 0; page < 20 && after; page++) {
    const r = orca('bot', 'item', 'show', String(number), '--after', after);
    events.push(...(r.events || [])); after = r.nextCursor;
  }
  return events;
}

// The files of a bot's memory. Nothing reached through a link that leads elsewhere.
function memory(dir) {
  const out = [], root = fs.realpathSync.native(dir).toLowerCase() + path.sep;
  const walk = rel => {
    const full = path.join(dir, rel); let s; try { s = fs.lstatSync(full); } catch { return; }
    if (s.isSymbolicLink() || !fs.realpathSync.native(full).toLowerCase().startsWith(root)) return;
    if (s.isDirectory()) for (const n of fs.readdirSync(full)) walk(`${rel}/${n}`); else if (s.size < 5e6) out.push(rel);
  };
  ['SOUL.md', 'MEMORY.md', 'memory'].forEach(walk);
  return out;
}

// Every bot's memory that may leave: [its path in the backup, the file].
export function memories(home) {
  let bots = []; try { bots = fs.readdirSync(botsDir(), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { /* none yet */ }
  return { bots, files: bots.filter(b => !home(roomOf(b))).flatMap(b => memory(path.join(botsDir(), b)).map(f => [`${EXPORT}/bots/${b}/${f}`, path.join(botsDir(), b, f)])) };
}

// `before` are the export's paths in the last backup. `home(room)` says what may not leave.
// Returns { made: new files, carried: old paths to keep, problems }.
export function orcaExport(before, home) {
  const made = {}, problems = [];
  const old = new Map(); for (const p of before) { const m = /\/items\/[^/]+\/\d+-(\w+)-v\d+\.md$/.exec(p); if (m) old.set(m[1], p); }
  try {
    // A terminal room's tickets are files already, and saved as such.
    for (const i of items().filter(i => !i.desk)) {
      const id = String(i.uid).replace(/[^\w]/g, '').slice(0, 8), file = itemPath(i);
      if (home(roomOf(i.bot)) || home(roomOf(i.owner?.name))) { old.delete(id); continue; }
      if (old.get(id) === file) continue;
      made[file] = itemText(i, history(i.number)); old.delete(id);
    }
  } catch (e) { problems.push(`the tickets in Orca could not be read, so their copy was not renewed (${why(e)})`); }
  // Items Orca no longer lists stay as they were last seen.
  const carried = [...old.values()].filter(p => !home(p.split('/')[2]));
  const { bots, files } = memories(home);
  for (const [to, file] of files) made[to] = fs.readFileSync(file);
  // A bot that was removed keeps its last memory in the backup.
  carried.push(...before.filter(p => { const [, kind, bot] = p.split('/'); return kind === 'bots' && !bots.includes(bot) && !home(roomOf(bot)); }));
  return { made, carried, problems };
}
