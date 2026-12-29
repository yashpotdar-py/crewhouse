// What the page shows, worked out from what happened. No drawing here.
import { T } from './theme.js';
const W = T.words, small = W.done.toLowerCase();
export const ROLE = { you: 'You', shard: W.lead, advocate: W.advocate, researcher: 'Researcher', planner: 'Planner', architect: 'Architect', designer: 'Designer', writer: 'Writer', engineer: 'Engineer', reviewer: 'Reviewer', served: W.done };
export const DOES = { shard: 'choosing who goes next', advocate: 'speaking for the person', researcher: 'looking it up', planner: 'writing the plan', architect: 'deciding the structure', designer: 'drawing', writer: 'writing', engineer: 'building', reviewer: 'judging' };
const midnight = t => new Date(t).setHours(0, 0, 0, 0);

// One ticket, after everything in `events`.
export function ticket(t, events, live) {
  const s = { t, who: null, seen: new Set(), round: 1, text: '', at: 0, since: 0 };
  for (const e of events) {
    if (e.who !== s.who) { if (s.who && s.who !== 'you') s.seen.add(s.who); if (e.who === 'you') s.held = s.who; s.since = e.at; s.who = e.who; }
    s.round = Math.max(s.round, e.r || 1); s.at = e.at; s.kind = e.k; if (e.k === 'ask') s.text = e.x; else if (e.x && e.k !== 'call') s.text = e.x; if (e.k === 'call') s.how = e.x;
  }
  s.need = s.who === 'you'; s.done = s.kind === 'served'; s.dropped = s.kind === 'dropped';
  // The files have the last word on what is still open.
  if (live) { s.round = t.round; if (t.over) { s.need = false; s.done = t.over === 'done'; s.dropped = t.over === 'dropped'; s.who = 'served'; } else if (t.ask) { if (!s.need) s.held = s.who; s.need = true; s.who = 'you'; s.text = t.ask.question; } else if (s.need && t.stage !== 'waiting') { s.need = false; s.who = s.held || 'shard'; } }
  s.holder = s.need ? s.held || 'shard' : s.who; s.open = !s.done && !s.dropped;
  return s;
}
export const doing = s => s.need ? 'waits for you' : s.permit ? 'asks for permission' : s.still ? 'has stopped for now' : s.done ? small : s.dropped ? 'dropped' : s.holder === 'advocate' && s.how === 'walk' ? 'trying it as the person' : DOES[s.holder] || 'about to start';

const order = (a, b) => a.at - b.at || a.i - b.i;
export function happened(rooms) { let i = 0; return rooms.flatMap(r => r.tickets.flatMap(t => t.events.map(e => ({ ...e, room: r.id, t: t.id, i: i++ })))).sort(order); }
// The last day on which anybody worked: what can be watched again.
export function lastDay(all) { const end = all.at(-1); return end ? all.filter(e => midnight(e.at) === midnight(end.at)) : []; }

// Everything on the page. `past` (a list of events) shows an earlier moment instead of now.
export function scene(data, { now, past }) {
  const live = !past, all = past || happened(data.rooms), by = Map.groupBy(all, e => e.t), today = midnight(live ? now : all[0]?.at ?? now);
  const rooms = data.rooms.map(r => {
    const jobs = r.tickets.filter(t => live || by.has(t.id)).map(t => ticket(t, by.get(t.id) || [], live)), open = jobs.filter(s => s.open), state = live && data.at?.[r.id];
    // Orca knows whether anybody is really at it. A few minutes without anyone is a pause between two steps.
    for (const s of open) if (!s.need && state && s.who) { if (state === 'permission') s.permit = true; else if (state !== 'working' && now - s.at > 4 * 60e3) s.still = true; }
    const rank = s => s.need || s.permit ? 0 : s.still ? 2 : 1; open.sort((a, b) => rank(a) - rank(b) || b.at - a.at);
    const last = jobs.filter(s => !s.open).sort((a, b) => b.at - a.at)[0];
    return { ...r, jobs, open, last, main: open[0] || (last && last.at >= today ? last : null) };
  });
  const jobs = rooms.flatMap(r => r.jobs.map(s => Object.assign(s, { room: r }))), open = jobs.filter(s => s.open);
  return { live, now, rooms, jobs, open, events: all, today, need: open.filter(s => s.need || s.permit), work: open.filter(s => !s.need && !s.permit && !s.still && s.who), still: open.filter(s => s.still), wait: open.filter(s => !s.who), served: jobs.filter(s => s.done && s.at >= today).sort((a, b) => b.at - a.at) };
}
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
export const many = (n, one, more) => `${NUM[n] || n} ${n === 1 ? one : more}`;
export const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export function when(t, now) { const d = Math.round((midnight(now) - midnight(t)) / 864e5); return d === 0 ? clock(t) : d === 1 ? `yesterday, ${clock(t)}` : `${new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(t)}`; }
export const dayName = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
// A sentence for one thing that happened: who, to whom, and what was said.
export function told(e, before) {
  const from = before && before.who !== e.who && before.who !== 'you' ? ROLE[before.who] : '';
  return e.k === 'open' ? [T.assistant, 'gave the ticket'] : e.k === 'ask' ? [ROLE[before?.who] || W.lead, 'asks you'] : e.k === 'answer' ? ['You', 'answered'] : e.k === 'served' ? [W.done, ''] : e.k === 'dropped' ? ['Dropped', ''] : e.k === 'back' ? [from || W.lead, 'sent it back to', ROLE[e.who]] : from ? [from, 'gave it to', ROLE[e.who]] : [ROLE[e.who], ''];
}
