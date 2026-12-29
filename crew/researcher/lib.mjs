// Shared by the researcher's scripts: paths, the ledger, saved pages and quote matching.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';

export const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
export const LANDS = process.env.HOUSE_ROOT || path.resolve(SCRIPTS, '..', '..');
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const low = p => (process.platform === 'win32' ? p.toLowerCase() : p);
export const inside = (child, parent) => low(child) === low(parent) || low(child).startsWith(low(parent).replace(/[\\/]+$/, '') + path.sep);

// Absolute path with junctions and links followed, as far as the path exists.
export function real(p) {
  let head = path.resolve(p); const tail = [];
  while (!fs.existsSync(head) && path.dirname(head) !== head) { tail.unshift(path.basename(head)); head = path.dirname(head); }
  return path.join(fs.realpathSync.native(head), ...tail);
}
// An investigation folder is always <anything>/research/<slug>. Returns the reason if it is not.
export function badFolder(dir) {
  if (!dir) return 'no research folder was given';
  if (/^[\\/]{2}/.test(path.resolve(dir))) return 'network paths are not allowed';
  const d = real(dir);
  if (path.basename(path.dirname(d)).toLowerCase() !== 'research') return 'the research folder must be <somewhere>/research/<slug>';
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(path.basename(d))) return 'the slug may hold only lower-case letters, digits and dashes';
  return null;
}
export function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) { try { fs.renameSync(tmp, file); return; } catch (e) { if (i > 40) { fs.rmSync(tmp, { force: true }); throw e; } sleep(25); } }
}
export const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function withLock(dir, fn) {
  const lock = dir + '.lock';
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 30000) { fs.rmdirSync(lock); continue; } } catch { continue; }
      if (i > 400) throw new Error('could not get the lock ' + lock); sleep(25);
    }
  }
  try { return fn(); } finally { fs.rmdirSync(lock); }
}
export function localStamp(d = new Date()) {
  const p = n => String(Math.floor(Math.abs(n))).padStart(2, '0'); const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(o / 60)}:${p(o % 60)}`;
}
export function jsonl(file, errors) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { errors.push(`${path.basename(file)} is missing`); return []; }
  const out = [];
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try { const o = JSON.parse(l); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; out.push(o); }
    catch { errors.push(`${path.basename(file)} line ${i + 1} is not a JSON object`); }
  });
  return out;
}
export const bare = u => { try { const x = new URL(u); x.hash = ''; return x.href; } catch { return String(u); } };
// Every page saved in this folder by fetch.mjs, readable or not.
export function pages(dir) {
  const d = path.join(dir, 'pages'); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => /^p-[0-9a-f]+(-\d+)?\.json$/.test(f)).map(f => { try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { return null; } }).filter(Boolean);
}
// The readable copies of one address. A copy changed after it was saved does not count.
export function textsFor(dir, url, all = pages(dir)) {
  const u = bare(url);
  return all.filter(p => p.ok && (bare(p.url) === u || bare(p.final) === u)).flatMap(p => {
    try { const t = fs.readFileSync(path.join(dir, 'pages', p.id + '.txt'), 'utf8'); return sha(t) === p.sha256 ? [t] : []; } catch { return []; }
  });
}
// The only forgiveness a quote gets: whitespace, typographic quote marks, and Unicode's two spellings of one letter.
export const norm = s => String(s).normalize('NFC').replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"').replace(/\s+/g, ' ').trim();
export const tooShort = q => { const n = norm(q); return n.length < (/\d/.test(n) ? 4 : 12); };
const word = c => c !== undefined && /[\p{L}\p{N}]/u.test(c);
// A quote may show that something was left out: "... the rest of the sentence".
const DOTS = '(?:\\.\\.\\.|\\[\\.\\.\\.\\])';
export const unify = s => norm(s).replace(/\u2026/g, '...');
export const marked = q => new RegExp('^' + DOTS).test(unify(q));
const core = q => unify(q).replace(new RegExp('^' + DOTS + '\\s*'), '').replace(new RegExp('\\s*' + DOTS + '$'), '');
const blocks = text => String(text).split(/\n[ \t]*\n/).map(unify).filter(Boolean);
// Every place the quote stands whole inside one block (paragraph, list item, table row).
function occurrences(list, quote) {
  const q = core(quote), out = []; if (!q) return out;
  list.forEach((b, block) => {
    for (let i = b.indexOf(q); i >= 0; i = b.indexOf(q, i + 1)) {
      const a = b[i - 1], z = b[i + q.length];
      // not the middle of a word, and not the tail or head of a bigger number (000 in 1,000)
      if (word(q[0]) && (word(a) || (/\d/.test(q[0]) && /[.,]/.test(a || '') && /\d/.test(b[i - 2] || '')))) continue;
      if (word(q.at(-1)) && (word(z) || (/\d/.test(q.at(-1)) && /[.,]/.test(z || '') && /\d/.test(b[i + q.length + 1] || '')))) continue;
      out.push({ block, i, end: i + q.length });
    }
  });
  return out;
}
export const hasQuote = (text, quote) => occurrences(blocks(text), quote).length > 0;
// Where sentences begin in a block. When unsure it finds too few, so that more of the sentence must be quoted.
const ABBR = /(?:^|[\s(\["'])(?:e\.g|i\.e|vs|cf|al|Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Fig|Figs|No|Nos|approx|ca|Inc|Ltd|Co|U\.S|U\.K|[A-Z])$/;
function starts(b) {
  const out = [0];
  for (const m of b.matchAll(/([.!?])(?:["')\]]|\^[\p{L}\p{N}]{1,4}|\[\d{1,3}\]){0,4} (?=["'([]?[\p{Lu}\p{N}])/gu))
    if (m[1] !== '.' || !ABBR.test(b.slice(Math.max(0, m.index - 8), m.index))) out.push(m.index + m[0].length);
  for (const m of b.matchAll(/(?:^| )\| |": ?"|<\/?[a-z0-9]{1,8}>/g)) out.push(m.index + m[0].length); // table cells, JSON values
  return [...new Set(out)].sort((x, y) => x - y);
}
const atStart = (b, i, s = starts(b)) => s.includes(i) || (/["'([]/.test(b[i - 1] || '') && s.includes(i - 1));
export function startsSentence(text, quote) {
  const list = blocks(text);
  return occurrences(list, quote).some(o => atStart(list[o.block], o.i));
}
// The whole sentence around a quote, one before and one after, and what the quote leaves out in front.
export function contextOf(text, quote) {
  const list = blocks(text), all = occurrences(list, quote); if (!all.length) return null;
  const o = all.find(x => atStart(list[x.block], x.i)) || all[0], b = list[o.block], s = starts(b);
  const from = atStart(b, o.i, s) ? o.i : Math.max(...s.filter(x => x <= o.i)), to = s.find(x => x >= o.end) ?? b.length;
  const page = /^\[page \d+\]$/;
  const near = step => { for (let k = o.block + step; list[k] !== undefined; k += step) if (!page.test(list[k])) { const t = starts(list[k]); return step < 0 ? list[k].slice(t.at(-1)) : list[k].slice(0, t[1] ?? list[k].length); } return ''; };
  const prev = from > 0 ? b.slice([...s].reverse().find(x => x < from) ?? 0, from) : near(-1);
  const next = to < b.length ? b.slice(to, s.find(x => x > to) ?? b.length) : near(1);
  const number = list.slice(0, o.block).reverse().find(x => page.test(x));
  const long = (t, keep) => t.length <= 900 ? t : keep < 0 ? '[...] ' + t.slice(-900) : t.slice(0, 900) + ' [...]';
  const sentence = to - from <= 2000 ? b.slice(from, to) : '[...] ' + b.slice(Math.max(from, o.i - 900), Math.min(to, o.end + 900)) + ' [...]';
  return { ...(number ? { page: +number.match(/\d+/)[0] } : {}), before: long(prev.trim(), -1), sentence: sentence.trim(), after: long(next.trim(), 1), left_out: b.slice(from, o.i).trim() };
}

// One line per investigation in research/INDEX.md, safe when two write at once.
export function updateIndex(dir, depth, status, date, { keep = false } = {}) {
  const index = path.join(path.dirname(dir), 'INDEX.md'), slug = path.basename(dir);
  let q = ''; try { q = (fs.readFileSync(path.join(dir, 'brief.md'), 'utf8').match(/objective\s*:?\**\s*(.+)/i) || [])[1] || ''; } catch { /* no brief yet */ }
  const line = [slug, depth || '-', status || '-', String(date || localStamp()).slice(0, 10), q.replace(/[|\r\n]+/g, ' ').trim().slice(0, 160) || '-'].join(' | ');
  withLock(index, () => {
    let old = []; try { old = fs.readFileSync(index, 'utf8').split(/\r?\n/).filter(Boolean); } catch { /* first */ }
    if (keep && old.some(l => l.startsWith(slug + ' |'))) return;
    writeAtomic(index, [...old.filter(l => !l.startsWith(slug + ' |')), line].join('\n') + '\n');
  });
}
export const tmpBase = () => process.env.RESEARCH_GUARD_DIR || path.join(os.tmpdir(), 'house-research-guard');
export const isMain = url => process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url);
