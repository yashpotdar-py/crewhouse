// The words that reach the phone. Written by script from the items, the Journal and the saved state.
import fs from 'node:fs'; import path from 'node:path';
import { open, field, line, brief, house, roomOf, now, day, HOUR, config } from './lib.mjs';
import { LIMIT, ready, agentOf } from './quota.mjs';
import { idle } from './watch.mjs';
import { read, secretIn } from '../gates/journal.mjs';

const DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
const clock = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const issueLink = (repo, l) => l.ref.startsWith(`https://github.com/${repo}/issues/`);

// The question with its choices, as Orca holds it.
export const question = i => String(i.question?.text || '').split('\n').map(l => l.trimEnd()).filter(Boolean).join('\n').slice(0, 700);

const PIC = /\.(png|jpe?g|gif|webp)$/i, TEXT = /\.(md|txt)$/i, SHORT = 700;
const url = (remote, branch, file) => { const m = /github\.com[:/]([^/]+\/[^/]+?)(\.git)?$/.exec(remote); return m ? `https://github.com/${m[1]}/blob/${branch}/${file.split('/').map(encodeURIComponent).join('/')}` : ''; };
// A path on the laptop, as the backup knows it ('' when it is outside the house).
const inHouse = p => { const r = path.relative(house(), path.resolve(house(), p)).replace(/\\/g, '/'); return !r || r.startsWith('..') || path.isAbsolute(r) ? '' : r; };
const newest = dir => { try { return fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); } catch { return []; } };
// What a phone can open: a backed-up picture, or a backed-up text file (GitHub shows those; html it shows as code).
function online(file, backup) {
  const f = inHouse(file); if (!f) return '';
  const pic = backup?.pictures?.[f];
  if (pic) { const [remote, at] = pic.split('|'); return url(remote, 'main', at); }
  return TEXT.test(f) && backup?.main?.includes(f) ? url(config().mainRemote, 'backup', f) : '';
}

