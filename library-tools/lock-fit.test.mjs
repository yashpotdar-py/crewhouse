// The commands in the librarian's and the others' pages, put to the real lock with the real lock.json.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { decide } from '../gates/lock.mjs';

const house = fs.realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const home = os.homedir(), temp = fs.realpathSync.native(os.tmpdir()), L = house.replace(/\\/g, '/');
const cfg = JSON.parse(fs.readFileSync(path.join(house, 'gates', 'lock.json'), 'utf8'));
const call = (bot, role, tool, tool_input) => {
  const dir = ['staff', 'rooms'].map(d => path.join(house, d, bot)).find(d => fs.existsSync(path.join(d, '.claude/settings.json'))) || path.join(home, '.orca', 'bots', bot);
  return decide({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input, cwd: dir, ...(role && { agent_type: role }) }, { house, home, temp, project: dir, cfg }).verdict;
};
const sh = (bot, role, command) => call(bot, role, 'Bash', { command });
const lib = `node ${L}/library-tools/librarian.mjs`;

test('the librarian: every librarian command runs, and nothing else changes the library', () => {
  for (const c of ['intake', 'accept some-id --why "True, and new (proof read)."', 'accept some-id --replaces old-id --why "Better proof"', 'merge some-id --into old-id --why "Same"', 'reject some-id --private --why "A client name"', 'keep some-id --why "Still true"', 'retire some-id --why "Wrong"', 'tell "An offer held an order to approve it."'])
    assert.equal(sh('librarian', undefined, `${lib} ${c}`), 'allow', c);
  for (const f of ['lessons/x.md', 'inbox/mine.md', 'index.md']) assert.notEqual(call('librarian', undefined, 'Write', { file_path: path.join(house, 'library', f), content: 'x' }), 'allow', f);
  for (const c of ['git push', `echo x > ${L}/library/inbox/mine.md`, `cp ${L}/library/index.md ${L}/library/inbox/mine.md`]) assert.notEqual(sh('librarian', undefined, c), 'allow', c);
  assert.equal(call('librarian', undefined, 'Read', { file_path: path.join(house, 'library', 'inbox', 'stalled-ticket-after-crash.md') }), 'allow');
});

test('the advocate, the designer and the reviewer may set a time, tap and type in a picture', () => {
  const t = `${L}/rooms/x/tickets/x-1`; for (const role of ['advocate', 'designer', 'reviewer', 'engineer']) assert.equal(sh('website', role, `node ${L}/crew/look.mjs ${t}/result/a.html ${t}/walk/b.png phone at=17:40 "tap=Change to 22:20" "type=Eat at: 20:00"`), 'allow', role);
  for (const role of ['advocate', 'reviewer']) for (const c of [`at=17:40 ${t}/result/a.html ${L}/rules/b.png`, `${t}/result/a.html "tap=x" ${L}/gates/b.png`]) assert.notEqual(sh('website', role, `node ${L}/crew/look.mjs ${c}`), 'allow', c);
});

test('nobody else runs the librarian', () => {
  for (const role of [undefined, 'researcher']) assert.equal(sh('website', role, `${lib} accept some-id --why "x"`), 'no', String(role));
});

test('the research desk: her own commands run', () => {
  const R = `${L}/rooms/research`, b = 'research';
  for (const c of ['orca bot item list', 'orca bot item add --title "Is this true?" --done-means "Answered with a source" --status in-progress', 'orca bot item set 1 --description "Size: normal"', 'orca bot item comment 1 --text "Yes. How sure: fairly sure."', 'orca bot item done 1', 'orca account list --json', 'orca bot item cancel 1 --reason "not found: no source"', 'orca bot item set 1 --status needs-you --comment "The page is blocked." --ask "Can you send the file?"',
    'orca orchestration send --to bot:website --type status --subject "Question" --body "Answer"', `node ${L}/gates/journal.mjs add --room research --ticket research-1 --who research --event served --note "Answered"`, `node ${L}/gates/final-check.mjs ${R}/tickets/research-1`])
    assert.equal(sh(b, undefined, c), 'allow', c);
  assert.equal(call(b, undefined, 'Write', { file_path: path.join(house, 'rooms', b, 'tickets', 'research-1', 'ticket.md'), content: '- [ ] 1. x | proof: proof/a.txt' }), 'allow');
  assert.equal(call(b, undefined, 'Read', { file_path: path.join(house, 'library', 'index.md') }), 'allow');
  assert.equal(call(b, undefined, 'Agent', { subagent_type: 'researcher', prompt: 'x' }), 'allow');
  assert.equal(call(b, undefined, 'Write', { file_path: path.join(house, 'library', 'lessons', 'x.md') }), 'ask');
});

test('only the assistant runs the daily running script, and only that one', () => {
  for (const c of ['next', 'make 4', 'may-start', 'view', 'close', 'open']) assert.equal(sh('assistant', undefined, `node ${L}/running/bot.mjs ${c}`), 'allow', c);
  for (const [bot, role] of [['website', undefined], ['librarian', undefined], ['assistant', 'planner']]) assert.notEqual(sh(bot, role, `node ${L}/running/bot.mjs next`), 'allow', `${bot} ${role}`);
  assert.equal(sh('assistant', undefined, `node ${L}/running/bot.mjs allow 1`), 'ask', 'a held-back file enters the backup only with a yes');
  for (const f of ['tick', 'backup', 'door']) assert.notEqual(sh('assistant', undefined, `node ${L}/running/${f}.mjs`), 'allow', f);
});
