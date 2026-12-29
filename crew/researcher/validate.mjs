// The exact gates. Exit 0 = pass, 1 = errors, 2 = wrong use.
//   node validate.mjs <research folder> [--draft]     --draft skips the report
//   node validate.mjs --selftest
// PASS means the form is right and the quotes are real. It does NOT mean the conclusion is true: a script cannot
// see a source that is wrong, two sites copying one press release in other words, or a helper that judged badly.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { jsonl, pages, textsFor, norm, unify, bare, tooShort, sha, badFolder, updateIndex, isMain, localStamp } from './lib.mjs';
import { isDeepStrictEqual } from 'node:util';
import { checkQuotes, contexts, needsCheck, keyOf, verdicts, annotate, pending } from './quotes.mjs';
import { origins } from './origins.mjs';
import { checkReport } from './report.mjs';
export const PASS_MEANS = 'PASS means the form is right and the quotes are real, not that the conclusion is true.';

const L = {
  kind: ['primary', 'secondary', 'tertiary', 'practitioner', 'vendor', 'advocacy'],
  status: ['peer-reviewed', 'preprint', 'official', 'journalism', 'blog', 'forum', 'other'],
  type: ['fact', 'estimate', 'interpretation', 'opinion', 'hypothesis', 'unknown', 'attribution'],
  label: ['established', 'strongly supported', 'plausible', 'contested', 'speculative', 'unknown'],
  rubric: ['health', 'technical', 'history', 'news', 'product', 'finance', 'law', 'general'],
  depth: ['scout', 'standard', 'deep', 'decision'],
  state: ['active', 'blocked', 'done'],
};
const STRONG = ['established', 'strongly supported'];
const WEAK_KINDS = ['vendor', 'advocacy', 'practitioner'];
const HEDGE = /\b(may|might|could|possibly|perhaps|suggests?|suggested|preliminary|appears? to|seems? to|is thought to|are thought to|unclear|not yet)\b/i;
const numbers = s => (String(s).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(\.\d+)?/g) || []);
export function validate(dir, { draft = false } = {}) {
  const errors = [], warnings = [], err = m => errors.push(m);
  let state = {};
  try { state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { err('state.json is missing or not valid JSON'); }
  if (!L.depth.includes(state?.depth)) err(`state.json: depth must be one of ${L.depth.join(', ')}`);
  if (!L.state.includes(state?.status)) err(`state.json: status must be one of ${L.state.join(', ')}`);
  for (const k of ['updated', 'open_questions', 'protocol_version']) if (state?.[k] === undefined) err(`state.json: "${k}" is missing`);
  const depth = state?.depth;
  const sources = jsonl(path.join(dir, 'sources.jsonl'), errors), claims = jsonl(path.join(dir, 'claims.jsonl'), errors);
  const all = pages(dir), byId = new Map();
  for (const s of sources) {
    const at = `source ${s.id || '?'}:`;
    for (const k of ['id', 'url', 'kind', 'origin', 'accessed']) if (typeof s[k] !== 'string' || !s[k]) err(`${at} "${k}" is missing`);
    if (s.id && byId.has(s.id)) err(`${at} duplicate id`); byId.set(s.id, s);
    for (const k of ['kind', 'status']) if (s[k] && !L[k].includes(s[k])) err(`${at} ${k} "${s[k]}" is not allowed`);
    if (s.published && !/^(unknown|\d{4}(-\d{2}(-\d{2})?)?)$/.test(s.published)) err(`${at} published must be a date or "unknown"`);
    if (s.accessed && !/^\d{4}-\d{2}-\d{2}$/.test(s.accessed)) err(`${at} accessed must be YYYY-MM-DD`);
    if (s.url && !textsFor(dir, s.url, all).length) err(`${at} no saved readable copy of ${s.url}. Fetch it with fetch.mjs, or remove it: a page not read is not a source.`);
  }
  const results = checkQuotes(dir, sources, claims);
  if (!claims.length) err('the ledger is empty: an answer needs claims, and "not found" is a claim of type unknown');
  for (const r of results) {
    if (r.midway) err(`claim ${r.claim}: the quote for ${r.source} starts in the middle of a sentence. Left out: "${r.context.left_out.slice(0, 160)}". Quote from the start, or begin with "..."`);
    if (r.result !== 'FOUND') err(`claim ${r.claim}: quote for ${r.source} ${r.result}: "${r.quote.slice(0, 80)}"`);
    else if (tooShort(r.quote)) err(`claim ${r.claim}: quote for ${r.source} is too short to show anything: "${r.quote}"`);
  }
  const ids = new Set(), checked = verdicts(dir);
  for (const c of claims) {
    const at = `claim ${c.id || '?'}:`;
    if (!c.id) err(`${at} "id" is missing`); else if (ids.has(c.id)) err(`${at} duplicate id`); ids.add(c.id);
    for (const k of ['text', 'reason']) if (typeof c[k] !== 'string' || !c[k].trim()) err(`${at} "${k}" is missing`);
    for (const k of ['type', 'label', 'rubric']) if (!L[k].includes(c[k])) err(`${at} ${k} "${c[k]}" is not allowed`);
    if (typeof c.load_bearing !== 'boolean') err(`${at} load_bearing must be true or false`);
    if (!Array.isArray(c.sources)) { err(`${at} "sources" must be a list`); continue; }
    for (const s of c.sources) if (!byId.has(s)) err(`${at} cites unknown source ${s}`);
    for (const s of Object.keys(c.quote || {})) if (!c.sources.includes(s)) err(`${at} quotes ${s}, which is not in its sources`);
    if (!c.sources.length && !['unknown', 'hypothesis'].includes(c.type)) err(`${at} has no source. Only an unknown or a hypothesis may have none.`);
    if (c.type === 'unknown' && !['unknown', 'speculative'].includes(c.label)) err(`${at} an unknown cannot be labelled "${c.label}"`);
    const quoted = c.sources.filter(s => byId.has(s) && results.some(r => r.claim === c.id && r.source === s && r.result === 'FOUND'));
    const quotes = results.filter(r => r.claim === c.id && r.result === 'FOUND').map(r => norm(r.quote));
    const strong = STRONG.includes(c.label), hard = c.type === 'fact' || c.type === 'estimate';
    const seen = contexts(results, c.id);
    if (Object.keys(seen).length && !isDeepStrictEqual(c.context, seen)) err(`${at} the stored context is missing or not what the page says: run quotes.mjs`);
    if (c.load_bearing === false && checked.some(v => v.claim === c.id && v.key === keyOf(c, results) && v.verdict !== 'supported')) warnings.push(`${at} the support check refused this wording: leave the claim out, or say in the report that it is unchecked`);
    if (!draft && needsCheck(c, results)) {
      const key = keyOf(c, results), got = checked.filter(v => v.claim === c.id && v.key === key);
      const bad = got.find(v => v.verdict !== 'supported');
      const spare = '. If the answer does not need this claim: take it out of the Bottom line and set load_bearing false, or leave it out';
      if (!got.length) err(`${at} no support check of this wording: run quotes.mjs --ask and start the helper${spare}`);
      else if (bad) err(`${at} the support check answered "${bad.verdict}": ${String(bad.why || '').slice(0, 200)}. Change the claim to what the passage says${spare}`);
    }
    if (c.load_bearing === true && c.type === 'interpretation') {
      const on = Array.isArray(c.supports) ? c.supports : [];
      for (const id of on) if (!claims.some(x => x.id === id)) err(`${at} supports names unknown claim ${id}`);
      if (!on.some(id => claims.some(x => x.id === id && x.id !== c.id && !['interpretation', 'opinion', 'hypothesis'].includes(x.type) && x.sources?.length))) err(`${at} a load-bearing interpretation names no supporting claim: list sourced claims in "supports"`);
    }
    if (c.type === 'attribution' && quoted.length) {
      const miss = unsaid(c.text, quotes, quoted.map(id => byId.get(id)), all);
      if (miss.length) err(`${at} the attribution holds ${miss.join(', ')}, which its quote does not. It establishes only what was said.`);
    }
    if (c.type === 'attribution') {
      if (!quoted.length) err(`${at} an attribution needs a source and a quote from it`);
    } else {
      if (depth === 'scout' && strong) err(`${at} at scout depth nothing but an attribution goes above "plausible"`);
      if (depth !== 'scout' && c.load_bearing && hard && !quoted.length) err(`${at} a load-bearing ${c.type} needs a source and an exact quote`);
    }
    if (quoted.length && ((c.load_bearing && hard) || (strong && c.type !== 'attribution'))) {
      const have = new Set(quotes.flatMap(numbers)), miss = numbers(c.text).filter(n => !have.has(n));
      if (miss.length) err(`${at} number(s) ${miss.join(', ')} in the claim appear in none of its quotes`);
    }
    if (strong && c.type !== 'attribution') {
      const src = quoted.map(id => ({ ...byId.get(id), quotes: results.filter(r => r.claim === c.id && r.source === id && r.result === 'FOUND').map(r => norm(r.quote)) }));
      const single = c.single_origin_ok === true;
      if (!src.length) err(`${at} "${c.label}" with no quoted source`);
      else {
        if (single && !src.some(s => s.kind === 'primary')) err(`${at} single_origin_ok is only for a primary document such as a law, specification or dataset`);
        if (!single && origins(src, all) < 2) err(`${at} "${c.label}" needs two independent origins with quotes (one publisher, one work or the same words count once; a copy that does not say which work it is counts for nothing)`);
        if (src.every(s => WEAK_KINDS.includes(s.kind))) err(`${at} "${c.label}" rests only on vendor, advocacy or practitioner sources`);
        if (c.rubric === 'health' && src.every(s => s.status === 'preprint')) err(`${at} a health claim above "plausible" rests only on preprints`);
        if (quotes.every(q => HEDGE.test(q))) err(`${at} "${c.label}" but every quote is hedged (may, might, suggests ...)`);
        for (const s of src) if (!s.published || s.published === 'unknown') warnings.push(`${at} strong label with undated source ${s.id}`);
      }
    }
  }
  if (!draft) {
    let report = null; try { report = fs.readFileSync(path.join(dir, 'report.md'), 'utf8'); } catch { err('report.md is missing'); }
    if (report !== null) {
      const cited = checkReport({ report, dir, claims, sources, results, all, err });
      for (const c of claims) if (c.load_bearing && !cited.has(c.id)) warnings.push(`claim ${c.id} is load-bearing but the report never cites it`);
      if (depth === 'decision' && !fs.readdirSync(dir).some(f => /^challenge-.*\.md$/.test(f))) warnings.push('decision depth with no challenge-*.md: the recommendation was not independently challenged');
    }
  }
  let searches = 0; try { searches = fs.readFileSync(path.join(dir, 'searches.log'), 'utf8').split('\n').filter(Boolean).length; } catch { /* none */ }
  return { errors, warnings, state, claims, sources, counts: { searches, fetched: all.filter(p => p.ok).length, failed: all.filter(p => !p.ok).length, claims: claims.length } };
}

// Numbers and names in "X says ..." that the quoted words do not hold. The speaker's own name may come from the
// source's title, address or date.
const COMMON = new Set('I A An The This That These Those It Its In On At According As Of And Or But For He She They We No Not'.split(' '));
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
function unsaid(text, quotes, list, all) {
  const about = list.flatMap(s => [s.title, s.url, s.origin, /^\d{4}-\d\d/.test(s.published) ? MONTHS[+s.published.slice(5, 7) - 1] : '', s.published, ...all.filter(p => bare(p.url) === bare(s.url)).map(p => p.title)]);
  const claim = unify(text).replace(/\[?\b[SC]\d+\b\]?/g, '');
  const have = new Set(numbers([...quotes, ...list.map(s => s.published), ...about.slice(0, 0)].join(' ')));
  const said = unify([...quotes, ...about].join(' ')).toLowerCase();
  const out = numbers(claim).filter(n => !have.has(n));
  for (const m of claim.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}'-]*/gu)) {
    const w = m[0].replace(/'s$|'$|-$/, ''), first = m.index === 0 || /[.!?:] $/.test(claim.slice(0, m.index));
    if (COMMON.has(w) || (first && !/\p{Lu}.*\p{Lu}/u.test(w))) continue;
    if (!new RegExp(`(?<![\\p{L}\\p{N}])${w.toLowerCase().replace(/s$/, '')}`, 'u').test(said)) out.push(w);
  }
  return [...new Set(out)];
}

