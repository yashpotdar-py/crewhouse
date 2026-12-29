// Setup from beginning to end, in made-up user folders and with a stand-in for Orca. Nothing real is touched.
import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const kit = path.dirname(fileURLToPath(import.meta.url)), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'setup-'))), home = path.join(base, 'home'), house = path.join(base, 'crew'), bots = path.join(home, '.orca', 'bots'), log = path.join(base, 'orca.json'), slash = p => p.replace(/\\/g, '/');
fs.mkdirSync(bots, { recursive: true }); fs.writeFileSync(log, '{"calls":[],"setups":[],"autos":[],"agreed":false}');
fs.writeFileSync(path.join(base, 'orca.mjs'), `import fs from 'node:fs'; const f = ${JSON.stringify(log)}, s = JSON.parse(fs.readFileSync(f)), a = process.argv.slice(2).filter(x => x !== '--json'), opt = k => a[a.indexOf(k) + 1]; s.calls.push(a);
const two = a.slice(0, 2).join(' '); let result = {}, bad; if (two === 'bot list') result = { bots: [] }; else if (a[0] === 'status') result = { app: { running: true }, runtime: { appVersion: '1' } }; else if (two === 'project setups') result = { setups: s.setups }; else if (two === 'repo add') s.setups.push({ id: 's' + s.setups.length, path: opt('--path') });
else if (two === 'project setup-delete') s.setups = s.setups.filter(x => x.id !== opt('--setup')); else if (two === 'automations list') result = { automations: s.autos }; else if (two === 'automations create') s.autos.push({ id: 'a' + s.autos.length, name: opt('--name'), prompt: opt('--prompt'), precheck: opt('--precheck') }); else if (two === 'automations remove') s.autos = s.autos.filter(x => x.id !== a[2]);
else if (two === 'plugin install' && !s.agreed) bad = { code: 'approval_required', message: 'needs approval' }; fs.writeFileSync(f, JSON.stringify(s)); console.log(JSON.stringify(bad ? { ok: false, error: bad } : { ok: true, result })); process.exit(bad ? 3 : 0);`);
const env = { ...process.env, HOUSE_HOME: home, HOUSE_SETUP_ORCA: path.join(base, 'orca.mjs'), RUNNING_ORCA: path.join(base, 'orca.mjs'), RUNNING_STATE: path.join(base, 'state') }; delete env.HOUSE_ROOT;
const setup = (...a) => { const r = spawnSync(process.execPath, [path.join(kit, 'setup.mjs'), ...a], { encoding: 'utf8', env }); return { code: r.status, out: r.stdout + r.stderr }; }, world = () => JSON.parse(fs.readFileSync(log, 'utf8')), get = f => fs.readFileSync(path.join(house, f), 'utf8');
const answers = (name, o) => { const f = path.join(base, name); fs.writeFileSync(f, JSON.stringify(o)); return f; };
after(() => { spawnSync(process.execPath, [path.join(house, 'gates/seal.mjs'), 'off', '--bots', bots]); fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); });

