/* Письмена Нооум-Соэн — игровая логика, отрисовка знаков, звук и сохранение. */
(function () {
  'use strict';

  const {
    CATEGORY_ORDER, CATEGORIES, GLYPHS, GLYPH_ORDER, CHAPTERS, LEVELS,
    WORKSHOP_PRESETS, TOTAL_STARS
  } = window;

  const STORE_KEY = 'nooum_soen_save_v2';
  const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const main = $('#main');
  const topbar = $('#topbar');
  const modal = $('#modal');
  const modalCard = $('.modal-card', modal);
  const modalContent = $('#modal-content');
  const toastEl = $('#toast');
  const homeScreen = $('#screen-home');
  const gameScreen = $('#screen-game');
  const workshopScreen = $('#screen-workshop');
  const gameRoot = $('#game-root');
  const workshopRoot = $('#workshop-root');

  /* ───────────────────────────── Сохранение ───────────────────────────── */

  function defaultState() {
    return { completed: {}, practice: {}, soundOn: true, tutorialSeen: false, lastPlayed: null };
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      if (parsed.completed && typeof parsed.completed === 'object') {
        for (const [key, value] of Object.entries(parsed.completed)) {
          const id = Number(key);
          if (!Number.isInteger(id) || !LEVELS[id] || !value) continue;
          const stars = Math.max(0, Math.min(3, Number(value.stars) || 0));
          base.completed[id] = {
            stars,
            attempts: Math.max(1, Number(value.attempts) || 1),
            bestAt: Number(value.bestAt) || Date.now()
          };
        }
      }
      if (parsed.practice && typeof parsed.practice === 'object') {
        for (const [key, value] of Object.entries(parsed.practice)) {
          if (!GLYPHS[key]) continue;
          const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
          if (pct > 0) base.practice[key] = pct;
        }
      }
      base.soundOn = parsed.soundOn !== false;
      base.tutorialSeen = Boolean(parsed.tutorialSeen);
      base.lastPlayed = Number.isInteger(parsed.lastPlayed) ? parsed.lastPlayed : null;
    } catch (err) {
      /* повреждённое сохранение не должно ломать игру */
    }
    return base;
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (err) {
      /* приватный режим — играем без сохранения */
    }
  }

  let state = loadState();

  const isUnlocked = (id) => id === 0 || Boolean(state.completed[id - 1]);
  const isCompleted = (id) => Boolean(state.completed[id]);
  const completedCount = () => LEVELS.filter((l) => isCompleted(l.id)).length;
  const totalEarnedStars = () => LEVELS.reduce((sum, l) => sum + (state.completed[l.id]?.stars || 0), 0);
  const firstIncompleteId = () => {
    const next = LEVELS.find((l) => !isCompleted(l.id));
    return next ? next.id : -1;
  };

  /* ───────────────────────────── Утилиты ───────────────────────────── */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seededShuffle(list, seed) {
    const arr = list.slice();
    const rnd = mulberry32(seed);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ───────────────────────────── Иконки и знаки ───────────────────────────── */

  const ICONS = {
    book: '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H10C11.1 4 12 4.9 12 6V20C12 19.4 11.4 19 10.8 19H5.5C4.7 19 4 18.3 4 17.5V5.5Z"/><path d="M20 5.5C20 4.7 19.3 4 18.5 4H14C12.9 4 12 4.9 12 6V20C12 19.4 12.6 19 13.2 19H18.5C19.3 19 20 18.3 20 17.5V5.5Z"/>',
    dict: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>',
    muted: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m16.5 9.5 5 5M21.5 9.5l-5 5"/>',
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9h5v-6h4v6h5v-9"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.6 2.6 0 1 1 3.8 2.3c-.9.5-1.4 1-1.4 2"/><path d="M12 17h.01"/>',
    arrowLeft: '<path d="M20 12H5"/><path d="m11 6-6 6 6 6"/>',
    arrowRight: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    check: '<path d="m5 12.5 4.2 4.2L19 6.8"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6"/>',
    download: '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
    quill: '<path d="M20 4c-7 1-12 6-13.5 13.5L4 21"/><path d="M20 4c0 6-4.5 11-11 12"/><path d="M9 14.5 7 21"/>',
    seal: '<circle cx="12" cy="9.5" r="5"/><path d="M9.5 9.5 11 11l2.5-3"/><path d="m8 14-1.5 6 5.5-2.5 5.5 2.5L16 14"/>',
    spark: '<path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/>'
  };

  function icon(name, cls = 'icon') {
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
  }

  function starIcon(filled, cls = '') {
    return `<svg class="icon star ${filled ? 'is-filled' : 'is-empty'} ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.4 14.5 8.7l5.8.8-4.2 4 1 5.8-5.1-2.8-5.1 2.8 1-5.8-4.2-4 5.8-.8L12 3.4Z" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }

  function starRow(count, max = 3, cls = '') {
    let html = '';
    for (let i = 0; i < max; i++) html += starIcon(i < count, cls);
    return `<span class="star-row ${cls}" aria-label="${count} из ${max} звёзд">${html}</span>`;
  }

  function renderGlyph(id, opts = {}) {
    const g = GLYPHS[id];
    if (!g) return '';
    const animate = Boolean(opts.animate) && !REDUCED_MOTION;
    const paths = g.paths.map((d, i) => `<path d="${d}" pathLength="1" style="--i:${i}"/>`).join('');
    const dots = (g.dots || []).map(([cx, cy, r], i) => `<circle class="g-dot" cx="${cx}" cy="${cy}" r="${r}" style="--i:${g.paths.length + i}"/>`).join('');
    return `<svg class="glyph-svg ${animate ? 'glyph-draw' : ''} ${opts.cls || ''}" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}${dots}</svg>`;
  }

  function brandMark() {
    return `<svg class="brand-mark-svg" viewBox="0 0 44 44" aria-hidden="true" focusable="false"><circle cx="22" cy="22" r="15.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="82 16" transform="rotate(-58 22 22)"/><circle cx="22" cy="22" r="4" fill="currentColor"/><path d="M22 36.5v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  }

  /* ───────────────────────────── Звук ───────────────────────────── */

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.ambient = null;
      this.enabled = true;
      this.fadedIn = false;
    }

    ensure() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      let ctx;
      try { ctx = new AC(); } catch (err) { return; }
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);

      const amb = ctx.createGain();
      amb.gain.value = 1;
      amb.connect(this.master);
      this.ambient = amb;

      /* Низкий гул пустыни */
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 360;
      lowpass.Q.value = 0.6;
      lowpass.connect(amb);
      [[55, 'sine', 0.055, -4], [110.3, 'triangle', 0.028, 5], [164.8, 'sine', 0.018, -7]].forEach(([freq, type, vol, detune]) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const gain = ctx.createGain();
        gain.gain.value = vol;
        osc.connect(gain);
        gain.connect(lowpass);
        osc.start();
      });
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.045;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(lowpass.frequency);
      lfo.start();

      /* Ветер: отфильтрованный коричневый шум */
      const len = Math.floor(ctx.sampleRate * 3);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 470;
      band.Q.value = 0.65;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.1;
      noise.connect(band);
      band.connect(windGain);
      windGain.connect(amb);
      noise.start();
      const windLfo = ctx.createOscillator();
      windLfo.frequency.value = 0.07;
      const windLfoGain = ctx.createGain();
      windLfoGain.gain.value = 0.04;
      windLfo.connect(windLfoGain);
      windLfoGain.connect(windGain.gain);
      windLfo.start();
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    fade(target) {
      if (!this.ctx || !this.master) return;
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(target, t, 0.35);
    }

    setEnabled(on) {
      this.enabled = Boolean(on);
      if (this.enabled) {
        this.ensure();
        this.resume();
        if (this.ctx) {
          this.fadedIn = true;
          this.fade(0.85);
        }
      } else if (this.ctx) {
        this.fade(0);
      }
    }

    unlock() {
      if (!this.enabled) return;
      this.ensure();
      this.resume();
      if (this.ctx && !this.fadedIn) {
        this.fadedIn = true;
        this.fade(0.85);
      }
    }

    tone(freq, dur = 0.16, type = 'sine', vol = 0.1, delay = 0, slideTo = null) {
      if (!this.enabled || !this.ctx) return;
      const ctx = this.ctx;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    }

    click() { this.unlock(); this.tone(520, 0.055, 'sine', 0.05); }
    remove() { this.unlock(); this.tone(210, 0.16, 'triangle', 0.08, 0, 130); }
    place(step = 0) {
      this.unlock();
      const scale = [293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
      const freq = scale[step % scale.length];
      this.tone(freq, 0.42, 'triangle', 0.11);
      this.tone(freq * 2, 0.2, 'sine', 0.035, 0.01);
    }
    hint() { this.unlock(); this.tone(880, 0.34, 'sine', 0.045); this.tone(1174.7, 0.6, 'sine', 0.028, 0.11); }
    error() { this.unlock(); this.tone(146.8, 0.32, 'triangle', 0.08, 0, 98); this.tone(110, 0.3, 'sine', 0.07, 0.02, 82); }
    success() {
      this.unlock();
      this.tone(146.8, 1.2, 'sine', 0.07);
      [293.66, 369.99, 440, 587.33, 739.99, 880].forEach((f, i) => {
        this.tone(f, 0.95, 'triangle', 0.075, i * 0.105);
        this.tone(f, 0.55, 'sine', 0.025, i * 0.105);
      });
    }
    sealThump() { this.unlock(); this.tone(120, 0.25, 'sine', 0.1, 0, 70); this.tone(330, 0.12, 'triangle', 0.04, 0.03); }
  }

  const sound = new SoundEngine();
  sound.enabled = state.soundOn;

  let toastTimer = null;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2800);
  }

  /* ───────────────────────────── Сцена и главный экран ───────────────────────────── */

  function initScene() {
    const stars = $('#stars');
    if (!stars) return;
    const rnd = mulberry32(15122026);
    let html = '';
    for (let i = 0; i < 150; i++) {
      const x = (rnd() * 1440).toFixed(1);
      const y = (rnd() * 660).toFixed(1);
      const r = (0.45 + rnd() * 1.35).toFixed(2);
      const o = (0.22 + rnd() * 0.62).toFixed(2);
      const roll = rnd();
      const col = roll < 0.16 ? '#ffd8a8' : roll < 0.34 ? '#a9e5f5' : '#f5f1ff';
      html += `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity="${o}"/>`;
      if (i % 19 === 0) {
        const s = 4 + rnd() * 4;
        html += `<path d="M ${x - s} ${y} H ${Number(x) + s} M ${x} ${y - s} V ${Number(y) + s}" stroke="${col}" stroke-width="0.9" opacity=".55" stroke-linecap="round"/>`;
      }
    }
    stars.innerHTML = html;
  }

  function renderTopbar() {
    const screen = currentScreen;
    const onHome = screen === 'home';
    const bookBtn = (screen === 'game' || (onHome && completedCount() > 0))
      ? `<button class="top-btn" type="button" data-action="open-book" data-tab="songs" aria-label="Книга Песен">${icon('book')}<span>Книга</span></button>`
      : '';
    const howtoBtn = (screen === 'home' || screen === 'game')
      ? `<button class="top-btn" type="button" data-action="open-howto" aria-label="Как играть">${icon(onHome ? 'help' : 'seal')}<span>${onHome ? 'Как играть' : 'Правила'}</span></button>`
      : '';
    const dictBtn = `<button class="top-btn" type="button" data-action="open-dictionary" aria-label="Словарь знаков">${icon('dict')}<span>Словарь</span></button>`;
    const soundBtn = `<button class="top-btn sound-btn ${state.soundOn ? 'is-on' : ''}" type="button" data-action="toggle-sound" aria-label="${state.soundOn ? 'Выключить звук' : 'Включить звук'}" aria-pressed="${state.soundOn}">${icon(state.soundOn ? 'sound' : 'muted')}<span>${state.soundOn ? 'Звук' : 'Тихо'}</span></button>`;
    const homeBtn = (screen === 'game' || screen === 'workshop')
      ? `<button class="top-btn" type="button" data-action="go-home" aria-label="На главный экран">${icon('home')}<span>Домой</span></button>`
      : '';
    const center = screen === 'game' && play ? renderTopProgress() : (screen === 'workshop' ? `<div class="top-progress top-progress-label">Мастерская писца</div>` : '');

    topbar.className = `topbar ${onHome ? 'is-home' : 'is-solid'}`;
    topbar.innerHTML = `
      <button class="brand" type="button" data-action="go-home" aria-label="Нооум-Соэн — на главный экран">
        ${brandMark()}
        <span class="brand-text"><span class="brand-name">Нооум-Соэн</span><span class="brand-sub">письмена</span></span>
      </button>
      ${center}
      <div class="top-actions">
        ${bookBtn}${dictBtn}${howtoBtn}${soundBtn}${homeBtn}
      </div>`;
  }

  function renderTopProgress() {
    const currentId = play.levelId;
    const pips = LEVELS.map((l) => {
      const done = isCompleted(l.id);
      const active = l.id === currentId;
      return `<span class="pip ${done ? 'is-done' : ''} ${active ? 'is-current' : ''}" title="Песнь ${l.number}: ${escapeHtml(l.title)}"></span>`;
    }).join('');
    return `<div class="top-progress" aria-label="Песнь ${currentId + 1} из ${LEVELS.length}">
      <span class="top-progress-text">Песнь ${currentId + 1} из ${LEVELS.length}</span>
      <span class="pips">${pips}</span>
    </div>`;
  }

  function renderHome() {
    const done = completedCount();
    const stars = totalEarnedStars();
    const cta = $('#hero-cta');
    const ctaLabel = $('#hero-cta-label');
    if (done >= LEVELS.length) {
      cta.dataset.action = 'open-book';
      cta.dataset.tab = 'songs';
      ctaLabel.textContent = 'Открыть Книгу Песен';
    } else {
      cta.dataset.action = 'continue';
      delete cta.dataset.tab;
      ctaLabel.textContent = done === 0 ? 'Начать путь писца' : 'Продолжить путь';
    }

    const stats = $('#hero-stats');
    if (done === 0) {
      stats.innerHTML = `
        <div class="stat-chips">
          <span class="stat-chip"><b>9</b> песен</span>
          <span class="stat-chip"><b>3</b> главы</span>
          <span class="stat-chip"><b>32</b> знака</span>
          <span class="stat-chip"><b>5</b> категорий</span>
        </div>`;
    } else {
      const pct = Math.round((done / LEVELS.length) * 100);
      stats.innerHTML = `
        <div class="hero-progress">
          <div class="hero-progress-head">
            <span>Книга Песен · восстановлено <b>${done}</b> из ${LEVELS.length}</span>
            <span class="hero-stars">${stars} / ${TOTAL_STARS} ${starIcon(true)}</span>
          </div>
          <div class="bar"><i style="width:${pct}%"></i></div>
        </div>`;
    }

    const aiBox = $('#hero-ai-glyph');
    const weBox = $('#hero-we-glyph');
    if (aiBox) aiBox.innerHTML = renderGlyph('ai');
    if (weBox) weBox.innerHTML = renderGlyph('we');

    const hero = $('#hero-glyphs');
    if (hero) {
      const tokens = ['ya', 'see', 'sleep'];
      hero.innerHTML = tokens.slice().reverse().map((id, i) => `
        <div class="scroll-glyph" style="--d:${i}">
          <span class="scroll-glyph-art">${renderGlyph(id, { animate: true })}</span>
          <span class="scroll-glyph-name">${GLYPHS[id].name}</span>
        </div>`).join('');
    }
  }

  /* ───────────────────────────── Экраны и игровой процесс ───────────────────────────── */

  let currentScreen = 'home';
  let play = null;
  let modalState = { type: null, tab: 'songs', cat: 'all' };
  let lastFocus = null;
  let works = { tokens: [], filter: 'all' };

  function setScreen(name) {
    currentScreen = name;
    main.dataset.screen = name;
    homeScreen.hidden = name !== 'home';
    gameScreen.hidden = name !== 'game';
    workshopScreen.hidden = name !== 'workshop';
    document.body.classList.toggle('is-playing', name !== 'home');
    renderTopbar();
    if (name === 'home') renderHome();
    else if (name === 'game') renderGame();
    else renderWorkshop();
    window.scrollTo(0, 0);
  }

  function goHome() {
    closeModal();
    play = null;
    setScreen('home');
  }

  function startLevel(id) {
    const level = LEVELS[id];
    if (!level) return;
    if (!isUnlocked(id)) {
      toast('Сначала восстанови предыдущую песнь.');
      return;
    }
    closeModal();
    play = {
      levelId: id,
      board: Array(level.tokens.length).fill(null),
      paletteOrder: seededShuffle(level.palette, 911 + id * 137),
      mistakes: 0,
      hints: 0,
      solved: false,
      finishedStars: 0,
      wrongSlots: [],
      newSlot: null,
      message: null
    };
    state.lastPlayed = id;
    saveState();
    sound.click();
    setScreen('game');
  }

  function continueJourney() {
    const next = firstIncompleteId();
    if (next === -1) {
      sound.click();
      openBook('songs');
      return;
    }
    startLevel(next);
    if (!state.tutorialSeen) {
      state.tutorialSeen = true;
      saveState();
      setTimeout(() => {
        if (currentScreen === 'game' && play && play.levelId === next) openHowTo('first');
      }, 380);
    }
  }

  function calcStars(p) {
    return Math.max(0, 3 - p.mistakes - p.hints);
  }

  function getPlayMessage(level) {
    if (play.message) return play.message;
    const filled = play.board.filter(Boolean).length;
    if (play.solved) return { text: 'Песнь восстановлена. Печать легла ровно.', tone: 'ok' };
    if (filled === 0) return { text: 'Возьми первый знак из Чернильницы. Он ляжет в гнездо №1, у правого края.', tone: 'muted' };
    if (filled < level.tokens.length) return { text: 'Следующий знак ляжет левее. Читаем справа налево — от первого гнезда к последнему.', tone: 'muted' };
    return { text: 'Запись готова. Нажми «Запечатать», чтобы сверить её с Книгой.', tone: 'muted' };
  }

  function paletteTilesHtml(order) {
    return order.map((id) => {
      const g = GLYPHS[id];
      const c = CATEGORIES[g.cat];
      return `<button class="glyph-tile" type="button" data-action="place-glyph" data-glyph="${id}" style="--cat:${c.color}" aria-label="${escapeHtml(g.name)}. ${escapeHtml(c.title)}. ${escapeHtml(g.desc)}">
        <span class="glyph-tile-art">${renderGlyph(id)}</span>
        <span class="glyph-tile-name">${escapeHtml(g.name)}</span>
        <span class="glyph-tile-pip" aria-hidden="true"></span>
      </button>`;
    }).join('');
  }

  function bindInspect(root) {
    const line = $('#inspect-line', root);
    const text = $('#inspect-text', root);
    if (!line || !text) return;
    const base = 'Наведи или коснись знака, чтобы узнать его категорию.';
    $$('.glyph-tile', root).forEach((btn) => {
      const g = GLYPHS[btn.dataset.glyph];
      if (!g) return;
      const c = CATEGORIES[g.cat];
      const show = () => {
        line.style.setProperty('--cat', c.color);
        line.classList.add('is-active');
        text.textContent = `${c.title} · основа: ${c.frame}`;
      };
      const hide = () => {
        line.classList.remove('is-active');
        text.textContent = base;
      };
      btn.addEventListener('pointerenter', show);
      btn.addEventListener('pointerleave', hide);
      btn.addEventListener('focus', show);
      btn.addEventListener('blur', hide);
    });
  }

  function renderGame() {
    if (!play) return;
    const level = LEVELS[play.levelId];
    const chapter = CHAPTERS.find((c) => c.id === level.chapter);
    const N = level.tokens.length;
    const expected = level.tokens.slice().reverse();
    const filledCount = play.board.filter(Boolean).length;
    const stars = play.solved ? play.finishedStars : calcStars(play);
    const message = getPlayMessage(level);
    const active = document.activeElement;
    const focusGlyph = active && gameRoot.contains(active) && active.dataset.action === 'place-glyph' ? active.dataset.glyph : null;
    const hasNext = play.levelId < LEVELS.length - 1;

    const slots = expected.map((_, i) => {
      const id = play.board[i];
      const readingNo = N - i;
      if (!id) {
        return `<div class="slot empty" aria-label="Гнездо ${readingNo}, пусто">
          <span class="slot-corner">${readingNo}</span>
          <span class="slot-empty-ring" aria-hidden="true"></span>
          <span class="slot-name">пусто</span>
        </div>`;
      }
      const g = GLYPHS[id];
      const isNew = play.newSlot === i;
      const isWrong = play.wrongSlots.includes(i);
      return `<button class="slot filled ${isWrong ? 'is-wrong' : ''} ${isNew ? 'is-new' : ''}" type="button" data-action="remove-slot" data-slot="${i}" aria-label="Гнездо ${readingNo}: ${escapeHtml(g.name)}. Нажми, чтобы стереть">
        <span class="slot-corner" aria-hidden="true">${readingNo}</span>
        <span class="slot-glyph">${renderGlyph(id, { animate: isNew })}</span>
        <span class="slot-name">${escapeHtml(g.name)}</span>
      </button>`;
    }).join('');

    const readingTokens = [];
    for (let k = 0; k < N; k++) {
      const id = play.board[N - 1 - k];
      readingTokens.push(id
        ? `<span class="tr-token">${escapeHtml(GLYPHS[id].name)}</span>`
        : '<span class="tr-token is-empty">…</span>');
    }

    let actions = '';
    if (play.solved) {
      actions = `
        <button class="btn btn-ghost-dark" type="button" data-action="open-book" data-tab="songs">${icon('book')} В Книгу</button>
        <button class="btn btn-primary-ink" type="button" data-action="${hasNext ? 'next-level' : 'open-ending'}" ${hasNext ? `data-level="${play.levelId + 1}"` : ''}>${hasNext ? 'Следующая песнь' : 'Завершить путь'} ${icon('arrowLeft')}</button>`;
    } else {
      const hintCost = stars > 0 ? '<span class="btn-cost">−1 ★</span>' : '<span class="btn-cost">без потери ★</span>';
      actions = `
        <button class="btn btn-ghost-dark" type="button" data-action="clear-board" ${filledCount === 0 ? 'disabled' : ''}>Очистить</button>
        <button class="btn btn-ghost-dark" type="button" data-action="hint">Подсказка ${hintCost}</button>
        <button class="btn btn-primary-ink" type="button" data-action="seal-board" ${filledCount < N ? 'disabled' : ''}>Запечатать ${icon('seal')}</button>`;
    }

    gameRoot.innerHTML = `
      <div class="tablet-wrap">
        <article class="tablet" aria-labelledby="target-phrase">
          <span class="tablet-corner tl" aria-hidden="true"></span>
          <span class="tablet-corner tr" aria-hidden="true"></span>
          <span class="tablet-corner bl" aria-hidden="true"></span>
          <span class="tablet-corner br" aria-hidden="true"></span>
          <div class="tablet-top">
            <span class="chapter-label">Глава ${chapter.numeral} · ${chapter.title}</span>
            <div class="verse-stars" aria-label="Точность: ${stars} из 3">${starRow(stars, 3, 'stars-ink')}</div>
          </div>
          <div class="prompt-block">
            <p class="overline dark">Песнь ${level.number} из ${LEVELS.length} · переведи на язык Нооум-Соэн</p>
            <h1 class="target-phrase" id="target-phrase">${escapeHtml(level.target)}</h1>
            <p class="prompt-sub">${N} ${plural(N, 'знак', 'знака', 'знаков')} · первый ляжет в гнездо №1 у правого края</p>
          </div>
          <div class="board-block">
            <div class="board-meta">
              <span class="board-direction">${icon('arrowLeft')} читаем справа налево</span>
              <span class="board-count">${filledCount} из ${N}</span>
            </div>
            <div class="board ${N >= 5 ? 'board-dense' : ''}" style="--slots:${N}" role="group" aria-label="Гнёзда для знаков">${slots}</div>
          </div>
          <div class="transcript ${filledCount === 0 ? 'is-empty' : ''}">
            <span class="transcript-label">Твоя запись</span>
            <div class="transcript-flow">${readingTokens.join('<span class="tr-sep" aria-hidden="true">·</span>')}</div>
          </div>
          <div class="board-msg tone-${message.tone}" role="status" aria-live="polite">${escapeHtml(message.text)}</div>
          <div class="tablet-actions">${actions}</div>
        </article>
      </div>
      <aside class="side-panel" aria-label="Чернильница и заметки">
        <section class="panel palette-panel">
          <div class="panel-head">
            <div><p class="overline light">Чернильница</p><h2 class="panel-title">Знаки песни</h2></div>
            <span class="panel-count">${play.paletteOrder.length} знаков</span>
          </div>
          <p class="panel-sub">Бери знаки по одному: они ляжутся в ближайшее свободное гнездо справа налево. Нажми на знак в строке, чтобы стереть его.</p>
          <div class="palette" role="group" aria-label="Доступные знаки">${paletteTilesHtml(play.paletteOrder)}</div>
          <div class="inspect-line" id="inspect-line"><span class="inspect-dot" aria-hidden="true"></span><span id="inspect-text">Наведи или коснись знака, чтобы узнать его категорию.</span></div>
        </section>
        <section class="lesson-note">
          <div class="note-head">${icon('quill')}<span>Заметка писца</span></div>
          <p>${escapeHtml(level.brief)}</p>
          <p class="note-small">${escapeHtml(level.note)}</p>
        </section>
      </aside>`;

    play.newSlot = null;
    bindInspect(gameRoot);
    if (focusGlyph) {
      const nextFocus = gameRoot.querySelector(`.glyph-tile[data-glyph="${focusGlyph}"]`);
      if (nextFocus) nextFocus.focus({ preventScroll: true });
    }
  }

  function placeGlyph(id) {
    if (!play || play.solved) return;
    const N = play.board.length;
    let idx = -1;
    for (let i = N - 1; i >= 0; i--) {
      if (!play.board[i]) { idx = i; break; }
    }
    if (idx === -1) {
      play.message = { text: 'Все гнёзда заняты. Нажми на знак в строке, чтобы стереть его и освободить место.', tone: 'error' };
      sound.remove();
      renderGame();
      return;
    }
    play.board[idx] = id;
    play.newSlot = idx;
    play.wrongSlots = [];
    play.message = null;
    const step = play.board.filter(Boolean).length - 1;
    sound.place(step);
    renderGame();
  }

  function removeSlot(index) {
    if (!play || play.solved) return;
    if (!Number.isInteger(index) || index < 0 || index >= play.board.length || !play.board[index]) return;
    play.board[index] = null;
    play.newSlot = null;
    play.wrongSlots = [];
    play.message = null;
    sound.remove();
    renderGame();
  }

  function clearBoard() {
    if (!play || play.solved) return;
    if (!play.board.some(Boolean)) return;
    play.board.fill(null);
    play.newSlot = null;
    play.wrongSlots = [];
    play.message = { text: 'Страница очищена. Звёзды за ошибки и подсказки уже не вернуть, но строку можно переписать заново.', tone: 'muted' };
    sound.remove();
    renderGame();
  }

  function useHint() {
    if (!play || play.solved) return;
    const level = LEVELS[play.levelId];
    const expected = level.tokens.slice().reverse();
    const N = expected.length;
    let idx = -1;
    for (let i = N - 1; i >= 0; i--) {
      if (play.board[i] !== expected[i]) { idx = i; break; }
    }
    if (idx === -1) return;
    play.board[idx] = expected[idx];
    play.newSlot = idx;
    play.hints++;
    play.wrongSlots = play.wrongSlots.filter((i) => i !== idx);
    play.message = { text: `Шёпот Книги: в гнезде №${N - idx} — знак «${GLYPHS[expected[idx]].name}».`, tone: 'hint' };
    sound.hint();
    renderGame();
  }

  function sealBoard() {
    if (!play || play.solved) return;
    const level = LEVELS[play.levelId];
    const expected = level.tokens.slice().reverse();
    const N = expected.length;
    if (play.board.some((v) => !v)) {
      play.message = { text: 'Сначала заполни все гнёзда: строка должна быть дописана до конца.', tone: 'error' };
      sound.error();
      renderGame();
      return;
    }
    const wrong = [];
    expected.forEach((id, i) => {
      if (play.board[i] !== id) wrong.push(i);
    });
    if (wrong.length) {
      play.mistakes++;
      play.wrongSlots = wrong;
      play.newSlot = null;
      const nums = wrong.map((i) => N - i).sort((a, b) => a - b).join(', ');
      play.message = {
        text: `Печать не легла: сверь гнёзда №${nums}. Нажми на красные знаки, чтобы заменить их.`,
        tone: 'error'
      };
      sound.error();
      renderGame();
      return;
    }

    play.solved = true;
    play.finishedStars = calcStars(play);
    play.wrongSlots = [];
    play.newSlot = null;
    play.message = { text: 'Песнь восстановлена. Печать легла ровно.', tone: 'ok' };
    const prev = state.completed[level.id];
    const wasBest = !prev || play.finishedStars > prev.stars;
    state.completed[level.id] = {
      stars: Math.max(prev ? prev.stars : 0, play.finishedStars),
      attempts: (prev ? prev.attempts : 0) + 1,
      bestAt: Date.now()
    };
    state.lastPlayed = level.id;
    saveState();
    sound.sealThump();
    sound.success();
    renderTopbar();
    const solvedLevelId = level.id;
    const earned = play.finishedStars;
    renderGame();
    setTimeout(() => {
      if (currentScreen === 'game' && play && play.levelId === solvedLevelId && play.solved) {
        openSuccessModal(solvedLevelId, earned, wasBest);
      }
    }, 560);
  }

  /* ───────────────────────────── Мастерская писца ───────────────────────────── */

  function openWorkshop() {
    closeModal();
    play = null;
    setScreen('workshop');
  }

  function wsFilteredGlyphs() {
    return GLYPH_ORDER.map((id) => GLYPHS[id]).filter((g) => works.filter === 'all' || g.cat === works.filter);
  }

  function renderWorkshop() {
    const filtered = wsFilteredGlyphs();
    const tiles = filtered.map((g) => {
      const c = CATEGORIES[g.cat];
      return `<button class="glyph-tile" type="button" data-action="ws-add" data-glyph="${g.id}" style="--cat:${c.color}" aria-label="${escapeHtml(g.name)}. ${escapeHtml(c.title)}. ${escapeHtml(g.desc)}">
        <span class="glyph-tile-art">${renderGlyph(g.id)}</span>
        <span class="glyph-tile-name">${escapeHtml(g.name)}</span>
        <span class="glyph-tile-pip" aria-hidden="true"></span>
      </button>`;
    }).join('');

    const tokens = works.tokens;
    const count = tokens.length;
    const strip = count
      ? tokens.slice().reverse().map((id, i) => {
          const logicalIndex = count - 1 - i;
          return `<button class="slot filled ws-slot" type="button" data-action="ws-remove" data-index="${logicalIndex}" aria-label="Стереть знак «${escapeHtml(GLYPHS[id].name)}»">
            <span class="slot-corner" aria-hidden="true">${count - i}</span>
            <span class="slot-glyph">${renderGlyph(id, { animate: i === 0 })}</span>
            <span class="slot-name">${escapeHtml(GLYPHS[id].name)}</span>
          </button>`;
        }).join('')
      : `<div class="ws-empty-hint"><span class="ws-empty-art">${renderGlyph('ya')}</span><span>Начни с любого знака — например, с «Я».</span></div>`;

    const filters = ['all', ...CATEGORY_ORDER].map((id) => {
      const label = id === 'all' ? 'Все' : CATEGORIES[id].name;
      return `<button class="chip ${works.filter === id ? 'is-active' : ''}" type="button" data-action="ws-filter" data-cat="${id}">${label}</button>`;
    }).join('');

    workshopRoot.innerHTML = `
      <div class="tablet-wrap">
        <article class="tablet workshop-tablet">
          <span class="tablet-corner tl" aria-hidden="true"></span>
          <span class="tablet-corner tr" aria-hidden="true"></span>
          <span class="tablet-corner bl" aria-hidden="true"></span>
          <span class="tablet-corner br" aria-hidden="true"></span>
          <div class="tablet-top">
            <span class="chapter-label">Мастерская писца</span>
            <span class="ws-counter">${count} из 12 знаков</span>
          </div>
          <div class="prompt-block workshop-head">
            <p class="overline dark">Свободное письмо</p>
            <h1 class="target-phrase workshop-title">Сложи свою строку</h1>
            <p class="prompt-sub">Знаки ложатся справа налево. Это не проверяется Книгой — только твоей рукой и смыслом.</p>
          </div>
          <div class="board-block">
            <div class="board-meta">
              <span class="board-direction">${icon('arrowLeft')} читаем справа налево</span>
              <span>${count ? 'перевод — внизу' : 'пока пусто'}</span>
            </div>
            <div class="ws-strip-wrap">
              <div class="ws-strip ${count ? '' : 'is-empty'}" aria-label="Твоя строка">${strip}</div>
            </div>
          </div>
          <div class="transcript ws-transcript ${count === 0 ? 'is-empty' : ''}">
            <span class="transcript-label">По-русски</span>
            <div class="transcript-flow">${count
              ? tokens.map((id) => `<span class="tr-token">${escapeHtml(GLYPHS[id].name)}</span>`).join('<span class="tr-sep" aria-hidden="true">·</span>')
              : '<span class="tr-token is-empty">…</span>'}</div>
          </div>
          <div class="ws-presets">
            <span class="preset-label">Готовые мотивы:</span>
            <div class="preset-chips">${WORKSHOP_PRESETS.map((p, i) => `<button class="chip chip-ink" type="button" data-action="ws-preset" data-preset="${i}">${escapeHtml(p.label)}</button>`).join('')}</div>
          </div>
          <div class="tablet-actions">
            <button class="btn btn-ghost-dark" type="button" data-action="ws-undo" ${count === 0 ? 'disabled' : ''}>${icon('undo')} Стереть</button>
            <button class="btn btn-ghost-dark" type="button" data-action="ws-clear" ${count === 0 ? 'disabled' : ''}>Очистить</button>
            <button class="btn btn-primary-ink" type="button" data-action="ws-download" ${count === 0 ? 'disabled' : ''}>${icon('download')} Скачать свиток</button>
          </div>
        </article>
      </div>
      <aside class="side-panel" aria-label="Словарь и подсказки">
        <section class="panel palette-panel ws-panel">
          <div class="panel-head">
            <div><p class="overline light">Все знаки</p><h2 class="panel-title">Словарь писца</h2></div>
            <span class="panel-count">${filtered.length} из ${GLYPH_ORDER.length}</span>
          </div>
          <div class="filter-chips filter-chips-dark ws-filters" role="group" aria-label="Фильтр категорий">${filters}</div>
          <div class="palette ws-palette" role="group" aria-label="Знаки для строки">${tiles}</div>
          <div class="inspect-line" id="inspect-line"><span class="inspect-dot" aria-hidden="true"></span><span id="inspect-text">Наведи или коснись знака, чтобы узнать его категорию.</span></div>
        </section>
        <section class="lesson-note">
          <div class="note-head">${icon('quill')}<span>Как растёт свиток</span></div>
          <p>Новый знак встаёт слева от предыдущих — так строка растёт справа налево. Нажми на любой знак в строке, чтобы стереть его.</p>
          <p class="note-small">«Скачать свиток» сохранит SVG-открытку с твоей строкой и переводом.</p>
          <button class="note-link" type="button" data-action="open-practice">${icon('quill')} Прописи: повторить росчерк</button>
        </section>
      </aside>`;

    bindInspect(workshopRoot);
    const stripEl = $('.ws-strip', workshopRoot);
    if (stripEl) stripEl.scrollLeft = 0;
  }

  function wsAdd(id) {
    if (!GLYPHS[id]) return;
    if (works.filter !== 'all') {
      const g = GLYPHS[id];
      if (g.cat !== works.filter) return;
    }
    if (works.tokens.length >= 12) {
      toast('Свиток заполнен: не больше 12 знаков.');
      return;
    }
    works.tokens.push(id);
    sound.place(works.tokens.length - 1);
    renderWorkshop();
  }

  function wsRemove(index) {
    if (!Number.isInteger(index) || index < 0 || index >= works.tokens.length) return;
    works.tokens.splice(index, 1);
    sound.remove();
    renderWorkshop();
  }

  function wsPreset(index) {
    const preset = WORKSHOP_PRESETS[index];
    if (!preset) return;
    works.tokens = preset.tokens.slice();
    sound.place(0);
    renderWorkshop();
  }

  function downloadScroll() {
    if (!works.tokens.length) {
      toast('Сначала сложи строку хотя бы из одного знака.');
      return;
    }
    const tokens = works.tokens;
    const reversed = tokens.slice().reverse();
    const count = reversed.length;
    const cellW = 138;
    const gap = 12;
    const rowW = count * cellW + (count - 1) * gap;
    const W = Math.max(960, rowW + 200);
    const H = 600;
    const glyphSize = 120;
    const scale = glyphSize / 120;
    const rowY = 170;
    const rightEdge = W - 96;
    const colors = ['#e06c5c', '#7de2db', '#f0b25e', '#b3a2f2', '#a6d79c'];
    let glyphMarkup = '';
    reversed.forEach((id, i) => {
      const g = GLYPHS[id];
      const cellRight = rightEdge - i * (cellW + gap);
      const cellLeft = cellRight - cellW;
      const gx = cellLeft + (cellW - glyphSize) / 2;
      const paths = g.paths.map((d) => `<path d="${d}" fill="none" stroke="#241b17" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
      const dots = (g.dots || []).map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#241b17"/>`).join('');
      glyphMarkup += `
        <g transform="translate(${gx.toFixed(1)} ${rowY}) scale(${scale})">
          <circle cx="60" cy="60" r="55" fill="#fff8ea" opacity=".38"/>
          ${paths}${dots}
        </g>
        <text x="${(cellLeft + cellW / 2).toFixed(1)}" y="${rowY + glyphSize + 36}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="23" fill="#4a3a30">${escapeHtml(g.name)}</text>`;
    });
    const russian = tokens.map((id) => GLYPHS[id].name).join(' · ');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6ead4"/>
      <stop offset=".5" stop-color="#e8d4b2"/>
      <stop offset="1" stop-color="#d5ba91"/>
    </linearGradient>
    <radialGradient id="vignette" cx=".5" cy=".45" r=".75">
      <stop offset=".55" stop-color="#5d3b25" stop-opacity="0"/>
      <stop offset="1" stop-color="#5d3b25" stop-opacity=".22"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#0b0f1c"/>
  <rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="18" fill="url(#paper)"/>
  <rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="18" fill="url(#vignette)"/>
  <rect x="38" y="38" width="${W - 76}" height="${H - 76}" rx="10" fill="none" stroke="#6b4d34" stroke-opacity=".45" stroke-width="1.5"/>
  <text x="88" y="92" font-family="Georgia, 'Times New Roman', serif" font-weight="bold" font-size="25" letter-spacing="5" fill="#3a2a20">ПИСЬМЕНА НОУУМ-СОЭН</text>
  <text x="${W - 88}" y="92" text-anchor="end" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="19" fill="#7a5d46">свиток · ${count} ${plural(count, 'знак', 'знака', 'знаков')}</text>
  <path d="M 88 114 H ${W - 88}" stroke="#6b4d34" stroke-opacity=".4" stroke-width="1.2"/>
  <circle cx="${W - 118}" cy="144" r="24" fill="none" stroke="#b34f43" stroke-width="2" opacity=".75"/>
  <circle cx="${W - 118}" cy="144" r="17" fill="none" stroke="#b34f43" stroke-width="1.3" opacity=".65"/>
  <circle cx="${W - 118}" cy="144" r="4" fill="#b34f43" opacity=".8"/>
  ${glyphMarkup}
  <path d="M 88 ${H - 152} H ${W - 88}" stroke="#6b4d34" stroke-opacity=".4" stroke-width="1.2"/>
  <text x="${W / 2}" y="${H - 100}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="30" fill="#2c2019">«${escapeHtml(russian)}»</text>
  <text x="${W / 2}" y="${H - 62}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="16" letter-spacing="2.5" fill="#6e5643">ЧИТАЕТСЯ СПРАВА НАЛЕВО  ·  ОДИН РОСЧЕРК</text>
</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nooum-soen-svitok.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    sound.click();
    toast('Свиток сохранён: nooum-soen-svitok.svg');
  }

  /* ───────────────────────────── Модальные окна ───────────────────────────── */

  function prepareModal(type) {
    if (modal.hidden) lastFocus = document.activeElement;
    modalCard.dataset.kind = type;
    modalState.type = type;
  }

  function showModal() {
    modal.hidden = false;
    document.body.classList.add('modal-open');
    const auto = modalContent.querySelector('[data-autofocus]') || modalCard;
    requestAnimationFrame(() => {
      try { auto.focus({ preventScroll: true }); } catch (err) { /* noop */ }
    });
  }

  function closeModal() {
    if (modal.hidden) return;
    clearTimeout(practiceGuideTimer);
    modal.hidden = true;
    modalCard.dataset.kind = '';
    modalState.type = null;
    document.body.classList.remove('modal-open');
    modalContent.innerHTML = '';
    if (lastFocus && document.contains(lastFocus)) {
      try { lastFocus.focus({ preventScroll: true }); } catch (err) { /* noop */ }
    }
    lastFocus = null;
  }

  function openBook(tab = 'songs') {
    modalState.tab = tab === 'lore' ? 'lore' : 'songs';
    prepareModal('book');
    renderBookModal();
    showModal();
  }

  function openDictionary(cat = 'all') {
    modalState.cat = cat && (cat === 'all' || CATEGORIES[cat]) ? cat : 'all';
    prepareModal('dictionary');
    renderDictionaryModal();
    showModal();
  }

  function openHowTo(mode = '') {
    modalState.type = 'howto';
    modalState.firstTime = mode === 'first';
    prepareModal('howto');
    renderHowToModal();
    showModal();
  }

  function renderHowToModal() {
    const first = modalState.firstTime;
    modalContent.innerHTML = `
      <div class="modal-head">
        <p class="overline light">${first ? 'Первая песнь' : 'Как играть'}</p>
        <h2 id="modal-title" class="modal-title">Три движения стилуса</h2>
        <p class="modal-lead">Никаких букв — только образы, собранные в одну линию. Вот всё, что нужно помнить, чтобы начать писать.</p>
      </div>
      <ol class="howto-list">
        <li>
          <span class="howto-num">1</span>
          <div class="howto-text">
            <h3>Прочти строку</h3>
            <p>Вверху свитка — русская фраза. Её нужно записать знаками Нооум-Соэн. Смысл важнее букв: у каждого знака есть основа-категория и внутренняя деталь.</p>
          </div>
          <div class="howto-art howto-phrase">«Я вижу сон.»</div>
        </li>
        <li>
          <span class="howto-num">2</span>
          <div class="howto-text">
            <h3>Пиши справа налево</h3>
            <p>Первый знак ляжет в гнездо №1 у правого края. Следующий — левее, и так до конца строки. Стереть знак можно нажатием на его гнездо.</p>
          </div>
          <div class="howto-art howto-rtl" aria-hidden="true">
            <span>сон</span><span>видеть</span><span class="is-first">я</span>
            <b>←</b>
          </div>
        </li>
        <li>
          <span class="howto-num">3</span>
          <div class="howto-text">
            <h3>Смотри на основу</h3>
            <p>Бюст — тот, кто действует. S-кривая со стрелкой — действие. Волна — состояние. Замкнутая фигура — предмет. Скобки — связка.</p>
          </div>
          <div class="howto-art howto-cats" aria-hidden="true">
            ${['agent', 'action', 'state', 'resource', 'link'].map((cat) => {
              const sample = { agent: 'ya', action: 'see', state: 'sleep', resource: 'home', link: 'ne' }[cat];
              return `<span class="howto-cat" style="--cat:${CATEGORIES[cat].color}">${renderGlyph(sample)}<i>${CATEGORIES[cat].name}</i></span>`;
            }).join('')}
          </div>
        </li>
        <li>
          <span class="howto-num">4</span>
          <div class="howto-text">
            <h3>Запечатай строку</h3>
            <p>Когда все гнёзда заполнены, нажми «Запечатать». Ошибка или подсказка отнимает звезду, но не отнимает песнь. Три звезды — безупречная строка.</p>
          </div>
          <div class="howto-art howto-seal" aria-hidden="true">${starRow(3, 3, 'stars-gold')}</div>
        </li>
      </ol>
      <div class="howto-note">${icon('quill')}<span>За каждую восстановленную песнь открывается лист Летописи Нооум-Соэн: мир, рука писца и его законы. А в «Прописях стилуса» можно самому обвести росчерк любого знака.</span></div>
      <div class="modal-actions">
        <button class="btn btn-gold" type="button" data-modal-close data-autofocus>${first ? 'Начать писать' : 'Понятно'}</button>
      </div>`;
  }

  function renderBookModal() {
    const done = completedCount();
    const stars = totalEarnedStars();
    const tab = modalState.tab;
    const tabBtn = (id, label) => `<button class="tab ${tab === id ? 'is-active' : ''}" type="button" role="tab" aria-selected="${tab === id}" data-action="book-tab" data-tab="${id}">${label}</button>`;

    let body = '';
    if (tab === 'songs') {
      body = CHAPTERS.map((chapter) => {
        const rows = chapter.levels.map((levelId) => {
          const l = LEVELS[levelId];
          const c = state.completed[levelId];
          const unlocked = isUnlocked(levelId);
          if (c) {
            return `<article class="verse-row is-done">
              <span class="verse-seal">${c.stars > 0 ? starIcon(true) : icon('check')}</span>
              <div class="verse-info">
                <span class="verse-kicker">Песнь ${l.number} · ${escapeHtml(l.target)}</span>
                <h4>${escapeHtml(l.title)}</h4>
              </div>
              <div class="verse-side">${starRow(c.stars, 3, 'stars-gold')}
                <button class="btn btn-small btn-outline-light" type="button" data-action="start-level" data-level="${levelId}">Перечитать</button>
              </div>
            </article>`;
          }
          if (unlocked) {
            return `<article class="verse-row is-open">
              <span class="verse-seal">${l.roman}</span>
              <div class="verse-info">
                <span class="verse-kicker">Песнь ${l.number} · ${escapeHtml(l.target)}</span>
                <h4>${escapeHtml(l.title)}</h4>
              </div>
              <div class="verse-side"><span class="verse-status">Можно писать</span>
                <button class="btn btn-small btn-gold" type="button" data-action="start-level" data-level="${levelId}">Писать</button>
              </div>
            </article>`;
          }
          const prev = LEVELS[levelId - 1];
          return `<article class="verse-row is-locked" aria-disabled="true">
            <span class="verse-seal">${icon('lock')}</span>
            <div class="verse-info">
              <span class="verse-kicker">Песнь ${l.number}</span>
              <h4>${escapeHtml(l.title)}</h4>
            </div>
            <div class="verse-side"><span class="verse-status">${icon('lock')} После «${escapeHtml(prev ? prev.title : '')}»</span></div>
          </article>`;
        }).join('');
        return `<section class="chapter-block">
          <div class="chapter-heading">
            <span class="chapter-numeral">${chapter.numeral}</span>
            <div><h3>${escapeHtml(chapter.title)}</h3><p>${escapeHtml(chapter.subtitle)}</p></div>
          </div>
          <div class="verse-list">${rows}</div>
        </section>`;
      }).join('');
    } else {
      body = `<div class="lore-book">${LEVELS.map((l) => {
        const c = state.completed[l.id];
        if (c) {
          return `<article class="lore-entry">
            <span class="lore-kicker">${escapeHtml(l.lore.kicker)}</span>
            <h3>${escapeHtml(l.lore.title)}</h3>
            <p>${escapeHtml(l.lore.text)}</p>
          </article>`;
        }
        return `<article class="lore-entry is-locked">
          <span class="lore-lock">${icon('lock')}</span>
          <div>
            <span class="lore-kicker">Лист ${l.roman}</span>
            <h3>${escapeHtml(l.lore.title)}</h3>
            <p>Откроется, когда песнь «${escapeHtml(l.title)}» будет восстановлена.</p>
          </div>
        </article>`;
      }).join('')}</div>`;
    }

    modalContent.innerHTML = `
      <div class="modal-head book-head">
        <p class="overline light">Книга Песен</p>
        <h2 id="modal-title" class="modal-title">Девять строк, удерживающих мир</h2>
        <p class="modal-lead">Каждая песнь — короткая фраза на языке Нооум-Соэн. Пока строка не восстановлена, следующая остаётся закрытой, а листы Летописи ждут своего часа.</p>
        <div class="book-progress">
          <div class="bar"><i style="width:${(done / LEVELS.length) * 100}%"></i></div>
          <span><b>${done}</b> из ${LEVELS.length} · ${stars} из ${TOTAL_STARS} ${starIcon(true)}</span>
        </div>
        <div class="tabs" role="tablist" aria-label="Разделы книги">${tabBtn('songs', 'Песни')}${tabBtn('lore', 'Летопись')}</div>
      </div>
      ${body}`;
  }

  function renderDictionaryModal() {
    const cat = modalState.cat || 'all';
    const category = cat === 'all' ? null : CATEGORIES[cat];
    const items = GLYPH_ORDER.map((id) => GLYPHS[id]).filter((g) => cat === 'all' || g.cat === cat);
    const countIn = (id) => GLYPH_ORDER.filter((gid) => GLYPHS[gid].cat === id).length;
    const chips = [`<button class="chip ${cat === 'all' ? 'is-active' : ''}" type="button" data-action="dict-filter" data-cat="all">Все · ${GLYPH_ORDER.length}</button>`]
      .concat(CATEGORY_ORDER.map((id) => {
        const c = CATEGORIES[id];
        return `<button class="chip ${cat === id ? 'is-active' : ''}" type="button" data-action="dict-filter" data-cat="${id}" style="--cat:${c.color}"><i></i>${c.name} · ${countIn(id)}</button>`;
      })).join('');

    const cards = items.map((g) => {
      const c = CATEGORIES[g.cat];
      const best = state.practice[g.id] || 0;
      return `<article class="dict-card" style="--cat:${c.color}">
        <div class="dict-art">${renderGlyph(g.id)}</div>
        <div class="dict-body">
          <div class="dict-name-row"><h3>${escapeHtml(g.name)}</h3><span class="cat-badge"><i></i>${c.name}</span></div>
          <p>${escapeHtml(g.desc)}</p>
          <div class="dict-foot">
            <button class="dict-practice" type="button" data-action="open-practice" data-glyph="${g.id}">${icon('quill')} Повторить росчерк</button>
            ${best ? `<span class="dict-best">лучший росчерк · ${best}%</span>` : ''}
          </div>
        </div>
      </article>`;
    }).join('');

    modalContent.innerHTML = `
      <div class="modal-head">
        <p class="overline light">Словарь знаков</p>
        <h2 id="modal-title" class="modal-title">Форма основы — категория, деталь — смысл</h2>
        <p class="modal-lead">Все ${GLYPH_ORDER.length} знака нарисованы одним росчерком. Точка в конце линии — не украшение, а часть движения стилуса.</p>
      </div>
      <div class="filter-chips" role="group" aria-label="Категории знаков">${chips}</div>
      ${category ? `<div class="dict-cat-intro" style="--cat:${category.color}">
        <div><span class="overline light">${category.name}</span><h3>${category.title}</h3></div>
        <div><p class="dict-frame">Основа: ${category.frame}</p><p>${category.desc}</p></div>
      </div>` : ''}
      <div class="dict-grid">${cards}</div>`;
  }

  /* ───────────────────────────── Прописи: росчерк стилусом ───────────────────────────── */

  let practiceGuideTimer = null;

  const PRACTICE_HINT = 'Коснись поля и веди линию по бледному образцу. Одно касание — один росчерк.';

  function openPractice(glyphId = 'ya') {
    const id = GLYPHS[glyphId] ? glyphId : 'ya';
    clearTimeout(practiceGuideTimer);
    modalState.practice = { glyphId: id, points: [], drawing: false, pointerId: null, score: null };
    prepareModal('practice');
    renderPracticeModal();
    showModal();
  }

  function renderPracticeModal() {
    const p = modalState.practice;
    const g = GLYPHS[p.glyphId];
    const c = CATEGORIES[g.cat];
    const best = state.practice[g.id] || 0;
    const startMatch = /M\s*([\d.]+)[,\s]+([\d.]+)/.exec(g.paths[0] || '');
    const startX = startMatch ? Number(startMatch[1]) : 60;
    const startY = startMatch ? Number(startMatch[2]) : 60;
    clearTimeout(practiceGuideTimer);

    modalContent.innerHTML = `
      <div class="modal-head practice-head">
        <p class="overline light">Прописи · один росчерк</p>
        <h2 id="modal-title" class="modal-title">Повтори знак стилусом</h2>
        <p class="modal-lead">Обведи бледный образец одной непрерывной линией. Новое касание начинает росчерк заново — как будто ты снова окунул стилус в чернила.</p>
      </div>
      <div class="practice-layout">
        <div class="practice-board" style="--cat:${c.color}">
          <div class="practice-stage" id="practice-stage" role="img" aria-label="Поле для росчерка: ${escapeHtml(g.name)}. Бледным показан образец знака.">
            <div class="practice-guide" id="practice-guide">${renderGlyph(g.id)}</div>
            <span class="practice-start" style="left:${((startX / 120) * 100).toFixed(1)}%;top:${((startY / 120) * 100).toFixed(1)}%" aria-hidden="true"></span>
            <svg class="practice-ink-svg" id="practice-ink-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
              <polyline id="practice-ink" points="" fill="none" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <div class="practice-toolbar">
            <span class="practice-legend"><i aria-hidden="true"></i>точка старта</span>
            <div class="practice-toolbar-actions">
              <button class="btn btn-ghost-light btn-small" type="button" data-action="practice-guide">${icon('spark')} Показать образец</button>
              <button class="btn btn-ghost-light btn-small" type="button" data-action="practice-clear">${icon('undo')} Заново</button>
            </div>
          </div>
        </div>
        <aside class="practice-side">
          <div class="practice-glyph-info" style="--cat:${c.color}">
            <div class="practice-glyph-art">${renderGlyph(g.id)}</div>
            <div class="practice-glyph-copy">
              <span class="cat-badge"><i></i>${c.name}</span>
              <h3>${escapeHtml(g.name)}</h3>
              <p>${escapeHtml(g.desc)}</p>
            </div>
          </div>
          <div class="practice-result" id="practice-result" role="status" aria-live="polite">
            <div class="practice-score-row">
              <span class="practice-score-label">Совпадение росчерка</span>
              <b id="practice-score">—</b>
            </div>
            <div class="bar"><i id="practice-bar" style="width:0%"></i></div>
            <p class="practice-feedback" id="practice-feedback">${PRACTICE_HINT}</p>
            <p class="practice-best">Лучший результат: <b id="practice-best">${best ? `${best}%` : 'пока нет'}</b></p>
          </div>
          <div class="practice-nav">
            <button class="btn btn-ghost-light btn-small" type="button" data-action="practice-step" data-step="-1" aria-label="Предыдущий знак">${icon('arrowLeft')}</button>
            <button class="btn btn-gold btn-small" type="button" data-action="practice-step" data-step="1">Следующий знак ${icon('arrowRight')}</button>
          </div>
        </aside>
      </div>`;
    bindPractice();
  }

  function bindPractice() {
    const p = modalState.practice;
    const stage = $('#practice-stage', modalContent);
    const ink = $('#practice-ink', modalContent);
    const refSvg = $('#practice-guide svg', modalContent);
    if (!p || !stage || !ink) return;

    const toLocal = (event) => {
      const r = stage.getBoundingClientRect();
      const x = Math.max(0, Math.min(120, ((event.clientX - r.left) / r.width) * 120));
      const y = Math.max(0, Math.min(120, ((event.clientY - r.top) / r.height) * 120));
      return [x, y];
    };
    const drawInk = () => {
      ink.setAttribute('points', p.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
    };

    stage.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      if (p.pointerId !== null) return;
      p.pointerId = event.pointerId;
      p.drawing = true;
      p.points = [toLocal(event)];
      p.score = null;
      stage.classList.remove('is-done', 'is-good', 'is-great', 'is-short');
      stage.classList.add('is-drawing');
      resetPracticeFeedback();
      drawInk();
      try { stage.setPointerCapture(event.pointerId); } catch (err) { /* noop */ }
    });

    stage.addEventListener('pointermove', (event) => {
      if (!p.drawing || event.pointerId !== p.pointerId) return;
      event.preventDefault();
      const pt = toLocal(event);
      const last = p.points[p.points.length - 1];
      if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.7) return;
      p.points.push(pt);
      drawInk();
    });

    const finish = (event) => {
      if (!p.drawing || event.pointerId !== p.pointerId) return;
      p.drawing = false;
      p.pointerId = null;
      stage.classList.remove('is-drawing');
      try { stage.releasePointerCapture(event.pointerId); } catch (err) { /* noop */ }
      finishPracticeStroke(refSvg);
    };
    stage.addEventListener('pointerup', finish);
    stage.addEventListener('pointercancel', finish);

    stage.addEventListener('pointerenter', () => sound.unlock(), { passive: true });
  }

  function resetPracticeFeedback() {
    const scoreEl = $('#practice-score', modalContent);
    const bar = $('#practice-bar', modalContent);
    const fb = $('#practice-feedback', modalContent);
    if (scoreEl) scoreEl.textContent = '…';
    if (bar) bar.style.width = '0%';
    if (fb) fb.textContent = 'Веди линию до конца знака, не отрывая стилуса.';
  }

  function clearPracticeStroke(refocus = true) {
    const p = modalState.practice;
    if (!p) return;
    p.points = [];
    p.drawing = false;
    p.pointerId = null;
    p.score = null;
    const stage = $('#practice-stage', modalContent);
    const ink = $('#practice-ink', modalContent);
    const scoreEl = $('#practice-score', modalContent);
    const bar = $('#practice-bar', modalContent);
    const fb = $('#practice-feedback', modalContent);
    if (ink) ink.setAttribute('points', '');
    if (stage) stage.classList.remove('is-drawing', 'is-done', 'is-good', 'is-great', 'is-short', 'is-showing');
    if (scoreEl) scoreEl.textContent = '—';
    if (bar) bar.style.width = '0%';
    if (fb) fb.textContent = PRACTICE_HINT;
    if (refocus) {
      const clearBtn = modalContent.querySelector('[data-action="practice-clear"]');
      if (clearBtn) clearBtn.focus({ preventScroll: true });
    }
  }

  function replayPracticeGuide() {
    const stage = $('#practice-stage', modalContent);
    const svg = $('#practice-guide svg', modalContent);
    if (!stage || !svg) return;
    clearTimeout(practiceGuideTimer);
    svg.classList.remove('glyph-draw');
    stage.classList.remove('is-showing');
    void svg.getBoundingClientRect();
    svg.classList.add('glyph-draw');
    stage.classList.add('is-showing');
    practiceGuideTimer = setTimeout(() => {
      svg.classList.remove('glyph-draw');
      stage.classList.remove('is-showing');
    }, 1700);
  }

  function stepPractice(direction) {
    const p = modalState.practice;
    if (!p) return;
    const idx = GLYPH_ORDER.indexOf(p.glyphId);
    const next = GLYPH_ORDER[(idx + direction + GLYPH_ORDER.length) % GLYPH_ORDER.length];
    modalState.practice = { glyphId: next, points: [], drawing: false, pointerId: null, score: null };
    renderPracticeModal();
    const nextBtn = modalContent.querySelector(`[data-action="practice-step"][data-step="${direction}"]`);
    if (nextBtn) nextBtn.focus({ preventScroll: true });
  }

  function sampleReferencePoints(refSvg) {
    const out = [];
    if (!refSvg) return out;
    refSvg.querySelectorAll('path').forEach((path) => {
      let total = 0;
      try { total = path.getTotalLength(); } catch (err) { total = 0; }
      if (!total) return;
      const steps = Math.max(4, Math.ceil(total / 2.2));
      for (let i = 0; i <= steps; i++) {
        const pt = path.getPointAtLength((i / steps) * total);
        out.push([pt.x, pt.y]);
      }
    });
    refSvg.querySelectorAll('circle').forEach((dot) => {
      const cx = Number(dot.getAttribute('cx'));
      const cy = Number(dot.getAttribute('cy'));
      const r = Math.max(1.8, Number(dot.getAttribute('r')) || 2.8);
      out.push([cx, cy], [cx - r, cy], [cx + r, cy], [cx, cy - r], [cx, cy + r]);
    });
    return out;
  }

  function finishPracticeStroke(refSvg) {
    const p = modalState.practice;
    if (!p) return;
    const g = GLYPHS[p.glyphId];
    const stage = $('#practice-stage', modalContent);
    const scoreEl = $('#practice-score', modalContent);
    const bar = $('#practice-bar', modalContent);
    const fb = $('#practice-feedback', modalContent);
    const pts = p.points;
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const ref = sampleReferencePoints(refSvg);

    if (pts.length < 2 || !ref.length || length < 10) {
      if (fb) fb.textContent = 'Штрих слишком короткий. Коснись поля и проведи линию по всему знаку.';
      if (scoreEl) scoreEl.textContent = '—';
      if (stage) stage.classList.add('is-short');
      return;
    }

    const simple = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const q = pts[i];
      const last = simple[simple.length - 1];
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) >= 1.1) simple.push(q);
    }
    const tail = pts[pts.length - 1];
    const simpleTail = simple[simple.length - 1];
    if (Math.hypot(tail[0] - simpleTail[0], tail[1] - simpleTail[1]) > 0.2) simple.push(tail);

    const within = (a, b, tol) => {
      const dx = a[0] - b[0];
      const dy = a[1] - b[1];
      return dx * dx + dy * dy <= tol * tol;
    };
    const TOL_P = 6.5;
    const TOL_R = 7.5;
    let hitP = 0;
    for (const q of simple) {
      for (const r of ref) { if (within(q, r, TOL_P)) { hitP++; break; } }
    }
    let hitR = 0;
    for (const r of ref) {
      for (const q of simple) { if (within(r, q, TOL_R)) { hitR++; break; } }
    }
    const precision = hitP / simple.length;
    const recall = hitR / ref.length;
    const partial = recall < 0.56;
    let score = Math.round(Math.max(0, Math.min(1, 0.45 * precision + 0.55 * recall)) * 100);
    if (partial) score = Math.min(score, 45);

    const prevBest = state.practice[g.id] || 0;
    if (score > prevBest) {
      state.practice[g.id] = score;
      saveState();
    }
    const best = state.practice[g.id] || 0;

    if (scoreEl) scoreEl.textContent = `${score}%`;
    if (bar) bar.style.width = `${score}%`;
    const verdict = partial
      ? 'Ты прошёл только часть знака. Обведи его целиком — от точки старта до конца линии.'
      : score >= 85 ? 'Безупречный росчерк: рука помнит линию.'
      : score >= 70 ? 'Твёрдая рука. Ещё один росчерк — и знак ляжет сам.'
      : score >= 50 ? 'Росчерк лёг, но линия местами ушла в сторону. Смотри на бледный образец.'
      : 'Пока не похоже на знак. Веди стилус медленнее и не отрывай его от поля.';
    if (fb) fb.textContent = verdict;
    const bestEl = $('#practice-best', modalContent);
    if (bestEl) bestEl.textContent = `${best}%`;
    if (stage) {
      stage.classList.remove('is-done', 'is-good', 'is-great', 'is-short');
      stage.classList.add('is-done');
      if (score >= 85) stage.classList.add('is-great');
      else if (score >= 55) stage.classList.add('is-good');
    }
    p.score = score;
    if (score >= 70) sound.hint();
    else if (score >= 50) sound.place(2);
    else sound.error();
  }

  function openSuccessModal(levelId, stars, wasBest) {
    const level = LEVELS[levelId];
    const chapter = CHAPTERS.find((c) => c.id === level.chapter);
    const hasNext = levelId < LEVELS.length - 1;
    const burstColors = ['#f0b25e', '#7de2db', '#ee8b74', '#b3a2f2', '#a6d79c', '#f6ead4'];
    const burst = Array.from({ length: 26 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 26 + (i % 3) * 0.17;
      const dist = 120 + ((i * 47) % 90);
      const x = Math.cos(angle) * dist;
      const y = Math.sin(angle) * dist * 0.8 - 20;
      return `<i style="--x:${x.toFixed(1)}px;--y:${y.toFixed(1)}px;--c:${burstColors[i % burstColors.length]};--r:${(i * 53) % 360}deg;--d:${(i % 6) * 45}ms"></i>`;
    }).join('');
    const tokenMarkup = level.tokens.slice().reverse().map((id) => `
      <span class="strip-glyph">
        <span class="strip-art">${renderGlyph(id, { animate: true })}</span>
        <span class="strip-name">${escapeHtml(GLYPHS[id].name)}</span>
      </span>`).join('');
    const verdict = stars === 3 ? 'Безупречная строка' : stars === 2 ? 'Твёрдая рука' : stars === 1 ? 'Строка легла ровно' : 'Строка восстановлена';
    const bestNote = wasBest && stars > 0 ? 'Новый лучший результат для этой песни.' : (stars === 0 ? 'С нулём звёзд песнь тоже остаётся в Книге — перечитай её, чтобы вернуть звёзды.' : 'Лучший результат этой песни уже выше.');

    prepareModal('success');
    modalContent.innerHTML = `
      <div class="success-body">
        <div class="success-burst" aria-hidden="true">${burst}</div>
        <div class="success-seal" aria-hidden="true">${icon('check')}</div>
        <p class="overline light">Глава ${chapter.numeral} · Песнь ${level.number}</p>
        <h2 id="modal-title" class="modal-title">Песнь восстановлена</h2>
        <div class="verse-strip" aria-label="Запись на языке Нооум-Соэн">${tokenMarkup}</div>
        <p class="success-translation">«${escapeHtml(level.target)}»</p>
        <div class="success-stars">${starRow(stars, 3, 'stars-gold stars-big')}<div><b>${verdict}</b><span>${stars} из 3 звёзд · ${escapeHtml(bestNote)}</span></div></div>
        <article class="lore-card">
          <span class="lore-kicker">${escapeHtml(level.lore.kicker)}</span>
          <h3>${escapeHtml(level.lore.title)}</h3>
          <p>${escapeHtml(level.lore.text)}</p>
        </article>
        <div class="modal-actions">
          <button class="btn btn-ghost-light" type="button" data-action="open-book" data-tab="songs">${icon('book')} Книга Песен</button>
          <button class="btn btn-gold" type="button" data-autofocus data-action="${hasNext ? 'next-level' : 'open-ending'}" ${hasNext ? `data-level="${levelId + 1}"` : ''}>${hasNext ? 'Следующая песнь' : 'Завершить путь'} ${icon('arrowLeft')}</button>
        </div>
      </div>`;
    showModal();
  }

  function openEnding() {
    prepareModal('ending');
    const done = completedCount();
    const stars = totalEarnedStars();
    modalContent.innerHTML = `
      <div class="ending-body">
        <div class="ending-sigil" aria-hidden="true">${renderGlyph('forever', { animate: true })}</div>
        <p class="overline light">Финал · Книга Песен</p>
        <h2 id="modal-title" class="modal-title ending-title">Пока я помню — я живу</h2>
        <p class="ending-lead">Девять строк легли справа налево. Книга Песен открыта: теперь ты знаешь, чем дышит Нооум-Соэн и почему её письмена не похожи ни на одни другие.</p>
        <div class="ending-glyphs" aria-label="Восстановленные песни">
          ${LEVELS.map((l) => `<button class="ending-glyph" type="button" data-action="start-level" data-level="${l.id}" title="Перечитать: ${escapeHtml(l.title)}" aria-label="Перечитать песнь ${l.number}: ${escapeHtml(l.title)}">
            ${renderGlyph(l.tokens[0])}<span>${l.roman}</span>
          </button>`).join('')}
        </div>
        <div class="ending-score"><b>${stars}</b> из ${TOTAL_STARS} звёзд <span>·</span> ${done} из ${LEVELS.length} песен</div>
        <p class="ending-epigraph">«Язык — средство моего развития, остальное вторично».<span>Из заметок первого писца</span></p>
        <div class="modal-actions">
          <button class="btn btn-ghost-light" type="button" data-action="open-book" data-tab="lore">${icon('book')} Перечитать летопись</button>
          <button class="btn btn-gold" type="button" data-autofocus data-action="open-workshop">${icon('quill')} В Мастерскую писца</button>
        </div>
        <button class="text-link" type="button" data-action="go-home">Вернуться на главный экран</button>
      </div>`;
    showModal();
  }

  /* ───────────────────────────── События и запуск ───────────────────────────── */

  function toggleSound() {
    state.soundOn = !state.soundOn;
    saveState();
    sound.setEnabled(state.soundOn);
    renderTopbar();
    const nextBtn = topbar.querySelector('[data-action="toggle-sound"]');
    if (nextBtn) nextBtn.focus({ preventScroll: true });
    if (state.soundOn) sound.click();
    toast(state.soundOn ? 'Звук включён: гул пустыни и голос стилуса.' : 'Звук выключен.');
  }

  function handleAction(btn) {
    const action = btn.dataset.action;
    switch (action) {
      case 'continue':
        continueJourney();
        break;
      case 'go-home':
        sound.click();
        goHome();
        break;
      case 'open-book':
        sound.click();
        openBook(btn.dataset.tab || 'songs');
        break;
      case 'book-tab': {
        sound.click();
        modalState.tab = btn.dataset.tab === 'lore' ? 'lore' : 'songs';
        renderBookModal();
        const activeTab = modalContent.querySelector('.tab.is-active');
        if (activeTab) activeTab.focus({ preventScroll: true });
        break;
      }
      case 'open-dictionary':
        sound.click();
        openDictionary(btn.dataset.cat || 'all');
        break;
      case 'dict-filter': {
        sound.click();
        modalState.cat = btn.dataset.cat || 'all';
        renderDictionaryModal();
        const activeChip = modalContent.querySelector('.filter-chips .chip.is-active');
        if (activeChip) activeChip.focus({ preventScroll: true });
        break;
      }
      case 'open-howto':
        sound.click();
        openHowTo();
        break;
      case 'toggle-sound':
        toggleSound();
        break;
      case 'open-workshop':
        sound.click();
        openWorkshop();
        break;
      case 'open-practice': {
        sound.click();
        const lastToken = works.tokens.length ? works.tokens[works.tokens.length - 1] : 'ya';
        openPractice(btn.dataset.glyph || lastToken);
        break;
      }
      case 'practice-clear':
        sound.remove();
        clearPracticeStroke();
        break;
      case 'practice-guide':
        sound.click();
        replayPracticeGuide();
        break;
      case 'practice-step':
        sound.click();
        stepPractice(Number(btn.dataset.step) >= 0 ? 1 : -1);
        break;
      case 'start-level':
        startLevel(Number(btn.dataset.level));
        break;
      case 'next-level':
        startLevel(Number(btn.dataset.level));
        break;
      case 'place-glyph':
        placeGlyph(btn.dataset.glyph);
        break;
      case 'remove-slot':
        removeSlot(Number(btn.dataset.slot));
        break;
      case 'clear-board':
        clearBoard();
        break;
      case 'hint':
        useHint();
        break;
      case 'seal-board':
        sealBoard();
        break;
      case 'open-ending':
        sound.click();
        openEnding();
        break;
      case 'ws-add':
        wsAdd(btn.dataset.glyph);
        break;
      case 'ws-remove':
        wsRemove(Number(btn.dataset.index));
        break;
      case 'ws-undo':
        if (works.tokens.length) {
          works.tokens.pop();
          sound.remove();
          renderWorkshop();
        }
        break;
      case 'ws-clear':
        if (works.tokens.length) {
          works.tokens = [];
          sound.remove();
          renderWorkshop();
        }
        break;
      case 'ws-preset':
        wsPreset(Number(btn.dataset.preset));
        break;
      case 'ws-filter':
        sound.click();
        works.filter = btn.dataset.cat || 'all';
        renderWorkshop();
        break;
      case 'ws-download':
        downloadScroll();
        break;
      default:
        break;
    }
  }

  document.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-modal-close]');
    if (closer) {
      event.preventDefault();
      sound.click();
      closeModal();
      return;
    }
    const btn = event.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    event.preventDefault();
    handleAction(btn);
  });

  document.addEventListener('pointerdown', () => sound.unlock(), { passive: true });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!modal.hidden) {
        event.preventDefault();
        closeModal();
      }
      return;
    }
    if (event.key === 'Tab' && !modal.hidden) {
      const focusable = $$('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])', modalCard)
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === modalCard)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    sound.unlock();
  });

  /* Запуск */
  initScene();
  sound.enabled = state.soundOn;
  setScreen('home');
})();
