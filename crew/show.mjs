// Puts the page the crew is looking at into one tab of Orca's browser, in that room's workspace, so the user can watch.
// Quiet: it opens behind what is on the screen, in its own profile without the user's logins. look.mjs starts it and does not wait.
//   node crew/show.mjs <room folder> <page address>
import { execFileSync } from 'node:child_process'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url';
export const LABEL = 'The crew';
const house = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const real = (...a) => JSON.parse(execFileSync('orca', ['browser', 'tab', ...a, '--json'], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] })).result;
// Only the rooms of this very house: a test in a temporary folder must not open anything.
export const ours = room => path.dirname(path.resolve(room)).toLowerCase() === path.join(house, 'rooms').toLowerCase();
export function show(room, address, tab = real) {
  if (!ours(room) || !/^(file:\/\/\/|https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/])/i.test(address)) return 'not shown';
  const where = ['--worktree', `path:${path.resolve(room).replace(/\\/g, '/')}`], profiles = tab('profile', 'list').profiles;
  const mine = profiles.find(p => p.label === LABEL && p.scope === 'isolated') || (tab('profile', 'create', '--label', LABEL, '--scope', 'isolated'), tab('profile', 'list').profiles.find(p => p.label === LABEL && p.scope === 'isolated'));
  if (!mine) return 'not shown';
  // The new one first, then the old ones away: a tab the user opened there has another profile and is never touched.
  const old = tab('list', ...where).tabs.filter(t => t.profileLabel === LABEL || t.profileId === mine.id);
  tab('create', '--url', address, ...where, '--profile', mine.id);
  for (const t of old) tab('close', '--page', t.browserPageId, ...where);
  return 'shown';
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { console.log(show(process.argv[2], process.argv[3])); } catch { /* watching is a pleasure, never a reason to stop the work */ } }
