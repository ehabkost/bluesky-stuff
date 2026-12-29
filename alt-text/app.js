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

// Fixed order, so an account keeps its color. More accounts than colors are left out of the lines.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

function canvasSvg(width, height, label) {
  return svg('svg', { xmlns: SVG, viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label,
    'font-family': 'system-ui, sans-serif', 'font-size': 12 });
}

// One horizontal bar per account: share of image posts with alt text on every image.
function overallChart(accounts) {
  const label = 190, plot = 420, row = 30;
  const root = canvasSvg(label + plot + 130, accounts.length * row + 4, 'Share of image posts with alt text, by account');
  accounts.forEach((r, i) => {
    const { all, posts } = r.summary.image;
    const y = i * row + 4, w = posts ? plot * all / posts : 0;
    root.append(svg('text', { x: label - 8, y: y + 15, 'text-anchor': 'end', fill: '#777' }, `@${r.handle}`),
      svg('rect', { x: label, y, width: plot, height: 22, fill: '#8882' }),
      svg('rect', { x: label, y, width: w, height: 22, fill: COLORS[i % COLORS.length] }),
      svg('text', { x: label + plot + 8, y: y + 15, fill: '#777' }, posts ? `${Math.round(100 * all / posts)}% (${all}/${posts})` : 'no image posts'));
  });
  return root;
}

// One line per account over the months. A month without image posts leaves a gap.
function trendChart(accounts, months) {
  const left = 40, plot = 220, step = Math.max(28, Math.min(70, 800 / months.length));
  const width = Math.max(left + months.length * step + 12, 640);
  const legendRows = Math.ceil(accounts.length / 3);
  const top = legendRows * 20 + 14, base = top + plot;
  const root = canvasSvg(width, base + 42, 'Monthly share of image posts with alt text, by account');
  accounts.forEach((r, i) => {
    const x = (i % 3) * (width / 3), y = Math.floor(i / 3) * 20 + 14;
    root.append(svg('rect', { x, y: y - 10, width: 12, height: 12, rx: 2, fill: COLORS[i] }),
      svg('text', { x: x + 18, y, fill: '#777' }, `@${r.handle}`));
  });
  const py = share => base - share * plot;
  for (let i = 0; i <= 4; i++) {
    root.append(svg('line', { x1: left, x2: width, y1: py(i / 4), y2: py(i / 4), class: 'grid', stroke: '#ccc' }),
      svg('text', { x: left - 6, y: py(i / 4) + 4, 'text-anchor': 'end', fill: '#777' }, `${25 * i}%`));
  }
  const px = i => left + i * step + step / 2;
  months.forEach((key, i) => {
    const month = new Date(`${key}-01T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    root.append(svg('text', { x: px(i), y: base + 16, 'text-anchor': 'middle', fill: '#777' }, month));
    if (i === 0 || key.endsWith('-01')) root.append(svg('text', { x: px(i) - step / 2, y: base + 34, fill: '#777', 'font-weight': 600 }, key.slice(0, 4)));
  });
  accounts.forEach((r, a) => {
    let path = '', drawing = false;
    const dots = [];
    months.forEach((key, i) => {
      const m = r.summary.months[key];
      if (!m) { drawing = false; return; }
      const share = m.all / (m.all + m.missing);
      path += `${drawing ? 'L' : 'M'}${px(i)},${py(share)}`;
      drawing = true;
      const dot = svg('circle', { cx: px(i), cy: py(share), r: 4, fill: COLORS[a] });
      dot.append(svg('title', {}, `@${r.handle}, ${key}: ${m.all} of ${m.all + m.missing} image posts (${Math.round(100 * share)}%)`));
      dots.push(dot);
    });
    if (path) root.append(svg('path', { d: path, fill: 'none', stroke: COLORS[a], 'stroke-width': 2 }));
    root.append(...dots);
  });
  return root;
}

function comparison(months) {
  const shown = results.slice(0, COLORS.length);
  const part = (title, node, file) => {
    const png = el('button', { type: 'button' }, 'Save chart as PNG');
    png.onclick = () => savePng(node, file, title);
    return [el('h3', {}, title), el('div', { class: 'scroll' }, node), png];
  };
  const cell = m => m ? `${Math.round(100 * m.all / (m.all + m.missing))}% (${m.all}/${m.all + m.missing})` : '–';
  return el('section', {}, el('h2', {}, 'Comparison'),
    ...part('Image posts with alt text on every image', overallChart(results), 'alt-text-comparison'),
    ...part('By month: share of image posts with alt text', trendChart(shown, months), 'alt-text-by-month'),
    el('p', {}, el('small', {}, 'Months with few posts swing widely. Hover a point for the counts, or see the table.'
      + (results.length > shown.length ? ` The monthly chart shows the first ${COLORS.length} accounts.` : ''))),
    el('details', {}, el('summary', {}, 'Monthly figures as a table'),
      table(['Month', ...results.map(r => `@${r.handle}`)], months.map(k => [k, ...results.map(r => cell(r.summary.months[k]))]))));
}

function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function savePng(node, file, title) {
  const img = new Image();
  const w = Number(node.getAttribute('width')), h = Number(node.getAttribute('height'));
  img.onload = () => {
    const canvas = el('canvas', { width: w * 2, height: (h + 28) * 2 });
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h + 28);
    ctx.fillStyle = '#191919';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(title, 8, 17, w - 16);
    ctx.drawImage(img, 0, 28);
    canvas.toBlob(blob => download(`${file}.png`, blob));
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
  if (results.length > 1) out.append(comparison(months));
  // One scale for all accounts, so their charts can be compared.
  const most = Math.max(4, ...results.flatMap(r => Object.values(r.summary.months).map(m => m.all + m.missing)));
  const top = Math.ceil(most / 4) * 4;
  for (const r of results) {
    const node = chart(r, months, top);
    const png = el('button', { type: 'button' }, 'Save chart as PNG');
    png.onclick = () => savePng(node, `alt-text-${r.handle}`, `@${r.handle}: image posts per month (blue: all alt text, orange: missing)`);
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
