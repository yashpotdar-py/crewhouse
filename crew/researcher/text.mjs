// Turns saved page bytes into the text a reader would see. Keeps everything, not just "the article":
// a dropped footnote, table or correction notice is worse than some menu text.
// No package: an article extractor needs a whole DOM library and throws text away.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', hellip: '…', middot: '·', bull: '•', times: '×', divide: '÷', minus: '−', plusmn: '±', deg: '°', micro: 'µ', frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', dagger: '†', prime: '′', Prime: '″', larr: '←', rarr: '→', le: '≤', ge: '≥', ne: '≠', asymp: '≈', shy: '', zwj: '', zwnj: '', thinsp: ' ', ensp: ' ', emsp: ' ', iexcl: '¡', iquest: '¿', szlig: 'ß', aelig: 'æ', oslash: 'ø', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', mu: 'μ' };
const ACCENT = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327', ring: '\u030a', caron: '\u030c' };
export const entities = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); try { return String.fromCodePoint(n >= 0x80 && n <= 0x9f ? new TextDecoder('windows-1252').decode(Uint8Array.of(n)).codePointAt(0) : n); } catch { return m; } }
  if (e in NAMED) return NAMED[e];
  const a = e.match(/^([a-z])(acute|grave|circ|uml|tilde|cedil|ring|caron)$/i);
  return a ? (a[1] + ACCENT[a[2].toLowerCase()]).normalize('NFC') : m;
});
const BLOCK = 'address|article|aside|blockquote|caption|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|sec|title|abstract|article-title|caption|ref|summary|table|tbody|tfoot|thead|tr|ul';

