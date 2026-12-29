import test from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { show } from '../show.mjs';
const room = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../rooms/kites'), page = 'file:///C:/x/a.html';
function orca(profiles = [], tabs = []) { const calls = []; let n = 0; return Object.assign((...a) => { calls.push(a.join(' ')); if (a[1] === 'create' && a[0] === 'profile') profiles.push({ id: 'p1', label: 'The crew', scope: 'isolated' }); if (a[0] === 'create') tabs.push({ browserPageId: `n${++n}`, profileId: 'p1', profileLabel: 'The crew' }); if (a[0] === 'close') tabs.splice(tabs.findIndex(t => t.browserPageId === a[2]), 1); return { profiles, tabs: [...tabs] }; }, { calls, tabs }); }
test('one tab per room, without the logins; what the user opened stays', () => {
  const o = orca([{ id: 'default', label: 'Default', scope: 'default' }], [{ browserPageId: 'user', profileId: null, profileLabel: null }]);
  assert.equal(show(room, page, o), 'shown'); assert.equal(show(room, 'http://127.0.0.1:80/', o), 'shown'); assert.deepEqual(o.tabs.map(t => t.browserPageId), ['user', 'n2']);
  assert.equal(o.calls.filter(c => c.startsWith('profile create')).length, 1); assert.ok(o.calls.filter(c => /^(list|create|close)/.test(c)).every(c => /--worktree path:\S+\/rooms\/kites/.test(c))); assert.ok(o.calls.filter(c => c.startsWith('create')).every(c => /--profile p1$/.test(c) && !/--focus/.test(c)));
});
test('nothing from the internet, and nothing for a folder that is not a room here', () => {
  const o = orca(); for (const [r, a] of [[room, 'https://example.com/'], [room, 'http://localhost.evil.com/'], [room, 'javascript:1'], ['C:/temp/rooms/x', page], [path.join(room, 'code'), page]]) assert.equal(show(r, a, o), 'not shown', a); assert.equal(o.calls.length, 0);
});
