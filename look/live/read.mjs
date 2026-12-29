// Reads the rooms' own files and tells the page what is going on. It only ever reads.
import fs from 'node:fs'; import path from 'node:path';

const text = f => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch { return ''; } };
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const word = s => s.charAt(0).toUpperCase() + s.slice(1);
const ROLES = ['advocate', 'researcher', 'planner', 'architect', 'designer', 'writer', 'engineer', 'reviewer'], MAKERS = ['designer', 'writer', 'engineer'];
export const KEEP = 14; // finished tickets shown per room
const LONG = 150;

// The crew writes for the next worker. Here one plain sentence is enough: no commit numbers, no file paths.
const PLAIN = [[/,? *\bsee \S+\.md\b/g, ''], [/,? *\b(STATUS|CREW|PERSON|BLOCKED)\b:?.*$/, ''], [/\b(before done, )?person\.md written\b.*/i, 'Wrote down who this is for'], [/\bperson(-verdict)?\.md\b/gi, (m, v) => v ? 'the verdict' : 'who it is for'], [/\b(plan|design|verdict|architecture|ticket|question|closing)\.md\b/gi, (m, w) => 'the ' + w.toLowerCase()], [/\bnode --test (\d+) of \1 pass/g, 'all $1 tests pass'], [/^redo-maker /, '']];
export function short(s) {
  let t = String(s).replace(/`/g, ''); for (const [a, b] of PLAIN) t = t.replace(a, b);
  t = t.replace(/\s*\([^()]*\)/g, '').replace(/\b(?:in |on |as |commit )?(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, '').replace(/\s+([,.;:])/g, '$1').replace(/,(?=[,.;:])/g, '').replace(/\s+/g, ' ').trim();
  const cut = /^.{16,}?(?=[.;] )/.exec(t); if (cut) t = cut[0];
  if (t.length > LONG) t = t.slice(0, LONG).replace(/\s+\S*$/, '') + '…';
  return t && word(t).replace(/[.,;:]$/, '');
}

const answers = body => (/^## Answers[ \t]*\n((?:(?!## ).*(?:\n|$))*)/m.exec(body)?.[1] || '').split('\n').map(l => /^- (?:\d{4}-\d\d-\d\d: )?(.*?\?)(?: \(.*?\))? -> (.*)$/.exec(l)).filter(Boolean).map(m => ({ q: m[1], a: m[2].replace(/^"([^"]*)".*$/, '$1') }));

// steps.md, line by line, as things that happened: { at, who, k, x }. who is a role, 'shard', 'you' or 'served'.
export function events(steps, { title = '', checks = 0, said = [], note = '', question = '', from = 0 } = {}) {
  const out = []; let at = from, maker = 'engineer', asked = 0, passed = new Set();
  const lines = steps.split('\n').map(l => /^(?:(\d{4}-\d\d-\d\d)(?: (\d\d:\d\d))? )?([a-z][a-z-]*)(?: r(\d+))?: (.*)$/.exec(l)).filter(Boolean);
  lines.forEach(([, day, time, name, r, more], n) => {
    if (day && time) at = new Date(`${day}T${time}`).getTime();
    const put = (who, k, x = '') => out.push({ at, who, k, x, ...(r && { r: +r }) }), last = out.at(-1);
    if (name === 'lead') {
      const [, what, rest = ''] = /^(\S+)(?: (.*))?$/.exec(more), [, role, end] = /^([a-z]+)-(back)$/.exec(what) || [];
      if (what === 'opened') put('shard', 'open', title);
      else if (what === 'calls') { const [to, how] = rest.split(' '); if (ROLES.includes(to) && !(last?.who === to && last.k === 'back')) { put(to, 'call', how || ''); passed = new Set(); } }
      else if (end) { if (MAKERS.includes(role)) maker = role; if (role === 'reviewer') passed = new Set(); if (n === lines.length - 1) put('shard', 'home'); }
      else if (what === 'again') put(maker, 'back', short(rest));
      else if (what.startsWith('redo-')) { const to = what.slice(5); put(to === 'maker' ? maker : ROLES.includes(to) ? to : 'shard', 'back', short(rest)); passed = new Set(); }
      else if (what === 'asked') put('you', 'ask', said[asked]?.q || question);
      else if (what === 'answered') put('shard', 'answer', short(said[asked++]?.a || ''));
      else if (what === 'served') put('served', 'served', note || title);
      else if (what === 'cancelled') put('served', 'dropped', note || title);
      return;
    }
    const who = ROLES.includes(name) ? name : 'shard';
    if (who === 'reviewer') {
      const c = /^check (\d+) (pass|fail)/.exec(more), v = /^verdict (PASS|FAIL)/.exec(more);
      if (c) { if (last?.k !== 'check') passed = new Set(); if (c[2] === 'pass') passed.add(c[1]); const x = `${passed.size} of ${Math.max(checks, passed.size)} checks passed so far`; if (last?.k === 'check') last.x = x; else put(who, 'check', x); return; }
      if (v) { if (last?.k === 'check') out.pop(); put(who, 'verdict', v[1] === 'PASS' ? `All ${checks || passed.size} checks passed` : 'Found something to repair'); return; }
    }
    if (more.trim()) put(who, 'say', short(more));
  });
  return out;
}

function ticket(dir, id, n) {
  const file = path.join(dir, 'ticket.md'), t = text(file), h = {}; if (!t) return null;
  for (const l of (/^---\n([\s\S]*?)\n---/.exec(t)?.[1] || '').split('\n')) { const m = /^(\w+): (.*)$/.exec(l); if (m) h[m[1]] = m[2]; }
  const ask = text(path.join(dir, 'question.md')).trim().split('\n').filter(Boolean), i = ask.findIndex(l => l.startsWith('- ')), question = i > 0 ? ask[i - 1] : '';
  const plan = text(path.join(dir, 'plan.md')), note = text(path.join(dir, 'closing.md')).split('\n')[0];
  const all = events(text(path.join(dir, 'steps.md')), { title: h.title, checks: (t.match(/^- \[[ x]\] \d+\./gm) || []).length, said: answers(t), note: short(note), question, from: mtime(path.join(dir, 'steps.md')) });
  const named = (/^\W*CREW:(.*)$/m.exec(plan)?.[1] || '').toLowerCase().match(/[a-z]+/g)?.filter(r => ROLES.includes(r)) || [], been = new Set(all.map(e => e.who));
  const want = new Set([...(h.size === 'small' ? [] : ['advocate', 'planner']), ...(named.length ? named : MAKERS.some(m => been.has(m)) ? [] : ['engineer']), 'reviewer']);
  const over = ['served', 'learned'].includes(h.stage) ? 'done' : h.stage === 'cancelled' ? 'dropped' : '';
  return { id, n, title: h.title || id, size: h.size, stage: h.stage, over, round: +h.round || 1, crew: ['shard', ...ROLES.filter(r => want.has(r) || been.has(r)), 'served'],
    ...(i > 0 && !over && { ask: { why: ask.slice(0, i - 1).join(' '), question, choices: ask.slice(i).map(l => l.slice(2)) } }), events: all };
}

// A ticket is read again only when one of its files has changed.
export function reader(house) {
  const cache = new Map(), files = ['ticket.md', 'steps.md', 'question.md', 'closing.md', 'plan.md'];
  return () => {
    const seen = new Set(), rooms = dirs(path.join(house, 'rooms')).map(id => {
      const at = path.join(house, 'rooms', id), charter = text(path.join(at, 'charter.md')); if (!charter && !fs.existsSync(path.join(at, 'tickets'))) return null;
      const list = dirs(path.join(at, 'tickets')).map(t => {
        const n = +(t.startsWith(`${id}-`) && t.slice(id.length + 1)); if (!n) return null;
        const dir = path.join(at, 'tickets', t), key = files.map(f => mtime(path.join(dir, f))).join(); seen.add(dir);
        if (cache.get(dir)?.key !== key) cache.set(dir, { key, it: ticket(dir, t, n) });
        return cache.get(dir).it;
      }).filter(Boolean), end = t => t.events.at(-1)?.at || 0;
      const open = list.filter(t => !t.over), closed = list.filter(t => t.over).sort((a, b) => end(b) - end(a)).slice(0, KEEP);
      return { id, name: id === 'research' ? 'Research' : word(id.replace(/-/g, ' ')), lead: /^Lead: *(.*)$/m.exec(charter)?.[1] || '', about: /^For: *(.*)$/m.exec(charter)?.[1] || '', cli: fs.existsSync(path.join(at, '.claude', 'settings.json')), tickets: [...open, ...closed].sort((a, b) => a.n - b.n) };
    }).filter(Boolean);
    for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
    return { rooms };
  };
}
