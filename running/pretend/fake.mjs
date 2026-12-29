// A pretend orca and gh. Both keep their world in the file named by FAKE_WORLD.
// `answer` is also used inside the test's own process (world.mjs inProcess), where starting a program is too slow.
import fs from 'node:fs';

export function answer(kind, a, input) {
  const file = process.env.FAKE_WORLD, w = JSON.parse(fs.readFileSync(file, 'utf8'));
  const save = () => fs.writeFileSync(file, JSON.stringify(w));
  const flag = n => { const i = a.indexOf('--' + n); return i < 0 ? undefined : a[i + 1]; };
  const is = (...words) => words.every((x, i) => a[i] === x);
  const out = x => JSON.stringify(x);
  const fail = m => { throw Object.assign(new Error(m), { stderr: m }); };

  if (kind === 'orca') {
    if (w.orcaDown) fail('Orca is not running');
    const ok = result => out({ ok: true, result });
    if (is('account', 'list')) return ok({ rateLimits: { claude: w.claude } });
    if (is('bot', 'list')) return ok({ bots: w.bots.map(name => ({ id: name, name })) });
    if (is('bot', 'item', 'list')) return ok({ items: w.items.filter(i => i.owner.name === flag('bot') && (!flag('link') || i.links.some(l => l.ref === flag('link')))) });
    if (is('bot', 'item', 'show')) { const item = w.items.find(i => i.number === Number(a[3])); return ok({ item, events: [{ id: 'e1', kind: 'commented', actor: { kind: 'owner' }, data: { text: `said on item ${item.number}` }, at: 0 }, ...(item.events || [])] }); }
    if (is('bot', 'item', 'add')) {
      const item = w.newItem = { ...w.template, uid: `u${w.items.length + 1}`, number: w.items.length + 1, title: flag('title'), description: fs.readFileSync(flag('description-file'), 'utf8'), status: flag('status'), links: [{ kind: 'url', ref: flag('link') }], createdAt: Date.parse(process.env.RUNNING_NOW) };
      w.items.push(item); save(); return ok({ item });
    }
    if (is('agent', 'list')) return ok({ agents: w.agents });
    if (is('agent', 'read')) return ok({ state: w.agents.find(x => x.orcaSessionId === a[2])?.state, entries: w.chats?.[a[2]] || [] });
    if (is('agent', 'send') || is('orchestration', 'send')) { if (w.sendFails) fail('no such agent'); w.sent.push(a.filter(x => x !== '--json')); save(); return ok({}); }
    // Terminals: a new one holds a Claude that works at once. A test ends or parks it by changing the world.
    const terms = w.terminals ||= [];
    if (is('terminal', 'list')) return ok({ terminals: terms });
    if (is('terminal', 'create')) {
      if (w.startFails) fail('no such workspace');
      const n = w.tabs = (w.tabs || 0) + 1, t = { handle: `term_${n}`, tabId: `tab${n}`, title: flag('title'), command: flag('command') }; terms.push(t);
      w.agents.push({ orcaSessionId: `cli-${n}`, kind: 'terminal', state: 'working', paneKey: `tab${n}:leaf`, title: flag('title'), worktreeId: 'r::' + flag('worktree').slice(5), updatedAt: Date.parse(process.env.RUNNING_NOW) });
      save(); return ok({ terminal: t });
    }
    if (is('terminal', 'close')) { const t = terms.find(t => t.handle === flag('terminal')); w.terminals = terms.filter(x => x !== t); w.agents = w.agents.filter(x => !String(x.paneKey).startsWith(t.tabId + ':')); save(); return ok({}); }
    if (is('worktree', 'set')) { (w.signs ||= []).push(a.slice(4)); save(); return ok({}); }
    fail('unknown orca ' + a.join(' '));
  }
  if (w.ghDown) fail('error connecting to api.github.com');
  const issue = () => w.issues.find(x => x.number === Number(a[2]));
  if (is('issue', 'list')) return out(w.issues.filter(x => x.state === 'OPEN'));
  if (is('issue', 'view')) return out(issue());
  if (is('issue', 'comment')) { issue().comments.push({ author: { login: 'me' }, body: input ?? fs.readFileSync(0, 'utf8'), url: 'c' + Math.random(), createdAt: new Date().toISOString() }); save(); if (w.dieAfterComment) fail('connection lost'); return ''; }
  if (is('issue', 'close')) { if (w.closeFails) fail('connection lost'); issue().state = 'CLOSED'; save(); return ''; }
  if (is('repo', 'view')) { if (w.missing?.includes(a[2])) fail(`GraphQL: Could not resolve to a Repository with the name '${a[2]}'. (repository)`); return out({ visibility: w.visibility }); }
  if (is('repo', 'create')) { if (w.createFails) fail('HTTP 403'); (w.made ||= []).push(a.slice(2)); w.missing = w.missing.filter(x => x !== a[2]); save(); return ''; }
  fail('unknown gh ' + a.join(' '));
}

export function cli(kind) {
  try { process.stdout.write(answer(kind, process.argv.slice(2))); } catch (e) { process.stderr.write(e.message + '\n'); process.exit(1); }
}
