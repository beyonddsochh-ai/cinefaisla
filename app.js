/* ==========================================================================
   CineFaisla — Application Logic, SEO Router, Voting, Insights & Discussions
   ========================================================================== */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = Math.round;
const percent = (x, n) => (n ? round((100 * x) / n) : 0);

const readStore = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) ?? fallback) : fallback;
  } catch {
    return fallback;
  }
};
const writeStore = (key, val) => {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
};

// State
let votes = readStore('cinemaRealityV2', {});
let preVotes = readStore('cfUpcomingV17', {});
let cfSaved = readStore('cfLockedWatchlist', []);
if (!Array.isArray(cfSaved)) cfSaved = [];
cfSaved = cfSaved.filter(id => films.some(f => f.id === id) || coming.some(f => f.id === id));
let cfiSaved = readStore('cfTicketWorthV1', {});
let cfCommentsSaved = readStore('cfCommentsV1', {});
let cfRequests = readStore('cfTitleRequests', []);
if (!Array.isArray(cfRequests)) cfRequests = [];
let hi = !!readStore('cf18Hindi', false);

let page = 'home';
let selected = 'agni';
let upId = 'storm';
let group = 'All';
let formatFilter = 'All';
let query = '';
let sortMode = 'own';
let categorySort = 'trending';
let draft = null;
let toastTimer = null;
let cfA = '';
let cfB = '';
let cfiRange = 21;
let cfiDay = 21;
let cfiFilm = null;
let cfiActive = 0;
let shareToken = 0;

const own = id => votes[id] || {};
const movie = id => films.find(f => f.id === id);
const upcomingItem = id => coming.find(f => f.id === id);
const T = (en, hindi) => (hi ? hindi : en);

function save() {
  if (!writeStore('cinemaRealityV2', votes)) toast('Saved for this session only');
}

// ==========================================================================
// LOCKED SCORING FORMULAS (PRESERVED VERBATIM)
// ==========================================================================
function stats(f) {
  let v = own(f.id), a = v.after, p = a && v.before !== undefined;
  let n = f.n + Number(!!a), pn = f.pn + Number(!!p);
  let pre = pn ? (f.pre * f.pn + (p ? v.before : 0)) / pn : 0;
  let post = pn ? (f.post * f.pn + (p ? a.score : 0)) / pn : 0;
  let fanN = f.fanN + Number(a?.fan === 'fan');
  let nonN = f.n - f.fanN + Number(a?.fan === 'neutral');
  let rec = f.rec.map((x, i) => x + Number(a?.rec === i));
  let ratio = (arr, k) => {
    let answered = Boolean(a && typeof a[k] === 'boolean');
    return [arr[0] + Number(answered && a[k]), arr[1] + Number(answered)];
  };
  return {
    n, pn, pre, post,
    gap: pn ? round(post - pre) : 0,
    score: n ? round((f.score * f.n + (a ? a.score : 0)) / n) : 0,
    fanN, nonN,
    fan: fanN ? round((f.fan * f.fanN + (a?.fan === 'fan' ? a.score : 0)) / fanN) : 0,
    non: nonN ? round((f.non * (f.n - f.fanN) + (a?.fan === 'neutral' ? a.score : 0)) / nonN) : 0,
    rec,
    reg: ratio(f.reg, 'regret'),
    family: ratio(f.family, 'family'),
    langs: f.langs.map(([l, c, s]) => {
      let add = Number(a?.language === l);
      let tot = c + add;
      return [l, tot, tot ? round((c * s + (add ? a.score : 0)) / tot) : 0];
    })
  };
}

function interest(f) {
  let p = preVotes[f.id] || {}, has = Number.isFinite(p.hype), hasWait = typeof p.wait === 'boolean';
  const hn = f.n + Number(has), wn = f.n + Number(hasWait);
  return {
    hype: hn ? Math.round((f.hype * f.n + (has ? p.hype : 0)) / hn) : 0,
    wait: wn ? Math.round((f.wait * f.n + (hasWait ? Number(p.wait) * 100 : 0)) / wn) : 0,
    n: hn,
    wn: wn
  };
}

const prettyDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const daysLeft = d => Math.max(0, Math.ceil((Date.parse(d) - Date.parse(TODAY_ISO)) / 86400000));

// ==========================================================================
// SEO & HASH ROUTING
// ==========================================================================
function updateSEO() {
  let title = 'CineFaisla — Public Reviews. Real Verdicts.';
  let desc = 'Explore movies, anime, Korean dramas and web series, audience verdicts, upcoming hype and waiting ratings. Interactive fictional-data prototype.';
  let ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'CineFaisla', description: desc };

  if (page === 'film' && movie(selected)) {
    const f = movie(selected), s = stats(f), m = catalogMeta[f.id];
    title = `${f.name} (${f.year}) Audience Verdict: ${s.score}/100 — CineFaisla`;
    desc = `${f.name} (${f.genre}) · ${s.score}/100 (${crVerdict(s.score)}) from ${s.n} demo reviews. ${f.synopsis}`;
    ld = {
      '@context': 'https://schema.org',
      '@type': m.group === 'Web Series' || m.group === 'Korean' || m.group === 'Anime' ? 'TVSeries' : 'Movie',
      name: f.name,
      genre: f.genre,
      datePublished: m.date,
      description: f.synopsis,
      aggregateRating: { '@type': 'AggregateRating', ratingValue: s.score, bestRating: 100, worstRating: 0, ratingCount: s.n }
    };
  } else if (page === 'upcoming' && upcomingItem(upId)) {
    const f = upcomingItem(upId), s = interest(f);
    title = `${f.name} — Release Countdown & Hype (${s.hype}/100) — CineFaisla`;
    desc = `${f.name} (${f.genre}) releasing ${prettyDate(f.date)}. Hype score: ${s.hype}/100 · ${s.wait}% want to watch.`;
    ld = { '@context': 'https://schema.org', '@type': 'Movie', name: f.name, genre: f.genre, datePublished: f.date, description: f.synopsis };
  } else if (page === 'trending') {
    title = 'Audience Reality Charts & Rankings — CineFaisla';
  } else if (page === 'watchlist') {
    title = 'My Watchlist — CineFaisla';
  } else if (page === 'faceoff') {
    title = 'Movie Face-off Comparison — CineFaisla';
  } else if (page === 'history') {
    title = 'My Votes & Movie Journey — CineFaisla';
  } else if (page === 'privacy') {
    title = 'Privacy Policy — CineFaisla';
  } else if (page === 'terms') {
    title = 'Terms of Use — CineFaisla';
  } else if (page === 'contact') {
    title = 'Contact Us — CineFaisla';
  }

  document.title = title;
  const setMeta = (sel, content) => {
    const el = document.querySelector(sel);
    if (el) el.setAttribute('content', content);
  };
  setMeta('meta[name="description"]', desc);
  setMeta('meta[property="og:title"]', title);
  setMeta('meta[property="og:description"]', desc);

  const ldEl = $('cf-jsonld');
  if (ldEl) ldEl.textContent = JSON.stringify(ld);

  const canon = document.querySelector('link[rel="canonical"]');
  if (canon) canon.setAttribute('href', 'https://cinefaisla.pages.dev' + currentCleanPath());
}

function currentCleanPath() {
  if (page === 'film' && selected) return `/movie/${selected}`;
  if (page === 'upcoming' && upId) return `/upcoming/${upId}`;
  const map = { home: '/', trending: '/rankings', history: '/my-votes', watchlist: '/watchlist', faceoff: '/faceoff', privacy: '/privacy', terms: '/terms', contact: '/contact' };
  return map[page] || '/';
}

function setRoutePath(path) {
  if (location.pathname !== path || location.hash) {
    try { history.pushState(null, '', path); } catch { location.hash = '#' + path; }
  }
}

function parseRoute() {
  const raw = location.hash && location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname;
  const h = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
  if (h.startsWith('/movie/')) {
    const id = h.slice(7).replace(/\/$/, '');
    if (movie(id)) { selected = id; page = 'film'; return; }
  }
  if (h.startsWith('/upcoming/')) {
    const id = h.slice(10).replace(/\/$/, '');
    if (upcomingItem(id)) { upId = id; page = 'upcoming'; return; }
  }
  if (h === '/rankings') { page = 'trending'; return; }
  if (h === '/my-votes') { page = 'history'; return; }
  if (h === '/watchlist') { page = 'watchlist'; return; }
  if (h === '/faceoff') { page = 'faceoff'; return; }
  if (h === '/privacy') { page = 'privacy'; return; }
  if (h === '/terms') { page = 'terms'; return; }
  if (h === '/contact') { page = 'contact'; return; }
  page = 'home';
}

window.addEventListener('popstate', () => {
  stopPremiere();
  parseRoute();
  render();
  if (page === 'film' && movie(selected) && stats(movie(selected)).n > 0) runPremiere(stats(movie(selected)).score);
  window.scrollTo(0, 0);
});

window.addEventListener('hashchange', () => {
  stopPremiere();
  parseRoute();
  render();
  if (page === 'film' && movie(selected) && stats(movie(selected)).n > 0) runPremiere(stats(movie(selected)).score);
  window.scrollTo(0, 0);
});

// ==========================================================================
// NAVIGATION & TOAST
// ==========================================================================
function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function go(p) {
  stopPremiere();
  page = p;
  const map = { home: '/', trending: '/rankings', history: '/my-votes', watchlist: '/watchlist', faceoff: '/faceoff', privacy: '/privacy', terms: '/terms', contact: '/contact' };
  if (map[p]) setRoutePath(map[p]);
  render();
  window.scrollTo(0, 0);
}

function openFilm(id) {
  selected = id;
  unlockAudio();
  stopPremiere();
  page = 'film';
  setRoutePath(`/movie/${id}`);
  render();
  window.scrollTo(0, 0);
  const f = movie(id);
  if (f && stats(f).n > 0) runPremiere(stats(f).score);
}

function openUpcoming(id) {
  stopPremiere();
  upId = id;
  page = 'upcoming';
  setRoutePath(`/upcoming/${id}`);
  render();
  window.scrollTo(0, 0);
}

function setGroup(g) { group = g; render(); }
function setFormat(fmt) { formatFilter = fmt; render(); }
function setCategorySort(val) { categorySort = val; render(); }
function setQuery(q) {
  query = q;
  const clearBtn = document.querySelector('.cf18-clear');
  if (clearBtn) clearBtn.hidden = !q;
  const body = $('cf-home-body');
  if (body && page === 'home') {
    body.innerHTML = buildHomeBodyHTML();
    if (!query.trim()) renderPoll();
    localize(body);
    layoutDesktop();
  } else {
    render();
  }
}

