// The front door: notes the user leaves as issues in the private repository, also while the laptop is off. Runs outside the bots, which have no GitHub sign-in.
// Only the owner's count. The ticket that carries an issue's address is the proof it became one; a note that needs
// no ticket is settled with a few words (bot.mjs settle).
import { gh, orca, items, open, change, readState, queue, line, why, config, now, HOUR } from './lib.mjs';
import { found } from './desk.mjs';
import { secretIn } from '../gates/journal.mjs';

export const MARK = '<!-- crewhouse -->';
export const issueUrl = (repo, n) => `https://github.com/${repo}/issues/${n}`;
const json = args => JSON.parse(gh(args));
const mine = (who, owner) => String(who?.login || '').toLowerCase() === owner.toLowerCase();
const linked = (all, url) => all.find(i => (i.links || []).some(l => l.ref === url));

export function door(all) {
  const { repo, owner } = config(); if (!repo) return; // notes on GitHub are off
  const list = json(['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '100', '--json', 'number,title,body,author,comments']);
  change(s => {
    for (const x of list) {
      for (const c of x.comments || []) if (!mine(c.author, owner)) tellOnce(s, `comment ${c.url || c.id}`, `${line(c.author?.login, 40)} (not you) commented on issue #${x.number}. Not acted on.`);
      if (!mine(x.author, owner)) { tellOnce(s, `issue ${x.number}`, `${line(x.author?.login, 40)} (not you) opened issue #${x.number}: "${line(x.title, 80)}". Not acted on.`); continue; }
      const item = linked(all, issueUrl(repo, x.number));
      const o = s.orders[x.number] ||= {};
      if (item) {
        o.item = item.uid; s.queue = s.queue.filter(q => q.key !== `order ${x.number}`);
        // Every comment of the owner's arrives once: one written before the item existed, or on a finished, reopened issue too.
        for (const c of x.comments || []) if (mine(c.author, owner) && !String(c.body).includes(MARK) && !s.told[`own ${c.url || c.id}`]) {
          s.told[`own ${c.url || c.id}`] = 1;
          queue(s, 'note', `own ${c.url || c.id}`, `The user added to issue #${x.number} (item ${item.number} of ${item.bot}${open(item) ? '' : ', already finished: make a new item if more is asked'}): ${line(c.body, 600)}`);
        }
      } else if (!o.written && !o.settled) {
        Object.assign(o, { title: x.title, body: x.body || '' });
        queue(s, 'order', `order ${x.number}`, '', { issue: x.number });
      }
    }
  });
  writeBack(all, list);
}
function tellOnce(s, key, text) { if (!s.told[key]) { s.told[key] = 1; (s.news ||= []).push(text); } }

// What came of it goes back to the issue once: a marked comment, then close. Either step can be repeated safely.
function finish(n, text) {
  const { repo, owner } = config(), seen = json(['issue', 'view', n, '--repo', repo, '--json', 'state,comments']);
  if (!seen.comments.some(c => mine(c.author, owner) && c.body.includes(MARK))) gh(['issue', 'comment', n, '--repo', repo, '--body-file', '-'], { input: `${secretIn(text) ? 'Dealt with. The words are left out here because they looked like they held a key.' : text}\n\n${MARK}` });
  if (seen.state !== 'CLOSED') gh(['issue', 'close', n, '--repo', repo]);
  change(s => { s.orders[n].written = now().getTime(); s.queue = s.queue.filter(q => q.key !== `order ${n}`); });
}
function writeBack(all, openIssues) {
  const { repo } = config();
  const stillOpen = new Set(openIssues.map(x => x.number));
  for (const [n, o] of Object.entries(readState().orders)) {
    const number = Number(n), url = issueUrl(repo, number), item = linked(all, url);
    if (o.settled && !o.written && !item) { finish(n, o.settled); continue; }
    if (!item || o.written) continue;
    if (open(item)) {
      if (!stillOpen.has(number) && !o.withdrawn && json(['issue', 'view', n, '--repo', repo, '--json', 'state']).state === 'CLOSED') change(s => {
        s.orders[n].withdrawn = 1; queue(s, 'note', `withdrawn ${n}`, `The user closed issue #${n}, but item ${item.number} of ${item.bot} is still open. Ask whether to drop it.`);
      });
      continue;
    }
    const links = (item.links || []).filter(l => ['url', 'pr'].includes(l.kind) && l.ref !== url).map(l => l.ref), text = [item.status === 'done' ? 'Done.' : 'Dropped.', found(item) || item.closeNote || '', ...links].filter(Boolean).join('\n');
    finish(n, secretIn(text) ? `${item.status === 'done' ? 'Done' : 'Dropped'}. The note is left out here because it looked like it held a key. See item ${item.number} in Orca.` : text);
  }
}
