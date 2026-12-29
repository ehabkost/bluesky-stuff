import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, newestFirst, collect, howLongBefore, mentionPieces, followedAt, replyToFollowed, postUrl } from '../blocks/context.js';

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

const rec = (key, createdAt, reply) => ({ collection: 'app.bsky.feed.post', uri: `at://did:plc:x/app.bsky.feed.post/${key}`,
  value: { createdAt, ...(reply ? { reply: { parent: { uri: reply } } } : {}) } });
async function* stream(...items) { yield* items; }

test('merges streams newest first', async () => {
  const keys = [];
  for await (const r of newestFirst([stream(rec('5'), rec('2')), stream(rec('4'), rec('3')), stream()])) keys.push(r.uri.slice(-1));
  assert.deepEqual(keys, ['5', '4', '3', '2']);
});

test('takes the last few before the block and stops reading', async () => {
  let read = 0;
  async function* records() {
    for (const r of [rec('9', '2025-04-10T00:00:00Z', mine), rec('8', '2025-04-09T12:00:00Z'), rec('7', '2025-04-08T00:00:00Z', other),
      rec('6', '2025-01-01T00:00:00Z', mine), rec('5', '2024-12-01T00:00:00Z', mine)]) { read++; yield r; }
  }
  const blocked = new Date('2025-04-09T13:00:00Z');
  const found = await collect(records(), blocked, watched, { aimed: 1, latest: 2 });
  assert.deepEqual(found.latest.map(f => [f.uri.slice(-1), f.kind]), [['7', 'replied to'], ['8', 'posted']]);
  assert.deepEqual(found.aimed.map(f => f.uri.slice(-1)), ['6']);
  assert.equal(read, 4);
  // With a 3 day limit the old post no longer counts, and reading stops at the first one too old.
  read = 0;
  const recent = await collect(records(), blocked, watched, { aimed: 1, latest: 2, days: 3 });
  assert.deepEqual(recent.aimed, []);
  assert.equal(read, 4);
  assert.equal(howLongBefore(new Date('2025-04-09T12:00:00Z'), blocked), '1 hours');
  assert.equal(howLongBefore(new Date('2025-04-01T13:00:00Z'), blocked), '8 days');
  assert.equal(postUrl(mine), 'https://bsky.app/profile/did:plc:me/post/1');
});

test('finds mentions by their byte positions', () => {
  const facet = (byteStart, byteEnd) => ({ index: { byteStart, byteEnd }, features: [{ did: 'did:plc:me' }] });
  assert.deepEqual(mentionPieces('é @a.example!', [facet(3, 13)]), [{ text: 'é ' }, { text: '@a.example', did: 'did:plc:me' }, { text: '!' }]);
  assert.deepEqual(mentionPieces('hi', [facet(1, 99)]), [{ text: 'hi' }]);
});

test('finds replies to accounts followed by then', async () => {
  const follow = (subject, createdAt) => ({ value: { subject, createdAt } });
  const followed = followedAt([follow('did:plc:y', '2025-01-01T00:00:00Z'), follow('did:plc:late', '2026-01-01T00:00:00Z')], new Date('2025-04-09T13:00:00Z'));
  assert.deepEqual([...followed], ['did:plc:y']);
  const parent = 'at://did:plc:y/app.bsky.feed.post/1';
  assert.equal(replyToFollowed(other, { reply: { parent: { uri: parent } } }, followed).target, parent);
  assert.equal(replyToFollowed(parent, { reply: { parent: { uri: parent } } }, followed), null);
  const found = await collect(stream(rec('3', '2025-04-09T12:00:00Z', parent), rec('2', '2025-04-08T12:00:00Z', other)),
    new Date('2025-04-09T13:00:00Z'), watched, { aimed: 0, latest: 0, followed: 5 }, followed);
  assert.deepEqual(found.replies.map(f => f.uri.slice(-1)), ['3']);
});
