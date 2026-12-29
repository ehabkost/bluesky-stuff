import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, beforeBlock, postUrl } from '../blocks/context.js';

const watched = new Set(['did:plc:me']);
const mine = 'at://did:plc:me/app.bsky.feed.post/1', other = 'at://did:plc:x/app.bsky.feed.post/2';

test('finds what is aimed at a watched account', () => {
  const post = 'app.bsky.feed.post';
  assert.equal(classify(post, { reply: { parent: { uri: mine } } }, watched).kind, 'replied to');
  assert.equal(classify(post, { embed: { record: { record: { uri: mine } } } }, watched).kind, 'quoted');
  assert.equal(classify(post, { facets: [{ features: [{ did: 'did:plc:me' }] }] }, watched).kind, 'mentioned');
  assert.equal(classify(post, { reply: { parent: { uri: other }, root: { uri: mine } } }, watched).kind, 'replied in a thread of');
  assert.equal(classify('app.bsky.feed.repost', { subject: { uri: mine } }, watched).kind, 'reposted');
  assert.equal(classify(post, { reply: { parent: { uri: other } } }, watched), null);
});

test('keeps only the window before the block, oldest first', () => {
  const rec = createdAt => ({ collection: 'app.bsky.feed.post', uri: createdAt, value: { createdAt, reply: { parent: { uri: mine } } } });
  const found = beforeBlock(['2025-04-09T12:00:00Z', '2025-04-01T00:00:00Z', '2025-04-08T00:00:00Z', '2025-04-10T00:00:00Z'].map(rec),
    new Date('2025-04-09T13:00:00Z'), watched, 7);
  assert.deepEqual(found.map(f => f.uri), ['2025-04-08T00:00:00Z', '2025-04-09T12:00:00Z']);
  assert.equal(postUrl(mine), 'https://bsky.app/profile/did:plc:me/post/1');
});
