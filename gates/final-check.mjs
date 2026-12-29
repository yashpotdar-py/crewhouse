// The final check. Judges whether the rules were kept, never whether the work is good.
//   node gates/final-check.mjs <ticket folder>     0 passed, 1 returned, 3 to the user, 2 wrong use
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { check, checks, head } from './check-format.mjs';
import { add } from './journal.mjs';
import { status } from './seal.mjs'; import { render } from './render.mjs';

const text = f => { try { return fs.statSync(f).isFile() ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '') : null; } catch { return null; } };
const inside = (dir, p) => { const r = path.relative(dir, p); return r !== '' && r.split(path.sep)[0] !== '..' && !path.isAbsolute(r); };

// A bot whose settings were changed may have worked without its lock. No bot folder means no bot.
function tampered(room) {
  const house = process.env.HOUSE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const own = path.join(house, 'rooms', room), desk = fs.existsSync(path.join(own, '.claude'));
  const bot = desk ? own : path.join(process.env.HOUSE_HOME || os.homedir(), '.orca', 'bots', room);
  if (!/^[a-z0-9-]+$/.test(room) || !fs.existsSync(bot)) return null;
  const lf = f => text(f)?.replace(/\r\n/g, '\n').trimEnd();
  const master = render(lf(path.join(house, 'room-template', desk ? 'session-settings.json' : 'bot-settings.json')) ?? '', house);
  const say = why => `the ${room} bot's settings ${why}: its lock cannot be trusted. Tell the user, who reinstalls them with gates/install.mjs`;
  if (!master || lf(path.join(bot, '.claude', 'settings.json')) !== master) return say('differ from the master');
  const local = text(path.join(bot, '.claude', 'settings.local.json'));
  if (local !== null) { try { if (['disableAllHooks', 'hooks', 'env'].some(k => k in JSON.parse(local))) return say('are overridden by settings.local.json'); } catch { return say('include a settings.local.json that cannot be read'); } }
  return null;
}

// Why this proof does not count, or null. Links and junctions are followed to where they really lead.
function proofProblem(dir, rel) {
  const at = path.resolve(dir, rel);
  if (!inside(path.join(dir, 'proof'), at)) return "is outside the ticket folder's proof/";
  let real; try { real = fs.realpathSync.native(at); } catch { return 'does not exist'; }
  if (!inside(path.join(fs.realpathSync.native(dir), 'proof'), real)) return 'leads outside the ticket folder through a link';
  const s = fs.statSync(real); if (!s.isFile()) return 'is not a file';
  if (!s.size || (s.size < 4096 && !fs.readFileSync(real, 'utf8').trim())) return 'is empty';
  return null;
}

// The seal must be closed. The one exception is a practice ticket: it lies in a HOUSE_ROOT of its own, outside the
// real one, so passing it can touch nothing real. (The lock lets no agent set HOUSE_ROOT.)
function unsealed(dir) {
  const own = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), house = path.resolve(process.env.HOUSE_ROOT || own);
  if (house.toLowerCase() !== own.toLowerCase() && inside(house, dir) && !inside(own, dir)) return null;
  try {
    const open = status(own, path.join(process.env.HOUSE_HOME || os.homedir(), '.orca', 'bots')).open;
    return open.length ? `the seal is open (${open.map(t => path.basename(t.path)).join(', ')}): the gates could have been changed. Tell the user, who closes it with gates/seal.mjs on` : null;
  } catch { return 'the seal is open or cannot be read: tell the user'; }
}

