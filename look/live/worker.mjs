// Runs inside Orca, beside the page: hands it what is going on, and opens a session when a ticket is pressed.
// It reads the rooms' files and never writes one.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { reader } from './read.mjs';
import { scene, many } from './page/state.js'; import { T } from './page/theme.js';

export default function activate(orca) {
  // Orca runs a copy of this folder, so the house is written down beside it at setup.
  const house = process.env.HOUSE_ROOT || JSON.parse(fs.readFileSync(new URL('house.json', import.meta.url), 'utf8')).house, read = reader(house), same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const places = async () => (await orca.host.call('workspace.list', { includeStatus: true })).workspaces;
  let last = null, asked = 0;
  async function look() {
    if (last && Date.now() - asked < 1500) return last; asked = Date.now();
    const data = read(), at = {};
    // Without Orca's word on who is awake the page still tells what the files say.
    try { const all = await places(); for (const r of data.rooms) { const w = all.find(w => same(w.path, path.join(house, 'rooms', r.id)) || !r.cli && path.basename(w.path).toLowerCase() === r.id); if (w?.status) at[r.id] = w.status.state; } } catch (e) { orca.log(`no word on who is awake: ${e.message}`); }
    data.at = at; return last = { seen: crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16), data };
  }
  orca.panels.handle('look', async ({ seen } = {}) => { const l = await look(); return l.seen === seen ? null : l; });

  const home = async () => (await places()).find(w => same(w.path, house));
  // Orca joins this path to the workspace's own folder, so it must be the short one.
  async function open(file) { const w = await home(); if (!w) throw new Error('The house is not a workspace in Orca'); await orca.host.call('workspace.open', { workspaceId: w.id }); await orca.host.call('editor.open', { workspaceId: w.id, path: `look/${file}` }); }
  if (T.look === 'tree') orca.commands.register('tree', () => open('Overview.house'));
  orca.commands.register('desks', () => open('Tasks.house'));

  // A ticket's own session if it is there, else the room's workspace.
  orca.panels.handle('go', async ({ id }) => {
    const [, room, n] = /^([a-z0-9-]+)-(\d+)$/.exec(String(id)) || []; if (!room) return { sorry: 'I do not know that ticket.' };
    const w = (await places()).find(w => same(w.path, path.join(house, 'rooms', room))); if (!w) return { sorry: `This ${T.words.room} has no workspace in Orca.` };
    const { terminals } = await orca.host.call('terminal.list', { workspaceId: w.id }), t = terminals.find(t => new RegExp(`(^|\\s)${n} · `).test(t.title || ''));
    if (t) await orca.host.call('terminal.focus', { terminalId: t.id }); else await orca.host.call('workspace.open', { workspaceId: w.id });
    return t ? {} : { sorry: 'Its session is closed, because the ticket is finished. This is its workspace.' };
  });
  // The Tasks button shows the desks; Orca's own page with the GitHub issues stays one press away.
  orca.panels.handle('issues', async () => { await orca.host.call('commands.run', { action: 'view.tasks' }); return {}; });

  let said = '';
  async function bar() {
    try {
      const { data } = await look(), s = scene(data, { now: Date.now() }), n = s.need.length, w = s.work.length;
      const text = [n && (n === 1 ? `${s.need[0].room.name} needs you` : `${n} tickets need you`), w && `${w} at work`].filter(Boolean).join(' · ') || 'All quiet';
      if (text !== said) { await orca.host.call('statusBar.update', { id: 'rooms', text, tone: n ? 'warning' : w ? 'accent' : 'neutral', tooltip: `${many(s.served.length, 'ticket', 'tickets')} ${T.words.done.toLowerCase()} today. Press to see who works on what.` }); said = text; }
    } catch (e) { orca.log(`status bar: ${e.message}`); }
  }
  bar(); const every = setInterval(bar, 10000); every.unref?.();
}
