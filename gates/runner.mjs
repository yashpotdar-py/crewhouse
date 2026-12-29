// The lock for runners (engineer, reviewer). They can write any program, so no command is refused for its shape.
// The command is split into its parts, nested shells and quoted text included, and every path in it is judged:
// one that house in a protected place, another room or outside the runner's own places asks, unless the program
// only reads and the file is no key. Publishing, pushing, sending out and keys are stopped by what they are.
import fs from 'node:fs'; import path from 'node:path';
import { Stop, no, KEYFILE, under, isDir, listDir, locate, gitRoot, judge, records, keyFiles, pattern, ignored, git, gh, orca, script, inZone, spare, otherRoom, UNREAD } from './lock.mjs';
import { SHAPES } from './key-check.mjs';

// ---------- splitting ----------
// Never fails: gives [{ words: [{ v, q }], redirs: [{ op, v }], heredoc }], substitutions as commands of their own.
function split(src, ps, out = [], depth = 0) {
  const s = src.replace(/\r\n/g, '\n');
  let cmd = { words: [], redirs: [] }, piped = false, word = null, redir = null; const here = [];
  const add = (c, q) => { word ??= { v: '', q: false }; word.v += c; if (q) word.q = true; };
  const endWord = () => { if (!word) return; if (redir) { cmd.redirs.push({ op: redir, v: word.v }); redir = null; } else cmd.words.push(word); word = null; };
  const end = () => { endWord(); redir = null; if (cmd.words.length || cmd.redirs.length) { out.push(Object.assign(cmd, { piped })); piped = false; } cmd = { words: [], redirs: [] }; };
  const inner = i => { // from an opening bracket to its partner
    for (let j = i, d = 0, q = ''; j < s.length; j++) {
      const c = s[j];
      if (q) { if (c === q) q = ''; else if (c === '\\' && q === '"') j++; continue; }
      // A heredoc's text is not part of the shell's quoting.
      const h = c === '<' && /^<<-?[ \t]*(['"]?)([\w-]+)\1/.exec(s.slice(j, j + 80));
      if (h) { const stop = new RegExp(`\n[ \t]*${h[2]}(?![\\w-])`).exec(s.slice(j)); if (stop) { j += stop.index + stop[0].length - 1; continue; } }
      if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')' && !--d) return j;
    }
    return s.length;
  };
  const sub = text => { if (depth < 6) split(text, ps, out, depth + 1); };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1] || '';
    if (c === ' ' || c === '\t') { endWord(); continue; }
    if (c === '\n') {
      for (const h of here.splice(0)) {
        const lines = []; let j = i + 1;
        while (j < s.length) { let k = s.indexOf('\n', j); if (k < 0) k = s.length; const l = s.slice(j, k); j = k + 1; if (l.trim() === h.tag) break; lines.push(l); }
        h.cmd.heredoc = lines.join('\n'); if (!h.quoted) for (const m of h.cmd.heredoc.matchAll(/\$\(([^()]*)\)/g)) sub(m[1]);
        i = Math.min(j, s.length) - 1;
      }
      end(); continue;
    }
    if (ps && c === '@' && (n === '"' || n === "'") && s[i + 2] === '\n') { const j = s.indexOf(`\n${n}@`, i + 2); add(s.slice(i + 3, j < 0 ? s.length : j), true); i = j < 0 ? s.length : j + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1; add('', true);
      for (; j < s.length; j++) {
        const d = s[j], e = s[j + 1] || '';
        if (d === c) { if (ps && e === c) { add(c); j++; continue; } break; }
        if (c === '"') {
          if (d === (ps ? '`' : '\\') && (ps || '$`"\\\n'.includes(e))) { add(e); j++; continue; }
          if (d === '$' && e === '(') { const k = inner(j + 1); sub(s.slice(j + 2, k)); add('$()'); j = k; continue; }
          if (!ps && d === '`') { const k = s.indexOf('`', j + 1); if (k > 0) { sub(s.slice(j + 1, k)); add('$()'); j = k; continue; } }
        }
        add(d);
      }
      i = j; continue;
    }
    if (c === '\\' && !ps) { if (n === '\n') i++; else if (' \'"$;()&|<>`#'.includes(n) && n) { add(n, true); i++; } else add(c); continue; }
    if (c === '`') { if (ps) { if (n !== '\n') add(n, true); i++; continue; } const k = s.indexOf('`', i + 1); if (k > 0) { sub(s.slice(i + 1, k)); add('$()'); i = k; continue; } }
    if (c === '#' && !word) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    if (c === '$' && n === '(' || (c === '<' || c === '>') && n === '(' && !ps) { const k = inner(i + 1); sub(s.slice(i + 2, k)); add('$()'); i = k; continue; }
    if (c === '$' && n === '{') { const k = s.indexOf('}', i); if (k > 0) { add(s.slice(i, k + 1)); i = k; continue; } }
    if (c === '<' && n === '<' && !ps) {
      const m = /^<<(<?)-?[ \t]*(['"]?)([\w.-]*)\2/.exec(s.slice(i));
      if (m[1]) { endWord(); i += 2; continue; }
      endWord(); if (m[3]) here.push({ cmd, tag: m[3], quoted: !!m[2] }); i += m[0].length - 1; continue;
    }
    if (c === '>' || c === '<') {
      if (word && /^[\d*]$/.test(word.v) && !word.q) word = null; else endWord();
      if (n === '&') { const m = /^&[\d-]/.exec(s.slice(i + 1)); if (m) { i += 2; continue; } i++; }
      else if (n === '>' || n === '|' && !ps) i++;
      redir = c; continue;
    }
    if (c === '&' && n === '>') continue;
    if (c === ';' || c === '|' || c === '&') { end(); piped = c === '|' && n !== '|' && s[i - 1] !== '|'; continue; }
    if (c === '(' || c === ')') { end(); continue; }
    // "{}" and "{a,b}" are words; a brace standing alone opens or closes a block.
    if ((c === '{' || c === '}') && (ps || !word && /^(\s|;|$)/.test(n))) { end(); continue; }
    add(c);
  }
  end();
  return out;
}

// ---------- what a command is ----------
const set = s => new Set(s.split(' '));
const PRINTERS = set('echo printf write-output write-host write-error write-verbose');
const READERS = set('cat head tail less more grep egrep fgrep rg findstr ls dir stat wc diff cmp file type uniq sort cut jq tr nl od xxd sha256sum md5sum du df realpath basename dirname which where pwd cd set-location pushd popd test [ [[ true false sleep date kill seq column tree find sed awk ' +
  'get-content gc select-string sls get-childitem gci get-item gi test-path resolve-path get-filehash compare-object measure-object select-object where-object sort-object format-table format-list convertfrom-json convertto-json get-location get-date start-sleep out-string out-null split-path join-path get-command get-process stop-process foreach-object for foreach in if switch function return exit set export local read shift unset source_ done fi esac case command wait jobs');
const DELETERS = set('rm rmdir rd del erase shred unlink remove-item ri');
const MOVERS = set('mv move move-item mi ren rename rename-item rni');
const COPIERS = set('cp copy copy-item cpi robocopy xcopy rsync');
const WRITERS = set('tee tee-object truncate set-content add-content clear-content out-file new-item ni mkdir md touch ln mklink dd tar unzip 7z expand-archive compress-archive zip patch install chown');
const ACL = set('icacls cacls takeown attrib set-acl runas chattr');
const SHELLS = set('bash sh zsh dash powershell pwsh cmd wsl eval invoke-expression iex start-process start saps');
const INTERPRETERS = set('node deno bun python python3 py perl ruby');
const PREFIXES = set('then do else elif if while until ! { time nohup exec command builtin coproc call & start-job');
// In text a program will run: the sealed things by name.
const SIGNS = [
  ['pushing', /\bgit(\.exe)?(\s+(-c\s+\S+|--?[\w-]+(=\S+)?))*\s+(push|send-pack)\b/],
  ['publishing', /\b(npm|pnpm|yarn|bun|cargo|poetry|uv|hatch|flit)\s+(publish|unpublish|login|adduser)\b|\btwine\s+upload\b|\b(docker|podman|gem)\s+push\b|\b(vercel|netlify|wrangler|firebase|flyctl|fly)\s+(deploy|publish|--prod)\b|\b(kubectl|terraform)\s+(apply|delete|destroy)\b/],
  ['writing to GitHub', /\bgh\s+(api|secret|auth\s+(token|login)|(issue|pr|repo|release|gist)\s+(create|comment|close|merge|edit|delete|upload))\b/],
  ['signing in elsewhere', /(^|[;&|(]\s*)(ssh|scp|sftp)(\.exe)?\s+\S/],
  ['keys or passwords', /(^|[\s=/\\<>:(])(\.ssh\b|\.aws\b|\.env(?![\w.-])|\.env\.(local|prod|production)\b|id_(rsa|ed25519|ecdsa)\b|\.credentials\b|\.git-credentials|\.claude\.json|\.npmrc|\.netrc)|claude_code_oauth|getenvironmentvariable|\breg(\.exe)?\s+query\b|\bcmdkey\b/],
  ['changing permissions', /(^|[;&|(]\s*)(icacls|cacls|takeown|attrib|set-acl|runas)(\.exe)?\s|\bseal\.mjs\s+(on|off)\b/],
];
const lower = w => w.toLowerCase().split(/[\\/]/).pop().replace(/\.(exe|cmd|bat)$/, '');

// Publishing, deploying, pushing images, changing what is out in the world.
function publishes(name, args) {
  const n = args.filter(a => !a.startsWith('-')).map(a => a.toLowerCase()), has = re => n.some(x => re.test(x));
  const OUT = /(^|:)(deploy|publish|release)/;
  if (/^(make|gmake|mvn|mvnw|gradle|gradlew)$/.test(name)) return has(OUT);
  if (/^(npm|pnpm|yarn|bun|cargo|poetry|uv|hatch|flit|lerna)$/.test(name)) {
    if (/^run(-script)?$/.test(n[0]) && /^(deploy|publish|release)/.test(n[1] || '') || /^(pnpm|yarn)$/.test(name) && /^(deploy|publish|release)/.test(n[0] || '')) return true;
    return !/^(test|t|run|install|i|ci|add|remove|uninstall|view|info|why|search|ls|list|outdated|build|bench|check)$/.test(n[0] || '') && n.slice(0, 4).some(x => /^(publish|unpublish|login|logout|adduser|owner|token)$/.test(x));
  }
  if (name === 'twine') return has(/^upload$/);
  if (/^(docker|podman|nerdctl|docker-compose)$/.test(name)) return has(/^push$/) || args.includes('--push');
  if (name === 'gem') return has(/^(push|yank)$/);
  if (name === 'vercel' || name === 'now') return !args.some(a => /^(--version|-v|--help|-h)$/.test(a)) && !/^(dev|build|ls|list|inspect|logs|whoami|pull|link|help)$/.test(n[0] || '');
  if (name === 'surge') return !args.some(a => /^(--version|-V|--help|-h)$/.test(a));
  if (name === 'gh-pages') return true;
  if (/^(netlify|wrangler|fly|flyctl|firebase|railway|heroku)$/.test(name)) return has(/^(deploy|publish|launch|delete|destroy|rollback|secrets?|up|scale|releases)$|:(push|set|deploy)/);
  if (name === 'kubectl') return has(/^(apply|delete|create|replace|patch|scale)$/);
  if (/^(terraform|tofu|pulumi)$/.test(name)) return has(/^(apply|destroy|up)$/);
  if (name === 'helm') return has(/^(install|upgrade|uninstall|push)$/);
  if (/^(aws|gcloud|az|supabase|serverless|sls|cdk|sam)$/.test(name)) return has(/^(deploy|push|sync|cp|mv|rm|delete|create|publish|destroy|upload)$/);
  return false;
}

// ---------- judging ----------
export function runner(text, shell, cwd, W) {
  const J = judge(W), ps = shell === 'ps';
  const vars = Object.create(null), bound = new Set('_ psitem args input this lastexitcode random pid ppid seconds lineno epochseconds bashpid true false null'.split(' '));
  const seen = []; let fetched = false; // every path the command names, judged again if something deletes by list
  let here = cwd, mass = false, budget = 400;
  const guard = f => { try { return f(); } catch (e) { if (!(e instanceof Stop) || !e.unclear) throw e; J.ask(UNREAD, 'a path that cannot be followed'); } };
  const named = n => ps ? n.toLowerCase() : n;
  // Windows' own folders, worked out from the home folder: no value is read from the environment.
  const known = n => {
    const h = W.ctx.home;
    return new Map(Object.entries({ home: h, userprofile: h, pwd: here, temp: W.ctx.temp, tmp: W.ctx.temp, tmpdir: W.ctx.temp, appdata: `${h}/AppData/Roaming`, localappdata: `${h}/AppData/Local`, onedrive: `${h}/OneDrive`,
      homedrive: 'C:', systemdrive: 'C:', homepath: h.replace(/^[a-z]:/i, ''), programdata: 'C:/ProgramData', allusersprofile: 'C:/ProgramData', programfiles: 'C:/Program Files', public: 'C:/Users/Public', systemroot: 'C:/Windows', windir: 'C:/Windows' })).get(n);
  };
  // The first variable in a path that nothing has given a value.
  const loose = v => [...v.matchAll(/\$\{?(?:env:)?([a-z_]\w*|\d)|%([a-z_]\w*)%/gi)].map(m => m[1] || m[2]).find(n => !bound.has(n.toLowerCase()));
  const expand = v => {
    return v.replace(/\$\{?(?:env:)?(\w+)\}?|%(\w+)%/gi, (m, a, b) => vars[named(a || b)] ?? known((a || b).toLowerCase()) ?? m).replace(/^~(?=$|[\\/])/, () => W.ctx.home);
  };
  const at = v => {
    v = v.replace(/(^|[\\/])\.\.\.$/, '$1.'); // Go's "./..." means everything under here
    const unix = v.startsWith('/'), t = unix ? v : path.resolve(here, v.replace(/\\/g, '/'));
    return locate(t, here, unix ? 'bash' : 'ps', W.temp);
  };
  const exists = v => { try { fs.statSync(path.resolve(here, v)); return true; } catch { return false; } };
  const pathish = v => v.length > 0 && v.length < 400 && !/[\n\r]|^[a-z][\w+.-]+:\/\//i.test(v) && (/^([a-z]:[\\/]|\/([a-z]|usr|etc|home|users|tmp|var|opt|bin|root|mnt)(\/|$)|\\\\|~)|(^|[\\/])\.\.([\\/]|$)/i.test(v)
    || exists(v) || /^[^-/\s][^\s]*[\\/]/.test(v) && inZone(W, here));
  const tooled = p => W.tools.some(r => under(p, r)) && !W.write.some(r => under(p, r));
  const key = v => { if (!/\s/.test(v) && KEYFILE.test(`/${v.replace(/\\/g, '/').toLowerCase()}`)) J.read(pathish(v) ? at(v) : `${at('.')}/${v.toLowerCase()}`); };
  // The part of a pattern before its first wildcard.
  const folderOf = v => { const fixed = v.split(/[*?[]/)[0]; return fixed.slice(0, Math.max(fixed.lastIndexOf('/'), fixed.lastIndexOf('\\')) + 1) || '.'; };
  // The law: private things stay in their room. Other files may be read, unless they are keys or memory.
  const elsewhere = p => { if (otherRoom(W, p)) J.ask(`reading another room: ${p}`, 'reading another room'); };
  const read = v => guard(() => {
    elsewhere(at('.')); key(v); if (!pathish(v) && !/[*?[]/.test(v)) return;
    if (/[*?[]/.test(v)) {
      const dir = at(folderOf(v)); seen.push(dir); elsewhere(dir);
      const re = pattern(v); listDir(dir).filter(e => (ps || e.name[0] !== '.' || /(^|[\\/])\.[^\\/]*$/.test(v)) && re(e.name.toLowerCase())).forEach(e => { const p = `${dir}/${e.name.toLowerCase()}`; if (KEYFILE.test(p)) J.read(p); });
      return;
    }
    const p = at(v); seen.push(p); elsewhere(p); J.name(p);
    if (under(p, `${W.home}/.claude`) && !W.memory(p) && !W.results(p) && !W.reading.some(r => under(p, r))) J.ask(`reading Claude's own files or another project's memory: ${p}`, "reading another project's memory");
  });
  // `literal`: a word a program is handed, not the plain target of a delete, move or write.
  const write = (v, how, literal) => guard(() => {
    if (/^(\/dev\/(null|stdout|stderr)|\$null|nul|-)$/i.test(v)) return;
    const name = !literal && loose(v);
    if (name) return J.ask(`a delete, move or write at a path with a variable that cannot be resolved ($${name}): write the path out`, 'a path with an unknown variable');
    const unknown = v.indexOf('$');
    if (unknown === 0) return;
    const wild = /[*?[]/.test(v), p = at(unknown > 0 ? folderOf(v.slice(0, unknown) + '*') : wild ? folderOf(v) : v);
    seen.push(p);
    if (!tooled(p) || how === 'writer') J.write(p, how === 'folder' || isDir(p) ? 'folder' : undefined);
  });
  const remove = v => guard(() => {
    if (v.includes('$')) { mass = true; return write(v); }
    if (/[*?[]/.test(v)) { const dir = at(folderOf(v)); seen.push(dir); if (records(W, dir)) no(`records are never deleted by pattern: ${dir}`, 'deleting records by pattern'); return J.write(dir, 'folder'); }
    const p = at(v); seen.push(p); J.remove(p);
  });

  // Code a program will run: sealed names in it, and every path quoted or written out whole.
  const code = body => {
    const plain = body.toLowerCase().replace(/['"`^]/g, '').replace(/[[\]{},+]+/g, ' ');
    const hit = SIGNS.find(([, re]) => re.test(plain)); if (hit) return J.ask(`the command's text shows ${hit[0]}`, `text showing ${hit[0]}`);
    const found = new Set([...body.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n]){1,300})\1/g)].map(m => m[2]).concat(body.match(/(?<![\w/:.])([a-z]:[\\/]|\/([a-z]|etc|home|users)\/|\.\.[\\/])[^\s'"`;,)]*/gi) || []));
    for (const raw of found) { const v = expand(raw.replace(/\\\\/g, '\\')); if (/\s/.test(v) && !/^([a-z]:|\/[a-z]\/|~|\.\.)/i.test(v)) continue; if (pathish(v)) { if (/^\.?\.?[\\/]?[\w-]*$/.test(v) && !v.includes('..') && !exists(v)) continue; write(v, undefined, true); } }
  };

  // Files sent and written by curl and its like.
  const net = (name, args) => {
    let sends = false, remote = false, local = false;
    const file = v => { if (v && v !== '-') write(v, 'writer'); };
    for (let i = 0; i < args.length; i++) {
      const a = args[i]; let m;
      if (/^[a-z][\w+.-]*:\/\//i.test(a) || /^(localhost|127\.0\.0\.1)([:/]|$)/i.test(a)) {
        if (SHAPES.some(([, re]) => re.test(a))) no('the address looks like it carries a key', 'key in a web address');
        if (/^file:/i.test(a)) file(a.replace(/^file:\/*(?=[a-z]:)|^file:\/\//i, ''));
        else if (/^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(a)) local = true; else remote = true;
      } else if (m = /^(--(?:data[\w-]*|json|form(?:-string)?|upload-file|post-file|body-file|post-data)|-[a-zA-Z]*[dFT]|-(?:[Ii]n[Ff]ile|[Bb]ody))(?:=([\s\S]*))?$/.exec(a)) {
        if (name === 'wget' && /^-[a-zA-Z]*[dFT]$/.test(a)) continue;
        sends = true; const value = m[2] ?? args[++i] ?? '';
        if (/upload-file|post-file|body-file|^-infile$|^-[a-z]*T$/i.test(m[1])) file(value);
        else if (!/string/.test(m[1])) { const sent = /^@(.+)$/.exec(value) || /^[\w.[\]-]*[@<]([^;{}]+)/.exec(value) || /^[\w.[\]-]+=@([^;]+)/.exec(value); if (sent) file(sent[1]); }
      } else if (/^(-X|--request|-method)$/i.test(a)) { if (/^(post|put|delete|patch)$/i.test(args[++i] || '')) sends = true; }
      else if (/^-X(post|put|delete|patch)$/i.test(a)) sends = true;
      else if (m = /^(--(?:output|output-dir|dump-header|cookie-jar|config|output-document|directory-prefix)|-[Oo]ut[Ff]ile|-[a-zA-Z]*[oDcKOP])(?:=([\s\S]*))?$/.exec(a)) {
        if (name === 'curl' && /^-[a-z]*O$/.test(m[1])) { write('.', 'folder'); continue; }
        if (name === 'wget' && /^-[a-z]*[cDK]$/.test(m[1])) continue;
        const value = m[2] ?? args[++i] ?? ''; file(value);
      } else if (/^-o./.test(a) && name === 'curl') file(a.slice(2));
      else if (pathish(a)) write(a, 'writer');
    }
    if (sends && (remote || !local)) J.ask('sending data to another computer', 'sending data out');
  };

  const judgeOne = (cmd, depth) => {
    if (--budget < 0) no('the command has too many parts to check: send it in pieces');
    let words = cmd.words.map(w => expand(w.v));
    const assign = (n, v) => {
      if (/^(GIT_(SSH|CONFIG|ASKPASS)|GH_|HOUSE_)/i.test(n)) no('setting this variable changes what git or the gates do', `setting ${n.slice(0, 30)}`);
      vars[named(n)] = v;
    };
    for (let m; words.length;) {
      const w = words[0];
      if (m = /^(?:\$(?:env:)?)?(\w+)=([\s\S]*)$/i.exec(w)) { assign(m[1], m[2]); words = words.slice(1); }
      else if (ps && /^\$[\w:]+$/.test(cmd.words[0].v) && words[1] === '=') { assign(cmd.words[0].v.replace(/^\$(env:)?/i, ''), words.slice(2).join(' ')); words = words.slice(2); break; }
      else if (PREFIXES.has(w.toLowerCase())) words = words.slice(1);
      else if (/^(export|set|declare|local)$/.test(w) && /^\w+=/.test(words[1] || '')) words = words.slice(1);
      else if (/^(env|timeout|nice|stdbuf|sudo|xargs)$/.test(lower(w))) {
        const name = lower(w); let k = 1;
        while (k < words.length && (words[k].startsWith('-') || /^\d+[smhd]?$/.test(words[k]))) k += /^-(n|I|u|s|k|d|a|E|L|P)$/.test(words[k]) && name !== 'env' ? 2 : 1;
        if (name === 'xargs') { const next = lower(words[k] || ''); if (DELETERS.has(next) || MOVERS.has(next) || next === 'xargs') mass = true; words.slice(1, k).forEach(read); }
        words = words.slice(k);
      } else break;
    }
    // Loop and read variables are given their value by the command itself.
    if (words[0] === 'for' && words[1]) {
      bound.add(words[1].toLowerCase());
      // Items of a loop that cannot be a path (a sentence, a search pattern) are not judged as one.
      words = words.filter((v, i) => i < 3 || !/[\s"<>|{}]/.test(v) || /^([a-z]:|[\\/~.])|\.\./i.test(v));
    }
    if (words[1] === 'in' && /^\$\w+$/.test(cmd.words[0].v)) bound.add(cmd.words[0].v.slice(1).toLowerCase());
    if (/^(read|mapfile|readarray)$/.test(words[0])) words.slice(1).filter(a => !a.startsWith('-')).forEach(a => bound.add(a.toLowerCase()));
    for (const r of cmd.redirs) { const v = expand(r.v); if (r.op === '<') read(v); else write(v, 'writer'); }
    if (!words.length) return;
    let [first, ...args] = words;
    // A program given by its path must lie in the work folders or among the tools.
    if (/[\\/]/.test(first) && !first.includes('$') && !first.startsWith('[')) guard(() => { const p = at(first); if (![...W.write, ...W.tools].some(r => under(p, r))) J.ask(`running a program from outside the work folders: ${p}`, 'running an outside program'); });
    const name = lower(first), low = args.map(a => a.toLowerCase());
    const nonflags = args.filter(a => !a.startsWith('-') && !(/^(cmd|del|erase|rmdir|rd|copy|move|ren|robocopy|xcopy)$/.test(name) && /^\/[a-z?](:\S*)?$/i.test(a)));
    const nest = (body, inner) => { if (depth < 5) for (const c of split(body, inner)) judgeOne(c, depth + 1); };

    if (ACL.has(name)) no(`${name} changes who may touch files, which is how the gates are guarded`, name);
    const own = args.concat(first).find(a => /(^|[\\/])(seal|install)\.mjs$/i.test(a));
    if (own && !READERS.has(name)) guard(() => {
      const p = at(own); if (!under(p, `${W.house}/gates`)) return;
      if (!p.endsWith('seal.mjs') || !args.includes('status') || args.some(a => a === 'on' || a === 'off')) no('only the user or the coordinator installs, seals and unseals', 'running the installer or the seal');
    });
    const download = /^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/;
    if (depth === 0) {
      if (!cmd.piped) fetched = false;
      // A shell or interpreter with no script of its own runs what comes down the pipe.
      else if (fetched && (/^(iex|invoke-expression)$/.test(name) || (SHELLS.has(name) || INTERPRETERS.has(name)) && args.every(a => a.startsWith('-')) && !args.some(a => /^-(c|e|m|p)$/i.test(a)))) J.ask('running what was just downloaded', 'a download run as a script');
      if (download.test(name)) fetched = true;
    }
    // taskkill by process id is fine; by image name or filter it is not. Its "/F" switches are not paths.
    if (name === 'taskkill' && !args.some(a => /^(\/{1,2}|-)(im|fi)$/i.test(a))) return;
    if (name === 'taskkill' || /^(pkill|killall)$/.test(name)
      || (/^(stop-process|spps)$/.test(name) || ps && name === 'kill') && (args.some(a => /^-(n|na|nam|name|processname|inputobject)$/i.test(a)) || !args.some(a => /^-id$/i.test(a) || !a.startsWith('-')))) return J.ask('stopping programs by name may stop the user\'s own: use the process id', 'killing programs by name');
    if (name === 'send-mailmessage') return J.ask('sending mail', 'sending mail');
    if (SHELLS.has(name)) {
      if (name === 'powershell' || name === 'pwsh') {
        if (low.some(a => /^-(e|ec|en|enc|enco\w*)$/.test(a))) return J.ask('an encoded command', 'an encoded command');
        const k = low.findIndex(a => /^-c(o\w*)?$/.test(a)), f = low.findIndex(a => /^-f(i\w*)?$/.test(a));
        if (f >= 0) return write(args[f + 1] || '.', 'script');
        return nest(args.slice(k >= 0 ? k + 1 : args.findIndex((a, i) => !a.startsWith('-') && !/^-(executionpolicy|ep|windowstyle)$/.test(low[i - 1] || ''))).join(' '), true);
      }
      if (name === 'cmd') return nest(args.slice(args.findIndex(a => /^\/\/?[ck]$/i.test(a)) + 1).join(' '), true);
      if (name === 'wsl') return nest(args.join(' '), false);
      if (/^(eval|invoke-expression|iex)$/.test(name)) return nest(args.filter(a => !/^-command$/i.test(a)).join(' '), ps);
      if (/^(start-process|start|saps)$/.test(name)) return nest(args.filter(a => !/^-(filepath|argumentlist|wait|nonewwindow|passthru|windowstyle|workingdirectory)$/i.test(a)).join(' ').replace(/,/g, ' '), ps);
      const k = args.findIndex(a => /^-[a-z]*c$/.test(a));
      if (cmd.heredoc !== undefined) nest(cmd.heredoc, false);
      if (k >= 0) return nest(args[k + 1] || '', false);
      nonflags.forEach(a => write(a, 'script', true)); return;
    }
    if (/^(cd|chdir|sl|set-location|pushd)$/.test(name)) {
      const to = nonflags[0]; if (to && !to.includes('$')) guard(() => { const p = at(to); if (isDir(p)) here = p; });
      return;
    }
    if (name === 'git') return guard(() => git(args.map(a => ({ list: [a] })), { J, W, at: v => at(expand(v)), here: at('.') }));
    if (name === 'gh') return gh(args, J);
    if (name === 'orca') return args.length === 1 && args[0] === '--version' ? undefined : guard(() => orca(args, { J, at }));
    if (/^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/.test(name)) return net(name === 'curl' || name === 'wget' ? name : 'iwr', args);
    if (/^(ssh|scp|sftp|ftp)$/.test(name)) { if (!/^(-V|--version)$/.test(args.join(' '))) J.ask(`${name}: signs in on another computer`, `${name} to another computer`); return; }
    if (name === 'reg' && low[0] === 'query' || /^(cmdkey|vaultcmd)$/.test(name) || words.some(w => /getenvironmentvariable|claude_code_oauth/i.test(w) && !PRINTERS.has(name) && !READERS.has(name))) return J.ask('reading or using keys and passwords', 'reading keys or passwords');
    if (name === 'node' && args[0] && !args[0].startsWith('-') && guard(() => script(args, { J, W, at, here: at('.') }))) return;

    // What goes out into the world, also through a package runner.
    let tool = name, rest = args;
    const manager = /^(pnpm|yarn|npm|bun)$/.test(name), deployer = a => /^(vercel|netlify|wrangler|firebase|surge|gh-pages|fly|flyctl)$/.test(a || '');
    const named0 = nonflags[0] === 'run' ? nonflags[1] : nonflags[0];
    if (/^(npx|bunx)$/.test(name) || manager && (/^(exec|dlx|x)$/.test(nonflags[0] || '') || deployer(named0))) {
      const from = /^(npx|bunx)$/.test(name) ? 0 : deployer(named0) ? args.indexOf(named0) : args.indexOf(nonflags[0]) + 1;
      const k = args.findIndex((a, i) => i >= from && !a.startsWith('-'));
      tool = lower(args[k] || ''); rest = args.slice(k + 1);
      const installed = () => [at('.'), gitRoot(at('.'))].some(d => d && fs.existsSync(`${d}/node_modules/.bin/${tool}`));
      if (/^(npx|bunx)$/.test(name) && tool && !args.includes('--no-install') && !installed()) J.ask('npx would download and run a package that is not installed here', 'npx download');
    }
    const module = /^(python3?|py)$/.test(name) && args.indexOf('-m') >= 0 ? args.indexOf('-m') : -1;
    if (module >= 0) { tool = args[module + 1] || ''; rest = args.slice(module + 2); }
    if (publishes(tool, rest)) return J.ask(`${tool}: publishes or deploys`, 'publishing or deploying');
    if (name === 'npm' && (/^(access|config|dist-tag|deprecate)$/.test(nonflags[0] || '') && nonflags[1] !== 'get' && nonflags[1] !== 'list' || args.some(a => /^(-g|--global|--location=global)$/.test(a)))) J.ask(`npm ${(nonflags[0] || '').slice(0, 20)}: changes this computer or the registry`, 'npm global change');

    if (PRINTERS.has(name)) return;
    const changes = name === 'find' && args.some(a => /^-(delete|fprint|fprintf|fls)$/.test(a) || /^-(exec|execdir|ok)$/.test(a) && !READERS.has(lower(args[args.indexOf(a) + 1] || '')))
      || name === 'sed' && args.some(a => /^(-[a-z]*i|--in-place)/.test(a)) || name === 'sort' && args.some(a => /^-[a-z]*o|^--output/.test(a)) || name === 'awk' && args.some(a => />|system\s*\(|\|/.test(a));
    if (name === 'find' && changes) {
      const k = args.findIndex(a => /^[-(!]/.test(a)), roots = (k < 0 ? args : args.slice(0, k));
      // What -exec runs is judged like any command, with a found file standing for "{}".
      args.forEach((a, i) => {
        if (!/^-(exec|execdir|ok)$/.test(a)) return;
        const stop = args.findIndex((b, j) => j > i && (b === ';' || b === '+'));
        const words = args.slice(i + 1, stop < 0 ? args.length : stop).map(b => ({ v: b === '{}' ? `${roots[0] || '.'}/{}` : b }));
        if (depth < 5 && words.length && !READERS.has(lower(words[0].v))) judgeOne({ words, redirs: [] }, depth + 1);
      });
      for (const r of roots.length ? roots : ['.']) if (loose(r)) write(r); else guard(() => { const p = at(r); seen.push(p); if (records(W, p)) no('records are never deleted by the folder', 'deleting records'); J.write(p, 'folder'); });
      return;
    }
    if (READERS.has(name) && !changes) {
      // The first plain word of a search, awk or sed is what to look for, not a file.
      const pat = /^(grep|egrep|fgrep|rg|findstr|select-string|sls|jq|awk|sed|tr)$/.test(name) && !args.some(a => /^(-e|-f|-pattern|--regexp)$/i.test(a)) ? args.find(a => !a.startsWith('-')) : null;
      args.forEach(a => { if (a !== pat) read(a.replace(/^--?[\w-]+[=:](?=.)/, '')); });
      // A search through a whole tree reads the key files in it.
      const flags = args.filter(a => a.startsWith('-'));
      const whole = name === 'rg' || /grep/.test(name) && flags.some(a => /^-[a-z]*r|^--recursive/i.test(a));
      if (whole) {
        const skip = args.flatMap(a => { const m = /^--(?:exclude|glob=!|iglob=!)=?(.+)$/.exec(a); return m ? [pattern(m[1].replace(/^!/, ''))] : []; });
        const only = args.flatMap(a => { const m = /^--include=(.+)$/.exec(a); return m ? [pattern(m[1])] : []; });
        const paths = nonflags.filter(a => a !== pat && !/[*?[]/.test(a));
        for (const b of paths.length ? paths : ['.']) guard(() => { const base = at(b); if (!isDir(base)) return; if (!J.asks.length) J.reach(base); if (W.room && under(W.rooms, base)) J.ask(`this search would read every room: ${base}`, 'reading another room'); const git = name === 'rg' ? ignored(base) : () => false; const hit = keyFiles(base, n => (name !== 'rg' || n[0] !== '.') && !git(n) && !skip.some(t => t(n)) && (!only.length || only.some(t => t(n)))); if (hit) J.ask(`this search would read a key file (${hit}): search a subfolder, or name the file types`, 'a search that reaches a key file'); });
      }
      return;
    }

    // From here on the program changes things, or may.
    if (!inZone(W, at('.')) && !DELETERS.has(name) && !MOVERS.has(name) && !COPIERS.has(name) && !WRITERS.has(name) && !changes && !words.slice(1).concat(first).some(w => pathish(w) && guard(() => inZone(W, at(w))))) no(`${name} runs only inside a work folder`, `${name} outside the work folders`);
    const inline = INTERPRETERS.has(name) ? args.findIndex(a => /^(-e|-p|-c|--eval|--print)$/.test(a)) : -1;
    args.forEach((a, i) => { if (inline < 0 || i !== inline + 1) key(a); });
    // Operands, and the values of flags that name a place.
    const operands = []; let dest = null;
    for (let i = 0; i < args.length; i++) {
      const a = args[i]; let m;
      if (m = /^(?:--target-directory|-destination|-t(?=$))(?:[=:](.*))?$/i.exec(a)) { if (COPIERS.has(name) || MOVERS.has(name)) { dest = m[1] ?? args[++i]; continue; } }
      if (/^-(value|erroraction|ea|filter|include|exclude|encoding|itemtype|type|depth)$/i.test(a)) { i++; continue; }
      if (/^(truncate|mkdir|shred|head)$/.test(name) && /^-[smnu]$/.test(a)) { if (a !== '-u') i++; continue; }
      if (m = /^-[^=:]*[=:](.+)$/.exec(a)) { if (!/^\$(true|false|null)$/i.test(m[1])) operands.push(m[1]); continue; }
      if (/^(of|if)=/.test(a) && name === 'dd') { (a[0] === 'o' ? operands : []).push(a.slice(3)); if (a[0] === 'i') read(a.slice(3)); continue; }
      if (a.startsWith('-') || /^(cmd|del|erase|rmdir|rd|copy|move|ren|robocopy|xcopy|mklink)$/.test(name) && /^\/[a-z?](:\S*)?$/i.test(a)) continue;
      if (/^\$(true|false|null)$/i.test(a)) continue;
      operands.push(...(ps ? a.split(',').filter(Boolean) : [a]));
    }
    const recursive = args.some(a => /^(-[a-z]*[rRa][a-z]*|--recursive|--archive|-recurse|\/s|\/e|\/mir)$/i.test(a));
    if (DELETERS.has(name)) { if (!operands.length) mass = true; operands.forEach(remove); return; }
    if (MOVERS.has(name)) {
      if (!operands.length) mass = true;
      const to = dest ?? (operands.length > 1 ? operands.pop() : null);
      operands.forEach(remove);
      if (to && !/^(ren|rename|rename-item|rni)$/.test(name)) write(to); else if (to && pathish(to)) write(to);
      return;
    }
    if (COPIERS.has(name)) {
      let sources = operands, to = dest;
      if (!to) { if (/^(robocopy|xcopy)$/.test(name)) { to = operands[1]; sources = operands.slice(0, 1); } else { to = operands.length > 1 ? operands.at(-1) : '.'; sources = operands.length > 1 ? operands.slice(0, -1) : operands; } }
      if (!to) return;
      const mirrors = args.some(a => /^(\/mir|\/purge|--delete\S*)$/i.test(a));
      for (const s of sources) {
        read(s);
        guard(() => {
          const wild = /[*?[]/.test(s), p = at(wild ? folderOf(s) : s), bulk = wild || recursive || /[\\/]\.?$/.test(s) || isDir(p);
          J.read(p);
          if (bulk && isDir(p) && listDir(`${p}/.claude`).some(e => e.name !== 'worktrees')) no(`the copy would carry settings from ${p}`, 'copying settings');
          if (!to.includes('$')) {
            const t = at(to);
            if (mirrors && records(W, t)) no('records are never deleted by mirroring', 'deleting records');
            if (bulk && W.role !== 'reviewer' && under(t, W.rooms) && /^[^/]+(\/tickets(\/[^/]+(\/proof(\/.*)?)?)?)?$/.test(t.slice(W.rooms.length + 1))) no(`a bulk change could drop a verdict or proof into ${t}`, 'bulk change in the records');
            if (isDir(t) && !wild && !/[\\/]\.?$/.test(s)) J.write(`${t}/${p.split('/').pop()}`, isDir(p) ? 'folder' : undefined);
          }
        });
      }
      write(to, 'writer'); return;
    }
    if (WRITERS.has(name)) {
      let targets = operands;
      if (/^(set-content|add-content|new-item|ni|tee-object)$/.test(name)) { const named = args.findIndex(a => /^-(path|literalpath|filepath)$/i.test(a)); targets = [named >= 0 ? args[named + 1] : operands[0]]; const child = args.findIndex(a => /^-name$/i.test(a)); if (child >= 0) targets = [`${named >= 0 ? args[named + 1] : '.'}/${args[child + 1]}`]; const link = args.findIndex(a => /^-(target|value)$/i.test(a)); if (link >= 0 && /link|junction/i.test(args.join(' '))) targets.push(args[link + 1]); }
      if (/^(tar|unzip|7z|expand-archive)$/.test(name)) {
        const extracting = name !== 'tar' || args.some(a => /^-?[a-z]*x[a-z]*$/.test(a) || a === '--extract');
        const into = args.flatMap((a, i) => /^(-C|-d|--directory)$/.test(a) || /^-destinationpath$/i.test(a) ? [args[i + 1]] : (/^(?:--directory=|-o(?=.))(.+)$/.exec(a) || []).slice(1));
        operands.forEach(read);
        if (extracting) (into.length ? into : ['.']).forEach(d => write(d, 'folder')); else { const f = args.findIndex(a => /^-?[a-z]*f$/.test(a) || a === '--file'); if (f >= 0) write(args[f + 1], 'writer'); into.forEach(read); }
        return;
      }
      targets.filter(Boolean).forEach(t => write(t, /^(mkdir|md)$/.test(name) ? 'folder' : 'writer'));
      return;
    }
    if (name === 'patch') write('.', 'folder');
    // sed -i: the first plain word is what to do, the others are the files written.
    if (name === 'sed') { (args.some(a => /^-[a-z]*[ef]$/.test(a)) ? operands : operands.slice(1)).forEach(t => write(t)); return; }
    // Any other program: every path it is given, and the code it is handed.
    if (INTERPRETERS.has(name) && cmd.heredoc !== undefined) code(cmd.heredoc);
    args.forEach((raw, i) => {
      if (inline >= 0 && i === inline + 1) return code(raw);
      // "file::test" names a test in the file; "host:inside" after docker's -v mounts the host side.
      let v = raw.replace(/^--?[\w-]+=|^@/, '').replace(/(\.\w+)::.*$/, '$1');
      if (/^(docker|podman|nerdctl)$/.test(name) && (/^(-v|--volume)$/.test(args[i - 1] || '') || /^--volume=/.test(raw))) v = v.replace(/^((?:[a-z]:)?[^:]*):.*$/i, '$1');
      if (/\s|['"(]/.test(v) && !/^([a-z]:[\\/]|\/[a-z]\/|~|\.\.)/i.test(v)) return code(v);
      if (pathish(v) && !(v.startsWith('/') && !/^\/([a-z]|usr|etc|home|users|tmp|var|opt|bin|root|mnt)(\/|$)/i.test(v))) write(v, undefined, true);
    });
  };

  if (/-e(nc(odedcommand)?)?\s+[A-Za-z0-9+/=]{40,}/i.test(text)) J.ask('an encoded command', 'an encoded command');
  if (/\b(bash|sh|zsh|source|iex|invoke-expression)\b[^|;&\n]*(<\(|\$\()\s*(curl|wget|iwr|irm)\b|\b(iex|invoke-expression)\b\s*\(\s*(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/i.test(text)) J.ask('running what was just downloaded', 'a download run as a script');
  for (const cmd of split(text, ps)) judgeOne(cmd, 0);
  // Something deletes or moves what a list or a variable names: nothing the command mentions may be out of bounds.
  if (mass) for (const p of new Set([...seen, here])) {
    if (isDir(p) && records(W, p)) no('records are never deleted by list or pattern', 'deleting records');
    if (!tooled(p) && !spare(W, p)) J.write(p, isDir(p) ? 'folder' : undefined);
  }
  const once = [...new Map(J.asks.map(a => [a.short, a])).values()];
  if (once.length > 1) no(`a yes covers one action on one target, and this has several. Send one at a time: ${once[0].message}`, `several sealed actions at once: ${once[0].short}`);
  return once;
}
