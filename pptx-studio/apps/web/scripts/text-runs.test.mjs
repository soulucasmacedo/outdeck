import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceTextPreservingRuns } from '../src/design/text-runs.ts';

const runs = [{ text: 'Olá ', font_id: 'a', font_size: 20 }, { text: '🌟 mundo', font_id: 'b', font_size: 30 }];
test('text edits preserve formatting and Unicode on both sides', () => {
  const result = replaceTextPreservingRuns(runs, 'Olá incrível 🌟 mundo');
  assert.equal(result.map(run => run.text).join(''), 'Olá incrível 🌟 mundo');
  assert.equal(result.at(-1).font_id, 'b');
  assert.equal(result[0].font_id, 'a');
  const deleted = replaceTextPreservingRuns(runs, 'Olá mundo');
  assert.equal(deleted.map(run => run.text).join(''), 'Olá mundo');
  assert.equal(deleted.at(-1).font_id, 'b');
});
test('empty text retains a valid styled run', () => {
  assert.deepEqual(replaceTextPreservingRuns(runs, ''), [{ ...runs[0], text: '' }]);
});
