// Reading posts from public atproto endpoints and counting alt text. No DOM, no login.
const APPVIEW = 'https://public.api.bsky.app';
const TID_CHARS = '234567abcdefghijklmnopqrstuvwxyz';

// Smallest record key at `date`; as a listRecords cursor it skips newer records.
export function tidFor(date) {
  let n = BigInt(date.getTime()) * 1000n << 10n;
  let out = '';
  for (let i = 0; i < 13; i++) { out = TID_CHARS[Number(n & 31n)] + out; n >>= 5n; }
  return out;
}

// What a post record carries: images and video, with how many have alt text. null if neither.
export function mediaOf(record) {
  let embed = record.embed;
  if (embed?.$type === 'app.bsky.embed.recordWithMedia') embed = embed.media;
  if (!embed) return null;
  if (embed.$type === 'app.bsky.embed.video') {
    return { kind: 'video', total: 1, withAlt: embed.alt?.trim() ? 1 : 0 };
  }
  const images = embed.images ?? (embed.$type === 'app.bsky.embed.gallery' ? embed.items : null);
  if (!images?.length) return null;
  return { kind: 'image', total: images.length, withAlt: images.filter(i => i.alt?.trim()).length };
}

export function summarize(posts) {
  const s = { image: { posts: 0, all: 0, some: 0, none: 0, items: 0, withAlt: 0 }, video: { posts: 0, withAlt: 0 }, months: {} };
  for (const p of posts) {
    if (p.kind === 'video') { s.video.posts++; s.video.withAlt += p.withAlt; continue; }
    const im = s.image;
    const full = p.withAlt === p.total;
    im.posts++; im.items += p.total; im.withAlt += p.withAlt;
    im[full ? 'all' : p.withAlt ? 'some' : 'none']++;
    const m = s.months[p.time.slice(0, 7)] ??= { all: 0, missing: 0 };
    m[full ? 'all' : 'missing']++;
  }
  return s;
}

// Every month from the one of `from` to the one of `to`, both "YYYY-MM-DD".
export function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const end = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) return out;
    out.push(key);
    if (++m > 12) { m = 1; y++; }
  }
}

export function cleanActor(input) {
  return input.trim().replace(/^.*\/profile\//, '').split('/')[0].replace(/^@/, '');
}

async function getJson(url, params) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params ?? {})) u.searchParams.set(k, v);
  const res = await fetch(u);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function identify(actor) {
  const did = actor.startsWith('did:') ? actor
    : (await getJson(`${APPVIEW}/xrpc/com.atproto.identity.resolveHandle`, { handle: actor })).did;
  const doc = did.startsWith('did:web:')
    ? await getJson(`https://${did.slice(8)}/.well-known/did.json`)
    : await getJson(`https://plc.directory/${did}`);
  const pds = doc.service?.find(s => s.id.endsWith('#atproto_pds'))?.serviceEndpoint;
  if (!pds?.startsWith('https://')) throw new Error('no data server found for this account');
  const handle = doc.alsoKnownAs?.find(a => a.startsWith('at://'))?.slice(5) ?? did;
  return { did, pds, handle };
}

// Posts with images or video made from `from` to `to` inclusive (UTC days), newest first.
export async function fetchPosts(account, from, to, onProgress = () => {}) {
  const end = new Date(Date.parse(`${to}T00:00:00Z`) + 86400000);
  const oldestKey = tidFor(new Date(`${from}T00:00:00Z`));
  const posts = [];
  let cursor = tidFor(end);
  let read = 0;
  while (cursor) {
    const page = await getJson(`${account.pds}/xrpc/com.atproto.repo.listRecords`,
      { repo: account.did, collection: 'app.bsky.feed.post', limit: 100, cursor });
    for (const { uri, value } of page.records) {
      const rkey = uri.split('/').pop();
      if (rkey < oldestKey) return posts;
      read++;
      const date = new Date(value.createdAt);
      const media = mediaOf(value);
      if (!media || Number.isNaN(date.getTime())) continue;
      const time = date.toISOString();
      if (time.slice(0, 10) < from || time.slice(0, 10) > to) continue;
      posts.push({ time, rkey, ...media, url: `https://bsky.app/profile/${account.did}/post/${rkey}` });
    }
    onProgress(read);
    cursor = page.records.length ? page.cursor : null;
  }
  return posts;
}

export function toCsv(results) {
  // Quote everything; prefix cells a spreadsheet would read as a formula.
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  const rows = [['account', 'posted_utc', 'type', 'with_alt', 'items', 'link']];
  for (const r of results) for (const p of r.posts) rows.push([r.handle, p.time, p.kind, p.withAlt, p.total, p.url]);
  return rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
