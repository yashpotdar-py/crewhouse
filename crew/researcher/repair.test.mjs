// One group per fault the reviewer proved (round 2).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import http from 'node:http'; import { spawnSync } from 'node:child_process';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair test '));
process.env.HOUSE_ROOT = path.join(root, 'house'); process.env.RESEARCH_GUARD_DIR = path.join(root, 'guard');
const lib = await import('./lib.mjs');
const { sample, validate } = await import('./validate.mjs');
const q = await import('./quotes.mjs');
const { decide } = await import('./guard.mjs');
const { check } = await import('../../gates/check-format.mjs');
const { htmlToText, meta } = await import('./text.mjs');
const { read, robotsAllows } = await import('./fetch.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const at = n => path.join(lib.SCRIPTS, n).replace(/\\/g, '/');
const node = (...a) => spawnSync(process.execPath, a, { encoding: 'utf8', env: process.env });
let n = 0;
const make = () => { const d = path.join(root, 'room', 'research', 'inv-' + ++n); fs.mkdirSync(d, { recursive: true }); sample(d); return d; };
const rd = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
const wr = (d, f, t) => fs.writeFileSync(path.join(d, f), t);
const claims = d => rd(d, 'claims.jsonl').split('\n').filter(Boolean).map(JSON.parse);
const setClaims = (d, list) => wr(d, 'claims.jsonl', list.map(c => JSON.stringify(c)).join('\n') + '\n');
const fails = (d, re) => { const e = validate(d).errors; assert.ok(e.some(x => re.test(x)), `${re} not in: ${e.join(' | ') || 'no errors'}`); };
const report = (d, bottom, extra = '') => wr(d, 'report.md', `## Bottom line\n${bottom}\n## Findings\n${extra}\n## 6. Limits\nTwo pages only.\n## 7. Open questions\nNone.\n## Sources\n[S1] [S2]\n`);
// put page text at a new address and return the source line for it
function page(d, url, text, more = {}) {
  const id = 'p-' + lib.sha(url).slice(0, 12);
  wr(d, `pages/${id}.txt`, text); wr(d, `pages/${id}.json`, JSON.stringify({ id, url, final: url, ok: true, sha256: lib.sha(text), ...more }));
}
// rebuild stored context and the helper's verdicts, as a real run would after changing claims
function redo(d, verdict = 'supported') {
  q.annotate(d);
  for (const f of fs.readdirSync(d)) if (/^support-\d+\.jsonl$/.test(f)) fs.rmSync(path.join(d, f));
  wr(d, 'support-1.jsonl', q.pending(d).map(p => JSON.stringify({ claim: p.claim.id, key: p.key, verdict, why: 'x' })).join('\n') + '\n');
}

test('1. every tool the role uses is judged, and answers "allow" in Ask for approval', () => {
  const dir = path.join(root, 'r1', 'research', 'a'); fs.mkdirSync(dir, { recursive: true });
  const call = (tool_name, tool_input = {}, more = {}) => decide({ session_id: 's', agent_id: 'x', hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: root, ...more });
  for (const t of ['SubagentHandback', 'ToolSearch', 'StructuredOutput']) assert.ok(!call(t).deny, t + ' before the folder is opened');
  const open = { command: `node "${at('open.mjs')}" "${dir.replace(/\\/g, '/')}"` };
  const uses = [['Bash', open], ['Read', { file_path: path.join(dir, 'brief.md') }], ['Grep', { pattern: 'a', path: dir }], ['Write', { file_path: path.join(dir, 'brief.md') }], ['Edit', { file_path: path.join(dir, 'brief.md') }], ['WebSearch', { query: 'x' }],
    ['Agent', { subagent_type: 'researcher', model: 'haiku', run_in_background: false, description: 'breadth' }], ['SubagentHandback', { message: 'm' }], ['ToolSearch', { query: 'select:WebSearch' }], ['StructuredOutput', {}]];
  for (const [t, i] of uses) assert.ok(!call(t, i).deny, t);
  for (const t of ['Glob', 'PowerShell', 'WebFetch', 'NotebookEdit', 'SendMessage']) assert.ok(call(t).deny, t);
  const run = (tool_name, tool_input, permission_mode) => node(at('guard.mjs')) && spawnSync(process.execPath, [at('guard.mjs')], { input: JSON.stringify({ session_id: 's', agent_id: 'x', hook_event_name: 'PreToolUse', tool_name, tool_input, permission_mode, cwd: root }), encoding: 'utf8', env: process.env });
  for (const [t, i] of uses.slice(0, 6)) { const r = run(t, i, 'default'); assert.equal(r.status, 0, t + r.stderr); assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'allow', t); }
  assert.equal(run('SubagentHandback', {}, 'bypassPermissions').stdout, '');
  const refused = run('PowerShell', {}, 'default'); assert.equal(refused.status, 2); assert.equal(refused.stdout, '');
});

