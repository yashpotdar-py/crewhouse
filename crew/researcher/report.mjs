// The gates on report.md: what it cites, what it calls established, and every quotation in it.
import fs from 'node:fs'; import path from 'node:path';
import { bare, unify } from './lib.mjs';

const CITE = /\[((?:[CS]\d+)(?:\s*[,;]\s*[CS]\d+)*)\]/g;
const cites = t => [...t.matchAll(CITE)].flatMap(m => m[1].split(/\s*[,;]\s*/));
const STRENGTH = /\b(established|strongly supported|proven|confirmed)\b/i;
const NEGATED = /\b(not|no|never|nothing|none|cannot|to be|whether|if|neither|nor|n't)\b[^.;:\n]{0,40}?\b(established|strongly supported|proven|confirmed)\b/gi;
const HEAD = /^(#{1,6}\s|\s*\*\*[^*]+\*\*:?\s*$)/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every quotation, in any style, is a stored quote or the user's own question.
function quotations(report, allowed, err) {
  const forms = [...new Set(allowed.flatMap(a => [a, a.replace(/[.,;:]$/, '')]).filter(Boolean))].sort((a, b) => b.length - a.length);
  const strip = t => forms.reduce((s, a) => s.replace(new RegExp(`(["'])${esc(a)}[.,;:!?]?\\1`, 'g'), ' '), t);
  const no = (what, t) => err(`report.md has a quotation (${what}) that is neither a stored quote nor the question: "${t.slice(0, 90)}". Use quotation marks only around words stored in claims.jsonl`);
  if (/<(q|blockquote)\b/i.test(report)) no('HTML', report.match(/<(q|blockquote)\b[^\n]*/i)[0]);
  if (/[\u300C-\u300F\u2039\u203A\u301D-\u301F\uFF02\uFF07]/.test(report)) no('other quote marks', report.match(/[^\n]{0,30}[\u300C-\u300F\u2039\u203A\u301D-\u301F\uFF02\uFF07][^\n]{0,30}/)[0]);
  const rest = report.replace(/(?:^[ \t]*>.*(?:\n|$))+/gm, block => {
    const t = unify(block.replace(/^[ \t]*>/gm, ' ').replace(CITE, ' ')).replace(/^["'](.*)["']$/, '$1');
    if (t && !forms.includes(t)) no('blockquote', t);
    return '\n';
  });
  for (const p of rest.split(/\n[ \t]*\n|\n(?=[ \t]*(?:[-*|]|\d+\.|#)\s?)/)) {
    const left = strip(unify(p));
    const double = left.match(/[^"]{0,40}"[^"]{0,60}"?/); if (double) no('double quotes', double[0]);
    const single = left.match(/(?<![\p{L}\p{N}])'(?=[^\s'])(?:[^']|'(?=\p{L}))*?(?<=\S)'(?![\p{L}\p{N}])/u); if (single) no('single quotes', single[0]);
  }
}

export function checkReport({ report: given, dir, claims, sources, results, all, err }) {
  const report = given.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const ids = new Map(claims.map(c => [c.id, c])), byId = new Set(sources.map(s => s.id));
  const cited = new Set(cites(report));
  for (const x of cited) if (!(x[0] === 'C' ? ids.has(x) : byId.has(x))) err(`report.md cites unknown ${x}`);
  for (const h of ['Limits', 'Open questions']) if (!new RegExp(`^#{1,6}[ \\t]*(\\d+[.)]?[ \\t]*)?${h}\\b`, 'mi').test(report)) err(`report.md has no "${h}" heading`);

  let brief = ''; try { brief = fs.readFileSync(path.join(dir, 'brief.md'), 'utf8'); } catch { /* optional */ }
  const question = unify((brief.match(/objective\s*:?\**\s*(.+)/i) || [])[1] || '');
  const sections = report.split(/^(?=#{1,6}\s)/m);

  // The answer cites claims, those claims are marked as carrying it, and it adds no number of its own.
  const bottom = sections.find(s => /^#{1,6}\s*(\d+[.)]?\s*)?Bottom line/i.test(s));
  if (!bottom) err('report.md has no "Bottom line" heading');
  else {
    const body = bottom.slice(bottom.indexOf('\n') + 1), on = cites(body).filter(x => ids.has(x)).map(x => ids.get(x));
    if (!on.length) err('the Bottom line cites no claim');
    for (const c of on) if (c.load_bearing !== true && c.type !== 'unknown') err(`claim ${c.id} carries the Bottom line, so it is load_bearing: true`);
    const digits = t => (unify(t).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(\.\d+)?/g) || []);
    const have = new Set(digits([question, ...on.map(c => c.text), ...on.flatMap(c => [c.quote || {}].flatMap(q => Object.values(q).flat()))].join(' ')));
    const extra = digits(body.replace(CITE, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/^\s*\d+[.)]\s/gm, ' ')).filter(n => !have.has(n));
    if (on.length && extra.length) err(`the Bottom line gives number(s) ${[...new Set(extra)].join(', ')} found in none of the claims it cites`);
  }

  // "Established" and the like stand only over claims recorded that high; an attribution never is.
  const stored = results.filter(r => r.result === 'FOUND').map(r => unify(r.quote));
  const judge = (ref, where) => {
    const list = cites(ref).filter(x => ids.has(x)).map(x => ids.get(x));
    if (!list.length) return err(`report.md says "${where}" without citing the claims it means`);
    for (const c of list) {
      if (c.type === 'attribution') err(`report.md says "${where}" over ${c.id}, an attribution: that only shows someone said it`);
      else if (!['established', 'strongly supported'].includes(c.label)) err(`report.md says "${where}" over ${c.id}, which is recorded as "${c.label}"`);
    }
  };
  const lines = stored.reduce((t, q) => t.split(q).join(' '), report.replace(/[\u201C\u201D]/g, '"')).split('\n');
  let skip = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) skip = /sources\s*$/i.test(line);
    if (skip) continue;
    const word = line.replace(NEGATED, ' ').match(STRENGTH)?.[0]; if (!word) continue;
    let end = i + 1; while (end < lines.length && !HEAD.test(lines[end])) end++;
    if (HEAD.test(line)) {
      const body = lines.slice(i + 1, end).join('\n').trim();
      if (body && !/^[-*\s]*(none|nothing)\b[^\n]*$/i.test(body)) judge(line + body, word);
    } else {
      let start = i; while (start > 0 && !HEAD.test(lines[start - 1])) start--;
      judge(cites(line).length ? line : lines.slice(start, end).join('\n'), word);
    }
  }

  const known = new Set(sources.flatMap(s => [bare(s.url), ...all.filter(p => bare(p.url) === bare(s.url)).map(p => bare(p.final))]));
  const tried = new Set(all.flatMap(p => [bare(p.url), bare(p.final)]));
  const limits = sections.filter(s => /^#+[ \t]*(\d+[.)]?[ \t]*)?(Limits|Open questions)/i.test(s)).join('\n');
  for (const m of report.matchAll(/https?:\/\/[^\s<>()\[\]"'`|]+/g)) {
    const u = bare(m[0].replace(/[.,;:!?*]+$/, ''));
    if (!known.has(u) && !(tried.has(u) && limits.includes(m[0]))) err(`report.md gives ${u}, which is not in sources.jsonl (an unread page may only be named under Limits or Open questions, and only if a fetch was tried)`);
  }
  quotations(report, [question, ...stored], err);
  return cited;
}
