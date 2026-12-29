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

// Preset time ranges, as [value, label].
export const RANGES = [['30d', 'Last 30 days'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months'],
  ['year', 'This year'], ['lastyear', 'Last year'], ['2y', 'Last 2 years'], ['5y', 'Last 5 years'], ['all', 'All time']];

// [from, to] as "YYYY-MM-DD" (UTC) for a preset, ending today. null for an unknown value.
export function rangeFor(range, today = new Date()) {
  const day = d => d.toISOString().slice(0, 10);
  const y = today.getUTCFullYear(), m = today.getUTCMonth(), d = today.getUTCDate();
  // The day after the same date n months ago; a date that month lacks becomes its last day.
  const monthsAgo = n => {
    const last = new Date(Date.UTC(y, m - n + 1, 0)).getUTCDate();
    return day(new Date(Date.UTC(y, m - n, Math.min(d, last) + 1)));
  };
  const to = day(today);
  const months = { '3m': 3, '6m': 6, '12m': 12, '2y': 24, '5y': 60 }[range];
  if (months) return [monthsAgo(months), to];
  if (range === '30d') return [day(new Date(Date.UTC(y, m, d - 29))), to];
  if (range === 'year') return [`${y}-01-01`, to];
  if (range === 'lastyear') return [`${y - 1}-01-01`, `${y - 1}-12-31`];
  // Bluesky's first posts are from late 2022.
  if (range === 'all') return ['2022-11-01', to];
  return null;
}

// Monthly counts added up by quarter, keyed "YYYY-Qn".
export function byQuarter(months) {
  const out = {};
  for (const [key, m] of Object.entries(months)) {
    const q = `${key.slice(0, 4)}-Q${Math.ceil(Number(key.slice(5)) / 3)}`;
    out[q] ??= { all: 0, missing: 0 };
    out[q].all += m.all;
    out[q].missing += m.missing;
  }
  return out;
}

export function cleanActor(input) {
  return input.trim().replace(/^.*\/profile\//, '').split('/')[0].replace(/^@/, '');
}

// Requests are spaced to stay under 10 a second (Bluesky's data servers allow 3000 per 5 minutes per
// IP address), and everything stops when a server says to slow down or the person presses Stop.
const GAP_MS = 150;
const RESERVE = 300; // leave this much of a server's budget for the person's other Bluesky apps
let run = { signal: undefined, count: 0, next: 0, onRequest: () => {} };

export class Halt extends Error {}

export function startRun(signal, onRequest = () => {}) {
  run = { signal, count: 0, next: 0, onRequest };
}
export const requestCount = () => run.count;

const stopped = () => new Halt('Stopped.');
const limited = headers => {
  const reset = Number(headers.get('ratelimit-reset'));
  const until = reset ? `after ${new Date(reset * 1000).toISOString().slice(11, 16)} UTC` : 'in a few minutes';
  return new Halt(`Stopped: the server's limit on requests is reached. Try again ${until}.`);
};

export async function getJson(url, params) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params ?? {})) for (const item of [v].flat()) u.searchParams.append(k, item);
  const wait = run.next - Date.now();
  run.next = Math.max(run.next, Date.now()) + GAP_MS;
  if (wait > 0) await new Promise(done => setTimeout(done, wait));
  if (run.signal?.aborted) throw stopped();
  run.onRequest(++run.count);
  let res, body;
  try {
    res = await fetch(u, { signal: run.signal });
    if (res.status === 429) throw limited(res.headers);
    body = await res.json().catch(e => { if (res.ok) throw e; return {}; });
  } catch (e) {
    throw run.signal?.aborted ? stopped() : e;
  }
  if (!res.ok) throw new Error(body.message || body.error || `HTTP ${res.status}`);
  const left = res.headers.get('ratelimit-remaining');
  if (left !== null && Number(left) < Math.min(RESERVE, Number(res.headers.get('ratelimit-limit')) / 10)) throw limited(res.headers);
  return body;
}

export async function identify(actor) {
  if (!actor.startsWith('did:') && !actor.includes('.')) {
    throw new Error('not a full handle (pick a suggestion, or type it like name.bsky.social)');
  }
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
