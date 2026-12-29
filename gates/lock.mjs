// The lock: a PreToolUse (and PreSkillShellCommand, PermissionRequest) hook for the sealed actions in rules/law.md.
// Two strengths. A sealed action is "ask" (only the user can say yes) or "no" (refused).
//   strict  everyone but the runners (this file): what is not on the list, or cannot be read, is refused
//   light   runners, engineer and reviewer (runner.mjs): every path and sealed program is judged, the rest passes
// The gates, the law, the crew and the bots' settings are also sealed by Windows permissions (seal.mjs).
// It stops an eager or tricked agent. It is not a sandbox: a program a runner writes and runs can do what the user can.
import fs from 'node:fs'; import { runner } from './runner.mjs'; import { SHAPES } from './key-check.mjs'; import { measure, words } from './bin.mjs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';

const gates = path.dirname(fileURLToPath(import.meta.url));
export const UNREAD = 'a path in this command cannot be followed';
export class Stop extends Error { constructor(verdict, reason, short, unclear) { super(reason); Object.assign(this, { verdict, short: short || reason, unclear }); } }
export const no = (reason, short) => { throw new Stop('no', reason, short); };
// Unreadable rather than forbidden.
const huh = (reason, short) => { throw new Stop('no', reason, short, true); };

// ---------- reading a command ----------
// Gives [{ words: [{ list, glob, quoted }], redirs: [{ op, word }], before, after }]. Anything that the shell
// would work out only when it runs (variables, substitutions, brackets, heredocs) is refused.
export function read(src, ps) {
  if (src.length > 8000) huh('the command is too long to check');
  const s = src.replace(/\r\n/g, '\n');
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(s)) huh('the command holds control characters');
  if (ps && /[\u2018-\u201f]/.test(s)) huh('curly quotes change what PowerShell reads');
  if (ps && /[\u0085\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000]/.test(s)) huh('unusual spaces split words differently in PowerShell');
  const segs = []; let seg = { words: [], redirs: [] }; let word = null; let redir = null; let comma = false;
  const w = () => word ??= { list: [''], glob: false, quoted: false, startQuoted: false };
  const add = (c, literal) => { const x = w(); x.list[x.list.length - 1] += c; if (!literal && '*?['.includes(c)) x.glob = true; };
  const endWord = () => {
    if (!word || comma) return;
    if (word.list.length === 1 && (word.list[0] === '[' || word.list[0] === ']')) word.glob = false;
    if (redir) { redir.word = word; seg.redirs.push(redir); redir = null; } else seg.words.push(word);
    word = null;
  };
  const endSeg = sep => {
    if (comma) huh('a comma with nothing after it');
    endWord(); if (redir) huh('a redirect with no target');
    if (!seg.words.length && !seg.redirs.length) { if (sep === ';' || sep === null) return; huh('a separator with no command before it'); }
    seg.after = sep; seg.before = segs.length ? segs[segs.length - 1].after : null; segs.push(seg); seg = { words: [], redirs: [] };
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1] || '';
    if (c === ' ' || c === '\t') { endWord(); continue; }
    if (c === '\n') { if (comma) continue; endSeg(';'); continue; }
    if (c === ';') { endSeg(';'); continue; }
    if (c === '|') { if (n === '|') i++; else if (n === '&') huh('"|&" is not read'); endSeg(n === '|' ? '||' : '|'); continue; }
    if (c === '&') {
      if (n === '&') { i++; endSeg('&&'); continue; }
      if (ps) huh('the call operator "&" runs things by any name');
      if (n === '>') huh('"&>" is not read'); endSeg('&'); continue;
    }
    if (c === '>' || c === '<') {
      if (c === '<' && (ps || n === '<' || n === '(' || n === '>')) huh('heredocs and input tricks are not read');
      if (word && /^[0-9*]$/.test(word.list.join(',')) && !word.quoted) word = null; else endWord();
      if (redir) huh('two redirects in a row');
      if (n === '&') { const m = /^&[012]/.exec(s.slice(i + 1)); if (!m) huh('this redirect is not read'); i += 2; continue; }
      if (c === '>' && (n === '>' || (n === '|' && !ps))) i++;
      redir = { op: c }; continue;
    }
    if (c === '#' && !word) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    if (c === "'" || c === '"') {
      const x = w(); if (!x.list[x.list.length - 1] && x.list.length === 1) x.startQuoted = true; x.quoted = true; comma = false;
      let j = i + 1;
      for (;; j++) {
        if (j >= s.length) huh('a quote is not closed');
        const d = s[j], e = s[j + 1] || '';
        if (d === c) { if (ps && e === c) { add(c, true); j++; continue; } break; }
        if (c === '"') {
          if (d === '`') huh('backticks run or change commands');
          if (d === '$' && /[A-Za-z0-9_({*@#?!$^:[-]/.test(e)) huh('"$" inside double quotes is filled in by the shell: use single quotes');
          if (!ps && d === '\\' && '$`"\\\n'.includes(e)) { if (e !== '\n') add(e, true); j++; continue; }
        }
        add(d, true);
      }
      i = j;
      if (ps && x.startQuoted && !/^([\s;|&,>]|$)/.test(s.slice(i + 1))) huh('text stuck to a closing quote is read differently by PowerShell');
      continue;
    }
    if (c === '`') huh('backticks run or change commands');
    if (c === '(' || c === ')' || c === '{' || c === '}') huh('brackets start commands or expressions the lock cannot read');
    if (c === '$') {
      if (ps) { const m = /^\$(null|true|false)(?![\w:.])/i.exec(s.slice(i)); if (!m) huh('PowerShell variables and expressions are not read'); add(m[0], true); i += m[0].length - 1; continue; }
      if (n && !/\s/.test(n)) huh('"$" is filled in by the shell');
      add(c, true); continue;
    }
    if (c === '\\' && !ps) { if (!n) huh('a backslash at the end'); if (n !== '\n') { add(n, true); w().quoted = true; } i++; continue; }
    if (ps) {
      if (c === '@' && !word) huh('"@" starts arrays and splatting');
      if (!word && /[\u2013-\u2015]/.test(c)) huh('a long dash is read as a minus by PowerShell');
      if (s.startsWith('--%', i)) huh('"--%" is not read');
      if (c === ',') { if (!word) huh('a comma with nothing before it'); word.list.push(''); comma = true; continue; }
    } else if (c === '~' && !word) huh('"~" is filled in by the shell: write the full path');
    comma = false; add(c, false);
  }
  endSeg(null);
  return segs;
}

// ---------- where things are ----------
const SECRETFILE = /(^|\/)(\.ssh|\.gnupg|\.aws|\.azure|\.kube)(\/|$)|(^|\/)\.env(?!\.(example|sample|template)$)(\.[^/]*)?$|(^|\/)id_(rsa|ed25519|ecdsa|dsa)|\.(pem|key|pfx|p12|ppk)$|(^|\/)(\.credentials\.json|\.claude\.json|\.git-credentials|\.npmrc|\.pypirc|\.netrc|hosts\.yml|credentials)$|\/appdata\/(roaming\/(github cli|gnupg|microsoft\/(credentials|protect))|local\/microsoft\/credentials)(\/|$)/;
// Public certificate bundles end in .pem and are not keys.
const PUBLIC = /(^|\/)(cacert|ca-bundle|ca-certificates)[^/]*\.pem$|\/certifi\/[^/]*\.pem$/;
export const KEYFILE = { test: p => SECRETFILE.test(p) && !PUBLIC.test(p) };
export const under = (p, root) => p === root || p.startsWith(root.replace(/\/$/, '') + '/');
export const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// A path as written -> where it really leads, lower case with forward slashes. Links and junctions are followed.
export function locate(text, cwd, shell, temp) {
  let s = text;
  if (!s || /[\x00-\x1f]/.test(s)) huh('an empty or broken path');
  if (shell === 'bash') {
    s = s.replace(/^\/tmp(?=\/|$)/, temp).replace(/^\/([a-z])(?=\/|$)/i, '$1:/');
    if (s[0] === '/' && s[1] !== '/') s = 'c:/__gitbash__' + s;
  }
  s = s.replace(/\\/g, '/');
  if (/^c:\/__gitbash__\/(proc|dev|sys)(\/|$)/i.test(s)) huh('the shell\'s own system files are not read');
  if (s.startsWith('//')) huh('network and device paths are not read');
  if (s[0] === '~') huh('write the full path instead of "~"');
  const drive = /^[a-z]:/i.test(s);
  if (s.indexOf(':', drive ? 2 : 0) >= 0 || (drive && s[2] !== '/')) huh('this kind of path (stream, provider or drive-relative) is not read');
  let named = false;
  for (const part of s.split('/')) {
    if (part === '..') { if (named) huh('".." after a folder name can lead somewhere else: write the plain path'); }
    else if (part && part !== '.') { if (/[. ]$/.test(part)) huh('a name ending in a dot or space is another name to Windows'); named = true; }
  }
  let cur = path.resolve(cwd, s); const rest = [];
  for (;;) {
    let there = true; try { fs.lstatSync(cur); } catch { there = false; }
    if (there) { try { cur = fs.realpathSync.native(cur); } catch { huh('a link that leads nowhere'); } break; }
    const up = path.dirname(cur); if (up === cur) break; rest.unshift(path.basename(cur)); cur = up;
  }
  const out = path.join(cur, ...rest).replace(/\\/g, '/').toLowerCase();
  if (/~\d/.test(out)) huh('short 8.3 names hide the real name');
  return out;
}

export const gitRoot = dir => { for (let d = dir; ; d = path.posix.dirname(d)) { if (fs.existsSync(`${d}/.git`)) return d; if (path.posix.dirname(d) === d) return null; } };
const encode = p => String(p).replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
export const listDir = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
// A folder whose .claude holds more than working copies, or that has its own tool servers.
const hasSettings = d => listDir(`${d}/.claude`).some(e => e.name.toLowerCase() !== 'worktrees') || fs.existsSync(`${d}/.mcp.json`);

function world(input, ctx) {
  const temp = ctx.temp, loc = p => locate(p, temp, 'ps', temp);
  const house = loc(ctx.house), home = loc(ctx.home), rooms = `${house}/rooms`;
  const exp = p => loc(p.replace(/^~/, () => ctx.home).replace('$house', () => ctx.house).replace('$temp', () => ctx.temp));
  const project = loc(ctx.project), cwd = loc(input.cwd);
  // A room that works in the terminal: its session stands in the room's own folder, beside its lock.
  // So does the librarian, in staff/librarian.
  const desk = [rooms, `${house}/staff`].map(b => { const n = under(project, b) && project !== b ? project.slice(b.length + 1).split('/')[0] : ''; return n && fs.existsSync(`${b}/${n}/.claude/settings.json`) ? n : ''; }).find(Boolean) || '';
  const bot = desk || (under(project, `${home}/.orca/bots`) && project !== `${home}/.orca/bots` ? project.slice(`${home}/.orca/bots/`.length).split('/')[0] : '');
  // The assistant and the librarian carry no role name, so they are known by their folder.
  // The chat of a bot that rules a room is its Lead.
  const role = input.agent_type || (bot && bot === (ctx.cfg.chief ?? 'assistant') ? 'assistant' : ctx.cfg.botRoles?.includes(bot) ? bot : bot && fs.existsSync(`${rooms}/${bot}/charter.md`) ? 'lead' : '');
  const runner = ctx.cfg.runners.includes(role);
  const botDir = bot && !desk ? `${home}/.orca/bots/${bot}` : null;
  // A bot named like a room that has tickets may write in that room only. A runner is held to one room.
  const own = bot && isDir(`${rooms}/${bot}/tickets`) ? bot : '';
  const room = own || (under(cwd, rooms) && cwd !== rooms ? cwd.slice(rooms.length + 1).split('/')[0] : '');
  // A runner's own ticket, when its session stands in that ticket or its copy.
  const mine = /\/rooms\/[^/]+\/(?:code\/\.work|tickets)\/([a-z0-9-]+-\d+)(?:-check)?(?:\/|$)/.exec(cwd)?.[1] || '';
  const listed = ctx.cfg.write.map(exp);
  // The librarian changes the library through its script alone, and offers no lessons of its own.
  const everyday = listed.filter(r => role !== 'librarian' || r !== `${house}/library/inbox`).map(r => r === rooms && own ? `${rooms}/${own}` : r);
  const osTemp = loc(temp);
  const zone = !runner ? everyday : [...listed.filter(r => r !== rooms), osTemp, ...(room ? [`${rooms}/${room}`] : [rooms])];
  const write = [...zone, ...(ctx.cfg.roleWrite?.[role] || []).map(exp)];
  const reading = [...ctx.cfg.read.map(exp), ...write, ...(botDir ? [botDir] : [])];
  // Only this project's own memory and saved tool output.
  const names = new Set([encode(ctx.project), encode(gitRoot(project) || project)]);
  const projects = [...names].map(n => `${home}/.claude/projects/${n}`);
  if (input.transcript_path) projects.push(path.posix.dirname(loc(input.transcript_path)));
  const memory = p => under(p, `${home}/.claude/plans`) || projects.some(m => under(p, `${m}/memory`));
  const results = p => projects.some(m => under(p, m) && p.includes('/tool-results/'));
  const tools = !runner ? [] : ['c:/__gitbash__/usr', 'c:/__gitbash__/bin', 'c:/program files', 'c:/program files (x86)', `${home}/appdata/local/programs`, `${home}/appdata/local/microsoft/winget`, `${home}/appdata/local/pnpm`, `${home}/appdata/roaming/npm`, `${home}/.cargo`, `${home}/.rustup`, `${home}/.local`, osTemp];
  return { temp, house, home, rooms, role, runner, bot, botDir, own, mine, room, write, reading, memory, results, tools, cfg: ctx.cfg, ctx, input, cwd };
}

// The places a runner may work: a project copy or a ticket, never a bot's folder or the gates.
export const inZone = (W, d) => W.write.some(r => under(d, r));
// The room one is held to: a runner's, or a bot's own with all its helpers. The assistant and the staff have none.
const held = W => W.runner ? W.room : W.own;
export const otherRoom = (W, p) => held(W) && under(p, W.rooms) && p !== W.rooms && p.slice(W.rooms.length + 1).split('/')[0] !== held(W);
// The copies of a room's code that are not the runner's own ticket's.
const notMine = (W, p) => W.runner && W.mine && under(p, W.rooms) && /^[^/]+\/code(\/|$)/.test(p.slice(W.rooms.length + 1))
  && !new RegExp(`^[^/]+/code/\\.work/${W.mine}${W.role === 'reviewer' ? '(-check)?' : ''}(/|$)`).test(p.slice(W.rooms.length + 1));
// Tickets, journal, research and the library: never deleted by the folder or by pattern.
export const records = (W, p) => under(p, `${W.house}/library`) || under(W.house, p) || under(p, W.rooms) && /^([^/]+(\/(tickets|journal|research)(\/.*)?)?)?$/.test(p.slice(W.rooms.length + 1));
export const spare = (W, p) => W.role === 'reviewer' && /\/code\/\.work\/[^/]+-check$/.test(p);
const TICKET_FILE = /\/tickets\/[^/]+\/(person-verdict\.md|verdict\.md|proof(\/.*)?|ticket\.md)$/;

// One call's judgement. Plainly sealed things are collected; anything unclear throws at once.
export function judge(W) {
  const asks = [];
  const ask = (reason, short) => { asks.push(new Stop('ask', reason, short)); };
  const J = { asks, ask };
  J.read = p => {
    if (KEYFILE.test(p)) return ask(`reading or using keys and passwords: ${p}`, 'reading keys or passwords');
    if (otherRoom(W, p)) return ask(`reading another room: ${p}`, 'reading another room');
    if ([...W.reading, ...W.tools].some(r => under(p, r)) || W.memory(p) || W.results(p)) return;
    ask(`reading outside the work folders: ${p}`, 'reading outside the work folders');
  };
  J.name = p => { if (KEYFILE.test(p)) ask(`looking at keys and passwords: ${p}`, 'looking at keys or passwords'); else if (otherRoom(W, p)) ask(`looking into another room: ${p}`, 'reading another room'); };
  // A search that starts above the rooms reads them all.
  J.reach = dir => { if (held(W) && under(W.rooms, dir)) ask(`this search would read other rooms: start it in your own (${W.rooms}/${held(W)})`, 'reading another room'); };
  // how: 'folder' for making one; 'edit' for Write/Edit of ticket.md, whose ticks are compared separately.
  J.write = (p, how) => {
    if (KEYFILE.test(p)) return ask(`changing keys and passwords: ${p}`, 'changing keys or passwords');
    if (under(p, W.rooms) && /^[^/]+\/journal(\/|$)/.test(p.slice(W.rooms.length + 1))) no('only the Journal script writes the Journal: use journal.mjs add', 'writing the Journal by hand');
    if (W.memory(p)) return;
    if (W.botDir && under(p, W.botDir)) { const f = p.slice(W.botDir.length + 1); if (/^(memory\.md|memory(\/.*)?)$/.test(f)) return; if (f === 'soul.md') no('SOUL.md is written by the setup, not by the bot. Put what you learned in MEMORY.md; tell the user if the page itself is wrong', 'changing its own SOUL.md'); return ask(`in its own folder a bot writes only MEMORY.md and memory/: ${p}`, "writing in the bot's own folder"); }
    const bare = p.replace(/\/\.claude\/worktrees\/[^/]+(?=\/|$)/g, '');
    if (/(^|\/)(\.claude|\.git|\.mcp\.json)(\/|$)/.test(bare) || !W.runner && /(^|\/)(\.husky|\.githooks)(\/|$)/.test(bare)) return ask(`changing settings, locks, hooks or Git's own files: ${p}`, 'changing settings, locks or Git files');
    // Claude reads this page in every session and helper that starts in the room.
    if (under(p, W.rooms) && /^[^/]+\/claude(\.local)?\.md$/.test(p.slice(W.rooms.length + 1))) return ask(`changing a room's standing instructions: ${p}`, 'changing standing instructions');
    const t = TICKET_FILE.exec(p);
    if (t?.[1] === 'person-verdict.md') { if (W.role !== 'advocate') return ask(`only the advocate writes that verdict: ${p}`, "writing the advocate's verdict"); }
    else if (t && how !== 'folder' && W.role !== 'reviewer') {
      if (t[1] !== 'ticket.md') no(`only the reviewer writes the verdict and the proof: ${p}. What somebody else saw or answered goes word for word into the message to the reviewer, who writes it down`, 'writing the verdict or proof');
      if (W.role === 'engineer') return ask('the maker changing the ticket and its checks', 'engineer changing ticket.md');
      if (how !== 'edit') return ask('change ticket.md with the Write or Edit tool, so the ticks can be checked', 'changing ticket.md by command');
    }
    if (!W.write.some(r => under(p, r)) || otherRoom(W, p)) ask(`writing outside the ticket's own work: ${p}`, "writing outside the ticket's own work");
    else if (notMine(W, p)) ask(`changing code outside your own ticket's copy (.work/${W.mine}): ${p}`, "writing outside the ticket's own copy");
  };
  // A copy, move, patch, checkout, extraction or pattern aimed at a folder.
  J.bulk = (dir, how = 'write') => {
    if (hasSettings(dir)) no(`a bulk change aimed at ${dir}, which holds settings`, 'bulk change near settings');
    J.write(dir, 'folder');
    if (how === 'write' && W.role !== 'reviewer' && under(dir, W.rooms) && /^[^/]+(\/tickets(\/[^/]+(\/proof(\/.*)?)?)?)?$/.test(dir.slice(W.rooms.length + 1))) no(`a bulk change could drop a verdict or proof into ${dir}`, 'bulk change in the records');
  };
  J.remove = p => {
    const before = asks.length; J.write(p, isDir(p) ? 'folder' : undefined); if (asks.length > before) return;
    if (spare(W, p)) return;
    const depth = under(p, W.rooms) ? p.slice(W.rooms.length + 1).split('/').length : 9;
    if (!isDir(p)) return;
    if (hasSettings(p)) no(`deleting a folder that holds settings: ${p}`, 'deleting near settings');
    if (records(W, p)) no(`records are never deleted by the folder: ${p}`, 'deleting records');
    if (W.write.includes(p) && p !== W.botDir || depth <= 2 || fs.existsSync(`${p}/.git`)) ask(`deleting a whole work folder: ${p}`, 'deleting a whole work folder');
  };
  J.removeMany = dir => {
    if (records(W, dir)) no(`records are never deleted by pattern: ${dir}`, 'deleting records by pattern');
    if (under(dir, W.rooms) && dir.slice(W.rooms.length + 1).split('/').length < 2) return ask(`deleting by pattern across rooms: ${dir}`, 'deleting by pattern across rooms');
    J.bulk(dir, 'delete');
  };
  return J;
}

// Would a search of this folder reach a key file? `reads` says which names the search would open.
export function keyFiles(base, reads) {
  if (!isDir(base)) return KEYFILE.test(base) ? base : null;
  const queue = [base];
  for (let seen = 0; queue.length && seen < 4000;) {
    const dir = queue.shift();
    for (const e of listDir(dir)) {
      seen++; const name = e.name.toLowerCase(), p = `${dir}/${name}`;
      if (e.isDirectory()) { if (!/^(node_modules|\.git|target|\.venv)$/.test(name)) queue.push(p); }
      else if (KEYFILE.test(p) && reads(name)) return p;
    }
  }
  return null;
}
// Names that ripgrep skips here because .gitignore says so. Only simple lines; a "!" line means trust none.
export function ignored(base) {
  const root = gitRoot(base); if (!root) return () => false;
  let lines = []; try { lines = fs.readFileSync(`${root}/.gitignore`, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && l[0] !== '#'); } catch { /* none */ }
  const tests = lines.some(l => l[0] === '!') ? [] : lines.map(l => l.replace(/^(\*\*\/|\/)/, '')).filter(l => !l.includes('/')).map(pattern);
  return n => tests.some(t => t(n));
}
// A file-name pattern such as *.{js,md} as a test on a name.
export function pattern(glob) {
  const g = glob.replace(/\\/g, '/').split('/').pop().toLowerCase();
  const re = g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\{([^}]*)\}/g, (m, x) => `(${x.replace(/,/g, '|')})`);
  try { const r = new RegExp(`^${re}$`); return n => r.test(n); } catch { return () => true; }
}
const search = (J, base, reads) => { if (!J.asks.length) J.reach(base); if (J.asks.length) return; const hit = keyFiles(base, reads); if (hit) J.ask(`this search would read a key file (${hit}): search a subfolder, or name the file types`, 'a search that reaches a key file'); };

