// Where a ticket stands and the one thing to do next, worked out from its files alone. A Lead that was stopped,
// or a new one that knows nothing, runs "next" and goes on. It also does the copying and moving that needs no judgement.
//   node crew/ticket.mjs open <item number>     make the ticket folder from the Orca item, or find it
//   node crew/ticket.mjs next <ticket folder>   what to do now
//   node crew/ticket.mjs back <ticket folder> <role>   that helper came back finished
//   node crew/ticket.mjs asked <ticket folder>  the user was asked; the ticket waits
// In a room that works in the terminal there is no Orca item (running/desk.mjs), so there also:
//   node crew/ticket.mjs ask <ticket folder> "<why>" "<question?>" "<choice you recommend>" "<choice>"...   ask the user; the ticket waits
//   node crew/ticket.mjs aside <ticket folder> (the same words)   ask, and go on without waiting
//   node crew/ticket.mjs answer <ticket folder> "<their words>"   the user answered here, in the session
//   node crew/ticket.mjs close <ticket folder> "<closing note>" "<file or page they would open first>"
//   node crew/ticket.mjs mend <ticket folder> "<what must become true>"   passed, but with a flaw worth mending: once
//   node crew/ticket.mjs serve <ticket folder>  the final check's check, then the result goes into the room's main code
//   node crew/ticket.mjs learned <ticket folder> <lesson id | nothing>   the last step
//   node crew/ticket.mjs cancel <ticket folder>
// Its memory is its own lines in steps.md, "<time> lead r<round>: <what> <more>":
//   <role>-back [PASS|FAIL <version of the work> <time of the verdict file>], redo-<role> <why>, own <size asked for>, again <why>, unchanged, mend <why>,
//   red <why> (the project's own check failed), looked and polished (a stranger's look and the work on the looks, once, for a showpiece),
//   asked <answers so far> <mark of each>, answered <mark of the new one>, approved, granted (one more round), smaller
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { check, checks, head } from '../gates/check-format.mjs';
import { add } from '../gates/journal.mjs';
import { pass } from '../gates/final-check.mjs';
import { house, orca, field, roomOf, line } from '../running/lib.mjs';
import * as desk from '../running/desk.mjs';
import { projectCheck, secondLook, keepVerdict } from './again.mjs';

