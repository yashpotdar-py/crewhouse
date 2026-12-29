// May a new ticket start? No model: the figures come from `orca account list`.
import { orca, items, open, field, MIN, now, line, config } from './lib.mjs';
import { sessionOf } from './desk.mjs';

export const LIMIT = 80, CREW = 3, OLD = 30 * MIN;

export function quota() {
  // Some accounts (a company's, a cloud provider's) show no figures. Then only the number of workers is limited.
  if (config().allowance === false) return { known: true, none: true, five: 0, week: 0 };
  let c; try { c = orca('account', 'list').rateLimits?.claude; } catch (e) { return { known: false, why: 'Orca did not answer' }; }
  const w = [c?.session, c?.weekly];
  if (c?.status !== 'ok' || w.some(x => !Number.isFinite(x?.usedPercent))) return { known: false, why: 'the figures are missing' };
  const t = now().getTime();
  const over = x => x.resetsAt && x.resetsAt < t, dated = Number.isFinite(c.updatedAt) && c.updatedAt <= t + 10 * MIN;
  // Old figures still say something: under the limit, or over it in a window that has since ended.
  if (!dated || t - c.updatedAt > OLD || w.some(over)) return { known: false, why: 'the figures are old', ...(dated && { last: { under: w.every(x => x.usedPercent < LIMIT || over(x)) } }) };
  return { known: true, five: w[0].usedPercent, week: w[1].usedPercent, fiveReset: c.session.resetDescription, weekReset: c.weekly.resetDescription };
}

export const agentOf = (agents, i) => i.desk ? sessionOf(agents, i) : agents.find(a => a.orcaSessionId && a.orcaSessionId === String(i.chat?.id || '').replace(/^orca_session_id:/, ''));
export const BUSY = ['working', 'blocked', 'waiting'];
export const liveWorkers = i => (i.links || []).filter(l => l.kind === 'dispatch' && l.state === 'working');

// Tickets being worked by a room (the assistant's own routine is not crew), plus every running worker.
export function atWork(all, agents, chief) {
  let n = 0;
  for (const i of all.filter(open)) {
    n += liveWorkers(i).length;
    if (!liveWorkers(i).length && i.status === 'in_progress' && i.bot.toLowerCase() !== chief && agentOf(agents, i)?.state === 'working') n++;
  }
  return n;
}

// Asked directly, then work for others, then their own, then research; oldest first.
export function rank(i) {
  if (/^chat\b/i.test(field(i, 'From'))) return 0;
  if (i.bot === 'research') return 3;
  return /^others/i.test(field(i, 'Kind')) ? 1 : 2;
}
export const ready = all => all.filter(i => i.status === 'planned' && i.assignee?.kind !== 'owner').sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt);

// The one answer to "may a ticket start?". On old figures one may start only while nobody is at work and they were under
// the limit (or that window is over): the running session renews them, and until then "at work" refuses the next.
export function mayStart({ all, agents, q = quota(), chief, closing }) {
  if (closing) return { yes: false, why: 'it is closing time' };
  const n = all && agents ? atWork(all, agents, chief) : null;
  if (!q.known) {
    if (q.last?.under && n === 0) return { yes: true, why: 'the usage figures are old, they were under the limit and nobody is at work' };
    return { yes: false, unknown: true, why: `Claude's usage is not known: ${line(q.why)}` };
  }
  if (q.five >= LIMIT) return { yes: false, why: `the 5-hour allowance is ${q.five}% used; it resets ${q.fiveReset || 'later'}` };
  if (q.week >= LIMIT) return { yes: false, why: `the weekly allowance is ${q.week}% used; it resets ${q.weekReset || 'later'}` };
  if (n === null) return { yes: false, unknown: true, why: 'I cannot see who is at work' };
  if (n >= CREW) return { yes: false, why: `${n} are already at work` };
  return { yes: true, why: 'there is room' };
}