// The advocate's word, for a result a person will hold. Small tickets need it only when there is a person.md;
// larger ones always, unless the ticket says "for: nobody".
function personProblem(dir, h) {
  const nobody = /^nobody\b/i.test(h.for || ''), page = text(path.join(dir, 'person.md'))?.trim();
  if (!page && (nobody || h.size === 'small')) return null;
  if (!page) return 'person.md is missing: the advocate was not called. If nobody will see or touch the result, write "for: nobody" in ticket.md';
  const v = text(path.join(dir, 'person-verdict.md'));
  if (v === null) return 'person-verdict.md is missing: the advocate has not walked through the result';
  if (!/^PERSON: PASS\.?[ \t]*(\r?\n|$)/.test(v)) return 'person-verdict.md does not begin with the line "PERSON: PASS"';
  // The walk must have been through this very version of the code.
  const work = /^Work:[ \t]*([0-9a-f]{7,40})\b/im.exec(v)?.[1]?.toLowerCase(), copy = path.resolve(dir, '..', '..', 'code', '.work', path.basename(dir));
  if (!fs.existsSync(path.join(copy, '.git'))) return null;
  const now = spawnSync('git', ['-C', copy, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).stdout?.trim();
  return work && now?.startsWith(work) ? null : `the advocate walked through ${work || 'an unnamed version'}, and the code is now at ${now?.slice(0, 7) || 'an unknown version'}`;
}

export function judge(folder) {
  const dir = path.resolve(folder); const out = [];
  const file = path.join(dir, 'ticket.md'); const t = text(file);
  if (t === null) return { dir, missing: ['there is no ticket.md in this folder'], h: {} };
  out.push(...check('ticket', file).map(p => `ticket.md: ${p}`));
  const p = head(t); const h = p?.h || {}; const list = p ? checks(p.body) : [];
  if (h.ticket && path.basename(dir).toLowerCase() !== h.ticket.toLowerCase()) out.push(`the folder is "${path.basename(dir)}" but the ticket is "${h.ticket}"`);
  if (h.stage && h.stage !== 'check') out.push(`the stage is "${h.stage}", it must be "check"`);
  for (const c of list) {
    if (c.bad) continue; // already said by the format check
    if (!c.ticked) out.push(`check ${c.n} is not ticked: ${c.text}`);
    const why = proofProblem(dir, c.proof); if (why) out.push(`check ${c.n}: proof ${c.proof} ${why}`);
  }
  if (!text(path.join(dir, 'steps.md'))?.trim()) out.push('steps.md is missing or empty');
  const v = text(path.join(dir, 'verdict.md'));
  if (v === null) out.push('verdict.md is missing: the reviewer has not judged it');
  else if (!/^VERDICT: PASS\.?[ \t]*(\r?\n|$)/.test(v)) out.push('verdict.md does not begin with the line "VERDICT: PASS"');
  const person = personProblem(dir, h); if (person) out.push(person);
  if (h.size !== 'small' && !text(path.join(dir, 'plan.md'))?.trim()) out.push(`plan.md is missing or empty (needed unless the size is small)`);
  // What the plan promised to check must be what the ticket was checked against.
  const plan = text(path.join(dir, 'plan.md')) || '';
  for (const l of plan.split(/\r?\n/)) {
    const m = /^\s*(?:[-*+]\s*)?\[[^\]]?\]\s*(\d+)\.\s*(.+?)(?:\s*\|\s*proof:.*)?\s*$/.exec(l); if (!m) continue;
    const c = list.find(c => c.n === +m[1]);
    if (!c) out.push(`check ${m[1]} of plan.md is not in ticket.md`); else if (c.text.trim() !== m[2]) out.push(`check ${m[1]} is worded differently in plan.md and ticket.md`);
  }
  const answers = /^## Answers[ \t]*\n((?:(?!## ).*(?:\n|$))*)/m.exec(p?.body.replace(/\r/g, '') || '')?.[1] || '';
  const waits = /STATUS:[ \t]*needs-(approval|answer)\W*$/.exec(plan.trimEnd())?.[1], said = answers.split('\n').filter(l => /^- \S/.test(l));
  if (waits && !said.length) out.push('plan.md waits for the user, and ticket.md has no line under "## Answers"');
  // An approval is the latest answer, and only a yes is one.
  else if (waits === 'approval' && !/->[ \t]*yes\b(?!.*->)/i.test(said.at(-1))) out.push('plan.md needs approval, and the last line under "## Answers" does not answer "-> Yes"');
  const changed = tampered(path.basename(path.resolve(dir, '..', '..')).toLowerCase()); if (changed) out.push(changed);
  const open = unsealed(dir); if (open) out.push(open);
  // Three rounds, and each one more that the user allowed; the ticket script notes those.
  const rounds = roundsOf(dir); if (+h.round > rounds) out.push(`this is round ${h.round}, and there are only ${rounds === 3 ? 'three' : rounds}`);
  return { dir, missing: out, h };
}

const roundsOf = dir => 3 + ((text(path.join(dir, 'steps.md')) || '').match(/^\d{4}-\d\d-\d\d \d\d:\d\d lead r\d+: granted\s*$/gm) || []).length;

export function pass(folder) {
  const { dir, missing, h } = judge(folder);
  const id = /^[a-z0-9-]+-\d+$/.test(h.ticket || '') ? h.ticket : path.basename(dir).toLowerCase();
  const up = !missing.length ? 0 : +h.round >= roundsOf(dir) ? 3 : 1;
  const lines = !missing.length ? [`PASSED: ${id}`] : [`RETURNED: ${id}`, ...missing.map(m => `- ${m}`)];
  if (up === 3) lines.push(`Round ${h.round} has failed. Do not send it round again: take it to the user.`);
  const note = !missing.length ? 'All checks have proof and the verdict is PASS.'
    : (up === 3 ? 'The last round failed, goes to the user: ' : 'Returned: ') + missing.join('; ');
  const entry = { room: id.replace(/-\d+$/, ''), ticket: id, who: 'final-check', event: missing.length ? 'returned' : 'passed', note: note.replace(/\s+/g, ' ').slice(0, 200) };
  try {
    try { add(entry); } catch (e) { if (!/secret/.test(e.message)) throw e; add({ ...entry, note: missing.length ? 'Returned. Details withheld: they looked like a secret.' : 'Passed.' }); }
  } catch (e) { return { code: up || 1, lines: [...(up ? lines : [`RETURNED: ${id}`]), `- the Journal could not be written, so nothing passes: ${e.message}`] }; }
  return { code: up, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2);
  if (a.length !== 1 || a[0].startsWith('-')) { console.error('Usage: node final-check.mjs <ticket folder>'); process.exit(2); }
  const r = pass(a[0]); console.log(r.lines.join('\n')); process.exitCode = r.code;
}