// ==========================================================================
// CARDS & SHELVES
// ==========================================================================
function posterMedia(f) {
  return `${art(f)}${f.posterUrl ? `<img src="${esc(f.posterUrl)}" alt="${esc(f.name)} poster" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}`;
}

function poster(f) {
  const s = stats(f);
  return `<div class="poster">${posterMedia(f)}<div class="overlay"></div><span class="poster-score">${s.n ? s.score + '%' : '⏳'}</span><div class="poster-title">${esc(f.name)}</div></div>`;
}

function releaseCard(f) {
  const m = catalogMeta[f.id], s = stats(f), done = !!own(f.id).after;
  const badge = s.n ? s.score + '%' : (m.extRating ? '★ ' + m.extRating.toFixed(1) : '⏳');
  const extTag = m.extRating ? ` · ${m.extSource || 'IMDb'} ${m.extRating.toFixed(1)}/10` : '';
  return `<div class="vote-card">
    <button class="movie" onclick="openFilm('${f.id}')" aria-label="Open ${esc(f.name)}">
      <div class="poster">${posterMedia(f)}<div class="overlay"></div><span class="poster-badge">${esc(m.platform)}</span><span class="poster-score">${badge}</span><div class="poster-title">${esc(f.name)}</div></div>
      <div class="movie-info">
        <b>${esc(f.name)}</b>
        <small>${esc(f.genre)} · ${f.year}${extTag}</small>
        <span class="signature-verdict">${s.n ? crVerdict(s.score) : 'Awaiting Public Verdict'}</span>
      </div>
    </button>
    <button class="card-vote ${done ? 'done' : ''}" onclick="${done ? `openFilm('${f.id}')` : `quickRate('${f.id}')`}">${done ? '✓ Rated' : '🍿 Rate'}</button>
  </div>`;
}

function upCard(f) {
  const s = interest(f), p = preVotes[f.id] || {}, done = Number.isFinite(p.hype) && typeof p.wait === 'boolean';
  const extBuzz = f.extBuzz || f.tmdbBuzz || 0;
  const hypeBadge = s.n ? s.hype : (extBuzz ? extBuzz : '—');
  return `<div class="vote-card">
    <button class="movie up-card" onclick="openUpcoming('${f.id}')" aria-label="Open upcoming ${esc(f.name)}">
      <div class="poster">${posterMedia(f)}<div class="overlay"></div><span class="poster-badge">${esc(f.format)}</span><span class="poster-score up-score">🔥 ${hypeBadge}</span><div class="poster-title">${esc(f.name)}</div></div>
      <div class="movie-info">
        <b>${esc(f.name)}</b>
        <small>${esc(f.group)} · ${prettyDate(f.date)}</small>
        <span class="up-wait">${s.wn ? `⏳ ${s.wait}% waiting · ` : (extBuzz ? `Buzz ${extBuzz}/100 · ` : '')}◷ ${daysLeft(f.date)}d left</span>
      </div>
    </button>
    <button class="card-vote ${done ? 'done' : ''}" onclick="quickHype('${f.id}')">${done ? '✓ Voted' : '🔥 Vote hype'}</button>
  </div>`;
}

function scrollShelf(btn, dir) {
  const row = btn.closest('.sectionhead')?.nextElementSibling;
  if (row) row.scrollBy({ left: dir * Math.max(280, row.clientWidth * 0.72), behavior: 'smooth' });
}

function section(title, sub, list, fn, gridMode = false) {
  const arrows = !gridMode && list.length > 3
    ? `<div class="shelf-arrows"><button class="shelf-arrow" type="button" aria-label="Scroll left" onclick="scrollShelf(this,-1)">‹</button><button class="shelf-arrow" type="button" aria-label="Scroll right" onclick="scrollShelf(this,1)">›</button></div>`
    : '';
  return `<div class="sectionhead"><h2>${title}</h2><div class="sectionhead-right"><span>${sub}</span>${arrows}</div></div>
    <div class="${gridMode ? 'discovery-grid' : 'discovery-row'}">${list.length ? list.map(fn).join('') : '<p class="small">No matching demo titles.</p>'}</div>`;
}

function normSearch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^a-z0-9]/g, '');
}

function editDist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[a.length];
}

function matched(f, g, fmt) {
  const groupOk = group === 'All' || g === group;
  const fmtOk = formatFilter === 'All' || fmt === formatFilter;
  if (!groupOk || !fmtOk) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const meta = catalogMeta[f.id] || {};
  const haystack = `${f.name} ${f.genre} ${g} ${meta.platform || f.platform || ''} ${f.creator || ''} ${f.year || ''} ${f.synopsis || ''}`.toLowerCase();
  if (haystack.includes(q)) return true;
  const nq = normSearch(q);
  if (nq.length >= 3 && normSearch(haystack).includes(nq)) return true;
  if (nq.length >= 4) {
    const words = `${f.name} ${f.genre} ${g}`.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4);
    if (words.some(w => editDist(normSearch(w), nq) <= 2)) return true;
  }
  return false;
}

// ==========================================================================
// DAILY POLL
// ==========================================================================
function renderPoll() {
  const el = $('cf18-poll');
  if (!el) return;
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const index = Math.floor(Date.parse(day) / 86400000) % polls.length;
  const p = polls[index];
  const pollVotes = readStore('cf18DailyPoll', {});
  const choice = pollVotes[day];
  const counts = p.seed.map((x, i) => x + Number(choice === i));
  const total = counts.reduce((a, b) => a + b, 0);

  el.innerHTML = `<div class="cf18-poll-head"><span class="eyebrow">${T('TODAY’S MOVIE POLL', 'आज का फ़िल्म पोल')}</span><small>${T('One tap · demo', 'एक टैप · डेमो')}</small></div>
    <h3>${hi ? p.hi : p.en}</h3>
    <div class="cf18-poll-choices">${p.options.map((o, i) => `<button class="cf18-poll-choice" aria-pressed="${choice === i}" data-choice="${i}"><i style="width:${choice === undefined ? 0 : Math.round((counts[i] / total) * 100)}%"></i>${o[hi ? 1 : 0]}${choice !== undefined ? `<b>${Math.round((counts[i] / total) * 100)}%</b>` : ''}</button>`).join('')}</div>
    <p class="cf18-note">${choice === undefined ? T('Vote to reveal the sample results.', 'नमूना परिणाम देखने के लिए वोट दें।') : T('Saved on this device. Sample votes + your vote.', 'इस डिवाइस पर सेव। नमूना वोट + आपका वोट।')}</p>`;

  el.querySelectorAll('[data-choice]').forEach(b => {
    b.onclick = () => {
      pollVotes[day] = Number(b.dataset.choice);
      writeStore('cf18DailyPoll', pollVotes);
      renderPoll();
    };
  });
}

// ==========================================================================
// HOME DISCOVERY VIEW
// ==========================================================================
function buildHomeBodyHTML() {
  const a = films.filter(f => matched(f, catalogMeta[f.id].group, catalogMeta[f.id].format));
  const u = coming.filter(f => matched(f, f.group, f.format));
  const byDate = (x, y) => catalogMeta[y.id].date.localeCompare(catalogMeta[x.id].date);
  const isFiltered = !!(query.trim() || group !== 'All' || formatFilter !== 'All');

  const filterBar = `<div class="cf-filter-bar">
    <div class="chips discovery-chips" role="tablist" aria-label="Categories">${groups.map(x => `<button class="chip ${group === x ? 'active' : ''}" onclick="setGroup('${x}')">${x}</button>`).join('')}</div>
    <div class="cf-format-pills" role="tablist" aria-label="Release format">${formats.map(x => `<button class="chip ${formatFilter === x ? 'active' : ''}" onclick="setFormat('${x}')">${x === 'All' ? 'All Formats' : x}</button>`).join('')}</div>
  </div>
  <div class="cf-home-tools">
    <button class="btn ghost" onclick="go('watchlist')">♡ ${T('My watchlist', 'मेरी वॉचलिस्ट')}${cfSaved.length ? ` (${cfSaved.length})` : ''}</button>
    <button class="btn ghost" onclick="cfCompare()">⇄ ${T('Movie face-off', 'फ़िल्मों की तुलना')}</button>
  </div>`;

  const byBuzz = (x, y) => (stats(y).n - stats(x).n) || (Number(Boolean(y.posterUrl)) - Number(Boolean(x.posterUrl))) || catalogMeta[y.id].date.localeCompare(catalogMeta[x.id].date);
  const byHypeTop = (x, y) => (interest(y).hype - interest(x).hype) || ((y.extBuzz || y.tmdbBuzz || 0) - (x.extBuzz || x.tmdbBuzz || 0)) || x.date.localeCompare(y.date);
  const heroSlides = [
    ...[...films].filter(f => f.posterUrl).sort(byBuzz).slice(0, 2).map(item => ({ kind: 'released', item })),
    ...[...coming].filter(f => f.posterUrl).sort(byHypeTop).slice(0, 2).map(item => ({ kind: 'upcoming', item }))
  ];
  if (!heroSlides.length && films[0]) heroSlides.push({ kind: 'released', item: films[0] });
  window._cfHeroSlides = heroSlides;
  const heroSlideMarkup = s => {
    if (!s) return { tag: '', btnText: 'Reveal a public verdict →', btnAct: '' };
    if (s.kind === 'upcoming') {
      const bz = interest(s.item).n ? interest(s.item).hype : (s.item.extBuzz || s.item.tmdbBuzz || 0);
      return {
        tag: `🚀 HYPED UPCOMING · ${esc(s.item.name)} (${prettyDate(s.item.date)})${bz ? ` · 🔥 ${bz}/100` : ''}`,
        btnText: 'Explore upcoming hype →',
        btnAct: `openUpcoming('${s.item.id}')`
      };
    }
    const hm = catalogMeta[s.item.id];
    return {
      tag: `🔥 TRENDING · ${esc(s.item.name)} (${s.item.year})${hm?.extRating ? ` · ★ ${hm.extRating.toFixed(1)}` : ''}`,
      btnText: 'Reveal a public verdict →',
      btnAct: `openFilm('${s.item.id}')`
    };
  };
  window._cfSetHeroSlide = idx => {
    const slides = window._cfHeroSlides || [];
    const hero = document.querySelector('#cf-home-body .hero, .hero');
    if (!slides.length || !hero) return;
    const i = ((idx % slides.length) + slides.length) % slides.length;
    window._cfHeroSlideIdx = i;
    const s = slides[i];
    const info = heroSlideMarkup(s);
    const artEl = hero.querySelector('.hero-art');
    const tagEl = hero.querySelector('.hero-slide-tag');
    const btnEl = hero.querySelector('.hero-slide-cta');
    if (artEl) {
      artEl.classList.add('fading');
      setTimeout(() => {
        if (!artEl.isConnected) return;
        artEl.innerHTML = posterMedia(s.item);
        artEl.classList.remove('fading');
      }, 180);
    }
    if (tagEl) tagEl.innerHTML = info.tag;
    if (btnEl) { btnEl.textContent = info.btnText; btnEl.setAttribute('onclick', info.btnAct); }
    hero.querySelectorAll('.hero-dot').forEach((d, di) => d.classList.toggle('active', di === i));
  };
  const firstSlide = heroSlides[0];
  const firstInfo = heroSlideMarkup(firstSlide);
  const heroBlock = !query.trim() ? `<div class="hero">
    <div class="hero-art">${posterMedia(firstSlide?.item || { id: 'hero', theme: 'fire' })}</div>
    <div class="hero-copy">
      <div class="eyebrow">PUBLIC REVIEWS. REAL VERDICTS.</div>
      <h1>Is it really<br><span style="color:var(--gold)">paisa vasool?</span></h1>
      <p>Discover what is trending across movies, anime, K-dramas &amp; web series — and see what the audience really felt.</p>
      ${firstSlide ? `<p class="small hero-slide-tag" style="color:var(--gold);font-weight:700;margin-top:-4px;margin-bottom:14px">${firstInfo.tag}</p>` : ''}
      <div class="hero-actions">
        <button class="btn hero-slide-cta" onclick="${firstInfo.btnAct}">${firstInfo.btnText}</button>
        <button class="btn ghost" onclick="coming[0]&&openUpcoming(coming[0].id)">Upcoming hype</button>
      </div>
      ${heroSlides.length > 1 ? `<div class="hero-dots" aria-label="Featured movies">${heroSlides.map((s, i) => `<button type="button" class="hero-dot ${i === 0 ? 'active' : ''}" aria-label="Show ${esc(s.item.name)}" onclick="window._cfSetHeroSlide(${i})"></button>`).join('')}</div>` : ''}
    </div>
  </div>
  <section id="cf18-poll" class="cf18-poll" aria-label="Daily movie poll"></section>` : '';
  let shelves = '';
  if (isFiltered) {
    const sortReleased = (x, y) => {
      if (categorySort === 'rating') return (stats(y).score - stats(x).score) || (stats(y).n - stats(x).n);
      if (categorySort === 'newest') return byDate(x, y);
      if (categorySort === 'votes') return stats(y).n - stats(x).n;
      return byBuzz(x, y);
    };
    const sortUpcoming = (x, y) => {
      if (categorySort === 'rating') return interest(y).wait - interest(x).wait;
      if (categorySort === 'newest') return x.date.localeCompare(y.date);
      if (categorySort === 'votes') return interest(y).n - interest(x).n;
      return interest(y).hype - interest(x).hype;
    };
    const catHeading = query.trim()
      ? `Search: “${esc(query.trim())}”`
      : (group !== 'All' ? group : 'All Categories') + (formatFilter !== 'All' ? ` · ${formatFilter}` : '');
    shelves = `<div class="cf-cat-header">
        <div><div class="eyebrow">DISCOVERY CATALOGUE</div><h2>${catHeading}</h2></div>
        <div class="cf-cat-controls">
          <select aria-label="Sort results" class="sortsource" onchange="setCategorySort(this.value)">
            <option value="trending" ${categorySort === 'trending' ? 'selected' : ''}>Latest &amp; Active</option>
            <option value="rating" ${categorySort === 'rating' ? 'selected' : ''}>Top Rated</option>
            <option value="newest" ${categorySort === 'newest' ? 'selected' : ''}>Newest / Soonest</option>
            <option value="votes" ${categorySort === 'votes' ? 'selected' : ''}>Most Votes</option>
          </select>
          <button class="chip" onclick="group='All';formatFilter='All';setQuery('')">Reset</button>
        </div>
      </div>
      ${section('🎬 Released titles', `${a.length} found`, [...a].sort(sortReleased), releaseCard, true)}
      ${section('📅 Upcoming titles', `${u.length} found`, [...u].sort(sortUpcoming), upCard, true)}`;
  } else {
    const byPosterFirst = (fn) => (x, y) => (Number(Boolean(y.posterUrl)) - Number(Boolean(x.posterUrl))) || fn(x, y);
    const ratedTop = [...a].sort((x, y) => (stats(y).score - stats(x).score) || (stats(y).n - stats(x).n) || ((catalogMeta[y.id].extRating || 0) - (catalogMeta[x.id].extRating || 0)) || byBuzz(x, y)).slice(0, 14);
    const favGroups = new Set([
      ...films.filter(f => (own(f.id).after?.score >= 70) || cfSaved.includes(f.id)).map(f => catalogMeta[f.id]?.group),
      ...coming.filter(f => cfSaved.includes(f.id)).map(f => f.group)
    ].filter(Boolean));
    const recList = favGroups.size
      ? [...a].filter(f => favGroups.has(catalogMeta[f.id]?.group) && !own(f.id).after).sort(byPosterFirst(byDate)).slice(0, 40)
      : [];
    shelves = `${recList.length ? section('✨ Recommended for you', 'Based on your ratings & watchlist', recList, releaseCard) : ''}
      ${section('🔥 Trending & Recent', 'Active & recent releases', [...a].sort(byBuzz).slice(0, 40), releaseCard)}
      ${section('🔥 Most hyped', 'Pre-release excitement & public buzz', [...u].sort(byPosterFirst((x, y) => (interest(y).hype - interest(x).hype) || ((y.extBuzz || y.tmdbBuzz || 0) - (x.extBuzz || x.tmdbBuzz || 0)) || x.date.localeCompare(y.date))), upCard)}
      ${section('🚀 Most awaited', 'Watch intent · % waiting', [...u].sort(byPosterFirst((x, y) => (interest(y).wait - interest(x).wait) || x.date.localeCompare(y.date))), upCard)}
      ${section('📅 Coming soon', 'Release calendar', [...u].sort(byPosterFirst((x, y) => x.date.localeCompare(y.date))), upCard)}
      ${section('🎬 Latest releases', 'Newest first', [...a].sort(byPosterFirst(byDate)).slice(0, 14), releaseCard)}
      ${section('🏆 Top rated', 'Audience verdict', ratedTop, releaseCard)}
      ${section('🎟️ In theatres', 'Theatrical releases', [...a].filter(f => catalogMeta[f.id].format === 'Theatre').sort(byBuzz).slice(0, 14), releaseCard)}
      ${section('📺 OTT & Series', 'Streaming, Anime & K-Dramas', [...a].filter(f => catalogMeta[f.id].format === 'OTT').sort(byBuzz).slice(0, 14), releaseCard)}`;
  }

  return `${heroBlock}${filterBar}${shelves}
    <div class="panel"><h3>Open Entertainment Data</h3><p class="small">Real catalog powered by TVMaze (CC BY-SA 4.0), Wikidata (CC0 1.0) &amp; Wikipedia (CC BY-SA 4.0). Zero fictional ratings — titles with 0 votes show "Awaiting Public Verdict".</p></div>
    <button class="btn ghost cf-request-launch" onclick="requestTitle()"><span>＋ Missing a movie or series?<small>Suggest a title for the catalogue</small></span><span>›</span></button>
    <p class="notice">Open Catalog (${films.length + coming.length} titles). Votes sync to your Supabase account when signed in, or stay local on this device.</p>`;
}

function renderHome() {
  const searchBar = `<div class="cf18-search-wrap">
    <span class="cf18-search-icon" aria-hidden="true">⌕</span>
    <input id="findtitle" class="findtitle" placeholder="${T('Search movies, anime, K-dramas, series… (Press /)', 'फ़िल्में, एनीमे, के-ड्रामा, सीरीज़ खोजें…')}" value="${esc(query)}" oninput="setQuery(this.value)" aria-label="Search titles">
    <button class="cf18-clear" ${query ? '' : 'hidden'} aria-label="${T('Clear search', 'खोज मिटाएँ')}" onclick="setQuery('');$('findtitle')?.focus()">×</button>
  </div>`;

  $('app').innerHTML = `${searchBar}<div id="cf-home-body">${buildHomeBodyHTML()}</div>`;
  if (!query.trim()) renderPoll();
}

// ==========================================================================
// BEYOND THE VERDICT (REALITY CHECK INSIGHTS & DIALOG)
// ==========================================================================
const cfiDays = [1, 2, 3, 7, 14, 21];
const cfiPrices = [0, 100, 150, 200, 250, 300, 400, 500];
const cfiValues = [100, 80, 60, 30, 0];

function cfiMedian(counts) {
  const n = counts.reduce((a, b) => a + b, 0);
  const at = pos => {
    let x = 0;
    for (let i = 0; i < counts.length; i++) {
      x += counts[i];
      if (x > pos) return cfiPrices[i];
    }
    return 0;
  };
  return (at(Math.floor((n - 1) / 2)) + at(Math.floor(n / 2))) / 2;
}

function cfiTicket(id, p) {
  if (!own(id).after || !cfiPrices.includes(p)) return;
  cfiSaved[id] = p;
  writeStore('cfTicketWorthV1', cfiSaved);
  cfiDraw(id);
  toast('Ticket worth saved · demo vote');
}

function cfiSelectRange(r) { cfiRange = r; cfiDay = r; cfiDraw(selected); }
function cfiSelectDay(d) {
  cfiDay = d;
  cfiDraw(selected);
  document.querySelector(`#cf-insights [data-day="${d}"]`)?.focus({ preventScroll: true });
}

