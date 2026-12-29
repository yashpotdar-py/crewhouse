// The researcher's lock. Claude Code runs it before every tool call of this role (see the hooks in
// ../researcher.md). Exit 2 blocks the call. Anything unclear is blocked.
//   - Bash: only `node <this folder>/{open,fetch,quotes,validate,offer}.mjs ...`, one command, no shell tricks.
//   - Write and Edit: only .md/.json/.jsonl files directly in the research folder this agent opened.
//   - Read and Grep: that folder, the method files, the house rules, the library, files the brief names.
//   - Agent: up to three researcher helpers for research (write nothing), three support checks (../evidence-checker.md:
//     reads support-ask.md, writes support-<n>.jsonl) and one challenge (../challenger.md: writes challenge-<n>.md).
//     A check or challenge that delivered nothing is not counted; two in a row stop that kind.
//   - SubagentHandback, ToolSearch, StructuredOutput: always, they are how the answer gets back.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { SCRIPTS, LANDS, sha, real, inside, low, badFolder, tmpBase, localStamp, isMain } from './lib.mjs';
import { helperPrompt } from './quotes.mjs';

const ALLOWED = ['open', 'fetch', 'quotes', 'validate', 'offer'];
const HANDING = new Set(['SubagentHandback', 'ToolSearch', 'StructuredOutput']); // delivering the answer, loading a listed tool
// Words of a command: 'single quoted', "double quoted" without $ ` \ tricks, or plain. Anything else: null.
export function words(cmd) {
  const re = /[ \t]*(?:'([^'\r\n]*)'|"((?:[^"$`\\\r\n]|\\(?![$`"\\\r\n]))*)"|([\p{L}\p{N}_./:=,@%+~-]+))(?=[ \t]|$)/uy;
  const s = String(cmd).trim(), out = []; let m;
  while (re.lastIndex < s.length) { if (!(m = re.exec(s))) return null; out.push(m[1] ?? m[2] ?? m[3]); }
  return out;
}
const key = (...x) => sha(x.join('\0')).slice(0, 24);
// The small roles, known by agent_type. They get the folder path as their whole prompt and never open anything.
const SMALL = { 'evidence-checker': 'support', challenger: 'challenge' };
const DELIVERED = { support: /^support-\d+\.jsonl$/, challenge: /^challenge-[\w-]+\.md$/ };
// The files of one kind that hold something usable, each with its time and size, so that a rewrite counts too.
const delivered = (dir, kind) => fs.readdirSync(dir).filter(n => DELIVERED[kind].test(n)).flatMap(n => {
  const f = path.join(dir, n), text = fs.readFileSync(f, 'utf8');
  const good = kind === 'challenge' ? text.trim() : text.split(/\r?\n/).some(l => { try { const v = JSON.parse(l); return v.claim && v.key && v.verdict; } catch { return false; } });
  return good ? [`${n}|${fs.statSync(f).mtimeMs}|${text.length}`] : [];
});
const load = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function decide(input) {
  const { tool_name: tool, tool_input: arg = {}, session_id: session = '', agent_id: agent = '', cwd = '', hook_event_name: event } = input;
  const state = tmpBase(); fs.mkdirSync(state, { recursive: true });
  const mineFile = path.join(state, key(session, agent) + '.json'), me = load(mineFile);
  // Half an hour is more than a helper needs: a place that nobody closed does not stay open.
  const slots = f => fs.readdirSync(state).filter(n => { try { return n.startsWith(`slot-${key(session, f)}-`) && Date.now() - fs.statSync(path.join(state, n)).mtimeMs < 30 * 60_000; } catch { return false; } });
  const deny = m => ({ deny: `The researcher's lock refused this: ${m}. Do not look for another way round.` });
  if (event === 'PostToolUse') { // a helper has finished: its places close
    const type = arg.subagent_type, kind = SMALL[type] || (type ? 'research' : '');
    // In a terminal session it has only begun: helpers work in the background there, and the lead is told when they are done.
    if (input.tool_response?.isAsync || input.tool_response?.status === 'async_launched') { if (me && SMALL[type]) { (me.busy ||= {})[kind] = Date.now(); fs.writeFileSync(mineFile, JSON.stringify(me)); } return {}; }
    if (me && tool === 'Agent') for (const n of slots(low(me.dir))) if (!kind || n.includes(`-${kind}-`)) fs.rmSync(path.join(state, n), { force: true });
    return {};
  }
  if (HANDING.has(tool)) return {};
  const full = p => real(path.resolve(cwd || process.cwd(), String(p)));
  const own = [path.join(SCRIPTS, 'method.md'), path.join(SCRIPTS, '..', 'researcher.md'), path.join(os.homedir(), '.claude', 'agents', 'researcher.md')];
  const same = (a, b) => low(a) === low(real(b));
  const small = SMALL[input.agent_type];
  if (small) {
    const t = arg.file_path || arg.path ? full(arg.file_path || arg.path) : '';
    const dir = t && path.basename(path.dirname(t)).toLowerCase() === 'pages' ? path.dirname(path.dirname(t)) : t && path.dirname(t);
    const started = d => !!d && slots(low(d)).some(n => n.includes(`-${small}-`));
    const name = path.basename(t), top = started(dir) && low(path.dirname(t)) === low(dir);
    if (small === 'support') {
      if (tool === 'Read' && arg.file_path && top && low(name) === 'support-ask.md') return {};
      if (tool === 'Write' && arg.file_path && top && DELIVERED.support.test(name)) return {};
      return deny('a support check only reads support-ask.md and writes support-<n>.jsonl, in the folder the researcher started it for');
    }
    const page = started(dir) && low(path.dirname(t)) === low(path.join(dir, 'pages')) && !/\.raw$/i.test(name);
    const paper = top && (/^(brief\.md|claims\.jsonl|sources\.jsonl|report\.md)$/i.test(name) || DELIVERED.challenge.test(name));
    if (tool === 'Read' && arg.file_path && (page || paper)) return {};
    if (tool === 'Grep' && arg.path && !arg.file_path && (page || paper || (name.toLowerCase() === 'pages' && started(path.dirname(t))))) return {};
    if (tool === 'Write' && arg.file_path && top && DELIVERED.challenge.test(name)) return {};
    return deny('a challenger reads only brief.md, claims.jsonl, sources.jsonl, report.md and pages/, and writes only challenge-<n>.md');
  }
  // Files the brief names, inside the house. Fixed at the first look at the web, so no page can add one.
  const named = () => {
    if (me.named) return me.named;
    let brief = ''; try { brief = fs.readFileSync(path.join(me.dir, 'brief.md'), 'utf8'); } catch { return []; }
    const found = [...brief.matchAll(/`([A-Za-z]:[\\/][^`\r\n]{1,300})`|([A-Za-z]:[\\/][^\s`"'<>|*?]{1,300})/g)].map(m => (m[1] || m[2]).replace(/[.,;:)\]]+$/, ''));
    return found.map(full).filter(f => inside(f, real(LANDS)) && fs.existsSync(f) && fs.statSync(f).isFile());
  };
  const webSeen = () => { if (me && !me.named) { me.named = named(); fs.writeFileSync(mineFile, JSON.stringify(me)); } };
  const readable = p => {
    const t = full(p);
    if (/\.raw$/i.test(t)) return false; // downloads are opened by the fetcher alone
    if (own.some(o => same(t, o)) || [SCRIPTS, path.join(LANDS, 'rules'), path.join(LANDS, 'library')].some(r => inside(t, real(r)))) return true;
    if (session && inside(t, path.join(os.homedir(), '.claude', 'projects')) && low(t).includes(low(path.sep + session + path.sep + 'tool-results' + path.sep))) return true; // long outputs Claude Code saved
    if (path.basename(t) === 'INDEX.md' && path.basename(path.dirname(t)).toLowerCase() === 'research') {
      // There may be none yet. An empty one saves the role an error.
      const room = path.dirname(path.dirname(t));
      if (!fs.existsSync(t) && inside(room, path.join(real(LANDS), 'rooms')) && fs.existsSync(room)) { fs.mkdirSync(path.dirname(t), { recursive: true }); try { fs.writeFileSync(t, '', { flag: 'wx' }); } catch { /* another writer made it */ } }
      return true;
    }
    return !!me && (inside(t, me.dir) || named().some(f => low(f) === low(t)));
  };
  if (tool === 'Read') return arg.file_path && readable(arg.file_path) ? {} : deny(`reading ${arg.file_path} is not part of this investigation: only your research folder, the method, the library and files the brief names${me ? '' : ' (open your research folder first)'}`);
  if (tool === 'Grep') return arg.path && readable(arg.path) ? {} : deny('Grep needs a "path" inside the research folder, the library or the method');
  if (tool === 'Bash') {
    const w = words(arg.command);
    if (!w || w[0] !== 'node' || !w[1]) return deny(`only one plain command, node "${path.join(SCRIPTS, '<script>.mjs').replace(/\\/g, '/')}" ... with addresses in single quotes`);
    const name = ALLOWED.find(n => low(full(w[1])) === low(real(path.join(SCRIPTS, n + '.mjs'))));
    if (!name) return deny(`only these scripts may run: ${ALLOWED.join(', ')}`);
    if (arg.run_in_background) return deny('run it in the foreground');
    if (name === 'validate' && w[2] === '--selftest') return {};
    const given = w[2] && path.resolve(cwd || process.cwd(), w[2]); // as the script will see it
    const bad = badFolder(given); if (bad) return deny(bad);
    const dir = real(given);
    if (name === 'open') {
      if (me && low(me.dir) !== low(dir) && agent) return deny(`this investigation already has its folder, ${me.dir}. One folder per investigation`);
      if (inside(dir, real(SCRIPTS)) || inside(dir, path.join(real(LANDS), 'rules')) || inside(dir, path.join(real(LANDS), 'library')) || inside(dir, path.join(os.homedir(), '.claude'))) return deny('that is not a place for research');
      if (!me || low(me.dir) !== low(dir)) {
        let helper = false; // a newly spawned helper takes one of the places its lead made for this folder
        const free = (agent ? slots(low(dir)) : []).filter(n => n.includes('-research-') && n.endsWith('.free'));
        for (const n of free) { try { fs.renameSync(path.join(state, n), path.join(state, n.replace('.free', '.taken'))); helper = 'research'; break; } catch { /* another helper took it */ } }
        fs.writeFileSync(mineFile, JSON.stringify({ dir, helper, research: 0, challenge: 0, support: 0 }));
      }
      return {};
    }
    if (!me) return deny('open your research folder first: node .../open.mjs <folder>');
    if (low(dir) !== low(me.dir)) return deny(`your research folder is ${me.dir}, not ${dir}`);
    if (me.helper && name === 'offer') return deny('a helper does not offer facts');
    if (name === 'fetch') webSeen();
    return {};
  }
  if (!me) return deny('open your research folder first: node .../open.mjs <folder>');
  if (tool === 'WebSearch') { webSeen(); fs.appendFileSync(path.join(me.dir, 'searches.log'), `${localStamp()} ${String(arg.query).replace(/\s+/g, ' ')}\n`); return {}; }
  if (tool === 'Write' || tool === 'Edit') {
    const t = arg.file_path ? full(arg.file_path) : '', name = path.basename(t);
    if (!t || low(path.dirname(t)) !== low(me.dir)) return deny(`files are written only directly in ${me.dir} (never in pages/)`);
    if (!/^[A-Za-z0-9][\w.-]*\.(md|jsonl|json)$/.test(name) || /^(claude|agents|soul|skill)(\.|$)/i.test(name)) return deny(`${name}: only .md, .json and .jsonl notes`);
    if (/^support-/i.test(name)) return deny('the support verdicts are written only by the helper that checks, never by the one who made the claims');
    if (me.helper === 'research') return deny('a helper returns its findings in its answer and writes nothing');
    return {};
  }
  if (tool === 'Agent') {
    if (me.helper) return deny('a helper does not start helpers');
    const type = arg.subagent_type, kind = SMALL[type] || (type === 'researcher' ? 'research' : '');
    if (!kind) return deny('helpers are "researcher" (research), "evidence-checker" (support check) or "challenger", which carry the same lock');
    // Terminal sessions do not offer this setting at all, so only a wish for the background is refused.
    if (![undefined, false, 'false'].includes(arg.run_in_background)) return deny('set run_in_background to false, or leave it out');
    if (arg.isolation) return deny('no isolation');
    if (kind === 'research') {
      if (/^(support|challenge)/i.test(arg.description || '')) return deny('a support check is an "evidence-checker" and a challenge is a "challenger", not a researcher');
      if (arg.model !== 'haiku') return deny('research helpers run on model "haiku"');
      if (me.research >= 3) return deny('at most 3 research helper(s) per investigation');
      me.research++;
    } else {
      if (arg.model && !(kind === 'support' && arg.model === 'haiku')) return deny(`leave "model" out: ${type} has its own`);
      const prompt = low(String(arg.prompt).trim().replace(/\\/g, '/').replace(/\/+$/, ''));
      if (prompt !== low(me.dir.replace(/\\/g, '/'))) return deny(`${type} gets the folder path as its whole prompt, nothing added: ${helperPrompt(me.dir)}`);
      const now = delivered(me.dir, kind), last = (me.last ||= {})[kind], empty = (me.empty ||= {});
      if (last) { // what came of the one before
        if (me.busy?.[kind] > Date.now() - 5 * 60_000 && !now.some(x => !last.includes(x))) return deny(`the ${type} you started is still at work: end your turn with the word "waiting", and go on when you are told that it is done`);
        if (me.busy) delete me.busy[kind];
        if (now.some(x => !last.includes(x))) { me[kind]++; empty[kind] = 0; } else empty[kind] = (empty[kind] || 0) + 1;
      }
      const max = kind === 'challenge' ? 1 : 3;
      if (me[kind] >= max) return deny(`at most ${max} ${kind} helper(s) per investigation`);
      if (empty[kind] >= 2) return deny(`two ${type} helpers in a row delivered no verdict: stop trying, hand over as failed and say so`);
      me.last[kind] = now;
    }
    me.started = (me.started || 0) + 1; fs.writeFileSync(mineFile, JSON.stringify(me));
    fs.writeFileSync(path.join(state, `slot-${key(session, low(me.dir))}-${kind}-${me.started}.free`), '');
    return {};
  }
  return deny(`the tool ${tool} is not part of this role`);
}
if (isMain(import.meta.url)) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8')), r = decide(input);
    if (r.deny) { process.stderr.write(r.deny); process.exitCode = 2; }
    // In "Ask for approval" a silent hook would raise a prompt for work this lock has already judged.
    else if (input.permission_mode === 'default' && input.hook_event_name === 'PreToolUse') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: 'the researcher\'s own work' } }));
  } catch (e) { process.stderr.write('The researcher\'s lock could not judge this call, so it is refused: ' + e.message); process.exit(2); }
}
