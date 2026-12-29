// Offers one checked claim to the library as a fact. Only the librarian moves it from the inbox.
//   node offer.mjs <research folder> <claim id> <fact-slug> "<applies when>" [check-after YYYY-MM-DD]
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { LANDS, badFolder, isMain, localStamp } from './lib.mjs';
import { validate } from './validate.mjs';
import { check } from '../../gates/check-format.mjs';

export function offer(dir, claimId, slug, appliesWhen, after) {
  const no = m => { throw new Error(m); };
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(slug || '')) no('the fact slug may hold only lower-case letters, digits and dashes');
  if (!appliesWhen || /[\r\n]/.test(appliesWhen)) no('say in one line when the fact applies');
  const r = validate(dir); if (r.errors.length) no('the investigation does not pass the validator, so nothing is offered');
  const c = r.claims.find(x => x.id === claimId) || no(`no claim ${claimId}`);
  if (!['fact', 'estimate'].includes(c.type) || !['established', 'strongly supported'].includes(c.label)) no('only a fact or estimate labelled established or strongly supported is offered');
  const today = localStamp().slice(0, 10);
  const due = after || `${+today.slice(0, 4) + 1}${today.slice(4)}`.replace('-02-29', '-02-28');
  const proof = c.sources.map(id => { const s = r.sources.find(x => x.id === id); return `${s.url} (read ${s.accessed})`; });
  const text = `---\nid: ${slug}\nkind: fact\nstatus: offered\nlearned: ${today}\ncheck-after: ${due}\nfrom: research/${path.basename(dir)}\napplies-when: ${appliesWhen}\n---\n**What happened:** Researched and checked (${c.label}, ${c.rubric}).\n**Lesson:** ${c.text.replace(/\s+/g, ' ')}\n**Proof:** ${proof.join('; ')}\n`;
  const inbox = path.join(LANDS, 'library', 'inbox'), to = path.join(inbox, slug + '.md');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offer-')), draft = path.join(tmp, slug + '.md');
  try {
    fs.writeFileSync(draft, text);
    const problems = check('lesson', draft); if (problems.length) no('not a good lesson: ' + problems.join('; '));
    fs.mkdirSync(inbox, { recursive: true });
    try { fs.writeFileSync(to, text, { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') no(`${slug} is already in the inbox. Nothing is overwritten.`); throw e; }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return to;
}
if (isMain(import.meta.url)) {
  const [dir, claim, slug, when, after] = process.argv.slice(2);
  if (badFolder(dir) || !when) { console.error(badFolder(dir) || 'Usage: node offer.mjs <research folder> <claim id> <fact-slug> "<applies when>" [check-after]'); process.exit(2); }
  try { console.log('OFFERED ' + offer(path.resolve(dir), claim, slug, when, after)); } catch (e) { console.log('REFUSED ' + e.message); process.exit(1); }
}
