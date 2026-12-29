// Two things the ticket script does without a model, so that no reviewer is paid for what a script can see.
//   projectCheck(copy)   runs the project's own check, the first line of the file CHECK in the engineer's copy
//   secondLook(t, git)   says what changed since the last review, in repair.md, so that the next one need not start over
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';

const text = f => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch { return ''; } };
const LIMIT = +process.env.HOUSE_CHECK_LIMIT || 100_000; // under the two minutes a session waits for a command

// Only test runners, and no shell: CHECK is written by the maker, and this script stands outside the lock.
const ARG = '(?: (?!-e\\b|-p\\b|--eval|--print|--import|--require|-r\\b)[\\w./:=-]+)*';
const FORMS = [new RegExp(`^node${ARG}$`), new RegExp(`^cargo (?:test|check|clippy)${ARG}$`), /^npm (?:test|run [\w:-]+)$/, new RegExp(`^python -m (?:unittest|pytest)${ARG}$`), new RegExp(`^go (?:test|vet)${ARG}$`)];
export const HOW = 'CHECK is a file at the top of the project. Its first line is the one command that runs all its tests (node --test, node <file>, cargo test, npm test, npm run <name>, python -m unittest or pytest, go test), done within 90 seconds and leaving no files behind. Below it, in a few lines: how to start the thing and use it as its user would. If nothing in it can be tested by a command, the first line is "none: <why>"';

// null when all is well, else what is wrong.
export function projectCheck(copy) {
  const command = text(path.join(copy, 'CHECK')).split('\n')[0].trim();
  if (!command) return { missing: true, why: `the project has no check of its own. ${HOW}` };
  if (/^none: \S/i.test(command)) return null;
  if (!FORMS.some(f => f.test(command)) || /(^|[ /=])\.\.(\/|$)|[ =]\/|[A-Za-z]:\//.test(command)) return { why: `the first line of CHECK is not a command this script runs: ${command.slice(0, 120)}. ${HOW}` };
  const [program, ...args] = command.split(' '), env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TOKEN|SECRET|PASSWORD|API_KEY|^NODE_OPTIONS$|^NODE_TEST_CONTEXT$/i.test(k)));
  const r = spawnSync(program === 'node' ? process.execPath : program, args, { cwd: copy, env, encoding: 'utf8', windowsHide: true, timeout: LIMIT, maxBuffer: 1 << 26, shell: program === 'npm' && process.platform === 'win32' });
  if (r.error?.code === 'ETIMEDOUT') return { why: `the project's check (${command}) was not done after ${Math.round(LIMIT / 1000)} seconds: make it quicker, or find what hangs` };
  if (r.error) return { why: `the project's check (${command}) could not be started: ${r.error.message}` };
  return r.status === 0 ? null : { why: `the project's own check fails (${command}, code ${r.status}). Its last words:\n${`${r.stdout}\n${r.stderr}`.trim().split('\n').slice(-25).join('\n').slice(-1800)}` };
}

// A repair is small when it touches little, and a good part of the code stayed as it was judged. Lists of packages do not count.
const SMALL = 250, PART = 0.5, NOISE = /(^|\/)(package-lock\.json|Cargo\.lock|yarn\.lock|go\.sum)$/;
export function secondLook(t, git) {
  const file = path.join(t.dir, 'repair.md'), full = () => { fs.rmSync(file, { force: true }); return false; };
  try {
    const before = t.log.findLast(l => l.what === 'reviewer-back' && l.more); if (!before || !t.branch) return full();
    const [verdict, version] = before.more.split(' '), old = version.split('+')[0], since = t.log.filter(l => l.i > before.i);
    // Another plan, a smaller ticket or a review that was sent back: everything is looked at again.
    if (old === t.branch || since.some(l => ['planner-back', 'smaller', 'approved', 'redo-reviewer'].includes(l.what))) return full();
    git(t.code, 'merge-base', '--is-ancestor', old, t.branch);
    const rows = git(t.code, 'diff', '--numstat', old, t.branch).split('\n').filter(Boolean).map(r => r.split('\t')).filter(r => !NOISE.test(r[2]));
    const changed = rows.reduce((n, [a, d]) => n + (+a || 0) + (+d || 0), 0), all = git(t.code, 'diff', '--numstat', '4b825dc642cb6eb9a060e54bf8d69288fbee4904', t.branch).split('\n').map(r => r.split('\t')).filter(r => r[2] && !NOISE.test(r[2])).reduce((n, [a]) => n + (+a || 0), 0);
    if (changed > SMALL || changed > all * PART) return full();
    const last = path.join(t.dir, 'proof', 'reviews', `${old}.md`); if (!fs.existsSync(last)) return full();
    const why = since.filter(l => ['again', 'mend', 'redo-maker'].includes(l.what)).map(l => l.more), code = t.code.replace(/\\/g, '/');
    fs.writeFileSync(file, `# A second look\nWritten by the ticket script. The version before was judged by another reviewer; this is what happened since.\n\nBefore: ${old}, ${verdict}. That verdict: ${last.replace(/\\/g, '/')}\nNow: ${t.branch}\nSent back for: ${[...new Set(why)].join(' / ') || 'other work of this room was brought in'}\nChanged, ${changed} lines of ${all}:\n${rows.map(([a, d, f]) => `- ${f} +${a} -${d}`).join('\n') || '- only files in result/'}\n\nThe change itself: git -C "${code}" diff ${old} ${t.branch}\n`);
    return true;
  } catch { return full(); }
}
export const keepVerdict = (t, name) => { const to = path.join(t.dir, 'proof', 'reviews'); fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(path.join(t.dir, 'verdict.md'), path.join(to, `${name}.md`)); };
