// Backup, outside the bots. It never commits in your repositories, never changes a branch there and never force pushes.
// Each source has its own private mirror in the state folder; files are stored byte for byte.
//   main repository (rooms' notes and everything else not ignored) -> mainRemote, branch "backup"
//   Orca's items and the bots' memory (export.mjs) -> the same branch, folder orca-export/
//   pictures -> pictureRemote of the year the picture was made, branch "main", one folder per month
//   each rooms/<room>/code -> codeRemote: its branches, plus "unsaved/<name>" for what is not committed
// A room listed in config "keepHome", or holding a file named stays-home, goes nowhere; neither does a note, item or
// memory that names one, or a name in staff/librarian/private-names.txt. A file the key check stops stays here alone.
//   node running/backup.mjs        back up now; exit 1 if anything is not backed up
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
import { orcaExport, memories, EXPORT } from './export.mjs';
import { SHAPES } from '../gates/key-check.mjs';
import { house, config, stateDir, locked, sleep, gh, why, line, now, items, roomOf } from './lib.mjs';

export const PICTURE = /\.(png|jpe?g|gif|webp|bmp|heic|tiff?)$/i;
const TOO_BIG = 95 * 2 ** 20;
export const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
export const fill = (url, v) => url.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);

export function git(dir, args, { workTree, index, input, raw } = {}) {
  const env = { ...process.env, GIT_DIR: dir, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes -o ConnectTimeout=15' };
  delete env.GIT_WORK_TREE; delete env.GIT_INDEX_FILE;
  if (workTree) env.GIT_WORK_TREE = workTree; if (index) env.GIT_INDEX_FILE = index;
  const out = execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=NUL', '-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', '-c', 'core.bare=false', ...args],
    { env, cwd: workTree || dir, input, windowsHide: true, maxBuffer: 1 << 29, timeout: 300_000, stdio: ['pipe', 'pipe', 'pipe'] });
  return raw ? out : out.toString('utf8').trim();
}
export function mirror(name) {
  const dir = path.join(stateDir(), 'mirrors', name + '.git');
  if (!fs.existsSync(path.join(dir, 'HEAD'))) { fs.mkdirSync(dir, { recursive: true }); git(dir, ['init', '-q', '--bare', '-b', 'main', dir]); }
  if (!has(dir, ['config', 'user.email'])) { git(dir, ['config', 'user.email', 'backup@localhost']); git(dir, ['config', 'user.name', 'Backup']); }
  return dir;
}
const has = (dir, args) => { try { git(dir, args); return true; } catch { return false; } };

export const keptHome = (room, cfg = config()) => cfg.keepHome.includes(room) || fs.existsSync(path.join(house(), 'rooms', room, 'stays-home'));

// The files of a folder that .gitignore does not leave out. Whatever Git lists and is not taken is named in `left`.
// Nothing reached through a link that leads elsewhere.
export function files(dir, mirrorDir, left, { label = '', skip = () => false } = {}) {
  const index = path.join(mirrorDir, 'list-index'); fs.rmSync(index, { force: true });
  const root = fs.realpathSync.native(dir).toLowerCase() + path.sep;
  const list = (args, opt) => git(mirrorDir, ['ls-files', '-z', ...args], { ...opt, raw: true }).toString('utf8').split('\0').filter(Boolean);
  // Files added by force are ignored but tracked: the folder's own index names them. Only that file is read.
  let added = [];
  try {
    const dot = path.join(dir, '.git'), own = fs.statSync(dot).isDirectory() ? dot : path.resolve(dir, fs.readFileSync(dot, 'utf8').replace(/^gitdir:\s*/, '').trim());
    added = list(['-s'], { index: path.join(own, 'index') }).filter(l => !l.startsWith('160000')).map(l => l.slice(l.indexOf('\t') + 1)).filter(f => fs.existsSync(path.join(dir, f)));
  } catch { /* not a repository */ }
  return [...new Set([...list(['-o', '--exclude-standard'], { workTree: dir, index }), ...added])].filter(f => {
    if (!f || skip(f)) return false;
    const no = why => { left.add(`${label}${f} ${why}`); return false; };
    if (f.endsWith('/')) return no('is a Git folder of its own: nothing in it is saved');
    try {
      const full = path.join(dir, f), s = fs.lstatSync(full);
      if (!s.isFile() || !fs.realpathSync.native(full).toLowerCase().startsWith(root)) return no('is a link: what it points to is not saved');
      return s.size > TOO_BIG ? no('is too large for GitHub') : true;
    } catch { return no('could not be read'); }
  });
}