// Text that looks like a path, wherever it stands: after any flag, or on its own.
function sweep(vals, J, here, at) {
  for (const raw of vals) {
    const v = /^--?[\w-]+=/.test(raw) ? raw.slice(raw.indexOf('=') + 1) : raw;
    if (!v || v.length > 300 || /[\n\r]|^\w+:\/\/|^(\/dev\/null|nul|-)$/i.test(v) || /^.{2,}:/.test(v)) continue;
    let is = /^([a-z]:[\\/]|\/[^/\s]*\/|\.{1,2}[\\/])/i.test(v) || !/\s/.test(v) && KEYFILE.test(`/${v.toLowerCase()}`);
    if (!is) { try { is = fs.statSync(path.resolve(here, v)).isFile(); } catch { /* not a file */ } }
    if (is) J.read(at(v));
  }
}

// ---------- commands ----------
const PS_ALIAS = { ls: 'get-childitem', dir: 'get-childitem', gci: 'get-childitem', cat: 'get-content', gc: 'get-content', type: 'get-content', rm: 'remove-item', del: 'remove-item', ri: 'remove-item', rd: 'remove-item', rmdir: 'remove-item', erase: 'remove-item',
  cp: 'copy-item', copy: 'copy-item', cpi: 'copy-item', mv: 'move-item', move: 'move-item', mi: 'move-item', cd: 'set-location', sl: 'set-location', chdir: 'set-location', echo: 'write-output', write: 'write-output', sls: 'select-string', ni: 'new-item', md: 'new-item', mkdir: 'new-item', ac: 'add-content',
  select: 'select-object', where: 'where-object', sort: 'sort-object', measure: 'measure-object', ft: 'format-table', fl: 'format-list', pwd: 'get-location', gl: 'get-location', sleep: 'start-sleep', gi: 'get-item', tee: 'tee-object' };
