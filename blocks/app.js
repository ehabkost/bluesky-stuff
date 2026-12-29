import { cleanActor, identify, getJson, startRun, requestCount, Halt } from '../alt-text/analyze.js?v=c802a786e4';
import { COLLECTIONS, startKey, newestFirst, collect, howLongBefore, mentionPieces, followedAt, postUrl } from './context.js?v=c802a786e4';
import { typeahead } from '../alt-text/typeahead.js?v=c802a786e4';

const APPVIEW = 'https://public.api.bsky.app';
const BATCH = 25;
// The most requests for records spent on one blocked account, so a long history can't run away.
const PAGES = 10;
const $ = id => document.getElementById(id);
// Nothing here goes into the address, storage or a download: results stay on this screen.
let job = null;

// Elements are built with textContent only: nothing from the network is parsed as HTML.
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
const when = date => Number.isNaN(date.getTime()) ? 'unknown date' : date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const link = (href, ...children) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, ...children);

// An account's records in a collection, newest first from `cursor`, one request per page. `budget`
// is shared between collections; `budget.cut` says it ran out before the records did.
async function* records(account, collection, cursor, budget = { pages: Infinity }) {
  while (cursor !== null) {
    if (budget.pages <= 0) { budget.cut = true; return; }
    budget.pages--;
    const page = await getJson(`${account.pds}/xrpc/com.atproto.repo.listRecords`,
      { repo: account.did, collection, limit: 100, ...(cursor ? { cursor } : {}) });
    for (const r of page.records) yield { ...r, collection };
    cursor = page.records.length && page.cursor ? page.cursor : null;
  }
}

async function profiles(dids) {
  const { profiles } = await getJson(`${APPVIEW}/xrpc/app.bsky.actor.getProfiles`, { actors: dids });
  return Object.fromEntries(profiles.map(p => [p.did, p]));
}

// Show the Stop button while requests are being made.
function begin() {
  const controller = new AbortController();
  startRun(controller.signal, n => { $('progress').textContent = `${n} requests sent`; });
  $('stop').onclick = () => controller.abort();
  $('stop').hidden = false;
}
function end() {
  if ($('stop') === document.activeElement) $('go').focus();
  $('stop').hidden = true;
  $('go').disabled = false;
}

// The account's own setting "don't show me to people who are not logged in".
const hidden = profile => profile.labels?.some(l => l.val === '!no-unauthenticated' && l.src === profile.did);

// A link to an account's profile. By its ID, so it needs no handle.
const profileLink = (did, label) => link(`https://bsky.app/profile/${did}`, label);

// Blocks of accounts that are gone or suspended have nothing to show: each run of them is one line,
// which opens to list the dates.
function addGone(block) {
  let group = $('results').lastElementChild;
  if (!group?.classList.contains('gone')) {
    group = el('details', { class: 'gone' }, el('summary', {}), el('ul', {}));
    $('results').append(group);
  }
  const date = new Date(block.value.createdAt);
  group.querySelector('ul').append(el('li', { 'data-day': when(date).slice(0, 10) }, `Block made ${when(date)}`));
  const days = [...group.querySelectorAll('li')].map(li => li.dataset.day);
  const newest = days[0], oldest = days.at(-1);
  group.querySelector('summary').textContent = `${days.length} block${days.length > 1 ? 's' : ''} of accounts that are gone or suspended, `
    + (newest === oldest ? newest : `${oldest} to ${newest}`);
}

// Fill in the handles of accounts not named yet, at most one request per 25. Accounts that ask not to
// be shown to logged-out visitors stay unnamed.
async function learnNames(dids, names) {
  const unknown = [...new Set(dids)].filter(d => !(d in names));
  for (let i = 0; i < unknown.length; i += 25) {
    const found = await profiles(unknown.slice(i, i + 25));
    for (const did of unknown.slice(i, i + 25)) {
      names[did] = !found[did] ? 'an unavailable account' : hidden(found[did]) ? 'an account not shown' : `@${found[did].handle}`;
    }
  }
}

