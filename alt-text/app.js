import { cleanActor, identify, fetchPosts, summarize, monthsBetween, byQuarter, rangeFor, RANGES, toCsv, startRun, requestCount, Halt } from './analyze.js?v=c802a786e4';
import { typeahead } from './typeahead.js?v=c802a786e4';

const $ = id => document.getElementById(id);
// 'month', or 'quarter' for ranges too long to chart by month.
let unit = 'month';
const SVG = 'http://www.w3.org/2000/svg';
let results = [];
// What the charts and counts cover: image posts, or video posts too when the box is ticked.
let videos = false;
const noun = () => videos ? 'image and video posts' : 'image posts';
const full = () => videos ? 'every image and video' : 'every image';
const counted = posts => videos ? posts : posts.filter(p => p.kind === 'image');
// Charts are drawn to the width of the page, and drawn again when it changes.
let redraw = [];
const PNG_WIDTH = 720;
const pageWidth = () => Math.max(260, Math.floor($('results').clientWidth));

function fitted(label, make) {
  const holder = scrollable(label, make(pageWidth()));
  redraw.push(() => holder.replaceChildren(make(pageWidth())));
  return holder;
}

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

// A wide block that scrolls must be reachable and named for keyboard users.
const scrollable = (label, node) => el('div', { class: 'scroll', role: 'region', 'aria-label': label, tabindex: 0 }, node);

// The first cell of each row is its header.
function table(caption, head, rows) {
  return scrollable(caption, el('table', {},
    el('caption', {}, caption),
    el('thead', {}, el('tr', {}, ...head.map(h => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map((c, i) => el(i ? 'td' : 'th', i ? {} : { scope: 'row' }, c)))))));
}

const share = (a, b) => `${Math.round(100 * a / b)}% (${a}/${b})`;
const monthCell = m => m ? share(m.all, m.all + m.missing) : `no ${noun()}`;

// The chart in words: its text alternative, and alt text for whoever posts the PNG.
function describeAccount(r, months) {
  const { all, posts } = r.tally;
  return `Bar chart of ${noun()} per ${unit} by @${r.handle}, ${months[0]} to ${months.at(-1)}. `
    + `${all} of ${posts} have alt text on ${full()}. By ${unit}, with alt text out of all ${noun()}: `
    + months.filter(k => r.periods[k]).map(k => `${k} ${r.periods[k].all} of ${r.periods[k].all + r.periods[k].missing}`).join('; ') + '.';
}
const describeOverall = accounts => `Bar chart comparing the share of ${noun()} with alt text on ${full()}. `
  + accounts.map(r => `@${r.handle}: ${r.tally.posts ? share(r.tally.all, r.tally.posts) : `no ${noun()}`}`).join('; ') + '.';
const describeStacked = (accounts, months) => accounts.map(r => describeAccount(r, months)).join(' ');

function chartButtons(make, file, title, description) {
  const png = el('button', { type: 'button' }, 'Save chart as PNG', el('span', { class: 'sr-only' }, `: ${title}`));
  // The picture is drawn wide whatever the screen, so it reads well when shared.
  png.onclick = () => savePng(make(PNG_WIDTH), file, title);
  const copy = el('button', { type: 'button' }, 'Copy alt text for this chart', el('span', { class: 'sr-only' }, `: ${title}`));
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(description);
      $('status').textContent = 'Alt text copied.';
    } catch {
      $('status').textContent = 'Could not copy. Your browser blocked the clipboard.';
    }
  };
  return el('p', {}, png, ' ', copy);
}

