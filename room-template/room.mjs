// Founds a room and sets it up to work in the terminal: folder, page, lock, workspace in Orca. Nobody has to press anything.
//   node room-template/room.mjs list                                   every room and what it is for
//   node room-template/room.mjs new <name> <build|research|writing> "<what it is for>"
//   node room-template/room.mjs seat <room>   the setting up alone, for a room that is there already, or for librarian
//   node room-template/room.mjs dress      sets up every room whose setting up did not work the first time (the daily running does this)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { secretIn } from '../gates/journal.mjs'; import { on, status } from '../gates/seal.mjs';
import { orca, line, why, config, theme } from '../running/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const house = () => process.env.HOUSE_ROOT || path.resolve(here, '..'), rooms = () => path.join(house(), 'rooms');
// Names that something else has already.
const TAKEN = () => ['assistant', 'librarian', 'user', 'research', config().chief.toLowerCase()];
// A theme may give every lead a name of its own: the first one nobody has.
const nextLead = () => { const had = dirs(rooms()).map(n => said(n, 'Lead')); return (theme().leads || []).find(l => !had.includes(l)); };
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };
const said = (n, k) => new RegExp(`^${k}: (.*)$`, 'm').exec((() => { try { return fs.readFileSync(path.join(rooms(), n, 'charter.md'), 'utf8'); } catch { return ''; } })())?.[1], purpose = n => said(n, 'For');
const staff = n => !purpose(n) && fs.existsSync(path.join(house(), 'staff', n, 'lead.md')), home = n => path.join(staff(n) ? path.join(house(), 'staff') : rooms(), n), seated = n => fs.existsSync(path.join(home(n), '.claude', 'settings.json'));

export function list() {
  const all = dirs(rooms()).filter(purpose);
  const rows = all.map(n => `- ${n}: ${purpose(n)} (${seated(n) ? 'ready, works in the terminal: bot.mjs ticket' : 'is being set up, ready within minutes'})`);
  return (rows.length ? rows : ['No rooms yet.']).join('\n');
}

export function found(name, kind, what) {
  const no = m => { throw new Error(m); };
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(name || '') || /-\d*$/.test(name)) no('the name is one to three plain words in small letters with dashes, such as website or team-handbook, and does not end in a number');
  if (TAKEN().includes(name) && !(name === 'research' && kind === 'research')) no(`"${name}" is taken`);
  if (!['build', 'research', 'writing'].includes(kind)) no('the kind is build, research or writing');
  if (!what?.trim() || /[\r\n]/.test(what) || what.length > 200) no('say in one sentence, under 200 characters, what the room is for');
  if (secretIn(what)) no('that sentence looks like it holds a key');
  const dir = path.join(rooms(), name), lead = name !== 'research' && nextLead();
  if (!purpose(name)) {
    for (const d of ['tickets', 'research', 'journal']) fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.writeFileSync(path.join(dir, 'charter.md'), `# ${name}\n\nFor: ${what.trim()}\nKind: ${kind}\n${lead ? `Lead: ${lead}\n` : ''}Founded: ${new Date().toISOString().slice(0, 10)}\n\n## Private here\nNames, client details, data and code of this room. Nothing of it goes into a shared lesson.\n\n## Decided\n(one dated line for each lasting decision of the user about this room)\n`);
  }
  const hand = `node "${path.join(house(), 'running', 'bot.mjs').replace(/\\/g, '/')}" ticket ${name} <small|normal|large> <others|own> "<title>" "<what is wanted>" "<done means>" ["<for whom>"]`;
  if (!seated(name)) try { seat(name); close(); } catch (e) { return `The room's folder is ready, but not its workspace yet (${why(e)}). That is tried again by itself every few minutes, and you are told when it is ready. Tell the user in one line that the work starts then. After that, give it its tickets:\n${hand}`; }
  return `${name} is ready. Give it its tickets:\n${hand}\nTell the user in one line that you founded it and what it is for. They have to press nothing.`;
}

export function seat(n) {
  if (!/^[a-z0-9-]+$/.test(n) || !purpose(n) && !staff(n)) throw new Error(`there is no room ${n}`);
  // The lock goes in last: a room that has it has everything, and one without it is set up again later.
  const at = home(n), w = theme().words, Big = s => s[0].toUpperCase() + s.slice(1).replace(/-/g, ' '), name = staff(n) ? w.librarian : n === 'research' ? w.research : [said(n, 'Lead'), Big(n)].filter(Boolean).join(' · ');
  orca('repo', 'add', '--path', at, '--kind', 'folder'); orca('worktree', 'set', '--worktree', `path:${at.replace(/\\/g, '/')}`, '--display-name', name, '--comment', line(purpose(n) || 'Keeps the shared lessons', 120));
  const r = spawnSync(process.execPath, [path.join(here, '..', 'gates', 'install.mjs'), '--room', n], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HOUSE_ROOT: house() } });
  if (!seated(n) || /^(REFUSED|LEFT)|The seal is on/m.test(r.stdout + r.stderr)) throw new Error(`${n} could not be given its lock: ${(r.stdout + r.stderr).trim().split('\n').at(-1)}`);
  return `${n} works in the terminal now.`;
}

// The seal closes over a new room too, but only if it was closed: while somebody works on the gates it stays open.
function close() { const bots = path.join(process.env.HOUSE_HOME || os.homedir(), '.orca', 'bots'); if (!status(house(), bots).open.some(t => path.dirname(t.path) === path.resolve(house()))) on(house(), bots); }

// Returns the names that were set up just now.
export function dress() {
  const out = dirs(rooms()).filter(purpose).filter(n => !seated(n)); for (const n of out) seat(n);
  if (out.length) close(); return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...a] = process.argv.slice(2);
  try {
    if (cmd === 'list') console.log(list()); else if (cmd === 'new' && a.length === 3) console.log(found(...a)); else if (cmd === 'seat' && a.length === 1) console.log(seat(a[0])); else if (cmd === 'dress') console.log(dress().join('\n') || 'nothing to do');
    else { console.error('Usage: room.mjs list | new <name> <build|research|writing> "<what it is for>" | seat <room> | dress'); process.exit(2); }
  } catch (e) { console.error('Not done: ' + e.message); process.exitCode = 1; }
}
