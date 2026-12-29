// What a blocked account did publicly before the block. No DOM, no network.
import { tidFor } from '../alt-text/analyze.js';

export const COLLECTIONS = ['app.bsky.feed.post', 'app.bsky.feed.repost'];
const SKEW = 5 * 60000; // the clocks of the two records may disagree

const didOf = uri => uri?.replace('at://', '').split('/')[0];

// How a record is aimed at one of the watched DIDs: { kind, target } or null.
export function classify(collection, record, watched) {
  if (collection === 'app.bsky.feed.repost') {
    const uri = record.subject?.uri;
    return watched.has(didOf(uri)) ? { kind: 'reposted', target: uri } : null;
  }
  const parent = record.reply?.parent?.uri, root = record.reply?.root?.uri;
  const quoted = record.embed?.record?.uri ?? record.embed?.record?.record?.uri;
  if (watched.has(didOf(parent))) return { kind: 'replied to', target: parent };
  if (watched.has(didOf(quoted))) return { kind: 'quoted', target: quoted };
  const mentions = (record.facets ?? []).flatMap(f => f.features ?? []).some(f => watched.has(f.did));
  if (mentions) return { kind: 'mentioned', target: parent ?? null };
  if (watched.has(didOf(root))) return { kind: 'replied in a thread of', target: root };
  return null;
}

// The record keys to page through for the `days` before a block.
export function keyWindow(blockedAt, days) {
  return { newest: tidFor(new Date(blockedAt.getTime() + SKEW)), oldest: tidFor(new Date(blockedAt.getTime() - days * 86400000)) };
}

// The interactions in the window, in the order they happened. No ranking: order is not a cause.
export function beforeBlock(records, blockedAt, watched, days) {
  const out = [];
  for (const { collection, uri, value } of records) {
    const time = new Date(value.createdAt);
    const age = blockedAt - time;
    if (!(age >= -SKEW && age <= days * 86400000)) continue;
    const hit = classify(collection, value, watched);
    if (hit) out.push({ uri, ...hit, time, text: value.text ?? '' });
  }
  return out.sort((a, b) => a.time - b.time);
}

export function postUrl(uri) {
  const [did, , rkey] = uri.replace('at://', '').split('/');
  return `https://bsky.app/profile/${did}/post/${rkey}`;
}