const PS_PLAIN = new Set('write-output write-host get-location start-sleep get-date select-object where-object sort-object measure-object format-table format-list out-string out-null out-host convertfrom-json convertto-json split-path join-path get-command'.split(' '));
// Per cmdlet: switches, and parameters that take a value, with what that value is.
const COMMON = { erroraction: 'text', ea: 'text', encoding: 'text' };
const PS = {
  'get-childitem': { sw: 'recurse force file directory name hidden', val: { path: 'name', literalpath: 'name', filter: 'text', include: 'text', exclude: 'text', depth: 'text' }, pos: ['name', 'text'] },
  'get-item': { sw: 'force', val: { path: 'name', literalpath: 'name' }, pos: ['name'] },
  'test-path': { sw: '', val: { path: 'name', literalpath: 'name', pathtype: 'text' }, pos: ['name'] },
  'resolve-path': { sw: 'relative', val: { path: 'name', literalpath: 'name' }, pos: ['name'] },
  'get-content': { sw: 'raw force', val: { path: 'read', literalpath: 'read', totalcount: 'text', tail: 'text', first: 'text', head: 'text' }, pos: ['read'], rest: 'read' },
  'select-string': { sw: 'simplematch casesensitive quiet list allmatches notmatch raw', val: { path: 'read', literalpath: 'read', pattern: 'pattern', context: 'text', include: 'text', exclude: 'text' }, pos: ['pattern', 'read'], rest: 'read' },
  'set-location': { sw: '', val: { path: 'cd', literalpath: 'cd' }, pos: ['cd'] },
  'remove-item': { sw: 'recurse force confirm', val: { path: 'remove', literalpath: 'remove' }, pos: ['remove'], rest: 'remove' },
  'new-item': { sw: 'force', val: { path: 'write', name: 'child', itemtype: 'kind', type: 'kind', value: 'text' }, pos: ['write'] },
  'set-content': { sw: 'force nonewline', val: { path: 'write', literalpath: 'write', value: 'text' }, pos: ['write', 'text'] },
  'add-content': { sw: 'force nonewline', val: { path: 'write', literalpath: 'write', value: 'text' }, pos: ['write', 'text'] },
  'out-file': { sw: 'append force nonewline noclobber', val: { filepath: 'write', literalpath: 'write', width: 'text' }, pos: ['write'] },
  'tee-object': { sw: 'append', val: { filepath: 'write', literalpath: 'write' }, pos: ['write'] },
  'copy-item': { sw: 'recurse force passthru', val: { path: 'from', literalpath: 'from', destination: 'to' }, pos: ['from', 'to'] },
  'move-item': { sw: 'force passthru', val: { path: 'from', literalpath: 'from', destination: 'to' }, pos: ['from', 'to'] },
};
const READERS = new Set('cat head tail wc sort uniq cut diff cmp file grep rg sed jq nl column sha256sum md5sum get-content select-string'.split(' '));
// Named so the refusal says why.
const PROGRAMS = new Set('node npm npx pnpm yarn bun uv python python3 py pip pip3 pytest gcc g++ clang make cmake cargo rustc go dotnet java javac tsc'.split(' '));
const SAFE_ENV = /^(NODE_ENV|CI|FORCE_COLOR|NO_COLOR|PYTHONIOENCODING|PYTHONUTF8)=/;
const GATE_SCRIPTS = ['final-check.mjs', 'journal.mjs', 'check-format.mjs', 'key-check.mjs', 'bin.mjs'];