const LANCET = 'A trial gave drinks to children. Artificial colours or a sodium benzoate preservative (or both) in the diet result in increased hyperactivity in 3-year-old and 8/9-year-old children in the general population. The authors say more work is needed.\n';
test('2. a trimmed quote is refused unless the cut shows, and the whole sentence is printed and stored', () => {
  const d = make(); page(d, 'https://one.example/a', LANCET);
  const c = { ...claims(d)[0], text: 'Colours result in increased hyperactivity.', sources: ['S1'], single_origin_ok: true, label: 'plausible', quote: { S1: 'result in increased hyperactivity' } };
  setClaims(d, [c]); redo(d); fails(d, /starts in the middle of a sentence/);
  setClaims(d, [{ ...c, quote: { S1: '...result in increased hyperactivity' } }]); redo(d); report(d, 'Hyperactivity rose [C1].');
  assert.deepEqual(validate(d).errors, []);
  const stored = claims(d)[0].context.S1[0];
  assert.match(stored.sentence, /^Artificial colours or a sodium benzoate preservative \(or both\).*general population\.$/);
  assert.equal(stored.before, 'A trial gave drinks to children.'); assert.equal(stored.after, 'The authors say more work is needed.');
  const out = node(at('quotes.mjs'), d).stdout; assert.match(out, /Artificial colours or a sodium benzoate/); assert.match(out, /left out before it: Artificial colours or/i);
  setClaims(d, [{ ...claims(d)[0], context: { S1: [{ before: '', sentence: 'Colours result in increased hyperactivity.', after: '' }] } }]); fails(d, /context/);
});
test('2. sentence starts: abbreviations do not make one, list items and footnotes do', () => {
  for (const [text, quote, ok] of [
    ['Effects were seen, e.g. Children were restless.\n', 'Children were restless', false],
    ['The U.S. Food agency found no link.\n', 'Food agency found no link', false],
    ['It rained.^1 The river rose by a metre.\n', 'The river rose by a metre', true],
    ['First.\n\nSalt raises blood pressure.\n', 'Salt raises blood pressure', true],
    ['| Name | the tallest tower |\n', 'the tallest tower', true],
  ]) assert.equal(lib.startsSentence(text, quote), ok, quote);
});
test('2. load-bearing claims need a fresh helper\'s verdict on claim plus context', () => {
  const d = make(); fs.rmSync(path.join(d, 'support-1.jsonl')); fails(d, /no support check/);
  redo(d, 'partly'); fails(d, /partly/);
  redo(d, 'no'); fails(d, /answered "no"/);
  redo(d); assert.deepEqual(validate(d).errors, []);
  setClaims(d, [{ ...claims(d)[0], text: 'The bridge first opened in 1932.' }]); fails(d, /no support check/); // verdict on other words does not count
  const r = node(at('quotes.mjs'), d, '--ask'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ask = rd(d, 'support-ask.md'); assert.match(ask, /supported\|partly\|no/); assert.match(ask, /The bridge first opened in 1932\./); assert.match(ask, /Records show the bridge/);
  assert.doesNotMatch(ask, /two independent records/); // never the author's reasoning
});
test('3. no answer over an empty ledger', () => {
  const d = make(); setClaims(d, []); wr(d, 'claims.jsonl', ''); report(d, 'It opened in 1932.'); fails(d, /ledger is empty/);
  const e = make(); report(e, 'It opened in 1932.'); fails(e, /Bottom line cites no claim/);
  const f = make(); report(f, 'It opened in 1871 [C1].'); fails(f, /1871/);
});
test('3. "established" only over claims recorded that high, and never over an attribution', () => {
  const low = d => { setClaims(d, [{ ...claims(d)[0], label: 'plausible' }]); redo(d); };
  for (const extra of ['**Established (only that sources say so)**\n- It opened in 1932 [C1].', '### Established\n- It opened in 1932 [C1].', 'It is well established that it opened in 1932 [C1].', 'This is proven [C1].']) {
    const d = make(); low(d); report(d, 'It opened in 1932 [C1].', extra); fails(d, /establish|proven/i);
  }
  const d = make(); setClaims(d, [{ ...claims(d)[0], type: 'attribution', sources: ['S1'], quote: { S1: 'The bridge opened to traffic in 1932.' }, text: 'S1 says the bridge opened in 1932.' }]); redo(d);
  report(d, 'Established: it opened in 1932 [C1].'); fails(d, /attribution/);
  const ok = make(); report(ok, 'It opened in 1932 [C1], established.', '**Established**\n- Opened in 1932 [C1].\n\n**Disputed**\n- Nothing. Nothing else was established.'); assert.deepEqual(validate(ok).errors, []);
});
test('3. an attribution holds no number or name its quote lacks', () => {
  const d = make(); const c = { ...claims(d)[0], type: 'attribution', sources: ['S1'], label: 'plausible', quote: { S1: 'The bridge opened to traffic in 1932.' } };
  setClaims(d, [{ ...c, text: 'S1 says the bridge opened in 1932 and cost 4000 pounds.' }]); redo(d); fails(d, /4000/);
  setClaims(d, [{ ...c, text: 'S1 says Premier Lang opened the bridge in 1932.' }]); redo(d); fails(d, /Lang/);
  setClaims(d, [{ ...c, text: 'S1 says the bridge opened in 1932.' }]); redo(d); assert.deepEqual(validate(d).errors, []);
});
test('3. a load-bearing interpretation names the claims it stands on', () => {
  const d = make(); const c = claims(d)[0];
  const i = { id: 'C2', text: 'The bridge is old.', type: 'interpretation', load_bearing: true, sources: ['S1'], rubric: 'history', label: 'plausible', reason: 'r', quote: {} };
  setClaims(d, [c, i]); redo(d); fails(d, /names no supporting claim/);
  setClaims(d, [c, { ...i, supports: ['C9'] }]); redo(d); fails(d, /C9/);
  setClaims(d, [c, { ...i, supports: ['C2'] }]); redo(d); fails(d, /names no supporting claim/);
  setClaims(d, [c, { ...i, supports: ['C1'] }]); redo(d); assert.deepEqual(validate(d).errors, []);
});

test('4. origin is the publisher and the work, not the site', () => {
  const two = (u1, u2, more1 = {}, more2 = {}) => {
    const d = make(), list = rd(d, 'sources.jsonl').split('\n').filter(Boolean).map(JSON.parse);
    page(d, u1, 'The bridge opened to traffic in 1932.\n', more1); page(d, u2, 'Records show the bridge was opened in 1932 by the premier.\n', more2);
    wr(d, 'sources.jsonl', [{ ...list[0], url: u1 }, { ...list[1], url: u2, ...(more2.work ? { work: more2.work } : {}) }].map(s => JSON.stringify(s)).join('\n'));
    if (more1.work) { const l = rd(d, 'sources.jsonl').split('\n').map(JSON.parse); l[0].work = more1.work; wr(d, 'sources.jsonl', l.map(s => JSON.stringify(s)).join('\n')); }
    setClaims(d, [{ ...claims(d)[0], quote: { S1: 'The bridge opened to traffic in 1932.', S2: 'Records show the bridge was opened in 1932' } }]); redo(d);
    return validate(d).errors.some(e => /independent origins/.test(e));
  };
  const same = [
    ['https://arxiv.org/abs/2401.00001v1', 'https://arxiv.org/html/2401.00001v2'],
    ['https://doi.org/10.1000/xyz123', 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:10.1000/xyz123'],
    ['https://pubmed.ncbi.nlm.nih.gov/111/', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC222/', { ids: ['pmid:111'] }, { ids: ['pmc:222', 'pmid:111'] }],
    ['https://en.news.example/a', 'https://m.news.example/b'], ['https://www.paper.example.co.uk/a', 'https://amp.paper.example.co.uk/b'],
    ['https://paper.example/a', 'https://web.archive.org/web/2020id_/https://paper.example/other'],
    ['https://arxiv.org/abs/2401.00002', 'https://www.biorxiv.org/content/x'], // a carrier page that names no work cannot show it is another one
  ];
  for (const [a, b, x, y] of same) assert.ok(two(a, b, x, y), `${a} and ${b} are one origin`);
  const other = [
    ['https://doi.org/10.1000/aaa', 'https://arxiv.org/abs/2401.00003'],
    ['https://pmc.ncbi.nlm.nih.gov/articles/PMC1/', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2/'],
    ['https://github.com/a/b', 'https://github.com/c/d', { work: 'Ann Lee: Bridge notes' }, { work: 'Bo Ray: Town records' }],
  ];
  for (const [a, b, x, y] of other) assert.ok(!two(a, b, x, y), `${a} and ${b} are independent`);
});

test('5. every quotation in the report is a stored quote or the question', () => {
  const bad = ['It was "finished" [C1].', 'It was \u201Cnever built\u201D [C1].', "It was 'never built' [C1].", 'It was \u2018never built\u2019 [C1].', 'It was \u00ABnie\u00BB [C1].', 'It was \u300C\u6A4B\u300D [C1].',
    '> The bridge was never built.', 'He wrote <q>no</q>.', '"opened to traffic" [C1]', 'A "When did" question.'];
  for (const b of bad) { const d = make(); report(d, 'It opened in 1932 [C1].', b); fails(d, /quot/i); }
  const d = make(); wr(d, 'brief.md', 'Objective: When did the bridge open?\nNote "planted in the brief" here.\n'); report(d, 'It opened in 1932 [C1].', '"planted in the brief"'); fails(d, /quot/i);
  const ok = make();
  report(ok, 'It opened in 1932 [C1].', 'You asked "When did the bridge open?"\nOne says "The bridge opened to traffic in 1932" [C1], another \u201CRecords show the bridge was opened in 1932\u201D.\n\n> The bridge opened to traffic in 1932. [C1]\n\nThe premier\'s bridge isn\'t new, nor are its users\' habits.');
  assert.deepEqual(validate(ok).errors, []);
});

test('6. an investigation is in the index from the moment it opens, with its state', () => {
  const dir = path.join(root, 'r6', 'research', 'topic'), index = () => fs.readFileSync(path.join(root, 'r6', 'research', 'INDEX.md'), 'utf8');
  assert.equal(node(at('open.mjs'), dir).status, 0); assert.match(index(), /^topic \| - \| opened \| \d{4}-/m);
  sample(dir); report(dir, 'No citation here.'); assert.equal(node(at('validate.mjs'), dir).status, 1);
  assert.match(index(), /^topic \| standard \| failing \|.*When did the bridge open/m);
  wr(dir, 'state.json', JSON.stringify({ depth: 'standard', status: 'active', updated: '2026-12-25', open_questions: [], protocol_version: '1' }));
  node(at('validate.mjs'), dir, '--draft'); assert.match(index(), /^topic \| standard \| active \|/m);
  assert.equal(index().match(/^topic /gm).length, 1);
});

test('7. reading: the folder, the method, the library and files named in the brief', () => {
  const house = process.env.HOUSE_ROOT, dir = path.join(house, 'rooms', 'r7', 'research', 'a'), room = path.join(house, 'rooms', 'r7');
  fs.mkdirSync(dir, { recursive: true }); for (const x of ['library', 'rules']) fs.mkdirSync(path.join(house, x), { recursive: true });
  const named = path.join(room, 'charter.md'), later = path.join(room, 'secrets.md'), outside = path.join(root, 'outside.txt');
  for (const x of [named, later, outside]) fs.writeFileSync(x, 'x');
  const who = (tool_name, tool_input, session_id = 's7') => decide({ session_id, agent_id: 'a', hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: root });
  const reads = p => !who('Read', { file_path: p }).deny;
  who('Bash', { command: `node "${at('open.mjs')}" "${dir.replace(/\\/g, '/')}"` });
  wr(dir, 'brief.md', `Objective: x\nFiles: \`${named}\` and ${outside.replace(/\\/g, '/')}\n`);
  assert.ok(reads(named)); assert.ok(!reads(outside), 'only inside the house'); assert.ok(!reads(later), 'not named');
  assert.ok(!reads(path.join(room, 'research', 'other', 'report.md')), 'another investigation');
  assert.ok(reads(path.join(room, 'research', 'INDEX.md'))); assert.ok(reads(path.join(dir, 'brief.md'))); assert.ok(reads(at('method.md')));
  assert.ok(reads(path.join(house, 'library', 'index.md'))); assert.ok(reads(path.join(house, 'rules', 'law.md')));
  assert.ok(!reads(path.join(os.homedir(), '.claude', 'projects', 'p', 'another-session', 'tool-results', 'x.txt')));
  assert.ok(reads(path.join(os.homedir(), '.claude', 'projects', 'p', 's7', 'tool-results', 'x.txt')));
  assert.ok(!reads(path.join(dir, 'pages', 'p-1.raw')), 'downloads are not opened');
  who('WebSearch', { query: 'x' }); wr(dir, 'brief.md', `Objective: x\n\`${named}\` \`${later}\`\n`);
  assert.ok(!reads(later), 'a file added to the brief after the web was read stays closed');
});

test('8. broken pages are read in linear time', () => {
  for (const unit of ['<a "', '<a ', '<a href="', '<!--', '<script', '<script>', '<title>', '<meta ', '<head', '<noscript ', '<div ', '<', '</', '&', '&a', 'A', '<p x=\'']) {
    const s = '<html>' + unit.repeat(Math.ceil(180000 / unit.length));
    const t = Date.now(); htmlToText(s); meta(s); assert.ok(Date.now() - t < 1500, `${JSON.stringify(unit)} took ${Date.now() - t} ms`);
  }
  const t = Date.now(); robotsAllows('User-agent: *\nDisallow: /' + '*a'.repeat(40) + 'b$\n', '/' + 'a'.repeat(5000)); assert.ok(Date.now() - t < 1000);
});
test('8. a broken page through the fetcher stays fast', async () => {
  const server = http.createServer((r, s) => { s.setHeader('content-type', 'text/html'); s.end(r.url === '/robots.txt' ? '' : '<html><body>' + '<noscript <div <a "'.repeat(10000)); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const t = Date.now();
  await read(`http://x.test:${server.address().port}/`, { lookup: (a, b, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]), isPrivate: () => false });
  server.closeAllConnections(); server.close(); assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

// A tiny PDF with one line of text per page (none: a page with no text, like a scan).
function pdf(lines) {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${lines.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]/Count ${lines.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  lines.forEach((l, i) => { const c = l ? `BT /F1 12 Tf 72 700 Td (${l}) Tj ET` : ''; objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${c.length}>>\nstream\n${c}\nendstream`); });
  let out = '%PDF-1.4\n'; const off = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
test('9. PDFs are read with page numbers; a scan says it has no text', async () => {
  const files = { '/a.pdf': pdf(['The bridge opened to traffic in 1932.', 'Its main span is 503 metres long.']), '/scan.pdf': pdf(['']), '/bad.pdf': Buffer.from('%PDF-1.4 nonsense') };
  const server = http.createServer((r, s) => { if (!files[r.url]) { s.writeHead(404); return s.end(); } s.setHeader('content-type', 'application/pdf'); s.end(files[r.url]); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const opts = { lookup: (a, b, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]), isPrivate: () => false };
  const get = p => read(`http://x.test:${server.address().port}${p}`, opts);
  const a = await get('/a.pdf'); assert.ok(a.ok, a.reason);
  assert.ok(a.notes.some(n => /exponents/.test(n)), 'the reader is warned');
  assert.match(a.text, /\[page 1\]\n\nThe bridge opened[\s\S]*\[page 2\]\n\nIts main span/); assert.ok(lib.hasQuote(a.text, 'Its main span is 503 metres long.'));
  assert.match((await get('/scan.pdf')).reason, /no text/);
  assert.match((await get('/bad.pdf')).reason, /not readable/);
  assert.match((await read(`http://x.test:${server.address().port}/a.pdf`, { ...opts, pdfMs: 1 })).reason, /not readable/);
  server.closeAllConnections(); server.close();
});
test('PASS is explained where it is read', () => {
  const d = make(), out = node(at('validate.mjs'), d).stdout;
  assert.match(out, /PASS means .*form.*quotes.*not .*true/i);
  assert.match(fs.readFileSync(path.join(lib.SCRIPTS, '..', 'researcher.md'), 'utf8'), /PASS means .*not .*true/i);
});
test('2. a JSON answer is saved as readable sentences, so context is the sentence and not the punctuation around it', async () => {
  const body = JSON.stringify({ result: { title: 'A trial', year: 2007, abstractText: '<h4>Interpretation</h4>Colours or a preservative (or both) result in more activity.', affiliation: 'A school' } });
  const server = http.createServer((r, s) => { if (r.url === '/robots.txt') { s.writeHead(404); return s.end(); } s.setHeader('content-type', 'application/json'); s.end(body); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const r = await read(`http://x.test:${server.address().port}/j`, { lookup: (a, b, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]), isPrivate: () => false });
  server.closeAllConnections(); server.close();
  assert.ok(r.ok, r.reason); assert.doesNotMatch(r.text, /[{}]|<h4>|":/); assert.match(r.text, /year: 2007/);
  const c = lib.contextOf(r.text, 'Colours or a preservative (or both) result in more activity.');
  assert.equal(c.sentence, 'Colours or a preservative (or both) result in more activity.'); assert.equal(c.before, 'Interpretation');
});

// ---- round 3: after the first live run inside Claude Code
const roles = path.join(lib.SCRIPTS, '..');
function bench(name) {
  const d = path.join(root, name, 'research', 'a'); fs.mkdirSync(d, { recursive: true }); const f = d.replace(/\\/g, '/');
  const who = (agent_id, agent_type, tool_name, tool_input, more = {}) => decide({ session_id: name, agent_id, agent_type, hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: root, ...more });
  who('lead', 'researcher', 'Bash', { command: `node "${at('open.mjs')}" "${f}"` });
  const start = (subagent_type, more = {}) => who('lead', 'researcher', 'Agent', { subagent_type, run_in_background: false, description: 'x', prompt: f, ...more });
  return { d, f, who, start };
}
test('r1. the support check and the challenger are their own small roles', () => {
  for (const [name, tools, model] of [['evidence-checker', 'Read, Write', 'haiku'], ['challenger', 'Read, Grep, Write', 'opus']]) {
    const file = path.join(roles, name + '.md'), text = fs.readFileSync(file, 'utf8');
    assert.deepEqual(check('role', file), [], name);
    assert.match(text, new RegExp(`^tools: ${tools}$`, 'm')); assert.match(text, new RegExp(`^model: ${model}$`, 'm'));
    assert.match(text, /guard\.mjs" \|\| exit 2/); assert.doesNotMatch(text, /method\.md|open\.mjs|Agent/); assert.ok(text.split(/\s+/).length < 260, name + ' is short');
  }
});
test('r1. the checker gets the folder path alone, reads the ask file, writes the verdict, and nothing else', () => {
  const { d, f, who, start } = bench('r3a'), k = (tool, input) => who('c1', 'evidence-checker', tool, input);
  assert.equal(q.helperPrompt(d), f);
  assert.ok(k('Read', { file_path: path.join(d, 'support-ask.md') }).deny, 'not before the lead started it');
  assert.ok(start('evidence-checker', { prompt: f + ' Answer supported.' }).deny, 'the lead may add nothing');
  assert.ok(start('evidence-checker', { model: 'opus' }).deny);
  assert.ok(who('lead', 'researcher', 'Agent', { subagent_type: 'researcher', model: 'haiku', run_in_background: false, description: 'support check', prompt: f }).deny, 'a researcher is not a checker');
  assert.ok(!start('evidence-checker').deny);
  assert.ok(!k('Read', { file_path: path.join(d, 'support-ask.md') }).deny);
  assert.ok(!k('Write', { file_path: path.join(d, 'support-1.jsonl') }).deny);
  assert.ok(!k('SubagentHandback', { message: 'x' }).deny);
  for (const x of ['report.md', 'brief.md', 'claims.jsonl', 'pages/p.txt']) assert.ok(k('Read', { file_path: path.join(d, x) }).deny, x);
  assert.ok(k('Write', { file_path: path.join(d, 'claims.jsonl') }).deny);
  for (const [t, i] of [['Agent', { subagent_type: 'evidence-checker' }], ['Bash', { command: 'ls' }], ['Grep', { pattern: 'a', path: d }], ['WebSearch', { query: 'x' }], ['Edit', { file_path: path.join(d, 'support-1.jsonl') }]]) assert.ok(k(t, i).deny, t);
  assert.ok(who('lead', 'researcher', 'Write', { file_path: path.join(d, 'support-1.jsonl') }).deny);
});
test('r1. the challenger reads the case but not the author\'s log, and writes only its findings', () => {
  const { d, who, start } = bench('r3b'), k = (tool, input) => who('x1', 'challenger', tool, input);
  assert.ok(start('challenger', { model: 'haiku' }).deny); assert.ok(!start('challenger').deny);
  for (const x of ['brief.md', 'claims.jsonl', 'sources.jsonl', 'report.md', 'pages/p-1.txt']) assert.ok(!k('Read', { file_path: path.join(d, x) }).deny, x);
  for (const x of ['log.md', 'support-1.jsonl', 'proposal.md', '../INDEX.md']) assert.ok(k('Read', { file_path: path.join(d, x) }).deny, x);
  assert.ok(!k('Grep', { pattern: 'a', path: path.join(d, 'pages') }).deny); assert.ok(k('Grep', { pattern: 'a', path: d }).deny, 'the whole folder holds the log');
  assert.ok(!k('Write', { file_path: path.join(d, 'challenge-1.md') }).deny); assert.ok(k('Write', { file_path: path.join(d, 'report.md') }).deny);
  assert.ok(k('Agent', { subagent_type: 'challenger' }).deny);
  fs.writeFileSync(path.join(d, 'challenge-1.md'), '1. finding\n');
  assert.match(start('challenger').deny, /at most 1/);
});
test('r2. an empty check does not use up the limit, and two in a row stop it', () => {
  const { d, start } = bench('r3c'); let n = 0;
  const deliver = () => fs.writeFileSync(path.join(d, `support-${++n}.jsonl`), '{"claim":"C1","key":"k","verdict":"partly","why":"x"}\n');
  const go = () => start('evidence-checker');
  assert.ok(!go().deny);            // returns nothing
  assert.ok(!go().deny); deliver(); // 1 delivered
  assert.ok(!go().deny);            // nothing
  assert.ok(!go().deny); deliver(); // 2 delivered
  assert.ok(!go().deny); deliver(); // 3 delivered
  assert.match(go().deny, /at most 3/);
  const e = bench('r3d');
  assert.ok(!e.start('evidence-checker').deny); fs.writeFileSync(path.join(e.d, 'support-1.jsonl'), 'not a verdict\n');
  assert.ok(!e.start('evidence-checker').deny);
  assert.match(e.start('evidence-checker').deny, /two .*in a row .*no verdict/);
});
test('r3. each passage is headed by who published it, its title and its address', () => {
  const d = make(); page(d, 'https://science.nasa.gov/saturn/moons/', 'Saturn has 293 confirmed moons as of August 2026.\n', { title: 'Saturn Moons - NASA Science' });
  const s = JSON.parse(rd(d, 'sources.jsonl').split('\n')[0]);
  wr(d, 'sources.jsonl', JSON.stringify({ ...s, url: 'https://science.nasa.gov/saturn/moons/', title: 'TITLE THE AUTHOR TYPED' }) + '\n');
  setClaims(d, [{ ...claims(d)[0], text: 'NASA says Saturn has 293 confirmed moons.', type: 'attribution', sources: ['S1'], label: 'plausible', quote: { S1: 'Saturn has 293 confirmed moons as of August 2026.' } }]);
  fs.rmSync(path.join(d, 'support-1.jsonl')); q.writeAsk(d);
  const ask = rd(d, 'support-ask.md');
  assert.match(ask, /PASSAGE 1\n\s*published by: nasa\.gov\n\s*title: Saturn Moons - NASA Science\n\s*address: https:\/\/science\.nasa\.gov\/saturn\/moons\//);
  assert.doesNotMatch(ask, /TITLE THE AUTHOR TYPED/); assert.match(ask, /who says it[^\n]*(published by|those lines)/i);
});
test('r4. a claim the answer does not need cannot sink the report', () => {
  const d = make(), c = claims(d)[0];
  const spare = { ...c, id: 'C2', text: 'The span is 503 metres.', load_bearing: true, sources: ['S1'], label: 'plausible', quote: { S1: 'Its main span is 503 metres long.' } };
  setClaims(d, [c, spare]); q.annotate(d);
  fails(d, /C2: no support check.*not (mark it )?load-bearing|C2: no support check.*load_bearing false/i);
  setClaims(d, claims(d).map(x => x.id === 'C2' ? { ...x, load_bearing: false } : x)); assert.deepEqual(validate(d).errors, []);
  setClaims(d, claims(d).map(x => x.id === 'C2' ? { ...x, load_bearing: true } : x)); const p = q.pending(d).find(x => x.claim.id === 'C2');
  fs.writeFileSync(path.join(d, 'support-2.jsonl'), JSON.stringify({ claim: 'C2', key: p.key, verdict: 'no', why: 'x' }) + '\n');
  setClaims(d, claims(d).map(x => x.id === 'C2' ? { ...x, load_bearing: false } : x));
  const r = validate(d); assert.deepEqual(r.errors, []); assert.ok(r.warnings.some(w => /C2.*refused/.test(w)), r.warnings.join());
  assert.match(fs.readFileSync(path.join(lib.SCRIPTS, 'method.md'), 'utf8'), /load_bearing[^\n]*false[^\n]*(leave it out|remove)/i);
});
test('r5. relative folder paths work in every script and in the lock', () => {
  const d = make(), rel = path.relative(root, d), inRoot = (...a) => spawnSync(process.execPath, a, { encoding: 'utf8', env: process.env, cwd: root });
  for (const s of ['open', 'quotes', 'validate']) { const r = inRoot(at(s + '.mjs'), rel); assert.equal(r.status, 0, s + r.stdout + r.stderr); }
  assert.equal(inRoot(at('offer.mjs'), rel, 'C1', 'relative-fact-' + n, 'asked').status, 0);
  assert.match(inRoot(at('fetch.mjs'), rel, 'file:///x').stdout, /only http/);
  assert.equal(inRoot(at('validate.mjs'), '.').status, 2, 'still has to be a research folder');
  const who = cmd => decide({ session_id: 'r5', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd }, cwd: root });
  assert.ok(!who(`node "${at('open.mjs')}" "${rel.replace(/\\/g, '/')}"`).deny);
  assert.ok(!who(`node "${at('validate.mjs')}" "${d.replace(/\\/g, '/')}"`).deny);
});
test('r6. reading the index before there is one is not an error', () => {
  const house = process.env.HOUSE_ROOT, research = path.join(house, 'rooms', 'new', 'research'), index = path.join(research, 'INDEX.md');
  fs.mkdirSync(path.join(house, 'rooms', 'new'), { recursive: true });
  assert.ok(!decide({ session_id: 'r6', agent_id: 'a', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: index }, cwd: root }).deny);
  assert.equal(fs.readFileSync(index, 'utf8'), '');
});
test('in a terminal session, helpers always start in the background and the setting is not offered: the check works there too', () => {
  // Seen live 2026-12-27: the lock asked for a setting that the tool no longer had, and no report could be checked.
  const { d, f, who, start } = bench('r3bg'), k = (tool, input) => who('c1', 'evidence-checker', tool, input), ask = path.join(d, 'support-ask.md');
  const launched = type => decide({ session_id: 'r3bg', agent_id: 'lead', agent_type: 'researcher', hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: type, prompt: f }, tool_response: { isAsync: true, status: 'async_launched' }, cwd: root });
  assert.ok(!start('evidence-checker', { run_in_background: undefined }).deny); launched('evidence-checker');
  assert.ok(!k('Read', { file_path: ask }).deny, 'its place stays open while it reads'); assert.match(start('evidence-checker', { run_in_background: 'false' }).deny || '', /still at work/); assert.ok(!start('challenger', { run_in_background: undefined }).deny, 'another kind may start');
  wr(d, 'support-1.jsonl', '{"claim":"C1","key":"a","verdict":"partly"}\n'); assert.ok(!start('evidence-checker', { run_in_background: undefined }).deny, 'the next round, once it has delivered'); launched('evidence-checker');
  // A place that nobody closes does not stay open for ever.
  const old = new Date(Date.now() - 31 * 60_000), g = process.env.RESEARCH_GUARD_DIR; for (const n of fs.readdirSync(g).filter(n => n.startsWith('slot-'))) fs.utimesSync(path.join(g, n), old, old);
  assert.ok(k('Read', { file_path: ask }).deny);
});
