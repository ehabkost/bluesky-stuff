import { cleanActor, identify, getJson, startRun, requestCount, Halt } from '../alt-text/analyze.js';
import { COLLECTIONS, keyWindow, beforeBlock, postUrl } from './context.js';
import { typeahead } from '../alt-text/typeahead.js';

const APPVIEW = 'https://public.api.bsky.app';
const BATCH = 25;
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

async function listRecords(account, collection, cursor, keep) {
  const out = [];
  while (cursor !== null) {
    const page = await getJson(`${account.pds}/xrpc/com.atproto.repo.listRecords`,
      { repo: account.did, collection, limit: 100, ...(cursor ? { cursor } : {}) });
    for (const r of page.records) {
      if (!keep(r)) return out;
      out.push({ ...r, collection });
    }
    cursor = page.records.length && page.cursor ? page.cursor : null;
  }
  return out;
}

// { did: profile } for the accounts Bluesky still serves; at most 25.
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

async function entry(block, profile, { watched, names, days }) {
  const blockedAt = new Date(block.value.createdAt);
  const title = `Block made ${when(blockedAt)}`;
  const box = el('article', {});
  // For an account that asks not to be shown to logged-out visitors: times and links only, no name or
  // text. Bluesky itself shows its posts only to people who are signed in.
  const secret = hidden(profile);
  const name = secret ? 'this account' : `@${profile.handle}`;
  box.append(el('h3', {}, `${secret ? 'Account not shown' : name}: ${title}`));
  if (secret) box.append(el('p', {}, 'This account asks not to be shown to people who are not logged in, so only times and links appear. Its posts open only if you are signed in to Bluesky.'));
  try {
    const account = await identify(block.value.subject);
    const { newest, oldest } = keyWindow(blockedAt, days);
    const records = [];
    for (const collection of COLLECTIONS) {
      records.push(...await listRecords(account, collection, newest, r => r.uri.split('/').pop() >= oldest));
    }
    const found = beforeBlock(records, blockedAt, watched, days);
    if (!found.length) {
      box.append(el('p', {}, `No public post or repost aimed at the listed accounts in the ${days} days before.`));
      return box;
    }
    box.append(el('ul', {}, ...found.map(f => {
      const hours = Math.max(0, Math.round((blockedAt - f.time) / 360000) / 10);
      const target = f.target ? names[f.target.replace('at://', '').split('/')[0]] : null;
      const item = el('li', {}, el('p', {}, `${when(f.time)}, ${hours} hours before: ${name} ${f.kind} ${target ?? 'a listed account'}. `,
        f.kind === 'reposted' ? link(postUrl(f.target), 'Open the reposted post') : link(postUrl(f.uri), 'Open this post'),
        ...(f.kind !== 'reposted' && f.target ? [' · ', link(postUrl(f.target), 'Open what it answered or quoted')] : [])));
      if (f.text && !secret) item.append(el('blockquote', {}, f.text));
      return item;
    })));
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
  const days = Number($('days').value);
  if (!actor || !(days >= 1 && days <= 90)) { $('status').textContent = 'Enter a handle, and a number of days from 1 to 90.'; return; }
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
    const blocks = await listRecords(account, 'app.bsky.graph.block', '', () => true);
    blocks.sort((a, b) => String(b.value.createdAt).localeCompare(String(a.value.createdAt)));
    if (!blocks.length) {
      $('status').textContent = `@${account.handle} has no individual blocks.`;
      end();
      return;
    }
    $('results').append(el('h2', {}, `What happened before blocks by @${account.handle}`));
    job = { blocks, shown: 0, watched: new Set(Object.keys(names)), names, days };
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