test('try: a computer where hooks are switched off, or a model is missing, is found out', () => {
  const bin = path.join(base, 'bin'); fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0claude.mjs" %*\r\n`);
  const tryIt = (hooks, missing) => { fs.writeFileSync(path.join(bin, 'claude.mjs'), `import fs from 'node:fs'; import { spawnSync } from 'node:child_process'; const m = process.argv.at(-1), h = JSON.parse(fs.readFileSync('.claude/settings.json')).hooks.UserPromptSubmit[0].hooks[0]; if (${hooks}) spawnSync(h.command, h.args); if (m === '${missing}') { console.log('no such model'); process.exit(1); } console.log('ok');`);
    const key = Object.keys(env).find(k => /^path$/i.test(k)), r = spawnSync(process.execPath, [path.join(kit, 'setup.mjs'), 'try'], { encoding: 'utf8', env: { ...env, [key]: `${bin};${env[key]}` } }); return { code: r.status, out: r.stdout + r.stderr }; };
  let r = tryIt(true, ''); assert.equal(r.code, 0, r.out); assert.match(r.out, /hooks run here/); r = tryIt(false, ''); assert.equal(r.code, 1); assert.match(r.out, /MISSING hooks do not run/); r = tryIt(true, 'haiku'); assert.equal(r.code, 1); assert.match(r.out, /MISSING haiku: no such model/);
});
test('new: refuses what would go wrong later, and leaves nothing behind', () => {
  const ok = answers('ok.json', {}), no = (folder, file, re) => { const r = setup('new', folder, file); assert.equal(r.code, 1, r.out); assert.match(r.out, re); assert.ok(!fs.existsSync(folder) || folder === kit); };
  no(path.join(base, 'with space'), ok, /no spaces/); no(path.join(base, 'OneDrive', 'x'), ok, /synchronised/); no(path.join(kit, 'mine'), ok, /outside this kit/);
  for (const [o, re] of [[{ theme: 'none' }, /no theme/], [{ assistant: 'Librarian' }, /cannot be the assistant/], [{ assistant: 'a"; rm' }, /plain words/], [{ hours: { morning: '9:00' } }, /written like/], [{ hours: { evening: '23:30' } }, /before/], [{ backup: {} }, /backup is/], [{ notes: 'x' }, /notes is/]]) no(path.join(base, 'h'), answers('no.json', o), re);
});
test('new: a house of its own, with the names, the hours and nothing switched on that sends anything', () => {
  const r = setup('new', house, answers('a.json', { theme: 'professional', assistant: 'Zoë', hours: { morning: '09:00', evening: '17:30', night: '19:00' }, backup: null, notes: null, allowance: false })); assert.equal(r.code, 0, r.out); assert.match(r.out, /called zoe/);
  const c = JSON.parse(get('running/config.json')); assert.deepEqual([c.chief, c.repo, c.owner, c.mainRemote, c.codeRemote, c.pictureRemote, c.allowance, c.hours.evening], ['zoe', null, null, null, null, null, false, '17:30']);
  assert.match(get('library/index.md'), /silence-must-mean-checked/); assert.match(get('README.md'), /You talk to Zoë/); assert.match(get('look/live/page/theme.js'), /"assistant":"Zoë"/); assert.ok(!fs.existsSync(path.join(house, 'look/Overview.house')));
  const git = (...a) => spawnSync('git', ['-C', house, ...a], { encoding: 'utf8' }).stdout.trim(); assert.equal(git('remote'), ''); assert.equal(git('status', '--porcelain'), ''); assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  assert.equal(setup('new', house, answers('b.json', {})).code, 1, 'never into a folder that holds something');
});
test('next: does what needs nobody, and asks for one thing at a time', () => {
  let r = setup('next', house); assert.equal(r.code, 1); assert.match(r.out, /tests have not passed yet/); const f = path.join(house, '.setup.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), tested: 'by hand' }));
  r = setup('next', house); assert.equal(r.code, 3, r.out); assert.match(r.out, /live page[\s\S]*live-yes/); assert.equal(setup('said', house, 'live-yes').code, 0);
  r = setup('next', house); assert.equal(r.code, 3, r.out); assert.match(r.out, /orca plugin install/); assert.ok(!world().calls.some(c => c.includes('--approve')), 'never agrees for the person');
  fs.writeFileSync(log, JSON.stringify({ ...world(), agreed: true })); r = setup('next', house); assert.equal(r.code, 3, r.out); assert.match(r.out, /Name: zoe[\s\S]*Ask for approval[\s\S]*Look around/);
  assert.equal(setup('said', house, 'bot-ready').code, 0); r = setup('next', house); assert.equal(r.code, 3, 'said, but there is no such bot'); fs.mkdirSync(path.join(bots, 'zoe'), { recursive: true }); fs.writeFileSync(path.join(bots, 'zoe', 'bot.json'), '{}'); fs.writeFileSync(path.join(bots, 'zoe', 'SOUL.md'), 'from Orca');
  r = setup('next', house); assert.equal(r.code, 0, r.out); assert.match(r.out, /Finished/);
});
test('what is there afterwards: pages filled in, two schedules, a closed seal; again changes nothing', () => {
  const soul = fs.readFileSync(path.join(bots, 'zoe', 'SOUL.md'), 'utf8'), pages = [soul, ...['.claude/agents/engineer.md', '.claude/agents/researcher.md', '.orca/bots/zoe/.claude/settings.json'].map(f => fs.readFileSync(path.join(home, f), 'utf8')), get('rooms/research/.claude/output-styles/lead.md'), get('rooms/research/.claude/settings.json'), get('staff/librarian/.claude/output-styles/lead.md')];
  assert.match(soul, /^# Zoë\n/); assert.match(soul, /calls a room "project", a lead "project lead" and the library "knowledge base"/); for (const p of pages) { assert.doesNotMatch(p, /\{\{/); assert.ok(p.includes(slash(house))); } assert.equal(fs.readFileSync(path.join(bots, 'zoe', 'SOUL.before.md'), 'utf8'), 'from Orca');
  const w = world(); assert.equal(w.autos.length, 2); assert.equal(w.autos[0].precheck, `node ${slash(house)}/running/tick.mjs`); assert.equal(w.setups.length, 3); assert.ok(w.calls.some(c => c.includes('0 13,18 * * *')));
  const seal = spawnSync(process.execPath, [path.join(house, 'gates/seal.mjs'), 'status', '--bots', bots], { encoding: 'utf8' }); assert.equal(seal.status, 0, seal.stdout); assert.throws(() => fs.appendFileSync(path.join(house, 'gates/lock.json'), ' '));
  const r = setup('next', house); assert.equal(r.code, 0, r.out); assert.equal(world().autos.length, 2); assert.equal(world().setups.length, 3);
});
test('restyle and update: a new name reaches the pages, own files stay, the seal is closed again', () => {
  const seal = c => spawnSync(process.execPath, [path.join(house, 'gates/seal.mjs'), c, '--bots', bots]).status; assert.equal(seal('off'), 0);
  const f = path.join(house, 'running/theme.json'), t = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...t, words: { ...t.words, room: 'client' }, look: 'tree' })); let r = setup('restyle', house); assert.equal(r.code, 0, r.out); assert.match(fs.readFileSync(path.join(bots, 'zoe', 'SOUL.md'), 'utf8'), /calls a room "client"/); assert.ok(fs.existsSync(path.join(house, 'look/Overview.house'))); assert.equal(seal('status'), 0);
  seal('off'); fs.appendFileSync(path.join(house, 'crew/writer.md'), '\nMine.\n'); const n = JSON.parse(get('.setup.json')); n.files['crew/show.mjs'] = 'an older one'; n.files['crew/writer.md'] = 'an older one'; n.files['crew/gone.mjs'] = 'x'; fs.writeFileSync(path.join(house, '.setup.json'), JSON.stringify(n)); fs.writeFileSync(path.join(house, 'library/taste-book.md'), 'my taste');
  r = setup('update', house); assert.equal(r.code, 0, r.out); assert.match(r.out, /Changed by you[\s\S]*crew\/writer\.md/); assert.match(get('crew/writer.md'), /Mine\./); assert.equal(get('library/taste-book.md'), 'my taste'); assert.match(get('running/theme.json'), /client/); assert.equal(seal('status'), 0);
});
test('backup: a folder, complete the first time; off again; never inside the house', () => {
  assert.match(setup('backup', house, path.join(house, 'copy')).out, /inside the house/); assert.match(setup('backup', house, 'somewhere').out, /say off/);
  const to = path.join(base, 'drive'), r = setup('backup', house, to); assert.equal(r.code, 0, r.out); assert.match(r.out, /The backup is complete/); assert.match(spawnSync('git', ['-C', path.join(to, 'house.git'), 'show', 'backup:library/taste-book.md'], { encoding: 'utf8' }).stdout, /my taste/);
  assert.match(get('README.md'), /house\.git/); assert.equal(setup('backup', house, 'off').code, 0); assert.equal(JSON.parse(get('running/config.json')).mainRemote, null); assert.match(get('README.md'), /Backup: off/);
});
test('remove: everything outside the folder goes, the work stays', () => {
  fs.writeFileSync(path.join(house, 'rooms/research/tickets/note.md'), 'work'); const r = setup('remove', house); assert.equal(r.code, 0, r.out); const w = world(); assert.deepEqual([w.autos, w.setups], [[], []]); assert.ok(!fs.existsSync(path.join(home, '.claude/agents/engineer.md'))); assert.ok(!fs.existsSync(path.join(bots, 'zoe', '.claude/settings.json'))); assert.equal(get('rooms/research/tickets/note.md'), 'work'); fs.appendFileSync(path.join(house, 'gates/lock.json'), ' ');
});