// ---------- what may not leave. The key check is gates/key-check.mjs; nothing here looks for keys itself. ----------
const ARCHIVE = /^(504b0304|1f8b|377abcaf|52617221|425a68|fd377a585a00|28b52ffd)/;
export const allowedFile = () => path.join(stateDir(), 'allowed.json');
const allowed = () => { try { return new Set(JSON.parse(fs.readFileSync(allowedFile(), 'utf8'))); } catch { return new Set(); } };
const gateRun = (dir, args, env = {}) => execFileSync(process.execPath, [path.join(house(), 'gates', 'key-check.mjs'), ...args],
  { cwd: dir, env: { ...process.env, GIT_DIR: dir, ...env }, windowsHide: true, maxBuffer: 1 << 26, timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] });
const findings = e => String(e.stdout || '').split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
const index = (dir, name, rows, parent) => {
  const file = path.join(dir, name); fs.rmSync(file, { force: true });
  if (parent) git(dir, ['read-tree', parent], { index: file });
  git(dir, ['update-index', '--add', '-z', '--index-info'], { index: file, input: rows.map(r => `100644 ${r.sha}\t${r.to}\0`).join('') });
  return file;
};
// The gate reads these files as staged ones. When it says no, halve them until the guilty files stand alone.
function sieve(dir, rows) {
  if (!rows.length) return [];
  try { gateRun(dir, [], { GIT_INDEX_FILE: index(dir, 'gate-index', rows) }); return []; } catch (e) {
    const found = findings(e); if (!found.length) throw new Error(`the key check could not finish, so nothing was sent (${why(e)})`);
    if (rows.length === 1) return [[rows[0], found[0]]];
    const half = rows.length >> 1; return [...sieve(dir, rows.slice(0, half)), ...sieve(dir, rows.slice(half))];
  }
}
// Names of rooms that stay home, and the user's own list of names.
function homeWords(home) {
  let listed = []; try { listed = fs.readFileSync(path.join(house(), 'staff', 'librarian', 'private-names.txt'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')); } catch { /* no list */ }
  return [...home, ...listed].map(w => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu'));
}
// These two only list the names; a restore needs them.
const LISTS = ['staff/librarian/private-names.txt', 'running/config.json'];

// Every file is looked at before anything is pushed. Returns those that may go, as { to, sha, sum, ok }.
function sift(dir, entries, got, { words = [], label = '', parent } = {}) {
  const rows = [], was = new Set(parent ? git(dir, ['ls-tree', '-r', '-z', parent], { raw: true }).toString('utf8').split('\0').filter(Boolean).map(l => l.split(/\s/)[2] + l.slice(l.indexOf('\t'))) : []);
  const shown = (to, bad) => label + (bad(to) ? `a file in ${bad(path.posix.dirname(to)) ? 'a folder' : path.posix.dirname(to)}` : to);
  const hold = (e, why, bad) => got.held.set(e.id, { id: e.id, at: sha256(label + e.to).slice(0, 16), file: shown(e.to, bad), why });
  const secretName = s => words.some(w => w.test(s));
  const texts = path.join(dir, 'texts'); fs.rmSync(texts, { recursive: true, force: true }); fs.mkdirSync(texts);
  for (const e of entries) {
    let buf; try { buf = e.text !== undefined ? Buffer.from(e.text) : fs.readFileSync(e.file); } catch { got.left.add(`${label}${e.to} could not be read`); continue; }
    const sum = sha256(buf), id = sha256(path.posix.basename(e.to) + '\0' + sum).slice(0, 16), ok = got.allow.has(id);
    const row = { ...e, text: undefined, sum, id, ok, from: e.file || path.join(texts, String(rows.length)), archive: ARCHIVE.test(buf.subarray(0, 6).toString('hex')) };
    if (!ok && !LISTS.includes(e.to) && (secretName(e.to) || !PICTURE.test(e.to) && secretName(buf.toString('utf8').replace(/\0/g, '')))) { hold(row, 'names something that stays on this laptop', secretName); continue; }
    if (!e.file) fs.writeFileSync(row.from, buf);
    rows.push(row);
  }
  // One Git for all of them.
  const shas = rows.length ? git(dir, ['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: rows.map(r => r.from).join('\n') + '\n' }).split('\n') : [];
  rows.forEach((r, i) => r.sha = shas[i]);
  fs.rmSync(texts, { recursive: true, force: true });
  // What the remote already holds went through the check when it was sent.
  const bad = new Map(sieve(dir, rows.filter(r => !r.ok && !was.has(`${r.sha}\t${r.to}`))));
  for (const [r, found] of bad) {
    if (found.startsWith('a file name')) hold(r, 'its name looks like a key', s => SHAPES.some(([, re]) => re.test(s)));
    else hold(r, found.slice(found.indexOf(': ') + 2), () => false);
  }
  const keep = rows.filter(r => !bad.has(r));
  for (const r of keep) if (r.archive) got.unread.add(label + r.to);
  return keep;
}

// A commit holding exactly these files, on top of what the remote already has. Nothing moves until it is pushed.
// `check` is the commit the key check reads: the same, less the files the user allowed.
function commit(dir, parent, rows, keep = false) {
  const make = list => {
    const tree = git(dir, ['write-tree'], { index: index(dir, 'snap-index', list, keep && parent) });
    if (parent && git(dir, ['rev-parse', `${parent}^{tree}`]) === tree) return parent;
    return git(dir, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `Backup ${now().toISOString()}`]);
  };
  const sha = make(rows);
  return { sha, check: rows.some(r => r.ok) ? make(rows.filter(r => !r.ok)) : sha };
}

// A short gap in the connection is waited out (seen live: a name lookup failed at closing time and worked seconds later).
const GAP = /could not resolve host|temporary failure in name|name or service not known|no such host|timed out|timeout|connection (was )?(reset|closed|refused|aborted)|network is unreachable|failed to connect|error connecting to|dial tcp/i;
export function patient(fn, pauses = [3000, 8000, 20_000]) {
  for (let i = 0; ; i++) try { return fn(); } catch (e) { if (i >= pauses.length || !GAP.test(`${e.stderr || ''} ${e.message}`)) throw e; sleep(pauses[i]); }
}

// What the remote has now. A GitHub repository must be private. A missing one under the owner's own name is made, private.
function remoteRefs(dir, url) {
  const m = /github\.com[:/]([^/]+\/[^/]+?)(\.git)?$/.exec(url);
  if (m) {
    const see = () => JSON.parse(patient(() => gh(['repo', 'view', m[1], '--json', 'visibility']))).visibility, mine = m[1].split('/')[0] === config().owner;
    let v; try { v = see(); } catch (e) {
      if (!/could not resolve to a repository/i.test(String(e.stderr))) throw new Error(`GitHub did not answer (${why(e)})`);
      if (!mine) throw new Error(`the repository ${m[1]} does not exist or cannot be seen`);
      try { gh(['repo', 'create', m[1], '--private']); v = see(); } catch (x) { throw new Error(`the private repository ${m[1]} could not be made (${why(x)})`); }
    }
    if (v !== 'PRIVATE') throw new Error(`${m[1]} is not private, so nothing is sent there`);
  }
  // A folder, on another drive or a share: the repository in it is made the first time.
  else if (config().makeFolders && path.isAbsolute(url) && !fs.existsSync(url)) { fs.mkdirSync(url, { recursive: true }); git(url, ['init', '-q', '--bare', '-b', 'main', url]); }
  const refs = new Map(patient(() => git(dir, ['ls-remote', '--refs', url])).split('\n').filter(Boolean).map(l => l.split('\t').reverse()));
  if (refs.size) patient(() => git(dir, ['fetch', '-q', '--no-tags', url, '+refs/heads/*:refs/remotes/it/*']));
  return refs;
}

// The key check reads every commit about to leave. Then a plain push: a remote that refuses is reported.
function send(dir, url, sha, ref, remote, check = sha) {
  if (remote.get(ref) === sha) return;
  const known = [...new Set(remote.values())].filter(s => has(dir, ['cat-file', '-e', `${s}^{commit}`]));
  try { gateRun(dir, ['--range', [check, ...known.map(s => '^' + s)].join(' ')]); } catch (e) {
    const found = findings(e).slice(0, 3).join('; ');
    const err = new Error(found ? `${ref.replace('refs/', '')} was not sent, its history holds what looks like a key: ${found}` : `the key check could not finish, so nothing was sent (${why(e)})`); err.key = !!found; throw err;
  }
  try { patient(() => git(dir, ['push', '-q', url, `${sha}:${ref}`])); }
  catch (e) {
    const text = String(e.stderr);
    // History was rewritten at home: keep both rather than overwrite the backup.
    if (/non-fast-forward|fetch first/i.test(text) && ref.startsWith('refs/heads/') && ref !== 'refs/heads/backup') return send(dir, url, sha, `refs/heads/rewritten/${ref.slice(11)}-${sha.slice(0, 7)}`, remote, check);
    const said = /remote rejected|rejected/i.test(text) ? (text.split('\n').find(l => /rejected|remote:/i.test(l)) || text) : text.split('\n').find(l => /fatal|error/i.test(l)) || text;
    throw new Error(`the push was refused or failed (${line(said, 120)})`);
  }
}

// What Git keeps beside a code folder that no branch carries. Read from its files; Git is never run in there.
function unsavedInGit(src, room, left) {
  const read = f => { try { return fs.readFileSync(path.join(src, '.git', f), 'utf8').trim(); } catch { return ''; } };
  const stashes = read('logs/refs/stash').split('\n').filter(Boolean).length || (read('refs/stash') ? 1 : 0);
  if (stashes) left.add(`${room}'s code: ${stashes} stash(es) are not saved`);
  let trees = []; try { trees = fs.readdirSync(path.join(src, '.git', 'worktrees')); } catch { /* none */ }
  for (const t of trees) {
    const at = path.dirname(read(`worktrees/${t}/gitdir`));
    try { const r = path.relative(fs.realpathSync.native(path.join(src, '.work')), fs.realpathSync.native(at)); if (r && !r.startsWith('..') && !path.isAbsolute(r)) continue; } catch { if (!fs.existsSync(at)) continue; }
    left.add(`${room}'s code: unsaved work in ${at} (outside code/.work) is not saved`);
  }
}

const rooms = () => { try { return fs.readdirSync(path.join(house(), 'rooms'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };

// Which rooms' code there is, and each folder of it: the main one and each ticket's copy in .work.
function codeOf(room) {
  const src = path.join(house(), 'rooms', room, 'code');
  if (!fs.existsSync(src)) return null;
  const dir = mirror('code-' + room), own = fs.existsSync(path.join(src, '.git')), copies = [['main', src]];
  try { for (const t of fs.readdirSync(path.join(src, '.work'))) copies.push([t, path.join(src, '.work', t)]); } catch { /* no copies */ }
  fs.mkdirSync(path.join(dir, 'info'), { recursive: true }); fs.writeFileSync(path.join(dir, 'info', 'exclude'), own ? '.work/\n' : '.work/\nnode_modules/\n');
  return { src, dir, own, copies };
}
const notes = home => ({ skip: f => { const [top, room, sub] = f.split('/'); return top === 'rooms' && (home.includes(room) || sub === 'code'); } });
// Everything a backup should hold right now, to see afterwards what changed while it ran.
function snapshot(home) {
  const seen = new Map();
  const add = (root, mirrorDir, label, opt) => { for (const f of files(root, mirrorDir, new Set(), { ...opt, label })) try { seen.set(label + f, sha256(fs.readFileSync(path.join(root, f)))); } catch { /* reported by the run */ } };
  add(house(), mirror('main'), '', notes(home));
  for (const room of rooms().filter(r => !home.includes(r))) {
    const c = codeOf(room); if (!c) continue;
    for (const [name, at] of c.copies) add(at, c.dir, `${room}'s code, ${name}: `);
    if (c.own) try { seen.set(`${room}'s code: the commits`, git(c.dir, ['ls-remote', c.src])); } catch { /* reported by the run */ }
  }
  for (const [to, file] of memories(r => home.includes(r))[`files`]) try { seen.set(to, sha256(fs.readFileSync(file))); } catch { /* reported by the run */ }
  try {
    for (const i of items()) if (!home.includes(roomOf(i.bot))) seen.set(`the ticket item ${i.number} of ${i.bot}`, sha256(JSON.stringify([i.version, i.updatedAt, i.status, i.title, i.description, i.doneMeans, i.question, i.closeNote, i.links])));
  } catch { /* reported by the run */ }
  return seen;
}
const digest = seen => sha256(JSON.stringify([...seen].sort()));
const staying = () => rooms().filter(r => keptHome(r));
// How things stand now; a backup's own `seen` differs from it once anything has changed.
export const stamp = () => config().mainRemote ? digest(snapshot(staying())) : 'off';

// The mirrors are the backup's alone, so whoever holds its lock may clear what a killed run left in them.
export function unlock(which) {
  const root = path.join(stateDir(), 'mirrors');
  let all = []; try { all = fs.readdirSync(root, { withFileTypes: true, recursive: true }); } catch { return; }
  for (const e of all) { const f = path.join(e.parentPath, e.name); if (e.name.endsWith('.lock') && which(path.relative(root, f))) fs.rmSync(f, { force: true }); }
}

export function backup() {
  if (!config().mainRemote) return { ok: true, off: true, startedAt: now().getTime(), seen: 'off', problems: [], changed: [], held: [], left: [], unread: [], home: [], keys: false };
  return locked('backup', () => {
    unlock(f => !f.startsWith('restore-'));
    const startedAt = now().getTime(), home = staying();
    let r, changed, after;
    // What changed while it ran is not saved yet: run again, twice at most, then name it.
    for (let i = 0; i < 3 && changed?.length !== 0; i++) {
      const before = snapshot(home); r = run();
      after = snapshot(home); changed = [...after].filter(([f, sum]) => before.get(f) !== sum).map(([f]) => `${f} changed while the backup ran: the newest is not saved`);
    }
    return { ...r, changed, startedAt, seen: digest(after) };
  }, { wait: 0, stale: 60 * 60_000 }) || { ok: false, busy: true, problems: ['another backup is still running'], changed: [], held: [], left: [], unread: [], home: [], keys: false };
}
function run() {
  const cfg = config(), problems = []; let keys = false;
  const home = rooms().filter(r => keptHome(r, cfg));
  const got = { held: new Map(), left: new Set(), unread: new Set(), allow: allowed() };
  const said = e => /Could not read from remote repository/i.test(e.stderr) ? 'its backup repository could not be reached' : e.stderr ? why(e) : e.message;
  const part = (what, fn) => { try { fn(); } catch (e) { keys ||= !!e.key; problems.push(`${what}: ${line(said(e), 300)}`); } };
  const sent = { main: null, pictures: {} };
  const on = (dir, root, list) => list.map(f => ({ to: f, file: path.join(root, f) }));

  const code = rooms().filter(r => !home.includes(r) && fs.existsSync(path.join(house(), 'rooms', r, 'code')));
  for (const room of code) {
    part(`${room}'s code`, () => {
      const { src, dir, own, copies } = codeOf(room), url = fill(cfg.codeRemote, { room });
      // Fetching is safe even from a repository whose settings cannot be trusted; running git inside it is not.
      if (own) { git(dir, ['fetch', '-q', '--update-head-ok', src, '+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*']); unsavedInGit(src, room, got.left); }
      const remote = remoteRefs(dir, url), label = `${room}'s code: `;
      const out = git(dir, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/tags']).split('\n').filter(Boolean).map(l => l.split(' '));
      const failed = [];
      for (const [name, at] of copies) {
        const ref = `refs/heads/unsaved/${name}`, parent = remote.get(ref);
        try { const c = commit(dir, parent, sift(dir, on(dir, at, files(at, dir, got.left, { label })), got, { label, parent })); out.push([c.sha, ref, c.check]); } catch (e) { failed.push(e); }
      }
      for (const [sha, ref, check] of out) try { send(dir, url, sha, ref, remote, check); } catch (e) { failed.push(e); }
      if (failed.length) throw failed.find(e => e.key) || failed[0];
    });
  }

  part('the notes and the pictures', () => {
    const dir = mirror('main'), url = cfg.mainRemote, words = homeWords(home);
    const all = files(house(), dir, got.left, notes(home))
      .filter(f => f !== 'backup-manifest.json' && !f.startsWith(EXPORT + '/'));
    const manifest = { files: {}, pictures: [], code }, years = {}, done = new Set();
    for (const f of all.filter(f => PICTURE.test(f))) {
      const made = fs.statSync(path.join(house(), f)).mtime, at = `${String(made.getMonth() + 1).padStart(2, '0')}/${f}`;
      (years[made.getFullYear()] ||= []).push({ to: at, path: f, file: path.join(house(), f) });
    }
    for (const [year, list] of Object.entries(years)) part(`the pictures of ${year}`, () => {
      const p = mirror('pictures-' + year), to = fill(cfg.pictureRemote, { year }), remote = remoteRefs(p, to), parent = remote.get('refs/heads/main');
      const rows = sift(p, list, got, { words, parent }), c = commit(p, parent, rows, true);
      send(p, to, c.sha, 'refs/heads/main', remote, c.check);
      for (const r of rows) { manifest.pictures.push({ path: r.path, sha256: r.sum, year: Number(year), at: r.to }); sent.pictures[r.path] = `${to}|${r.to}`; }
      done.add(Number(year));
    });
    const remote = remoteRefs(dir, url), head = remote.get('refs/heads/backup');
    const before = new Map(head ? git(dir, ['ls-tree', '-r', '-z', head, '--', EXPORT], { raw: true }).toString('utf8').split('\0').filter(Boolean).map(l => [l.slice(l.indexOf('\t') + 1), l.split(/\s+/)[2]]) : []);
    const orca = orcaExport([...before.keys()], r => keptHome(r, cfg));
    problems.push(...orca.problems);
    const rows = sift(dir, [...on(dir, house(), all.filter(f => !PICTURE.test(f))), ...Object.entries(orca.made).map(([to, text]) => ({ to, text }))], got, { words, parent: head });
    for (const r of rows) if (r.file) manifest.files[r.to] = r.sum;
    // A year that failed keeps what the last manifest said of it: those pictures are still over there.
    const earlier = head ? JSON.parse(git(dir, ['show', `${head}:backup-manifest.json`])).pictures : [];
    manifest.pictures.push(...earlier.filter(p => years[p.year] && !done.has(p.year) && !home.includes(p.path.split('/')[1])));
    // What is not in here, by name, so that a restore can say it. A name that may not leave stays out of this too.
    const hidden = l => words.some(w => w.test(l)) || SHAPES.some(([, re]) => re.test(l));
    manifest.notSaved = [...[...got.held.values()].map(h => `${h.file}: ${h.why}`), ...got.left].map(l => hidden(l) ? 'something whose name stays on this laptop' : l);
    const extra = [...orca.carried.map(p => ({ to: p, sha: before.get(p) })), { to: 'backup-manifest.json', sha: git(dir, ['hash-object', '-w', '--no-filters', '--stdin'], { input: JSON.stringify(manifest, null, 1) + '\n' }) }];
    const c = commit(dir, head, [...rows, ...extra]);
    send(dir, url, c.sha, 'refs/heads/backup', remote, c.check);
    sent.main = rows.filter(r => r.file).map(r => r.to);
  });
  return { ok: !problems.length, problems, held: [...got.held.values()], left: [...got.left], unread: [...got.unread], home, keys, sent };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = backup();
  const wrong = [...r.problems, ...r.changed];
  console.log(wrong.length ? `NOT fully backed up:\n- ${wrong.join('\n- ')}` : r.off ? 'The backup is off (mainRemote in running/config.json): everything is on this laptop only.' : 'Backed up.');
  const not = [...r.held.map(h => `${h.file}: ${h.why}`), ...r.left];
  if (not.length) console.log(`Not in the backup:\n- ${not.join('\n- ')}`);
  if (r.unread.length) console.log(`Saved, but not looked inside for keys:\n- ${r.unread.join('\n- ')}`);
  if (r.home.length) console.log(`Kept on this laptop only, as marked: ${r.home.join(', ')}`);
  process.exitCode = wrong.length ? 1 : 0;
}