const command = (text, shell, cwd, W) => W.runner ? runner(text, shell, cwd, W) : parsed(text, shell, cwd, W);

function parsed(text, shell, cwd, W) {
  const ps = shell === 'ps';
  const segs = read(text, ps);
  if (!segs.length) return [];
  const J = judge(W);
  const nameOf = seg => {
    const h = seg.words[0]; if (!h) return '';
    const v = h.list[0];
    if (h.glob || h.list.length > 1) huh('a program named by a pattern could be anything', 'program run by pattern');
    if (/[\\/]/.test(v)) no('a program run by its path could be anything under a known name', 'program run by path');
    let n = v.toLowerCase().replace(/\.(exe|cmd)$/, '');
    return ps ? PS_ALIAS[n] || n : n;
  };
  if (!ps) for (const s of segs) while (s.words[0] && /^\w+=/.test(s.words[0].list[0])) { const v = s.words[0].list[0]; if (!SAFE_ENV.test(v)) no('setting variables in front of a command changes what it does'); s.words.shift(); }
  const names = segs.map(nameOf);
  // In PowerShell, names listed by one command can be read by the next one in the pipeline.
  const pipedRead = ps && names.some(n => READERS.has(n));
  let here = cwd;
  segs.forEach((seg, i) => {
    const name = names[i];
    const at = (text, glob) => {
      const t = text.replace(/\\/g, '/');
      if (!glob && !(ps && /[*?[]/.test(t))) return locate(text, here, shell, W.temp);
      const cut = t.lastIndexOf('/'), dir = cut < 0 ? '.' : t.slice(0, cut + 1), leaf = t.slice(cut + 1);
      if (/[*?[]/.test(dir) || leaf[0] === '.' || !leaf) huh('a pattern may only be the last part of a path, and may not start with a dot');
      return `${locate(dir, here, shell, W.temp).replace(/\/$/, '')}/${leaf.toLowerCase()}`;
    };
    const wild = (word, v) => word.glob || (ps && /[*?[]/.test(v));
    const each = (word, fn) => word.list.forEach(v => {
      const p = at(v, word.glob);
      if (!wild(word, v)) return fn(p, v);
      if (fn === J.write) return J.bulk(p.slice(0, p.lastIndexOf('/')));
      fn(p, v); if (fn === J.read) hidden(p);
    });
    // A pattern reads whatever it matches. Unlike Bash, PowerShell's "*" also matches names like .env.
    const hidden = p => {
      const cut = p.lastIndexOf('/'), dir = p.slice(0, cut), re = new RegExp('^' + p.slice(cut + 1).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
      listDir(dir).map(e => e.name.toLowerCase()).filter(n => (ps || n[0] !== '.') && re.test(n) && KEYFILE.test(`${dir}/${n}`)).slice(0, 1).forEach(n => J.read(`${dir}/${n}`));
    };
    const removeWord = word => word.list.forEach(v => { const p = at(v, word.glob); if (wild(word, v)) J.removeMany(p.slice(0, p.lastIndexOf('/'))); else J.remove(p); });
    // Copy or move. A folder's contents, a pattern or a whole tree is a bulk write into the target.
    const transfer = (sources, target, move, whole) => {
      const to = at(target.list[0], target.glob);
      for (const s of sources) {
        if (move) removeWord(s); else each(s, J.read);
        for (const v of s.list) {
          const p = at(v, s.glob), spread = wild(s, v) || /([\\/]\.?)$/.test(v);
          if (spread || whole || isDir(p)) {
            const from = wild(s, v) ? p.slice(0, p.lastIndexOf('/')) : p;
            if (isDir(from) && hasSettings(from)) no(`the copy would carry settings from ${from}`, 'copying settings');
            J.bulk(to);
            if (!spread) J.write(isDir(to) ? `${to}/${p.split('/').pop()}` : to, isDir(p) ? 'folder' : undefined);
          } else J.write(isDir(to) ? `${to}/${p.split('/').pop()}` : to);
        }
      }
    };
    for (const r of seg.redirs) {
      const v = r.word.list[0]; if (v === '/dev/null' || (ps && /^(\$null|nul)$/i.test(v))) continue;
      each(r.word, r.op === '<' ? J.read : p => J.write(p));
    }
    if (!name) return;
    const args = seg.words.slice(1);
    const vals = args.flatMap(a => a.list);
    const isFlag = a => a.list[0].startsWith('-') && !(ps && a.startQuoted);
    const operands = () => { let end = false; return args.filter(a => { if (!end && a.list[0] === '--') { end = true; return false; } return end || !isFlag(a); }); };
    const flags = vals.filter(v => v.startsWith('-'));

    if (name === 'cd' || name === 'set-location') {
      const t = operands(); const extra = flags.filter(f => !/^-(path|literalpath)$/i.test(f));
      if (t.length !== 1 || t[0].glob || t[0].list.length > 1 || extra.length || t[0].list[0] === '-') huh('cd needs exactly one plain folder');
      if (![null, ';'].includes(seg.before) || ![null, ';', '&&'].includes(seg.after)) huh('cd in a pipe or after a condition leaves the folder unknown');
      const to = at(t[0].list[0]); if (!isDir(to)) huh('cd to a folder that is not there'); here = to; return;
    }
    const piped = seg.before === '|';
    if (vals.length === 1 && (vals[0] === '--version' || /^-[vV]$/.test(vals[0]) && /^(node|npm|python3?|py|pip3?|git|gh|orca|claude|gcc|cargo|rustc)$/.test(name))) return;
    if (name === 'git') return git(args, { J, W, at, here });
    if (name === 'gh') { sweep(vals, J, here, at); return gh(vals, J); }
    if (name === 'orca') { sweep(vals, J, here, at); return orca(vals, { J, at }); }
    if (name === 'curl') return curl(vals);
    if (name === 'command' && vals[0] === '-v') return;
    if (name === 'node' && vals[0] && !vals[0].startsWith('-') && script(vals, { J, W, at, here })) return;
    if (name === 'find') return find(args, { J, at, each, isFlag });
    if (ps) {
      if (PS_PLAIN.has(name)) return;
      if (PS[name]) return cmdlet(name, PS[name], seg, { J, W, each, removeWord, transfer, at, here, piped, pipedRead, isFlag });
    }
    if (PROGRAMS.has(name)) no(`${name} can do almost anything, so only the ${W.cfg.runners.join(' and ')} may run it`, `${name} by the wrong role`);
    if (ps) no(`"${name}" is not on the list of known commands`, `unknown command ${name}`);
    const ops = operands();
    const flagsOk = re => flags.forEach(f => { if (f !== '--' && !re.test(f)) no(`${name} ${f.slice(0, 20)} is not on the list`, `${name} option`); });
    switch (name) {
      case 'echo': case 'printf': case 'pwd': case 'true': case 'false': case 'sleep': case 'tr': if (flags.includes('-v') && name === 'printf') no('printf -v sets variables'); return;
      case 'date': if (flags.some(f => /^-s|^--s/.test(f))) no('setting the clock'); return;
      case 'type': case 'tree': case 'ls': case 'dir': case 'stat': case 'du': case 'df': case 'which': case 'where': case 'basename': case 'dirname': case 'realpath': case 'test': case '[':
        return ops.forEach(o => { if (o.list[0] !== ']' && !/^(-|=|!=|!)$/.test(o.list[0])) each(o, J.name); });
      case 'jq': return ops.slice(1).forEach(o => each(o, J.read));
      case 'nl': case 'column': case 'sha256sum': case 'md5sum':
      case 'cat': case 'head': case 'tail': case 'wc': case 'cut': case 'diff': case 'cmp': case 'file': case 'sort': case 'uniq': {
        if (name === 'sort' && flags.some(f => /^-[a-z]*o|^--(o|compress|files0)/i.test(f))) no('sort may not write files or run programs');
        if (name === 'uniq' && ops.length > 1) no('a second name makes uniq write a file');
        if (name === 'file' && flags.some(f => /C/.test(f))) no('file -C writes files');
        ops.forEach(o => each(o, J.read)); if (!ops.length && !piped) J.read(here); return;
      }
      case 'grep': case 'rg': {
        if (flags.some(f => /^--(pre|hostname-bin)/.test(f))) no('this option runs another program', 'search that runs a program');
        let given = false, recursive = name === 'rg', hiddenToo = name === 'grep'; const files = [], skip = [], only = [];
        for (let k = 0; k < args.length; k++) {
          const v = args[k].list[0];
          const long = /^--(regexp|file|exclude|include|glob)(?:=(.*))?$/.exec(v);
          if (long) {
            const value = long[2] ?? args[++k]?.list[0] ?? '';
            if (long[1] === 'regexp') given = true; else if (long[1] === 'file') { given = true; J.read(at(value)); }
            else if (long[1] === 'exclude') skip.push(value); else if (long[1] === 'include') only.push(value); else (value[0] === '!' ? skip : only).push(value.replace(/^!/, ''));
            continue;
          }
          if (v.startsWith('--')) { if (v === '--recursive') recursive = true; if (/^--(hidden|no-ignore|unrestricted)/.test(v)) hiddenToo = true; continue; }
          if (v.startsWith('-') && v.length > 1) {
            if (name === 'grep' && /[rR]/.test(v)) recursive = true;
            if (name === 'rg' && /[u.]/.test(v)) hiddenToo = true;
            if (v.endsWith('e')) { given = true; k++; } else if (v.endsWith('f')) { given = true; if (args[++k]) each(args[k], J.read); }
            else if (name === 'rg' && v.endsWith('g')) { const g = args[++k]?.list[0] ?? ''; (g[0] === '!' ? skip : only).push(g.replace(/^!/, '')); }
            else if (/[ABCm]$/.test(v) || name === 'rg' && v.endsWith('t')) k++;
            continue;
          }
          if (!given) { given = true; continue; }
          files.push(args[k]);
        }
        files.forEach(f => each(f, J.read));
        if (!files.length && !piped && recursive) J.read(here);
        if (recursive && (files.length || !piped)) {
          const out = skip.map(pattern), inc = only.map(pattern), git = name === 'rg' && !inc.length && !flags.some(f => /^(-[a-z]*u|--no-ignore|--unrestricted)/.test(f)) ? ignored(here) : () => false;
          const reads = n => (hiddenToo || n[0] !== '.') && !git(n) && !out.some(t => t(n)) && (!inc.length || inc.some(t => t(n)));
          for (const base of files.length ? files.flatMap(f => f.glob ? [] : f.list.map(v => at(v))) : [here]) if (isDir(base)) search(J, base, reads);
        }
        return;
      }
      case 'sed': {
        // As a filter in a pipe, one substitution or line selection.
        if (piped && ops.length === 1 && /^(s([\/|#,])(\\.|(?!\2)[^\\])*\2(\\.|(?!\2)[^\\])*\2[gip0-9]*|\d*(,(\d+|\$))?[pd])$/.test(ops[0].list[0]) && flags.every(f => /^-[nEr]+$/.test(f))) return;
        const [n, code, ...files] = args;
        if (!n || n.list[0] !== '-n' || !code || !/^\d*(,(\d+|\$))?p$/.test(code.list[0]) || files.some(isFlag)) no("sed is only for showing lines: sed -n '1,20p' file (use the Edit tool to change files)", 'sed');
        return files.forEach(f => each(f, J.read));
      }
      case 'mkdir': flagsOk(/^-[pv]+$/); return ops.forEach(o => each(o, p => J.write(p, 'folder')));
      case 'touch': flagsOk(/^-[acm]+$/); return ops.forEach(o => each(o, p => J.write(p)));
      case 'tee': flagsOk(/^(-a|--append)$/); return ops.forEach(o => each(o, p => J.write(p)));
      case 'rm': case 'rmdir': flagsOk(/^(-[rRfivdI]+|--recursive|--force|--verbose|--dir)$/); if (!ops.length) no('rm with no target'); return ops.forEach(removeWord);
      case 'cp': case 'mv': {
        flagsOk(name === 'cp' ? /^(-[rRfavpniu]+|--recursive|--force|--verbose)$/ : /^-[fniv]+$/);
        if (ops.length < 2) no(`${name} needs a source and a target`);
        return transfer(ops.slice(0, -1), ops.at(-1), name === 'mv', name === 'cp' && flags.some(f => /^(-[a-z]*[rRa]|--recursive)/.test(f)));
      }
      default: no(`"${name}" is not on the list of known commands`, `unknown command ${name}`);
    }
  });
  if (J.asks.length > 1) no(`a yes covers one action on one target, and this has several. Send one at a time: ${J.asks[0].message}`, `several sealed actions at once: ${J.asks[0].short}`);
  return J.asks;
}

function cmdlet(name, spec, seg, { J, W, each, removeWord, transfer, at, here, piped, pipedRead, isFlag }) {
  const sw = spec.sw.split(' ').filter(Boolean), val = { ...spec.val, ...COMMON };
  const got = []; let posAt = 0;
  const args = seg.words.slice(1);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (isFlag(a)) {
      const m = /^-([a-z0-9]+)(?::([\s\S]*))?$/i.exec(a.list[0]); if (!m) huh(`${name}: a parameter the lock cannot read`);
      const all = [...sw, ...Object.keys(val)], p = m[1].toLowerCase();
      const hits = all.includes(p) ? [p] : all.filter(x => x.startsWith(p));
      if (hits.length !== 1) huh(`${name} -${p.slice(0, 20)} is not on the list: write the full parameter name`, `${name} option`);
      if (sw.includes(hits[0])) continue;
      const value = m[2] ? { ...a, list: [m[2], ...a.list.slice(1)] } : args[++i];
      if (!value) huh(`${name}: a parameter with no value`);
      got.push([val[hits[0]], value]);
    } else {
      const named = spec.val.pattern && got.some(g => g[0] === 'pattern') && spec.pos[posAt] === 'pattern'; if (named) posAt++;
      const kind = spec.pos[posAt] || spec.rest; if (!kind) huh(`${name}: too many values`); posAt++;
      got.push([kind, a]);
    }
  }
  const all = k => got.filter(g => g[0] === k).map(g => g[1]);
  for (const k of all('name')) each(k, pipedRead ? J.read : J.name);
  const flagged = w => seg.words.slice(1).some(a => isFlag(a) && w.test(a.list[0]));
  // A search of a whole tree also reads what is in it.
  if (name === 'get-childitem' && pipedRead && flagged(/^-r/i)) { const inc = all('text').flatMap(a => a.list).map(pattern); for (const v of all('name').flatMap(a => a.list).concat(all('name').length ? [] : ['.'])) { if (!/[*?[]/.test(v)) search(J, at(v), n => !inc.length || inc.some(t => t(n))); } }
  for (const k of all('read')) each(k, J.read);
  if (name === 'get-childitem' && pipedRead && !all('name').length) J.read(here);
  if (name === 'select-string' && !piped && !all('read').length) no('Select-String needs a file or a pipe');
  if (name === 'remove-item') { if (!all('remove').length) no('Remove-Item needs its target written out, not piped in', 'delete with an unknown target'); all('remove').forEach(removeWord); }
  if (all('kind').some(k => !/^(file|directory)$/i.test(k.list.join(',')))) no('New-Item may make files and folders, not links', 'making a link');
  if (['set-content', 'add-content', 'out-file', 'tee-object', 'new-item'].includes(name)) {
    const targets = all('write'), child = all('child')[0];
    if (!targets.length && !child) no(`${name} needs its target written out`);
    const folder = all('kind').some(k => /^directory$/i.test(k.list[0]));
    for (const t of targets.length ? targets : [{ list: ['.'] }]) each(child ? { ...t, list: t.list.map(v => `${v}/${child.list[0]}`) } : t, p => J.write(p, folder ? 'folder' : undefined));
  }
  if (name === 'copy-item' || name === 'move-item') {
    const from = all('from'), to = all('to');
    if (piped || !from.length || to.length !== 1 || to[0].list.length > 1) no(`${name} needs both source and destination written out`);
    transfer(from, to[0], name === 'move-item', flagged(/^-r/i));
  }
}

export function git(args, { J, W, at, here }) {
  const v = args.flatMap(a => a.list);
  let i = 0, dir = here;
  for (; v[i]?.startsWith('-'); i++) {
    if (v[i] === '--no-pager' || v[i] === '--version') continue;
    if (v[i] === '-C' && v[i + 1]) { dir = at(v[++i]); continue; }
    if (v[i] === '-c' && W.runner && v[i + 1] && !/alias|hookspath|sshcommand|pager|fsmonitor|credential|^url|remote|editor|external|command|filter|protocol|include|askpass|gpg/i.test(v[i + 1].split('=')[0])) { i++; continue; }
    no(`git ${v[i].slice(0, 20)} before the subcommand changes what git runs`, 'git global option');
  }
  const sub = v[i] || 'version', rest = v.slice(i + 1);
  const end = rest.indexOf('--'); const opts = (end < 0 ? rest : rest.slice(0, end)).filter(a => a.startsWith('-'));
  // Git accepts shortened long options, so "--amen" counts as "--amend".
  const long = (...full) => opts.some(o => o.startsWith('--') && o.length > 3 && full.some(f => f.startsWith(o.split('=')[0])));
  // In "git commit -mfix" the letters after -m are the message, not options.
  const short = letters => opts.some(o => !o.startsWith('--') && new RegExp(`[${letters}]`).test(sub === 'commit' ? o.slice(1).split(/[mFcCt]./)[0] : o.slice(1)));
  if (opts.some(o => o !== '--text') && opts.filter(o => o !== '--text').some(o => o.startsWith('--') && o.length > 3 && ['--upload-pack', '--receive-pack', '--exec', '--open-files-in-pager', '--output', '--ext-diff', '--textconv', '--web', '--help', '--template', '--separate-git-dir', '--unsafe-paths'].some(f => f.startsWith(o.split('=')[0])))) no('this git option runs a program or writes a file', 'git option');
  const sealed = why => J.ask(`git ${sub}: ${why}`, `git ${sub}`);
  const operands = rest.filter(a => !a.startsWith('-'));
  if ('status log diff show blame rev-parse ls-files ls-tree grep shortlog describe merge-base cat-file version'.split(' ').includes(sub)) {
    J.read(dir);
    sweep(rest, J, dir, p => locate(p, dir, 'ps', W.temp));
    if (sub === 'grep' && opts.some(o => /^-[a-zA-Z]*O/.test(o))) no('git grep -O runs a program', 'git option');
    if (long('--no-index')) sealed('reads files outside the repository');
    if (operands.some(a => KEYFILE.test(a.replace(/\\/g, '/').toLowerCase().replace(/^[^:]{2,}:/, '')))) sealed('shows a key or password file');
    return;
  }
  // What changes a whole working tree is a bulk change.
  const root = gitRoot(dir) || dir;
  if (sub === 'commit') rest.forEach((a, k) => { const m = /^(?:-[a-z]*[Ft]|--(?:file|template)=?)(.*)$/.exec(a); if (m) { const file = m[1] || rest[k + 1]; if (file && file !== '-') J.read(at(file)); } });
  if (sub === 'push' || sub === 'subtree' && rest.includes('push')) return sealed('sends work out, which publishes it');
  // Only a runner may throw away what is in an engineer's copy.
  const discards = sub === 'restore' || sub === 'clean' || sub === 'reset' && long('--hard') || sub === 'stash' && ['drop', 'clear'].includes(rest[0]) || sub === 'checkout' && (rest.includes('--') || operands.includes('.'));
  if (!W.runner && discards && (/\/code\/\.work\//.test(`${dir}/`) || operands.some(a => /(^|[\\/])\.work[\\/]/.test(a)))) return sealed("throws away work in an engineer's copy");
  if (sub === 'rebase' || sub === 'filter-branch' || sub === 'filter-repo' || sub === 'update-ref') return sealed('rewrites history');
  if (sub === 'config') return rest.some(a => /^(--get|--get-all|--get-regexp|--list|-l)$/.test(a)) || operands.length === 1 && !opts.some(o => /unset|remove|add|replace|edit/.test(o)) && rest.length === 1 ? J.read(dir) : sealed('changes how Git behaves');
  if (sub === 'remote') return operands.length && !['show', 'get-url'].includes(operands[0]) ? sealed('changes where work is sent') : J.read(dir);
  if (sub === 'reflog') return operands.length && operands[0] !== 'show' ? sealed('erases history') : J.read(dir);
  if (sub === 'gc' || sub === 'prune') return sealed('erases history');
  switch (sub) {
    case 'add': break;
    case 'revert': case 'cherry-pick': J.bulk(root); break;
    case 'apply': case 'am':
      J.bulk(root); J.bulk(dir);
      // A patch can create settings or a verdict.
      for (const a of operands) { const file = at(a); J.read(file); let t = ''; try { t = fs.readFileSync(file, 'utf8'); } catch { /* not a file */ } if (/^(\+\+\+|rename to|copy to) .*(\.claude\/|\.mcp\.json|verdict\.md|proof\/)/m.test(t)) no('the patch writes settings, a verdict or proof', 'patch writing protected files'); }
      break;
    case 'commit': if (long('--amend', '--no-verify') || short('n')) sealed('rewrites a commit or skips the key check'); break;
    // A runner may throw away work in its own copy.
    case 'checkout': case 'switch': case 'restore': J.bulk(root); if (!W.runner && (long('--force', '--discard-changes') || short('fBC'))) sealed('throws work away'); break;
    case 'stash': if (!['list', 'show'].includes(rest[0])) J.bulk(root); if (!W.runner && ['drop', 'clear'].includes(rest[0])) sealed('throws saved work away'); break;
    case 'clean': J.bulk(root); if (!W.runner) sealed('deletes files Git does not track'); break;
    case 'branch': case 'tag': if (long('--delete', '--force', '--move', '--copy') || short('dDfmMcC')) sealed('deletes or moves a branch or tag'); break;
    case 'merge': J.bulk(root); if (long('--no-verify')) sealed('skips the checks'); break;
    case 'fetch': case 'pull': {
      // Only from a remote the repository already has.
      const from = operands[0];
      if (from) { let config = ''; try { let g = `${root}/.git`; if (!isDir(g)) { g = path.resolve(root, fs.readFileSync(g, 'utf8').replace(/^gitdir:\s*/, '').trim()); g = path.resolve(g, fs.readFileSync(`${g}/commondir`, 'utf8').trim()); } config = fs.readFileSync(`${g}/config`, 'utf8'); } catch { /* no repository */ }
        if (!config.split(/\r?\n/).some(l => l.trim() === `[remote "${from}"]`)) no(`git ${sub} only from a remote this repository already has`, `git ${sub} from an unknown place`); }
      if (sub === 'pull') J.bulk(root);
      if (long('--force') || short('f') || operands.some(a => a.startsWith('+')) || sub === 'pull' && (long('--rebase', '--no-verify') || short('r'))) sealed('overwrites branches or history');
      break;
    }
    case 'reset': J.bulk(root); if (!W.runner && (opts.length || (operands.length && !['HEAD', '--'].includes(rest[0])))) sealed('can throw away work or history'); break;
    case 'clone': if (!W.cfg.runners.includes(W.role)) sealed('brings in outside code'); break;
    case 'init': J.bulk(operands[0] ? at(operands[0]) : dir); break;
    case 'worktree':
      if (rest[0] === 'list') return J.read(dir);
      if (rest[0] === 'prune') break;
      if (rest[0] === 'remove') { const t = operands.slice(1).map(at); if (t.length !== 1 || !spare(W, t[0])) sealed('removes a working copy'); break; }
      if (rest[0] !== 'add') { sealed('removes or moves a working copy'); break; }
      { const t = rest.slice(1); for (let k = 0; k < t.length; k++) { if (/^-[bB]$|^--reason$/.test(t[k])) { k++; continue; } if (!t[k].startsWith('-')) { J.write(at(t[k])); break; } } if (long('--force') || short('fB')) sealed('overwrites a branch or copy'); }
      break;
    case 'rm': if (!long('--cached')) operands.forEach(a => J.remove(at(a))); break;
    case 'mv': operands.forEach((a, k) => k < operands.length - 1 ? J.remove(at(a)) : J.write(at(a))); break;
    default: if (!W.runner) no(`git ${sub.slice(0, 30)} is not on the list`, 'unknown git command');
  }
  J.write(dir, 'folder');
}

export function gh(v, J) {
  if (v.includes('--help')) return;
  const [group, sub] = v;
  const reads = (['issue', 'pr'].includes(group) && ['view', 'list', 'status', 'diff', 'checks'].includes(sub)) || (group === 'repo' && sub === 'view') || (group === 'auth' && sub === 'status') || group === 'search';
  if (reads && !v.some(a => /^(-w|--web|-t|--show-token)/.test(a))) return;
  const name = `gh ${[group, sub].filter(x => /^[a-z-]{1,20}$/.test(x || '')).join(' ')}`;
  J.ask(`${name}: publishes, sends or uses the GitHub sign-in`, name);
}

const ORCA_OK = new Set(['status', 'agent-context', 'search', 'bot list', 'bot chats', 'bot asks', 'bot reply', 'bot post', 'bot connectors', 'account list', 'repo list', 'repo show', 'worktree list', 'worktree show', 'worktree current', 'worktree ps', 'worktree set',
  'automations list', 'automations show', 'automations runs', 'automations trigger-options', 'terminal list', 'terminal read', 'terminal wait', 'skills list', 'skills get', 'skills installed',
  ...'add set comment done cancel link reassign list show'.split(' ').map(x => `bot item ${x}`),
  ...'reply send check inbox ask task-create task-list task-update run-create run-use run-current run-list run-show worker-show worker-read worker-list gate-create gate-list dispatch-show brief request-show'.split(' ').map(x => `orchestration ${x}`),
  ...'list show read wait models installed'.split(' ').map(x => `agent ${x}`)]);
const ORCA_GROUPS = /^(open|serve|account|agent|artifacts|automations|bot|calendar|contacts|docs|drive|environment|gmail|google|host|lark|linear|mcp|orchestration|plugin|project|reference|repo|sheets|skills|slack|telegram|terminal|vm|workspace|worktree)$/;
export function orca(v, { J, at }) {
  const firstFlag = v.findIndex(a => a.startsWith('-'));
  const words = firstFlag < 0 ? v : v.slice(0, firstFlag);
  if (v.at(-1) === '--help' && firstFlag === v.length - 1) return;
  const name = [words.slice(0, 3), words.slice(0, 2), words.slice(0, 1)].map(w => w.join(' ')).find(n => ORCA_OK.has(n));
  const shown = `orca ${words.slice(0, 3).filter(x => /^[a-z-]{1,20}$/.test(x)).join(' ')}`;
  // These could answer the lock's own prompt, or run things where no lock is.
  if (/^(terminal (?!list|read|wait)|computer|emulator|orchestration gate-resolve|auth|cookie)/.test(words.join(' ') + ' ')) no(`${shown} could answer a prompt or act outside the lock`, shown);
  if (!words.length) no('write orca <command> first, then its options');
  // Only a card: nothing exists until the user presses Create.
  if (words.join(' ') === 'bot create' && v.includes('--offer') && !v.some(a => /^--(on|environment|pairing-code|worktree)/.test(a))) return;
  if (!name && !ORCA_GROUPS.test(words[0])) no(`${shown} is not a command the lock knows`, shown);
  if (!name) return J.ask(`${shown}: publishes, deletes, sends or changes settings`, shown);
  if (v.some(a => /^--(pairing-code|environment|on|on-client)(=|$)/.test(a))) return J.ask(`${shown} on another computer`, `${shown} on another computer`);
  v.forEach((a, i) => {
    const m = /^--(body-file|text-file|note-file|card-file|report-path|prompt-file|file)(?:=(.*))?$/.exec(a);
    if (m) { const f = m[2] ?? v[i + 1]; if (f && f !== '-') J.read(at(f)); }
    const to = /^--to(?:=(.*))?$/.exec(a);
    if (to && name === 'orchestration send' && !/^(bot|run|dispatch):/.test(to[1] ?? v[i + 1] ?? '')) J.ask('orca orchestration send to a terminal, which may have no lock', 'orca send to a terminal');
  });
}

// The Recycle Bin: one named thing outside the house, always with a yes, and never a place that Windows, a program or the person's whole folder lives in.
function toBin(v, { J, W, at }) {
  if (v.length !== 2 || /[*?]/.test(v[1])) no('the Recycle Bin takes one full path at a time, without patterns');
  const p = at(v[1]), short = 'putting something in the Recycle Bin';
  if (under(p, W.house)) no('inside the house, files are removed one at a time with rm, and records stay', short);
  const inHome = under(p, W.home) ? p.slice(W.home.length + 1).split('/') : null;
  const wide = under(W.house, p) || under(W.home, p) || p.split('/').filter(Boolean).length < 2 || /^[a-z]:\/(windows|program files( \(x86\))?|programdata|\$recycle\.bin|system volume information|recovery|users\/[^/]+$)(\/|$)/i.test(p);
  const lived = inHome && (/^(\.|appdata$|ntuser)/i.test(inHome[0]) || inHome.length === 1 && /^(desktop|documents|downloads|pictures|music|videos|onedrive.*|orca|favorites|links|contacts|searches|saved games)$/i.test(inHome[0]));
  if (wide || lived) no(`this place is too wide or belongs to Windows or a program: ${p}`, short);
  if (KEYFILE.test(p)) no(`keys and passwords are the user's own to remove: ${p}`, short);
  let what = ''; try { what = ` (${words(measure(p, 20_000))}${fs.existsSync(`${p}/.git`) ? ', a code project with its history' : ''})`; } catch { no(`there is nothing at ${p}`, short); }
  J.ask(`putting this in the Recycle Bin, where it can be restored from: ${p}${what}`, short);
}

// The gates' own scripts and the role scripts in lock.json. True if this was one of them.
export function script(v, { J, W, at, here }) {
  const file = at(v[0]);
  const gate = GATE_SCRIPTS.map(f => `${W.house}/gates/${f}`), mine = (W.cfg.roleScripts?.[W.role] || []).map(s => at(s.replace('$house', () => W.ctx.house)));
  if (file === `${W.house}/gates/install.mjs`) no('only the user or the coordinator runs the installer', 'running the installer');
  if (file === `${W.house}/gates/seal.mjs`) { if (v.length !== 2 || v[1] !== 'status') no('only the user or the coordinator seals and unseals', 'running the seal'); return true; }
  if (![...gate, ...mine].includes(file)) return false;
  if (file === `${W.house}/gates/journal.mjs`) return true;
  if (file === `${W.house}/gates/bin.mjs`) { toBin(v, { J, W, at }); return true; }
  const look = /\/crew\/(look|film)\.mjs$/.test(file), args = v.slice(1).filter(a => !a.startsWith('-') && !(look && /^(at|tap|type|hover|key|scroll|drag|wait|frames|close)=/.test(a)));
  if (file.endsWith('/running/bot.mjs') && args.includes('allow')) J.ask('letting a file that looked like it holds a key into the backup', 'allow a held-back file');
  const web = args.filter(a => /^https?:\/\//i.test(a));
  if (web.some(u => SHAPES.some(([, re]) => re.test(u)))) no('the address looks like it carries a key', 'key in a web address');
  if (look && web.some(u => !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(u))) no('only pages on this computer can be looked at', 'look at an outside page');
  sweep(args.filter(a => !web.includes(a)), J, here, at);
  // Where the scripts write.
  if (look && args[1]) J.write(at(args[1]));
  if (file.endsWith('/crew/workspace.mjs') && args[0]) J.read(at(args[0]));
  return true;
}

function find(args, { J, at, each, isFlag }) {
  if (args.some(a => a.list.some(v => /^-(delete|exec|execdir|ok|okdir|fls|fprint0?|fprintf)$/.test(v)))) no('find may only list: no -delete, -exec or -fprint', 'find that changes things');
  const first = args.findIndex(isFlag); (first < 0 ? args : args.slice(0, first)).forEach(a => each(a, J.name));
}

// Only for a server on this computer, and only to read it: the web is read with WebFetch.
function curl(v) {
  for (let i = 0; i < v.length; i++) {
    const a = v[i];
    if (/^-[sSivfI]+$/.test(a)) continue;
    if (a === '-H') { if ((v[++i] || '@').startsWith('@')) no('curl may not send files'); continue; }
    if (/^(-d|--data.*|--json|-F|--form.*|-T|--upload-file.*|-X.*|--request)$/.test(a)) no('only the engineer, the reviewer and the advocate may send data to a local server', 'posting to localhost');
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?([/?][^@]*)?$/i.test(a)) no('curl is only for a server on this computer: use WebFetch to read the web', 'curl');
  }
}

// The ticked lines of a ticket, however they are written.
const ticks = t => (t.match(/^[ \t]*(?:[-*+]|\d+[.)])?[ \t]*\[[ \t]*[xX][ \t]*\].*$/gm) || []).map(l => l.trimEnd());
function ticketEdit(W, J, tool, i, p) {
  if (W.role === 'reviewer' || !/\/tickets\/[^/]+\/ticket\.md$/.test(p)) return;
  let old = ''; try { old = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); } catch { /* a new ticket */ }
  const s = x => String(x ?? '').replace(/\r\n/g, '\n');
  const next = tool === 'Write' ? s(i.content) : i.replace_all ? old.split(s(i.old_string)).join(s(i.new_string)) : old.replace(s(i.old_string), () => s(i.new_string));
  const had = ticks(old);
  if (ticks(next).some(l => { const k = had.indexOf(l); if (k < 0) return true; had.splice(k, 1); return false; })) J.ask('only the reviewer ticks a check or changes a ticked one', 'ticking a check');
}

// SendMessage may go to the main chat or to a helper of this session, never to another session or machine.
function localAgent(to, transcript) {
  if (to === 'main' || /^(agent-)?a[0-9a-f]{16}$/.test(to)) return true;
  if (typeof to !== 'string' || !/^[\w .-]+$/.test(to) || !transcript) return false;
  const dir = path.join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  return listDir(dir).some(e => { try { return e.name.endsWith('.meta.json') && JSON.parse(fs.readFileSync(path.join(dir, e.name), 'utf8')).name === to; } catch { return false; } });
}

// ---------- every tool ----------
const PLAIN_TOOLS = new Set('TodoWrite TaskCreate TaskGet TaskList TaskOutput TaskStop TaskUpdate ToolSearch Skill WebSearch AskUserQuestion EnterPlanMode ExitPlanMode SubagentHandback StructuredOutput ListMcpResourcesTool SendUserFile PushNotification LSP ListAgents ListSkills SearchSkills ReportFindings ScheduleWakeup CronCreate CronList CronDelete ReadNotifications WaitForMcpServers ListConnectors'.split(' '));

export function decide(input, ctx) {
  try {
    const tool = input?.tool_name, i = input?.tool_input || {};
    if (typeof tool !== 'string' || typeof input.cwd !== 'string') no('the lock could not read the call');
    const W = world(input, ctx);
    const J = judge(W);
    const cwd = locate(input.cwd, ctx.temp, 'ps', ctx.temp);
    const file = p => locate(p, cwd, 'ps', ctx.temp);
    const str = p => { if (typeof p !== 'string' || !p) no(`${tool}: nothing to check`); return p; };
    let asks = J.asks;
    if (tool === 'Bash' || tool === 'PowerShell') asks = command(str(i.command), tool === 'Bash' ? 'bash' : 'ps', cwd, W);
    else if (tool === 'Monitor') { if (i.command) asks = command(str(i.command), 'bash', cwd, W); else J.ask('Monitor opens a connection', 'Monitor connection'); }
    else if (tool === 'Read') J.read(file(str(i.file_path)));
    else if (tool === 'Write' || tool === 'Edit' || tool === 'NotebookEdit') { const p = file(str(i.file_path || i.notebook_path)); J.write(p, tool === 'NotebookEdit' ? undefined : 'edit'); ticketEdit(W, J, tool, i, p); }
    else if (tool === 'Grep' || tool === 'Glob') {
      let base = i.path ? file(i.path) : cwd;
      if (tool === 'Glob') { const fixed = str(i.pattern).split(/[*?[{]/)[0]; const dir = fixed.slice(0, Math.max(fixed.lastIndexOf('/'), fixed.lastIndexOf('\\')) + 1); if (/\.\./.test(i.pattern)) no('".." in a search pattern'); if (dir) base = locate(dir, base, 'ps', ctx.temp); }
      J.read(base); if (!J.asks.length) J.reach(base);
      // ripgrep also opens dot files; a glob or a file type narrows what it reads.
      if (tool === 'Grep' && !i.type) { const skipped = ignored(base); search(J, base, i.glob ? pattern(i.glob) : n => !skipped(n)); }
    } else if (tool === 'SendMessage') { if (!localAgent(i.to, input.transcript_path)) no('messages go only to the main chat or a helper of this session: use the helper\'s agent ID', 'message to another session'); }
    else if (tool === 'WebFetch') {
      if (!/^https?:\/\//i.test(str(i.url))) no('only web addresses may be fetched');
      if (SHAPES.some(([, re]) => re.test(i.url)) || /:\/\/[^/@\s]+:[^/@\s]+@/.test(i.url)) no('the address looks like it carries a key', 'key in a web address');
    } else if (tool === 'Agent') { if (i.isolation === 'remote') J.ask('a helper running in the cloud', 'cloud helper'); }
    else if (tool === 'EnterWorktree') { if (i.path) J.write(file(i.path)); }
    else if (tool === 'ExitWorktree') { if (i.action === 'remove' && i.discard_changes) J.ask('throwing away a working copy with changes', 'discarding a worktree'); }
    else if (!PLAIN_TOOLS.has(tool) && !(W.cfg.mcpAllow || []).includes(tool)) J.ask(`the tool ${tool.slice(0, 60)} can act outside this computer or is new to the lock`, `tool ${tool.replace(/[^\w-]/g, '').slice(0, 60)}`);
    return asks.length ? { verdict: 'ask', reason: asks[0].message, short: asks[0].short } : { verdict: 'allow' };
  } catch (e) {
    if (e instanceof Stop) return { verdict: 'no', reason: e.message, short: e.short, unclear: e.unclear };
    return { verdict: 'no', reason: `the lock failed (${e.code || e.name})`, short: 'the lock failed' };
  }
}

async function record(input, ctx, r) {
  try {
    const { add } = await import('./journal.mjs');
    const at = String(input.cwd || '').replace(/\\/g, '/').toLowerCase(), project = String(ctx.project || '').replace(/\\/g, '/');
    const m = /\/rooms\/([a-z0-9-]+)(?:\/tickets\/([a-z0-9-]+-\d+))?/.exec(at), bot = /\/(?:\.orca\/bots|rooms|staff)\/([a-z0-9-]+)/i.exec(project)?.[1].toLowerCase();
    const e = { room: m?.[1] || bot || 'unknown', ticket: m?.[2] || '-', who: String(input.agent_type || bot || 'main').replace(/[^\w .-]/g, '').slice(0, 40) || 'main', event: 'sealed' };
    const verb = r.verdict === 'ask' ? 'Asked the user' : 'Refused';
    try { add({ ...e, note: `${verb}: ${r.short}`.replace(/\s+/g, ' ').slice(0, 200) }); }
    catch { add({ ...e, note: `${verb} a sealed action (details withheld).` }); }
  } catch { /* the refusal stands whether or not it could be written down */ }
}

// A question that Claude Code asks by its own rules, after this lock had said yes (seen live: rm with a pattern after a cd).
// It only ever refuses: a helper or a scheduled run waits for nobody, and a chat passes on only the questions of this lock.
const scheduled = ctx => !!ctx.cfg.unattended?.includes(/[\\/](?:\.orca[\\/]bots|staff)[\\/]([^\\/]+)/.exec(ctx.project)?.[1]);
async function leftover(input, ctx) {
  const nobody = !!(input.agent_type || input.agent_id) || scheduled(ctx);
  const shell = /^(Bash|PowerShell|Monitor)$/.test(input.tool_name), r = decide({ ...input, hook_event_name: 'PreToolUse' }, ctx);
  if (!nobody && (!shell || r.verdict === 'ask')) return;
  await record(input, ctx, { verdict: 'no', short: `a question of Claude Code itself about ${String(input.tool_name).slice(0, 40)}` });
  const message = shell ? 'Not run, no part of it. Claude Code itself wants a yes for a command of this form, and nobody is asked for that. Do the same in a plainer way: small commands, one per call; remove files by name or a whole folder by its full path, never with * after a cd or behind a variable.'
    : 'Not done: this would have to ask a person, and nobody is there to answer. Do without it, or put the question in what you return.';
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message } } }));
}

async function main() {
  let raw = ''; for await (const d of process.stdin.setEncoding('utf8')) raw += d;
  const input = JSON.parse(raw);
  const ctx = { house: process.env.HOUSE_ROOT || path.dirname(gates), home: process.env.LOCK_HOME || os.homedir(), temp: fs.realpathSync.native(os.tmpdir()), project: process.env.CLAUDE_PROJECT_DIR || input.cwd };
  ctx.cfg = JSON.parse(fs.readFileSync(path.join(gates, 'lock.json'), 'utf8'));
  // What the assistant's bot is called here.
  try { ctx.cfg.chief = String(JSON.parse(fs.readFileSync(path.join(ctx.house, 'running', 'config.json'), 'utf8')).chief).toLowerCase(); } catch { /* then nobody has that role */ }
  if (input.hook_event_name === 'PermissionRequest') return leftover(input, ctx);
  const r = decide(input, ctx);
  const say = (permissionDecision, permissionDecisionReason) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
  // Only "Ask for approval" (default) really brings the question to the user. In full access Orca answers yes
  // by itself (seen live, 2026-12-25), so in every other mode "ask" is a refusal.
  // In a terminal the question does arrive after "allow all edits" too (tried 2026-12-27); there the lock goes on as before.
  const inBot = /[\\/]\.orca[\\/]bots[\\/]/.test(ctx.project), asks = (input.permission_mode === 'default' || input.permission_mode === 'acceptEdits' && !inBot) && input.hook_event_name === 'PreToolUse';
  if (r.verdict === 'allow') { if (asks) say('allow', 'ordinary work'); return; }
  const unread = r.unclear || r.reason === UNREAD;
  // A helper never stops to ask: one unanswered question would hold up the whole room for a day (seen live: an engineer
  // trying its own tool on "C:/no such place"). The chat of the bot itself may ask.
  const helper = !!(input.agent_type || input.agent_id);
  // Nor does a bot that works on a schedule: nobody is there (seen live: the librarian's first run stood still over a harmless look).
  const alone = scheduled(ctx);
  // Nothing in another room is ever needed, so nobody is asked for it (seen live: a search started too high up held a room).
  const other = r.verdict === 'ask' && /^reading another room$/.test(r.short || '');
  if (other) { r.verdict = 'no'; r.reason += '. Search or read inside your own room, the library and the house rules instead'; }
  // Nor for a loose copy in the Temp folder (seen live, 2026-12-28: a room wanted a picture under a neutral name, and the work stood still until somebody pressed Allow).
  const loose = r.verdict === 'ask' && /^(writing outside the ticket's own work|reading outside the work folders)$/.test(r.short || '') && r.reason.includes(`: ${locate(ctx.temp, ctx.temp, 'ps', ctx.temp)}/`);
  if (loose) r.verdict = 'no';
  if (r.verdict === 'ask' && (!asks || helper || alone)) {
    r.verdict = 'no'; if (!unread) r.reason += alone && !helper ? '. Nobody is here to ask in a scheduled run: decide without it, and name it in your report' : helper ? '. For a trial or a loose file, use a folder inside your own copy or the Temp folder "claude", also for a path that should not exist. If the ticket truly needs it, say so when you return: it needs the user\'s yes' : '. It needs the user\'s yes, and this chat cannot ask for it. Put the question on the ticket';
  }
  await record(input, ctx, r);
  // Seen live: told only to stop, a reviewer dropped its whole finished review over one extra step.
  // Seen live: "cd into the copy first" followed by "leave this step out" made reviewers and the advocate give their trials up.
  const stop = other ? 'If your own room does not hold it, go on without it.' : loose ? 'Loose files belong in the ticket folder or in the Temp folder "claude": use one of these and go on. That is the right way, not a way round.' : r.verdict === 'no' && /runs only inside a work folder$/.test(r.reason) ? 'Run it again, starting with cd "<room>/code/.work/<ticket id>" && ... , or in the Temp folder "claude". That is the right way, not a way round.' : unread ? 'The lock cannot read this form; that says nothing against the step itself. Do the step in a plainer way: small commands, one per call, full paths, no loops or variables, and files written or changed with the Write or Edit tool. If the plain form is refused too, leave it out, finish the rest and report it.'
    : 'Leave this step out and do not look for another way round it. Finish everything that does not need it, then report it to whoever gave you the ticket.';
  if (r.verdict === 'ask') {
    // The first live question was allowed because it "looked needed". So it says that No is safe.
    say('ask', `Did you ask for this? If not, or if you are unsure, press Deny: nothing breaks, the agent leaves this step out. What it wants: ${r.reason}. Allow is for this one time.`);
  } else { process.stderr.write(`SEALED by the lock: ${r.reason}. ${stop}`); process.exitCode = 2; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { process.stderr.write('SEALED: the lock could not read this call, so it is refused. Stop and report this.'); process.exitCode = 2; });
