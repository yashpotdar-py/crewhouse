// Stops keys and passwords from reaching the backup. Never prints what it found, only where.
//   node gates/key-check.mjs              every file Git tracks or has staged, as it is staged
//   node gates/key-check.mjs --range A..B every version of every file in those commits (used before a push)
import { execFileSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
const git = (args, opt = {}) => execFileSync('git', args, { maxBuffer: 1 << 28, ...opt });
const NAMED = /\b[\w-]*(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*([:=]\s*["']?(?!\s|<|\$|\{|process\.|os\.|env)[^\s"'<>]{12,})/gi;
// Code that only names a password (event.target.value, clientSecret): unquoted, set off by a space, no digit, and dotted, called or camelCase.
const CODE = /^[:=]\s+(?=[^\d]*$)[A-Za-z_$][\w$]*(?:[.([][^\s]*|[a-z][A-Z][\w$]*[^\s]*)$/;
export const SHAPES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{16,}/], ['OpenAI-style key', /\bsk-(proj-|or-)?[A-Za-z0-9_-]{24,}/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/], ['AWS key', /\b(AKIA|ASIA)[A-Z0-9]{16}\b/], ['Google key', /\bAIza[A-Za-z0-9_-]{35}/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/], ['Groq key', /\bgsk_[A-Za-z0-9]{30,}/], ['NVIDIA key', /\bnvapi-[A-Za-z0-9_-]{30,}/], ['Linear key', /\blin_(api|oauth)_[A-Za-z0-9]{30,}/],
  ['Tailscale key', /\btskey-[a-z]+-[A-Za-z0-9-]{10,}/], ['Telegram bot token', /\b\d{8,10}:AA[A-Za-z0-9_-]{32,}/], ['Orca pairing link', /orca:\/\/pair\S{12,}/], ['web token', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./],
  ['password in a link', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:(?!(?:password|passwd|secret|example|changeme)@)[^\s:@/]{6,}@/i],
  ['password or secret', { test: t => [...t.matchAll(NAMED)].some(m => !CODE.test(m[1])) }] ];
// The real values on this computer, so a key of an unknown shape is caught too.
export const real = Object.entries(process.env).filter(([k, v]) => /TOKEN|SECRET|PASSWORD|API_?KEY/i.test(k) && !/^ORCA_/.test(k) && v && v.length >= 16);
const found = [];
function look(buf, name) {
  const named = SHAPES.find(([, re]) => re.test(name)) || real.find(([, v]) => name.includes(v)); if (named) name = '(name not shown)', found.push(`a file name looks like it holds a key (${named[0]})`);
  if (/(^|\/)(\.env(\..+)?|id_(rsa|ed25519|ecdsa))$|\.(pem|key|pfx|p12|ppk)$/i.test(name)) found.push(`${name}: a key file`);
  const text = buf.toString('latin1').replace(/\0/g, ''); for (const [k, v] of real) if (text.includes(v)) found.push(`${name}: holds the real value of ${k}`);
  text.split('\n').forEach((l, i) => { for (const [what, re] of SHAPES) if (re.test(l)) { found.push(`${name}:${i + 1}: looks like a ${what}`); break; } });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
const a = process.argv.slice(2);
try {
  if (a[0] === '--range' && a[1]) {
    const seen = new Set(), range = a[1].split(' ');
    for (const c of git(['rev-list', ...range]).toString().split('\n').filter(Boolean)) look(git(['cat-file', 'commit', c]), `the message of commit ${c.slice(0, 7)}`);
    // Named tags carry a message of their own, which travels with a push.
    for (const x of range.map(x => x.split('..').pop()).filter(x => x && x[0] !== '^')) { try { if (git(['cat-file', '-t', x], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() === 'tag') look(git(['cat-file', 'tag', x]), 'the message of a tag'); } catch { /* not a single object */ } }
    for (const c of git(['rev-list', ...range]).toString().split('\n').filter(Boolean)) {
        const parts = git(['diff-tree', '--root', '-m', '-r', '-z', '--no-commit-id', '--diff-filter=AMRCT', '--no-renames', c]).toString().split('\0');
        for (let i = 0; i + 1 < parts.length; i += 2) {
          const m = parts[i].match(/^:\d+ (\d+) \w+ (\w+) \w/); if (!m) throw new Error('unreadable commit');
          if (m[1] === '160000' || seen.has(m[2] + parts[i + 1])) continue; seen.add(m[2] + parts[i + 1]);
          look(git(['cat-file', 'blob', m[2]]), parts[i + 1]); }
    }
  } else if (!a.length) {
    for (const r of git(['ls-files', '-s', '-z']).toString().split('\0').filter(Boolean)) { const m = r.match(/^(\d+) (\w+) \d\t([\s\S]+)$/); if (m[1] !== '160000') look(git(['cat-file', 'blob', m[2]]), m[3]); }
  } else { console.error('Not understood.'); process.exit(2); }
} catch (e) { console.error('KEY CHECK could not finish, so nothing is sent: ' + String(e.message).split('\n')[0]); process.exit(1); }
if (found.length) { console.log(`SEALED: ${found.length} possible key(s) found. Nothing was sent.\n- ` + found.slice(0, 20).join('\n- ')); process.exit(1); }
console.log('no keys found');
}