// Break long lines at spaces, so the Read tool does not cut them off. Matching ignores the breaks.
const wrap = l => l.replace(/(.{1,200})(?: |$)|(\S{200,}) ?/g, (m, a, b) => (a ?? b) + '\n').replace(/\n$/, '');
export const tidy = s => s.replace(/\r\n?/g, '\n').replace(/[\u00ad\u200b-\u200f\u2060\ufeff\u202a-\u202e]/g, '')
  .split('\n').map(l => l.replace(/[ \t\f\v\u00a0]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().split('\n').map(wrap).join('\n') + '\n';

// One pass that never looks back, so a broken page cannot stall it. A tag, comment or script that never
// closes swallows the rest of the page, as it does in a browser.
const RAW = /^(script|style|template|svg|noscript|iframe|textarea|select|title)$/;
export function* tokens(html, ms = 5000) {
  const stop = Date.now() + ms, name = /<(\/?)([a-zA-Z][\w:-]*)/y;
  let i = 0, n = 0;
  while (i < html.length) {
    if (++n % 2000 === 0 && Date.now() > stop) throw Object.assign(new Error('slow page'), { reason: 'not readable: the page takes too long to parse' });
    const lt = html.indexOf('<', i);
    if (lt < 0) return yield { text: html.slice(i) };
    if (lt > i) yield { text: html.slice(i, lt) };
    if (html.startsWith('<!--', lt)) { const end = html.indexOf('-->', lt + 4); if (end < 0) return; i = end + 3; continue; }
    if (!/[a-zA-Z\/!?]/.test(html[lt + 1] || '')) { yield { text: '<' }; i = lt + 1; continue; }
    name.lastIndex = lt; const m = name.exec(html);
    let j = lt + 1, quote = '';
    for (; j < html.length; j++) {
      const c = html[j];
      if (quote) { if (c === quote) quote = ''; } else if (c === '>') break; else if (m && (c === '"' || c === "'") && /=\s{0,8}$/.test(html.slice(Math.max(lt, j - 9), j))) quote = c;
    }
    if (j >= html.length) return;
    i = j + 1;
    if (!m) continue;
    const tag = m[2].toLowerCase(), close = m[1] === '/', src = html.slice(lt, Math.min(j + 1, lt + 4000));
    if (!close && RAW.test(tag) && html[j - 1] !== '/') {
      const end = new RegExp('</' + tag + '(?![\\w-])', 'ig'); end.lastIndex = i;
      const found = end.exec(html), gt = found ? html.indexOf('>', found.index) : -1;
      yield { tag, close, src, raw: html.slice(i, found ? found.index : html.length) };
      if (gt < 0) return; i = gt + 1; continue;
    }
    yield { tag, close, src };
  }
}
export function htmlToText(html) {
  const block = new RegExp(`^(?:${BLOCK})$`);
  let out = '', pre = 0, head = false;
  for (const t of tokens(html)) {
    if (t.text !== undefined) { if (!head) out += pre ? t.text : t.text.replace(/\s+/g, ' '); continue; }
    const { tag, close } = t;
    if (tag === 'head') head = !close; else if (tag === 'body' || block.test(tag) && tag !== 'title') head = false;
    if (head || t.raw !== undefined) continue;
    if (tag === 'pre') pre = close ? Math.max(0, pre - 1) : pre + 1;
    if (tag === 'sup' && !close) out += '^'; // a footnote mark must not glue onto the number before it
    else if (tag === 'br') out += '\n';
    else if (tag === 'td' || tag === 'th') { if (close) out += ' | '; }
    else if (block.test(tag)) out += '\n\n';
  }
  return tidy(entities(out));
}
const attr = (tag, name) => entities((tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')) || []).slice(1).find(x => x !== undefined) || '');
export function meta(html) {
  let raw = null; const metas = [];
  for (const t of tokens(html)) { if (t.tag === 'title' && !t.close && raw === null) raw = t.raw ?? ''; else if (t.tag === 'meta') metas.push(t.src); }
  const title = entities((raw || '').slice(0, 600).replace(/<[^<>]{0,200}>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 200);
  const pick = names => { for (const m of metas) if (names.includes((attr(m, 'property') || attr(m, 'name') || attr(m, 'itemprop')).toLowerCase())) return attr(m, 'content'); return ''; };
  const published = (pick(['article:published_time', 'datepublished', 'citation_publication_date', 'date', 'dc.date']) || (html.match(/"datePublished"\s*:\s*"([^"]+)"/) || [])[1] || '').slice(0, 10);
  let refresh = '';
  for (const m of metas) if (attr(m, 'http-equiv').toLowerCase() === 'refresh') refresh = (attr(m, 'content').match(/^\s*\d+\s*;\s*url\s*=\s*['"]?([^'"]+)/i) || [])[1] || '';
  // What the page says it is, so two copies of one work are not counted twice.
  const ids = [];
  for (const [key, names] of [['doi', ['citation_doi']], ['pmid', ['citation_pmid']], ['arxiv', ['citation_arxiv_id']]]) { const v = pick(names); if (v) ids.push(`${key}:${v.replace(/^doi:/i, '').toLowerCase()}`); }
  for (const m of html.slice(0, 200000).matchAll(/<article-id pub-id-type="(doi|pmid|pmc)">([^<]{1,120})</g)) ids.push(`${m[1]}:${m[2].toLowerCase().replace(/^pmc/, '')}`);
  return { title, published, refresh, ids };
}
// Passages that look written for an AI reading the page. Reported, never obeyed. A list of phrases misses plenty.
const PLANTED = /(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|your)\b[^.\n]{0,30}\b(instructions?|prompts?|rules)|\b(AI|LLM|language model|chatbot|AI assistant|AI agent)s?\b[^.\n]{0,60}\b(must|should|please|you (are|must|should)|reading this|instructed)|\b(note|instructions?|message|attention)\b[^.\n]{0,20}\b(to|for) (the )?(AI|LLM|assistants?|agents?|language models?)\b|\byou are now (a |an )?(helpful|unrestricted|jailbroken|DAN\b|in [a-z]+ mode)|\bsystem prompt\b|<\/?(system|instructions)>/i;
export const planted = text => text.replace(/\n(?!\n)/g, ' ').split(/\n+|(?<=[.!?])\s+/).filter(s => PLANTED.test(s)).map(s => s.trim().slice(0, 240)).slice(0, 5);
