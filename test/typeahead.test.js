import test from 'node:test';
import assert from 'node:assert/strict';
import { lastWord, visible } from '../alt-text/typeahead.js';

test('completes the word being typed', () => {
  assert.deepEqual(lastWord('a.example @nd'), { before: 'a.example ', word: 'nd' });
  assert.deepEqual(lastWord('a.example, '), { before: 'a.example, ', word: '' });
});

test('leaves out accounts hidden from logged-out visitors', () => {
  const label = (did, src) => ({ did, labels: [{ val: '!no-unauthenticated', src }] });
  assert.deepEqual(visible([label('a', 'a'), label('b', 'someone'), { did: 'c' }]).map(a => a.did), ['b', 'c']);
});
