import test from 'node:test';
import assert from 'node:assert/strict';
import { lastWord, visible } from '../alt-text/typeahead.js';

test('completes the word being typed', () => {
  assert.deepEqual(lastWord('a.example @nd'), { before: 'a.example ', word: 'nd' });
  assert.deepEqual(lastWord('a.example, '), { before: 'a.example, ', word: '' });
});

test('suggests a hidden account only by its whole name, and by handle alone', () => {
  const label = (did, src) => ({ did, handle: `${did}.example`, displayName: 'N', labels: [{ val: '!no-unauthenticated', src }] });
  const actors = [label('a', 'a'), label('b', 'someone')];
  assert.deepEqual(visible(actors, 'exa').map(a => a.did), ['b']);
  assert.deepEqual(visible(actors, 'A')[0], { did: 'a', handle: 'a.example' });
  assert.deepEqual(visible(actors, 'a.example').map(a => a.did), ['a', 'b']);
});