// A small invented investigation that passes, for --selftest and the tests.
export function sample(dir) {
  const save = (name, data) => fs.writeFileSync(path.join(dir, name), typeof data === 'string' ? data : data.map(x => JSON.stringify(x)).join('\n') + '\n');
  fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
  const page = (n, url, text) => { const id = `p-00000000000${n}`; save(`pages/${id}.txt`, text); save(`pages/${id}.json`, JSON.stringify({ id, url, final: url, accessed: localStamp(), ok: true, sha256: sha(text) })); };
  page(1, 'https://one.example/a', 'The bridge opened to traffic in 1932.\n\nIts main span is 503 metres long.\n');
  page(2, 'https://two.example/b', 'Records show the bridge was opened in 1932 by the premier.\n\nEngineers say it may last another century.\n');
  const d = localStamp().slice(0, 10);
  const source = (id, url, origin) => ({ id, url, title: id, kind: 'primary', status: 'official', published: '2001', accessed: d, origin });
  save('sources.jsonl', [source('S1', 'https://one.example/a', 'one'), source('S2', 'https://two.example/b', 'two')]);
  save('claims.jsonl', [{ id: 'C1', text: 'The bridge opened in 1932.', type: 'fact', load_bearing: true, sources: ['S1', 'S2'], rubric: 'history', label: 'established', reason: 'two independent records', would_change_if: 'an earlier record', quote: { S1: 'The bridge opened to traffic in 1932.', S2: 'Records show the bridge was opened in 1932' }, single_origin_ok: false }]);
  save('state.json', JSON.stringify({ depth: 'standard', status: 'done', updated: d, open_questions: [], protocol_version: '1' }));
  save('brief.md', 'Objective: When did the bridge open?\n');
  save('report.md', '## Bottom line\nIt opened in 1932 [C1] (https://one.example/a).\n## 6. Limits\nTwo pages only.\n## 7. Open questions\nNone.\n## Sources\n[S1] [S2]\n');
  annotate(dir); recheck(dir);
}
// What a supporting helper would write for the claims as they now stand.
export function recheck(dir) {
  fs.writeFileSync(path.join(dir, 'support-1.jsonl'), '');
  fs.writeFileSync(path.join(dir, 'support-1.jsonl'), pending(dir).map(p => JSON.stringify({ claim: p.claim.id, key: p.key, verdict: 'supported', why: 'sample' })).join('\n') + '\n');
}
function selftest() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-selftest-'));
  const edit = (dir, file, f) => { const p = path.join(dir, file); fs.writeFileSync(p, f(fs.readFileSync(p, 'utf8'))); };
  // a changed claim gets fresh context and a fresh "supported", so that each case tests its own gate
  const claim = change => d => { edit(d, 'claims.jsonl', t => JSON.stringify({ ...JSON.parse(t), ...change })); annotate(d); recheck(d); };
  const one = 'The bridge opened to traffic in 1932.', two = 'Records show the bridge was opened in 1932';
  const cases = [
    ['a good investigation passes', () => {}, null],
    ['false quote', claim({ quote: { S1: 'The bridge opened to traffic in 1923.', S2: two } }), /NOT_FOUND/],
    ['quote stitched from two places', claim({ quote: { S1: one + ' Its main span', S2: two } }), /NOT_FOUND/],
    ['quote trimmed at the front', claim({ quote: { S1: 'opened to traffic in 1932', S2: two } }), /middle of a sentence/],
    ['source never opened', d => edit(d, 'sources.jsonl', t => t.replace('two.example/b', 'two.example/never')), /no saved readable copy/],
    ['one origin only', d => edit(d, 'sources.jsonl', t => t.replace('"origin":"two"', '"origin":"one"')), /two independent origins/],
    ['vendors only', d => edit(d, 'sources.jsonl', t => t.replace(/"primary"/g, '"vendor"')), /vendor, advocacy or practitioner/],
    ['health on preprints', d => { claim({ rubric: 'health' })(d); edit(d, 'sources.jsonl', t => t.replace(/"official"/g, '"preprint"')); }, /preprints/],
    ['number not in the quotes', claim({ text: 'The bridge opened in 1933.' }), /appear in none of its quotes/],
    ['hedged quote, firm label', claim({ text: 'The bridge will last a century.', sources: ['S2'], quote: { S2: 'Engineers say it may last another century.' }, single_origin_ok: true }), /hedged/],
    ['strong claim at scout depth', d => edit(d, 'state.json', t => t.replace('standard', 'scout')), /scout depth/],
    ['load-bearing fact without a quote', claim({ quote: {}, label: 'plausible' }), /needs a source and an exact quote/],
    ['attribution without a quote', claim({ type: 'attribution', quote: {} }), /attribution needs/],
    ['no support check', d => fs.rmSync(path.join(d, 'support-1.jsonl')), /no support check/],
    ['support check says partly', d => edit(d, 'support-1.jsonl', t => t.replace('"supported"', '"partly"')), /partly/],
    ['empty ledger', d => edit(d, 'claims.jsonl', () => ''), /ledger is empty/],
    ['unknown label value', claim({ label: 'certain' }), /not allowed/],
    ['claim without a reason', claim({ reason: '' }), /"reason" is missing/],
    ['report cites an unknown claim', d => edit(d, 'report.md', t => t + '[C9]'), /unknown C9/],
    ['answer that cites nothing', d => edit(d, 'report.md', t => t.replace(' [C1]', '')), /cites no claim/],
    ['a quotation nobody said', d => edit(d, 'report.md', t => t + '\nIt was "never built".'), /quotation/],
    ['report without Limits', d => edit(d, 'report.md', t => t.replace('Limits', 'Caveats')), /no "Limits"/],
    ['report links an unread page', d => edit(d, 'report.md', t => t + 'https://three.example/c'), /not in sources/],
    ['saved page altered afterwards', d => edit(d, 'pages/p-000000000001.txt', t => t + 'x'), /no saved readable copy/],
  ];
  let bad = 0;
  cases.forEach(([name, mutate, want], i) => {
    const d = path.join(root, 'research', 'case-' + i); fs.mkdirSync(d, { recursive: true }); sample(d); mutate(d);
    const { errors } = validate(d); const ok = want ? errors.some(e => want.test(e)) : !errors.length;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': ' + (errors.join('; ') || 'accepted')}`);
  });
  fs.rmSync(root, { recursive: true, force: true });
  console.log(bad ? `${bad} of ${cases.length} failed` : `all ${cases.length} passed`);
  return bad;
}
if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--selftest') process.exit(selftest() ? 1 : 0);
  const draft = args.includes('--draft'), [dir, ...rest] = args.filter(a => a !== '--draft');
  if (badFolder(dir) || rest.length) { console.error(badFolder(dir) || 'Usage: node validate.mjs <research folder> [--draft] | --selftest'); process.exit(2); }
  const r = validate(dir, { draft });
  r.errors.forEach(e => console.log('ERROR ' + e)); r.warnings.forEach(w => console.log('WARNING ' + w));
  console.log(`${r.errors.length ? 'FAIL' : 'PASS'}${draft ? ' (draft)' : ''}: ${r.errors.length} errors, ${r.warnings.length} warnings. ${r.counts.claims} claims, ${r.counts.searches} searches, ${r.counts.fetched} pages read, ${r.counts.failed} not readable.`);
  console.log(PASS_MEANS);
  // Failing work stays visible in the index, so it is found again.
  updateIndex(path.resolve(dir), r.state?.depth, !draft && r.errors.length ? 'failing' : r.state?.status || 'failing', r.state?.updated);
  process.exit(r.errors.length ? 1 : 0);
}
