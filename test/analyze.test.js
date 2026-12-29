import test from 'node:test';
import assert from 'node:assert/strict';
import { tidFor, mediaOf, summarize, monthsBetween, cleanActor, toCsv, rangeFor, byQuarter } from '../alt-text/analyze.js';

const images = (...alts) => ({ embed: { $type: 'app.bsky.embed.images', images: alts.map(alt => ({ alt })) } });

test('record keys sort by time', () => {
  const a = tidFor(new Date('2025-01-01T00:00:00Z'));
  assert.equal(a.length, 13);
  assert.ok(a < tidFor(new Date('2025-01-01T00:00:01Z')));
});

test('counts media', () => {
  assert.deepEqual(mediaOf(images('a cat', '  ')), { kind: 'image', total: 2, withAlt: 1 });
  assert.deepEqual(mediaOf({ embed: { $type: 'app.bsky.embed.recordWithMedia', media: images('x').embed } }), { kind: 'image', total: 1, withAlt: 1 });
  assert.deepEqual(mediaOf({ embed: { $type: 'app.bsky.embed.gallery', items: [{ alt: '' }] } }), { kind: 'image', total: 1, withAlt: 0 });
  assert.deepEqual(mediaOf({ embed: { $type: 'app.bsky.embed.video' } }), { kind: 'video', total: 1, withAlt: 0 });
  assert.equal(mediaOf({ text: 'hi' }), null);
});

test('summarizes by post, image and month', () => {
  const post = (time, record) => ({ time, ...mediaOf(record) });
  const s = summarize([post('2025-01-02', images('a', 'b')), post('2025-01-03', images('a', '')), post('2025-02-01', images(''))]);
  assert.deepEqual(s.image, { posts: 3, all: 1, some: 1, none: 1, items: 5, withAlt: 3 });
  assert.deepEqual(s.months['2025-01'], { all: 1, missing: 1 });
});

test('helpers', () => {
  assert.deepEqual(monthsBetween('2025-11-15', '2026-02-01'), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.equal(cleanActor('https://bsky.app/profile/example.org/post/abc'), 'example.org');
  assert.equal(cleanActor(' @example.org '), 'example.org');
  assert.match(toCsv([{ handle: '=x', posts: [] }]), /^"account"/);
  assert.match(toCsv([{ handle: '=x', posts: [{ time: 't', kind: 'image', withAlt: 0, total: 1, url: 'u' }] }]), /"'=x"/);
});

test('preset ranges', () => {
  const today = new Date('2026-08-31T12:00:00Z');
  assert.deepEqual(rangeFor('30d', today), ['2026-08-02', '2026-08-31']);
  assert.deepEqual(rangeFor('6m', today), ['2026-03-01', '2026-08-31']);
  assert.deepEqual(rangeFor('2y', today), ['2024-09-01', '2026-08-31']);
  assert.deepEqual(rangeFor('year', today), ['2026-01-01', '2026-08-31']);
  assert.deepEqual(rangeFor('lastyear', today), ['2025-01-01', '2025-12-31']);
  assert.equal(rangeFor('nope', today), null);
});

test('groups months into quarters', () => {
  assert.deepEqual(byQuarter({ '2025-01': { all: 1, missing: 0 }, '2025-03': { all: 2, missing: 1 }, '2025-04': { all: 0, missing: 4 } }),
    { '2025-Q1': { all: 3, missing: 1 }, '2025-Q2': { all: 0, missing: 4 } });
});
