// Makes a house of your own from this kit and connects it to Claude Code and Orca. Read SETUP.md first.
//   node setup.mjs check                       what this computer has and lacks; changes nothing
//   node setup.mjs try                         asks Claude three words, to see that hooks run here and the models are there. Costs next to nothing
//   node setup.mjs new <folder> <answers.json> makes the house: a new folder with its own Git history and no remote
//   node setup.mjs next <folder>               does every step that needs no person, then says the one step that does. Run it until it says Finished
//   node setup.mjs said <folder> <word>        the person did or decided that step: bot-ready, live-yes, live-no
//   node setup.mjs test <folder>               runs the house's own tests, a few minutes
//   node setup.mjs backup <folder> <to>        turns the backup on or off: off, a full path of a folder, or github:<account>. Makes the first one
//   node setup.mjs restyle <folder>            after a change in running/theme.json or running/config.json: fills the pages in again
//   node setup.mjs update <folder>             brings the engine of a newer kit into the house; your files and what you changed stay
//   node setup.mjs remove <folder>             takes the pages, schedules and workspaces out again; the folder itself stays
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync, spawn, spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';

process.noDeprecation = true; // .cmd files need a shell; orca() quotes each argument
const kit = path.dirname(fileURLToPath(import.meta.url)), home = process.env.HOUSE_HOME || os.homedir(), slash = p => p.replace(/\\/g, '/');
const ENGINE = ['crew', 'gates', 'library', 'library-tools', 'look', 'room-template', 'rules', 'running', 'staff', '.gitignore', '.gitattributes'];
// Belongs to the house from the first day on: an update never touches it.
const THEIRS = /^(library\/(?!lessons\/)|library\/lessons\/|running\/(config|theme)\.json$|staff\/librarian\/private-names\.txt$|look\/live\/(house\.json|orca-plugin\.json|page\/theme\.js)$)/;
const say = (...l) => console.log(l.join('\n')), stop = m => { console.error(`Not done: ${m}`); process.exit(1); };
const read = f => JSON.parse(fs.readFileSync(f, 'utf8')), write = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n'), sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const walk = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap(e => e.name === '.claude' ? [] : e.isDirectory() ? walk(dir, path.posix.join(at, e.name)) : [path.posix.join(at, e.name)]);
const engine = () => ENGINE.flatMap(n => fs.statSync(path.join(kit, n)).isDirectory() ? walk(kit, n) : [n]);