async function entry(block, profile, { watched, names, want, follows }) {
  const blockedAt = new Date(block.value.createdAt);
  const title = `Block made ${when(blockedAt)}`;
  const box = el('article', {});
  // For an account that asks not to be shown to logged-out visitors: times and links only, no name or
  // text. Bluesky itself shows its posts only to people who are signed in.
  const secret = hidden(profile);
  const name = secret ? 'this account' : `@${profile.handle}`;
  box.append(el('h3', {}, profileLink(block.value.subject, secret ? 'Account not shown' : name), `: ${title}`));
  if (secret) box.append(el('p', {}, 'This account asks not to be shown to people who are not logged in, so only times and links appear. Its posts open only if you are signed in to Bluesky.'));

  const item = f => {
    const did = f.target?.replace('at://', '').split('/')[0];
    const own = did === block.value.subject;
    const target = did ? profileLink(did, names[did] ?? (own ? 'itself' : 'another account')) : 'a listed account';
    const who = profileLink(block.value.subject, name);
    const what = f.kind === 'posted' ? ['posted']
      : [`${f.kind} ${f.kind === 'reposted' || f.kind === 'quoted' ? 'a post by ' : ''}`, target];
    const li = el('li', {}, el('p', {}, `${when(f.time)}, ${howLongBefore(f.time, blockedAt)} before: `, who, ' ', ...what, '. ',
      f.kind === 'reposted' ? link(postUrl(f.target), 'Open the reposted post') : link(postUrl(f.uri), 'Open this post'),
      ...(f.kind !== 'reposted' && f.target ? [' · ', link(postUrl(f.target), 'Open what it answered or quoted')] : [])));
    if (f.text && !secret) li.append(el('blockquote', {}, ...mentionPieces(f.text, f.facets).map(x => x.did ? profileLink(x.did, x.text) : x.text)));
    return li;
  };
  const part = (heading, found, none) => {
    box.append(el('h4', {}, heading), found.length ? el('ul', {}, ...found.map(item)) : el('p', {}, none));
  };

  try {
    const account = await identify(block.value.subject);
    const budget = { pages: PAGES };
    const cursor = startKey(blockedAt);
    const all = newestFirst(COLLECTIONS.map(c => records(account, c, cursor, budget)));
    const { aimed, latest, replies, oldest } = await collect(all, blockedAt, watched, want, followedAt(follows, blockedAt));
    await learnNames(replies.map(f => f.target.replace('at://', '').split('/')[0]), names);
    const within = want.days ? ` in the ${want.days} day${want.days > 1 ? 's' : ''} before the block` : '';
    const short = budget.cut && (aimed.length < want.aimed || replies.length < want.followed)
      ? ` Only part of the history was searched${oldest ? `, back to ${when(oldest).slice(0, 10)}` : ''}.` : '';
    if (want.aimed) {
      part(`Last posts aimed at the listed accounts${within}`, aimed, `None found${within}.`);
    }
    if (want.followed) part(`Last replies to accounts the blocker follows${within}`, replies, `None found${within}.`);
    if (short) box.append(el('p', {}, short.trim()));
    if (want.latest) part('Last posts before the block, to anyone', latest, 'No public posts or reposts found.');
  } catch (e) {
    if (e instanceof Halt) throw e;
    box.append(el('p', {}, `Could not read this account: ${e.message}`));
  }
  return box;
}

async function showMore() {
  const current = job;
  begin();
  const batch = current.blocks.slice(current.shown, current.shown + BATCH);
  $('more').hidden = true;
  $('go').disabled = true;
  try {
    const found = await profiles(batch.map(b => b.value.subject));
    for (const block of batch) {
      $('status').textContent = `Reading block ${current.shown + 1} of ${current.blocks.length}…`;
      const profile = found[block.value.subject];
      if (profile) $('results').append(await entry(block, profile, current));
      else addGone(block);
      current.shown++;
    }
    $('progress').textContent = `${requestCount()} requests sent`;
    $('status').textContent = `Done: ${current.shown} of ${current.blocks.length} blocks shown, newest first.`;
  } catch (e) {
    $('status').textContent = `${e instanceof Halt ? e.message : `Stopped: ${e.message}`} ${current.shown} of ${current.blocks.length} blocks shown.`;
  }
  const left = current.blocks.length - current.shown;
  $('more').textContent = `Show ${Math.min(BATCH, left)} more`;
  $('more').hidden = !left;
  end();
}

async function run() {
  const actor = cleanActor($('handle').value);
  const also = $('also').value.split(/[\s,]+/).map(cleanActor).filter(Boolean);
  // An empty box means no limit on how far back to look (0 here).
  const limit = $('days').value.trim();
  const want = { aimed: Number($('aimed').value), followed: Number($('followed').value), latest: Number($('latest').value), days: Number(limit) };
  const fine = n => Number.isInteger(n) && n >= 0 && n <= 50;
  if (limit && !(Number.isInteger(want.days) && want.days >= 1 && want.days <= 3650)) {
    $('status').textContent = 'Enter a number of days from 1 to 3650, or leave it empty for no limit.';
    return;
  }
  if (!actor || !fine(want.aimed) || !fine(want.followed) || !fine(want.latest) || !(want.aimed + want.followed + want.latest)) {
    $('status').textContent = 'Enter a handle, and numbers of posts from 0 to 50, not all zero.';
    return;
  }
  $('go').disabled = true;
  $('more').hidden = true;
  $('results').replaceChildren();
  begin();
  try {
    $('status').textContent = `Looking up ${actor}…`;
    const account = await identify(actor);
    const names = { [account.did]: `@${account.handle}` };
    for (const other of also) {
      const a = await identify(other);
      names[a.did] = `@${a.handle}`;
    }
    $('status').textContent = `Reading the blocks of @${account.handle}…`;
    const blocks = [];
    for await (const r of records(account, 'app.bsky.graph.block', '')) blocks.push(r);
    blocks.sort((a, b) => String(b.value.createdAt).localeCompare(String(a.value.createdAt)));
    if (!blocks.length) {
      $('status').textContent = `@${account.handle} has no individual blocks.`;
      end();
      return;
    }
    const follows = [];
    if (want.followed) {
      $('status').textContent = `Reading who @${account.handle} follows…`;
      for await (const r of records(account, 'app.bsky.graph.follow', '')) follows.push(r);
    }
    $('results').append(el('h2', {}, 'What happened before blocks by ', profileLink(account.did, `@${account.handle}`)));
    if (want.followed) {
      $('results').append(el('p', {}, '“Accounts the blocker follows” means those followed now, and already before the block. Anyone unfollowed since is missing.'));
    }
    job = { blocks, shown: 0, watched: new Set(Object.keys(names)), names, want, follows };
    await showMore();
  } catch (e) {
    $('status').textContent = e instanceof Halt ? e.message : `Could not check: ${e.message}`;
    end();
  }
}

typeahead($('handle'));
typeahead($('also'));
$('form').addEventListener('submit', e => { e.preventDefault(); run(); });
$('more').addEventListener('click', () => { job && showMore(); });