function cfiTeasers(id) {
  const seed = cfiSeed[id];
  if (!seed) return;
  const a = own(id).after, h = seed.hist.slice(), counts = seed.prices.slice();
  if (a && cfiValues.includes(a.score)) h[cfiValues.indexOf(a.score)]++;
  if (a && cfiPrices.includes(cfiSaved[id])) counts[cfiPrices.indexOf(cfiSaved[id])]++;
  const n = h.reduce((x, y) => x + y, 0);
  const polar = Math.round((200 * Math.min(h[0] + h[1], h[3] + h[4])) / n);
  const delta = stats(movie(id)).score - seed.timeline[0];
  const money = cfiMedian(counts);
  const data = [
    { icon: delta < 0 ? '↘' : '↗', label: 'Hype check', v: (delta > 0 ? '+' : '') + delta + ' pts', sub: delta < 0 ? 'Hype dropped' : delta > 0 ? 'Hype grew' : 'Hype held', c: delta < 0 ? '#ff9d98' : '#8be5bd' },
    { icon: '◐', label: 'Public split', v: polar + '/100', sub: polar >= 60 ? 'Public divided' : polar >= 30 ? 'Mixed opinions' : 'Mostly agree', c: '#c5a9ff' },
    { icon: '₹', label: 'Ticket worth', v: '₹' + money.toLocaleString('en-IN'), sub: 'Fair ticket value', c: '#ffd17b' }
  ];
  const el = $('cf-teaser-grid');
  if (el) {
    el.innerHTML = data.map((d, i) => `<button class="cf-peek" style="--peek:${d.c}" onclick="cfiOpen(${i})" aria-haspopup="dialog" aria-label="${d.label}: ${d.v}. View details"><span class="cf-peek-icon">${d.icon}</span><span class="cf-peek-label">${d.label}</span><strong>${d.v}</strong><span class="cf-peek-sub">${d.sub}</span><span class="cf-peek-action">Explore <span>›</span></span></button>`).join('');
  }
}

