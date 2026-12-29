// How many independent origins stand behind some sources. A publisher counts once, however many addresses it
// has; a host that carries others' work (an archive, a paper repository) counts by the work it carries.
import { bare } from './lib.mjs';

const CARRIER = /(^|\.)(ebi\.ac\.uk|europepmc\.org|nih\.gov|doi\.org|arxiv\.org|biorxiv\.org|medrxiv\.org|ssrn\.com|osf\.io|preprints\.org|zenodo\.org|researchgate\.net|semanticscholar\.org|crossref\.org|archive\.org|archive\.(ph|today|is)|jstor\.org|sciencedirect\.com|springer\.com|wiley\.com|tandfonline\.com|github\.com|wikisource\.org)$/;
// Shared hosts where each first label is a different publisher.
const HOSTED = /(^|\.)(github\.io|substack\.com|wordpress\.com|blogspot\.com|medium\.com)$/;
const original = u => { const m = u.match(/^https?:\/\/web\.archive\.org\/web\/[^/]+\/(https?:\/?\/?.*)$/i); return m ? original(m[1].replace(/^(https?:)\/*/i, '$1//')) : u; };
const host = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return u; } };
export function publisher(u) {
  const p = host(u).split('.').filter(x => !/^(www\d?|m|amp)$/.test(x));
  const n = HOSTED.test(p.join('.')) || (p.at(-1)?.length === 2 && /^(co|com|gov|org|net|ac|edu)$/.test(p.at(-2))) ? 3 : 2;
  return p.slice(-n).join('.');
}
function identities(url) {
  let u; try { u = decodeURIComponent(url); } catch { u = url; }
  const out = [];
  const arxiv = u.match(/arxiv\.org\/(?:abs|html|pdf)\/([\w.\/-]+?)(?:v\d+)?(?:\.pdf)?(?:[?#]|$)/i) || u.match(/10\.48550\/arxiv\.([\w.]+?)(?:v\d+)?(?:[?&#]|$)/i);
  if (arxiv) out.push('arxiv:' + arxiv[1].toLowerCase());
  const doi = u.match(/(?:doi\.org\/|works\/|DOI[:=]"?)(10\.\d{4,9}\/[^\s?&#"']+)/i); if (doi && !arxiv) out.push('doi:' + doi[1].toLowerCase().replace(/\/$/, ''));
  const pmid = u.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i) || u.match(/EXT_ID:(\d+)/i) || u.match(/[?&]id=(\d+)/); if (pmid) out.push('pmid:' + pmid[1]);
  const pmc = u.match(/(?:articles\/|rest\/|PMCID:)PMC(\d+)/i); if (pmc) out.push('pmc:' + pmc[1]);
  return out;
}
export function origins(list, pages) {
  const groups = []; let unnamed = 0;
  for (const s of list) {
    const url = original(bare(s.url)), carried = CARRIER.test(host(url));
    const works = [...identities(url), ...pages.filter(p => bare(p.url) === bare(s.url)).flatMap(p => p.ids || []), ...(s.work ? [`work:${String(s.work).toLowerCase().replace(/\W+/g, ' ').trim()}`] : [])];
    if (carried && !works.length) { unnamed++; continue; } // it cannot show that it is another work
    const keys = [`o:${String(s.origin).toLowerCase()}`, ...works, ...(carried ? [] : [`site:${publisher(url)}`])];
    const copies = g => keys.some(k => g.keys.has(k)) || s.quotes.some(q => g.quotes.some(x => q.split(' ').length >= 8 && x.split(' ').length >= 8 && (x.includes(q) || q.includes(x))));
    const hit = groups.filter(copies), g = { keys: new Set(keys), quotes: [...s.quotes] };
    for (const h of hit) { h.keys.forEach(k => g.keys.add(k)); g.quotes.push(...h.quotes); groups.splice(groups.indexOf(h), 1); }
    groups.push(g);
  }
  return groups.length || (unnamed ? 1 : 0);
}
