// Stalls and unanswered questions. Nothing here wakes a model except what it puts in the queue.
import { orca, open, change, readState, queue, journal, MIN, now, day, line, why } from './lib.mjs';
import { agentOf, BUSY, liveWorkers } from './quota.mjs';
import { wake } from './desk.mjs';

const NUDGE_AFTER = 4 * MIN, STUCK_AFTER = 15 * MIN;
export const NUDGE = n => `Your item ${n} says it is in progress, but you have stopped. Read the ticket and its steps.md and go on from the first missing step. If you are waiting for something, set the item to say what.`;

// Only an item that claims to be worked on, and only when nothing at all is working on it.
export function idle(i, agents) {
  if (i.status !== 'in_progress' || i.question || i.assignee?.kind === 'owner' || i.paused) return false;
  if (i.snoozedUntil > now().getTime() || liveWorkers(i).length || (i.links || []).some(l => l.kind === 'automation' && l.active)) return false;
  const a = agentOf(agents, i);
  if (a || i.desk) return !BUSY.includes(a?.state);
  // Its chat is not listed (a crash). Another chat of the same bot working still counts as at work.
  const folder = `/.orca/bots/${i.bot.toLowerCase()}`;
  return !agents.some(x => BUSY.includes(x.state) && String(x.worktreeId || '').toLowerCase().replace(/\\/g, '/').endsWith(folder));
}

export function send(i, agent, text) {
  if (i.desk) wake(i, agent ? [agent] : [], text);
  else if (agent && agent.kind !== 'terminal') orca('agent', 'send', `orca_session_id:${agent.orcaSessionId}`, text);
  else orca('orchestration', 'send', '--to', `bot:${i.bot}`, '--item', String(i.number), '--type', 'handoff', '--subject', `Item ${i.number}`, '--body', text);
}

export async function stalls(all, agents, q) {
  const t = now().getTime(); const notes = [];
  // With the allowance used up a chat stops on purpose, and Orca carries on after the reset.
  const spent = q.known && (q.five >= 99 || q.week >= 99);
  for (const i of all) {
    const m = readState().stall[i.uid] || {};
    if (!open(i) || spent || !idle(i, agents)) { if (m.since) change(s => { delete s.stall[i.uid].since; }); continue; }
    if (!m.since) { change(s => { (s.stall[i.uid] ||= {}).since = t; }); continue; }
    if (m.escalated) {
      // Stopped again after it was already told: no second nudge, one line in the next summary.
      if (m.since > m.escalated && !(m.again >= m.since) && t - m.since >= NUDGE_AFTER) change(s => { s.stall[i.uid].again = t; });
      continue;
    }
    if (!m.nudged && t - m.since >= NUDGE_AFTER) {
      // Written down first: a crash here must never lead to a second nudge.
      change(s => { s.stall[i.uid].nudged = t; });
      try { send(i, agentOf(agents, i), NUDGE(i.number)); notes.push([i, 'nudged', 'In progress, but its agent had stopped.']); }
      catch (e) { change(s => { s.stall[i.uid].failed = why(e); s.stall[i.uid].nudged = t - STUCK_AFTER; }); }
    } else if (m.nudged && (m.failed || t - Math.max(m.nudged, m.since) >= STUCK_AFTER)) {
      change(s => {
        s.stall[i.uid].escalated = t;
        queue(s, 'stuck', `stuck ${i.uid}`, `Item ${i.number} of ${i.bot}, "${line(i.title)}", is in progress but nothing is working on it${m.failed ? ' and it could not be nudged' : ' and a nudge did not help'}.`, { uid: i.uid, bot: i.bot, number: i.number });
      });
      notes.push([i, 'stalled', 'Still stopped after the nudge; told the assistant.']);
    }
  }
  for (const [i, event, note] of notes) await journal(i.bot, event, note, i.number);
}

// The morning message is the reminder. Only on a day without one is an older question brought up by itself, once.
export async function reminders(all) {
  const t = now(); const due = [];
  change(s => {
    // Orca brings a bot's question to the phone by itself. That of a terminal room is brought by the assistant, once.
    for (const i of all.filter(i => i.desk && i.status === 'needs_you')) queue(s, 'remind', `ask ${i.uid} ${i.question.eventId}`, '', { uid: i.uid, bot: i.bot, number: i.number });
    for (const i of all.filter(i => i.status === 'needs_you' && i.question)) {
      const m = s.asked[`${i.uid} ${i.question.eventId}`] ||= { at: t.getTime() };
      if (!m.reminded && s.morning !== day(t) && day(t) > day(new Date(m.at)) && t.getHours() >= 9) { m.reminded = t.getTime(); due.push(i); }
    }
    for (const i of due) queue(s, 'remind', `remind ${i.uid} ${i.question.eventId}`, '', { uid: i.uid, bot: i.bot, number: i.number });
  });
  for (const i of due) await journal(i.bot, 'reminded', 'The question had no answer since an earlier day.', i.number);
}