function cfiDraw(id) {
  const root = $('cf-insights'), f = movie(id), seed = cfiSeed[id];
  if (!root || !seed) return;
  if (cfiFilm !== id) { cfiFilm = id; cfiRange = 21; cfiDay = 21; }
  const s = stats(f), a = own(id).after, h = seed.hist.slice();
  if (a && cfiValues.includes(a.score)) h[cfiValues.indexOf(a.score)]++;
  const n = h.reduce((x, y) => x + y, 0), grp = [h[0] + h[1], h[2], h[3] + h[4]];
  const pc = grp.map(x => Math.round((x / n) * 100));
  const polar = Math.round((200 * Math.min(grp[0], grp[2])) / n);
  const colors = ['#7ee4bf', '#f8c76c', '#f17c8a'];

  const series = cfiDays.map((d, i) => ({ d, v: d === 21 ? s.score : seed.timeline[i] })).filter(x => x.d <= cfiRange);
  const now = series.find(x => x.d === cfiDay) || series.at(-1);
  const delta = series.at(-1).v - series[0].v;
  const coord = (x, i) => [42 + (i * 306) / Math.max(series.length - 1, 1), 142 - x.v * 1.2];
  const pts = series.map(coord);
  const line = pts.map(x => x.join(',')).join(' ');
  const area = `42,142 ${line} 348,142`;
  const sel = pts[series.indexOf(now)];
  const tc = delta >= 0 ? '#7ee4bf' : '#f17c8a';

  const counts = seed.prices.slice(), my = cfiSaved[id];
  if (a && cfiPrices.includes(my)) counts[cfiPrices.indexOf(my)]++;
  const tn = counts.reduce((x, y) => x + y, 0), med = cfiMedian(counts), fmt = x => '₹' + x.toLocaleString('en-IN');

  root.innerHTML = `<div class="cfi-grid">
    <article class="cfi-card cfi-full">
      <div class="cfi-row">
        <div><div class="cfi-label">01 · Reality Timeline</div><h3>Hype tikta hai ya girta hai?</h3><p>Audience satisfaction since release.</p></div>
        <div class="cfi-tabs" aria-label="Timeline range">${[3, 7, 21].map(r => `<button aria-pressed="${r === cfiRange}" onclick="cfiSelectRange(${r})">${r} days</button>`).join('')}</div>
      </div>
      <div class="cfi-row" style="margin-top:12px">
        <div><span class="cfi-num">${now.v}<span style="font-size:15px;letter-spacing:0;color:var(--muted)">/100</span></span><div class="cfi-sub">Day ${now.d} satisfaction</div></div>
        <div style="color:${tc};font-weight:850">${delta >= 0 ? '↗ +' : '↘ '}${delta} pts <span class="cfi-sub">vs day 1</span></div>
      </div>
      <svg class="cfi-chart" viewBox="0 0 370 156" role="img" aria-label="Illustrative score trend from ${series[0].v} to ${series.at(-1).v}">
        <defs><linearGradient id="cfiShade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${tc}" stop-opacity=".24"/><stop offset="1" stop-color="${tc}" stop-opacity="0"/></linearGradient></defs>
        ${[0, 25, 50, 75, 100].map(v => `<line x1="42" x2="348" y1="${142 - v * 1.2}" y2="${142 - v * 1.2}" stroke="#434552" stroke-dasharray="3 5"/><text x="33" y="${146 - v * 1.2}" text-anchor="end" fill="#a3a6b5" font-size="9">${v}</text>`).join('')}
        <polygon points="${area}" fill="url(#cfiShade)"/>
        <polyline points="${line}" fill="none" stroke="${tc}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="${sel[0]}" x2="${sel[0]}" y1="20" y2="142" stroke="#ffffff60" stroke-dasharray="4 4"/>
        ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${series[i] === now ? 5.5 : 3}" fill="${tc}" stroke="#191b23" stroke-width="1.5"/>`).join('')}
      </svg>
      <div class="cfi-days">${series.map(x => `<button data-day="${x.d}" aria-pressed="${x === now}" onclick="cfiSelectDay(${x.d})">Day ${x.d}</button>`).join('')}</div>
      <div class="cfi-dayinfo"><span>${now.d === 21 ? 'Current demo score' : 'Illustrative historical snapshot'}</span><b>${now.v}/100</b></div>
      <p class="cfi-note">Historical scores are fictional. The current point uses the original audience score, including your local review.</p>
    </article>

    <article class="cfi-card">
      <div class="cfi-label">02 · Polarisation Index</div><h3>Public divided hai?</h3><p>See the disagreement hidden by an average.</p>
      <div style="margin-top:12px"><span class="cfi-num">${polar}<span style="font-size:15px;letter-spacing:0;color:var(--muted)">/100</span></span><div class="cfi-verdict">${polar >= 60 ? 'Audience is strongly divided' : polar >= 30 ? 'Mixed reactions' : 'Mostly one-sided reactions'}</div></div>
      <div class="cfi-split">${grp.map((x, i) => `<span style="width:${(x / n) * 100}%;background:${colors[i]}"></span>`).join('')}</div>
      <div class="cfi-three">${['Loved it', 'Average', 'Disliked it'].map((l, i) => `<div><b style="color:${colors[i]}">${pc[i]}%</b><small>${l}</small><small>${grp[i]} votes</small></div>`).join('')}</div>
      <details><summary>How is this calculated?</summary><p>2 × smaller of loved or disliked vote counts ÷ all reaction votes × 100. Based on ${n} demo reactions.</p></details>
    </article>

    <article class="cfi-card">
      <div class="cfi-label">03 · Ticket Worth Index</div><h3>Kitne paise vasool?</h3><p>What viewers think the film is worth.</p>
      <div style="margin-top:12px"><span class="cfi-num" style="color:var(--gold)">${fmt(med)}</span><div class="cfi-sub">Median fair ticket price · ${tn} demo answers</div></div>
      ${cfiPrices.map((p, i) => `<div class="cfi-pricebar"><span>${fmt(p)}</span><div class="cfi-track"><i style="width:${(counts[i] / Math.max(...counts)) * 100}%"></i></div><span>${counts[i]}</span></div>`).join('')}
      <div class="cfi-note">${a ? 'What would you pay for this movie?' : 'Watched it? Submit your movie review first.'}</div>
      ${a ? `<div class="cfi-price">${cfiPrices.map(p => `<button aria-pressed="${my === p}" onclick="cfiTicket('${id}',${p})">${fmt(p)}</button>`).join('')}</div><p class="cfi-note">${my !== undefined ? '✓ Your answer: ' + fmt(my) + ' · tap to update' : 'Optional vote · does not affect the main rating.'}</p>` : `<button class="btn ghost cfi-link" onclick="cfiClose();startVote('${id}','after')">🍿 Rate movie to vote</button>`}
      <p class="cfi-note">Per-person ticket value, not actual ticket price. ₹0 means not worth paying to see.</p>
    </article>
  </div>`;
  cfiTeasers(id);
}

function cfiShowTab(i) {
  cfiActive = i;
  const d = $('cf-reality-dialog');
  if (!d) return;
  d.dataset.active = i;
  d.querySelectorAll('.cf-sheet-tabs button').forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
  $('cf-insights').scrollTop = 0;
}
function cfiOpen(i) {
  const d = $('cf-reality-dialog');
  if (!d) return;
  cfiShowTab(i);
  d.showModal();
  d.querySelector('.cf-close')?.focus({ preventScroll: true });
}
function cfiClose() {
  const d = $('cf-reality-dialog');
  if (d?.open) d.close();
}

// ==========================================================================
// COMMENTS (JANTA KI BAAT)
// ==========================================================================
const getCommentState = f => cfCommentsSaved[f] || (cfCommentsSaved[f] = { own: [], liked: [], hidden: [] });
const saveComments = () => writeStore('cfCommentsV1', cfCommentsSaved);
const allComments = f => {
  const d = getCommentState(f);
  return [...(cfCommentsSeed[f] || []).map((c, i) => ({ id: 's' + i, name: c[0], body: c[1], likes: c[2], spoiler: c[3], time: 0, demo: true })), ...d.own].filter(c => !d.hidden.includes(c.id));
};

function refreshCommentPreview() {
  const el = document.querySelector('.cf-comments-launch');
  if (!el) return;
  const items = allComments(selected);
  const first = items.filter(c => !c.spoiler).sort((a, b) => b.likes - a.likes)[0];
  const badge = el.querySelector('span:nth-child(2) small');
  if (badge) badge.textContent = `${items.length} comments · Read & join the discussion`;
  const span = el.querySelector('span:nth-child(2)');
  if (!span) return;
  span.querySelector('.cf18-preview')?.remove();
  const p = document.createElement('span');
  p.className = 'cf18-preview';
  p.textContent = first ? `${first.name}: “${first.body.slice(0, 95)}${first.body.length > 95 ? '…' : ''}”` : T('Be the first to share your take.', 'पहली राय आप दें।');
  span.append(p);
}

function mountComments(f) {
  const dialog = $('cf-comments-dialog');
  if (!dialog) return;
  let sort = 'top';
  const revealed = new Set();

  const draw = () => {
    const d = getCommentState(f), items = allComments(f), list = $('cf-comment-list');
    if (!list) return;
    items.sort((a, b) => (sort === 'new' ? b.time - a.time : b.likes + Number(d.liked.includes(b.id)) - (a.likes + Number(d.liked.includes(a.id))) || b.time - a.time));
    $('cf-comment-count').textContent = items.length + ' comments · demo';
    list.innerHTML = items.map(c => `<article class="cf-comment"><div class="cf-comment-head"><span class="cf-comment-avatar">${esc(c.name[0])}</span><div><strong>${esc(c.name)}</strong><small>${c.demo ? 'Sample audience comment' : 'Your local comment'}</small></div></div>${c.spoiler && !revealed.has(c.id) ? `<p><button class="cf-spoiler" data-act="reveal" data-id="${c.id}">⚠ Spoiler · Tap to reveal</button></p>` : `<p>${esc(c.body)}</p>`}<div class="cf-comment-actions"><button data-act="like" data-id="${c.id}" aria-pressed="${d.liked.includes(c.id)}">♡ ${c.likes + Number(d.liked.includes(c.id))} Helpful</button><button data-act="${c.demo ? 'hide' : 'delete'}" data-id="${c.id}">${c.demo ? 'Hide / report demo' : 'Delete'}</button></div></article>`).join('') || '<p class="cf-comment-note">No comments yet. Start the conversation!</p>';
  };

  document.querySelector('.cf-comments-launch').onclick = () => {
    sort = 'top';
    revealed.clear();
    dialog.querySelector('select').value = sort;
    draw();
    dialog.showModal();
    dialog.querySelector('.cf-close')?.focus();
  };
  dialog.querySelector('.cf-close').onclick = () => dialog.close();
  dialog.querySelector('select').onchange = e => { sort = e.target.value; draw(); };
  dialog.querySelector('.cf-comment-list').onclick = e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const d = getCommentState(f), k = b.dataset.id;
    if (b.dataset.act === 'reveal') revealed.add(k);
    else if (b.dataset.act === 'like') d.liked = d.liked.includes(k) ? d.liked.filter(x => x !== k) : [...d.liked, k];
    else if (b.dataset.act === 'hide') d.hidden.push(k);
    else if (b.dataset.act === 'delete') d.own = d.own.filter(x => x.id !== k);
    saveComments();
    draw();
    refreshCommentPreview();
  };
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const form = e.currentTarget, body = form.querySelector('textarea').value.trim();
    if (!body) return;
    getCommentState(f).own.push({ id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: 'You', body, likes: 0, spoiler: form.elements.spoiler.checked, time: Date.now(), demo: false });
    saveComments();
    form.reset();
    sort = 'new';
    dialog.querySelector('select').value = sort;
    draw();
    refreshCommentPreview();
    dialog.querySelector('.cf-comment-list').scrollTop = 0;
  };
  refreshCommentPreview();
}

// ==========================================================================
// SHAREABLE VERDICT CARD (PNG + VIDEO)
// ==========================================================================
function openShareCard(f, s) {
  $('cf18-share')?.remove();
  const d = document.createElement('dialog');
  d.id = 'cf18-share';
  d.className = 'cf18-share-dialog';
  d.innerHTML = `<div class="row"><h3>${T('Share the audience verdict', 'जनता का फ़ैसला शेयर करें')}</h3><button class="cf-close" aria-label="Close">×</button></div>
    <canvas width="720" height="900" aria-label="Animated share card"></canvas>
    <p class="small">${T('A separate silent share animation · fictional demo data. Your original meter is untouched.', 'अलग साइलेंट शेयर एनिमेशन · नमूना डेटा। मूल मीटर में कोई बदलाव नहीं।')}</p>
    <button class="btn" id="cf18-export">${T('Create share video', 'शेयर वीडियो बनाएँ')}</button>
    <button class="btn ghost" id="cf18-png">${T('Save image', 'इमेज सेव करें')}</button>
    <p id="cf18-share-status" class="small" role="status"></p>`;
  document.body.append(d);

  const canvas = d.querySelector('canvas'), ctx = canvas.getContext('2d');
  const label = crVerdict(s.score), color = s.score < 40 ? '#f08b8e' : s.score < 70 ? '#f8c76c' : '#7ee4bf';

  function paint(progress) {
    const g = ctx.createLinearGradient(0, 0, 720, 900);
    g.addColorStop(0, '#2e241c'); g.addColorStop(0.45, '#14141c'); g.addColorStop(1, '#101116');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 720, 900);
    ctx.strokeStyle = '#a37a425e'; ctx.lineWidth = 2; ctx.strokeRect(26, 26, 668, 848);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8c76c'; ctx.font = '900 35px system-ui'; ctx.fillText('CINEFAISLA.', 360, 103);
    ctx.fillStyle = '#f6f5f2'; ctx.font = '800 43px system-ui'; ctx.fillText(f.name, 360, 202, 620);
    ctx.font = '500 23px system-ui'; ctx.fillStyle = '#b4adbc'; ctx.fillText(f.genre, 360, 243);
    ctx.fillStyle = color; ctx.font = '950 150px system-ui'; ctx.fillText(Math.round(s.score * progress), 360, 468);
    ctx.font = '700 27px system-ui'; ctx.fillText('OUT OF 100', 360, 512);
    ctx.fillStyle = '#35333c'; ctx.fillRect(95, 555, 530, 13);
    ctx.fillStyle = color; ctx.fillRect(95, 555, (530 * s.score / 100) * progress, 13);
    if (progress > 0.95) {
      ctx.fillStyle = '#fff'; ctx.font = '800 33px system-ui'; ctx.fillText(label, 360, 651, 620);
      ctx.font = '500 22px system-ui'; ctx.fillStyle = '#b4adbc'; ctx.fillText(`${s.n} demo votes · fictional title`, 360, 704, 620);
    }
    ctx.fillStyle = '#f8c76c'; ctx.font = '700 21px system-ui'; ctx.fillText('JANATA KA FAISLA  •  DEMO', 360, 817);
  }

  function animate() {
    const token = ++shareToken, start = performance.now();
    return new Promise(resolve => {
      function step(t) {
        if (token !== shareToken || !d.open) { resolve(false); return; }
        const x = Math.min(1, (t - start) / 1250);
        paint(1 - Math.pow(1 - x, 3));
        if (x < 1) requestAnimationFrame(step); else resolve(true);
      }
      requestAnimationFrame(step);
    });
  }

  const download = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };

  async function deliver(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: f.name + ' · CineFaisla' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    download(blob, name);
  }

  d.querySelector('.cf-close').onclick = () => d.close();
  d.addEventListener('close', () => { shareToken++; d.remove(); });
  d.showModal();
  animate();

  $('cf18-png').onclick = () => { shareToken++; paint(1); canvas.toBlob(b => b && deliver(b, `${f.id}-cinefaisla.png`), 'image/png'); };
  $('cf18-export').onclick = async () => {
    const b = $('cf18-export'), status = $('cf18-share-status');
    if (!window.MediaRecorder || !canvas.captureStream) {
      status.textContent = T('Video export is unavailable in this browser. Save the image instead.', 'इस ब्राउज़र में वीडियो उपलब्ध नहीं है। इमेज सेव करें।');
      return;
    }
    b.disabled = true; status.textContent = T('Creating your video…', 'वीडियो बनाया जा रहा है…');
    let stream, rec, chunks = [];
    try {
      stream = canvas.captureStream(30);
      const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(x => MediaRecorder.isTypeSupported(x));
      rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise(resolve => (rec.onstop = resolve));
      paint(0); rec.start();
      const ok = await animate();
      if (ok) await new Promise(r => setTimeout(r, 500));
      rec.stop(); await stopped;
      if (!ok || !d.open) return;
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
      status.textContent = T('Video ready. Sharing or saving…', 'वीडियो तैयार है।');
      await deliver(blob, `${f.id}-cinefaisla.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    } catch {
      if (d.open) status.textContent = T('Video export failed. Save the image instead.', 'वीडियो नहीं बना। इमेज सेव करें।');
    } finally {
      stream?.getTracks().forEach(t => t.stop());
      if (d.open) b.disabled = false;
    }
  };
}

