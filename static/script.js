/* =============================================
   FootPredict - Frontend Logic v3
   Date navigation bar + Infinite scroll
   ============================================= */

// ─── Stan globalny ───
let allMatches = [];
let activeFilter = 'all';
let searchQuery = '';
let activeDateFilter = null;  // aktywna data w nawigacji
let searchDebounceTimer = null;

// Infinite scroll
const PAGE_SIZE = 10;
let currentPage = 0;
let pendingItems = [];   // spłaszczona lista elementów do wyrenderowania
let scrollObserver = null;

// ─── Start ───
document.addEventListener('DOMContentLoaded', () => {
  loadMatches();
  setInterval(loadMatches, 15 * 60 * 1000);
});

// ─── Pobieranie danych ───
async function loadMatches(isManual = false) {
  const btn = document.getElementById('refresh-btn');
  if (btn) btn.classList.add('spinning');
  if (!isManual) showLoading();

  try {
    const res = await fetch('/api/matches');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    allMatches = await res.json();

    // Przy pierwszym załadowaniu: wybierz domyślną datę (dziś lub pierwsza z meczami)
    if (!activeDateFilter) {
      const todayStr = getTodayStr();
      const dates = getUniqueDates(allMatches);
      activeDateFilter = dates.includes(todayStr)
        ? todayStr
        : (dates.find(d => dateStrToISO(d) >= dateStrToISO(todayStr)) || dates[0]);
    }

    buildDateNav(allMatches);
    buildFilters(allMatches);
    renderMatches(getFilteredMatches());
    updateStatsStrip(allMatches);
    updateLastRefresh();

  } catch (err) {
    console.error('[FootPredict] Błąd pobierania:', err);
    showError('Nie udało się pobrać danych z serwera.<br>Upewnij się, że backend działa (start.bat).');
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

// ─── Pomocnicze: unikalne posortowane daty ───
function getUniqueDates(matches) {
  return [...new Set(matches.map(m => m.date).filter(Boolean))]
    .sort((a, b) => dateStrToISO(a).localeCompare(dateStrToISO(b)));
}

// ═══════════════════════════════════════════════
// PASEK NAWIGACJI DAT
// ═══════════════════════════════════════════════

function buildDateNav(matches) {
  const nav = document.getElementById('date-nav');
  if (!nav) return;

  const dates = getUniqueDates(matches);
  const todayStr = getTodayStr();
  const MONTHS = ['Sty','Lut','Mar','Kwi','Maj','Cze','Lip','Sie','Wrz','Paź','Lis','Gru'];
  const DAYS   = ['Nd','Pn','Wt','Śr','Cz','Pt','Sb'];

  let html = '';
  dates.forEach(date => {
    const isToday  = date === todayStr;
    const isActive = date === activeDateFilter;
    const isPast   = dateStrToISO(date) < dateStrToISO(todayStr);
    const count    = matches.filter(m => m.date === date).length;

    const [dd, mm, yyyy] = date.split('.');
    const monthName = MONTHS[parseInt(mm) - 1];
    const dayObj    = new Date(parseInt(yyyy), parseInt(mm) - 1, parseInt(dd));
    const dayName   = isToday ? 'Dziś' : DAYS[dayObj.getDay()];

    html += `
      <button class="date-btn${isActive ? ' active' : ''}${isToday ? ' today' : ''}${isPast ? ' past' : ''}"
              onclick="selectDate('${date}')" data-date="${date}">
        <span class="date-day-name">${dayName}</span>
        <span class="date-num">${dd}</span>
        <span class="date-month">${monthName}</span>
        <span class="date-count">${count}</span>
      </button>`;
  });

  nav.innerHTML = html;

  // Przewiń aktywną datę do centrum
  requestAnimationFrame(() => {
    const activeBtn = nav.querySelector('.date-btn.active');
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  });
}

function selectDate(date) {
  activeDateFilter = date;
  // Zresetuj filtr ligi i paginację
  currentPage = 0;
  buildDateNav(allMatches);
  buildFilters(allMatches);
  renderMatches(getFilteredMatches());
  // Scroll do góry treści
  document.getElementById('content')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ═══════════════════════════════════════════════
// FILTRY LIGOWE
// ═══════════════════════════════════════════════

function buildFilters(matches) {
  // Liczniki tylko dla aktywnej daty (lub wszystkich jeśli search aktywny)
  const base = (searchQuery.length >= 2)
    ? matches
    : matches.filter(m => !activeDateFilter || m.date === activeDateFilter);

  const competitions = {};
  base.forEach(m => {
    const code = m.competition_code || 'OTHER';
    if (!competitions[code]) competitions[code] = { name: m.competition, code, count: 0 };
    competitions[code].count++;
  });

  const wrap = document.getElementById('filters');
  if (!wrap) return;

  const sorted = Object.values(competitions).sort((a, b) => b.count - a.count);
  let html = `
    <button class="filter-btn ${activeFilter === 'all' ? 'active' : ''}"
            onclick="filterBy('all')" id="filter-all">
      Wszystkie <span class="filter-count">${base.length}</span>
    </button>`;

  sorted.forEach(c => {
    html += `
      <button class="filter-btn ${activeFilter === c.code ? 'active' : ''}"
              onclick="filterBy('${c.code}')" id="filter-${c.code}">
        ${c.name} <span class="filter-count">${c.count}</span>
      </button>`;
  });

  wrap.innerHTML = html;
}

function filterBy(code) {
  activeFilter = code;
  currentPage = 0;
  buildFilters(allMatches);
  renderMatches(getFilteredMatches());
}

// ═══════════════════════════════════════════════
// WYSZUKIWANIE
// ═══════════════════════════════════════════════

function onSearchInput(value) {
  searchQuery = value.trim();
  const clearBtn = document.getElementById('search-clear');
  if (clearBtn) clearBtn.classList.toggle('visible', searchQuery.length > 0);

  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    currentPage = 0;
    buildFilters(allMatches);
    renderMatches(getFilteredMatches());
  }, 220);
}

function clearSearch() {
  searchQuery = '';
  const input = document.getElementById('search-input');
  const clearBtn = document.getElementById('search-clear');
  if (input) input.value = '';
  if (clearBtn) clearBtn.classList.remove('visible');
  currentPage = 0;
  buildFilters(allMatches);
  renderMatches(getFilteredMatches());
  if (input) input.focus();
}

// ═══════════════════════════════════════════════
// ŁĄCZONY FILTR
// ═══════════════════════════════════════════════

function getFilteredMatches() {
  let result = allMatches;

  // Jeśli search aktywny (>= 2 znaki): szukaj PRZEZ wszystkie daty
  if (searchQuery.length >= 2) {
    const q = searchQuery.toLowerCase();
    result = result.filter(m =>
      m.home_team.toLowerCase().includes(q) ||
      m.away_team.toLowerCase().includes(q)
    );
  } else {
    // Filtr po dacie (tylko gdy brak wyszukiwania)
    if (activeDateFilter) {
      result = result.filter(m => m.date === activeDateFilter);
    }
  }

  // Filtr po lidze
  if (activeFilter !== 'all') {
    result = result.filter(m => m.competition_code === activeFilter);
  }

  return result;
}

// ═══════════════════════════════════════════════
// STATYSTYKI
// ═══════════════════════════════════════════════

function updateStatsStrip(matches) {
  const el = document.getElementById('stats-strip');
  if (!el) return;

  const comps     = new Set(matches.map(m => m.competition_code)).size;
  const todayStr  = getTodayStr();
  const todayN    = matches.filter(m => m.date === todayStr).length;
  const finishedN = matches.filter(m => m.status === 'FINISHED').length;
  const upcomingN = matches.filter(m => m.status !== 'FINISHED').length;

  el.innerHTML = `
    <div class="stat-pill">📅 Łącznie: <strong>${matches.length}</strong></div>
    <div class="stat-pill">🏆 Lig: <strong>${comps}</strong></div>
    <div class="stat-pill">⚡ Dzisiaj: <strong>${todayN}</strong></div>
    <div class="stat-pill">✅ Zakończone: <strong>${finishedN}</strong></div>
    <div class="stat-pill">🔜 Nadchodzące: <strong>${upcomingN}</strong></div>
    <div class="stat-pill">📊 Model: <strong>Poisson</strong></div>
  `;
}

// ═══════════════════════════════════════════════
// RENDEROWANIE MECZÓW (główna funkcja)
// ═══════════════════════════════════════════════

function renderMatches(matches) {
  // Zatrzymaj poprzedni infinite scroll observer
  if (scrollObserver) { scrollObserver.disconnect(); scrollObserver = null; }

  // Zbuduj spłaszczoną listę elementów do wyrenderowania
  pendingItems = buildFlatItems(matches);
  currentPage = 0;

  const content = document.getElementById('content');
  if (!content) return;

  if (pendingItems.length === 0) {
    const msg = searchQuery.length >= 2
      ? `Brak wyników dla "<strong>${escHtml(searchQuery)}</strong>". Spróbuj innej frazy.`
      : 'Brak meczów dla wybranego dnia i filtrów.';
    content.innerHTML = `
      <div class="empty-state">
        <div class="icon">${searchQuery.length >= 2 ? '🔍' : '📭'}</div>
        <p>${msg}</p>
        <small>Dane: 3 dni wstecz · 7 dni naprzód</small>
      </div>`;
    return;
  }

  content.innerHTML = '';
  renderNextPage(content);
}

// ─── Buduje spłaszczoną listę elementów {type, ...} ───
function buildFlatItems(matches) {
  const items = [];
  const groups = groupMatchesByCompetition(matches);

  for (const [groupKey, grpMatches] of Object.entries(groups)) {
    const [compName, compCode, compEmblem] = groupKey.split('|||');
    items.push({ type: 'comp-header', name: compName, code: compCode, emblem: compEmblem });
    grpMatches.forEach(m => items.push({ type: 'match', match: m }));
  }

  return items;
}

// ─── Grupuje mecze po lidze (nie po dacie — data jest w nav barze) ───
function groupMatchesByCompetition(matches) {
  const groups = {};
  matches.forEach(m => {
    const key = `${m.competition}|||${m.competition_code || ''}|||${m.competition_emblem || ''}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(m);
  });
  return groups;
}

// ─── Renderuje kolejną stronę (PAGE_SIZE elementów) ───
function renderNextPage(content) {
  if (!content) content = document.getElementById('content');

  const start = currentPage * PAGE_SIZE;
  const end   = Math.min(start + PAGE_SIZE, pendingItems.length);
  const batch = pendingItems.slice(start, end);

  batch.forEach(item => {
    if (item.type === 'comp-header') {
      const emblemHTML = item.emblem
        ? `<img class="comp-emblem" src="${item.emblem}" alt="${item.name}" onerror="this.style.display='none'">`
        : '<span style="font-size:14px">⚽</span>';
      content.insertAdjacentHTML('beforeend', `
        <div class="comp-section">
          <div class="comp-header">
            ${emblemHTML}
            <span class="comp-name">${escHtml(item.name)}</span>
          </div>
        </div>`);

    } else if (item.type === 'match') {
      // Dołącz do ostatniej sekcji ligi
      const lastSection = content.querySelector('.comp-section:last-of-type');
      if (lastSection) {
        lastSection.insertAdjacentHTML('beforeend', renderMatchCard(item.match));
      }
    }
  });

  currentPage++;

  // Jeśli jest więcej — ustaw sentinel dla infinite scroll
  if (end < pendingItems.length) {
    const remaining = pendingItems.length - end;
    const sentinel = document.createElement('div');
    sentinel.id = 'scroll-sentinel';
    sentinel.innerHTML = `
      <div class="load-more-indicator">
        <div class="spinner-sm"></div>
        <span>Ładowanie kolejnych meczów… (zostało ${remaining})</span>
      </div>`;
    content.appendChild(sentinel);

    scrollObserver = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        if (scrollObserver) { scrollObserver.disconnect(); scrollObserver = null; }
        sentinel.remove();
        renderNextPage(content);
      }
    }, { rootMargin: '200px' }); // zacznij ładować 200px przed końcem

    scrollObserver.observe(sentinel);
  }
}

// ═══════════════════════════════════════════════
// KARTA MECZU
// ═══════════════════════════════════════════════

function renderMatchCard(match) {
  const isFinished = match.status === 'FINISHED';
  const p = match.prediction;

  // Korekta zaokrągleń
  let hw = p.home_win, dw = p.draw, aw = p.away_win;
  hw += (100 - hw - dw - aw);

  const logoHome = match.home_crest
    ? `<img class="team-logo" src="${match.home_crest}" alt="${escHtml(match.home_team)}"
           onerror="this.outerHTML='<div class=\\'team-logo-placeholder\\'>⚽</div>'">`
    : `<div class="team-logo-placeholder">⚽</div>`;

  const logoAway = match.away_crest
    ? `<img class="team-logo" src="${match.away_crest}" alt="${escHtml(match.away_team)}"
           onerror="this.outerHTML='<div class=\\'team-logo-placeholder\\'>⚽</div>'">`
    : `<div class="team-logo-placeholder">⚽</div>`;

  const homeNameHtml = highlightText(match.home_team, searchQuery);
  const awayNameHtml = highlightText(match.away_team, searchQuery);

  const probBar = `
    <div class="prob-wrap">
      <div class="prob-bar"${isFinished ? ' style="opacity:0.45"' : ''}>
        <div class="prob-seg home" style="width:${hw}%">${hw}%</div>
        <div class="prob-seg draw" style="width:${dw}%">${dw > 14 ? dw + '%' : ''}</div>
        <div class="prob-seg away" style="width:${aw}%">${aw}%</div>
      </div>
      <div class="prob-labels">
        <span class="lbl-home">1</span>
        <span class="lbl-draw">X</span>
        <span class="lbl-away">2</span>
      </div>
    </div>`;

  let centerHTML;

  if (isFinished && match.actual_score) {
    const predHit = match.actual_score === p.predicted_score;
    centerHTML = `
      <div class="actual-score">${match.actual_score}</div>
      <div class="actual-score-tag">Wynik końcowy</div>
      <div class="prediction-sub">
        Prognoza: <span class="pred-score ${predHit ? 'pred-hit' : 'pred-miss'}">${p.predicted_score}</span>
        ${predHit ? '<span class="pred-hit">✓</span>' : ''}
      </div>
      <div class="finished-badge">✓ Zakończony</div>
      ${probBar}`;
  } else {
    const conf = p.confidence || 'low';
    const confLabel = { high: '✦ wysoka', medium: '◈ średnia', low: '◇ niska' };
    centerHTML = `
      <div class="predicted-score">${p.predicted_score}</div>
      <div class="score-tag">Prognoza</div>
      <div class="match-kickoff">${match.time || '–:––'}</div>
      <div class="xg-row">
        <span class="xg-val">${p.expected_home}</span>
        <span class="xg-sep">xG</span>
        <span class="xg-val">${p.expected_away}</span>
      </div>
      ${probBar}
      <div class="confidence ${conf}">📊 ${confLabel[conf]}</div>`;
  }

  return `
    <div class="match-card ${isFinished ? 'finished' : ''}">
      <div class="team home">${logoHome}<span class="team-name">${homeNameHtml}</span></div>
      <div class="match-center">${centerHTML}</div>
      <div class="team away">${logoAway}<span class="team-name">${awayNameHtml}</span></div>
    </div>`;
}

// ═══════════════════════════════════════════════
// STANY UI
// ═══════════════════════════════════════════════

function showLoading() {
  const content = document.getElementById('content');
  if (content) content.innerHTML = `
    <div class="loading-wrap">
      <div class="spinner"></div>
      <span>Pobieranie meczów i obliczanie prognoz…</span>
    </div>`;
}

function showError(msg) {
  const content = document.getElementById('content');
  if (content) content.innerHTML = `
    <div class="empty-state">
      <div class="icon">⚠️</div>
      <p>${msg}</p>
      <small>Sprawdź terminal gdzie działa Python</small>
    </div>`;
}

// ═══════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════

function getTodayStr() {
  const d = new Date();
  return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear();
}

function pad2(n) { return String(n).padStart(2, '0'); }

function dateStrToISO(ddmmyyyy) {
  if (!ddmmyyyy) return '';
  const [dd, mm, yyyy] = ddmmyyyy.split('.');
  return `${yyyy}-${mm}-${dd}`;
}

function updateLastRefresh() {
  const el = document.getElementById('last-refresh');
  if (el) {
    const now = new Date();
    el.textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  }
}

// Podświetlenie frazy w tekście
function highlightText(text, query) {
  if (!query || query.length < 2) return escHtml(text);
  const safeQuery = escHtml(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escHtml(text).replace(new RegExp(`(${safeQuery})`, 'gi'),
    '<span class="highlight">$1</span>');
}

// Bezpieczne HTML
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
