// The first step of every investigation: ties this agent to one research folder (guard.mjs does the tying).
//   node open.mjs <...\research\<slug>>
import fs from 'node:fs'; import path from 'node:path';
import { badFolder, updateIndex, LANDS } from './lib.mjs';
const [dir] = process.argv.slice(2);
if (badFolder(dir)) { console.error(badFolder(dir)); process.exit(2); }
const existed = fs.existsSync(path.join(dir, 'state.json'));
fs.mkdirSync(dir, { recursive: true });
updateIndex(path.resolve(dir), '-', 'opened', '', { keep: true });
console.log(existed ? `RESUME ${dir}: it holds earlier work. Read brief.md, the ledger and log.md first.\n  files: ${fs.readdirSync(dir).join(', ')}` : `NEW ${dir}`);
for (const [name, file] of [['library index', path.join(LANDS, 'library', 'index.md')], ['Earlier investigations', path.join(path.dirname(path.resolve(dir)), 'INDEX.md')]])
  console.log(`${name}: ${fs.existsSync(file) ? file + '  (read it)' : 'none yet'}`);
