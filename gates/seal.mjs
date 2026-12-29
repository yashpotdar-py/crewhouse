// The seal: Windows permissions that stop the gates, the law, the crew and the bots' locks from being changed.
//   node gates/seal.mjs on|off|status [--root <folder>] [--bots <folder>]     status exits 1 if anything is open
// It adds "deny" entries for this user and takes away exactly those. Reading and running keep working.
// It guards against mistakes and planted notes: a program running as this user could remove the entries.
// So that a bot cannot be renamed away, it also forbids "delete child" on the bots folder. Nothing with its own delete
// right is affected. The folder above the house (the user's home) is never touched.
// Git: while sealed, a rebase is refused with "run seal off first". Git has no hook before a checkout, merge or
// pull changes files, so those are NOT refused: they fail part way. Run "off" before them.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';

const system = name => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
const run = (exe, args) => execFileSync(system(exe), args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
let sid;
const me = () => sid ??= /S-1-[\d-]+/.exec(run('whoami.exe', ['/user', '/fo', 'csv', '/nh']))[0];

// Rights: DE delete, DC delete child, WD write data, AD append, WEA and WA write attributes.
const BITS = { DE: 0x10000, DC: 0x40, WD: 0x2, AD: 0x4, WEA: 0x10, WA: 0x100 };
const mask = rights => rights.reduce((m, r) => m | BITS[r], 0);
// The same rights as Windows writes them in a saved permission list.
const SDDL = { CC: 1, DC: 2, LC: 4, SW: 8, RP: 0x10, WP: 0x20, DT: 0x40, LO: 0x80, CR: 0x100, SD: 0x10000, RC: 0x20000, WD: 0x40000, WO: 0x80000, FA: 0x1f01ff, FR: 0x120089, FW: 0x120116, FX: 0x1200a0 };
const bits = s => s.startsWith('0x') ? parseInt(s, 16) : (s.match(/../g) || []).reduce((m, r) => m | (SDDL[r] || 0), 0);

export function targets(root, bots) {
  const out = ['rules', 'gates', 'crew', 'room-template', 'staff', 'library-tools', 'running'].filter((n, i) => i < 4 || fs.existsSync(path.join(root, n))).map(n => ({ path: path.join(root, n), rights: ['DE', 'DC', 'WD', 'AD', 'WEA', 'WA'], tree: true }));
  // The folder above is the user's own home, so it is left alone. The whole root can then still be renamed; the
  // bots stop at once when that happens, because their settings block every call whose lock is missing.
  out.push({ path: root, rights: ['DE', 'DC'] });
  let names = []; try { names = fs.readdirSync(bots, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { /* no bots yet */ }
  // The old bot of whoever has moved to the terminal keeps its lock, but may be deleted in Orca.
  // Only the bots of this house: the assistant, and any whose lock lies in this house. Another house, or a bot of the user's own, is never touched.
  const at = path.resolve(root).replace(/\\/g, '/').toLowerCase(); let chief = 'assistant'; try { chief = JSON.parse(fs.readFileSync(path.join(root, 'running', 'config.json'), 'utf8')).chief || chief; } catch { /* the usual name */ }
  const text = n => { try { return fs.readFileSync(path.join(bots, n, '.claude', 'settings.json'), 'utf8').replace(/\\+/g, '/').toLowerCase(); } catch { return ''; } };
  const ours = n => { const s = text(n), lock = /([a-z]:\/[^"]*)\/gates\/lock\.mjs/.exec(s)?.[1]; return lock ? lock === at : n.toLowerCase() === chief; };
  const moved = n => ['rooms', 'staff'].some(d => fs.existsSync(path.join(root, d, n.toLowerCase(), '.claude', 'settings.json')));
  for (const n of names.filter(n => ours(n) && !moved(n))) {
    const dir = path.join(bots, n, '.claude'), file = path.join(dir, 'settings.json');
    if (!fs.existsSync(file)) continue;
    if (!out.some(t => t.path === bots)) out.push({ path: bots, rights: ['DC'] });
    out.push({ path: file, rights: ['DE', 'WD', 'AD', 'WEA', 'WA'] }, { path: dir, rights: ['DE', 'DC'] }, { path: path.join(bots, n), rights: ['DE', 'DC'] });
  }
  // A room that works in the terminal holds its lock in its own folder. Nothing may be added there either.
  const rooms = path.join(root, 'rooms'); let own = []; try { own = fs.readdirSync(rooms).filter(n => fs.existsSync(path.join(rooms, n, '.claude', 'settings.json'))); } catch { /* none yet */ }
  if (own.length) out.push({ path: rooms, rights: ['DC'] });
  for (const n of own) out.push({ path: path.join(rooms, n, '.claude'), rights: ['DE', 'DC', 'WD', 'AD', 'WEA', 'WA'], tree: true }, { path: path.join(rooms, n), rights: ['DE', 'DC'] });
  return out;
}

// This user's deny entries, for the path itself and, with `tree`, for everything under it.
function denies(target, tree) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-')), file = path.join(tmp, 'acl');
  try {
    run('icacls.exe', [target, '/save', file, ...(tree ? ['/t', '/c'] : [])]);
    const lines = fs.readFileSync(file, 'utf16le').replace(/^\uFEFF/, '').split(/\r?\n/);
    const out = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const entries = [...lines[i + 1].matchAll(/\(D;([A-Z]*);([0-9A-Za-z]+);[^;]*;[^;]*;([^)]+)\)/g)].filter(m => m[3] === me()).map(m => ({ flags: m[1], mask: bits(m[2]) }));
      out.push({ name: lines[i], entries });
    }
    return out;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// 'sealed', or why it is not; `own` are the entries set on this very path.
function look(t) {
  if (!fs.existsSync(t.path)) return { open: 'is missing', own: [] };
  const list = denies(t.path, t.tree), want = mask(t.rights);
  const own = (list[0]?.entries || []).filter(e => !e.flags.includes('ID'));
  const covers = entries => (entries.reduce((m, e) => m | (e.flags.includes('IO') ? 0 : e.mask), 0) & want) === want;
  if (!covers(list[0]?.entries || []) || t.tree && !own.some(e => e.flags.includes('OI') && e.flags.includes('CI') && (e.mask & want) === want)) return { open: 'can be changed', own };
  const loose = list.slice(1).find(x => !covers(x.entries));
  return loose ? { open: `holds something that can be changed: ${loose.name}`, own } : { open: null, own };
}
const ours = (t, e) => (e.mask & ~mask(t.rights)) === 0 && e.flags === (t.tree ? 'OICI' : '');

export function status(root, bots) {
  const list = targets(root, bots).map(t => ({ ...t, ...look(t) }));
  return { open: list.filter(t => t.open), lines: list.map(t => t.open ? `OPEN    ${t.path}  (${t.open})` : `sealed  ${t.path}`) };
}

export function on(root, bots) {
  const list = targets(root, bots).map(t => ({ ...t, ...look(t) }));
  const missing = list.find(t => t.open === 'is missing');
  if (missing) throw new Error(`${missing.path} is missing: nothing was sealed`);
  // An entry that was there before could not be given back exactly by "off".
  const foreign = list.find(t => t.own.some(e => !ours(t, e)));
  if (foreign) throw new Error(`${foreign.path} already has a deny entry of its own: nothing was sealed`);
  for (const t of list) if (!t.own.length) run('icacls.exe', [t.path, '/deny', `*${me()}:${t.tree ? '(OI)(CI)' : ''}(${t.rights.join(',')})`]);
}

export function off(root, bots) {
  const left = [];
  for (const t of targets(root, bots)) {
    if (!fs.existsSync(t.path)) continue;
    const own = denies(t.path, false)[0].entries.filter(e => !e.flags.includes('ID'));
    if (!own.length) continue;
    if (own.every(e => ours(t, e))) run('icacls.exe', [t.path, '/remove:d', `*${me()}`]); else left.push(t.path);
  }
  return left;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(0); }
  const at = { '--root': path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), '--bots': path.join(process.env.HOUSE_HOME || os.homedir(), '.orca', 'bots') };
  let ok = ['on', 'off', 'status'].includes(cmd);
  for (let i = 0; i < a.length; i += 2) if (a[i] in at && a[i + 1]) at[a[i]] = path.resolve(a[i + 1]); else ok = false;
  if (!ok) { console.error('Usage: node seal.mjs on|off|status [--root <folder>] [--bots <folder>]'); process.exit(2); }
  const root = at['--root'], bots = at['--bots'];
  try {
    if (cmd === 'on') on(root, bots);
    const left = cmd === 'off' ? off(root, bots) : [];
    const s = status(root, bots); console.log(s.lines.join('\n'));
    for (const p of left) console.log(`LEFT    ${p}  (its deny entry is not one the seal makes)`);
    // A bot's own local settings can switch its lock off, so they are not passed over in silence.
    const local = cmd === 'on' ? targets(root, bots).filter(t => t.path.endsWith('settings.json')).map(t => path.join(path.dirname(t.path), 'settings.local.json')).filter(f => fs.existsSync(f)) : [];
    for (const f of local) console.log(`WARNING ${f} exists. It can switch that bot's lock off: read it, delete it, and run "on" again.`);
    process.exitCode = cmd === 'off' ? (left.length ? 1 : 0) : s.open.length || local.length ? 1 : 0;
  } catch (e) { console.error(`seal: ${String(e.stderr || e.message).trim()}`); process.exitCode = 1; }
}
