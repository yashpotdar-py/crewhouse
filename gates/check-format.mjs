// Checks a ticket, lesson, journal or role file against rules/formats.
// Usage: node check-format.mjs <ticket|lesson|journal|role> <file>   Exit 0 = good, 1 = problems, 2 = wrong use
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
export const EVENTS = 'opened approved started step checked returned passed served learned waiting answered reminded stalled nudged stepped-in sealed quota backup cancelled'.split(' ');
const STAGES = 'note ready plan work check served learned waiting cancelled'.split(' ');
const ROLE = ['Who you are', 'What you receive', 'What you hand back', 'What you may touch', 'What you never do', 'When to stop and ask'];
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export function head(text) {
  const m = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const h = {}; for (const l of m[1].split('\n')) { const k = l.match(/^([\w-]+):\s*(.*)$/); if (k) h[k[1]] = k[2].trim(); }
  return { h, body: m[2] };
}
const need = (h, keys, out) => keys.forEach(k => { if (!h[k]) out.push(`missing "${k}"`); });
const oneOf = (h, k, list, out) => { if (h[k] && !list.includes(h[k])) out.push(`"${k}" is "${h[k]}", must be one of: ${list.join(', ')}`); };
export function checks(body) {
  // Under "## Done means" every line that is not blank is a check, written exactly. Elsewhere, anything that looks
  // like a checkbox counts too. One written another way is an error, never silently skipped.
  let done = false;
  return body.split('\n').filter(l => {
    if (/^## /.test(l)) { done = /^## Done means\s*$/.test(l); return false; }
    return l.trim() !== '' && (done || /^\s*([-*+]|\d+[.)])\s*\[\s*[^\]\s]?\s*\]/.test(l));
  }).map(l => {
    const m = l.match(/^- \[([ x])\] (\d+)\. (.+?) \| proof: (\S+)\s*$/);
    return m ? { ticked: m[1] === 'x', n: +m[2], text: m[3], proof: m[4] } : { bad: l };
  });
}
export function check(kind, file) {
  const out = []; let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return ['cannot read the file']; }
  if (kind === 'journal') {
    text.split(/\r?\n/).forEach((l, i, a) => {
      if (!l && i === a.length - 1) return; const at = `line ${i + 1}: `; let e;
      try { e = JSON.parse(l); } catch { out.push(at + 'not valid JSON'); return; }
      if (e === null || typeof e !== 'object' || Array.isArray(e)) { out.push(at + 'not an object'); return; }
      for (const k of ['at', 'room', 'ticket', 'who', 'event', 'note']) if (typeof e[k] !== 'string' || !e[k]) out.push(at + `missing "${k}"`);
      if (e.at && (!/T.*([+-]\d\d:\d\d|Z)$/.test(e.at) || Number.isNaN(Date.parse(e.at)))) out.push(at + 'time needs a date and an offset');
      if (e.event && !EVENTS.includes(e.event)) out.push(at + `unknown event "${e.event}"`);
      if ((e.note || '').length > 200) out.push(at + 'note is over 200 characters');
    }); return out;
  }
  const p = head(text); if (!p) return ['no --- head at the top']; const { h, body } = p;
  if (kind === 'ticket') {
    need(h, ['ticket', 'title', 'stage', 'size', 'kind', 'for', 'from', 'round'], out);
    oneOf(h, 'stage', STAGES, out); oneOf(h, 'size', ['small', 'normal', 'large'], out); oneOf(h, 'kind', ['others', 'own'], out);
    if (h.ticket && !/^[a-z0-9-]+-\d+$/.test(h.ticket)) out.push('"ticket" must look like room-12');
    if (h.from && !/^(chat|issue #\d+)$/.test(h.from)) out.push('"from" must be chat or issue #<n>');
    if (h.round && !/^\d+$/.test(h.round)) out.push('"round" must be a number');
    if (!/^## Wanted\s*\n(?!## )\s*\S/m.test(body.replace(/\n{2,}/g, '\n'))) out.push('"## Wanted" is empty or missing');
    const c = checks(body); if (!c.length && !['note', 'ready', 'plan', 'waiting', 'cancelled'].includes(h.stage)) out.push('no "done means" checks');
    c.forEach((x, i) => { if (x.bad) out.push(`check not readable: ${x.bad}`); else if (x.n !== i + 1) out.push(`check ${x.n} is out of order`);
      else if (!/^proof\//.test(x.proof) || x.proof.includes('..')) out.push(`check ${x.n}: proof must be a file inside proof/`); });
  } else if (kind === 'lesson') {
    need(h, ['id', 'kind', 'status', 'learned', 'check-after', 'from', 'applies-when'], out);
    oneOf(h, 'kind', ['lesson', 'fact'], out); oneOf(h, 'status', ['offered', 'active', 'replaced', 'withdrawn'], out);
    for (const k of ['learned', 'check-after']) if (h[k] && !isDate(h[k])) out.push(`"${k}" is not a date`);
    if (h.id && h.id !== path.basename(file, '.md')) out.push('"id" and file name differ');
    if (h.status === 'replaced' && !h['replaced-by']) out.push('replaced, but not by which one');
    for (const s of ['What happened', 'Lesson', 'Proof']) if (!new RegExp(`\\*\\*${s}:\\*\\*[ \\t]*\\S`).test(body)) out.push(`"${s}" is empty or missing`);
  } else if (kind === 'role') {
    need(h, ['name', 'description', 'model', 'effort'], out); oneOf(h, 'effort', ['low', 'medium', 'high'], out); if (h.name && h.name !== path.basename(file, '.md')) out.push('"name" and file name differ');
    const got = [...body.matchAll(/^## (.+)$/gm)].map(m => m[1].trim()); if (got.join('|') !== ROLE.join('|')) out.push(`headings must be: ${ROLE.join(', ')}`);
    body.split(/^## .+$/m).slice(1).forEach((s, i) => { if (!s.trim()) out.push(`"${got[i]}" is empty`); });
    const w = text.split(/\s+/).filter(Boolean).length; if (w > 700) out.push(`${w} words, 700 at most`);
  } else return ['unknown kind'];
  return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kind, file] = process.argv.slice(2);
  if (!['ticket', 'lesson', 'journal', 'role'].includes(kind) || !file) { console.error('Usage: node check-format.mjs <ticket|lesson|journal|role> <file>'); process.exit(2); }
  const out = check(kind, file); if (out.length) { console.log('NOT GOOD\n- ' + out.join('\n- ')); process.exit(1); } console.log('GOOD');
}