// ---------- calling programs ----------
// For tests: HOUSE_SETUP_ORCA is a .mjs that stands in for Orca.
function orca(...args) {
  const fake = process.env.HOUSE_SETUP_ORCA, r = fake ? spawnSync(process.execPath, [fake, ...args, '--json'], { encoding: 'utf8' }) : spawnSync(process.env.ORCA_CLI_COMMAND || 'orca', [...args, '--json'].map(a => /^[\w./:=-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`), { encoding: 'utf8', shell: true, windowsHide: true, timeout: 90_000 });
  let out = null; try { out = JSON.parse(r.stdout); } catch { /* reported below */ }
  if (out?.ok) return out.result;
  throw Object.assign(new Error(out?.error?.message || `${r.stderr || r.stdout || r.error?.message || 'no answer'}`.trim().slice(0, 300)), { code: out?.error?.code, data: out?.error, status: r.status });
}
const run = (house, file, ...a) => { const r = spawnSync(process.execPath, [path.join(house, file), ...a], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HOUSE_ROOT: house } }); return { ok: r.status === 0, text: `${r.stdout}${r.stderr}`.trim() }; };
const version = (cmd, ...a) => { const r = spawnSync(cmd, a, { encoding: 'utf8', shell: true, windowsHide: true, timeout: 30_000 }); return r.status === 0 ? /\d+(\.\d+)+/.exec(r.stdout)?.[0] || 'there' : null; };

// ---------- check ----------
function check() {
  const rows = [], add = (ok, what, more) => rows.push(`${ok ? 'ok     ' : 'MISSING'} ${what}${more ? `: ${more}` : ''}`); let bad = 0; const need = (ok, what, more) => { add(ok, what, more); if (!ok) bad++; };
  need(process.platform === 'win32', 'Windows', process.platform === 'win32' ? '' : 'the locks use Windows permissions; nothing here was tried anywhere else');
  need(+process.versions.node.split('.')[0] >= 22, 'Node.js 22 or newer', process.versions.node);
  for (const [what, cmd] of [['Git', 'git'], ['Claude Code', 'claude']]) { const v = version(cmd, '--version'); need(!!v, what, v || ''); }
  let up = false; try { const s = orca('status'); up = !!s.app?.running; need(up, 'Orca is running', s.runtime?.appVersion || ''); } catch (e) { need(false, 'Orca is running', e.message.split('\n')[0]); }
  add(['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].some(f => fs.existsSync(f)), 'Microsoft Edge', 'used unseen to look at pages the crew builds');
  if (up) { let q; try { q = orca('account', 'list').rateLimits?.claude; } catch { /* not known */ } const known = Number.isFinite(q?.session?.usedPercent);
    rows.push(`note    ${known ? 'Orca shows how much of the Claude allowance is used: "allowance": true' : 'Orca shows no usage figures for this account (common for company accounts, and until Claude was used once): "allowance": false, unless they appear later'}`); }
  const agents = path.join(home, '.claude', 'agents'), mine = fs.readdirSync(path.join(kit, 'crew')).filter(f => f.endsWith('.md')), clash = mine.filter(f => fs.existsSync(path.join(agents, f)));
  if (clash.length) rows.push(`note    these agent pages are there already and are never overwritten: ${clash.join(', ')} (in ${slash(agents)}). If they are not from an earlier house, rename or move them first`);
  rows.push(`note    a good place for the house: ${/^[\w:/.-]+$/.test(slash(home)) ? `${slash(home)}/crew` : 'C:/crew (the user folder has a space or a special letter in its path, which commands trip over)'}`);
  say(...rows, '', bad ? `${bad} missing. Nothing was changed.` : 'All there. Nothing was changed.'); process.exitCode = bad ? 1 : 0;
}

// ---------- try ----------
// The locks are hooks. A company can switch hooks off, or leave out a model, in ways no file on this computer shows. So it is tried.
async function probe() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crewhouse-try-')), env = { ...process.env }; for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID']) delete env[k];
  const ran = m => path.join(dir, m, 'ran.txt'), one = m => new Promise(done => {
    const at = path.join(dir, m); fs.mkdirSync(path.join(at, '.claude'), { recursive: true }); fs.writeFileSync(path.join(at, 'hook.mjs'), "import fs from 'node:fs'; fs.writeFileSync(process.argv[2], 'yes');");
    write(path.join(at, '.claude', 'settings.json'), { hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: slash(process.execPath), args: [slash(path.join(at, 'hook.mjs')), slash(ran(m))] }] }] } });
    const p = spawn(`claude -p "Answer with the one word: ok" --no-session-persistence --model ${m}`, { cwd: at, env, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000 }); let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => out += d); p.on('close', code => done({ m, ok: code === 0, hook: fs.existsSync(ran(m)), out: out.trim().split('\n')[0].slice(0, 200) })); });
  const got = await Promise.all(['claude-opus-5-6', 'claude-sonnet-5-6', 'haiku'].map(one)); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows empties it */ }
  const signed = got.some(g => g.ok), lines = [], stops = [];
  if (got.some(g => g.hook)) lines.push('ok      hooks run here, so the locks work'); else { lines.push('MISSING hooks do not run here'); stops.push('hooks do not run here, so none of the locks would work. Usually a company policy (allowManagedHooksOnly or disableAllHooks): /status in Claude Code names the source. Do not go around it: the person asks whoever manages Claude there'); }
  for (const g of got) if (g.ok) lines.push(`ok      ${g.m} answers`); else { lines.push(`${signed ? 'MISSING' : 'unknown'} ${g.m}: ${g.out || 'no answer'}`); if (signed) stops.push(`${g.m} does not answer: ${g.out || 'no answer'}. The crew needs it`); }
  if (!signed) lines.push('note    No model could be asked from here. That is normal when the sign-in is a token, which Claude Code does not hand on to commands. Have the person run it in a terminal of their own: node setup.mjs try');
  return { lines, stops, signed };
}

// ---------- new ----------
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
function theme(name) {
  const f = /\.json$/.test(name) ? path.resolve(name) : path.join(kit, 'themes', `${name}.json`); if (!fs.existsSync(f)) stop(`there is no theme ${name}: use ${fs.readdirSync(path.join(kit, 'themes')).map(x => x.replace('.json', '')).join(' or ')}, or the path of a theme file you made`);
  return goodTheme(read(f));
}
function goodTheme(t) {
  const base = read(path.join(kit, 'themes', 'professional.json')), out = { ...base, ...t, words: { ...base.words, ...t.words } };
  const bad = [...Object.entries(out.words).map(([k, v]) => [`words.${k}`, v]), ['title', out.title], ['assistant', out.assistant]].find(([, v]) => typeof v !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} '’-]{0,39}$/u.test(v)); if (bad) stop(`${bad[0]} in the theme must be one to a few plain words`);
  if (typeof out.tone !== 'string' || out.tone.length > 500) stop('tone in the theme is one to three sentences'); if (!['plain', 'tree'].includes(out.look)) stop('look in the theme is plain or tree');
  if (!Array.isArray(out.leads) || out.leads.some(l => !/^[\p{L}][\p{L}\p{N} '’-]{0,29}$/u.test(l))) stop('leads in the theme is a list of names, or empty'); return out;
}
function make(folder, answers) {
  const house = path.resolve(folder || ''), at = slash(house), a = read(path.resolve(answers));
  if (!/^[A-Za-z]:\/[\w./-]+$/.test(at)) stop(`${at}: the path may hold only plain letters, digits, dashes and dots, no spaces: commands trip over them`);
  if (/onedrive|dropbox|google ?drive/i.test(at)) stop('not in a folder that is synchronised: it fights over files that change every minute, and may send them where they should not go');
  if (fs.existsSync(house) && fs.readdirSync(house).length) stop(`${at} is not empty`); if (house.toLowerCase().startsWith(kit.toLowerCase() + path.sep) || house.toLowerCase() === kit.toLowerCase()) stop('the house must be outside this kit, so that nothing private can ever go out with it');
  const t = theme(a.theme || 'professional'); if (a.assistant) t.assistant = a.assistant; goodTheme(t);
  const chief = t.assistant.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (!/^[a-z][a-z0-9-]*$/.test(chief) || ['librarian', 'research', 'user', 'lead'].includes(chief)) stop(`"${t.assistant}" cannot be the assistant's name: take one that begins with a letter from a to z`);
  const h = { morning: '07:30', evening: '19:00', night: '22:00', ...a.hours }; if (Object.values(h).some(v => !TIME.test(v)) || !(h.morning < h.evening && h.evening < h.night)) stop('hours are written like 08:30, and morning comes before evening before night');
  if (slash(house).toLowerCase().startsWith(slash(fs.realpathSync.native(os.tmpdir())).toLowerCase() + '/') && !process.env.HOUSE_SETUP_ORCA) stop('not in the Temp folder: the crew may write there, so the locks do not hold, and Windows empties it');
  const b = a.backup || null, g = b?.github; if (b && !g && !b.folder) stop('backup is null (off), {"github": "<account or organisation>"} or {"folder": "<path>"}'); if (g && !/^[A-Za-z0-9-]+$/.test(g)) stop('backup.github is an account name'); if (b?.folder && !path.isAbsolute(b.folder)) stop('backup.folder is a full path');
  if (a.notes && !/^[\w.-]+\/[\w.-]+$/.test(a.notes)) stop('notes is null (off) or a repository like name/notes'); if (typeof (a.allowance ?? true) !== 'boolean') stop('allowance is true or false');
  const f = b?.folder && slash(b.folder), cfg = { chief, node: slash(process.execPath), owner: g || a.notes?.split('/')[0] || null, repo: a.notes || null, ...remotes(g, f), keepHome: [], allowance: a.allowance ?? true, hours: h, opened: new Date().toISOString() };
  for (const n of engine()) { const to = path.join(house, n); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(kit, n), to); }
  fs.mkdirSync(path.join(house, 'rooms'), { recursive: true }); fs.writeFileSync(path.join(house, 'rooms', '.gitkeep'), ''); write(path.join(house, 'running', 'config.json'), cfg); write(path.join(house, 'running', 'theme.json'), t);
  style(house); run(house, 'library-tools/librarian.mjs', 'index'); note(house, { kit: kitVersion(), files: Object.fromEntries(engine().map(n => [n, sha(path.join(kit, n))])) });
  git(house, 'init', '-q', '-b', 'main'); commit(house, 'The house as it was set up');
  say(`Made ${at}: its own Git history, no remote.`, `Assistant: ${t.assistant} (its bot in Orca is called ${chief}). Backup: ${cfg.mainRemote || 'off, everything stays on this computer'}. Notes on GitHub: ${cfg.repo || 'off'}.`, `Next: node "${slash(kit)}/setup.mjs" test ${at}, then next ${at}`);
}
const remotes = (g, f) => ({ mainRemote: g ? `https://github.com/${g}/house-backup.git` : f ? `${f}/house.git` : null, codeRemote: g ? `https://github.com/${g}/house-{room}-code.git` : f ? `${f}/{room}-code.git` : null, pictureRemote: g ? `https://github.com/${g}/house-pictures-{year}.git` : f ? `${f}/pictures-{year}.git` : null, makeFolders: !!f });
const git = (house, ...a) => execFileSync('git', ['-c', 'user.name=setup', '-c', 'user.email=setup@localhost', '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...a], { cwd: house, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const commit = (house, m) => { git(house, 'add', '-A'); if (git(house, 'status', '--porcelain').trim()) git(house, 'commit', '-q', '-m', m); };
const kitVersion = () => { try { return execFileSync('git', ['-C', kit, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'unknown'; } };
// What setup itself remembers of this house: which files came from the kit, and what the person said.
const noteFile = house => path.join(house, '.setup.json'), noted = house => { try { return read(noteFile(house)); } catch { return stop(`${slash(house)} is not a house made by this setup`); } }, note = (house, more) => write(noteFile(house), { ...(fs.existsSync(noteFile(house)) ? noted(house) : {}), ...more });

// The parts that carry the theme but are no page: the live page in Orca, and the front page of the house.
function style(house) {
  const t = goodTheme(read(path.join(house, 'running', 'theme.json'))), big = s => s[0].toUpperCase() + s.slice(1), live = path.join(house, 'look', 'live'), W = t.words;
  fs.writeFileSync(path.join(live, 'page', 'theme.js'), `// Written by setup.mjs from running/theme.json. Do not edit here.\nexport const T = ${JSON.stringify({ title: t.title, assistant: t.assistant, look: t.look, words: { ...W, lead: big(W.lead), advocate: big(W.advocate), done: big(W.done) } })};\n`);
  write(path.join(live, 'house.json'), { house: slash(house) });
  const m = read(path.join(kit, 'look', 'live', 'orca-plugin.json')), tree = t.look === 'tree'; m.name = `${t.title}: live`; m.contributes.customEditors[0].title = t.title;
  m.contributes.commands = m.contributes.commands.filter(c => tree || c.id !== 'tree').map(c => ({ ...c, title: c.id === 'tree' ? `${t.title}: the ${W.rooms} at work` : `${t.title}: who works on what` }));
  Object.assign(m.contributes.statusBarItems[0], { text: big(W.rooms), tooltip: `See the ${W.rooms} at work`, command: tree ? 'tree' : 'desks' }); write(path.join(live, 'orca-plugin.json'), m);
  fs.writeFileSync(path.join(house, 'look', 'Tasks.house'), 'desks'); if (tree) fs.writeFileSync(path.join(house, 'look', 'Overview.house'), 'tree'); else fs.rmSync(path.join(house, 'look', 'Overview.house'), { force: true });
  fs.writeFileSync(path.join(house, 'README.md'), front(t, read(path.join(house, 'running', 'config.json'))));
}
const front = (t, c) => `# ${t.title}

A crew of AI workers on this computer. You talk to ${t.assistant}; everything else follows from that.

## How to use it
- Say what you want in ${t.assistant}'s chat in Orca, in your own words. ${t.assistant} gives it to the right ${t.words.room}, or founds a new one.
- "How do things stand?" shows what is waiting, being worked on and done.
- "Closing time" brings the work to a stop that loses nothing, then says when it is safe to turn off.
- Anything that cannot be undone, goes to other people, costs money or needs a key is asked first. If you are unsure, press Deny: nothing breaks.

## Who is who
| | |
| :- | :- |
| ${t.assistant} | Your assistant: takes what you say, watches over it, brings it back |
| ${t.words.lead[0].toUpperCase()}${t.words.lead.slice(1)} | Leads one ${t.words.room} (a folder in \`rooms/\`), one session for each ticket |
| ${t.words.research} | Answers questions of fact, with the pages it really read |
| ${t.words.librarian} | Checks each lesson before every ${t.words.room} may use it |
| The crew | ${t.words.advocate}, planner, architect, designer, writer, engineer, researcher, reviewer |
| The final check | A script: no proof, no "done" |

## The folders
\`rooms/\` the work and its notes. \`library/\` what was learned. \`rules/\` the house rules. \`crew/\`, \`staff/\` and \`room-template/\` the pages the workers follow. \`gates/\` the locks. \`running/\` the daily round, the settings (\`config.json\`) and the names (\`theme.json\`). \`look/\` the live page.

## Changing something
The working parts are sealed against accidents. \`node gates/seal.mjs off\`, make the change, \`node "<the kit>/setup.mjs" restyle <this folder>\`, and it is sealed again.

Backup: ${c.mainRemote ? `\`${c.mainRemote}\`` : 'off. Everything here exists only on this computer.'}
`;

// ---------- next ----------
const JOBS = { round: 'Crew: daily round', library: 'Crew: library' };
async function next(folder) {
  const house = path.resolve(folder || ''), at = slash(house), n = noted(house), cfg = read(path.join(house, 'running', 'config.json')), t = read(path.join(house, 'running', 'theme.json')), did = [];
  if (!n.tested) stop(`the house's own tests have not passed yet: node setup.mjs test ${at}`);
  if (!n.tried && !process.env.HOUSE_SETUP_ORCA) { const p = await probe(); if (p.stops.length) { say(...p.lines); stop(p.stops.join('\n')); } note(house, { tried: p.signed }); }
  const ok = m => did.push(`ok   ${m}`), bots = path.join(home, '.orca', 'bots'), closed = run(house, 'gates/seal.mjs', 'status', '--bots', bots).ok, again = () => { if (closed || n.sealed) run(house, 'gates/seal.mjs', 'on', '--bots', bots); };
  const person = (...l) => { again(); say(...did, '', 'NOW THE PERSON:', ...l); process.exit(3); }, broke = m => { again(); say(...did); stop(m); };
  try { if (!orca('status').app?.running) throw new Error('Orca is not running'); } catch (e) { person(`Orca does not answer (${e.message.split('\n')[0]}). Open Orca, then run this again.`); }
  if (closed) run(house, 'gates/seal.mjs', 'off', '--bots', bots);
  const crew = run(house, 'gates/install.mjs'); if (!crew.ok) broke(`the crew's pages could not be put in ${slash(home)}/.claude/agents:\n${crew.text.split('\n').filter(l => /REFUSED|LEFT/.test(l)).join('\n')}\nA page marked "not ours" belongs to somebody: ask the person, then rename it and run this again.`); ok('the crew\'s pages');
  try {
    const have = orca('project', 'setups').setups.map(s => slash(s.path).toLowerCase()), there = p => have.includes(`${at}${p}`.toLowerCase()); if (!there('')) orca('repo', 'add', '--path', at, '--kind', 'git');
    orca('worktree', 'set', '--worktree', `path:${at}`, '--display-name', t.title); ok('the house is a workspace in Orca');
    const room = path.join(house, 'room-template', 'room.mjs'); for (const [p, ...a] of [['/staff/librarian', 'seat', 'librarian'], ['/rooms/research', 'new', 'research', 'research', 'Questions of fact, answered with the pages that were really read']]) { if (there(p) && fs.existsSync(`${house}${p}/.claude/settings.json`)) continue; const r = spawnSync(process.execPath, [room, ...a], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HOUSE_ROOT: house } }), said = `${r.stdout}${r.stderr}`.trim(); if (r.status || /not its workspace yet/.test(said)) throw new Error(said); }
    ok(`${t.words.librarian} and ${t.words.research}`);
  } catch (e) { broke(`Orca could not make the workspaces: ${e.message}`); }
  if (n.live === undefined) person(`The live page shows inside Orca who works on what. It is optional. It runs a small program of this house in Orca, which reads the ${t.words.rooms}' files, opens their sessions when you press one, and sends nothing anywhere (look/live/worker.mjs).`, 'Ask the person whether they want it, then run: said <folder> live-yes, or said <folder> live-no');
  if (n.live) { let there = false; try { orca('plugin', 'install', path.join(at, 'look', 'live')); there = true; } catch (e) {
    if (!/approval/.test(`${e.code} ${e.message}`)) broke(`the live page could not be installed: ${e.message}`);
    person('Orca asks for approval before it runs the live page. The person types this themselves (in Claude Code with "! " in front), reads what Orca lists, and runs the command it prints if they agree:', `orca plugin install ${at}/look/live`, 'Then run this again. If they would rather not: said <folder> live-no'); }
    if (there) ok('the live page'); } else ok('no live page, as decided');
  if (!fs.existsSync(path.join(bots, cfg.chief, 'bot.json')) || !n.bot) person(`Make the assistant's bot in Orca: under Bots in the side bar, a new bot`, `- Name: ${cfg.chief}   (exactly this)`, '- Agent: Claude', '- In its settings: permissions on "Ask for approval". This matters: in any other mode the lock refuses what it would otherwise ask you.', '- In its settings: "Look around" off and "Memory upkeep" off (both use up allowance by themselves)', '- Leave its chat empty for now', 'When all of it is done, run: said <folder> bot-ready');
  const soul = run(house, 'gates/install.mjs', '--bot', cfg.chief); if (!soul.ok) broke(`the assistant's page could not be put in place:\n${soul.text.split('\n').filter(l => /REFUSED|LEFT/.test(l)).join('\n')}`); ok(`${t.assistant}'s page and lock`);
  try {
    const have = orca('automations', 'list').automations.map(a => a.name), late = Math.max(14, +cfg.hours.night.split(':')[0] - 1);
    if (!have.includes(JOBS.round)) orca('automations', 'create', '--name', JOBS.round, '--trigger', '*/5 * * * *', '--prompt', `Run: node ${at}/running/bot.mjs next  and do exactly what it prints.`, '--bot', cfg.chief, '--runs-in', 'chat', '--results-to', 'chat', '--precheck', `node ${at}/running/tick.mjs`, '--precheck-timeout', '600', '--missed-run-grace-minutes', '720', '--enabled');
    if (!have.includes(JOBS.library)) orca('automations', 'create', '--name', JOBS.library, '--trigger', `0 13,${late} * * *`, '--prompt', 'Lessons are waiting. Do your job as your page says.', '--provider', 'claude', '--workspace', `path:${at}/staff/librarian`, '--workspace-mode', 'existing', '--fresh-session', '--extra-agent-args=--model claude-opus-5-6', '--precheck', `node ${at}/library-tools/librarian.mjs waiting`, '--precheck-timeout', '60', '--missed-run-grace-minutes', '720', '--enabled');
    ok('the daily round (every 5 minutes, by script; it wakes the assistant only when there is something) and the library (twice a day, only if a lesson waits)');
  } catch (e) { broke(`Orca could not make the schedules: ${e.message}`); }
  commit(house, 'Connected to Orca'); const seal = run(house, 'gates/seal.mjs', 'on', '--bots', bots); if (!seal.ok) broke(`the seal could not be closed:\n${seal.text.split('\n').filter(l => !/^sealed/.test(l)).join('\n')}`); note(house, { sealed: true, finished: new Date().toISOString() }); ok('the seal is closed: the rules, the locks and the crew cannot be changed by accident');
  say(...did, '', 'Finished.', `The person can now write to ${t.assistant} in Orca. A good first message: "Hello. How do things stand?" Then a first small wish of their own.`, `Allow it if the first run asks to run a script of ${at}/running. After a restart of Orca everything goes on by itself; the computer has to be on and Orca open.`);
}
function said(folder, word) {
  const house = path.resolve(folder || ''); noted(house); const w = { 'bot-ready': { bot: true }, 'live-yes': { live: true }, 'live-no': { live: false } }[word]; if (!w) stop('the word is bot-ready, live-yes or live-no'); note(house, w); say('Noted. Now run next again.');
}

// ---------- test, restyle, update, remove ----------
async function test(folder) {
  const house = path.resolve(folder || ''); noted(house); const groups = [['gates/tests'], ['running'], ['crew/practice', 'crew/researcher', 'library-tools', 'room-template', 'look/live']], t0 = Date.now(); let bad = 0, pass = 0;
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(HOUSE_|RUNNING_|LOCK_)/.test(k)) delete env[k];
  const one = dirs => new Promise(done => { const files = dirs.flatMap(d => fs.readdirSync(path.join(house, d)).filter(f => f.endsWith('.test.mjs')).map(f => path.join(house, d, f))); const p = spawn(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=tap', ...files], { cwd: house, env, windowsHide: true }); let out = ''; p.stdout.on('data', d => out += d); p.on('exit', () => { pass += +(/^# pass (\d+)/m.exec(out)?.[1] || 0); const f = [...out.matchAll(/^not ok \d+ - (.*)\r?\n(?:(?!^(?:not )?ok).*\n)*?\s+location: '(.*?):\d+:\d+'/gm)].map(m => `${slash(path.relative(house, m[2].replace(/\\\\/g, '\\')))}: ${m[1]}`), n = Number(/^# fail (\d+)/m.exec(out)?.[1] ?? 1); bad += n; if (n) say(`${dirs.join(', ')}:`, ...f.map(l => `  ${l}`)); done(); }); });
  for (const g of groups) await one(g); say(bad ? `${bad} tests failed, ${pass} passed.` : `All ${pass} tests passed (${Math.round((Date.now() - t0) / 1000)} s).`); note(house, { tested: bad ? undefined : new Date().toISOString() }); process.exitCode = bad ? 1 : 0;
}
// Anything that writes into the sealed folders opens the seal and closes it again if it was closed.
function opened(house, fn) { const bots = path.join(home, '.orca', 'bots'), was = noted(house).sealed; if (was) { const r = run(house, 'gates/seal.mjs', 'off', '--bots', bots); if (!r.ok) stop(r.text); } try { fn(); } finally { if (was) { const r = run(house, 'gates/seal.mjs', 'on', '--bots', bots); say(r.ok ? 'The seal is closed again.' : `THE SEAL IS OPEN: ${r.text}`); } } }
function fill(house) {
  const cfg = read(path.join(house, 'running', 'config.json')), bots = path.join(home, '.orca', 'bots'), rooms = fs.readdirSync(path.join(house, 'rooms')).filter(n => fs.existsSync(path.join(house, 'rooms', n, '.claude', 'settings.json')));
  const all = [['--status'], [], ...(fs.existsSync(path.join(bots, cfg.chief, 'bot.json')) ? [['--bot', cfg.chief]] : []), ...(fs.existsSync(path.join(house, 'staff/librarian/.claude')) ? [['--room', 'librarian']] : []), ...rooms.map(n => ['--room', n])]; let bad = [];
  if (noted(house).bot) for (const a of all.slice(1)) { const r = run(house, 'gates/install.mjs', ...a); if (!r.ok) bad.push(...r.text.split('\n').filter(l => /REFUSED|LEFT/.test(l))); } say(bad.length ? [...new Set(bad)].join('\n') : 'All pages are filled in.');
}
function restyle(folder) { const house = path.resolve(folder || ''); noted(house); opened(house, () => { style(house); fill(house); commit(house, 'Names and settings changed'); }); if (noted(house).live) say('For the live page run next again: Orca installs its new version.'); }
function backup(folder, to) {
  const house = path.resolve(folder || ''), file = path.join(house, 'running', 'config.json'), g = /^github:([A-Za-z0-9-]+)$/.exec(to)?.[1], f = path.isAbsolute(to) && slash(to).replace(/\/$/, ''); noted(house); if (to !== 'off' && !g && !f) stop('say off, a full path of a folder, or github:<account>');
  if (f && (f.toLowerCase() + '/').startsWith(slash(house).toLowerCase() + '/')) stop('a backup inside the house is lost together with it');
  opened(house, () => { const c = read(file); write(file, { ...c, ...remotes(g, f), owner: g || c.repo?.split('/')[0] || null }); style(house); commit(house, to === 'off' ? 'Backup off' : 'Backup on'); });
  if (to === 'off') return say('The backup is off. What was already sent stays where it is.'); const r = run(house, 'running/tick.mjs', 'backup'); say(r.text, `From now on it runs by itself, to ${read(file).mainRemote}`); process.exitCode = r.ok ? 0 : 1;
}
function update(folder) {
  const house = path.resolve(folder || ''), n = noted(house), left = [], done = [], files = {};
  opened(house, () => {
    for (const f of engine()) { const from = path.join(kit, f), to = path.join(house, f), now = sha(from); files[f] = now; if (THEIRS.test(f) && fs.existsSync(to) || n.files[f] === now && fs.existsSync(to)) continue; if (fs.existsSync(to) && sha(to) !== n.files[f] && sha(to) !== now) { left.push(f); files[f] = n.files[f]; continue; } fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); done.push(f); }
    for (const f of Object.keys(n.files)) if (!(f in files) && !THEIRS.test(f) && fs.existsSync(path.join(house, f))) { if (sha(path.join(house, f)) === n.files[f]) { fs.rmSync(path.join(house, f)); done.push(`${f} (gone)`); } else left.push(f); }
    style(house); fill(house); note(house, { kit: kitVersion(), files, tested: undefined }); commit(house, `The engine from kit ${kitVersion()}`); });
  say(`${done.length} files renewed.`, ...(left.length ? ['Changed by you, so left as they are. Compare them with the kit by hand:', ...left.map(f => `- ${f}`)] : []), 'Now run test, and next if there is a live page.');
}
function remove(folder) {
  const house = path.resolve(folder || ''), at = slash(house).toLowerCase(); noted(house); const problems = [], part = (what, fn) => { try { fn(); say(`out  ${what}`); } catch (e) { problems.push(`${what}: ${e.message}`); } };
  part('the seal', () => { const r = run(house, 'gates/seal.mjs', 'off', '--bots', path.join(home, '.orca', 'bots')); if (!r.ok) throw new Error(r.text); });
  part('the schedules', () => { for (const a of orca('automations', 'list').automations) if (Object.values(JOBS).includes(a.name) && JSON.stringify(a).replace(/\\\\/g, '/').toLowerCase().includes(at)) orca('automations', 'remove', a.id); });
  part('the workspaces in Orca', () => { for (const s of orca('project', 'setups').setups) { const p = slash(s.path).toLowerCase(); if (p === at || p.startsWith(at + '/')) orca('project', 'setup-delete', '--setup', s.id, '--force'); } });
  part('the pages and locks', () => { const r = run(house, 'gates/install.mjs', '--undo'); if (!r.ok) throw new Error(r.text.split('\n').filter(l => /LEFT/.test(l)).join('; ') || r.text); });
  note(house, { sealed: false, bot: undefined, live: undefined }); if (problems.length) say('', 'Not taken out:', ...problems.map(p => `- ${p}`));
  say('', `Left for the person, on purpose: the folder ${slash(house)} with all the work in it, the assistant's bot in Orca, and the live page (Orca: orca plugin list, then orca plugin disable <name>).`); process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'check') check(); else if (cmd === 'try') { const p = await probe(); say(...p.lines); process.exitCode = p.stops.length ? 1 : 0; } else if (cmd === 'new' && a && b) make(a, b); else if (cmd === 'next' && a) await next(a); else if (cmd === 'said' && a && b) said(a, b); else if (cmd === 'test' && a) await test(a); else if (cmd === 'backup' && a && b) backup(a, b); else if (cmd === 'restyle' && a) restyle(a); else if (cmd === 'update' && a) update(a); else if (cmd === 'remove' && a) remove(a);
  else { say(...fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).slice(0, 12)); process.exitCode = cmd ? 2 : 0; }
}