// ==========================================================================
// FILM DETAIL VIEW
// ==========================================================================
function metric(name, val, color) {
  return `<div class="row small"><span>${esc(name)}</span><b>${round(val)}/100</b></div><div class="bar ${color || ''}"><i style="width:${val}%"></i></div>`;
}

function renderFilm() {
  const f = movie(selected), s = stats(f), v = own(f.id), m = catalogMeta[f.id];
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="moviehead">
      ${poster(f).replace(/<span class="poster-score">.*?<\/span>/, '')}
      <div>
        <div class="eyebrow">Audience verdict · ${esc(m.group)}</div>
        <h1>${esc(f.name)}</h1>
        <p>${esc(f.genre)} · ${s.n ? s.n + ' audience reviews' : 'Awaiting Public Verdict'}</p>
        <div class="film-meta-chips">
          <span class="film-meta-pill">${f.year}</span>
          <span class="film-meta-pill">${esc(f.runtime)}</span>
          <span class="film-meta-pill">${esc(m.platform)}</span>
          <span class="film-meta-pill">${esc(m.source)}</span>
          ${m.extRating ? `<span class="film-meta-pill" style="color:var(--gold);border-color:#5b4a2b">★ ${esc(m.extSource || 'IMDb')} ${m.extRating.toFixed(1)}/10 (${m.extVotes.toLocaleString()})</span>` : ''}
          ${f.posterAttribution ? `<span class="film-meta-pill">🖼 ${esc(f.posterAttribution)}</span>` : ''}
        </div>
        <p class="film-synopsis">${esc(f.synopsis)}</p>
      </div>
    </div>

    <div class="cf-tools">
      <button class="btn ghost" aria-pressed="${cfSaved.includes(f.id)}" onclick="cfWatch('${f.id}',this)">${cfSaved.includes(f.id) ? '✓ Saved to watchlist' : '＋ Add to watchlist'}</button>
      <button class="btn ghost" onclick="cfCompare('${f.id}')">⇄ Compare film</button>
      ${m.trailerUrl ? `<a class="btn ghost" href="${esc(m.trailerUrl)}" target="_blank" rel="noopener noreferrer">▶ Watch Trailer ↗</a>` : ''}
    </div>

    ${cfiSeed[f.id] ? `<section class="cf-peek-section" aria-label="Explore audience insights">
      <div class="cf-peek-title"><div><span>JANATA KA REALITY CHECK</span><h2>Beyond the verdict</h2></div><small>TAP TO EXPLORE</small></div>
      <div id="cf-teaser-grid" class="cf-peek-grid"></div>
    </section>

    <dialog id="cf-reality-dialog" data-active="0" aria-labelledby="cf-reality-title">
      <div class="cf-dialog-top"><div><span class="cfi-kicker">JANATA KA REALITY CHECK</span><h2 id="cf-reality-title">${esc(f.name)}</h2></div><button class="cf-close" aria-label="Close audience insights" onclick="cfiClose()">×</button></div>
      <div class="cf-sheet-tabs" aria-label="Choose audience insight">${['↗ Hype check', '◐ Public split', '₹ Ticket worth'].map((x, i) => `<button aria-pressed="${i === 0}" onclick="cfiShowTab(${i})">${x}</button>`).join('')}</div>
      <section id="cf-insights" aria-label="Audience reality insights"></section>
      <div class="cf-sheet-footer"><button class="btn ghost" onclick="cfiClose()">Back to movie</button></div>
    </dialog>` : ''}

    ${s.n ? premiereMarkup(s) : `<section class="panel" style="text-align:center;padding:28px 18px"><div class="eyebrow">PUBLIC VERDICT</div><h2 style="margin:8px 0">⏳ Awaiting Public Verdict</h2><p>No audience reviews yet. Be the first to rate this title and unlock the Emotion Meter!</p></section>`}

    <div class="cf18-confidence"><span class="mark" aria-hidden="true">◎</span><details><summary><strong>${T('Rating evidence', 'रेटिंग का आधार')}</strong> · ${s.n} ${T('demo votes', 'नमूना वोट')}</summary><p>${T('Sample size is not proof of genuine reviews. These are fictional seed votes plus local votes; confidence is not verified.', 'वोट की संख्या असली समीक्षाओं का प्रमाण नहीं है। ये नमूना और स्थानीय वोट हैं; विश्वसनीयता सत्यापित नहीं है।')}</p></details></div>

    <div class="cf18-share-tools"><button class="btn ghost" id="cf18-open-share">↗ ${T('Share animated verdict', 'एनिमेटेड फ़ैसला शेयर करें')}</button></div>

    <button class="cf-comments-launch" aria-haspopup="dialog"><span class="bubble">▤</span><span><strong>Janta ki baat · Comments</strong><small>${allComments(f.id).length} comments · Read &amp; join the discussion</small></span><span class="go">›</span></button>
    <dialog id="cf-comments-dialog" aria-labelledby="cf-comments-title">
      <div class="cf-dialog-top"><div><span class="cfi-kicker">JANTA KI BAAT</span><h2 id="cf-comments-title">${esc(f.name)}</h2></div><button type="button" class="cf-close" aria-label="Close comments">×</button></div>
      <div class="cf-comment-toolbar"><span id="cf-comment-count"></span><select aria-label="Sort comments"><option value="top">Most helpful</option><option value="new">Newest first</option></select></div>
      <div class="cf-comment-list" id="cf-comment-list"></div>
      <form class="cf-comment-form"><textarea maxlength="1000" required placeholder="Apna honest opinion likho…" aria-label="Write your comment"></textarea><div class="cf-form-row"><label><input type="checkbox" name="spoiler"> Contains spoilers</label><button class="btn" type="submit">Post comment</button></div><div class="cf-comment-note">Demo only: comments and likes are saved on this device. Live posting will require sign-in and moderation.</div></form>
    </dialog>

    ${!v.after
      ? `<div class="vote-entry">
          <div>
            <h2>Watched it? Rate it!</h2>
            <p>${v.before !== undefined ? `✓ Prediction locked: ${v.before}/100 · ` : ''}Your review shapes the public verdict · 2 quick taps</p>
          </div>
          <button class="btn" onclick="startVote('${f.id}','after')">🍿 Rate movie →</button>
          ${v.before === undefined ? `<button class="btn ghost" onclick="startVote('${f.id}','before')">Not watched? Predict your hype instead</button>` : ''}
        </div>`
      : `<div class="panel">
          <div class="saved">✓ Your review: ${v.after.score}/100 · ${crVerdict(v.after.score)}${v.before !== undefined ? ' · Your hype gap: ' + (v.after.score - v.before) + ' pts' : ''}</div>
          <div class="two">
            <button class="btn" onclick="shareVote('${f.id}')">Share verdict</button>
            <button class="btn ghost" onclick="editDetails('${f.id}')">Extra reactions</button>
          </div>
        </div>`}

    ${v.after && funCriteria.some(c => v.after[c.key] !== undefined) ? `<div class="panel personal-reactions"><h2>Your movie reactions</h2><p class="small">Your own answers · not part of the public score</p><div class="chips">${funCriteria.filter(c => v.after[c.key] !== undefined).map(c => `<span class="chip">${esc(c.choices[v.after[c.key]])}</span>`).join('')}</div></div>` : ''}

    <div class="detailgrid">
      <div class="panel"><div class="row"><h2>Hype vs reality</h2><b style="color:${s.gap < 0 ? '#f49da4' : 'var(--mint)'}">${s.gap > 0 ? '+' : ''}${s.gap} pts</b></div><p class="small" style="margin:6px 0 15px">${s.pn} paired demo votes from the same viewers</p>${metric('Before watching', s.pre, 'gold')}${metric('After watching', s.post)}<p class="small">${s.gap < 0 ? 'Did not meet expectations' : s.gap > 0 ? 'Exceeded expectations' : 'Met expectations'}</p></div>
      <div class="panel"><h2>Paisa vasool?</h2><p class="small">Where the audience recommends watching</p><div class="split">${s.rec.map(x => `<span style="width:${(100 * x) / s.n}%"></span>`).join('')}</div><div class="three">${recommendations.map((r, i) => `<div><b>${percent(s.rec[i], s.n)}%</b><span class="small muted">${r.t}</span></div>`).join('')}</div></div>
      <div class="panel"><h2>Fan vs non-fan</h2><p class="small" style="margin:6px 0 13px">Self-reported fan status; not proof of bias.</p><div class="two"><div class="mini"><span class="small muted">Fans</span><b>${s.fan}</b><span class="small muted">${s.fanN} votes</span></div><div class="mini"><span class="small muted">Non-fans</span><b>${s.non}</b><span class="small muted">${s.nonN} votes</span></div></div></div>
      <div class="panel"><h2>More audience insights</h2><div class="two" style="margin:12px 0"><div class="mini"><span class="small muted">Regret</span><b>${s.reg[1] && Number.isFinite(s.reg[0]) ? percent(...s.reg) + '%' : 'Not enough votes'}</b><span class="small muted">${s.reg[1]} answers</span></div><div class="mini"><span class="small muted">Family comfort</span><b>${s.family[1] && Number.isFinite(s.family[0]) ? percent(...s.family) + '%' : 'Not enough votes'}</b><span class="small muted">${s.family[1]} answers</span></div></div><details><summary>Language-wise satisfaction</summary><div style="margin-top:12px">${s.langs.map(([l, n, r]) => metric(l + ' · ' + n + ' votes', r)).join('')}</div></details></div>
    </div>

    <p class="notice">Demo figures only. Quick ratings map to 100, 80, 60, 30 or 0. Unanswered optional fields are excluded. No verified ticketing or public database.</p>`;

  cfiDraw(f.id);
  const rd = $('cf-reality-dialog');
  rd?.addEventListener('click', e => {
    if (e.target === rd) {
      const r = rd.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cfiClose();
    }
  });
  $('cf18-open-share').onclick = () => openShareCard(f, s);
  mountComments(f.id);

  // Sticky mobile bar
  const bar = document.createElement('div');
  bar.className = 'cf18-sticky';
  bar.innerHTML = `<button class="btn" id="cf18-sticky-rate">${v.after ? T('Your reactions', 'आपकी प्रतिक्रियाएँ') : T('🍿 Rate movie · 2 taps', '🍿 रेटिंग दें · 2 टैप')}</button><button class="btn ghost" id="cf18-sticky-comments" aria-label="${T('Comments', 'टिप्पणियाँ')}">💬 ${T('Talk', 'बात')}</button>`;
  bar.querySelector('#cf18-sticky-rate').onclick = () => (v.after ? editDetails(f.id) : startVote(f.id, 'after'));
  bar.querySelector('#cf18-sticky-comments').onclick = () => document.querySelector('.cf-comments-launch')?.click();
  document.body.append(bar);
}

// ==========================================================================
// UPCOMING, RANKINGS, MY VOTES, WATCHLIST, FACE-OFF
// ==========================================================================
function setPre(key, val) {
  const p = preVotes[upId] || {};
  if (p[key] === val) delete p[key]; else p[key] = val;
  preVotes[upId] = p;
  writeStore('cfUpcomingV17', preVotes);
  if (typeof sbSyncHype === 'function') sbSyncHype(upId);
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  toast('Your anticipation vote updated');
}

function renderUpcoming() {
  const f = upcomingItem(upId), s = interest(f), p = preVotes[f.id] || {};
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="moviehead">
      <div class="poster" style="border-radius:13px">${posterMedia(f)}</div>
      <div>
        <div class="eyebrow">COMING SOON · ${esc(f.group)}</div>
        <h1>${esc(f.name)}</h1>
        <p>${esc(f.genre)} · ${esc(f.format)}</p>
        <b>${prettyDate(f.date)}</b>
        <p class="small">${daysLeft(f.date)} days until release · ${esc(f.source || 'Open Catalog')}</p>
        ${f.posterAttribution ? `<div class="film-meta-chips"><span class="film-meta-pill">🖼 ${esc(f.posterAttribution)}</span></div>` : ''}
        <p class="film-synopsis">${esc(f.synopsis)}</p>
      </div>
    </div>
    <div class="cf-tools">
      <button class="btn ghost" aria-pressed="${cfSaved.includes(f.id)}" onclick="cfWatch('${f.id}',this)">${cfSaved.includes(f.id) ? '✓ Saved to watchlist' : '＋ Add to watchlist'}</button>
      <button class="btn ghost" onclick="downloadReminder('${f.id}')">🔔 Set release reminder</button>
    </div>
    <div class="panel hype-feature">
      <div class="eyebrow">PRE-RELEASE BUZZ</div>
      <div class="two" style="margin-top:14px">
        <div class="mini"><span class="small">🔥 Hype score</span><b class="hype-num">${s.n ? s.hype : (f.extBuzz || f.tmdbBuzz || 0)}<small>/100</small></b><p class="small">${s.n ? `${s.n} CineFaisla votes · average score` : ((f.extBuzz || f.tmdbBuzz) ? 'Public pre-release buzz (Wikipedia / TVMaze)' : 'No hype votes yet')}</p></div>
        <div class="mini"><span class="small">⏳ Waiting rating</span><b class="hype-num">${s.wait}%</b><p class="small">${s.wn} watch-intent votes · want to watch</p></div>
      </div>
      <p class="small" style="margin-top:12px">Not a movie review. Public verdict unlocks only after release.</p>
    </div>
    <div class="panel hype-voting" id="hype-vote">
      <div class="hype-step"><span class="eyebrow">YOUR HYPE VOTE · 1 OF 2</span><span class="hype-status">${Number.isFinite(p.hype) ? '✓ Saved' : ''}</span></div>
      <h2>How excited are you?</h2><p class="hype-micro">Tap one reaction to rate your expectations.</p>
      <div class="options">${expectations.map(o => `<button class="choice ${p.hype === o.v ? 'selected' : ''}" aria-pressed="${p.hype === o.v}" onclick="setPre('hype',${o.v})"><span class="emoji">${o.e}</span><span>${o.t}<small>${o.s}</small></span><span class="vote-arrow">${p.hype === o.v ? '✓' : '›'}</span></button>`).join('')}</div>
      <div class="rule"></div>
      <div class="hype-step"><span class="eyebrow">WATCH INTENT · 2 OF 2</span><span class="hype-status">${typeof p.wait === 'boolean' ? '✓ Saved' : ''}</span></div>
      <h2>Will you watch it?</h2><p class="hype-micro">This measures how many viewers plan to watch.</p>
      <div class="two" style="margin-top:10px">
        <button class="choice wait-choice ${p.wait === true ? 'selected' : ''}" aria-pressed="${p.wait === true}" onclick="setPre('wait',true)">🙌 I'm waiting!<small>${p.wait === true ? '✓ Selected' : 'Count me in'}</small></button>
        <button class="choice wait-choice ${p.wait === false ? 'selected' : ''}" aria-pressed="${p.wait === false}" onclick="setPre('wait',false)">🤷 Not interested<small>${p.wait === false ? '✓ Selected' : 'Not on my list'}</small></button>
      </div>
      <p class="hype-status" style="margin-top:10px">${Number.isFinite(p.hype) && typeof p.wait === 'boolean' ? '✓ Both votes saved · You can change them anytime.' : 'Your selections save automatically.'}</p>
    </div>
    <div class="panel"><h3>🔒 Audience verdict locked</h3><p>After release, movie reviews will use the original animated Emotion Meter. Hype and waiting votes will never inflate the review score.</p></div>
    <p class="notice">Open catalogue data (${esc(f.source || 'Open Catalog')}). Votes are synced to your account when signed in, or stored locally on this device.</p>`;
}

