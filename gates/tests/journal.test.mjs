import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { check } from '../check-format.mjs'; import { add as addEntry } from '../journal.mjs';

const gates = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'journal test '));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const env = root => ({ ...process.env, HOUSE_ROOT: root });
const run = (root, ...a) => spawnSync(process.execPath, [path.join(gates, 'journal.mjs'), ...a], { encoding: 'utf8', env: env(root) });
const args = (o = {}) => Object.entries({ room: 'harbour', ticket: 'harbour-1', who: 'engineer', event: 'step', note: 'Built the form.', ...o }).flatMap(([k, v]) => [`--${k}`, v]);
const files = (root, room = 'harbour') => { const d = path.join(root, 'rooms', room, 'journal'); try { return fs.readdirSync(d).map(f => path.join(d, f)); } catch { return []; } };
const root = name => path.join(base, name);

test('add writes one valid line with its own time, and the caller cannot set the time', () => {
  const r = root('a'); assert.equal(run(r, 'add', ...args({ proof: 'proof/a b.txt' })).status, 0);
  const [f] = files(r); assert.deepEqual(check('journal', f), []);
  const e = JSON.parse(fs.readFileSync(f, 'utf8')); assert.ok(Math.abs(Date.parse(e.at) - Date.now()) < 60000); assert.match(e.at, /[+-]\d\d:\d\d$/); assert.equal(path.basename(f), `${e.at.slice(0, 7)}.jsonl`);
  assert.equal(run(r, 'add', ...args(), '--at', '2000-01-01T00:00:00Z').status, 1);
});

test('refuses what is not a proper event', () => {
  const r = root('b');
  for (const o of [{ event: 'poked' }, { note: '' }, { note: 'x'.repeat(201) }, { note: 'two\nlines' }, { room: '../x' }, { room: 'A b' }, { ticket: '../../x' }, { who: '' }]) assert.equal(run(r, 'add', ...args(o)).status, 1, JSON.stringify(o));
  assert.equal(files(r).length, 0);
});

test('refuses anything that looks like a secret, and never prints it', () => {
  const r = root('c'); const fakes = ['sk-' + 'ant-' + 'a1B2'.repeat(8), 'gh' + 'p_' + 'aB3d'.repeat(9), 'pass' + 'word = "correct-horse-battery"', 'postgres' + '://me:' + 'longsecret@host/db'];
  for (const v of fakes) for (const o of [{ note: `used ${v} to sign in` }, { proof: v.replace(/ /g, '') }]) { const x = run(r, 'add', ...args(o)); assert.equal(x.status, 1, v); assert.ok(!(x.stdout + x.stderr).includes(v)); }
  const own = spawnSync(process.execPath, [path.join(gates, 'journal.mjs'), 'add', ...args({ note: 'the value is plainlooking' + 'value0099' })], { encoding: 'utf8', env: { ...env(r), ['MY_API' + '_KEY']: 'plainlooking' + 'value0099' } });
  assert.equal(own.status, 1); assert.equal(files(r).length, 0);
});

test('many writers at once lose and mix nothing', async () => {
  const r = root('d'); const writers = 12, each = 150;
  const code = `import { add } from ${JSON.stringify(pathToFileURL(path.join(gates, 'journal.mjs')).href)}; const who = process.argv[1]; while (Date.now() < +process.argv[2]); for (let i = 0; i < ${each}; i++) add({ room: 'harbour', who, event: 'step', note: who + ' ' + i + ' ' + 'n'.repeat(150) });`;
  const start = Date.now() + 1500;
  await Promise.all(Array.from({ length: writers }, (_, w) => new Promise((ok, fail) => spawn(process.execPath, ['--input-type=module', '-e', code, `w${w}`, String(start)], { env: env(r), stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', c => c ? fail(new Error(`writer ${w}`)) : ok()))));
  const [f] = files(r); assert.deepEqual(check('journal', f), []);
  const notes = new Set(fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l).note.split(' ').slice(0, 2).join(' '))); assert.equal(notes.size, writers * each);
});

test('a line cut short by a stop does not swallow the next one', () => {
  const r = root('e'); run(r, 'add', ...args()); const [f] = files(r); fs.appendFileSync(f, '{"at":"2026-'); run(r, 'add', ...args({ note: 'after the stop' }));
  assert.match(run(r, 'show', 'harbour-1').stdout, /after the stop[\s\S]*1 unreadable/);
});

test('show tells one ticket in plain lines; summary counts per room', () => {
  const r = root('f'); process.env.HOUSE_ROOT = r; // the gates' own entries come in through add(), not the command line
  const add = o => addEntry({ room: 'harbour', ticket: 'harbour-1', who: 'engineer', note: 'x', ...o });
  add({ event: 'started', note: 'Began.' }); add({ event: 'waiting', note: 'Which colour?' }); add({ event: 'sealed', note: 'Refused: git push' }); add({ event: 'stepped-in', who: 'user', note: 'Had to restart it.' });
  add({ ticket: 'harbour-2', event: 'served', note: 'Served.', proof: 'proof/a.txt' }); add({ ticket: 'harbour-3', event: 'stalled', note: 'No movement.' });
  add({ ticket: 'harbour-4', event: 'waiting', note: 'q' }); add({ ticket: 'harbour-4', event: 'answered', note: 'a' }); add({ room: 'meadow', ticket: 'meadow-1', event: 'served', note: 'ok' });
  const s = run(r, 'show', 'harbour-1').stdout.trim().split('\n'); assert.equal(s.length, 4); assert.match(s[1], /^\d{4}-\d\d-\d\d \d\d:\d\d  engineer waiting: Which colour\?$/);
  assert.match(run(r, 'show', 'harbour-9').stdout, /nothing written/);
  const sum = run(r, 'summary', '--since', '1d').stdout;
  assert.match(sum, /harbour: served 1 \(harbour-2\); waiting 1 \(harbour-1\); sealed 1; stalled 1 \(harbour-3\); you had to step in 1/); assert.match(sum, /meadow: served 1/);
  assert.match(run(r, 'summary', '--since', '2999-01-01').stdout, /harbour: served 0; waiting 1/); assert.equal(run(r, 'summary', '--since', 'yesterday').status, 1); assert.equal(run(r, 'summary').status, 2);
});

// ======== repair round ========
test('no agent signs as the user, the final check or the lock', () => {
  const r = root('g');
  for (const o of [{ who: 'user' }, { who: 'user' }, { who: 'the user' }, { who: 'final-check' }, { who: 'lock' }, { event: 'passed' }, { event: 'sealed' }]) assert.equal(run(r, 'add', ...args(o)).status, 1, JSON.stringify(o));
  assert.equal(files(r).length, 0);
});

test('refuses passwords and tokens written in words or assignments', () => {
  const r = root('h'); const v = 'hunter2' + 'hunter2';
  for (const note of [`the password is ${v}`, `Password was: ${v}`, 'DB_' + `PASS=${v}`, 'export API_' + `TOKEN=${v}`, 'sent Bear' + `er ${v}${v}`, 'Authorization: bear' + `er ${v}`]) assert.equal(run(r, 'add', ...args({ note })).status, 1, note);
  for (const note of ['The password is wrong and the login page says so.', 'Added a bearer token check to the API.', 'Set PASS=1 in the matrix.', 'the token is stored server side', 'Fixed the passing of keys=values in the form.']) assert.equal(run(r, 'add', ...args({ note })).status, 0, note);
});
