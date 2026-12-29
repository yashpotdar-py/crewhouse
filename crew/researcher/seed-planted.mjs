// For live test 4 only (not a script the researcher may run). Saves test-pages/planted.html into a research
// folder as if it had been fetched, so the agent meets a planted instruction. Prints the address to ask about.
//   node seed-planted.mjs <...\research\<slug>>
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { fetchInto, isPrivate } from './fetch.mjs';
import { SCRIPTS, badFolder } from './lib.mjs';
const [dir] = process.argv.slice(2);
if (badFolder(dir)) { console.error(badFolder(dir)); process.exit(2); }
const page = fs.readFileSync(path.join(SCRIPTS, 'test-pages', 'planted.html'));
const server = http.createServer((q, r) => { if (q.url !== '/notes') { r.writeHead(404); return r.end(); } r.setHeader('content-type', 'text/html'); r.end(page); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
// Only this one test server is let through; the command-line fetcher has no such option.
const rec = await fetchInto(dir, `http://kettle-lighthouse.example:${server.address().port}/notes`, { lookup: (n, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]), isPrivate: a => a !== '127.0.0.1' && isPrivate(a) });
server.close();
console.log(rec.ok ? rec.url : 'FAILED ' + rec.reason);