function chart(result, months, top, available) {
  const narrow = available < 560;
  const left = narrow ? 26 : 36, plot = narrow ? 130 : 180, base = plot + 20;
  const step = Math.min(52, (available - left - 4) / months.length), bar = step * 0.68;
  const width = Math.floor(left + months.length * step + 4);
  // Too narrow for every label: skip some month names, and leave the percentages to the table.
  const every = Math.ceil((unit === 'quarter' ? 18 : 24) / step);
  const root = svg('svg', { xmlns: SVG, viewBox: `0 0 ${width} ${base + 42}`, width, height: base + 42, role: 'img',
    'aria-label': describeAccount(result, months), 'font-family': 'system-ui, sans-serif', 'font-size': 11 });
  const y = v => base - v / top * plot;
  for (let i = 0; i <= 4; i++) {
    const v = top * i / 4;
    root.append(svg('line', { x1: left, x2: width, y1: y(v), y2: y(v), class: 'grid', stroke: '#ccc' }),
      svg('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end', fill: 'currentColor' }, v));
  }
  const hatch = `hatch-${result.handle.replace(/[^a-z0-9]/gi, '-')}`;
  const pattern = svg('pattern', { id: hatch, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  pattern.append(svg('rect', { width: 6, height: 6, fill: '#f47230' }), svg('rect', { width: 2, height: 6, fill: '#7a2e00' }));
  root.append(pattern);
  months.forEach((key, i) => {
    const m = result.periods[key] ?? { all: 0, missing: 0 };
    const x = left + i * step + (step - bar) / 2;
    const total = m.all + m.missing;
    const add = (from, to, fill, label) => {
      if (to <= from) return;
      const rect = svg('rect', { x, y: y(to), width: bar, height: y(from) - y(to), fill });
      rect.append(svg('title', {}, `${key}: ${label}`));
      root.append(rect);
    };
    add(0, m.all, '#257de0', `${m.all} with alt text on ${full()}`);
    add(m.all, total, `url(#${hatch})`, `${m.missing} missing some or all`);
    if (total && step >= 23) root.append(svg('text', { x: x + bar / 2, y: y(total) - 4, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': step < 32 ? 9.5 : 11 }, `${Math.round(100 * m.all / total)}%`));
    const month = unit === 'quarter' ? key.slice(5) : new Date(`${key}-01T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    if (i % every === 0) root.append(svg('text', { x: x + bar / 2, y: base + 14, 'text-anchor': 'middle', fill: 'currentColor' }, month));
    const starts = k => k.endsWith('-01') || k.endsWith('-Q1');
    // The first year is left out if the next one starts too close to fit both.
    const room = months.findIndex((k, j) => j > 0 && starts(k));
    if (starts(key) || (i === 0 && (room < 0 || room * step >= 30))) root.append(svg('text', { x, y: base + 30, fill: 'currentColor', 'font-weight': 600 }, key.slice(0, 4)));
  });
  return root;
}

// Fixed order, so an account keeps its color; with more accounts than colors they repeat (each bar is named).
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

function canvasSvg(width, height, label) {
  return svg('svg', { xmlns: SVG, viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label,
    'font-family': 'system-ui, sans-serif', 'font-size': 12 });
}

// One horizontal bar per account: share of image posts with alt text on every image.
// Names go beside the bars on a wide page, and above them on a narrow one.
function overallChart(accounts, available) {
  const narrow = available < 560;
  const width = Math.min(available, 740);
  const label = narrow ? 0 : 190, after = narrow ? 0 : 130, plot = width - label - after;
  const row = narrow ? 44 : 30, barY = narrow ? 18 : 0;
  const root = canvasSvg(width, accounts.length * row + 4, describeOverall(accounts));
  accounts.forEach((r, i) => {
    const { all, posts } = r.tally;
    const y = i * row + 4, w = posts ? plot * all / posts : 0;
    const figure = posts ? `${Math.round(100 * all / posts)}% (${all}/${posts})` : `no ${noun()}`;
    root.append(svg('rect', { x: label, y: y + barY, width: plot, height: 20, fill: '#8882' }),
      svg('rect', { x: label, y: y + barY, width: w, height: 20, fill: COLORS[i % COLORS.length] }));
    if (narrow) {
      const line = svg('text', { x: 0, y: y + 12, fill: 'currentColor' }, `@${r.handle}  `);
      line.append(svg('tspan', { 'font-weight': 700 }, figure));
      line.setAttribute('xml:space', 'preserve');
      root.append(line);
    } else {
      root.append(svg('text', { x: label - 8, y: y + 15, 'text-anchor': 'end', fill: 'currentColor' }, `@${r.handle}`),
        svg('text', { x: label + plot + 8, y: y + 15, fill: 'currentColor' }, figure));
    }
  });
  return root;
}

// The accounts' monthly bar charts on top of each other, sharing one scale, as one picture.
function stackedChart(accounts, months, top, available) {
  const panels = accounts.map(r => chart(r, months, top, available));
  const narrow = available < 560;
  const width = Math.max(...panels.map(n => Number(n.getAttribute('width'))));
  const header = narrow ? 46 : 28, heading = 24;
  let y = header;
  const root = canvasSvg(width, 0, describeStacked(accounts, months));
  [['#257de0', videos ? 'All images and videos have alt' : 'All images have alt text'], ['#f47230', 'Some or all missing (striped)']].forEach(([fill, label], i) => {
    const x = narrow ? 0 : i * 200, dy = narrow ? i * 18 : 0;
    root.append(svg('rect', { x, y: 6 + dy, width: 12, height: 12, rx: 2, fill }), svg('text', { x: x + 18, y: 16 + dy, fill: 'currentColor' }, label));
  });
  panels.forEach((panel, i) => {
    root.append(svg('text', { x: 0, y: y + 16, fill: 'currentColor', 'font-weight': 600, 'font-size': 14 }, `@${accounts[i].handle}`));
    // Inside the combined picture the panel is decoration: the outer description covers it.
    panel.removeAttribute('role');
    panel.removeAttribute('aria-label');
    panel.setAttribute('y', y + heading);
    root.append(panel);
    y += heading + Number(panel.getAttribute('height'));
  });
  root.setAttribute('height', y);
  root.setAttribute('viewBox', `0 0 ${width} ${y}`);
  return root;
}

function comparison(months, top) {
  const part = (title, make, file, description) =>
    [el('h3', {}, title), fitted(`${title}: chart`, make), chartButtons(make, file, title, description)];
  return el('section', { 'aria-labelledby': 'comparison' }, el('h2', { id: 'comparison' }, 'Comparison'),
    el('p', {}, 'Each chart is described in text for screen readers. The same figures are in the summary table and the monthly table.'),
    ...part(`${videos ? 'Image and video' : 'Image'} posts with alt text on ${full()}`, w => overallChart(results, w), 'alt-text-comparison', describeOverall(results)),
    ...part(`${videos ? 'Image and video' : 'Image'} posts per ${unit}, by account`, w => stackedChart(results, months, top, w), 'alt-text-by-month', describeStacked(results, months)),
    el('details', {}, el('summary', {}, `Figures by ${unit} for all accounts as a table`),
      table(`${videos ? 'Image and video' : 'Image'} posts with alt text, by ${unit} and account`, [unit === 'month' ? 'Month' : 'Quarter', ...results.map(r => `@${r.handle}`)],
        months.map(k => [k, ...results.map(r => monthCell(r.periods[k]))]))));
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
  redraw = [];
  if (!results.length) return;
  videos = $('videos').checked;
  // With videos in the count, a video post is counted like an image post with one item.
  for (const r of results) {
    const all = summarize(counted(r.posts).map(p => ({ ...p, kind: 'image' })));
    r.tally = all.image;
    r.months = all.months;
  }
  const csv = el('button', { type: 'button' }, 'Download CSV');
  csv.onclick = () => download('alt-text.csv', new Blob([toCsv(results.map(r => ({ ...r, posts: counted(r.posts) })))], { type: 'text/csv' }));
  out.append(el('h2', {}, `Summary, ${from} to ${to} (UTC)`),
    table('Alt text by account', ['Account', `${videos ? 'Image and video posts' : 'Posts'} with alt on ${full()}`, 'Images with alt', 'Videos with alt'], results.map(r => [
      `@${r.handle}`, ratio(r.tally.all, r.tally.posts),
      ratio(r.summary.image.withAlt, r.summary.image.items), ratio(r.summary.video.withAlt, r.summary.video.posts)])),
    csv);
  let months = monthsBetween(from, to);
  unit = months.length > 24 ? 'quarter' : 'month';
  for (const r of results) r.periods = unit === 'quarter' ? byQuarter(r.months) : r.months;
  if (unit === 'quarter') months = [...new Set(months.map(k => `${k.slice(0, 4)}-Q${Math.ceil(Number(k.slice(5)) / 3)}`))];
  // "All time" starts long before most accounts did: drop the empty stretch at the start.
  if ($('range').value === 'all') {
    const first = months.findIndex(k => results.some(r => r.periods[k]));
    if (first > 0) months = months.slice(first);
  }
  // One scale for all accounts, so their charts can be compared.
  const most = Math.max(4, ...results.flatMap(r => Object.values(r.periods).map(m => m.all + m.missing)));
  const top = Math.ceil(most / 4) * 4;
  const several = results.length > 1;
  if (several) out.append(comparison(months, top));
  for (const r of results) {
    out.append(el('h2', {}, `@${r.handle}`));
    if (!several) {
      const make = w => chart(r, months, top, w);
      const title = `@${r.handle}: ${noun()} per ${unit} (blue: all alt text, striped orange: missing)`;
      out.append(el('p', { class: 'legend' }, el('span', { class: 'key all', 'aria-hidden': 'true' }), videos ? 'All images and videos have alt text (blue) ' : 'All images have alt text (blue) ',
          el('span', { class: 'key missing', 'aria-hidden': 'true' }), 'Some or all missing (striped orange)'),
        fitted(`Chart by ${unit} for @${r.handle}`, make),
        chartButtons(make, `alt-text-${r.handle}`, title, describeAccount(r, months)));
    }
    out.append(
      el('details', {}, el('summary', {}, `Figures by ${unit} for @${r.handle} as a table`),
        table(`${videos ? 'Image and video' : 'Image'} posts by @${r.handle} with alt text on ${full()}`, [unit === 'month' ? 'Month' : 'Quarter', 'With alt text'],
          months.map(k => [k, monthCell(r.periods[k])]))));
    const missing = counted(r.posts).filter(p => p.withAlt < p.total);
    if (missing.length) {
      out.append(el('details', {}, el('summary', {}, `${missing.length} posts by @${r.handle} missing alt text`),
        table(`Posts by @${r.handle} missing alt text`, ['Posted (UTC)', 'Type', 'Missing', 'Post'], missing.map(p => {
          const when = p.time.slice(0, 16).replace('T', ' ') + ' UTC';
          return [when, p.kind, `${p.total - p.withAlt} of ${p.total}`,
            el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open',
              el('span', { class: 'sr-only' }, ` ${p.kind} post by @${r.handle} from ${when} (new tab)`))];
        }))));
    }
  }
}

// The settings go in the address, so the page can be shared.
function remember(actors, range, from, to) {
  history.replaceState(null, '', '?' + new URLSearchParams({ handles: actors.join(','), ...(range ? { range } : { from, to }), ...($('videos').checked ? { videos: '1' } : {}) }));
}

// The dates of the results on the page.
let shown = null;

async function run() {
  const actors = [...new Set($('handles').value.split(/[\s,]+/).map(cleanActor).filter(Boolean))];
  const from = $('from').value, to = $('to').value;
  const status = $('status');
  if (!actors.length || !from || !to || from > to) { status.textContent = 'Enter at least one handle and a valid date range.'; return; }
  const range = $('range').value;
  // A preset stays relative in the link ("last 6 months"); custom dates are written out.
  remember(actors, range, from, to);
  $('go').disabled = true;
  const controller = new AbortController();
  startRun(controller.signal, n => { $('progress').textContent = `${n} requests sent`; });
  $('stop').onclick = () => controller.abort();
  $('stop').hidden = false;
  let halted = '';
  results = [];
  $('results').replaceChildren();
  const errors = [];
  for (const actor of actors) {
    try {
      status.textContent = `Looking up ${actor}…`;
      const account = await identify(actor);
      status.textContent = `Reading posts by @${account.handle}…`;
      const posts = await fetchPosts(account, from, to, n => { $('progress').textContent = `${requestCount()} requests sent, ${n} posts read from @${account.handle}`; });
      results.push({ handle: account.handle, posts, summary: summarize(posts) });
      shown = [from, to];
      render(from, to);
    } catch (e) {
      if (e instanceof Halt) { halted = e.message; break; }
      errors.push(`${actor}: ${e.message}`);
    }
  }
  $('progress').textContent = `${requestCount()} requests sent`;
  if ($('stop') === document.activeElement) $('handles').focus();
  $('stop').hidden = true;
  status.textContent = [halted && `${halted} Only accounts read completely are shown.`, errors.length ? `Could not check ${errors.join('; ')}.` : '',
    results.length ? `${halted ? 'Partial' : 'Done'}: results for ${results.length} account${results.length > 1 ? 's' : ''} are below.` : ''].join(' ').trim();
  $('go').disabled = false;
}

const params = new URLSearchParams(location.search);
$('range').append(...RANGES.map(([value, label]) => el('option', { value }, label)), el('option', { value: '' }, 'Custom dates'));
function applyRange(range) {
  const dates = rangeFor(range);
  if (dates) [$('from').value, $('to').value] = dates;
}
if (params.get('from') || params.get('to')) {
  $('range').value = '';
  $('from').value = params.get('from') || rangeFor('all')[0];
  $('to').value = params.get('to') || rangeFor('all')[1];
} else {
  $('range').value = rangeFor(params.get('range')) ? params.get('range') : '12m';
  applyRange($('range').value);
}
$('range').addEventListener('change', () => applyRange($('range').value));
for (const id of ['from', 'to']) $(id).addEventListener('input', () => { $('range').value = ''; });
$('videos').checked = params.get('videos') === '1';
// Ticking the box recounts what was already read: no new requests.
$('videos').addEventListener('change', () => {
  const now = new URLSearchParams(location.search);
  if ($('videos').checked) now.set('videos', '1'); else now.delete('videos');
  history.replaceState(null, '', now.size ? `?${now}` : location.pathname);
  if (shown) render(...shown);
});
$('handles').value = (params.get('handles') || '').replaceAll(',', ' ');
let drawnWidth = 0;
new ResizeObserver(() => {
  const width = pageWidth();
  if (width !== drawnWidth) { drawnWidth = width; redraw.forEach(draw => draw()); }
}).observe($('results'));
typeahead($('handles'));
$('form').addEventListener('submit', e => { e.preventDefault(); run(); });
if (params.get('handles')) run();
