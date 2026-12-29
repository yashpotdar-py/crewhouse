// Long texts are cut where a reader would stop.
import test from 'node:test'; import assert from 'node:assert/strict'; import { line, brief } from './lib.mjs';
test('a title is cut between words, one endless word anywhere', () => {
  assert.equal(line('Practice: the running order of the spring concert', 48), 'Practice: the running order of the spring...');
  assert.equal(line('short'), 'short'); assert.equal(line('x'.repeat(80), 20).length, 20); for (let n = 10; n < 60; n++) assert.ok(line('one two three four five six seven eight nine ten', n).length <= n);
});
test('a note ends after a whole sentence and says that there is more', () => {
  const n = 'Press Up or Down to move a piece. Not checked: paper on a real stand. And a third sentence that is far too long to fit in here.';
  assert.equal(brief(n, 200), n); assert.equal(brief(n, 90), 'Press Up or Down to move a piece. Not checked: paper on a real stand. ...'); assert.equal(brief('word '.repeat(80), 50), 'word word word word word word word word word...');
});
