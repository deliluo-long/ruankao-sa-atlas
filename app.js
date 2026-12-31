/* 考典 · 系统分析师应试图谱 — 离线交互逻辑 */
(function () {
  'use strict';

  var DATA = window.ATLAS_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif"><h1>数据文件未加载</h1><p>请确认 data.js 与 index.html 在同一目录。</p></div>';
    return;
  }

  /* ---------- basic helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function letter(i) { return String.fromCharCode(65 + i); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function moduleLabel(m) { return m ? ('M' + m.order + ' ' + m.title) : ''; }
  function unique(list) { return Array.from(new Set(list)); }

  var views = ['home', 'points', 'cards', 'sheet', 'quiz', 'apply'];
  var STORAGE_KEY = 'ruankao-atlas-v1';
  var DAY = 86400000;

  var moduleMap = {};
  var pointMap = {};
  var pointsByModule = {};
  var cardIds = {};
  var pointIds = {};
  DATA.modules.forEach(function (m) { moduleMap[m.id] = m; pointsByModule[m.id] = []; });
  var LEVEL_ORDER = { P0: 0, P1: 1, P2: 2 };
  DATA.points.forEach(function (p, index) {
    p._index = index;
    pointMap[p.id] = p;
    pointIds[p.id] = true;
    if (pointsByModule[p.module]) pointsByModule[p.module].push(p);
  });
  Object.keys(pointsByModule).forEach(function (mid) {
    pointsByModule[mid].sort(function (a, b) {
      return (LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]) || (a._index - b._index);
    });
  });
  DATA.cards.forEach(function (c) { cardIds[c.id] = true; });
  var p0Points = DATA.points.filter(function (p) { return p.level === 'P0'; });
  var SPRINT_IDS = ['m1-08', 'm2-04', 'm3-07', 'm4-04', 'm5-06', 'm7-07', 'm7-14', 'm8-02'];

  /* ---------- persistent progress ---------- */
  function defaultProgress() {
    return { pointStatus: {}, cards: {}, quiz: { attempts: 0, best: 0, bestTotal: 10, wrong: [] } };
  }
  function normalizeProgress(raw) {
    var out = defaultProgress();
    if (!raw || typeof raw !== 'object') return out;
    if (raw.pointStatus && typeof raw.pointStatus === 'object') {
      Object.keys(raw.pointStatus).forEach(function (id) {
        if (pointIds[id] && (raw.pointStatus[id] === 'mastered' || raw.pointStatus[id] === 'review')) out.pointStatus[id] = raw.pointStatus[id];
      });
    }
    if (raw.cards && typeof raw.cards === 'object') {
      Object.keys(raw.cards).forEach(function (id) {
        var c = raw.cards[id];
        if (cardIds[id] && c && (c.status === 'known' || c.status === 'again')) {
          out.cards[id] = { status: c.status, streak: Number(c.streak) || 0, due: Number(c.due) || 0, updated: Number(c.updated) || 0 };
        }
      });
    }
    if (raw.quiz && typeof raw.quiz === 'object') {
      out.quiz.attempts = Math.max(0, Number(raw.quiz.attempts) || 0);
      out.quiz.best = Math.max(0, Number(raw.quiz.best) || 0);
      out.quiz.bestTotal = Math.max(1, Number(raw.quiz.bestTotal) || 10);
      out.quiz.wrong = Array.isArray(raw.quiz.wrong) ? unique(raw.quiz.wrong.filter(function (id) { return !!pointIds[id]; })) : [];
    }
    return out;
  }
  function loadProgress() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? normalizeProgress(JSON.parse(raw)) : defaultProgress();
    } catch (err) { return defaultProgress(); }
  }
  function saveProgress() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (err) { /* storage unavailable: keep in memory */ }
  }
  var progress = loadProgress();

  /* ---------- app state ---------- */
  var state = {
    view: 'home',
    activeModule: 'm7',
    activePoint: null,
    level: 'all',
    status: 'all',
    dailyId: 'm7-07',
    cardsMode: 'cards',
    cardModule: 'all',
    cardStatus: 'all',
    cardIndex: 0,
    cardFlipped: false,
    revealedVocab: {}, vocabAll: false,
    sheetQuery: '',
    quiz: { phase: 'start', module: 'all', questions: [], idx: 0, answers: [], selected: null },
    applyTab: 'case',
    searchQuery: '',
    pointQuiz: null
  };
  state.revealedVocab = Object.create(null);
  (function initialPoint() {
    var first = pointsByModule[state.activeModule] && pointsByModule[state.activeModule][0];
    state.activePoint = first ? first.id : (DATA.points[0] ? DATA.points[0].id : null);
  })();

  var toastTimer = null;
  function toast(message) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------- progress UI ---------- */
  function pointStatus(id) { return progress.pointStatus[id] || ''; }
  function knownCardCount() {
    return Object.keys(progress.cards).filter(function (id) { return progress.cards[id].status === 'known'; }).length;
  }
  function quizStatsHtml() {
    var qz = progress.quiz;
    return '<span>已测 <strong>' + qz.attempts + '</strong> 次</span>' +
      '<span>最佳 <strong>' + qz.best + '/' + qz.bestTotal + '</strong></span>' +
      '<span>错题本 <strong>' + qz.wrong.length + '</strong> 道</span>' +
      '<span>题库 <strong>' + DATA.quizBank.length + '</strong> 道</span>';
  }
  function updateProgressUI() {
    var mastered = 0, review = 0;
    DATA.points.forEach(function (p) {
      if (progress.pointStatus[p.id] === 'mastered') mastered++;
      if (progress.pointStatus[p.id] === 'review') review++;
    });
    var pct = DATA.points.length ? Math.round(mastered / DATA.points.length * 100) : 0;
    setText('homeProgressText', '已掌握 ' + mastered + ' / ' + DATA.points.length + ' 个精讲点');
    var bar = $('homeProgressBar'); if (bar) bar.style.width = pct + '%';
    var qz = progress.quiz;
    setText('homeProgressSide', '速记卡 ' + knownCardCount() + ' / ' + DATA.cards.length + ' · ' + (qz.attempts ? ('小测 ' + qz.attempts + ' 次 · 最佳 ' + qz.best + '/' + qz.bestTotal) : '小测未开始'));
    setText('railModuleProgress', '共掌握 ' + mastered + '/' + DATA.points.length);

    var moduleCards = document.querySelectorAll('.module-card');
    Array.prototype.forEach.call(moduleCards, function (card) {
      var mid = card.getAttribute('data-module');
      var pts = pointsByModule[mid] || [];
      var done = pts.filter(function (p) { return progress.pointStatus[p.id] === 'mastered'; }).length;
      var p = pts.length ? Math.round(done / pts.length * 100) : 0;
      var fill = card.querySelector('.module-fill'), label = card.querySelector('.module-pct');
      if (fill) fill.style.width = p + '%';
      if (label) label.textContent = p + '%';
      var extra = card.querySelector('.module-mastered');
      if (extra) extra.textContent = done + '/' + pts.length;
    });

    var known = knownCardCount(), again = 0;
    Object.keys(progress.cards).forEach(function (id) { if (progress.cards[id].status === 'again') again++; });
    setText('cardProgressText', known + ' / ' + DATA.cards.length);
    var cp = $('cardProgressBar'); if (cp) cp.style.width = (DATA.cards.length ? Math.round(known / DATA.cards.length * 100) : 0) + '%';
    var hint = '先看卡片正面，点击卡片翻面。';
    if (again) hint = '还有 ' + again + ' 张标记“再练一次”；已记住 ' + known + ' 张。';
    else if (known) hint = '已记住 ' + known + ' 张，继续保持节奏。';
    setText('cardProgressHint', hint);

    var stats = $('quizStats'); if (stats) stats.innerHTML = quizStatsHtml();
  }

  /* ---------- home view ---------- */
  function renderDaily() {
    var p = pointMap[state.dailyId];
    if (!p || p.level !== 'P0') { p = p0Points[0]; state.dailyId = p.id; }
    var m = moduleMap[p.module];
    setText('dailyId', 'M' + (m ? m.order : '?') + ' · ' + p.id.toUpperCase());
    setText('dailyModule', moduleLabel(m) + ' · ' + p.level + (p.level === 'P0' ? ' 高频' : ''));
    setText('dailyTitle', p.title);
    setText('dailyPlain', p.plain);
    setText('dailyTag', p.level + ' 高频考点 · ' + (p.tags || []).slice(0, 2).join(' / ') + ' · 先懂再背');
  }
  function nextDaily() {
    var idx = p0Points.findIndex(function (p) { return p.id === state.dailyId; });
    idx = (idx + 1) % p0Points.length;
    state.dailyId = p0Points[idx].id;
    renderDaily();
  }
  function renderHome() {
    var meta = DATA.meta || {};
    setText('factPoints', DATA.points.length);
    setText('factP0', p0Points.length);
    setText('factCards', DATA.cards.length);
    setText('factQuiz', DATA.quizBank.length);
    renderDaily();

    $('moduleGrid').innerHTML = DATA.modules.map(function (m) {
      var pts = pointsByModule[m.id] || [];
      var done = pts.filter(function (p) { return progress.pointStatus[p.id] === 'mastered'; }).length;
      var p = pts.length ? Math.round(done / pts.length * 100) : 0;
      return '<button type="button" class="module-card" data-module="' + esc(m.id) + '" style="--accent:' + esc(m.color) + '" aria-label="进入模块 ' + esc(m.title) + '，已掌握 ' + done + ' / ' + pts.length + '">' +
        '<div class="module-topline"><span class="module-index">' + pad2(m.order) + '</span><span class="module-focus">' + esc(m.focus) + '</span></div>' +
        '<h3>' + esc(m.title) + '</h3><span class="module-short">' + esc(m.short) + '</span>' +
        '<p class="module-desc">' + esc(m.description) + '</p>' +
        '<div class="module-footer"><div class="progress-track"><span class="progress-fill module-fill" style="width:' + p + '%;background:' + esc(m.color) + '"></span></div><span class="module-pct">' + p + '%</span></div>' +
        '<span class="module-arrow" aria-hidden="true">↗</span>' +
      '</button>';
    }).join('');

    $('sprintGrid').innerHTML = SPRINT_IDS.map(function (id) {
      var p = pointMap[id]; if (!p) return '';
      var m = moduleMap[p.module];
      return '<button type="button" class="sprint-card" data-point="' + esc(p.id) + '">' +
        '<span class="sprint-title">' + esc(p.title) + '</span>' +
        '<span class="sprint-meta">' + esc(p.level) + ' · ' + esc(m ? m.title : '') + '</span>' +
        '<span class="sprint-desc">' + esc(truncate(p.plain, 74)) + '</span>' +
        '<span class="sprint-arrow" aria-hidden="true">↗</span>' +
      '</button>';
    }).join('');
  }

  /* ---------- points view ---------- */
  function filteredPoints(moduleId) {
    return (pointsByModule[moduleId] || []).filter(function (p) {
      if (state.level !== 'all' && p.level !== state.level) return false;
      var st = pointStatus(p.id);
      if (state.status === 'mastered') return st === 'mastered';
      if (state.status === 'review') return st === 'review';
      if (state.status === 'unmastered') return st !== 'mastered';
      return true;
    });
  }
  function firstPointOf(moduleId) {
    var list = filteredPoints(moduleId);
    return list.length ? list[0].id : null;
  }
  function pointHash(id) {
    var p = pointMap[id];
    return p ? ('#/points/' + p.module + '/' + p.id) : '#/points';
  }
  function ensureActivePoint() {
    var list = filteredPoints(state.activeModule);
    if (!list.length) { state.activePoint = null; return null; }
    if (!state.activePoint || !list.some(function (p) { return p.id === state.activePoint; })) {
      state.activePoint = list[0].id;
      state.pointQuiz = null;
    }
    return list;
  }
  function openPoint(id, resetFilters) {
    var p = pointMap[id];
    if (!p) return;
    if (resetFilters !== false) { state.level = 'all'; state.status = 'all'; }
    state.activeModule = p.module;
    state.activePoint = p.id;
    state.pointQuiz = null;
    go(pointHash(p.id));
  }

  function renderRail() {
    $('railModules').innerHTML = DATA.modules.map(function (m) {
      var pts = pointsByModule[m.id] || [];
      var done = pts.filter(function (p) { return progress.pointStatus[p.id] === 'mastered'; }).length;
      return '<button type="button" class="rail-module' + (m.id === state.activeModule ? ' is-active' : '') + '" data-rail-module="' + esc(m.id) + '" style="--accent:' + esc(m.color) + '">' +
        '<span class="dot" style="background:' + esc(m.color) + '"></span><span class="r-title">' + esc(moduleLabel(m)) + '</span><span class="r-count">' + done + '/' + pts.length + '</span>' +
      '</button>';
    }).join('');
  }
  function renderPointFilters(list) {
    $('railPoints').innerHTML = list.map(function (p) {
      var st = pointStatus(p.id);
      return '<button type="button" class="rail-point' + (p.id === state.activePoint ? ' is-active' : '') + '" data-rail-point="' + esc(p.id) + '">' +
        '<span class="rp-title">' + esc(p.title) + '</span><span class="rp-lv lv-' + esc(p.level) + '">' + esc(p.level) + '</span>' +
        (st ? '<span class="rp-status ' + esc(st) + '">' + (st === 'mastered' ? '✓ 已掌握' : '↺ 待复习') + '</span>' : '') +
      '</button>';
    }).join('');
    setText('railPointCount', list.length + ' 个');
  }
  function renderPointSelectors(list) {
    var mm = $('mobileModuleSelect'), mp = $('mobilePointSelect');
    if (mm) {
      mm.innerHTML = DATA.modules.map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(moduleLabel(m)) + '</option>';
      }).join('');
      mm.value = state.activeModule;
    }
    if (mp) {
      mp.innerHTML = list.length ? list.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.level + ' · ' + p.title) + '</option>';
      }).join('') : '<option value="">当前筛选无考点</option>';
      mp.value = state.activePoint || '';
      mp.disabled = !list.length;
    }
  }
  function linkChips(ids) {
    return (ids || []).filter(function (id) { return !!pointMap[id]; }).map(function (id) {
      return '<button type="button" class="link-chip" data-point-link="' + esc(id) + '">' + esc(pointMap[id].title) + ' →</button>';
    }).join('');
  }
  function levelText(level) {
    return level === 'P0' ? 'P0 · 必须拿下' : level === 'P1' ? 'P1 · 重点熟悉' : 'P2 · 有印象即可';
  }
  function renderPointDetail(p, list) {
    var m = moduleMap[p.module] || { title: '', order: '' };
    var st = pointStatus(p.id);
    var idx = list.findIndex(function (x) { return x.id === p.id; });
    var prev = idx > 0 ? list[idx - 1] : null;
    var next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

    var html = '<header class="point-header">' +
      '<div class="point-header-main">' +
        '<div class="point-meta"><span class="point-module">' + esc(moduleLabel(m)) + '</span>' +
          '<span class="level-badge ' + esc(p.level) + '">' + esc(p.level) + (p.level === 'P0' ? ' 高频' : p.level === 'P2' ? ' 了解' : '') + '</span>' +
          (p.tags || []).map(function (t) { return '<span class="point-tag">#' + esc(t) + '</span>'; }).join('') +
        '</div>' +
        '<h1 class="point-title">' + esc(p.title) + '</h1>' +
      '</div>' +
      '<div class="point-actions">' +
        '<button type="button" class="action-btn' + (st === 'mastered' ? ' is-mastered' : '') + '" data-point-status="mastered" aria-pressed="' + (st === 'mastered') + '">✓ ' + (st === 'mastered' ? '已掌握' : '标记掌握') + '</button>' +
        '<button type="button" class="action-btn' + (st === 'review' ? ' is-review' : '') + '" data-point-status="review" aria-pressed="' + (st === 'review') + '">↺ ' + (st === 'review' ? '待复习中' : '待复习') + '</button>' +
      '</div>' +
      '<div class="status-note">' + (st === 'mastered' ? '已掌握 · 这一分先稳稳收下。' : st === 'review' ? '待复习 · 下次打开时先回来看它。' : levelText(p.level)) + '</div>' +
    '</header>';

    html += '<div class="human-box"><span class="box-label">先说人话</span><p>' + esc(p.plain) + '</p></div>';
    html += '<div class="analogy-box"><span class="box-label">打个比方</span><p>' + esc(p.analogy) + '</p></div>';

    html += '<section class="detail-section"><h2 class="section-title"><span class="title-mark">1</span>必须记住的核心</h2><ol class="core-list">' +
      (p.core || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ol></section>';

    html += '<div class="pitfall-box"><span class="box-label">最容易错</span><ul>' +
      (p.pitfalls || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    html += '<div class="exam-box"><span class="box-label">真题怎么考</span><p>' + esc(p.exam) + '</p></div>';
    html += '<div class="mnemonic-box"><span class="mnemonic-label">口诀收口</span><p>' + esc(p.mnemonic) + '</p></div>';

    if (p.level === 'P0' && (p.detail || p.example || (p.compare && p.compare.length))) {
      html += '<section class="deep-dive" aria-label="P0 高频精讲"><div class="deep-banner"><span class="deep-stamp">P0 高频精讲</span><strong>把这一个点吃透</strong></div>';
      if (p.detail) html += '<p class="detail-text">' + esc(p.detail) + '</p>';
      if (p.example) html += '<div class="example-box"><span class="box-label">例题与思路</span><p>' + esc(p.example) + '</p></div>';
      if (p.compare && p.compare.length) {
        html += '<div class="compare-box">' + p.compare.map(function (row) {
          return '<div class="compare-row"><div class="c-key">' + esc(row.k) + '</div><div class="c-val">' + esc(row.v) + '</div></div>';
        }).join('') + '</div>';
      }
      if (p.links && p.links.length) html += '<div class="link-chips"><span class="mini-label" style="align-self:center">串起来看</span>' + linkChips(p.links) + '</div>';
      html += '</section>';
    } else if (p.links && p.links.length) {
      html += '<div class="link-chips" style="margin-top:22px"><span class="mini-label" style="align-self:center">串起来看</span>' + linkChips(p.links) + '</div>';
    }

    var answered = state.pointQuiz && state.pointQuiz.pointId === p.id ? state.pointQuiz.choice : null;
    var q = p.quiz;
    html += '<section class="quiz-box" aria-label="随堂自测"><span class="box-label">随堂自测 · 选一个试试</span>' +
      '<p class="quiz-question">' + esc(q.q) + '</p><div class="quiz-options">' +
      q.options.map(function (opt, i) {
        var cls = '';
        if (answered !== null) {
          if (i === q.a) cls = ' is-correct';
          else if (i === answered) cls = ' is-wrong';
          else cls = ' is-dim';
        }
        return '<button type="button" class="quiz-option' + cls + '" data-point-opt="' + i + '"' + (answered !== null ? ' disabled' : '') + '><span class="opt-letter">' + letter(i) + '</span><span>' + esc(opt) + '</span></button>';
      }).join('') + '</div>';
    if (answered !== null) {
      var correct = answered === q.a;
      html += '<p class="quiz-feedback"><strong>' + (correct ? '答对了。' : '不对，正确答案是 ' + letter(q.a) + '。') + '</strong>' + esc(q.explain) + '</p>';
    }
    html += '</section>';

    html += '<div class="point-nav-row">' +
      '<button type="button" class="btn btn-ghost" data-point-nav="' + (prev ? esc(prev.id) : '') + '"' + (prev ? '' : ' disabled') + '>← 上一考点' + (prev ? '：' + esc(truncate(prev.title, 12)) : '') + '</button>' +
      '<button type="button" class="btn btn-ghost" data-point-nav="' + (next ? esc(next.id) : '') + '"' + (next ? '' : ' disabled') + '>下一考点' + (next ? '：' + esc(truncate(next.title, 12)) : '') + ' →</button>' +
    '</div>';
    return html;
  }
  function renderMargin(p) {
    if (!p) { $('pointMargin').innerHTML = '<div class="margin-sticky"><h3 class="margin-title">本页便签</h3><p class="margin-tip">当前筛选下没有考点，调整筛选后便签会自动更新。</p></div>'; return; }
    var m = moduleMap[p.module];
    var pts = pointsByModule[p.module] || [];
    var done = pts.filter(function (x) { return progress.pointStatus[x.id] === 'mastered'; }).length;
    var st = pointStatus(p.id);
    var stLabel = st === 'mastered' ? '已掌握' : st === 'review' ? '待复习' : '还没标记';
    var related = (p.links || []).filter(function (id) { return !!pointMap[id]; });
    $('pointMargin').innerHTML = '<div class="margin-sticky">' +
      '<h3 class="margin-title">本页便签</h3>' +
      '<p class="margin-module">' + esc(moduleLabel(m)) + '<br>' + esc(m.short || '') + '</p>' +
      '<div class="margin-stat-row"><span>当前状态</span><strong>' + stLabel + '</strong></div>' +
      '<div class="margin-stat-row"><span>考频等级</span><strong>' + esc(p.level) + '</strong></div>' +
      '<div class="margin-stat-row"><span>本模块进度</span><strong>' + done + ' / ' + pts.length + '</strong></div>' +
      '<div class="margin-rule"></div>' +
      '<span class="mini-label">关联考点</span>' +
      '<div class="margin-related" style="margin-top:8px">' + (related.length ? related.map(function (id) {
        return '<button type="button" data-point-link="' + esc(id) + '">' + esc(pointMap[id].title) + ' →</button>';
      }).join('') : '<p class="margin-tip">这个点是单点知识，先把随堂自测做对，再回到卡片里复习。</p>') + '</div>' +
      '<div class="margin-rule"></div>' +
      '<p class="margin-tip">先遮住“核心”用自己的话讲一遍，再看易错与真题考法；做错的随堂题回读一遍解析。</p>' +
    '</div>';
  }
  function renderPoints() {
    var m = moduleMap[state.activeModule];
    if (!m) { state.activeModule = 'm7'; m = moduleMap.m7; }
    var allPts = pointsByModule[m.id] || [];
    var list = filteredPoints(m.id);
    if (list.length && !list.some(function (p) { return p.id === state.activePoint; })) {
      state.activePoint = list[0].id; state.pointQuiz = null;
    }
    if (!list.length) state.activePoint = null;
    var done = allPts.filter(function (p) { return progress.pointStatus[p.id] === 'mastered'; }).length;
    setText('stageCount', list.length + ' / ' + allPts.length + ' 个考点 · 本模块已掌握 ' + done);

    renderRail();
    var rp = $('railPoints');
    if (list.length) renderPointFilters(list);
    else rp.innerHTML = '<div class="empty-state" style="padding:22px 8px"><strong style="font-size:18px">没有符合条件的点</strong>换个考频或状态试试。</div>';
    renderPointSelectors(list);

    Array.prototype.forEach.call(document.querySelectorAll('#levelFilter [data-level]'), function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-level') === state.level);
    });
    var sf = $('statusFilter'); if (sf) sf.value = state.status;

    var p = state.activePoint ? pointMap[state.activePoint] : null;
    var detail = $('pointDetail');
    if (p) detail.innerHTML = renderPointDetail(p, list);
    else {
      detail.innerHTML = '<div class="empty-state"><strong>当前筛选下没有考点</strong><p>换一个考频，或把掌握状态调回“全部状态”，就能继续。</p></div>';
    }
    renderMargin(p);
  }
  function refreshPoints() { renderPoints(); updateProgressUI(); syncHash(); }

  function togglePointStatus(status) {
    var p = pointMap[state.activePoint];
    if (!p) return;
    if (progress.pointStatus[p.id] === status) {
      delete progress.pointStatus[p.id];
      toast(status === 'mastered' ? '已取消“已掌握”标记' : '已取消“待复习”标记');
    } else {
      progress.pointStatus[p.id] = status;
      toast(status === 'mastered' ? '已掌握：' + truncate(p.title, 20) : '已加入待复习：' + truncate(p.title, 20));
    }
    saveProgress();
    refreshPoints();
  }

  /* ---------- cards view ---------- */
  function cardRecord(id) { return progress.cards[id] || null; }
  function cardMatches(card) {
    if (state.cardModule !== 'all' && card.module !== state.cardModule) return false;
    var rec = cardRecord(card.id);
    var st = rec ? rec.status : '';
    if (state.cardStatus === 'known') return st === 'known';
    if (state.cardStatus === 'again') return st === 'again';
    if (state.cardStatus === 'new') return !st;
    if (state.cardStatus === 'unmastered') return st !== 'known';
    return true;
  }
  function cardList() { return DATA.cards.filter(cardMatches); }
  function cardModuleOptions() {
    return DATA.modules.filter(function (m) { return DATA.cards.some(function (c) { return c.module === m.id; }); });
  }
  function renderCardFilters() {
    var available = cardModuleOptions();
    if (state.cardModule !== 'all' && !available.some(function (m) { return m.id === state.cardModule; })) state.cardModule = 'all';
    $('cardModuleFilter').innerHTML = '<option value="all">全部模块（' + DATA.cards.length + ' 张）</option>' + available.map(function (m) {
      var count = DATA.cards.filter(function (c) { return c.module === m.id; }).length;
      return '<option value="' + esc(m.id) + '">' + esc(moduleLabel(m) + '（' + count + ' 张）') + '</option>';
    }).join('');
    $('cardModuleFilter').value = state.cardModule;
    $('cardStatusFilter').value = state.cardStatus;
  }
  function renderFlashcard() {
    var list = cardList();
    var cardEl = $('flashCard');
    if (!list.length) {
      state.cardIndex = 0;
      setText('cardCounter', '0 / 0 张');
      setText('cardGroupLabel', '');
      cardEl.classList.remove('is-back', 'flipping');
      cardEl.setAttribute('aria-expanded', 'false');
      cardEl.setAttribute('aria-label', '当前筛选下没有卡片');
      cardEl.innerHTML = '<div class="empty-state" style="width:100%"><strong>这组筛选下没有卡片</strong><p>把模块或状态调回“全部”，或者换一张随机卡。</p></div>';
      ['prevCardBtn', 'nextCardBtn', 'cardFlipBtn', 'cardAgainBtn', 'cardKnownBtn', 'randomCardBtn'].forEach(function (id) { var b = $(id); if (b) b.disabled = true; });
      return;
    }
    state.cardIndex = Math.max(0, Math.min(state.cardIndex, list.length - 1));
    var card = list[state.cardIndex];
    ['prevCardBtn', 'nextCardBtn', 'cardFlipBtn', 'cardAgainBtn', 'cardKnownBtn', 'randomCardBtn'].forEach(function (id) { var b = $(id); if (b) b.disabled = false; });
    setText('cardCounter', '第 ' + (state.cardIndex + 1) + ' / ' + list.length + ' 张');
    setText('cardGroupLabel', card.group + ' · ' + card.score + ' · 难度 ' + '★'.repeat(Math.max(1, Math.min(3, card.difficulty || 1))));
    var pill = '<span class="flash-pill ' + esc(card.level) + '">' + esc(card.level) + ' · ' + esc(card.score) + '</span>';
    var top = '<div class="flash-top"><span class="flash-id">' + esc(card.id) + ' · ' + esc(card.group) + '</span>' + pill + '</div>';
    if (state.cardFlipped) {
      cardEl.classList.add('is-back');
      cardEl.setAttribute('aria-expanded', 'true');
      cardEl.setAttribute('aria-label', '卡片答案，点击翻回问题');
      cardEl.innerHTML = top +
        '<p class="flash-answer">' + esc(card.answer) + '</p>' +
        '<p class="flash-note warn"><b>易错辨析</b>' + esc(card.trap) + '</p>' +
        '<p class="flash-note exam"><b>真题考法</b>' + esc(card.exam) + '</p>';
      setText('cardFlipBtn', '翻回问题');
      cardEl.scrollTop = 0;
    } else {
      cardEl.classList.remove('is-back');
      cardEl.setAttribute('aria-expanded', 'false');
      cardEl.setAttribute('aria-label', '点击翻面查看答案');
      cardEl.innerHTML = top + '<p class="flash-question">' + esc(card.question) + '</p><p class="flash-hint">点击卡片或按空格翻面</p>';
      setText('cardFlipBtn', '看答案');
    }
  }
  function renderVocab() {
    var vocab = DATA.vocab;
    var revealedCount = 0;
    $('vocabGrid').innerHTML = vocab.map(function (v) {
      var on = !!state.revealedVocab[v.id];
      if (on) revealedCount++;
      return '<button type="button" class="vocab-card' + (on ? ' is-revealed' : '') + '" data-vocab="' + esc(v.id) + '" aria-pressed="' + on + '" aria-label="' + esc(v.en + '：点击' + (on ? '隐藏' : '显示') + '中文') + '">' +
        '<span class="v-en">' + esc(v.en) + '</span><span class="v-zh">' + (on ? esc(v.zh) : '点击看中文') + '</span><span class="v-hint">点击揭示</span>' +
      '</button>';
    }).join('');
    setText('vocabCount', vocab.length + ' 个技术高频词 · 已翻 ' + revealedCount);
    setText('vocabRevealAll', revealedCount >= vocab.length ? '全部收起' : '全部显示');
    state.vocabAll = revealedCount >= vocab.length;
  }
  function renderCards() {
    var cardsMode = state.cardsMode === 'cards';
    $('modeCards').classList.toggle('is-active', cardsMode);
    $('modeCards').setAttribute('aria-pressed', String(cardsMode));
    $('modeVocab').classList.toggle('is-active', !cardsMode);
    $('modeVocab').setAttribute('aria-pressed', String(!cardsMode));
    setText('modeCardCount', DATA.cards.length);
    setText('modeVocabCount', DATA.vocab.length);
    $('cardFilters').classList.toggle('hidden', !cardsMode);
    $('flashArea').classList.toggle('hidden', !cardsMode);
    $('vocabArea').classList.toggle('hidden', cardsMode);
    if (cardsMode) {
      renderCardFilters();
      renderFlashcard();
      syncHash();
    } else {
      renderVocab();
    }
  }
  function refreshCards() { renderCards(); updateProgressUI(); syncHash(); }
  function toggleFlip() {
    var list = cardList();
    if (!list.length) return;
    state.cardFlipped = !state.cardFlipped;
    var cardEl = $('flashCard');
    cardEl.classList.remove('flipping');
    void cardEl.offsetWidth;
    cardEl.classList.add('flipping');
    renderFlashcard();
  }
  function moveCard(step) {
    var list = cardList();
    if (!list.length) return;
    state.cardIndex = (state.cardIndex + step + list.length) % list.length;
    state.cardFlipped = false;
    renderFlashcard();
  }
  function randomCard() {
    var list = cardList();
    if (!list.length) list = DATA.cards.slice(), state.cardIndex = 0;
    if (!list.length) return;
    var next = state.cardIndex;
    if (list.length > 1) {
      while (next === state.cardIndex) next = Math.floor(Math.random() * list.length);
    }
    state.cardIndex = next;
    state.cardFlipped = false;
    if (state.cardsMode !== 'cards') { state.cardsMode = 'cards'; refreshCards(); }
    else { renderFlashcard(); }
    toast('随机抽到：' + truncate(list[state.cardIndex].question, 26));
  }
  function markCard(status) {
    var list = cardList();
    var card = list[state.cardIndex];
    if (!card) return;
    if (!state.cardFlipped) {
      state.cardFlipped = true;
      renderFlashcard();
      toast('先看清答案，再判断记没记住');
      return;
    }
    var prev = progress.cards[card.id] || {};
    var oldIndex = state.cardIndex;
    if (status === 'known') {
      var streak = (Number(prev.streak) || 0) + 1;
      var intervals = [1, 3, 7, 15, 30];
      var days = intervals[Math.min(streak - 1, intervals.length - 1)];
      progress.cards[card.id] = { status: 'known', streak: streak, due: Date.now() + days * DAY, updated: Date.now() };
      saveProgress();
      var newList = cardList();
      var pos = newList.findIndex(function (c) { return c.id === card.id; });
      if (!newList.length) state.cardIndex = 0;
      else if (pos >= 0) state.cardIndex = Math.min(pos + 1, newList.length - 1);
      else state.cardIndex = Math.min(oldIndex, newList.length - 1);
      state.cardFlipped = false;
      refreshCards();
      toast('记住了 · 大约 ' + days + ' 天后适合再复习一次');
    } else {
      progress.cards[card.id] = { status: 'again', streak: 0, due: Date.now(), updated: Date.now() };
      saveProgress();
      state.cardFlipped = false;
      refreshCards();
      toast('已标为“再练一次”，稍后还会随机遇到它');
    }
  }

  /* ---------- sheet view ---------- */
  function matchesQuery(text, query) {
    var terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    var hay = String(text || '').toLowerCase();
    return terms.every(function (t) { return hay.indexOf(t) !== -1; });
  }
  function formulaHtml(f) {
    return '<article class="formula-card" data-formula-id="' + esc(f.id) + '">' +
      '<div class="formula-head"><span class="formula-code">' + esc(String(f.id).toUpperCase()) + '</span><h4 class="formula-title">' + esc(f.title) + '</h4></div>' +
      '<code class="formula-main">' + esc(f.formula) + '</code>' +
      '<p class="formula-row"><b>何时用：</b>' + esc(f.when) + '</p>' +
      '<p class="formula-row"><b>算一遍：</b>' + esc(f.example) + '</p>' +
      '<p class="formula-row formula-trap"><b>易错：</b>' + esc(f.trap) + '</p>' +
      (f.links && f.links.length ? '<div class="formula-link">' + linkChips(f.links) + '</div>' : '') +
    '</article>';
  }
  function confusionHtml(c) {
    return '<article class="confusion-card" data-confusion-id="' + esc(c.id) + '">' +
      '<div class="confusion-head"><h4 class="confusion-title">' + esc(c.title) + '</h4></div>' +
      '<div class="confusion-body"><div class="confusion-side"><b>A</b>' + esc(c.a) + '</div><div class="confusion-side"><b>B</b>' + esc(c.b) + '</div></div>' +
      '<p class="confusion-key">' + esc(c.key) + '</p>' +
      '<p class="confusion-trap">易错提醒：' + esc(c.trap) + '</p>' +
      (c.links && c.links.length ? '<div class="formula-link">' + linkChips(c.links) + '</div>' : '') +
    '</article>';
  }
  function renderSheetResults() {
    var q = state.sheetQuery;
    var formulas = DATA.formulas.filter(function (f) {
      return matchesQuery([f.id, f.title, f.formula, f.when, f.example, f.trap, (f.links || []).map(function (id) { return pointMap[id] ? pointMap[id].title : ''; }).join(' ')].join(' '), q);
    });
    var confusions = DATA.confusions.filter(function (c) {
      return matchesQuery([c.id, c.title, c.a, c.b, c.key, c.trap, (c.links || []).map(function (id) { return pointMap[id] ? pointMap[id].title : ''; }).join(' ')].join(' '), q);
    });
    $('formulaGrid').innerHTML = formulas.length ? formulas.map(formulaHtml).join('') :
      '<div class="empty-state" style="grid-column:1/-1"><strong>没有匹配的公式</strong><p>试试“可靠性”“EVM”“Cache”“CRC”等更短的关键词。</p></div>';
    $('confusionList').innerHTML = confusions.length ? confusions.map(confusionHtml).join('') :
      '<div class="empty-state"><strong>没有匹配的易混对比</strong><p>试试“进程”“可靠”“索引”“加密”等关键词。</p></div>';
    setText('formulaCount', formulas.length);
    setText('confusionCount', confusions.length);
    setText('sheetFilterCount', q.trim() ? ('筛选结果：公式 ' + formulas.length + '/' + DATA.formulas.length + ' · 易混 ' + confusions.length + '/' + DATA.confusions.length) : ('共 ' + DATA.formulas.length + ' 条公式 · ' + DATA.confusions.length + ' 组易混'));
  }
  function renderSheet() {
    var input = $('sheetFilter');
    if (input && input.value !== state.sheetQuery) input.value = state.sheetQuery;
    renderSheetResults();
  }

  /* ---------- quiz view ---------- */
  function quizModules() {
    return DATA.modules.filter(function (m) { return DATA.quizBank.some(function (q) { return q.module === m.id; }); });
  }
  function quizPool() {
    if (state.quiz.module === 'all') return DATA.quizBank.slice();
    return DATA.quizBank.filter(function (q) { return q.module === state.quiz.module; });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function renderQuizStart() {
    var modules = quizModules();
    if (state.quiz.module !== 'all' && !modules.some(function (m) { return m.id === state.quiz.module; })) state.quiz.module = 'all';
    var sel = $('quizModuleFilter');
    if (sel) {
      sel.innerHTML = '<option value="all">全部模块（' + DATA.quizBank.length + ' 题）</option>' + modules.map(function (m) {
        var count = DATA.quizBank.filter(function (q) { return q.module === m.id; }).length;
        return '<option value="' + esc(m.id) + '">' + esc(moduleLabel(m) + '（' + count + ' 题）') + '</option>';
      }).join('');
      sel.value = state.quiz.module;
    }
    var pool = quizPool();
    var n = Math.min(10, pool.length);
    var note;
    if (state.quiz.module === 'all') note = '从 ' + DATA.quizBank.length + ' 道精讲自测中随机抽取 ' + n + ' 道。每个选项点击后立即揭晓对错和解析。';
    else note = '从「' + moduleLabel(moduleMap[state.quiz.module]) + '」的 ' + pool.length + ' 道精讲自测中' + (n < 10 ? '全部抽取。' : '随机抽取 10 道，') + '每个选项点完立即看解析。';
    setText('quizPoolNote', note);
    var start = $('quizStartBtn');
    if (start) { start.textContent = '开始 ' + n + ' 题小测'; start.disabled = !n; }
    var stats = $('quizStats'); if (stats) stats.innerHTML = quizStatsHtml();
  }
  function startQuiz() {
    var pool = quizPool();
    if (!pool.length) { toast('这个模块暂时没有题目'); return; }
    var picked = shuffle(pool).slice(0, Math.min(10, pool.length));
    state.quiz.questions = picked;
    state.quiz.idx = 0;
    state.quiz.answers = [];
    state.quiz.selected = null;
    state.quiz.phase = 'run';
    renderQuizView();
    var run = $('quizRun'); if (run && run.scrollIntoView) run.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderQuizRun() {
    var qz = state.quiz;
    var q = qz.questions[qz.idx];
    if (!q) { qz.phase = 'start'; renderQuizView(); return; }
    var total = qz.questions.length;
    var selected = qz.selected;
    var answered = selected !== null;
    var correct = answered && selected === q.a;
    var m = moduleMap[q.module];
    var progressPct = Math.round((qz.idx + (answered ? 1 : 0)) / total * 100);
    var html = '<div class="quiz-head"><span>' + esc(m ? moduleLabel(m) : '') + '</span><span class="quiz-step">第 ' + (qz.idx + 1) + ' / ' + total + ' 题</span></div>' +
      '<div class="quiz-progress"><span style="width:' + progressPct + '%"></span></div>' +
      '<h3 class="quiz-run-question">' + esc(q.question) + '</h3>' +
      '<div class="quiz-run-options">' +
      q.options.map(function (opt, i) {
        var cls = '';
        if (answered) {
          if (i === q.a) cls = ' correct';
          else if (i === selected) cls = ' wrong';
          else cls = ' dim';
        }
        return '<button type="button" class="quiz-run-option' + cls + '" data-quiz-opt="' + i + '"' + (answered ? ' disabled' : '') + '><span class="opt-marker">' + letter(i) + '</span><span>' + esc(opt) + '</span></button>';
      }).join('') + '</div>';
    if (answered) {
      html += '<div class="quiz-run-feedback"><b>' + (correct ? '答对了。' : '答错了，正确答案是 ' + letter(q.a) + '。') + '</b> ' + esc(q.explain) + '</div>' +
        '<div class="quiz-next-row"><button type="button" class="btn btn-primary" data-quiz-next>' + (qz.idx + 1 >= total ? '查看成绩 →' : '下一题 →') + '</button></div>';
    }
    $('quizRun').innerHTML = html;
  }
  function pickQuizOption(choice) {
    var qz = state.quiz;
    if (qz.phase !== 'run' || qz.selected !== null) return;
    var q = qz.questions[qz.idx];
    if (!q || choice < 0 || choice >= q.options.length) return;
    qz.selected = choice;
    qz.answers.push({ questionId: q.id, pointId: q.pointId, choice: choice, correct: choice === q.a });
    renderQuizRun();
  }
  function nextQuizQuestion() {
    var qz = state.quiz;
    if (qz.selected === null) return;
    if (qz.idx + 1 >= qz.questions.length) { finishQuiz(); return; }
    qz.idx++;
    qz.selected = null;
    renderQuizRun();
  }
  function finishQuiz() {
    var qz = state.quiz;
    var total = qz.questions.length;
    var correct = qz.answers.filter(function (a) { return a.correct; }).length;
    progress.quiz.attempts = (Number(progress.quiz.attempts) || 0) + 1;
    if (correct > progress.quiz.best || progress.quiz.attempts === 1) {
      progress.quiz.best = Math.max(progress.quiz.best, correct);
      progress.quiz.bestTotal = total;
    }
    var wrongPoints = qz.answers.filter(function (a) { return !a.correct; }).map(function (a) { return a.pointId; });
    progress.quiz.wrong = unique(progress.quiz.wrong.concat(wrongPoints));
    saveProgress();
    qz.phase = 'result';
    renderQuizView();
    updateProgressUI();
  }
  function renderQuizResult() {
    var qz = state.quiz;
    var total = qz.questions.length;
    var correct = qz.answers.filter(function (a) { return a.correct; }).length;
    var pct = total ? Math.round(correct / total * 100) : 0;
    var grade = pct >= 90 ? '很稳，这一轮可以收工' : pct >= 70 ? '基本拿下，回看错题补漏' : '别慌，先把错题送回精讲';
    var wrongRows = [];
    qz.questions.forEach(function (q, i) {
      var ans = qz.answers[i];
      if (!ans || ans.correct) return;
      var p = pointMap[q.pointId];
      wrongRows.push('<div class="result-wrong"><b>第 ' + (i + 1) + ' 题 · ' + esc(p ? p.title : '') + '</b><br>' +
        esc(q.question) + '<br>' +
        '你的选择：' + letter(ans.choice) + '．' + esc(q.options[ans.choice]) + '<br>' +
        '正确答案：' + letter(q.a) + '．' + esc(q.options[q.a]) + '<br>' +
        '解析：' + esc(q.explain) +
        (p ? '<div style="margin-top:8px"><button type="button" class="link-chip" data-point-link="' + esc(p.id) + '">回到精讲：' + esc(p.title) + ' →</button></div>' : '') +
      '</div>');
    });
    var html = '<div class="result-score"><div class="result-circle"><strong>' + correct + '</strong><small>/' + total + '</small></div><div class="result-copy"><h3>' + grade + '</h3><p>本轮正确率 ' + pct + '%。历史最佳 ' + progress.quiz.best + '/' + progress.quiz.bestTotal + '，累计已测 ' + progress.quiz.attempts + ' 次。练习正确率不等于考场分数，重点看错题为什么错。</p></div></div>';
    if (wrongRows.length) html += '<div class="result-wrong-list">' + wrongRows.join('') + '</div>';
    else html += '<div class="result-wrong" style="background:var(--green-soft);border-left-color:var(--green)"><b>这一组全对。</b> 可以换一个模块或再测一组，别只刷熟题。</div>';
    html += '<div class="result-actions"><button type="button" class="btn btn-primary" data-quiz-again>再测一组</button><button type="button" class="btn btn-ghost" data-quiz-home>调整题库模块</button></div>';
    $('quizResult').innerHTML = html;
  }
  function renderQuizView() {
    var qz = state.quiz;
    if (qz.phase === 'run' && !qz.questions.length) qz.phase = 'start';
    $('quizStart').classList.toggle('hidden', qz.phase !== 'start');
    $('quizRun').classList.toggle('hidden', qz.phase !== 'run');
    $('quizResult').classList.toggle('hidden', qz.phase !== 'result');
    if (qz.phase === 'run') renderQuizRun();
    else if (qz.phase === 'result') renderQuizResult();
    else renderQuizStart();
  }

  /* ---------- apply view ---------- */
  function accentForLinks(links) {
    var ids = links || [];
    for (var i = 0; i < ids.length; i++) {
      var p = pointMap[ids[i]];
      if (p && moduleMap[p.module]) return moduleMap[p.module].color;
    }
    return '#1D5CFF';
  }
  function renderApply() {
    var tab = state.applyTab === 'essay' ? 'essay' : 'case';
    state.applyTab = tab;
    Array.prototype.forEach.call(document.querySelectorAll('#view-apply [data-apply]'), function (btn) {
      var on = btn.getAttribute('data-apply') === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
      btn.setAttribute('tabindex', on ? '0' : '-1');
    });
    var panel = $('applyPanel');
    panel.setAttribute('aria-labelledby', tab === 'essay' ? 'tabEssays' : 'tabCases');
    if (tab === 'case') {
      panel.innerHTML = '<div class="apply-list">' + DATA.caseTemplates.map(function (c, i) {
        return '<details class="apply-card" style="--module-accent:' + esc(accentForLinks(c.links)) + '"' + (i === 0 ? ' open' : '') + '>' +
          '<summary><h3><span class="apply-index">CASE ' + pad2(i + 1) + '</span>' + esc(c.title) + '</h3><span class="apply-plus" aria-hidden="true">+</span></summary>' +
          '<div class="apply-body">' +
            '<p class="apply-signal"><b>题干信号：</b>' + esc(c.signal) + '</p>' +
            '<span class="apply-block-label">答题骨架</span><ol class="apply-skeleton">' + (c.skeleton || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
            '<span class="apply-block-label">必写关键词</span><div class="apply-keywords">' + (c.keywords || []).map(function (k) { return '<span class="apply-key">' + esc(k) + '</span>'; }).join('') + '</div>' +
            '<p class="apply-example"><b>真题落点：</b>' + esc(c.example) + '</p>' +
            ((c.links && c.links.length) ? '<div class="apply-links"><span class="apply-block-label">回到精讲</span>' + linkChips(c.links) + '</div>' : '') +
          '</div>' +
        '</details>';
      }).join('') + '</div>';
    } else {
      panel.innerHTML = '<div class="apply-list">' + DATA.essayDirections.map(function (e, i) {
        return '<details class="apply-card" style="--module-accent:' + esc(accentForLinks(e.links)) + '"' + (i === 0 ? ' open' : '') + '>' +
          '<summary><h3><span class="apply-index">ESSAY ' + pad2(i + 1) + '</span>' + esc(e.title) + '</h3><span class="apply-plus" aria-hidden="true">+</span></summary>' +
          '<div class="apply-body">' +
            '<p class="apply-signal"><b>押题依据：</b>' + esc(e.anchor) + '</p>' +
            '<span class="apply-block-label">可以套的题目</span><div class="apply-keywords">' + (e.examples || []).map(function (x) { return '<span class="apply-key">' + esc(x) + '</span>'; }).join('') + '</div>' +
            '<span class="apply-block-label">四个写作着力点</span><div class="essay-points">' + (e.points || []).map(function (pt) {
              return '<div class="essay-point"><h4>' + esc(pt.title) + '</h4><p><b>关键词：</b>' + esc(pt.keywords) + '</p><p><b>项目素材：</b>' + esc(pt.project) + '</p></div>';
            }).join('') + '</div>' +
            '<p class="apply-block-label">一句话立意</p><p class="essay-sentence">「' + esc(e.sentence) + '」</p>' +
            ((e.links && e.links.length) ? '<div class="apply-links"><span class="apply-block-label">回炉精讲</span>' + linkChips(e.links) + '</div>' : '') +
          '</div>' +
        '</details>';
      }).join('') + '</div>';
    }
  }

  /* ---------- global search ---------- */
  var searchIndex = [];
  function addSearch(type, label, id, title, desc, fields) {
    searchIndex.push({
      type: type, label: label, id: id, title: title, desc: desc,
      hay: [id, title, desc].concat(fields || []).join(' ').toLowerCase()
    });
  }
  function buildSearchIndex() {
    DATA.points.forEach(function (p) {
      addSearch('point', '精讲', p.id, p.title, p.plain, [
        p.level, (p.tags || []).join(' '), (p.core || []).join(' '), (p.pitfalls || []).join(' '), p.exam, p.mnemonic,
        p.analogy, p.detail || '', p.example || '', (p.compare || []).map(function (c) { return c.k + ' ' + c.v; }).join(' '),
        p.quiz.q, (p.quiz.options || []).join(' '), p.quiz.explain
      ]);
    });
    DATA.cards.forEach(function (c) {
      addSearch('card', '速记卡', c.id, c.id + '｜' + c.question, c.answer, [c.group, c.groupTitle, c.score, c.trap, c.exam]);
    });
    DATA.formulas.forEach(function (f) {
      addSearch('formula', '公式', f.id, f.title, f.formula + ' · ' + f.when, [f.example, f.trap, (f.links || []).join(' ')]);
    });
    DATA.confusions.forEach(function (c) {
      addSearch('confusion', '易混', c.id, c.title, c.key, [c.a, c.b, c.trap, (c.links || []).join(' ')]);
    });
    DATA.caseTemplates.forEach(function (c) {
      addSearch('case', '案例', c.id, c.title, c.signal + ' · ' + c.example, [(c.skeleton || []).join(' '), (c.keywords || []).join(' '), (c.links || []).join(' ')]);
    });
    DATA.essayDirections.forEach(function (e) {
      addSearch('essay', '论文', e.id, e.title, e.anchor + ' · ' + (e.examples || []).join('；'), [(e.points || []).map(function (p) { return p.title + ' ' + p.keywords + ' ' + p.project; }).join(' '), e.sentence, (e.links || []).join(' ')]);
    });
    DATA.vocab.forEach(function (v) {
      addSearch('vocab', '英语', v.id, v.en, v.zh, ['词汇', '专业英语']);
    });
  }
  function renderSearchResults() {
    var q = String(state.searchQuery || '').trim();
    var box = $('searchResults');
    if (!box) return;
    if (!q) {
      box.innerHTML = '<div class="search-empty"><strong>搜一个你正在学的词</strong>共 ' + searchIndex.length + ' 条索引：知识点、速记卡、公式、易混对比、案例模板、论文方向与英语词。</div>';
      return;
    }
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = [];
    for (var i = 0; i < searchIndex.length; i++) {
      var item = searchIndex[i];
      if (terms.every(function (t) { return item.hay.indexOf(t) !== -1; })) shown.push({ item: item, si: i });
      if (shown.length >= 24) break;
    }
    if (!shown.length) {
      box.innerHTML = '<div class="search-empty"><strong>没有找到“' + esc(q) + '”</strong>换成更短的关键词，或试试“缓存”“ATAM”“CQRS”“大模型幻觉”“DFD”。</div>';
      return;
    }
    box.innerHTML = shown.map(function (row) {
      var it = row.item;
      return '<button type="button" class="search-result" data-si="' + row.si + '">' +
        '<span class="sr-type ' + esc(it.type) + '">' + esc(it.label) + '</span>' +
        '<span class="sr-title">' + esc(it.title) + '</span>' +
        '<span class="sr-desc">' + esc(it.desc) + '</span>' +
      '</button>';
    }).join('');
  }
  function openSearch() {
    var dialog = $('searchDialog');
    if (!dialog) return;
    if (dialog.open) return;
    state.searchQuery = '';
    var input = $('globalSearch'); if (input) { input.value = ''; }
    renderSearchResults();
    if (typeof dialog.showModal === 'function') {
      try { dialog.showModal(); } catch (err) { dialog.setAttribute('open', ''); }
    } else { dialog.setAttribute('open', ''); }
    window.setTimeout(function () { if (input) input.focus(); }, 30);
  }
  function closeSearch() {
    var dialog = $('searchDialog');
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) { try { dialog.close(); } catch (err) { dialog.removeAttribute('open'); } }
    else dialog.removeAttribute('open');
  }
  function openSearchItem(item) {
    if (item.type === 'point') { openPoint(item.id, true); }
    else if (item.type === 'card') {
      var idx = DATA.cards.findIndex(function (c) { return c.id === item.id; });
      state.cardsMode = 'cards'; state.cardModule = 'all'; state.cardStatus = 'all';
      state.cardIndex = idx < 0 ? 0 : idx; state.cardFlipped = true;
      go('#/cards');
    } else if (item.type === 'formula') {
      var f = DATA.formulas.find(function (x) { return x.id === item.id; });
      state.sheetQuery = f ? f.title : '';
      go('#/sheet');
    } else if (item.type === 'confusion') {
      var c = DATA.confusions.find(function (x) { return x.id === item.id; });
      state.sheetQuery = c ? c.title : '';
      go('#/sheet');
    } else if (item.type === 'case' || item.type === 'essay') {
      state.applyTab = item.type === 'case' ? 'case' : 'essay';
      go('#/apply/' + state.applyTab);
    } else if (item.type === 'vocab') {
      state.cardsMode = 'vocab'; state.revealedVocab[item.id] = true;
      go('#/cards');
    }
    closeSearch();
  }

  /* ---------- routing & rendering ---------- */
  function parseHash() {
    var raw = String(window.location.hash || '').replace(/^#\/?/, '');
    var parts;
    try { parts = raw.split('/').map(function (x) { return decodeURIComponent(x); }); }
    catch (err) { parts = raw.split('/'); }
    var view = parts[0];
    if (views.indexOf(view) === -1) view = 'home';
    return { view: view, module: parts[1] || null, point: parts[2] || null, tab: parts[1] || null };
  }
  function currentHash() {
    if (state.view === 'points') return state.activeModule && state.activePoint ? ('#/points/' + state.activeModule + '/' + state.activePoint) : (state.activeModule ? '#/points/' + state.activeModule : '#/home');
    if (state.view === 'cards') return state.cardModule === 'all' ? '#/cards' : ('#/cards/' + state.cardModule);
    if (state.view === 'sheet') return '#/sheet';
    if (state.view === 'quiz') return '#/quiz';
    if (state.view === 'apply') return '#/apply/' + state.applyTab;
    return '#/home';
  }
  function syncHash() {
    var h = currentHash();
    if (window.location.hash !== h) {
      try { history.replaceState(null, '', h); } catch (err) { window.location.hash = h; }
    }
  }
  function go(hash) {
    if (window.location.hash === hash) handleHash();
    else window.location.hash = hash;
  }
  function render() {
    views.forEach(function (v) {
      var el = $('view-' + v);
      if (el) el.classList.toggle('hidden', v !== state.view);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-item[data-view]'), function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-view') === state.view);
      if (btn.getAttribute('data-view') === state.view) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
    if (state.view === 'home') renderHome();
    else if (state.view === 'points') renderPoints();
    else if (state.view === 'cards') renderCards();
    else if (state.view === 'sheet') renderSheet();
    else if (state.view === 'quiz') renderQuizView();
    else if (state.view === 'apply') renderApply();
    updateProgressUI();
    if (state.view !== 'home') syncHash();
    else if (window.location.hash !== '#/home') { try { history.replaceState(null, '', '#/home'); } catch (err) {} }
  }
  function handleHash() {
    if (window.location.hash === '#main') return;
    var route = parseHash();
    var view = route.view;
    if (view === 'points') {
      var mod = (route.module && moduleMap[route.module]) ? route.module : ((state.activeModule && moduleMap[state.activeModule]) ? state.activeModule : 'm7');
      state.activeModule = mod;
      var explicit = (route.point && pointMap[route.point] && pointMap[route.point].module === mod) ? route.point : null;
      if (explicit) {
        var visible = filteredPoints(mod);
        if (!visible.some(function (p) { return p.id === explicit; })) { state.level = 'all'; state.status = 'all'; }
        if (state.activePoint !== explicit) state.pointQuiz = null;
        state.activePoint = explicit;
      } else {
        var list = filteredPoints(mod);
        if (!list.length) state.activePoint = null;
        else if (!state.activePoint || !list.some(function (p) { return p.id === state.activePoint; })) { state.activePoint = list[0].id; state.pointQuiz = null; }
      }
    } else if (view === 'cards') {
      if (route.module && route.module !== 'all') {
        if (DATA.cards.some(function (c) { return c.module === route.module; })) state.cardModule = route.module;
      } else if (route.module === 'all') state.cardModule = 'all';
    } else if (view === 'apply') {
      if (route.tab === 'case' || route.tab === 'essay') state.applyTab = route.tab;
    }
    state.view = view;
    render();
    try { window.scrollTo(0, 0); } catch (err) {}
  }

  /* ---------- events ---------- */
  function bindEvents() {
    /* static home buttons */
    $('startTodayBtn').addEventListener('click', function () {
      var target = p0Points.find(function (p) { return pointStatus(p.id) !== 'mastered'; }) || p0Points[0];
      if (target) openPoint(target.id, true);
    });
    $('heroShuffleBtn').addEventListener('click', function () {
      var list = DATA.cards;
      if (!list.length) return;
      state.cardsMode = 'cards'; state.cardModule = 'all'; state.cardStatus = 'all';
      state.cardIndex = Math.floor(Math.random() * list.length); state.cardFlipped = false;
      go('#/cards');
      toast('随机抽到一张：' + list[state.cardIndex].id);
    });
    $('dailyNextBtn').addEventListener('click', function () { nextDaily(); toast('今日一考点已换一张'); });
    $('dailyOpenBtn').addEventListener('click', function () { if (state.dailyId) openPoint(state.dailyId, true); });

    /* reset progress with confirmation */
    $('resetBtn').addEventListener('click', function () {
      if (!window.confirm('确定要清空全部学习进度吗？\n包括：精讲掌握状态、131 张卡片记录、自测成绩与错题本。此操作不可撤销。')) return;
      progress = defaultProgress();
      try { window.localStorage.removeItem(STORAGE_KEY); } catch (err) {}
      state.quiz.phase = 'start'; state.quiz.questions = []; state.quiz.answers = []; state.quiz.selected = null; state.quiz.idx = 0;
      state.cardFlipped = false; state.pointQuiz = null;
      render();
      toast('学习进度已清空，可以重新出发');
    });

    /* module cards & sprint cards */
    $('moduleGrid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-module]');
      if (!btn) return;
      var mid = btn.getAttribute('data-module');
      if (!moduleMap[mid]) return;
      state.activeModule = mid; state.level = 'all'; state.status = 'all'; state.pointQuiz = null;
      state.activePoint = firstPointOf(mid);
      go(state.activePoint ? pointHash(state.activePoint) : ('#/points/' + mid));
    });
    $('sprintGrid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-point]');
      if (btn) openPoint(btn.getAttribute('data-point'), true);
    });

    /* points view controls */
    $('levelFilter').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-level]');
      if (!btn) return;
      state.level = btn.getAttribute('data-level');
      state.pointQuiz = null;
      refreshPoints();
    });
    $('statusFilter').addEventListener('change', function (e) {
      state.status = e.target.value; state.pointQuiz = null; refreshPoints();
    });
    $('mobileModuleSelect').addEventListener('change', function (e) {
      var mid = e.target.value;
      if (!moduleMap[mid]) return;
      state.activeModule = mid; state.level = 'all'; state.status = 'all'; state.pointQuiz = null;
      state.activePoint = firstPointOf(mid);
      go(state.activePoint ? pointHash(state.activePoint) : ('#/points/' + mid));
    });
    $('mobilePointSelect').addEventListener('change', function (e) {
      var id = e.target.value; if (!pointMap[id]) return;
      if (id !== state.activePoint) state.pointQuiz = null;
      state.activePoint = id;
      var p = pointMap[id]; state.activeModule = p.module;
      go(pointHash(id));
    });

    /* cards */
    $('modeCards').addEventListener('click', function () { state.cardsMode = 'cards'; refreshCards(); });
    $('modeVocab').addEventListener('click', function () { state.cardsMode = 'vocab'; renderCards(); });
    $('cardModuleFilter').addEventListener('change', function (e) {
      state.cardModule = e.target.value; state.cardIndex = 0; state.cardFlipped = false; refreshCards();
    });
    $('cardStatusFilter').addEventListener('change', function (e) {
      state.cardStatus = e.target.value; state.cardIndex = 0; state.cardFlipped = false; refreshCards();
    });
    $('flashCard').addEventListener('click', toggleFlip);
    $('cardFlipBtn').addEventListener('click', toggleFlip);
    $('prevCardBtn').addEventListener('click', function () { moveCard(-1); });
    $('nextCardBtn').addEventListener('click', function () { moveCard(1); });
    $('randomCardBtn').addEventListener('click', randomCard);
    $('cardKnownBtn').addEventListener('click', function () { markCard('known'); });
    $('cardAgainBtn').addEventListener('click', function () { markCard('again'); });
    $('vocabGrid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vocab]'); if (!btn) return;
      var id = btn.getAttribute('data-vocab');
      if (state.revealedVocab[id]) delete state.revealedVocab[id]; else state.revealedVocab[id] = true;
      renderVocab();
    });
    $('vocabRevealAll').addEventListener('click', function () {
      if (state.vocabAll) {
        state.revealedVocab = Object.create(null); state.vocabAll = false;
      } else {
        DATA.vocab.forEach(function (v) { state.revealedVocab[v.id] = true; }); state.vocabAll = true;
      }
      renderVocab();
    });

    /* sheet */
    $('sheetFilter').addEventListener('input', function (e) { state.sheetQuery = e.target.value; renderSheetResults(); });

    /* quiz */
    $('quizModuleFilter').addEventListener('change', function (e) { state.quiz.module = e.target.value; renderQuizStart(); });
    $('quizStartBtn').addEventListener('click', startQuiz);
    $('quizRun').addEventListener('click', function (e) {
      var opt = e.target.closest('[data-quiz-opt]');
      if (opt) { pickQuizOption(Number(opt.getAttribute('data-quiz-opt'))); return; }
      if (e.target.closest('[data-quiz-next]')) nextQuizQuestion();
    });
    $('quizResult').addEventListener('click', function (e) {
      if (e.target.closest('[data-quiz-again]')) { startQuiz(); return; }
      if (e.target.closest('[data-quiz-home]')) {
        state.quiz.phase = 'start'; state.quiz.questions = []; state.quiz.answers = []; state.quiz.selected = null; state.quiz.idx = 0;
        renderQuizView();
      }
    });

    /* apply tabs */
    $('view-apply').addEventListener('click', function (e) {
      var tab = e.target.closest('[data-apply]');
      if (!tab) return;
      var which = tab.getAttribute('data-apply');
      if (which !== 'case' && which !== 'essay') return;
      if (state.applyTab === which && state.view === 'apply') { renderApply(); return; }
      state.applyTab = which;
      go('#/apply/' + which);
    });

    /* navigation & point actions (delegated) */
    document.addEventListener('click', function (e) {
      var skip = e.target.closest('.skip-link');
      if (skip) {
        e.preventDefault();
        var main = $('main'); if (main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); if (main.scrollIntoView) main.scrollIntoView(); }
        return;
      }
      var viewBtn = e.target.closest('[data-view]');
      if (viewBtn) {
        var v = viewBtn.getAttribute('data-view');
        if (v === 'home') go('#/home');
        else if (v === 'points') {
          ensureActivePoint();
          go(state.activePoint ? pointHash(state.activePoint) : (state.activeModule ? '#/points/' + state.activeModule : '#/points/m7'));
        } else if (v === 'cards') go(currentHashFor('cards'));
        else if (v === 'sheet') go('#/sheet');
        else if (v === 'quiz') go('#/quiz');
        else if (v === 'apply') go('#/apply/' + state.applyTab);
        return;
      }
      var pointLink = e.target.closest('[data-point-link]');
      if (pointLink) { openPoint(pointLink.getAttribute('data-point-link'), true); return; }
      var railMod = e.target.closest('[data-rail-module]');
      if (railMod) {
        var mid = railMod.getAttribute('data-rail-module');
        if (!moduleMap[mid]) return;
        if (mid !== state.activeModule) {
          state.activeModule = mid; state.level = 'all'; state.status = 'all'; state.pointQuiz = null;
          state.activePoint = firstPointOf(mid);
        }
        go(state.activePoint ? pointHash(state.activePoint) : ('#/points/' + mid));
        return;
      }
      var railPoint = e.target.closest('[data-rail-point]');
      if (railPoint) {
        var pid = railPoint.getAttribute('data-rail-point');
        if (!pointMap[pid]) return;
        if (state.activePoint !== pid) state.pointQuiz = null;
        state.activePoint = pid;
        go(pointHash(pid));
        return;
      }
      var statusBtn = e.target.closest('[data-point-status]');
      if (statusBtn) { togglePointStatus(statusBtn.getAttribute('data-point-status')); return; }
      var pOpt = e.target.closest('[data-point-opt]');
      if (pOpt) {
        var p = state.activePoint ? pointMap[state.activePoint] : null;
        if (!p) return;
        if (state.pointQuiz && state.pointQuiz.pointId === p.id) return;
        var choice = Number(pOpt.getAttribute('data-point-opt'));
        state.pointQuiz = { pointId: p.id, choice: choice };
        renderPoints();
        updateProgressUI();
        var fb = document.querySelector('#pointDetail .quiz-feedback');
        if (fb && fb.scrollIntoView) fb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      var pNav = e.target.closest('[data-point-nav]');
      if (pNav) {
        var target = pNav.getAttribute('data-point-nav');
        if (target && pointMap[target]) { state.pointQuiz = null; state.activePoint = target; go(pointHash(target)); }
        return;
      }
      var searchItem = e.target.closest('[data-si]');
      if (searchItem) {
        var si = Number(searchItem.getAttribute('data-si'));
        if (searchIndex[si]) openSearchItem(searchIndex[si]);
        return;
      }
    });

    /* search dialog */
    $('searchOpen').addEventListener('click', openSearch);
    $('searchClose').addEventListener('click', closeSearch);
    $('searchDialog').addEventListener('click', function (e) { if (e.target === this) closeSearch(); });
    $('globalSearch').addEventListener('input', function (e) { state.searchQuery = e.target.value; renderSearchResults(); });
    $('searchSuggest').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-q]'); if (!btn) return;
      state.searchQuery = btn.getAttribute('data-q');
      var input = $('globalSearch'); if (input) { input.value = state.searchQuery; input.focus(); }
      renderSearchResults();
    });

    /* keyboard: search & flashcards */
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      var tag = t && t.tagName ? t.tagName.toLowerCase() : '';
      var editing = tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable);
      var dialog = $('searchDialog');
      var dialogOpen = dialog && (dialog.open || dialog.hasAttribute('open'));
      if (!dialogOpen) {
        if ((e.key === '/' && !editing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
          e.preventDefault(); openSearch(); return;
        }
      }
      if (state.view === 'cards' && state.cardsMode === 'cards' && !editing && !dialogOpen) {
        var onFlash = t && t.closest && t.closest('#flashCard');
        var interactive = t && t.closest && t.closest('button, a, summary, input, select, textarea');
        if (onFlash || !interactive) {
          if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); toggleFlip(); return; }
          if (e.key === 'ArrowRight') { e.preventDefault(); moveCard(1); return; }
          if (e.key === 'ArrowLeft') { e.preventDefault(); moveCard(-1); return; }
        }
      }
    });
  }
  function currentHashFor(view) {
    if (view === 'cards') return state.cardModule === 'all' ? '#/cards' : '#/cards/' + state.cardModule;
    if (view === 'points') return state.activePoint ? pointHash(state.activePoint) : '#/points';
    return '#/' + view;
  }

  /* ---------- startup ---------- */
  function initStatic() {
    setText('factPoints', DATA.points.length);
    setText('factP0', p0Points.length);
    setText('factCards', DATA.cards.length);
    setText('factQuiz', DATA.quizBank.length);
    setText('modeCardCount', DATA.cards.length);
    setText('modeVocabCount', DATA.vocab.length);
    setText('caseCountBadge', DATA.caseTemplates.length);
    setText('essayCountBadge', DATA.essayDirections.length);
    setText('formulaCount', DATA.formulas.length);
    setText('confusionCount', DATA.confusions.length);
  }
  function init() {
    initStatic();
    buildSearchIndex();
    bindEvents();
    window.addEventListener('hashchange', handleHash);
    if (!window.location.hash || !/^#\/(home|points|cards|sheet|quiz|apply)(\/|$)/.test(window.location.hash)) {
      try { history.replaceState(null, '', '#/home'); } catch (err) {}
    }
    handleHash();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
