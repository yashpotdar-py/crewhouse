// Puts the master copies where Claude and Orca look for them, and can take them back out.
//   node gates/install.mjs            copy crew/*.md to ~/.claude/agents
//   node gates/install.mjs --bot NAME also give the assistant's bot in Orca its page from staff/ and room-template/bot-settings.json (the locks)
//   node gates/install.mjs --room NAME   give a room its page and its lock, in its own folder; the librarian too, in staff/librarian
//   node gates/install.mjs --status   show what is installed and whether it still matches
//   node gates/install.mjs --undo     remove what this script installed, and nothing else
// It never overwrites or removes a file it did not write, or one that was changed by hand since.
// One exception: the SOUL.md that Orca gave a new bot is kept beside it as SOUL.before.md, and ours takes its place.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { check } from './check-format.mjs'; import { render } from './render.mjs';
const root = process.env.HOUSE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = process.env.HOUSE_HOME || os.homedir();
const listFile = path.join(root, '.installed.json');
const a = process.argv.slice(2);
if (a.includes('--help')) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(0); }
const known = ['--bot', '--room', '--status', '--undo']; const bi = a.findIndex(x => ['--bot', '--room'].includes(x)); const seat = a[bi] === '--room' ? a[bi + 1] : null, bot = bi >= 0 && a[bi] === '--bot' ? a[bi + 1] : null;
if (a.some((x, i) => !known.includes(x) && !(bi >= 0 && i === bi + 1)) || (bi >= 0 && !/^[a-z0-9][a-z0-9-]*$/i.test(bot || seat || ''))) { console.error('Not understood. See --help'); process.exit(2); }
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), hash = f => sha(fs.readFileSync(f));
// Every page is filled in from the settings and the theme; a lead's page also with its room's name, purpose and own name.
const source = (from, room) => { const page = fs.readFileSync(from, 'utf8'); if (!room) return Buffer.from(render(page, root)); const c = fs.readFileSync(path.join(root, 'rooms', room, 'charter.md'), 'utf8'), line = k => new RegExp(`^${k}: (.*)$`, 'm').exec(c)?.[1].trim();
  return Buffer.from(render(page, root, { room, for: line('For'), lead: line('Lead') ? `${line('Lead')}, ` : '' })); };
let list = {}; if (fs.existsSync(listFile)) { try { list = JSON.parse(fs.readFileSync(listFile, 'utf8')); } catch { console.error('.installed.json cannot be read. Stopped, nothing changed.'); process.exit(1); } }
const save = () => { fs.writeFileSync(listFile + '.tmp', JSON.stringify(list, null, 1)); fs.renameSync(listFile + '.tmp', listFile); };
const state = to => !fs.existsSync(to) ? 'missing' : hash(to) !== list[to].hash ? 'changed by hand' : !fs.existsSync(list[to].from) ? 'master gone' : sha(source(list[to].from, list[to].room)) !== list[to].hash ? 'old, run install' : 'ok';
let bad = 0;
if (a.includes('--status')) {
  for (const to of Object.keys(list)) { const s = state(to); if (s !== 'ok') bad++; console.log(`${s.padEnd(16)} ${to}`); }
  if (!Object.keys(list).length) console.log('nothing installed'); process.exit(bad ? 1 : 0);
}
// The same for --undo, which runs before the line below is reached.
const sealed = e => { if (!['EPERM', 'EACCES'].includes(e.code)) throw e; console.error(`The seal is on: unseal first (node gates/seal.mjs off), run this again, then seal on. Stopped at ${e.dest || e.path}`); save(); process.exit(1); };
if (a.includes('--undo')) {
  for (const to of Object.keys(list)) { const s = state(to);
    if (s === 'changed by hand') { console.log(`LEFT    ${to} (changed by hand)`); bad++; continue; }
    if (s !== 'missing') { try { fs.rmSync(to); } catch (e) { sealed(e); } console.log(`removed ${to}`); } delete list[to]; }
  save(); process.exit(bad ? 1 : 0);
}
const jobs = []; const crew = path.join(root, 'crew');
for (const f of fs.existsSync(crew) ? fs.readdirSync(crew).filter(f => f.endsWith('.md')) : []) {
  const from = path.join(crew, f); const p = check('role', from); if (p.length) { console.log(`REFUSED ${f}: ${p.join('; ')}`); bad++; continue; }
  jobs.push([from, path.join(home, '.claude', 'agents', f)]);
}
if (bot) { const dir = path.join(home, '.orca', 'bots', bot); const from = path.join(root, 'room-template', 'bot-settings.json');
  if (!fs.existsSync(dir)) { console.log(`REFUSED no Orca bot folder for "${bot}"`); bad++; } else if (!fs.existsSync(from)) { console.log('REFUSED room-template/bot-settings.json is not there yet'); bad++; }
  else {
    let chief = ''; try { chief = String(JSON.parse(fs.readFileSync(path.join(root, 'running', 'config.json'), 'utf8')).chief).toLowerCase(); } catch { /* no settings yet */ }
    const soul = path.join(root, 'staff', bot.toLowerCase() === chief ? 'assistant' : bot.toLowerCase(), 'SOUL.md'), to = path.join(dir, 'SOUL.md');
    // The lock goes in last: a bot that has it has everything.
    if (fs.existsSync(soul)) { if (fs.existsSync(to) && !list[to]) fs.renameSync(to, path.join(dir, 'SOUL.before.md')); jobs.push([soul, to]); } else { console.log(`REFUSED "${bot}" has no page in staff/`); bad++; }
    try { JSON.parse(fs.readFileSync(from, 'utf8')); jobs.push([from, path.join(dir, '.claude', 'settings.json')]); } catch { console.log('REFUSED bot-settings.json is not valid JSON'); bad++; } } }
if (seat) {
  // A room has a charter; the research desk has a page of its own; the librarian has only its page.
  const page = path.join(root, 'staff', seat, 'lead.md'), own = fs.existsSync(page), room = fs.existsSync(path.join(root, 'rooms', seat, 'charter.md')) && seat, dir = room ? path.join(root, 'rooms', seat) : path.join(root, 'staff', seat);
  if (!room && !(own && fs.existsSync(dir))) { console.log(`REFUSED "${seat}" is no room with a charter`); bad++; }
  else jobs.push([own ? page : path.join(root, 'room-template', 'lead.md'), path.join(dir, '.claude', 'output-styles', 'lead.md'), room || undefined], [path.join(root, 'room-template', 'session-settings.json'), path.join(dir, '.claude', 'settings.json')]); }
for (const [from, to, room] of jobs) {
  if (fs.existsSync(to) && (!list[to] || hash(to) !== list[to].hash)) { console.log(`LEFT    ${to} (${list[to] ? 'changed by hand' : 'not ours'})`); bad++; continue; }
  if (list[to] && fs.existsSync(to) && sha(source(from, room)) === list[to].hash) { console.log(`same    ${to}`); continue; }
  fs.mkdirSync(path.dirname(to), { recursive: true }); try { fs.writeFileSync(to + '.new', source(from, room)); fs.renameSync(to + '.new', to); } catch (e) { sealed(e); } list[to] = { from, hash: hash(to), ...(room && { room }) }; save(); console.log(`put     ${to}`);
}
process.exit(bad ? 1 : 0);
