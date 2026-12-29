// Gets things back from the backup into an empty folder, and checks every file against the backup.
//   node running/restore.mjs everything <empty folder>   all of it, each room in its place
//   node running/restore.mjs <room> <empty folder>      one room
// The room name "house" gets back everything outside rooms/ (the law, the staff, their pictures).
// On a new laptop, first get the backup itself (it holds these scripts and config.json):
//   git clone -b backup git@github.com:someone/crewhouse.git crewhouse
//   node crewhouse/running/restore.mjs everything C:\somewhere\empty
// A room's folder then holds its notes, pictures and code, with unfinished work back where it was.
// What Orca held comes back beside it, in two folders:
//   _from-orca/bot-memory/  SOUL.md, MEMORY.md, memory/: CAN be put back. Make a bot of the same name in Orca, then copy them into its folder.
//   _from-orca/items/       the tickets as text: FOR READING ONLY. Orca has no way to load them again.
// Not in the backup: files .gitignore leaves out (keys, node_modules and the like), and Orca's chats.
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { config, locked } from './lib.mjs';
import { git, mirror, sha256, fill, unlock } from './backup.mjs';
import { roomOf } from './lib.mjs';

export function restore(room, to) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(room || '')) throw new Error('name the room');
  const dest = path.resolve(to || '');
  if (!to || fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error('the folder to restore into must be empty');
  unlock(f => f.startsWith('restore-'));
  const cfg = config(), main = mirror('restore-main');
  git(main, ['fetch', '-q', cfg.mainRemote, '+refs/heads/backup:refs/heads/backup']);
  const manifest = JSON.parse(git(main, ['show', 'backup:backup-manifest.json']));
  const prefix = room === 'house' ? '' : `rooms/${room}/`, mine = f => f.startsWith(prefix) && (!!prefix || !f.startsWith('rooms/')), wrong = [], want = {}, bots = new Set(); let orca = 0;
  const put = (file, buf) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf); };
  const take = (dir, spec) => git(dir, ['cat-file', 'blob', spec], { raw: true });

  fs.mkdirSync(dest, { recursive: true });
  for (const [f, sum] of Object.entries(manifest.files)) if (mine(f)) { want[f.slice(prefix.length)] = sum; put(path.join(dest, f.slice(prefix.length)), take(main, `backup:${f}`)); }
  for (const f of git(main, ['ls-tree', '-r', '-z', '--name-only', 'backup', '--', 'orca-export'], { raw: true }).toString('utf8').split('\0').filter(Boolean)) {
    const [, kind, bot, ...rest] = f.split('/'); if (roomOf(bot) !== 'house') bots.add(roomOf(bot));
    if (roomOf(bot) !== room) continue;
    const to = path.join(dest, '_from-orca', kind === 'bots' ? 'bot-memory' : 'items', ...rest), buf = take(main, `backup:${f}`);
    put(to, buf); orca++;
    if (!fs.readFileSync(to).equals(buf)) wrong.push(`${f} differs`);
  }
  const years = {};
  for (const p of manifest.pictures.filter(p => mine(p.path))) {
    if (years[p.year] === undefined) {
      const d = mirror('restore-pictures-' + p.year);
      try { git(d, ['fetch', '-q', '--update-head-ok', fill(cfg.pictureRemote, { year: p.year }), '+refs/heads/main:refs/heads/main']); years[p.year] = d; }
      catch { years[p.year] = ''; wrong.push(`the pictures of ${p.year} could not be restored: their backup repository could not be reached`); }
    }
    if (!years[p.year]) continue;
    want[p.path.slice(prefix.length)] = p.sha256;
    try { put(path.join(dest, p.path.slice(prefix.length)), take(years[p.year], `main:${p.at}`)); } catch { wrong.push(`${p.path} is missing from the picture backup`); }
  }
  for (const [f, sum] of Object.entries(want)) if (fs.existsSync(path.join(dest, f)) && sha256(fs.readFileSync(path.join(dest, f))) !== sum) wrong.push(`${f} differs`);

  const url = fill(cfg.codeRemote, { room }), probe = mirror('restore-code-' + room);
  let refs = null; try { refs = git(probe, ['ls-remote', '--heads', url]); } catch { /* no code repository */ }
  if (!refs && manifest.code?.includes(room)) wrong.push('the code could not be restored: its backup repository could not be reached');
  if (refs) {
    const code = path.join(dest, 'code'), dot = path.join(code, '.git');
    git(probe, ['clone', '-q', '--no-checkout', url, code]);
    const branches = refs.split('\n').map(l => l.split('refs/heads/')[1]).filter(Boolean);
    for (const b of branches.filter(b => !b.startsWith('unsaved/'))) git(dot, ['update-ref', `refs/heads/${b}`, `refs/remotes/origin/${b}`]);
    fs.mkdirSync(path.join(dot, 'info'), { recursive: true }); fs.appendFileSync(path.join(dot, 'info', 'exclude'), '.work/\n');
    // Main folder first, then each ticket's copy. The saved files are written byte for byte over the branch.
    for (const name of branches.filter(b => b.startsWith('unsaved/')).map(b => b.slice(8)).sort((a, b) => (b === 'main') - (a === 'main'))) {
      const at = name === 'main' ? code : path.join(code, '.work', name), from = `refs/remotes/origin/unsaved/${name}`;
      if (name !== 'main') {
        const branch = branches.includes(`ticket/${name}`) ? `ticket/${name}` : null;
        try { git(dot, ['worktree', 'add', '-q', '--no-checkout', ...(branch ? [at, branch] : ['--detach', at, 'HEAD'])], { workTree: code }); } catch { fs.mkdirSync(at, { recursive: true }); }
      }
      const list = git(dot, ['ls-tree', '-r', '-z', '--name-only', from], { raw: true }).toString('utf8').split('\0').filter(Boolean);
      for (const f of list) put(path.join(at, f), take(dot, `${from}:${f}`));
      if (name !== 'main' && fs.existsSync(path.join(at, '.git'))) try { git(path.resolve(at, fs.readFileSync(path.join(at, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim()), ['reset', '-q']); } catch { /* the files are what matter */ }
      for (const f of list) if (!take(dot, `${from}:${f}`).equals(fs.readFileSync(path.join(at, f)))) wrong.push(`code ${name}: ${f} differs`);
    }
    try { git(dot, ['reset', '-q'], { workTree: code }); } catch { /* index only */ }
  }
  const ours = l => room === 'house' ? !/rooms\/|'s code/.test(l) : new RegExp(`rooms/${room}(/|:)|^${room}'s code`).test(l);
  return { wrong, notes: Object.keys(want).length, code: !!refs, orca, never: (manifest.notSaved || []).filter(ours), others: room === 'house' ? roomsIn(manifest, bots) : [] };
}
// Bots without a room folder (the assistant, the librarian) count too: their memory is in the backup.
const roomsIn = (m, bots) => [...new Set([...Object.keys(m.files), ...m.pictures.map(p => p.path)].map(f => /^rooms\/([^/]+)\//.exec(f)?.[1]).concat(m.code || [], [...bots]))].filter(Boolean).sort();

function report(room, to) {
  let r; try { r = restore(room, to); } catch (e) { console.error(`${room}: not restored: ${e.message}`); process.exitCode = 1; return []; }
  if (!r.notes && !r.code && !r.orca && !r.wrong.length) { console.log(`${room}: the backup holds nothing for it.`); process.exitCode = 1; }
  else if (r.wrong.length) { console.log(`${room}: NOT fully restored:\n- ${r.wrong.join('\n- ')}`); process.exitCode = 1; }
  else console.log(`${room}: Identical to the backup: ${r.notes} files${r.code ? ' and the code' : ''}.`);
  if (r.never.length) console.log(`Never backed up, so not here:\n- ${r.never.join('\n- ')}`);
  if (r.orca) console.log('In _from-orca: bot-memory can be copied into a new bot of the same name; items are for reading only.');
  return r.others;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [what, to] = process.argv.slice(2);
  const done = locked('restore', () => {
    const others = report(what === 'everything' ? 'house' : what, to);
    if (what === 'everything') for (const r of others) report(r, path.join(to, 'rooms', r));
    else if (others.length) console.log(`Rooms not included: ${others.join(', ')}. For all of it: restore.mjs everything <empty folder>`);
    return true;
  }, { stale: 60 * 60_000 });
  if (!done) { console.error('Not restored: another restore is running'); process.exitCode = 1; }
}