function renderRankings() {
  const topList = [...films].sort((a, b) => (stats(b).score - stats(a).score) || (stats(b).n - stats(a).n) || (Number(Boolean(b.posterUrl)) - Number(Boolean(a.posterUrl)))).slice(0, 20);
  const gapList = [...films].sort((a, b) => (Math.abs(stats(b).gap) - Math.abs(stats(a).gap)) || (Number(Boolean(b.posterUrl)) - Number(Boolean(a.posterUrl)))).slice(0, 20);
  $('app').innerHTML = `<div class="eyebrow">Audience charts</div><h1 style="margin:9px 0 10px">The reality chart</h1><p>Live audience rankings from CineFaisla community reviews.</p>
    <div class="panel"><h2>Top satisfaction</h2>${topList.map((f, i) => { const s = stats(f); return `<div class="ranking"><span class="rank">${String(i + 1).padStart(2, '0')}</span><div class="poster" style="width:44px;height:55px;border-radius:8px;flex-shrink:0">${posterMedia(f)}</div><button onclick="openFilm('${f.id}')"><h3>${esc(f.name)}</h3><p class="small">${esc(f.genre)} · ${s.n} reviews</p><span class="signature-verdict">${s.n ? crVerdict(s.score) : 'Awaiting Public Verdict'}</span></button><b>${s.n ? s.score + '/100' : '—'}</b></div>`; }).join('')}</div>
    <div class="panel"><h2>Biggest expectation gap</h2>${gapList.map(f => `<div class="ranking"><div class="poster" style="width:44px;height:55px;border-radius:8px;flex-shrink:0">${posterMedia(f)}</div><button onclick="openFilm('${f.id}')"><h3>${esc(f.name)}</h3><p class="small">${esc(f.genre)}</p></button><b>${stats(f).gap > 0 ? '+' : ''}${stats(f).gap} pts</b></div>`).join('')}</div>`;
}

function renderHistory() {
  const list = films.filter(f => Object.keys(own(f.id)).length);
  const upList = coming.filter(f => Object.keys(preVotes[f.id] || {}).length);
  $('app').innerHTML = `<div class="eyebrow">Your movie journey</div><h1 style="margin:8px 0 16px">My votes</h1>
    ${list.length ? list.map(f => {
      const v = own(f.id);
      return `<div class="panel"><h2>${esc(f.name)}</h2><p>${v.before !== undefined ? 'Prediction: ' + v.before + '/100' : 'No prediction'} · ${v.after ? 'Review: ' + v.after.score + '/100 · ' + crVerdict(v.after.score) : 'Review pending'}</p><button style="margin-top:12px" class="btn ghost" onclick="${v.after ? `openFilm('${f.id}')` : `startVote('${f.id}','after')`}">${v.after ? 'See verdict' : 'I’ve watched it'}</button></div>`;
    }).join('') : `<div class="panel empty"><h2>No released votes yet</h2><p>Make a prediction or rate a title you watched.</p><button class="btn" style="margin-top:14px" onclick="go('home')">Discover movies</button></div>`}
    ${upList.length ? `<div class="panel"><h2>My upcoming votes</h2>${upList.map(f => `<div class="ranking"><button onclick="openUpcoming('${f.id}')"><h3>${esc(f.name)}</h3><p class="small">Hype: ${preVotes[f.id].hype ?? 'Not voted'} · ${preVotes[f.id].wait === true ? 'Waiting' : preVotes[f.id].wait === false ? 'Not interested' : 'No watch-intent vote'}</p></button></div>`).join('')}</div>` : ''}
    <details class="panel"><summary>Account &amp; Data Settings</summary><p style="margin:10px 0">Clear local votes stored on this device, or permanently delete your CineFaisla account and all cloud data.</p><div class="two"><button class="btn ghost" onclick="if(confirm('Clear your local votes?')){votes={};preVotes={};save();writeStore('cfUpcomingV17',{});render()}">Reset local votes</button>${typeof sbUser !== 'undefined' && sbUser ? `<button class="btn ghost" style="border-color:#f08b8e;color:#f08b8e" onclick="if(confirm('Permanently delete your CineFaisla account and all ratings, comments, and watchlists? This cannot be undone.')){sbDeleteAccount().then(ok=>{if(ok)render()})}">Delete my account</button>` : `<button class="btn ghost" onclick="sbSignInGoogle()">Sign in to manage cloud account</button>`}</div></details>`;
}

function renderPrivacy() {
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="eyebrow">LEGAL &amp; TRANSPARENCY</div><h1>Privacy Policy</h1>
    <div class="panel"><p>CineFaisla respects your privacy. You may browse all titles, ratings, and discussions without signing in.</p>
      <h3 style="margin:14px 0 6px">1. Information We Collect</h3>
      <p>When you choose to sign in with Google OAuth, we store your display name, avatar URL, and unique user ID in Supabase PostgreSQL solely to sync your ratings, hype votes, watchlists, and comments across devices.</p>
      <h3 style="margin:14px 0 6px">2. Local Storage</h3>
      <p>If you vote anonymously without signing in, preferences and local votes are stored only in your browser's localStorage.</p>
      <h3 style="margin:14px 0 6px">3. Account &amp; Data Deletion</h3>
      <p>You can permanently delete your account and all associated cloud data (ratings, hype votes, watchlists, comments) at any time from <b>My votes → Account &amp; Data Settings → Delete my account</b>.</p>
    </div>`;
}

function renderTerms() {
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="eyebrow">LEGAL &amp; GUIDELINES</div><h1>Terms of Use</h1>
    <div class="panel"><p>By using CineFaisla, you agree to submit honest personal opinions and respect community standards.</p>
      <h3 style="margin:14px 0 6px">1. Fair Voting &amp; Anti-Spam</h3>
      <p>One rating is permitted per account per title. Automated bot voting, review brigading, spam links, or abusive comments are prohibited and subject to rate limiting and moderation.</p>
      <h3 style="margin:14px 0 6px">2. Open Data &amp; Copyright Attribution</h3>
      <p>Catalogue metadata, schedules, and permitted images are sourced from <b>TVMaze API (CC BY-SA 4.0)</b>, <b>Wikidata (CC0 1.0)</b>, and <b>Wikipedia (CC BY-SA 4.0)</b>. Original SVG artwork, Emotion Meter, and procedural cartoon audio are © CineFaisla.</p>
    </div>`;
}

