// What a blocked account did publicly before the block. No DOM, no network.
import { tidFor } from '../alt-text/analyze.js?v=863de6a255';

export const COLLECTIONS = ['app.bsky.feed.post', 'app.bsky.feed.repost'];
const SKEW = 5 * 60000; // the clocks of the two records may disagree

const didOf = uri => uri?.replace('at://', '').split('/')[0];
const quotedUri = record => record.embed?.record?.uri ?? record.embed?.record?.record?.uri;

// How a record is aimed at one of the watched DIDs: { kind, target } or null.
export function classify(collection, record, watched) {
  if (collection === 'app.bsky.feed.repost') {
    const uri = record.subject?.uri;
    return watched.has(didOf(uri)) ? { kind: 'reposted', target: uri } : null;
  }
  const parent = record.reply?.parent?.uri, root = record.reply?.root?.uri, quoted = quotedUri(record);
  if (watched.has(didOf(parent))) return { kind: 'replied to', target: parent };
  if (watched.has(didOf(quoted))) return { kind: 'quoted', target: quoted };
  const mentions = (record.facets ?? []).flatMap(f => f.features ?? []).some(f => watched.has(f.did));
  if (mentions) return { kind: 'mentioned', target: parent ?? null };
  if (watched.has(didOf(root))) return { kind: 'replied in a thread of', target: root };
  return null;
}

// The same for any record, whoever it was aimed at.
export function describe(collection, record) {
  if (collection === 'app.bsky.feed.repost') return { kind: 'reposted', target: record.subject?.uri ?? null };
  const parent = record.reply?.parent?.uri, quoted = quotedUri(record);
  if (parent) return { kind: 'replied to', target: parent };
  if (quoted) return { kind: 'quoted', target: quoted };
  return { kind: 'posted', target: null };
}

// The record key to start paging back from.
export const startKey = blockedAt => tidFor(new Date(blockedAt.getTime() + SKEW));

const rkey = r => r.uri.split('/').pop();

// Several newest-first async streams of records as one newest-first stream.
export async function* newestFirst(streams) {
  const heads = await Promise.all(streams.map(s => s.next()));
  for (;;) {
    let pick = -1;
    heads.forEach((h, i) => { if (!h.done && (pick < 0 || rkey(h.value) > rkey(heads[pick].value))) pick = i; });
    if (pick < 0) return;
    yield heads[pick].value;
    heads[pick] = await streams[pick].next();
  }
}

// The reply's parent if it was to one of the `followed` accounts (other than the writer), or null.
export function replyToFollowed(uri, record, followed) {
  const parent = record.reply?.parent?.uri;
  return followed.has(didOf(parent)) && didOf(parent) !== didOf(uri) ? { kind: 'replied to', target: parent } : null;
}

// Who was followed when the block was made, from follow records that still exist.
export const followedAt = (follows, time) => new Set(follows.filter(f => new Date(f.value.createdAt) <= time).map(f => f.value.subject));

// From records newest first: the last `aimed` aimed at a watched account and the last `latest` of
// any kind made before the block, both returned oldest first. With `want.days`, posts older than that
// no longer count as aimed. Stops reading once there is nothing left to look for.
export async function collect(records, blockedAt, watched, want, followed = new Set()) {
  const aimed = [], latest = [], replies = [];
  const wantReplies = want.followed ?? 0;
  let oldest = null;
  const full = () => aimed.length >= want.aimed && latest.length >= want.latest && replies.length >= wantReplies;
  if (!full()) {
    for await (const { collection, uri, value } of records) {
      const time = new Date(value.createdAt);
      if (!(blockedAt - time >= -SKEW)) continue;
      oldest = time;
      const tooOld = want.days > 0 && blockedAt - time > want.days * 86400000;
      if (tooOld && latest.length >= want.latest) break;
      const item = { uri, time, text: value.text ?? '', facets: value.facets ?? [] };
      if (latest.length < want.latest) latest.push({ ...item, ...describe(collection, value) });
      const hit = !tooOld && aimed.length < want.aimed && classify(collection, value, watched);
      if (hit) aimed.push({ ...item, ...hit });
      const reply = !tooOld && replies.length < wantReplies && replyToFollowed(uri, value, followed);
      if (reply) replies.push({ ...item, ...reply });
      if (full()) break;
    }
  }
  return { aimed: aimed.reverse(), latest: latest.reverse(), replies: replies.reverse(), oldest };
}

// A post's text cut into { text, did? } pieces, `did` on the @mentions. Facets count UTF-8 bytes.
export function mentionPieces(text, facets = []) {
  const bytes = new TextEncoder().encode(text), decode = (a, b) => new TextDecoder().decode(bytes.slice(a, b));
  const mentions = facets.map(f => ({ ...f.index, did: f.features?.find(x => x.did)?.did }))
    .filter(m => m.did && m.byteStart >= 0 && m.byteEnd > m.byteStart && m.byteEnd <= bytes.length)
    .sort((a, b) => a.byteStart - b.byteStart);
  const out = [];
  let at = 0;
  for (const { byteStart, byteEnd, did } of mentions) {
    if (byteStart < at) continue;
    if (byteStart > at) out.push({ text: decode(at, byteStart) });
    out.push({ text: decode(byteStart, byteEnd), did });
    at = byteEnd;
  }
  if (at < bytes.length) out.push({ text: decode(at, bytes.length) });
  return out;
}

export function howLongBefore(time, blockedAt) {
  const hours = Math.max(0, (blockedAt - time) / 3600000);
  return hours < 48 ? `${Math.round(hours * 10) / 10} hours` : `${Math.round(hours / 24)} days`;
}

export function postUrl(uri) {
  const [did, , rkey] = uri.replace('at://', '').split('/');
  return `https://bsky.app/profile/${did}/post/${rkey}`;
}