// What was served, so that it opens on a phone: a web link; the text itself if short; a picture or text in the backup;
// only then the laptop, said to be so.
export function served(i, backup) {
  const { repo } = config();
  const links = (i.links || []).filter(l => ['url', 'pr', 'file'].includes(l.kind) && !issueLink(repo, l)).map(l => l.ref);
  const web = links.filter(l => /^https?:\/\//i.test(l));
  if (web.length) return web.slice(0, 2).join('\n   ');
  const room = roomOf(i.bot), ticket = `${room}-${i.number}`, home = path.join(house(), 'rooms', room, 'tickets', ticket);
  const proof = read().events.filter(e => e.ticket === ticket && e.event === 'served' && e.proof).at(-1)?.proof;
  if (/^https?:/i.test(proof || '')) return proof;
  const named = [...links, ...(proof ? [fs.existsSync(path.resolve(home, proof)) ? path.resolve(home, proof) : proof] : [])].map(p => path.resolve(house(), p));
  const result = newest(path.join(home, 'result'));
  for (const f of [...named, ...result].filter(f => TEXT.test(f))) {
    let text = ''; try { if (fs.statSync(f).size <= SHORT) text = fs.readFileSync(f, 'utf8').trim(); } catch { /* gone */ }
    if (text && !secretIn(text)) return text.replace(/\r/g, '').replace(/\n/g, '\n   ');
  }
  const walk = newest(path.join(home, 'walk')), pics = [...named, ...walk, ...result, ...newest(path.join(home, 'proof'))].filter(f => PIC.test(f));
  for (const f of [...pics, ...named, ...result]) { const link = online(f, backup); if (link) return `${PIC.test(f) ? 'Picture' : 'Read it'}: ${link}`; }
  const local = named[0] || result[0];
  return local ? `On the laptop: ${local}` : '';
}

export function allowance(q) {
  if (q.none) return '';
  if (!q.known) return `Claude allowance: not known right now (${q.why}).`;
  const left = `Claude allowance left: ${100 - q.five}% of this 5-hour block, ${100 - q.week}% of the week.`;
  if (q.five >= LIMIT) return `${left} Nothing new starts until the block resets (${q.fiveReset || 'later'}).`;
  if (q.week >= LIMIT) return `${left} Nothing new starts until the week resets (${q.weekReset || 'later'}).`;
  return left;
}

// Questions are numbered so they can be answered from the message. `asked` comes back so an answer finds its item.
function questions(list, asked) {
  return list.map(i => { const n = Object.keys(asked).length + 1; asked[n] = { bot: i.bot, number: i.number, ...(i.desk && { ticket: i.uid }) }; return `${n}. ${line(i.title, 90)}\n${question(i).replace(/^/gm, '   ')}`; });
}

const some = rows => rows.length > 8 ? [...rows.slice(0, 8), `- and ${rows.length - 8} more`] : rows;
const notSaved = b => some([...(b?.held || []).map(h => `- ${h.n}. ${h.file}: ${h.why}`), ...(b?.left || []).map(l => `- ${l}`)]);
const unlooked = b => some((b?.unread || []).map(f => `- ${f}`));

export function summary(kind, { all, agents, q, state, backup, since }) {
  const t = now(); const out = [`${kind === 'evening' ? 'Good evening' : kind === 'morning' ? 'Good morning' : 'Right now'}, ${DAYS[t.getDay()]} ${t.getDate()} ${MONTHS[t.getMonth()]}.`];
  const asked = {}; const part = (title, rows) => { if (rows.length) out.push('', title, ...rows); };
  const problems = Object.values(state.problems);
  let quiet = false;
  if (!all) out.push('', 'I could not read the tickets, so I cannot say what is ready, waiting or done. Open Orca on the laptop.');
  else {
    const waits = all.filter(i => i.status === 'needs_you' && i.question);
    const bare = all.filter(i => i.status === 'needs_you' && !i.question);
    const pressing = all.filter(i => open(i) && ['blocked', 'waiting'].includes(agents && agentOf(agents, i)?.state) && i.status === 'in_progress');
    const done = all.filter(i => i.status === 'done' && i.closedAt > since).sort((a, b) => b.closedAt - a.closedAt);
    const dropped = all.filter(i => i.status === 'canceled' && i.closedAt > since);
    const again = i => state.stall[i.uid]?.again > since;
    const stuck = all.filter(i => open(i) && (again(i) || state.stall[i.uid]?.escalated && agents && idle(i, agents)));
    const doing = all.filter(i => i.status === 'in_progress' && !stuck.includes(i) && !pressing.includes(i));
    const next = ready(all);
    part('Waiting for you (answer here, with the number):', [
      ...questions(waits, asked),
      ...bare.map(i => `- ${line(i.title, 90)}: it needs you; open it in Orca to see why.`),
      ...pressing.map(i => `- ${line(i.title, 90)}: it is asking permission. Open its ${i.desk ? 'session' : 'chat'} in Orca and press Allow or Deny. If unsure, Deny.`)]);
    // The newest few in full: read on a phone, a day with twelve of them hid everything below (seen live).
    part('Done:', [...done.slice(0, 4).map(i => [`- ${line(i.title, 90)}`, i.closeNote ? `   ${brief(i.closeNote, 320)}` : '', served(i, backup) ? `   ${served(i, backup)}` : ''].filter(Boolean).join('\n')), ...(done.length > 4 ? [`- and ${done.length - 4} more, in Orca under Done`] : [])]);
    part('Went wrong:', [
      ...stuck.map(i => `- ${line(i.title, 90)}: ${again(i) ? 'it stopped again' : 'it stopped and a nudge did not help'}.`),
      ...(state.queue || []).filter(q => q.kind === 'order' && q.tries >= 3).map(q => `- I could not start this: issue #${q.issue}, ${line(state.orders[q.issue]?.title, 90)}. Tell me to try again.`),
      ...dropped.map(i => `- ${line(i.title, 90)} was dropped${i.closeNote ? `: ${line(i.closeNote, 160)}` : '.'}`)]);
    if (kind !== 'evening') part('Ready to start:', next.slice(0, 5).map(i => `- ${line(i.title, 90)}`).concat(next.length > 5 ? ['- and more in Orca'] : []));
    part(kind === 'evening' ? 'Still in progress:' : 'Being worked on:', doing.slice(0, 5).map(i => `- ${line(i.title, 90)}${i.wait ? ` (waiting on ${line(i.wait.text, 80)})` : ''}`));
    // Once a week, at the desk: what was put by, so that it is not forgotten.
    if (kind === 'morning' && t.getDay() === 6) part('Put by for later (say which one to take up, if any):', some(all.filter(i => i.status === 'planned' && /^idea:/i.test(i.title)).map(i => `- ${line(i.title.replace(/^idea:\s*/i, ''), 90)}`)));
    if (kind === 'evening') part('Not started yet:', next.slice(0, 5).map(i => `- ${line(i.title, 90)}`));
    quiet = out.length === 1;
    if (quiet && !problems.length) out.push('', 'Nothing needs you. Nothing is being worked on or waiting to start: send me what you want done.');
    else if (!waits.length && !bare.length && !pressing.length) out.splice(1, 0, 'Nothing needs your answer.');
  }
  part('Not from you, so only for your information:', (state.news || []).slice(0, 5).map(n => `- ${n}`));
  part('Problems:', problems.map(p => `- ${p}`));
  if (kind !== 'evening') {
    part('Saved lessons:', (state.lessons || []).map(l => `- ${l}`));
    part('Not in the backup, only on this laptop:', [...notSaved(backup), ...(backup?.held?.length ? ['To send a numbered one anyway, write "allow" and its number.'] : [])]);
    part('Saved, but I could not look inside for keys:', unlooked(backup));
  }
  const left = allowance(q); if (left) out.push('', left);
  const b = backup;
  if (!config().mainRemote) { if (kind === 'now') out.push('Backup: off. Everything is on this laptop only.'); }
  else if (b?.problems?.length) out.push(`BACKUP INCOMPLETE:\n- ${b.problems.join('\n- ')}${b.okAt ? `\nLast full backup: ${day(new Date(b.okAt))} ${clock(new Date(b.okAt))}.` : ''}`);
  else if (!b?.okAt) out.push('Backup: none has been made yet.');
  else if (t.getTime() - b.okAt > 30 * HOUR) out.push(`Backup: the last one is from ${day(new Date(b.okAt))}.`);
  else if (kind === 'evening') out.push(`Backup: done at ${clock(new Date(b.okAt))}${day(new Date(b.okAt)) === day(t) ? '' : ' yesterday'}${notSaved(b).length ? ', except what the morning message names' : ''}.`);
  return { text: out.join('\n'), asked };
}

export function reminder(list, asked) {
  return [list.every(i => i.desk) ? 'Waiting for your answer:' : 'Still waiting for your answer:', ...questions(list, asked)].join('\n');
}

export function closingText({ working, backup, home }) {
  const out = [];
  if (backup.ok && !working.length) out.push(`Safe to turn off. ${config().mainRemote ? 'Work is saved and backed up.' : 'Work is saved on this laptop; the backup is off.'}`, 'Anything unfinished carries on when the laptop is on again.');
  else {
    out.push('NOT all safe yet.');
    if (working.length) out.push(`Still working: ${working.map(i => line(i.title, 70)).join('; ')}. If you turn off now it goes on later from the last saved step.`);
    if (!backup.ok) out.push('The backup did not fully work, so some of today exists only on this laptop:', ...backup.problems.map(p => `- ${p}`), 'Turning off does not delete it.');
  }
  // Read on a phone while leaving: a long list is one line here, and stands in full under "how do things stand".
  const kept = (backup.held || []).length + (backup.left || []).length;
  if (kept > 3) out.push(`${kept} files are not in the backup, only on this laptop. Ask "how do things stand?" to see which.`);
  else if (kept) out.push('Not in the backup, only on this laptop:', ...notSaved(backup));
  if (unlooked(backup).length) out.push('Saved, but I could not look inside for keys:', ...unlooked(backup));
  if (home.length) out.push(`Kept on this laptop only, as you marked: ${home.join(', ')}.`);
  return out.join('\n');
}