function renderContact() {
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="eyebrow">GET IN TOUCH</div><h1>Contact Us</h1>
    <div class="panel"><p>Have feedback, a copyright attribution inquiry, or a missing title suggestion?</p>
      <p style="margin:12px 0"><b>Email:</b> <a href="mailto:beyonddsochh@gmail.com" style="color:var(--gold)">beyonddsochh@gmail.com</a></p>
      <button class="btn ghost" onclick="requestTitle()">＋ Suggest a missing title</button>
    </div>`;
}

function downloadReminder(id) {
  const f = upcomingItem(id);
  if (!f) return;
  const d = f.date.replace(/-/g, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CineFaisla//Release Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${f.id}@cinefaisla.pages.dev`,
    `DTSTART;VALUE=DATE:${d}`,
    `SUMMARY:${f.name} Release Day — CineFaisla`,
    `DESCRIPTION:${f.genre} (${f.format}). Return to CineFaisla to unlock the Emotion Meter verdict!`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = `${f.id}-release-reminder.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
  toast('Calendar reminder downloaded');
}

function cfWatch(id, btn) {
  if (cfSaved.includes(id)) cfSaved = cfSaved.filter(v => v !== id);
  else cfSaved.push(id);
  writeStore('cfLockedWatchlist', cfSaved);
  if (typeof sbSyncWatchlist === 'function') sbSyncWatchlist(id, cfSaved.includes(id));
  if (btn) {
    btn.textContent = cfSaved.includes(id) ? '✓ Saved to watchlist' : '＋ Add to watchlist';
    btn.setAttribute('aria-pressed', String(cfSaved.includes(id)));
  }
  toast(cfSaved.includes(id) ? 'Added to watchlist' : 'Removed from watchlist');
}

function cfCompare(id) {
  if (id && movie(id)) {
    cfA = id;
    if (cfA === cfB) cfB = films.find(f => f.id !== id).id;
  }
  go('faceoff');
}

function cfSelect(side, id) {
  if (side === 'a') { if (id === cfB) cfB = cfA; cfA = id; }
  else { if (id === cfA) cfA = cfB; cfB = id; }
  render();
}

function renderFaceoff() {
  const a = movie(cfA), b = movie(cfB), sa = stats(a), sb = stats(b);
  const rows = [
    ['Public verdict', sa.score, sb.score, '/100', false],
    ['Hype gap', sa.gap, sb.gap, ' pts', false],
    ['Theatre recommendation', percent(sa.rec[0], sa.n), percent(sb.rec[0], sb.n), '%', false],
    ['Regret watching', percent(...sa.reg), percent(...sb.reg), '%', true],
    ['Family comfort', percent(...sa.family), percent(...sb.family), '%', false],
    ['Non-fan satisfaction', sa.non, sb.non, '/100', false]
  ];
  const select = (f, side) => `<div>
    <select class="cf-compare-select" aria-label="Movie ${side === 'a' ? 'one' : 'two'}" onchange="cfSelect('${side}',this.value)">${films.map(m => `<option value="${m.id}" ${m.id === f.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
    <button class="movie" style="width:100%;margin-top:8px" onclick="openFilm('${f.id}')">${poster(f)}<div class="movie-info"><b>${esc(f.name)}</b><span class="signature-verdict">${crVerdict(stats(f).score)}</span></div></button>
  </div>`;

  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="eyebrow">HEAD TO HEAD · आमने सामने</div><h1>Movie face-off</h1><p>Choose two titles and compare the same audience measurements.</p>
    <div class="cf-compare-grid">${select(a, 'a')}${select(b, 'b')}</div>
    <div class="panel">${rows.map(([n, x, y, u, low]) => `<div class="cf-comparison"><p>${n}</p><div class="cf-comparison-values"><div class="${x !== y && (low ? x < y : x > y) ? 'better' : ''}"><b>${x}${u}</b></div><div class="${x !== y && (low ? y < x : y > x) ? 'better' : ''}"><b>${y}${u}</b></div></div></div>`).join('')}</div>
    <p class="notice">Fictional demo votes. Lower regret is better. Public verdicts use the original audience scoring, not a new formula.</p>`;
}

function renderWatchlist() {
  const m = films.filter(f => cfSaved.includes(f.id)), u = coming.filter(f => cfSaved.includes(f.id));
  $('app').innerHTML = `<button class="back" onclick="go('home')">← Discover</button>
    <div class="eyebrow">YOUR CINEMA LIST</div><h1>My watchlist</h1>
    ${m.length || u.length ? '' : '<div class="panel"><p>No saved titles yet. Open any movie, anime, K-drama or series and tap Add to watchlist.</p></div>'}
    ${m.length ? section('Released titles', 'Saved', m, releaseCard, true) : ''}
    ${u.length ? section('Coming soon', 'Saved', u, upCard, true) : ''}`;
}

// ==========================================================================
// VOTING SHEET & TITLE REQUEST MODAL
// ==========================================================================
function openSheet() {
  $('sheetback').classList.add('show');
  document.body.style.overflow = 'hidden';
  renderSheet();
  $('sheet').querySelector('button')?.focus();
}
function closeSheet() {
  $('sheetback').classList.remove('show');
  document.body.style.overflow = '';
  draft = null;
}

function startVote(id, type) {
  const v = own(id);
  if (type === 'before' && (v.before !== undefined || v.after)) {
    openFilm(id);
    toast(v.after ? 'Prediction must be before watching' : 'Prediction already locked');
    return;
  }
  if (type === 'after' && v.after) {
    openFilm(id);
    toast('You already reviewed this movie');
    return;
  }
  draft = { id, type, step: 0 };
  openSheet();
}

function quickRate(id) {
  openFilm(id);
  startVote(id, 'after');
}

function quickHype(id) {
  openUpcoming(id);
  $('hype-vote')?.scrollIntoView({ block: 'start' });
}

function editDetails(id) {
  const a = own(id).after;
  if (!a) return;
  draft = { id, type: 'details', step: 2, ...Object.fromEntries(detailKeys.filter(k => a[k] !== undefined).map(k => [k, a[k]])) };
  openSheet();
}

function choose(val) {
  if (!draft) return;
  if (draft.type === 'before') {
    votes[draft.id] = { ...own(draft.id), before: val };
    save();
    if (typeof sbSyncVote === 'function') sbSyncVote(draft.id);
    const id = draft.id;
    closeSheet();
    openFilm(id);
    toast('Prediction locked! Return after watching.');
    return;
  }
  if (draft.step === 0) { draft.score = val; draft.step = 1; renderSheet(); }
  else if (draft.step === 1) {
    draft.rec = val;
    const id = draft.id;
    votes[id] = { ...own(id), after: { score: draft.score, rec: val } };
    save();
    if (typeof sbSyncVote === 'function') sbSyncVote(id);
    draft.step = 2;
    draft.type = 'details';
    stopPremiere();
    render();
    renderSheet();
    toast('Quick review saved!');
  }
}

function selectOpt(key, val) {
  if (draft[key] === val) delete draft[key]; else draft[key] = val;
  renderSheet();
}

function saveDetails() {
  const id = draft.id, a = own(id).after;
  if (!a) return;
  for (const k of detailKeys) {
    if (draft[k] !== undefined) a[k] = draft[k]; else delete a[k];
  }
  save();
  if (typeof sbSyncVote === 'function') sbSyncVote(id);
  closeSheet();
  openFilm(id);
  toast('Details saved');
}

function optionBtn(k, v, t) {
  return `<button class="opt ${draft[k] === v ? 'selected' : ''}" aria-pressed="${draft[k] === v}" onclick='selectOpt(${JSON.stringify(k)},${JSON.stringify(v)})'>${esc(t)}</button>`;
}

function renderSheet() {
  const d = draft, f = movie(d.id), s = $('sheet');
  const header = `<div class="row"><div class="eyebrow">${esc(f.name)} · ${d.type === 'before' ? 'Prediction' : d.step === 2 ? 'Optional details' : `Quick vote ${d.step + 1}/2`}</div><button class="close" aria-label="Close" onclick="closeSheet()">×</button></div>`;
  if (d.step === 2) {
    s.innerHTML = header + `<div class="progress"><i style="width:100%"></i></div><h2 id="question">🎉 Your vote is in!</h2><p>That's it! Want to spill a little more? These reactions are totally optional.</p><button class="btn wide" style="margin-top:14px" onclick="saveDetails()">🎬 See the public verdict</button><div class="fun-head"><span>THE MOVIE AFTERPARTY</span><small>${funCriteria.filter(c => d[c.key] !== undefined).length}/${funCriteria.length} reactions</small></div>${funCriteria.map(c => `<div class="optiongroup fun-question"><h3>${c.title}</h3><div class="fun-options">${c.choices.map((label, i) => optionBtn(c.key, i, label)).join('')}</div></div>`).join('')}<details class="fun-extra" ${d.extraOpen ? 'open' : ''} ontoggle="if(draft)draft.extraOpen=this.open"><summary>More about your watch · optional</summary><div class="optiongroup"><h3>⭐ Fan of the lead actor?</h3><div class="two">${optionBtn('fan', 'fan', '❤️ Pakka fan')}${optionBtn('fan', 'neutral', '🎬 Here for the movie')}</div></div><div class="optiongroup"><h3>Which language?</h3><div class="chips">${f.langs.map(l => optionBtn('language', l[0], l[0])).join('')}</div></div><div class="optiongroup"><h3>💸 Regret watching?</h3><div class="two">${optionBtn('regret', true, '😭 Paise gaye')}${optionBtn('regret', false, '😎 No regrets')}</div></div><div class="optiongroup"><h3>👪 Comfortable family watch?</h3><div class="two">${optionBtn('family', true, '👨‍👩‍👧 Family friendly')}${optionBtn('family', false, '🙈 Not with family')}</div></div></details><button class="btn wide" onclick="saveDetails()">✨ Save my extra reactions</button><button class="btn ghost wide" style="margin-top:8px" onclick="let id=draft.id;closeSheet();openFilm(id)">Skip · See my verdict</button>`;
    return;
  }
  const opts = d.type === 'before' ? expectations : d.step === 0 ? reactions : recommendations;
  s.innerHTML = header + `<div class="progress"><i style="width:${d.type === 'before' ? 100 : d.step === 0 ? 50 : 100}%"></i></div><h2 id="question">${d.type === 'before' ? 'How excited are you?' : d.step === 0 ? 'Movie kaisi lagi?' : 'Would you recommend it?'}</h2><p>${d.type === 'before' ? 'Lock your expectation before watching.' : d.step === 0 ? 'Tap the reaction that matches your experience.' : 'One last tap to tell others where to watch.'}</p>${d.type === 'after' && d.step === 1 ? `<div class="vote-context">Your reaction: ${crVerdict(d.score)}</div>` : ''}<div class="options">${opts.map(o => `<button class="choice fun-choice vote-reaction" style="--reaction:${d.type === 'after' && d.step === 1 ? ['#82dcb5', '#e9b967', '#e78691'][o.v] : o.v >= 85 ? '#82dcb5' : o.v >= 65 ? '#9fd498' : o.v >= 45 ? '#e9b967' : o.v >= 25 ? '#e5a06c' : '#e78691'}" onclick="choose(${o.v})"><span class="emoji">${o.e}</span><span class="vote-copy">${o.t}<small>${o.s}</small></span><span class="vote-arrow" aria-hidden="true">›</span></button>`).join('')}</div>${d.type === 'after' && d.step === 1 ? '<button class="back" onclick="draft.step=0;renderSheet()">← Change reaction</button>' : ''}`;
}

async function shareVote(id) {
  const f = movie(id), v = own(id), a = v.after;
  if (!a) return;
  const msg = `🎬 ${f.name} — My CineFaisla verdict\n${crVerdict(a.score)} · ${a.score}/100 · ${recommendations[a.rec].t}${v.before !== undefined ? '\nHype vs reality: ' + (a.score - v.before) + ' pts' : ''}\nBeyond the hype. (Demo)`;
  try {
    if (navigator.share) { await navigator.share({ title: 'My CineFaisla verdict', text: msg }); return; }
    if (navigator.clipboard) { await navigator.clipboard.writeText(msg); toast('Verdict copied'); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const t = document.createElement('textarea'); t.value = msg; document.body.appendChild(t); t.select();
  try { if (document.execCommand('copy')) toast('Verdict copied'); else prompt('Copy your verdict:', msg); } catch { prompt('Copy your verdict:', msg); }
  t.remove();
}

function requestTitle() {
  $('cf-request-dialog')?.remove();
  const d = document.createElement('dialog');
  d.id = 'cf-request-dialog';
  d.className = 'cf-request-dialog';
  d.innerHTML = `<div class="row"><h2>Missing a title?</h2><button type="button" class="cf-close" aria-label="Close">×</button></div>
    <p class="small">Suggest a movie, anime or series for the catalogue. This demo saves requests locally for future admin review.</p>
    <form><label for="cf-title-name">Title</label><input id="cf-title-name" name="title" required maxlength="150" value="${esc(query)}" placeholder="Movie or series name"><label for="cf-title-kind">Category</label><select id="cf-title-kind" name="kind">${groups.filter(x => x !== 'All').map(x => `<option>${x}</option>`).join('')}<option>Other regional / international</option></select><label for="cf-title-year">Release year (optional)</label><input id="cf-title-year" name="year" type="number" min="1880" max="2100" placeholder="2026"><button class="btn" type="submit">Submit title request</button></form>
    <p class="small" role="status" id="cf-request-status"></p><div id="cf-request-list"></div>`;
  document.body.append(d);
  const draw = () => {
    d.querySelector('#cf-request-list').innerHTML = cfRequests.length ? `<h3>My local requests</h3><ul class="cf-request-list">${cfRequests.map(r => `<li>${esc(r.title)} · ${esc(r.kind)} · ${esc(r.year || 'Year unknown')} · Pending (demo)</li>`).join('')}</ul>` : '';
  };
  draw();
  d.querySelector('.cf-close').onclick = () => d.close();
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), title = String(f.get('title')).trim(), kind = String(f.get('kind')), year = String(f.get('year'));
    if (!title) return;
    if (cfRequests.some(r => r.title.toLowerCase() === title.toLowerCase() && r.year === year)) {
      d.querySelector('#cf-request-status').textContent = 'Already requested.';
      return;
    }
    cfRequests.push({ title, kind, year });
    const persisted = writeStore('cfTitleRequests', cfRequests);
    e.currentTarget.reset();
    d.querySelector('#cf-request-status').textContent = persisted ? '✓ Request saved on this device.' : '✓ Request saved for this session.';
    draw();
  };
  d.showModal();
}

// ==========================================================================
// LOCALIZATION & RESPONSIVE LAYOUT ADAPTER
// ==========================================================================
const hiTexts = {
  'Trending now': 'अभी चर्चित', 'Most awaited': 'सबसे प्रतीक्षित', 'Coming soon': 'जल्द आ रही हैं',
  'Latest releases': 'नई रिलीज़', 'Top rated': 'सबसे पसंदीदा', 'OTT releases': 'OTT रिलीज़',
  'In theatres': 'सिनेमाघरों में', 'Most hyped': 'सबसे ज़्यादा चर्चा', 'My watchlist': 'मेरी वॉचलिस्ट',
  'Movie face-off': 'फ़िल्मों की तुलना', 'Add to watchlist': 'वॉचलिस्ट में जोड़ें', 'Saved to watchlist': 'वॉचलिस्ट में सेव',
  'Compare film': 'फ़िल्म की तुलना', 'Discover': 'फ़िल्में खोजें', 'Beyond the verdict': 'फ़ैसले से आगे',
  'Hype check': 'उत्साह की जाँच', 'Public split': 'जनता की राय', 'Ticket worth': 'टिकट की कीमत',
  'Janta ki baat · Comments': 'जनता की बात · टिप्पणियाँ', 'Watched it? Rate it!': 'देख ली? अपनी राय दें!',
  'Rate movie': 'रेटिंग दें', 'Share verdict': 'फ़ैसला शेयर करें', 'Extra reactions': 'और प्रतिक्रियाएँ',
  'Hype vs reality': 'उत्साह बनाम हकीकत', 'Paisa vasool?': 'पैसा वसूल?', 'Fan vs non-fan': 'फ़ैन बनाम गैर-फ़ैन',
  'More audience insights': 'जनता की और राय', 'All': 'सभी', 'Bollywood': 'बॉलीवुड', 'Hollywood': 'हॉलीवुड',
  'South Indian': 'दक्षिण भारतीय', 'Anime': 'एनीमे', 'Korean': 'कोरियाई', 'Web Series': 'वेब सीरीज़'
};

function localize(root) {
  if (!hi || !root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    if (n.parentElement?.closest('#premiere,.signature-verdict,svg,script,style,.cf-comment-list,.cf18-preview,canvas')) continue;
    const v = n.nodeValue.trim();
    if (!v) continue;
    for (const [a, b] of Object.entries(hiTexts)) {
      if (v === a || v === a + ' →' || v === a + ' ›' || v === '♡ ' + a || v === '⇄ ' + a || v === '＋ ' + a || v === '✓ ' + a || v === '← ' + a || (/^[🔥🚀📅🎬🏆📺🎟️]+\s/.test(v) && v.endsWith(a))) {
        n.nodeValue = n.nodeValue.replace(a, b);
        break;
      }
    }
  }
}

const desktopMQ = matchMedia('(min-width:1000px)');
function layoutDesktop() {
  const app = $('app'), nav = document.querySelector('nav.bottom'), top = document.querySelector('header .top');
  if (nav && top) {
    if (desktopMQ.matches) { if (nav.parentNode !== top) top.append(nav); }
    else if (nav.parentNode !== document.body) { document.body.insertBefore(nav, $('sheetback')); }
  }
  if (!desktopMQ.matches || !app) return;

  const groupWrap = (before, cls) => {
    const wrap = document.createElement('div');
    wrap.className = cls;
    before.before(wrap);
    return wrap;
  };
  const colsWrap = (before, cls) => {
    const wrap = groupWrap(before, cls), a = document.createElement('div'), b = document.createElement('div');
    a.className = 'cf-layout-primary'; b.className = 'cf-layout-side';
    wrap.append(a, b);
    return [a, b];
  };

  if (window._cfAutoSlideTimer) { clearInterval(window._cfAutoSlideTimer); window._cfAutoSlideTimer = null; }
  if (window._cfHeroSlideTimer) { clearInterval(window._cfHeroSlideTimer); window._cfHeroSlideTimer = null; }
  if (page === 'home') {
    const host = app.querySelector('#cf-home-body') || app;
    const hero = host.querySelector(':scope > .hero'), poll = host.querySelector(':scope > .cf18-poll');
    if (hero && poll) { const w = groupWrap(hero, 'cf-layout-home-feature'); w.append(hero, poll); }
    if (hero && (window._cfHeroSlides?.length || 0) > 1 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      let heroPaused = false;
      window._cfHeroSlideIdx = 0;
      hero.addEventListener('mouseenter', () => { heroPaused = true; });
      hero.addEventListener('mouseleave', () => { heroPaused = false; });
      hero.addEventListener('focusin', () => { heroPaused = true; });
      hero.addEventListener('focusout', () => { heroPaused = false; });
      window._cfHeroSlideTimer = setInterval(() => {
        if (heroPaused || document.hidden || !hero.isConnected) return;
        window._cfSetHeroSlide?.((window._cfHeroSlideIdx || 0) + 1);
      }, 4500);
    }
    const firstRow = host.querySelector('.discovery-row');
    if (firstRow && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      let paused = false;
      const pause = () => { paused = true; };
      const resume = () => { paused = false; };
      firstRow.addEventListener('mouseenter', pause);
      firstRow.addEventListener('mouseleave', resume);
      firstRow.addEventListener('focusin', pause);
      firstRow.addEventListener('focusout', resume);
      firstRow.addEventListener('touchstart', pause, { passive: true });
      firstRow.addEventListener('touchend', () => setTimeout(resume, 2500), { passive: true });
      window._cfAutoSlideTimer = setInterval(() => {
        if (paused || document.hidden || !firstRow.isConnected) return;
        const maxScroll = firstRow.scrollWidth - firstRow.clientWidth;
        if (maxScroll <= 8) return;
        if (firstRow.scrollLeft >= maxScroll - 8) firstRow.scrollTo({ left: 0, behavior: 'smooth' });
        else firstRow.scrollBy({ left: Math.max(220, Math.round(firstRow.clientWidth * 0.35)), behavior: 'smooth' });
      }, 3200);
    }
  } else if (page === 'film') {
    const meter = app.querySelector(':scope > .premiere'), peek = app.querySelector(':scope > .cf-peek-section');
    if (!meter) return;
    const [left, right] = colsWrap(peek || meter, 'cf-layout-review');
    for (const e of [...app.children]) {
      if (e === meter || e.matches('.cf18-confidence,.cf18-share-tools')) left.append(e);
      else if (e.matches('.vote-entry,.cf-peek-section,.cf-comments-launch,.cf-tools,.panel')) right.append(e);
    }
  } else if (page === 'upcoming') {
    const hype = app.querySelector(':scope > .hype-feature'), vote = app.querySelector(':scope > .hype-voting');
    if (!hype || !vote) return;
    const tools = app.querySelector(':scope > .cf-tools'), panels = [...app.querySelectorAll(':scope > .panel')];
    const [left, right] = colsWrap(tools || hype, 'cf-layout-upcoming');
    left.append(hype); if (tools) left.append(tools);
    for (const p of panels) if (p !== hype && p !== vote) left.append(p);
    right.append(vote);
  } else if (page === 'trending') {
    const panels = [...app.querySelectorAll(':scope > .panel')];
    if (panels.length > 1) {
      const [left, right] = colsWrap(panels[0], 'cf-layout-rankings');
      panels.forEach((p, i) => (i % 2 ? right : left).append(p));
    }
  }
}

function renderAuthSlot() {
  const slot = $('cf-auth-slot');
  if (!slot) return;
  if (typeof sbUser !== 'undefined' && sbUser) {
    const name = (typeof sbProfile !== 'undefined' && sbProfile?.display_name) || sbUser.user_metadata?.full_name || 'Viewer';
    const avatar = (typeof sbProfile !== 'undefined' && sbProfile?.avatar_url) || sbUser.user_metadata?.avatar_url || '';
    slot.innerHTML = `<button class="cf-auth-btn" type="button" onclick="sbSignOut()" title="Sign out (${esc(name)})">${avatar ? `<img class="cf-auth-avatar" src="${esc(avatar)}" alt="">` : ''}<span>${esc(name.split(' ')[0])} · Sign out</span></button>`;
  } else {
    slot.innerHTML = `<button class="cf-auth-btn" type="button" onclick="sbSignInGoogle()"><span>G</span><span>Sign in</span></button>`;
  }
}

function render() {
  document.querySelector('.cf18-sticky')?.remove();
  renderAuthSlot();
  const app = $('app');
  app.classList.toggle('cf18-home', page === 'home');
  app.classList.toggle('cf18-film', page === 'film');

  document.querySelectorAll('.bottom button').forEach(b => {
    b.classList.toggle('active', b.id === 'nav-' + (page === 'film' || page === 'upcoming' || page === 'watchlist' || page === 'faceoff' ? 'home' : page));
  });

  const langBtn = $('cf18-lang-btn');
  if (langBtn) {
    langBtn.textContent = hi ? 'EN / हिन्दी' : 'हिन्दी / EN';
    langBtn.setAttribute('aria-label', hi ? 'Switch interface labels to English' : 'Switch interface labels to Hindi');
  }
  document.documentElement.lang = hi ? 'hi' : 'en';

  if (page === 'home') renderHome();
  else if (page === 'film') renderFilm();
  else if (page === 'upcoming') renderUpcoming();
  else if (page === 'trending') renderRankings();
  else if (page === 'history') renderHistory();
  else if (page === 'watchlist') renderWatchlist();
  else if (page === 'faceoff') renderFaceoff();
  else if (page === 'privacy') renderPrivacy();
  else if (page === 'terms') renderTerms();
  else if (page === 'contact') renderContact();

  const footer = document.createElement('footer');
  footer.className = 'cf-footer';
  footer.innerHTML = `<div class="cf-footer-links"><button type="button" onclick="go('privacy')">Privacy Policy</button><button type="button" onclick="go('terms')">Terms of Use</button><button type="button" onclick="go('contact')">Contact Us</button></div><p class="small">Data attribution: TVMaze (CC BY-SA 4.0) · Wikidata (CC0 1.0) · Wikipedia (CC BY-SA 4.0). This product uses the TMDB API but is not endorsed or certified by TMDB. Original Emotion Meter &amp; Audio © CineFaisla.</p>`;
  app.append(footer);

  localize(app);
  layoutDesktop();
  updateSEO();
}

// Global keyboard shortcuts & init
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && draft) closeSheet();
  if (e.key === '/' && page === 'home' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    $('findtitle')?.focus();
  }
});