const text = f => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch { return ''; } };
const save = (f, t) => { fs.writeFileSync(f + '.tmp', t); fs.renameSync(f + '.tmp', f); };
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const HELPERS = ['advocate', 'researcher', 'planner', 'architect', 'designer', 'writer', 'engineer', 'reviewer'], MAKERS = ['designer', 'writer', 'engineer'];
const FIELD = /^\s*(?:[-*]\s*)?`?(Size|Kind|For|From|Room):/i; const BOX = /^(\s*(?:[-*+]|\d+[.)])\s*)\[\s*[^\]\s]?\s*\]/;
export class Wrong extends Error {}
const wrong = m => { throw new Wrong(m); };
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ME = `node ${fileURLToPath(import.meta.url).replace(/\\/g, '/')}`, run = (cmd, ...a) => `${ME} ${[cmd, ...a].join(' ')}`;
const mark = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 8);
const tries = f => { try { return f(); } catch { return undefined; } };

const hash = d => { const all = tries(() => fs.readdirSync(d, { withFileTypes: true, recursive: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort()) || []; if (!all.length) return '-';
  const h = crypto.createHash('sha256'); for (const f of all) h.update(path.relative(d, f) + '\0').update(fs.readFileSync(f)); return h.digest('hex').slice(0, 12); };

export function load(folder) {
  const dir = path.resolve(folder), file = path.join(dir, 'ticket.md'), p = head(text(file));
  if (!p) wrong(`${dir} holds no ticket.md that can be read. Start with: open <item number>`);
  const { h, body } = p, room = path.resolve(dir, '..', '..'), id = path.basename(dir), steps = text(path.join(dir, 'steps.md')), plan = text(path.join(dir, 'plan.md')).trimEnd();
  if (h.ticket !== id) wrong(`the folder is ${id}, but ticket.md says ${h.ticket}`);
  const round = +h.round || 1, code = path.join(room, 'code');
  // Only this script's own lines count, so a helper's words can never move the ticket.
  const log = [...steps.matchAll(/^(\d{4}-\d\d-\d\d \d\d:\d\d) lead r(\d+): (\S+)(?: (.*))?$/gm)].map((m, i) => ({ i, at: m[1], round: +m[2], what: m[3], more: m[4] || '' })).filter(l => l.what !== 'calls').map((l, i) => ({ ...l, i }));
  const last = (what, any) => log.findLast(l => (any || l.round === round) && l.what === what), place = what => last(what)?.i ?? -1;
  // A return counts until that role is asked for again in the same round.
  const back = role => place(`${role}-back`) > place(`redo-${role}`) ? last(`${role}-back`) : undefined;
  const made = MAKERS.map(back).filter(l => l && l.i > place('redo-maker')).sort((a, b) => a.i - b.i).at(-1);
  const said = (/^## Answers[ \t]*\n((?:(?!## ).*(?:\n|$))*)/m.exec(body)?.[1] || '').split('\n').filter(l => /^- \S/.test(l));
  // The version of the work: what was passed must be what is served. A commit, or for a result without code its files.
  const branch = tries(() => git(code, 'rev-parse', '--short=12', '--verify', '-q', `refs/heads/ticket/${id}`)), texts = hash(path.join(dir, 'result')), version = [branch, texts !== '-' && texts].filter(Boolean).join('+') || '-';
  // The answer to the last question: the line that was not there when it was asked, wherever it was put.
  const heard = log.findLast(l => l.what === 'answered'), word = (heard?.more && said.find(l => mark(l) === heard.more) || said.at(-1) || '').slice(2);
  return { dir, at: dir.replace(/\\/g, '/'), desk: desk.isDesk(path.basename(room)), file, h, body, room, name: path.basename(room), id, n: id.split('-').at(-1), plan, round, log, last, back, made, said, word, branch, version, code, copy: path.join(code, '.work', id), list: checks(body),
    status: /STATUS:[ \t]*(ready|needs-approval|needs-answer)\W*$/.exec(plan)?.[1], crew: [...(/^\W*CREW:(.*)$/m.exec(plan)?.[1] || '').toLowerCase().matchAll(/[a-z]+/g)].map(m => m[0]).filter(r => ['architect', ...MAKERS].includes(r)), nobody: /^nobody\b/i.test(h.for || ''), asks: desk.isDesk(path.basename(room)) && /^Kind: research/m.test(text(path.join(room, 'charter.md'))), small: h.size === 'small' };
}
const note = (t, what, more = '') => { const f = path.join(t.dir, 'steps.md'), had = text(f); fs.appendFileSync(f, `${had && !had.endsWith('\n') ? '\n' : ''}${stamp()} lead r${t.round}: ${what}${more ? ' ' + line(more, 300) : ''}\n`); };
// Who is called to work, for whoever looks on (look/orca-live). It never moves the ticket: load() leaves these lines out.
const calls = (t, role, words) => { const said = `calls ${role}${/"(walk|before|look|polish)"/.exec(words)?.[1].replace(/^/, ' ') || ''}`, mine = text(path.join(t.dir, 'steps.md')).split('\n').filter(l => / lead r\d+: /.test(l)).at(-1) || ''; if (!mine.endsWith(`r${t.round}: ${said}`)) note(t, said); };
// Changes named lines of the head, and nothing else.
const set = (t, changes) => { const old = text(t.file); let s = old; for (const [k, v] of Object.entries(changes)) s = s.replace(new RegExp(`^${k}:.*$`, 'm'), () => `${k}: ${v}`); if (s !== old) save(t.file, s); };
const told = (t, event, words, proof) => {
  const entry = { room: t.name, ticket: t.id, who: 'lead', event, note: line(words, 190), ...(proof && { proof }) };
  // Words that look like a key are kept out of the Journal, but never stop the ticket.
  try { add(entry); } catch (e) { if (!/secret/.test(e.message)) throw e; add({ ...entry, note: 'Details withheld: they looked like a secret.' }); }
};
// The phone sees the item, so each turn of the road is said there. A silent Orca must not stop the work: the files are the truth.
const show = (t, words) => t.desk ? undefined : tries(() => orca('bot', 'item', 'comment', t.n, '--text', words));
// A terminal room says it on its workspace: who is at work on what.
const sign = (t, words, status, unread) => { if (t.desk) desk.sign(t.name, `${t.n} · ${words}: ${t.h.title}`, status, unread); };
const first = (t, f) => text(path.join(t.dir, f)).split('\n')[0].trim();
const call = (t, role, words = '') => (calls(t, role, words), sign(t, role, ['reviewer', 'advocate'].includes(role) && t.made ? 'in-review' : 'in-progress'), `Call: ${role}${words ? ` ${words}` : ''}. When it comes back finished, run: ${run('back', t.at, role)}`);
const asking = (t, why, choices) => `${run('ask', t.at)} "${why}" "<question?>" ${choices.map(c => `"${c}"`).join(' ')}`;
// Something people should stop for gets one stage more: when it works, the advocate looks as a stranger who has read nothing, and the designer then works on its looks alone.
// The maker alone does not see it: tried on 2026-12-28, a polish without a stranger's words lifted two pages from 6 to 7 of 10, one with them to 8.
const toPolish = t => /^\W*LOOK:[ \t]*showpiece\b/im.test(t.plan) && t.branch && !!t.last('engineer-back', true) && !t.log.some(l => l.what === 'polished') && fs.existsSync(path.join(t.copy, '.git'));
const looked = t => t.log.some(l => l.what === 'looked');
const stuck = t => t.desk ? `ask the user: ${asking(t, '<what is wrong>', ['Try again', 'Drop it'])}` : `ask the user on the item, then run: ${run('asked', t.at)}`;
const ask = (t, why, choices) => t.desk ? `Stop here: ${why}.\nAsk the user in plain words what to do: ${asking(t, '<what is wrong>', choices)}` : `Stop here: ${why}.\nUnless the item stands on needs-you with this very question unanswered (orca bot item show ${t.n}), ask the user there, in plain words, what to do: orca bot item set ${t.n} --status needs-you --comment "<what is wrong>" --ask "<question?>" ${choices.map(c => `--option "${c}"`).join(' ')}\nThen run: ${run('asked', t.at)}`;

export function open(number) {
  if (desk.folder(number) && desk.isDesk(/^(.*)-\d+$/.exec(number)[1])) {
    const t = load(desk.folder(number)); if (!t.log.length) { note(t, 'opened'); told(t, 'opened', t.h.title); }
    return `Ticket folder: ${t.at}\n${next(t.dir)}`;
  }
  if (!/^\d+$/.test(number || '')) wrong('give the item number');
  const { item: i } = orca('bot', 'item', 'show', number), bot = i.assignee?.kind === 'bot' && i.assignee.name || i.owner?.name, name = roomOf(bot);
  const room = path.join(house(), 'rooms', name), id = `${name}-${number}`, dir = path.join(room, 'tickets', id);
  if (!fs.existsSync(path.join(room, 'charter.md'))) wrong(`item ${number} belongs to ${bot}, which has no room`);
  if (!fs.existsSync(path.join(dir, 'ticket.md'))) {
    // The lines "Size: ..." and so on stand at the end. The same words further up are part of the wish.
    const rows = String(i.description || '').replace(/\r/g, '').split('\n'), tail = []; while (rows.length && !rows.at(-1).trim()) rows.pop(); while (rows.length && FIELD.test(rows.at(-1))) tail.unshift(rows.pop());
    const is = k => field({ description: tail.join('\n') }, k), one = (k, list, or) => list.find(x => is(k).toLowerCase().startsWith(x)) || or;
    fs.mkdirSync(dir, { recursive: true });
    save(path.join(dir, 'ticket.md'), desk.firstText({ id, title: i.title, wanted: rows.join('\n'), done: i.doneMeans, size: one('Size', ['small', 'normal', 'large'], 'normal'), kind: one('Kind', ['others', 'own'], 'own'), who: is('For'), from: /^issue #\d+$/i.test(is('From')) ? is('From').toLowerCase() : 'chat' }));
    const bad = check('ticket', path.join(dir, 'ticket.md')); if (bad.length) wrong(`ticket.md was made but needs repair by hand: ${bad.join('; ')}`);
  }
  const t = load(dir); if (!t.log.length) { note(t, 'opened'); told(t, 'opened', line(i.title, 150)); }
  if (!['in_progress', 'needs_you', 'done', 'canceled'].includes(i.status)) orca('bot', 'item', 'set', number, '--status', 'in-progress');
  return `Ticket folder: ${t.at}\n${next(dir)}`;
}

// Every line that looks like a checkbox counts. One written another way is sent back, never skipped.
const boxes = text => text.split('\n').filter(l => BOX.test(l)).map(l => l.trimEnd().replace(/^- \[x\]/i, '- [ ]'));
const malformed = list => { const want = checks(`## Done means\n${list.join('\n')}`), bad = want.find((c, i) => c.bad || c.n !== i + 1); return bad && `this check is not in the form "- [ ] <number>. <check> | proof: proof/<file>", or its number is out of order: ${bad.bad || `${bad.n}. ${bad.text}`}`; };
// The plan's checks go into the ticket word for word, as long as nobody has built against them, or if the user has it made smaller. Says what is wrong, or null.
function copyChecks(t, allowed) {
  const planned = boxes(t.plan); if (!planned.length) return 'plan.md holds no checks';
  const want = checks(`## Done means\n${planned.join('\n')}`), bad = malformed(planned), same = l => JSON.stringify(l.map(c => c.bad || [c.n, c.text, c.proof]));
  if (bad) return `plan.md: ${bad}`;
  if (same(t.list) === same(want)) return null;
  if (!allowed && (t.round > 1 || t.log.some(l => /^(designer|writer|engineer)-back$/.test(l.what)) || t.list.some(c => c.ticked))) return 'the checks in plan.md changed after building began. The ticket keeps its own: plan.md must hold them word for word as in ticket.md';
  save(t.file, text(t.file).replace(/^## Done means[ \t]*\n[\s\S]*$/m, () => `## Done means\n${planned.join('\n')}\n`)); return null;
}

// Where a served ticket's files are now, so that the link given to the user still works when the copy is gone.
function servedFiles(t) {
  const m = tries(() => git(t.code, 'log', '-1', '--merges', '--format=%H', `--grep=^${t.id}:`)); if (!m) return `They are in ${t.at}/result`;
  const all = tries(() => git(t.code, 'diff', '--name-only', `${m}^1`, m))?.split('\n').filter(f => f && f !== 'CHECK') || [];
  return `They are in ${t.code.replace(/\\/g, '/')} : ${all.slice(0, 12).join(', ')}${all.length > 12 ? ' and more' : ''}`;
}

export function next(folder) {
  const t = load(folder);
  if (t.h.stage === 'cancelled') return 'Cancelled. Nothing to do.';
  if (t.asks && t.h.stage === 'served') { if (!first(t, 'closing.md')) return close(folder, text(answerOf(t)), answerOf(t)); return learned(folder, 'nothing'); }
  if (t.asks && t.h.stage === 'learned') return `Finished. Your last message is the answer, word for word as it stands in ${t.at}/result/answer.md , and nothing else.`;
  if (t.h.stage === 'learned' && t.desk) return 'Finished. Say in one line what they have now, and stop.';
  if (t.h.stage === 'learned') return `Finished. If the item is still open: orca bot item done ${t.n} --note "<what they have now, in one plain sentence>"`;
  if (t.h.stage === 'served') return `Served. ${servedFiles(t)}\nNow: 1. ${t.desk ? first(t, 'closing.md') ? 'the closing note is written' : `write the closing note: ${run('close', t.at)} "<what they have now and how to use it, one or two plain sentences>" "<full path of the file or page they would open, from there>"` : `close the item: orca bot item link ${t.n} "<full path of the file or page they would open, from there>", then orca bot item done ${t.n} --note "<what they have now and how to use it, one or two plain sentences>"`}\n2. what did this ticket teach that another room could use? Offer it as SOUL.md says, then run: ${run('learned', t.at, '<lesson id>')} , or with the word nothing in place of the id`;
  if (t.h.stage === 'waiting') {
    const [count = 0, seen = ''] = (t.last('asked', true)?.more || '').split(' '), had = seen.split(','), fresh = t.said.length > +count && (t.said.findLast(l => !had.includes(mark(l))) || t.said.at(-1));
    if (!fresh && t.desk) return `Waiting for the user. You are woken when they answer. If they answer here, in this session, run: ${run('answer', t.at)} "<their words>" . Until then leave it.`;
    if (!fresh) return `Waiting for the user. When the answer is in, add it as the last line under "## Answers" in ticket.md: "- <date>: <question, with the choices it offered> -> <their words>". Then run: ${run('next', t.at)} . Until then leave it.`;
    note(t, 'answered', mark(fresh)); told(t, 'answered', fresh.slice(2)); set(t, { stage: 'plan' }); if (!t.desk) tries(() => orca('bot', 'item', 'set', t.n, '--status', 'in-progress'));
    return next(folder);
  }
  const answered = t.last('answered', true)?.i ?? -1, { word } = t;
  const heard = answered >= 0 && answered === t.log.length - 1 ? `The user answered: ${word}\nIf that asks something of you, do it first.\n` : '';
  // Dropped means dropped, however good the work looks by now.
  if (answered > (t.last('asked', true)?.i ?? -1) && /^(drop|cancel)( it)?\b[^a-z]*$/i.test(word.split('->').at(-1).trim())) return `The user answered: ${word}\nRun: ${run('cancel', t.at)}`;
  const stage = s => { if (t.h.stage !== s) { set(t, { stage: s }); t.h.stage = s; if (s === 'work' && !t.last('started')) { note(t, 'started'); told(t, 'started', `Round ${t.round}`); } } };
  const fails = ['reviewer', 'advocate'].filter(r => /^FAIL/.test(t.back(r)?.more || '')), failed = fails.at(-1);
  // "Make it smaller": the plan is cut at the user's word, and the same ticket goes on with what it has.
  const cut = t.last('smaller'), less = 'What kept failing (verdict.md says what) is left out and named under "Not included"; what stays is not made easier';
  if (failed && !cut && answered > t.back(failed).i && /\bsmaller\b/i.test(word.split('->').at(-1))) {
    note(t, 'smaller'); told(t, 'answered', 'Made smaller at the user\'s word.');
    return `The user answered: ${word}\n${t.small ? `Make the ticket smaller yourself, in its text and its checks. ${less.replace('under "Not included"', 'under "## Wanted"')}. Then run: ${run('next', t.at)}` : call(t, 'planner', `to make plan.md smaller, as the user says. ${less}`)}`;
  }
  if (cut && !t.small && (t.last('planner-back')?.i ?? -1) < cut.i) return call(t, 'planner', `to make plan.md smaller, as the user says. ${less}`);
  if (t.asks) return question(t, { answered, word, heard, stage });
  if (!t.small) {
    if (t.round === 1 && !t.nobody && !fs.existsSync(path.join(t.dir, 'person.md'))) { stage('plan'); return call(t, 'advocate', 'with the word "before"'); }
    if (!t.status) { stage('plan'); return call(t, 'planner', '(first the researcher, if a fact that decides the plan is missing)'); }
    if (t.status !== 'ready') {
      // Only an answer to a question asked about this very plan counts.
      const planned = Math.max(t.last('planner-back', true)?.i ?? -1, t.last('approved', true)?.i ?? -1), put = t.last('asked', true)?.i ?? -1, reply = word.split('->').at(-1).trim();
      if ((answered <= planned || put <= planned) && t.desk) return `plan.md ends with ${t.status}. Ask the user: ${asking(t, '<why, short>', t.status === 'needs-approval' ? ['Yes', 'No'] : ['<what the planner recommends>', '<other choice>'])}`;
      if (answered <= planned || put <= planned) return `plan.md ends with ${t.status}. Unless the item stands on needs-you with this very question unanswered (orca bot item show ${t.n}), ask the user there: orca bot item set ${t.n} --status needs-you --comment "<why, short>" --ask "<question?>" ${t.status === 'needs-approval' ? '--option "Yes" --option "No"' : '--option "<what the planner recommends>" --option "<other choice>"'} --recommended 1\nThen run: ${run('asked', t.at)}`;
      // Only a plain yes is one. It is written into the plan, so that no later answer can be taken for it.
      if (t.status !== 'needs-approval' || !/^yes\b/i.test(reply) || /\b(but|except|only|without|not|no|if|unless|instead|also|first)\b/i.test(reply)) return `The user answered: ${word}\n${call(t, 'planner', 'to bring the plan in line with it. What the user has now allowed needs no second question')}`;
      save(path.join(t.dir, 'plan.md'), `${t.plan.replace(/STATUS:[ \t]*needs-approval(\W*)$/, 'STATUS: ready$1').trimEnd()}\n`); t.plan = text(path.join(t.dir, 'plan.md')).trimEnd(); note(t, 'approved');
    }
    const bad = copyChecks(t, !!cut); if (bad) return `${bad}. Tell the planner exactly that. ${call(t, 'planner')}`;
    if (t.round === 1) {
      if (!/^\W*CREW:/m.test(t.plan)) return `plan.md has no line "CREW: <roles, in order>". Tell the planner. ${call(t, 'planner')}`;
      const todo = t.crew.find(r => !t.back(r)); if (todo) { stage('work'); return heard + call(t, todo); }
    }
  } else if (!boxes(t.body).length) return 'Small ticket: write its checks yourself under "## Done means" in ticket.md, each "- [ ] 1. <what is done and what is then seen> | proof: proof/<file>". Two to four are enough. If it is not small after all, change "size". Then run: ' + run('next', t.at);
  else if (malformed(boxes(t.body))) return `ticket.md: ${malformed(boxes(t.body))}. Write it right yourself, then run: ${run('next', t.at)}`;
  const seen = fs.existsSync(path.join(t.dir, 'person.md'));
  // The advocate looks at the first result too, even if the reviewer failed it, so that all is mended at once and not in the last round.
  if (failed && seen && !t.log.some(l => l.what === 'advocate-back' && l.more)) { stage('check'); return call(t, 'advocate', '- a new one, with the word "walk". The reviewer found something already; the advocate looks now as well, so that all is repaired together'); }
  const found = fails.length > 1 ? 'the reviewer and the advocate both found something to repair, see verdict.md and person-verdict.md' : failed === 'reviewer' ? 'the reviewer found something to repair, see verdict.md' : 'the advocate found something to repair, see person-verdict.md';
  if (failed && t.round < 3) return again(t, found);
  if (failed && answered <= t.back(failed).i) return ask(t, `three rounds are used up, and ${found}`, ['One more round', 'Make it smaller', 'Drop it']);
  if (failed && cut) return again(t, 'the user has it made smaller: the result follows the checks as they are now, and what was left out is taken out of it', true);
  // Anything but "drop it" lets the work go on: one round for each answer.
  if (failed) return `The user answered: ${word}\nTell the maker that too.\n${again(t, found, true)}`;
  if (!t.made) {
    stage('work'); const why = t.log.findLast(l => ['again', 'redo-maker'].includes(l.what))?.more;
    return heard + (why ? `Round ${t.round}: ${why}.\n${call(t, 'engineer', '(or the writer or designer, if the fault is in their part), with that sentence')}` : call(t, 'engineer', '(or the writer, if the result is only text)'));
  }
  if (toPolish(t)) return heard + (looked(t) ? call(t, 'designer', 'with the word "polish"') : call(t, 'advocate', '- a new one, with only the ticket folder path and the word "look"'));
  stage('check');
  // A verdict on an older version of the work is no verdict.
  const missing = r => t.back(r)?.more.split(' ')[1] !== t.version;
  if (missing('reviewer')) secondLook(t, git); // what changed since the last review, if there was one
  if (missing('reviewer')) return heard + call(t, 'reviewer', '- a new one, with only the ticket folder path');
  if (fs.existsSync(path.join(t.dir, 'person.md')) && missing('advocate')) return heard + call(t, 'advocate', `- a new one, with the word "walk"`);
  const notes = t.log.some(l => l.what === 'mend') ? '' : `Read the notes in verdict.md first. Is there something you would have to warn the user of, and that the maker can mend? Then have it mended, once: ${run('mend', t.at, '"<what must become true>"')}\nOtherwise: `;
  return `${heard}Everyone passed it. ${notes}Run: ${run('serve', t.at)}`;
}

// A research room answers questions, on a shorter road: what is known already, the researcher, a short answer.
// A full one, where much hangs on it, has checks and a reviewer as well.
const answerOf = t => path.join(t.dir, 'result', 'answer.md');
function answerWrong(t) {
  const a = text(answerOf(t)).trim(), words = a.replace(/https?:\S+/g, '').split(/\s+/).length; if (!a) return 'it is not there yet';
  if (!/^\W*How sure\b/im.test(a)) return 'the line "How sure: ..." is missing'; if (words > 150) return `it is too long: ${words} words, about 100 are wanted`;
  if (/\b[A-Z]:[\\/]/.test(a)) return 'it names a path on the laptop, which nobody can open on a phone'; if (!/https?:\/\//.test(a) && !/^\W*Not found\b/i.test(a)) return 'it has no link to a source. If nothing was found, begin with "Not found"';
}
function question(t, { answered, word, heard, stage }) {
  if (!t.small) { note(t, 'own', t.h.size); set(t, { size: 'small' }); return next(t.dir); }
  const list = boxes(t.body), own = !!t.last('own', true) || list.length > 0, found = t.last('researcher-back', true), wrongNow = answerWrong(t), to = `${t.at}/result/answer.md`;
  if (own && !list.length) { stage('plan'); return `This is a full question. Write its checks under "## Done means" in ticket.md, each "- [ ] 1. <what the answer must settle> | proof: proof/<file>". Two to five are enough. Then run: ${run('next', t.at)}`; }
  if (malformed(list)) return `ticket.md: ${malformed(list)}. Write it right yourself, then run: ${run('next', t.at)}`;
  if (!found && (own || wrongNow)) {
    stage('work'); const held = !text(answerOf(t)).trim() ? '' : `${to} : ${wrongNow || 'a full question needs the researcher, even so'}.\n`;
    return `${heard}${held}Look first at what is known, as your page says.${own ? '' : ` If a fact there is in date and answers it already, write ${to} from it and run: ${run('next', t.at)}\nOtherwise:`} ${call(t, 'researcher', own ? 'with the depth standard, or deep or decision if much hangs on it' : 'with the depth scout')}`;
  }
  const failed = /^FAIL/.test(t.back('reviewer')?.more || ''), why = 'the reviewer found something wrong, see verdict.md';
  if (failed && t.round >= 3 && answered <= t.back('reviewer').i) return ask(t, `three rounds are used up, and ${why}`, ['One more round', 'Drop it']);
  if (failed) return again(t, why, t.round >= 3);
  const [verdict, judged] = t.log.findLast(l => l.what === 'reviewer-back')?.more.split(' ') || [];
  if (verdict === 'FAIL' && judged === t.version) { stage('work'); return `${heard}Round ${t.round}: ${why}. Is a fact missing or wrong, send the researcher again with exactly that. Then write ${to} anew and run: ${run('next', t.at)}`; }
  if (wrongNow) { stage('work'); return `${heard}Write the answer to ${to} , as your page says: ${wrongNow}. Then run: ${run('next', t.at)}`; }
  stage('check');
  if (own && t.back('reviewer')?.more.split(' ')[1] !== t.version) return heard + call(t, 'reviewer', '- a new one, with only the ticket folder path');
  return `${heard}${own ? 'Everyone passed it' : 'The answer stands'}. Run: ${run('serve', t.at)}`;
}

// A helper came back. Its file is looked at, never its word.
export function back(folder, role) {
  if (!HELPERS.includes(role)) wrong(`"${role}" is not one of: ${HELPERS.join(', ')}`);
  const t = load(folder), at = f => path.join(t.dir, f), short = why => `NOT FINISHED: ${why}\nAnswer what it asks, or send it on to finish (SendMessage), or call a new ${role} with the folder. Then run this again.`;
  if (role === 'reviewer') sweep(t);
  if (role === 'planner' && !t.status) return short('plan.md has no STATUS line at its end');
  if (role === 'architect' && !first(t, 'architecture.md')) return short('there is no architecture.md');
  if (role === 'advocate' && t.made && toPolish(t) && !looked(t)) { if (!text(at('looks.md')).trim()) return short('there is no looks.md'); note(t, 'looked'); return next(folder); }
  if (role === 'designer' && t.made && toPolish(t)) {
    // The designer may not run the tests, so this script does. What breaks them three times is put aside, not lost, and the work goes on as it was.
    const red = projectCheck(t.copy), reds = t.log.filter(l => l.what === 'red-polish').length;
    if (red && !red.missing && reds < 2) { note(t, 'red-polish', line(red.why, 120)); return short(`after the polish, ${red.why}`); }
    if (red && !red.missing) { git(t.copy, 'stash', 'push', '-u', '-q', '-m', `${t.id}: polish that broke the tests`); note(t, 'polished', 'put aside: it broke the tests'); return next(folder); }
    if (git(t.copy, 'status', '--porcelain')) { git(t.copy, 'add', '-A'); git(t.copy, 'commit', '-q', '-m', `${t.id}: its looks`); }
    note(t, 'polished'); return next(folder);
  }
  if (role === 'designer' && !first(t, 'design.md')) return short('there is no design.md');
  if (role === 'writer' && !fs.existsSync(at('result'))) return short('there is nothing in result/');
  if (role === 'engineer') {
    if (!fs.existsSync(path.join(t.copy, '.git'))) return short('there is no copy of the code for this ticket');
    const open = git(t.copy, 'status', '--porcelain'); if (open) return short(`work in the copy is not committed:\n${open.slice(0, 400)}`);
    if (/^\S+ \S+ engineer: BLOCKED/.test(text(at('steps.md')).split('\n').filter(l => / engineer: /.test(l)).at(-1) || '')) return short('its last line in steps.md says BLOCKED');
    // Once it is sent back; a second time the engineer means it, and a new reviewer decides. The rounds end that.
    const sent = t.log.findLast(l => ['again', 'redo-maker'].includes(l.what)), judged = sent && t.log.findLast(l => l.i < sent.i && /^(reviewer|advocate)-back$/.test(l.what))?.more.split(' ')[1];
    // The project's own check runs before anybody is asked to look. A check that stays red three times goes on: the reviewer decides, and the rounds end it.
    const reds = t.log.filter(l => l.round === t.round && l.what === 'red' && l.i > (sent?.i ?? -1)).length, red = reds < 3 && projectCheck(t.copy);
    if (red && !(red.missing && reds)) { note(t, 'red', red.missing ? 'no CHECK' : line(red.why, 120)); return short(red.why); }
    const left = git(t.copy, 'status', '--porcelain'); if (left && !red) return short(`the project's check leaves files behind in the copy: ${left.slice(0, 300)}. Let it write to the system's temporary folder, or name them in .gitignore`);
    if (sent?.what === 'again' && !t.made && judged === t.version && !t.last('unchanged')) { note(t, 'unchanged'); return short(`the code is exactly what was sent back (${sent.more}): nothing new is committed. If nothing in the code can or should change, the engineer says why in steps.md`); }
  }
  if (role === 'advocate' && !t.made && !first(t, 'person.md')) return short('there is no person.md. If the advocate says that nobody will see or touch the result, write "for: nobody" in ticket.md and run: ' + run('next', t.at));
  if (role === 'reviewer' || role === 'advocate' && t.made) {
    const f = role === 'reviewer' ? 'verdict.md' : 'person-verdict.md', kind = role === 'reviewer' ? 'VERDICT' : 'PERSON', word = new RegExp(`^${kind}: (PASS|FAIL)\\.?[ \\t]*$`).exec(first(t, f))?.[1], when = String(Math.round(tries(() => fs.statSync(at(f)).mtimeMs) || 0));
    if (!word) return short(`${f} must begin with the line "${kind}: PASS" or "${kind}: FAIL", with nothing else on it`);
    // Not one that was counted before, nor one from before the work came back.
    if (t.log.some(l => l.more.split(' ')[2] === when) || t.made && +when < new Date(t.made.at.replace(' ', 'T')).getTime()) return short(`${f} was not written anew for this work`);
    if (role === 'reviewer' && t.branch) keepVerdict(t, t.branch);
    note(t, `${role}-back`, `${word} ${t.version} ${when}`); told(t, 'checked', `${role}: ${word}, round ${t.round}`, `tickets/${t.id}/${f}`);
    return next(folder);
  }
  note(t, `${role}-back`); if (role === 'planner' && t.status === 'ready') show(t, 'The plan is ready. Building starts.');
  return next(folder);
}
// Another round. The reason is written first: a stop between the two lines only repeats this step.
function again(t, why, granted) {
  if (granted && !t.last('granted')) note(t, 'granted');
  note(t, 'again', why); set(t, { round: t.round + 1, stage: 'work' }); show(t, `Check ${t.round}: something needs repair. Doing it now.`);
  return next(t.dir);
}
// A merge of this script that was cut off is undone. One of somebody else is left alone.
function unmerge(t, dir) { if (tries(() => git(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')) && new RegExp(`^${t.name}-\\d+:`).test(text(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'MERGE_MSG'))))) tries(() => git(dir, 'merge', '--abort')); }
// The reviewer's test copy, once it is back. Only that one folder, by its exact name; it holds nothing that is not elsewhere.
function sweep(t) { const spare = path.join(t.code, '.work', `${t.id}-check`); if (/^[a-z0-9-]+-\d+$/.test(t.id)) tries(() => fs.rmSync(spare, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })); }
// A lock left by a stopped Git is ten minutes old at least.
function unlock(dir) { const lock = path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'index.lock')); if (tries(() => Date.now() - fs.statSync(lock).mtimeMs > 600_000)) fs.rmSync(lock, { force: true }); }
// The same round, one role once more. Three times the same is a matter for the user.
function redo(t, who, why) {
  const since = t.last('answered', true)?.i ?? -1; // An answer such as "Try again" gives it three more.
  if (t.log.filter(l => l.i > since && l.round === t.round && l.what === `redo-${who}`).length >= 3) return ask(t, `the same trouble came back three times: ${why}`, ['Try again', 'Drop it']);
  note(t, `redo-${who}`, why); return next(t.dir);
}

// A flaw one can name and mend is mended, not passed on with a warning (seen live: a box on a notice that could be misread).
export function mend(folder, why) {
  const t = load(folder); if (!why?.trim()) wrong('say in one sentence what must become true');
  if (!/^Everyone passed it/m.test(next(folder))) wrong(`only work that everyone passed can be mended this way. Run: ${run('next', t.at)}`);
  if (t.log.some(l => l.what === 'mend')) return `It was mended once already. Say in the closing note what is left.\n${next(folder)}`;
  note(t, 'mend', why); return redo(t, 'maker', why);
}
export function put(folder, why, question, choices, wait) {
  const t = load(folder); if (!t.desk) wrong('this room asks on its Orca item');
  try { desk.ask(t.dir, why, question, choices); } catch (e) { wrong(e.message); } sign(t, 'needs you', undefined, true);
  return wait ? `${asked(folder)}\nEnd with the question and its choices, word for word: they may read it here.` : 'Asked. Go on with what does not need the answer; you are told when it comes.';
}
export function reply(folder, words) { const t = load(folder); try { desk.answer(t.id, words); } catch (e) { wrong(e.message); } return next(folder); }
export function close(folder, words, where) {
  const t = load(folder); if (!t.desk) wrong('this room closes its Orca item'); if (!['served', 'learned'].includes(t.h.stage)) wrong('a ticket is closed after it is served');
  if (!line(words)) wrong('write what they have now and how to use it'); if (where && !/^https?:\/\//.test(where) && !fs.existsSync(path.resolve(t.room, where))) wrong(`there is nothing at ${line(where, 200)}`);
  save(path.join(t.dir, 'closing.md'), `${line(words, 600)}\n${where ? (/^https?:/.test(where) ? where : path.resolve(t.room, where).replace(/\\/g, '/')) + '\n' : ''}`); sign(t, 'done', 'completed', true); return next(folder);
}
export function asked(folder) { const t = load(folder); note(t, 'asked', `${t.said.length} ${t.said.slice(-20).map(mark).join(',')}`); set(t, { stage: 'waiting' }); told(t, 'waiting', t.desk ? 'Asked the user.' : 'Asked the user on the item.'); return 'Noted. The ticket waits; go on with other tickets or stop here.'; }

export function serve(folder) {
  const t = load(folder); if (['served', 'learned'].includes(t.h.stage)) return next(folder);
  // First: does the road say so too? It also sees work that changed after it was passed.
  const way = next(folder); if (!/^(Everyone passed it|The answer stands)/m.test(way)) return `Not yet.\n${way}`;
  if (fs.existsSync(path.join(t.copy, '.git'))) { unlock(t.copy); unmerge(t, t.copy); const open = git(t.copy, 'status', '--porcelain'); if (open) return redo(t, 'maker', `the copy holds changes that nobody checked: ${line(open, 200)}`); }
  else if (!t.branch && t.log.some(l => l.what === 'engineer-back')) return ask(t, `the code of ${t.id} is gone: neither its copy nor its branch exists`, ['Build it again', 'Drop it']);
  const r = /^The answer stands/m.test(way) ? { code: 0, lines: [] } : pass(t.dir), list = r.lines.filter(l => l.startsWith('- ')).map(l => l.slice(2));
  if (r.code) {
    const why = list.join('; '), print = `RETURNED: ${why}\n`;
    if (list.some(l => /seal is|lock cannot be trusted|Journal could not/.test(l))) return `${print}That is not the work's fault, and nothing in it needs repair. End your turn; you will be woken, then run: ${run('serve', t.at)}\nIf you were woken for this already, ${stuck(t)}`;
    if (list.some(l => /plan\.md/.test(l))) return `${print}Tell the planner exactly that. ${call(t, 'planner')}`;
    return print + (list.every(l => /oderika|person/.test(l)) ? redo(t, 'advocate', why) : redo(t, 'reviewer', why));
  }
  if (t.branch) {
    unlock(t.code); unmerge(t, t.code);
    const dirty = git(t.code, 'status', '--porcelain', '--untracked-files=no'); if (dirty) return ask(t, `the room's main code was changed by hand and not committed: ${line(dirty, 200)}`, ['Keep those changes as a commit', 'Wait, I will look']);
    const trouble = e => `Not served yet. Git says: ${line(e.stderr || e.message, 300)}\nThat is not the work's fault. End your turn; you will be woken, then run: ${run('serve', t.at)}\nIf you were woken for this already, ${stuck(t)}`;
    // Other work was served since this copy was made: the two together are something nobody has seen yet. They meet in the copy, and are checked there.
    // Work that is already in main was served by a run that stopped before it could say so.
    const main = git(t.code, 'rev-parse', 'HEAD'), within = (a, b) => tries(() => git(t.code, 'merge-base', '--is-ancestor', a, b)) !== undefined, branch = `ticket/${t.id}`;
    if (!within(main, branch) && !within(branch, main)) {
      try {
        if (!fs.existsSync(path.join(t.copy, '.git'))) { git(t.code, 'worktree', 'prune'); git(t.code, 'worktree', 'add', '-q', t.copy, `ticket/${t.id}`); }
        git(t.copy, 'merge', '-q', '-m', `${t.id}: the room's newer work brought in`, main);
      } catch (e) {
        const clash = tries(() => git(t.copy, 'diff', '--name-only', '--diff-filter=U')); tries(() => git(t.copy, 'merge', '--abort'));
        return clash ? redo(t, 'maker', `other work was served meanwhile and touches the same files (${line(clash, 100)}): bring the branch main into the copy, keep both, commit, test again`) : trouble(e);
      }
      return `Other work of this room was served meanwhile. It is now in this ticket's copy too, and the two together are checked once.\n${next(folder)}`;
    }
    try { git(t.code, 'merge', '--no-ff', '-q', '-m', `${t.id}: ${line(t.h.title, 60)}`, `ticket/${t.id}`); } catch (e) { tries(() => git(t.code, 'merge', '--abort')); return trouble(e); }
  }
  note(t, 'served'); set(t, { stage: 'served' }); told(t, 'served', t.h.title, fs.existsSync(path.join(t.dir, 'result')) ? 'result' : undefined);
  return `PASSED and served.\n${next(folder)}`;
}

export function learned(folder, id) {
  const t = load(folder); if (t.h.stage === 'learned') return next(folder); if (t.h.stage !== 'served') wrong('a ticket teaches after it is served'); if (t.desk && !first(t, 'closing.md')) wrong(`the closing note comes first: ${run('close', t.at)} "<note>" "<path>"`);
  if (id !== 'nothing') {
    if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(id || '')) wrong('give the lesson id, or: nothing');
    const f = path.join(house(), 'library', 'inbox', `${id}.md`), bad = check('lesson', f); if (bad.length) wrong(`${f}: ${bad.join('; ')}`);
  }
  // The branch stays. A copy with anything unsaved in it is left alone by Git.
  if (fs.existsSync(path.join(t.copy, '.git'))) tries(() => git(t.code, 'worktree', 'remove', t.copy));
  note(t, 'learned', id); set(t, { stage: 'learned' }); told(t, 'learned', id === 'nothing' ? 'Nothing new.' : `Offered: ${id}`);
  return next(folder);
}
export function cancel(folder) { const t = load(folder); sweep(t); note(t, 'cancelled'); set(t, { stage: 'cancelled' }); told(t, 'cancelled', t.h.title); sign(t, 'dropped', 'completed'); fs.rmSync(path.join(t.dir, 'question.md'), { force: true }); if (t.desk) return 'Cancelled. Say so in one line, and stop.'; return `Cancelled. Close the item: orca bot item cancel ${t.n} --reason "<why>"`; }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, a, b, ...more] = process.argv.slice(2), todo = { open, next, back, asked, mend, serve, learned, cancel, answer: reply, close: (f, w, p) => close(f, w, p ?? more[0]), ask: (f, w) => put(f, w, more[0], more.slice(1), true), aside: (f, w) => put(f, w, more[0], more.slice(1)) }[cmd];
  if (!todo || !a) { console.error('Usage: ticket.mjs open <item> | next <folder> | back <folder> <role> | asked <folder> | mend <folder> "<why>" | serve <folder> | learned <folder> <id|nothing> | cancel <folder> | ask|aside <folder> "<why>" "<question>" "<choice>" "<choice>" | answer <folder> "<words>" | close <folder> "<note>" [path]'); process.exit(2); }
  try { console.log(todo(a, b)); } catch (e) { console.error(e instanceof Wrong ? `Not done: ${e.message}` : `ticket: ${line(e.stderr || e.message, 300)}`); process.exitCode = 1; }
}
