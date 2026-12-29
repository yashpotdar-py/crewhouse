// The second review's cases. The first two run the real scripts as real processes, with a push that is slow.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { world, claude, put, git, bare, HOUR, MIN } from './pretend/world.mjs';
import { tick } from './tick.mjs';
import { next, delivered, startAnswer } from './bot.mjs';
import { backup } from './backup.mjs';
import { restore } from './restore.mjs';
import { readState, change, stateDir } from './lib.mjs';
import { idle } from './watch.mjs';

const script = name => fileURLToPath(new URL(name, import.meta.url));
const hear = () => { const text = next(); delivered(readState().queue.filter(q => q.given).map(q => q.id)); return text; };
const quiet = () => change(s => { s.morning = s.evening = '2026-12-25'; s.queue = []; s.backup = { okAt: Date.parse(process.env.RUNNING_NOW) }; });
const pause = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, ms = 60_000) => { for (const end = Date.now() + ms; !what(); await pause(200)) assert.ok(Date.now() < end, 'waited too long'); };
const KEY = ['sk', 'ant', 'api03', 'D'.repeat(30)].join('-');

// A remote reached through a pretend ssh that takes its time over a push, and can do something while it does.
function slow(w, seconds, meanwhile = ':') {
  const flag = path.join(w.root, 'pushing').replace(/\\/g, '/'), sh = put(w.root, 'ssh.sh', `shift\ncase "$1" in git-receive-pack*) ${meanwhile}; touch '${flag}'; sleep ${seconds};; esac\neval "$1"\n`);
  w.config(c => { c.mainRemote = 'slow:' + c.mainRemote; });
  const env = { ...process.env, GIT_SSH_COMMAND: `sh '${sh.replace(/\\/g, '/')}'`, GIT_SSH_VARIANT: 'simple' }; delete env.RUNNING_BACKUP_INLINE;
  return { flag, env };
}
const run = (env, name, ...args) => new Promise(done => { const p = spawn(process.execPath, [script(name), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', code => done({ code, out })); });
const onRemote = (w, f) => { try { return git(w.cfg.mainRemote.replace('slow:', ''), 'show', `backup:${f}`); } catch { return null; } };

test('3: a damaged state is kept aside, said once, rebuilt from the items, and crashes nothing', async t => {
  const w = world(undefined, t); const file = path.join(stateDir(), 'state.json');
  w.item({ status: 'needs_you', question: { eventId: 'q', text: 'Blue?' } });
  const bad = ['{', 'null', '[]', '{"queue":null}', '{"queue":[{"id":"x"}]}', '{"stall":7}', '{"backup":{"held":3}}', '{"closing":{}}', '{"gap":{"to":5}}', '{"asked":{"a":1}}',
    '{"queue":[{"id":1,"kind":"closing","key":"c","working":5}]}', '{"queue":[{"id":1,"kind":"remind","key":"r","at":"soon"}]}', `{"looked":${Date.parse('2027-12-25')}}`];
  for (const text of bad) {
    fs.writeFileSync(file, text); assert.doesNotThrow(() => next(), text);
    fs.writeFileSync(file, text); await tick();
    assert.equal(fs.readdirSync(stateDir()).filter(f => f.startsWith('state.broken')).length > 0, true, text);
    assert.match(hear(), /damaged[\s\S]*/, text);
    w.later(MIN);
  }
  w.later(HOUR); await tick(); assert.doesNotMatch(next(), /damaged/);
  w.item({ status: 'in_progress' }); w.agent(2, 'done');
  fs.writeFileSync(file, '{'); for (let i = 0; i < 6; i++) { w.later(5 * MIN); await tick(); }
  assert.ok(readState().stall.u2.escalated, 'stuck is found again');
});