desktopMQ.addEventListener('change', () => render());

$('cf18-lang-btn').onclick = () => {
  hi = !hi;
  writeStore('cf18Hindi', hi);
  render();
};

async function initApp() {
  try {
    const res = await fetch('/catalog.json', { cache: 'no-store' });
    if (res.ok) {
      const raw = await res.json();
      hydrateCatalog(raw);
    }
  } catch (e) {
    console.error('Catalog load error:', e);
  }
  if (typeof sbLoadPublicAggregates === 'function') await sbLoadPublicAggregates();
  if (typeof sbLoadUserState === 'function') await sbLoadUserState();
  const sb = typeof initSupabaseClient === 'function' ? initSupabaseClient() : null;
  if (sb) {
    sb.auth.onAuthStateChange(async (_evt, session) => {
      const prev = sbUser?.id;
      sbUser = session?.user || null;
      if (sbUser && sbUser.id !== prev) {
        await sbLoadUserState();
        render();
      }
    });
  }
  selected = films[0]?.id || '';
  upId = coming[0]?.id || '';
  cfA = films[0]?.id || '';
  cfB = films[1]?.id || films[0]?.id || '';
  parseRoute();
  render();
  if (page === 'film' && movie(selected) && stats(movie(selected)).n > 0) {
    runPremiere(stats(movie(selected)).score);
  }
}

initApp();
