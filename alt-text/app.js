import { cleanActor, identify, fetchPosts, summarize, monthsBetween, toCsv } from './analyze.js';

const $ = id => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
let results = [];

// Elements are built with textContent only: nothing from the network is parsed as HTML.
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
function svg(tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}
const ratio = (a, b) => b ? `${a} of ${b} (${Math.round(100 * a / b)}%)` : 'none posted';

function table(head, rows) {
  return el('div', { class: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, ...head.map(h => el('th', {}, h)))),
    el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map(c => el('td', {}, c)))))));
}

function chart(result, months, top) {
  const step = 44, bar = 28, left = 36, plot = 180, base = plot + 30;
  const width = left + months.length * step + 8;
  const root = svg('svg', { xmlns: SVG, viewBox: `0 0 ${width} ${base + 42}`, width, height: base + 42, role: 'img',
    'aria-label': `Monthly image posts with and without alt text for ${result.handle}`, 'font-family': 'system-ui, sans-serif', 'font-size': 11 });
  const y = v => base - v / top * plot;
  for (let i = 0; i <= 4; i++) {
    const v = top * i / 4;
    root.append(svg('line', { x1: left, x2: width, y1: y(v), y2: y(v), class: 'grid', stroke: '#ccc' }),
      svg('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end', fill: '#777' }, v));
  }
  months.forEach((key, i) => {
    const m = result.summary.months[key] ?? { all: 0, missing: 0 };
    const x = left + i * step + (step - bar) / 2;
    const total = m.all + m.missing;
    const add = (from, to, fill, label) => {
      if (to <= from) return;
      const rect = svg('rect', { x, y: y(to), width: bar, height: y(from) - y(to), fill });
      rect.append(svg('title', {}, `${key}: ${label}`));
      root.append(rect);
    };
    add(0, m.all, '#257de0', `${m.all} with alt text on every image`);
    add(m.all, total, '#f47230', `${m.missing} missing some or all`);
    if (total) root.append(svg('text', { x: x + bar / 2, y: y(total) - 4, 'text-anchor': 'middle', fill: '#777' }, `${Math.round(100 * m.all / total)}%`));
    const month = new Date(`${key}-01T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    root.append(svg('text', { x: x + bar / 2, y: base + 14, 'text-anchor': 'middle', fill: '#777' }, month));
    if (i === 0 || key.endsWith('-01')) root.append(svg('text', { x, y: base + 30, fill: '#777', 'font-weight': 600 }, key.slice(0, 4)));
  });
  return root;
}

function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function savePng(node, handle) {
  const img = new Image();
  const w = Number(node.getAttribute('width')), h = Number(node.getAttribute('height'));
  img.onload = () => {
    const canvas = el('canvas', { width: w * 2, height: (h + 24) * 2 });
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h + 24);
    ctx.fillStyle = '#191919';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(`@${handle}: alt text on image posts (blue: all, orange: missing)`, 8, 16, w - 16);
    ctx.drawImage(img, 0, 24);
    canvas.toBlob(blob => download(`alt-text-${handle}.png`, blob));
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(node));
}

function render(from, to) {
  const out = $('results');
  out.replaceChildren();
  if (!results.length) return;
  const csv = el('button', { type: 'button' }, 'Download CSV');
  csv.onclick = () => download('alt-text.csv', new Blob([toCsv(results)], { type: 'text/csv' }));
  out.append(el('h2', {}, `Summary, ${from} to ${to} (UTC)`),
    table(['Account', 'Image posts with alt on every image', 'Images with alt', 'Videos with alt'], results.map(r => [
      `@${r.handle}`, ratio(r.summary.image.all, r.summary.image.posts),
      ratio(r.summary.image.withAlt, r.summary.image.items), ratio(r.summary.video.withAlt, r.summary.video.posts)])),
    csv);
  const months = monthsBetween(from, to);
  // One scale for all accounts, so their charts can be compared.
  const most = Math.max(4, ...results.flatMap(r => Object.values(r.summary.months).map(m => m.all + m.missing)));
  const top = Math.ceil(most / 4) * 4;
  for (const r of results) {
    const node = chart(r, months, top);
    const png = el('button', { type: 'button' }, 'Save chart as PNG');
    png.onclick = () => savePng(node, r.handle);
    out.append(el('h2', {}, `@${r.handle}`),
      el('p', { class: 'legend' }, el('span', { class: 'key all' }), 'All images have alt text ', el('span', { class: 'key missing' }), 'Some or all missing'),
      el('div', { class: 'scroll' }, node), png);
    const missing = r.posts.filter(p => p.withAlt < p.total);
    if (missing.length) {
      out.append(el('details', {}, el('summary', {}, `${missing.length} posts missing alt text`),
        table(['Posted (UTC)', 'Type', 'Missing', 'Post'], missing.map(p => [
          p.time.slice(0, 16).replace('T', ' ') + ' UTC', p.kind, `${p.total - p.withAlt} of ${p.total}`,
          el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, 'open')]))));
    }
  }
}

async function run() {
  const actors = [...new Set($('handles').value.split(/[\s,]+/).map(cleanActor).filter(Boolean))];
  const from = $('from').value, to = $('to').value;
  const status = $('status');
  if (!actors.length || !from || !to || from > to) { status.textContent = 'Enter at least one handle and a valid date range.'; return; }
  history.replaceState(null, '', '?' + new URLSearchParams({ handles: actors.join(','), from, to }));
  $('go').disabled = true;
  results = [];
  $('results').replaceChildren();
  const errors = [];
  for (const actor of actors) {
    try {
      status.textContent = `Looking up ${actor}…`;
      const account = await identify(actor);
      const posts = await fetchPosts(account, from, to, n => { status.textContent = `@${account.handle}: ${n} posts read…`; });
      results.push({ handle: account.handle, posts, summary: summarize(posts) });
      render(from, to);
    } catch (e) {
      errors.push(`${actor}: ${e.message}`);
    }
  }
  status.textContent = errors.length ? `Could not check ${errors.join('; ')}` : 'Done.';
  $('go').disabled = false;
}

const params = new URLSearchParams(location.search);
const today = new Date().toISOString().slice(0, 10);
$('to').value = params.get('to') || today;
$('from').value = params.get('from') || `${today.slice(0, 4) - 1}-01-01`;
$('handles').value = (params.get('handles') || '').replaceAll(',', ' ');
$('form').addEventListener('submit', e => { e.preventDefault(); run(); });
if (params.get('handles')) run();
