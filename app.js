const API = 'https://api.tvmaze.com';
const $ = id => document.getElementById(id);
let episodes = [];      // episodes of the selected show only
let requestId = 0;      // guards against stale responses
let lastAction = null;  // for retry

// TVmaze descriptions contain HTML; strip tags and show as plain text.
const plain = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();

async function getJson(path) {
  const res = await fetch(API + path);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function showStatus(el, msg, retry) {
  el.textContent = msg;
  if (retry) {
    const b = document.createElement('button');
    b.className = 'btn btn-sm btn-outline-danger ms-2';
    b.textContent = 'Retry';
    b.onclick = retry;
    el.append(b);
  }
}

// ---- Request 1: search by title ----
async function search(q) {
  const id = ++requestId;
  lastAction = () => search(q);
  $('results').replaceChildren();
  $('planner').hidden = true;
  showStatus($('search-status'), 'Searching…');
  try {
    const data = await getJson('/search/shows?q=' + encodeURIComponent(q));
    if (id !== requestId) return;
    if (!data.length) return showStatus($('search-status'), `No shows found for "${q}". Try another title.`);
    showStatus($('search-status'), `${data.length} result(s). Choose one.`);
    data.forEach(({ show }) => $('results').append(resultItem(show)));
  } catch {
    if (id === requestId) showStatus($('search-status'), 'Search failed. Check your connection.', lastAction);
  }
}

const NO_IMG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="210" height="295"><rect width="100%" height="100%" fill="#ccc"/><text x="50%" y="50%" text-anchor="middle" font-size="18">No image</text></svg>');

function resultItem(show) {
  const li = document.createElement('li');
  li.className = 'col-12 col-md-6';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'show-btn';
  btn.setAttribute('aria-pressed', 'false');
  const img = document.createElement('img');
  img.className = 'show-img';
  img.alt = '';
  img.src = show.image?.medium || NO_IMG;
  const info = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = show.name;
  const meta = document.createElement('div');
  meta.className = 'small';
  const year = show.premiered ? show.premiered.slice(0, 4) : 'Unknown year';
  const genres = show.genres?.length ? show.genres.join(', ') : 'No genres listed';
  meta.textContent = `${year} · ${show.language || 'Language n/a'} · ${genres}`;
  info.append(name, meta);
  btn.append(img, info);
  btn.onclick = () => {
    document.querySelectorAll('.show-btn').forEach(b => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
    selectShow(show);
  };
  li.append(btn);
  return li;
}

// ---- Request 2: episodes of the selected show ID ----
async function selectShow(show) {
  const id = ++requestId;
  lastAction = () => selectShow(show);
  episodes = [];
  $('planner').hidden = false;
  const h = document.createElement('h3');
  h.className = 'h5';
  h.textContent = show.name;
  const p = document.createElement('p');
  p.className = 'small mb-0';
  p.textContent = plain(show.summary) || 'No description available.';
  $('show-info').replaceChildren(h, p);
  $('episodes').replaceChildren();
  $('summary').textContent = '';
  showStatus($('episode-status'), 'Loading episodes…');
  try {
    const data = await getJson(`/shows/${show.id}/episodes`);
    if (id !== requestId) return; // user picked another show meanwhile
    episodes = data;
    if (!data.length) { render(); return showStatus($('episode-status'), 'This show has no episode data.'); }
    showStatus($('episode-status'), '');
    const seasons = [...new Set(data.map(e => e.season))].sort((a, b) => a - b);
    $('season').replaceChildren(new Option('All seasons', 'all'), ...seasons.map(s => new Option('Season ' + s, s)));
    render();
  } catch {
    if (id === requestId) showStatus($('episode-status'), 'Could not load episodes.', lastAction);
  }
}

// ---- Feature: season filter, total runtime, days to finish ----
const mins = e => e.runtime ?? 0; // missing runtime counts as 0; the UI says so

function render() {
  const sel = $('season').value;
  const list = sel === 'all' ? episodes : episodes.filter(e => e.season === +sel);
  const total = list.reduce((s, e) => s + mins(e), 0);
  const missing = list.filter(e => e.runtime == null).length;
  const perDay = +$('per-day').value;
  const valid = perDay >= 1 && perDay <= 1440;
  $('plan-error').textContent = valid ? '' : 'Enter a number from 1 to 1440.';
  $('summary').textContent = episodes.length
    ? `${list.length} episodes · ${Math.floor(total / 60)}h ${total % 60}m total` +
      (valid ? ` · about ${Math.ceil(total / perDay)} day(s) at ${perDay} min/day` : '') +
      (missing ? ` (${missing} episode(s) have no runtime and are not counted)` : '')
    : '';
  $('episodes').replaceChildren(...list.map(e => {
    const li = document.createElement('li');
    li.className = 'list-group-item';
    li.textContent = `S${e.season}E${e.number ?? '?'} – ${e.name || 'Untitled'} (${e.runtime ?? 'n/a'} min)`;
    return li;
  }));
  drawChart(sel);
}

// ---- Canvas: episodes per season, selected season highlighted ----
function drawChart(sel) {
  const c = $('chart'), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  const bySeason = {};
  episodes.forEach(e => { const s = bySeason[e.season] ??= { n: 0, m: 0 }; s.n++; s.m += mins(e); });
  const keys = Object.keys(bySeason);
  $('chart-table').querySelector('tbody').replaceChildren(...keys.map(k => {
    const tr = document.createElement('tr');
    [k, bySeason[k].n, bySeason[k].m].forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.append(td); });
    return tr;
  }));
  c.setAttribute('aria-label', keys.length
    ? 'Bar chart of episodes per season: ' + keys.map(k => `season ${k}: ${bySeason[k].n}`).join(', ')
    : 'No data');
  if (!keys.length) return;
  const max = Math.max(...keys.map(k => bySeason[k].n));
  const pad = 30, w = (c.width - pad * 2) / keys.length, h = c.height - pad * 2;
  ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
  keys.forEach((k, i) => {
    const bh = bySeason[k].n / max * h, x = pad + i * w + 4, y = pad + h - bh;
    ctx.fillStyle = sel === 'all' || sel === k ? '#0d6efd' : '#b8c4d9';
    ctx.fillRect(x, y, w - 8, bh);
    ctx.fillStyle = '#000';
    ctx.fillText(bySeason[k].n, x + (w - 8) / 2, y - 4);
    ctx.fillText('S' + k, x + (w - 8) / 2, c.height - 10);
  });
}

$('search-form').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('query').value.trim();
  if (q) search(q);
});
$('season').addEventListener('change', render);
$('per-day').addEventListener('input', render);
$('plan-form').addEventListener('submit', e => e.preventDefault());
