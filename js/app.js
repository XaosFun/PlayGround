/*
 * Обратной рукой — игровой контроллер.
 * Экраны: старт, свиток пути, узел (строка / печать), оракул, кодекс.
 */
import {
  GLYPHS, FRAMES, CATS, CAT_ORDER, DECK, BUST_MODULES, glyphSVG, sealSVG, REGISTER_DIAGRAMS,
} from './glyphs.js';
import {
  CHAPTERS, ENCOUNTERS, MAX_INK, ORACLE_QUESTIONS, viewCard, encById, encIndex,
  goalMet, parseSentence, literalLine, interpretSentence, solutionHint,
} from './data.js';

const STORAGE_KEY = 'obratnoy-rukoy-progress-v1';
const app = document.getElementById('app');
const toastHost = document.getElementById('toasts');

/* ---------- служебное ---------- */

const esc = (s = '') => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const paragraphs = (text = '') => text.split(/\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('');

const FRAME_ONLY = cat => `<svg class="glyph glyph-frame-only glyph--${cat}" viewBox="0 0 100 100" aria-hidden="true"><path class="glyph-frame" d="${FRAMES[cat].path}"/></svg>`;

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data.completed === 'object' && data.completed ? data.completed : {};
  } catch { return {}; }
}

function saveProgress() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ completed: state.completed })); } catch { /* noop */ }
}

const state = {
  screen: 'start',
  completed: loadProgress(),
  modal: null,
  play: null,
  oracle: {
    tokens: [], selected: -1, question: ORACLE_QUESTIONS[0], custom: '',
    filter: 'all', result: null, error: null, feedback: null,
  },
  codex: { filter: 'all' },
  resetArmed: false,
};

const totalCount = ENCOUNTERS.length;
const doneCount = () => ENCOUNTERS.filter(e => state.completed[e.id]).length;

function isUnlocked(index) {
  if (index <= 0) return true;
  const enc = ENCOUNTERS[index];
  if (state.completed[enc.id]) return true;
  return Boolean(state.completed[ENCOUNTERS[index - 1].id]);
}

function nextUnfinishedIndex() {
  const i = ENCOUNTERS.findIndex(e => !state.completed[e.id]);
  return i === -1 ? totalCount - 1 : i;
}

function chapterOf(enc) { return CHAPTERS[enc.chapter]; }
function encountersOfChapter(ci) { return ENCOUNTERS.filter(e => e.chapter === ci); }

function toast(message, type = 'info') {
  if (!toastHost) return;
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.textContent = message;
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 320);
  }, 2800);
}

/* ---------- работа со строкой ---------- */

function tokenFromHand(card, handIndex) {
  return {
    baseId: card.id, cat: GLYPHS[card.id].cat,
    flipped: Boolean(card.flipped), startFlipped: Boolean(card.flipped),
    pressed: false, handIndex,
  };
}

function tokenFromDeck(baseId) {
  return { baseId, cat: GLYPHS[baseId].cat, flipped: false, startFlipped: false, pressed: false };
}

const tokenIsMirrored = t => Boolean(t.flipped) !== Boolean(t.startFlipped);

function tokenView(t) { return viewCard(t.baseId, t.flipped); }

/** Конфликт строки: два нажима или противоположные образы. */
function lineTension(tokens) {
  const notes = [];
  const views = tokens.map(tokenView);
  const pressed = tokens.filter(t => t.pressed);
  if (pressed.length >= 2) {
    notes.push('Двойной нажим: «' + pressed.map(t => tokenView(t).word).join('» и «') + '» спорят за главенство в строке.');
  }
  const images = tokens.map((t, i) => ({ t, v: views[i] })).filter(o => o.v.cat === 'state' || o.v.cat === 'resource');
  for (let i = 0; i < images.length; i++) {
    for (let j = i + 1; j < images.length; j++) {
      const a = images[i], b = images[j];
      if (a.t.baseId === b.t.baseId && a.v.flipped !== b.v.flipped) {
        notes.push(`Противоположные образы: «${a.v.word}» и «${b.v.word}» в одной строке тянут её в разные стороны.`);
      }
    }
  }
  return notes;
}

function moveSelection(tokens, index) {
  if (!tokens.length) return -1;
  return Math.max(0, Math.min(index, tokens.length - 1));
}

/* ---------- общие блоки разметки ---------- */

function topbar(active) {
  const done = doneCount();
  const pct = Math.round((done / totalCount) * 100);
  const nav = [['path', 'Путь'], ['oracle', 'Оракул'], ['codex', 'Кодекс']].map(([id, label]) =>
    `<button type="button" class="nav-btn ${active === id ? 'is-active' : ''}" data-action="go" data-screen="${id}" data-key="nav-${id}" ${active === id ? 'aria-current="page"' : ''}>${label}</button>`
  ).join('');
  return `
  <header class="topbar">
    <button type="button" class="brand" data-action="go" data-screen="start" data-key="brand" aria-label="На главную">
      <span class="brand-mark">${glyphSVG('ya')}</span>
      <span class="brand-text"><b>Обратной рукой</b><small>язык знаков</small></span>
    </button>
    <nav class="mainnav" aria-label="Разделы игры">${nav}</nav>
    <button type="button" class="progress-chip" data-action="go" data-screen="path" data-key="top-progress" title="Пройдено узлов пути">
      <span class="progress-chip-label">путь</span>
      <span class="progress-chip-value">${done}<i>/${totalCount}</i></span>
      <span class="progress-chip-bar"><span style="width:${pct}%"></span></span>
    </button>
  </header>`;
}

/* ---------- стартовый экран ---------- */

function renderStart() {
  const done = doneCount();
  const hasProgress = done > 0;
  const heroTokens = [
    { id: 'ya', word: 'Я', cat: 'agent' },
    { id: 'videt', word: 'Видеть', cat: 'action' },
    { id: 'svet', word: 'Свет', cat: 'state' },
  ];
  const catLegend = CAT_ORDER.map(cat => {
    const count = DECK.filter(g => g.cat === cat).length;
    return `<div class="legend-row cat--${cat}">
      <span class="legend-frame">${FRAME_ONLY(cat)}</span>
      <span class="legend-text"><b>${CATS[cat].plural}</b><small>${CATS[cat].role} · ${count}</small></span>
    </div>`;
  }).join('');

  return `
  <main class="screen start-screen">
    <header class="start-nav">
      <button type="button" class="brand" data-action="go" data-screen="start" aria-label="Обратной рукой — на главную">
        <span class="brand-mark">${glyphSVG('ya')}</span>
        <span class="brand-text"><b>Обратной рукой</b><small>язык знаков</small></span>
      </button>
      <div class="start-nav-links">
        <button type="button" class="btn btn-ghost btn-small" data-action="go" data-screen="oracle" data-key="start-oracle">Оракул</button>
        <button type="button" class="btn btn-ghost btn-small" data-action="go" data-screen="codex" data-key="start-codex">Кодекс</button>
      </div>
    </header>

    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">Скрипторий Семи Ветров · игра-оракул</div>
        <h1 class="display-title">Обратной<br><em>рукой</em></h1>
        <p class="hero-lead">Язык одноросчерковых знаков, который пишут справа налево — той рукой, что ближе к сердцу. Собирай строки из пяти мастей, ставь нажим и зеркало, подделывай печати и пройди путь писца от первой строки до последней.</p>
        <div class="hero-cta">
          <button type="button" class="btn btn-primary btn-large" data-action="start-game" data-key="start-cta">${hasProgress ? 'Продолжить путь' : 'Начать путь'} <span aria-hidden="true">→</span></button>
          <button type="button" class="btn btn-ghost btn-large" data-action="go" data-screen="oracle" data-key="start-oracle-2">Спросить Оракул</button>
        </div>
        <div class="hero-stats">
          <span><b>5</b> глав</span><span><b>${totalCount}</b> узлов пути</span><span><b>${DECK.length}</b> знаков</span><span><b>${done}</b> пройдено</span>
        </div>
      </div>

      <div class="hero-art" aria-label="Пример строки: Я, Видеть, Свет">
        <div class="hero-glow" aria-hidden="true"></div>
        <div class="manuscript hero-page">
          <div class="page-topline"><span>Скрипторий · строка первая</span><span>лист 1</span></div>
          <div class="hero-token-row">
            ${heroTokens.map(t => `<div class="hero-token cat--${t.cat}">
              <div class="hero-token-glyph">${glyphSVG(t.id)}</div>
              <div class="hero-token-label">${t.word}</div>
            </div>`).join('')}
          </div>
          <div class="hero-translit">я вижу свет</div>
          <div class="hero-note"><span class="arrow" aria-hidden="true">⟵</span> рука начинает справа и идёт влево</div>
        </div>
        <div class="hero-float hero-float--a cat--state" aria-hidden="true">
          <span class="float-glyph">${glyphSVG('holod')}</span>
          <span><b>Холод</b><small>зеркало → Тепло</small></span>
        </div>
        <div class="hero-float hero-float--b cat--condition" aria-hidden="true">
          <span class="float-glyph">${glyphSVG('esli')}</span>
          <span><b>Если</b><small>зеркало → Вопреки</small></span>
        </div>
      </div>
    </section>

    <section class="start-lower">
      <article class="panel steps-panel">
        <div class="eyebrow">Как пишут обратной рукой</div>
        <h2 class="panel-title">Три движения стилусом</h2>
        <div class="steps">
          <div class="step">
            <span class="step-num">01</span>
            <h3>Выбери Лика</h3>
            <p>Первый знак справа открывает строку и задаёт активный якорь: «Я», «Он / Она» или «Мы».</p>
          </div>
          <div class="step">
            <span class="step-num">02</span>
            <h3>Добавь Вектор и Образ</h3>
            <p>После Лика идёт действие, затем один или два Образа. Связка, если нужна, всегда замыкает строку.</p>
          </div>
          <div class="step">
            <span class="step-num">03</span>
            <h3>Нажми или отрази</h3>
            <p>Выдели знак в строке и поставь «Нажим» для силы или «Зеркало», чтобы обратить смысл.</p>
          </div>
        </div>
      </article>
      <article class="panel legend-panel">
        <div class="eyebrow">Пять мастей</div>
        <h2 class="panel-title">Анатомия знака</h2>
        <div class="legend-list">${catLegend}</div>
      </article>
    </section>
    <footer class="start-footer">Пиши одной линией. Не отрывай руку. Оставляй строку открытой.</footer>
  </main>`;
}

/* ---------- свиток пути ---------- */

function renderPath() {
  const done = doneCount();
  const pct = Math.round((done / totalCount) * 100);
  const nextIdx = nextUnfinishedIndex();
  const nextEnc = ENCOUNTERS[nextIdx];
  const allDone = done === totalCount;

  const chapters = CHAPTERS.map((ch, ci) => {
    const encs = encountersOfChapter(ci);
    const firstIdx = encIndex(encs[0].id);
    const chapterUnlocked = isUnlocked(firstIdx);
    const chDone = encs.every(e => state.completed[e.id]);
    const chDoneCount = encs.filter(e => state.completed[e.id]).length;
    const isCurrent = !allDone && nextEnc && nextEnc.chapter === ci;

    const nodes = encs.map(enc => {
      const idx = encIndex(enc.id);
      const isDone = Boolean(state.completed[enc.id]);
      const unlocked = isUnlocked(idx);
      const current = !isDone && unlocked && idx === nextIdx;
      const kindLabel = enc.kind === 'forge' ? 'Печать' : 'Строка';
      const foot = isDone ? 'Пройдено · повторить' : !unlocked ? 'Закрыто' : current ? 'Продолжить' : 'Открыть';
      return `<button type="button" class="encounter-node ${isDone ? 'is-done' : ''} ${current ? 'is-current' : ''} ${!unlocked ? 'is-locked' : ''}" style="--ch-color:${ch.color}"
        data-action="open-encounter" data-id="${enc.id}" data-key="node-${enc.id}" ${!unlocked ? 'disabled' : ''}
        aria-label="${esc(enc.title)}. ${esc(kindLabel)}. ${foot}">
        <span class="node-top">
          <span class="node-index">${isDone ? '✓' : String(ci + 1)}</span>
          <span class="node-kind">${kindLabel}${!unlocked ? ' · замок' : ''}</span>
        </span>
        <span class="node-title">${esc(enc.title)}</span>
        <span class="node-task">${esc(enc.task)}</span>
        <span class="node-foot">${foot} <span class="node-arrow" aria-hidden="true">→</span></span>
      </button>`;
    }).join('');

    return `<section class="chapter-card ${chapterUnlocked ? '' : 'is-locked'} ${isCurrent ? 'is-current' : ''} ${chDone ? 'is-done' : ''}" style="--ch-color:${ch.color}" aria-labelledby="chapter-${ch.id}">
      <header class="chapter-head">
        <div class="chapter-numeral" aria-hidden="true">${ch.numeral}</div>
        <div class="chapter-title-wrap">
          <div class="chapter-kicker">Глава ${ci + 1} · ${esc(ch.subtitle)}</div>
          <h2 id="chapter-${ch.id}">${esc(ch.title)}</h2>
          <p class="chapter-epigraph">«${esc(ch.epigraph)}»</p>
        </div>
        <div class="chapter-progress" aria-label="Пройдено ${chDoneCount} из ${encs.length}">
          <span class="chapter-fraction">${chDoneCount}<i>/${encs.length}</i></span>
          <span class="chapter-bar"><span style="width:${Math.round((chDoneCount / encs.length) * 100)}%"></span></span>
        </div>
      </header>
      <p class="chapter-intro">${esc(ch.intro)}</p>
      <div class="encounter-grid">${nodes}</div>
      ${chDone ? `<div class="chapter-outro"><span class="chapter-outro-label">Глава пройдена</span><p>${esc(ch.outro)}</p></div>` : ''}
    </section>`;
  }).join('');

  return `<main class="screen path-screen">
    ${topbar('path')}
    <section class="page-head">
      <div>
        <div class="eyebrow">Свиток пути</div>
        <h1>${allDone ? 'Путь пройден' : 'Пять времён года'}</h1>
        <p>${allDone
          ? 'Все пятнадцать узлов пройдены. Теперь ты можешь писать сам — или спросить Оракул о том, что ещё не сказано.'
          : `Ты — ученик скриптория Семи Ветров. Впереди пять глав, ${totalCount} узлов и одна последняя строка, которую нельзя закончить.`}</p>
      </div>
      <div class="path-progress-card">
        <div class="path-progress-top"><span>Пройдено узлов</span><b>${done} / ${totalCount}</b></div>
        <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${totalCount}" aria-valuenow="${done}"><span style="width:${pct}%"></span></div>
        ${allDone ? `<button type="button" class="btn btn-primary btn-small path-next-btn" data-action="go" data-screen="oracle">Открыть Оракул <span aria-hidden="true">→</span></button>`
          : `<button type="button" class="btn btn-primary btn-small path-next-btn" data-action="open-encounter" data-id="${nextEnc.id}">Продолжить: «${esc(nextEnc.title)}» <span aria-hidden="true">→</span></button>`}
      </div>
    </section>

    <div class="chapter-list">${chapters}</div>

    <footer class="path-foot">
      <p>Прогресс сохраняется в этом браузере. Знаки не исчезают — их можно перечитать в <button type="button" class="link-btn" data-action="go" data-screen="codex">Кодексе</button>.</p>
      <button type="button" class="btn btn-ghost btn-small ${state.resetArmed ? 'is-danger-armed' : ''}" data-action="reset-progress" data-key="reset-progress">${state.resetArmed ? 'Нажми ещё раз, чтобы стереть путь' : 'Начать путь заново'}</button>
    </footer>
  </main>`;
}

/* ---------- общие элементы строки (кампания и оракул) ---------- */

function renderLineTokens(tokens, selected, prefix) {
  if (!tokens.length) {
    return `<div class="line-empty">
      <div class="empty-glyph">${glyphSVG('ya', { frame: true })}</div>
      <p><b>Страница ждёт первого знака</b>Выбери карту из руки — она ляжет справа. Следующие знаки будут пристраиваться слева.</p>
    </div>`;
  }
  return `<div class="sentence-line" role="list" aria-label="Строка, записанная справа налево: ${esc(tokens.map(t => tokenView(t).word).join(', '))}">
    ${tokens.map((t, i) => {
      const v = tokenView(t);
      const sel = i === selected;
      const mirrored = tokenIsMirrored(t);
      return `<button type="button" role="listitem" class="line-token cat--${v.cat} ${t.pressed ? 'is-pressed' : ''} ${mirrored ? 'is-flipped' : ''} ${sel ? 'is-selected' : ''}"
        data-action="select-token" data-index="${i}" data-key="${prefix}-token-${i}" aria-pressed="${sel}"
        aria-label="${esc(v.word)}, ${CATS[v.cat].name}${t.pressed ? ', нажим' : ''}${mirrored ? ', зеркало' : ''}">
        <span class="token-glyph">${glyphSVG(t.baseId, { flipped: t.flipped, pressed: t.pressed })}</span>
        <span class="token-cat">${CATS[v.cat].name}</span>
        <span class="token-word">${esc(v.word)}</span>
        <span class="token-badges">
          ${t.pressed ? '<span class="badge badge-press">нажим</span>' : ''}
          ${mirrored ? '<span class="badge badge-mirror">зеркало</span>' : ''}
        </span>
      </button>`;
    }).join('')}
  </div>`;
}

function renderTokenToolbar(tokens, selected, prefix) {
  if (selected < 0 || !tokens[selected]) {
    return `<div class="toolbar-placeholder">Выбери знак в строке, чтобы поставить нажим, отразить зеркалом или убрать его.</div>`;
  }
  const t = tokens[selected];
  const v = tokenView(t);
  const canMirror = Boolean(GLYPHS[t.baseId].opposite);
  const mirrored = tokenIsMirrored(t);
  return `<div class="token-toolbar" aria-label="Выбранный знак">
    <div class="toolbar-info">
      <span class="toolbar-word">${esc(v.word)}</span>
      <span class="toolbar-cat">${CATS[v.cat].name}${mirrored ? ' · отражён' : ''}</span>
    </div>
    <div class="toolbar-btns">
      <button type="button" class="tool-btn ${t.pressed ? 'is-active' : ''}" data-action="press-token" data-key="${prefix}-press" aria-pressed="${t.pressed}" title="Изменить силу нажима">
        <span class="tool-icon" aria-hidden="true">✒</span> Нажим
      </button>
      <button type="button" class="tool-btn ${mirrored ? 'is-active' : ''}" data-action="mirror-token" data-key="${prefix}-mirror" ${canMirror ? '' : 'disabled'} title="${canMirror ? 'Отразить смысл знака' : 'У этого знака нет зеркальной пары'}">
        <span class="tool-icon" aria-hidden="true">◑</span> Зеркало
      </button>
      <button type="button" class="tool-btn tool-btn--danger" data-action="remove-token" data-key="${prefix}-remove" title="Убрать знак из строки">
        <span class="tool-icon" aria-hidden="true">✕</span> Убрать
      </button>
    </div>
  </div>`;
}

function renderGrammarStatus(tokens, prefix) {
  if (!tokens.length) {
    return `<div class="status-line"><span class="status-dot"></span><span>Строка пока пуста. Начни с Лика.</span></div>`;
  }
  const parsed = parseSentence(tokens);
  const tension = lineTension(tokens);
  let html = '';
  if (parsed.valid) {
    html += `<div class="status-line"><span class="status-ok">✓ Грамматика в порядке</span></div>`;
  } else {
    html += `<div class="status-line"><span class="status-warn">Порядок строки:</span></div>
      <ul class="grammar-errors">${parsed.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`;
  }
  if (tension.length) {
    html += tension.map(n => `<div class="tension-note"><b>Напряжение строки.</b> ${esc(n)}</div>`).join('');
  }
  return html;
}

function renderLinePanel({ tokens, selected, prefix, title, eyebrow, lineHint = true, actionsHtml, feedbackHtml = '', extraClass = '' }) {
  return `<div class="paper-panel ${extraClass}">
    <div class="paper-head">
      <div>
        <div class="eyebrow">${esc(eyebrow)}</div>
        <h2>${esc(title)}</h2>
      </div>
      ${lineHint ? `<div class="rtl-hint" aria-hidden="true"><span>рука</span><span class="arrow">⟵</span></div>` : ''}
    </div>
    <div class="slot-strip" aria-hidden="true">
      <span class="slot-placeholder">Лик</span>
      <span class="slot-placeholder">Вектор</span>
      <span class="slot-placeholder">Образ</span>
      <span class="slot-placeholder">Связка</span>
    </div>
    <div class="line-wrap ${feedbackHtml ? '' : ''}">${renderLineTokens(tokens, selected, prefix)}</div>
    <div class="line-decoded">
      <span class="decoded-label">Подстрочник</span>
      <span class="decoded-text">${tokens.length ? esc(literalLine(tokens)) : '—'}</span>
    </div>
    <div class="line-status">${renderGrammarStatus(tokens, prefix)}</div>
    ${renderTokenToolbar(tokens, selected, prefix)}
    <div class="line-actions">${actionsHtml}</div>
    ${feedbackHtml}
  </div>`;
}

function renderHintCard(enc, hintLevel, solutionShown) {
  const hints = enc.hints || [];
  const allShown = hintLevel >= hints.length;
  const solution = enc.kind === 'forge' && enc.target
    ? 'Полное решение: ' + Object.keys(BUST_MODULES).map(m => `${BUST_MODULES[m].label} — ${BUST_MODULES[m].options[enc.target[m]].label}`).join(' · ') + '.'
    : solutionHint(enc);
  const items = hints.slice(0, hintLevel).map((h, i) => `<div class="hint-item"><b>Подсказка ${i + 1}.</b> ${esc(h)}</div>`).join('');
  const btnLabel = !allShown ? (hintLevel === 0 ? 'Подсказать' : 'Ещё подсказка') : solutionShown ? 'Решение открыто' : 'Показать решение';
  return `<article class="hint-card">
    <div class="hint-head">
      <div>
        <div class="eyebrow">Заметки на полях</div>
        <strong class="hint-title">${hintLevel ? `Открыто подсказок: ${Math.min(hintLevel, hints.length)} из ${hints.length}` : 'Нужна подсказка?'}</strong>
      </div>
      <button type="button" class="btn btn-ghost btn-small" data-action="hint-next" data-key="hint-next" ${allShown && solutionShown ? 'disabled' : ''}>${btnLabel}</button>
    </div>
    ${items ? `<div class="hints-list">${items}${solutionShown && solution ? `<div class="hint-item hint-item--solution"><b>Последний штрих.</b> ${esc(solution)}</div>` : ''}</div>` : (solutionShown && solution ? `<div class="hints-list"><div class="hint-item hint-item--solution"><b>Полное решение.</b> ${esc(solution)}</div></div>` : '')}
  </article>`;
}

function renderFeedback(feedback) {
  if (!feedback) return '';
  if (feedback.type === 'ok') {
    return `<div class="feedback feedback--ok" role="status"><strong>${esc(feedback.title || 'Верно')}</strong>${feedback.items?.length ? `<ul>${feedback.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</div>`;
  }
  const items = feedback.items || [];
  return `<div class="feedback feedback--error" role="alert">
    <strong>${esc(feedback.title || 'Пока не сходится')}</strong>
    ${items.length ? `<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
  </div>`;
}

/* ---------- игровой узел ---------- */

function initPlay(enc) {
  state.play = {
    encId: enc.id,
    tokens: [],
    selected: -1,
    hintLevel: 0,
    solutionShown: false,
    feedback: null,
    forge: enc.kind === 'forge' ? { ...enc.initial } : null,
    forgeDiff: [],
    shake: false,
  };
  state.modal = null;
}

function playMechanics(enc) {
  const chips = [];
  if ((enc.goals || []).some(g => g.type === 'dominant')) chips.push('нажим');
  if ((enc.goals || []).some(g => g.type === 'mirrored')) chips.push('зеркало');
  if (enc.kind === 'forge') chips.push('модули бюста');
  const imageCount = (enc.goals || []).filter(g => g.role === 'image' && g.type === 'slot').length;
  if (imageCount >= 2) chips.push('два Образа');
  if ((enc.goals || []).some(g => g.role === 'condition')) chips.push('связка');
  if (!chips.length) chips.push('первая строка');
  return chips;
}

function renderGoals(enc, play) {
  if (enc.kind === 'forge') {
    return Object.keys(BUST_MODULES).map(mod => {
      const cur = BUST_MODULES[mod].options[play.forge[mod]].label;
      const met = play.forge[mod] === enc.target[mod];
      return `<div class="goal ${met ? 'is-met' : ''}"><span class="goal-check" aria-hidden="true">${met ? '✓' : ''}</span><span>${esc(BUST_MODULES[mod].label)}: <b>${esc(cur)}</b></span></div>`;
    }).join('');
  }
  return (enc.goals || []).map(g => {
    const met = goalMet(g, play.tokens);
    return `<div class="goal ${met ? 'is-met' : ''}"><span class="goal-check" aria-hidden="true">${met ? '✓' : ''}</span><span>${esc(g.label)}</span></div>`;
  }).join('');
}

function renderEncounterSentence(enc, play) {
  const used = new Set(play.tokens.map(t => t.handIndex).filter(i => i != null));
  const handCards = enc.hand.map((card, i) => {
    const cardId = typeof card === 'string' ? card : card.id;
    const flipped = typeof card === 'string' ? false : Boolean(card.flipped);
    const v = viewCard(cardId, flipped);
    const isUsed = used.has(i);
    return `<button type="button" class="hand-card cat--${v.cat} ${isUsed ? 'is-used' : ''}" data-action="select-hand-card" data-index="${i}" data-key="hand-${i}" ${isUsed ? 'disabled' : ''} aria-label="${esc(v.word)}, ${CATS[v.cat].name}${flipped ? ', отражённая карта' : ''}">
      ${flipped ? '<span class="card-flag">зеркало</span>' : ''}
      <span class="card-cat">${CATS[v.cat].name}</span>
      <span class="card-glyph">${glyphSVG(cardId, { flipped })}</span>
      <span class="card-word">${esc(v.word)}</span>
      <span class="card-gloss">${esc(v.gloss)}</span>
    </button>`;
  }).join('');
  const freeCount = enc.hand.length - used.size;
  const actions = `<button type="button" class="btn btn-primary" data-action="check-encounter" data-key="check-encounter">Сверить строку <span aria-hidden="true">→</span></button>
    <button type="button" class="btn btn-ghost" data-action="clear-line" data-key="clear-line" ${play.tokens.length ? '' : 'disabled'}>Очистить</button>`;
  return `
    ${renderLinePanel({
      tokens: play.tokens, selected: play.selected, prefix: 'play',
      eyebrow: 'Пиши справа налево', title: 'Строка',
      actionsHtml: actions, feedbackHtml: renderFeedback(play.feedback),
    })}
    <div class="hand-panel">
      <div class="hand-head">
        <div><div class="eyebrow">Рука</div><h3>Знаки на столе</h3></div>
        <span class="hand-count">${freeCount ? `свободно карт: ${freeCount}` : 'все карты в строке'}</span>
      </div>
      <div class="hand-cards">${handCards}</div>
      <p class="hand-tip">Нажми на карту — она ляжет в строку. Знак в строке можно выбрать и изменить: нажим, зеркало, убрать. <span class="kbd-hint">Горячие клавиши: <kbd>N</kbd> нажим, <kbd>M</kbd> зеркало, <kbd>Delete</kbd> убрать, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> сверить.</span></p>
    </div>`;
}

function renderEncounterForge(enc, play) {
  const cur = play.forge;
  const moduleControls = Object.keys(BUST_MODULES).map(mod => {
    const modInfo = BUST_MODULES[mod];
    const diff = play.forgeDiff.includes(mod);
    const opts = Object.entries(modInfo.options).map(([opt, info]) =>
      `<button type="button" class="module-btn ${cur[mod] === opt ? 'is-active' : ''}" data-action="forge-set" data-module="${mod}" data-option="${opt}" data-key="forge-${mod}-${opt}" aria-pressed="${cur[mod] === opt}">${esc(info.label)}</button>`
    ).join('');
    return `<div class="module-group ${diff ? 'is-diff' : ''}">
      <div class="module-label">${esc(modInfo.label)}${diff ? ' · не совпадает' : ''}</div>
      <div class="module-options">${opts}</div>
    </div>`;
  }).join('');
  const describe = mods => Object.keys(BUST_MODULES).map(m => BUST_MODULES[m].options[mods[m]].label).join(' · ');
  const actions = `<button type="button" class="btn btn-primary" data-action="check-encounter" data-key="check-encounter">Сверить печать <span aria-hidden="true">→</span></button>
    <button type="button" class="btn btn-ghost" data-action="forge-reset" data-key="forge-reset">Сбросить бюст</button>`;
  return `<div class="paper-panel forge-panel">
    <div class="paper-head">
      <div>
        <div class="eyebrow">Печать из четырёх модулей</div>
        <h2>Собери бюст</h2>
      </div>
      <div class="rtl-hint" aria-hidden="true"><span>код</span><span class="arrow">⟷</span></div>
    </div>
    <div class="forge-stage">
      <div class="seal-box seal-box--current">
        <div class="eyebrow">Твоя печать</div>
        <div class="seal-large">${sealSVG(cur)}</div>
        <div class="seal-caption">${esc(describe(cur))}</div>
      </div>
      <div class="seal-vs" aria-hidden="true">⟷</div>
      <div class="seal-box seal-box--target">
        <div class="eyebrow">Образец на полях</div>
        <div class="seal-large">${sealSVG(enc.target)}</div>
        <div class="seal-caption">${esc(describe(enc.target))}</div>
      </div>
    </div>
    <div class="forge-modules">${moduleControls}</div>
    <div class="line-actions">${actions}</div>
    ${renderFeedback(play.feedback)}
  </div>`;
}

function renderPlay() {
  const play = state.play;
  const enc = play ? encById(play.encId) : null;
  if (!enc) return renderPath();
  const ch = chapterOf(enc);
  const idx = encIndex(enc.id);
  const mech = playMechanics(enc).map(m => `<span class="meta-chip">${esc(m)}</span>`).join('');
  const sceneParas = paragraphs(enc.scene);
  const isForge = enc.kind === 'forge';
  const body = isForge ? renderEncounterForge(enc, play) : renderEncounterSentence(enc, play);

  return `<main class="screen play-screen" style="--ch-color:${ch.color}">
    ${topbar('path')}
    <div class="play-top">
      <button type="button" class="btn btn-ghost btn-small" data-action="go" data-screen="path" data-key="back-path"><span aria-hidden="true">←</span> К свитку пути</button>
      <div class="play-crumb">
        <span class="chapter-pill" style="--ch-color:${ch.color}">${ch.numeral} · ${esc(ch.title)}</span>
        <span class="play-counter">Узел ${idx + 1} из ${totalCount}${state.completed[enc.id] ? ' · пройден' : ''}</span>
      </div>
    </div>

    <header class="encounter-head">
      <div>
        <div class="eyebrow">${isForge ? 'Глава печатей · подделка бюста' : 'Урок строки'}</div>
        <h1>${esc(enc.title)}</h1>
      </div>
      <div class="encounter-meta">${mech}</div>
    </header>

    <div class="play-grid">
      <aside class="scene-column">
        <article class="scroll-card">
          <div class="scroll-ornament" aria-hidden="true">✦</div>
          <div class="scene-text">${sceneParas}</div>
        </article>
        <article class="task-card">
          <div class="eyebrow">Задание</div>
          <p class="task-text">${esc(enc.task)}</p>
          <div class="goal-list" aria-label="Цели узла">${renderGoals(enc, play)}</div>
        </article>
        ${renderHintCard(enc, play.hintLevel, play.solutionShown)}
      </aside>
      <section class="work-column" aria-label="Рабочая область">${body}</section>
    </div>
    ${renderModal()}
  </main>`;
}

/* ---------- модальное окно успеха ---------- */

function renderModal() {
  const modal = state.modal;
  if (!modal || modal.type !== 'success') return '';
  const enc = encById(modal.encId);
  if (!enc) return '';
  const ch = chapterOf(enc);
  const idx = encIndex(enc.id);
  const next = ENCOUNTERS[idx + 1] || null;
  const isFinale = !next;
  const completedNow = doneCount();
  const sigilMap = { 'Я': 'ya', 'Мы': 'my', 'Он / Она': 'on' };
  const sigilId = enc.kind === 'forge' ? 'master' : (enc.solution ? (sigilMap[enc.solution[0]] || 'ya') : 'ya');
  const nextChapter = next ? CHAPTERS[next.chapter] : null;
  const nextLineLabel = next
    ? (next.chapter !== enc.chapter ? `В главу ${nextChapter.numeral} · ${nextChapter.title}` : 'Следующая строка')
    : 'Завершить путь';

  return `<div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="success-title">
    <div class="modal success-modal" style="--ch-color:${ch.color}">
      <div class="success-sigil cat--agent">${glyphSVG(sigilId)}</div>
      <div class="eyebrow">${isFinale ? 'Финал пути' : modal.chapterJustFinished ? 'Глава пройдена' : 'Узел пройден'}</div>
      <h2 id="success-title">${esc(enc.success.title)}</h2>
      <div class="success-text">${paragraphs(enc.success.text)}</div>
      <div class="lesson">
        <span>Закон строки</span>
        <p>${esc(enc.success.lesson)}</p>
      </div>
      ${modal.chapterJustFinished && !isFinale ? `<div class="chapter-outro-card" style="--ch-color:${ch.color}">
        <span class="chapter-outro-label">Глава ${ch.numeral} · ${esc(ch.title)} пройдена</span>
        <p>${esc(ch.outro)}</p>
      </div>` : ''}
      ${isFinale ? `<div class="finale-card">
        <span class="chapter-outro-label">Обратной рукой</span>
        <p>${esc(CHAPTERS[CHAPTERS.length - 1].outro)}</p>
        <div class="finale-stats"><span><b>${ENCOUNTERS.length}</b> узлов</span><span><b>${DECK.length}</b> знаков</span><span><b>5</b> мастей</span><span><b>1</b> открытая строка</span></div>
      </div>` : ''}
      ${next && next.chapter !== enc.chapter ? `<div class="next-chapter-note"><span>Дальше</span><b>Глава ${nextChapter.numeral} · ${esc(nextChapter.title)}</b><p>«${esc(nextChapter.epigraph)}»</p></div>` : ''}
      <div class="success-actions">
        ${next
          ? `<button type="button" class="btn btn-primary" data-action="next-encounter" data-id="${next.id}" data-key="modal-next">${esc(nextLineLabel)} <span aria-hidden="true">→</span></button>`
          : `<button type="button" class="btn btn-primary" data-action="go" data-screen="oracle" data-key="modal-next">Открыть Оракул <span aria-hidden="true">→</span></button>`}
        <button type="button" class="btn btn-ghost" data-action="go" data-screen="path" data-key="modal-path">К свитку пути</button>
        ${isFinale ? `<button type="button" class="btn btn-ghost" data-action="go" data-screen="codex" data-key="modal-codex">Перечитать Кодекс</button>` : ''}
      </div>
    </div>
  </div>`;
}

/* ---------- оракул ---------- */

const DECK_ORDERED = CAT_ORDER.flatMap(cat => DECK.filter(g => g.cat === cat));

function renderOracleAnswer(o) {
  if (o.error) {
    return `<div class="oracle-answer" id="oracle-answer">
      <div class="eyebrow">Оракул молчит</div>
      <h2 class="answer-title">Строка не сложилась</h2>
      <div class="feedback feedback--error" role="alert">
        <strong>Поправь порядок знаков</strong>
        <ul>${o.error.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
      </div>
    </div>`;
  }
  if (!o.result) {
    return `<div class="oracle-answer oracle-answer--empty" id="oracle-answer">
      <div class="empty-glyph">${glyphSVG('iskat')}</div>
      <div class="eyebrow">Оракул ждёт строку</div>
      <h2 class="answer-title">Собери вопрос из знаков</h2>
      <p class="answer-lead">Выбери Лика, Вектор и хотя бы один Образ. Если хочешь, добавь второй Образ и Связку — она всегда замыкает строку. Зеркало и нажим меняют оттенок толкования.</p>
      <button type="button" class="btn btn-primary" data-action="oracle-random" data-key="oracle-random-empty">Вытянуть случайную строку <span aria-hidden="true">✦</span></button>
    </div>`;
  }
  const r = o.result;
  const tension = lineTension(o.tokens);
  return `<div class="oracle-answer" id="oracle-answer">
    <div class="eyebrow">Оракул отвечает</div>
    ${r.question ? `<div class="answer-question">«${esc(r.question)}»</div>` : ''}
    <div class="answer-glyph-row" aria-hidden="true">
      ${o.tokens.map(t => {
        const v = tokenView(t);
        return `<span class="answer-glyph cat--${v.cat}">${glyphSVG(t.baseId, { flipped: t.flipped, pressed: t.pressed })}</span>`;
      }).join('')}
    </div>
    <div class="answer-line">${esc(r.line)}</div>
    <p class="answer-text">${esc(r.text)}</p>
    ${r.advice ? `<div class="answer-advice"><b>Совет Оракула.</b> ${esc(r.advice)}</div>` : ''}
    ${tension.length ? `<div class="answer-tension"><b>Напряжение строки.</b> ${esc(tension.join(' '))}</div>` : ''}
    <div class="answer-actions">
      <button type="button" class="btn btn-primary btn-small" data-action="oracle-random" data-key="oracle-again">Ещё одна строка <span aria-hidden="true">✦</span></button>
      <button type="button" class="btn btn-ghost btn-small" data-action="oracle-share" data-key="oracle-share">Скопировать толкование</button>
    </div>
  </div>`;
}

function renderOracle() {
  const o = state.oracle;
  const tokens = o.tokens;
  const usedIds = new Set(tokens.map(t => t.baseId + ':' + t.flipped + ':' + t.pressed));
  const filters = [['all', 'Все'], ...CAT_ORDER.map(c => [c, CATS[c].plural])].map(([id, label]) =>
    `<button type="button" class="chip ${id !== 'all' ? `cat--${id}` : ''} ${o.filter === id ? 'is-active' : ''}" data-action="oracle-filter" data-filter="${id}" data-key="oracle-filter-${id}" aria-pressed="${o.filter === id}">${label}</button>`
  ).join('');
  const deckItems = DECK_ORDERED.filter(g => o.filter === 'all' || g.cat === o.filter).map(g => {
    const v = viewCard(g.id, false);
    return `<button type="button" class="deck-card cat--${g.cat}" data-action="oracle-add" data-id="${g.id}" data-key="oracle-add-${g.id}" aria-label="Добавить знак ${esc(g.word)}, ${CATS[g.cat].name}" title="${esc(g.desc)}">
      <span class="deck-card-plus" aria-hidden="true">+</span>
      <span class="deck-card-glyph">${glyphSVG(g.id)}</span>
      <span class="deck-card-word">${esc(g.word)}</span>
      <span class="deck-card-cat">${CATS[g.cat].name}</span>
    </button>`;
  }).join('');

  const actions = `<button type="button" class="btn btn-primary" data-action="oracle-interpret" data-key="oracle-interpret">Истолковать строку <span aria-hidden="true">→</span></button>
    <button type="button" class="btn btn-ghost" data-action="oracle-random" data-key="oracle-random">Случайный расклад <span aria-hidden="true">✦</span></button>
    <button type="button" class="btn btn-ghost" data-action="oracle-clear" data-key="oracle-clear" ${tokens.length ? '' : 'disabled'}>Очистить</button>`;

  return `<main class="screen oracle-screen">
    ${topbar('oracle')}
    <section class="page-head">
      <div>
        <div class="eyebrow">Оракул скриптория</div>
        <h1>Спроси строкой</h1>
        <p>Оракул не предсказывает будущее — он читает то, что ты уже написал. Задай вопрос, собери строку из знаков колоды и услышь, что она говорит, когда её читают справа налево.</p>
      </div>
      <div class="oracle-head-note"><span class="glyph-note">${glyphSVG('svet')}</span><p>Один и тот же знак под нажимом звучит громче, а в зеркале — наоборот.</p></div>
    </section>

    <div class="oracle-grid">
      <section class="oracle-builder" aria-label="Сборка вопроса">
        <div class="question-panel">
          <label for="oracle-question-select">Твой вопрос к Оракулу</label>
          <div class="question-controls">
            <select id="oracle-question-select" data-change="oracle-question" data-key="oracle-question-select">
              ${ORACLE_QUESTIONS.map(q => `<option value="${esc(q)}" ${o.question === q && !o.custom ? 'selected' : ''}>${esc(q)}</option>`).join('')}
            </select>
            <input type="text" data-input="oracle-custom" data-key="oracle-custom" value="${esc(o.custom)}" placeholder="…или напиши свой вопрос" maxlength="120" aria-label="Свой вопрос к Оракулу">
          </div>
        </div>

        ${renderLinePanel({
          tokens: o.tokens, selected: o.selected, prefix: 'oracle',
          eyebrow: 'Строка вопроса', title: 'Расклад', lineHint: true,
          actionsHtml: actions,
          feedbackHtml: renderFeedback(o.feedback),
        })}

        <div class="deck-panel">
          <div class="deck-head">
            <div><div class="eyebrow">Колода знаков</div><h3>Выбери знак</h3></div>
            <div class="filter-chips" role="group" aria-label="Фильтр мастей">${filters}</div>
          </div>
          <div class="oracle-deck">${deckItems}</div>
        </div>
      </section>

      <aside class="oracle-result-col" aria-label="Толкование Оракула">
        ${renderOracleAnswer(o)}
        <div class="oracle-tip">
          <b>Как читать толкование.</b> Лик отвечает, кто действует; Вектор — что происходит; Состояния и Ресурсы — что ты несёшь и на что опираешься; Связка показывает, при каком условии всё это верно. Зеркало переворачивает смысл образа, а нажим делает знак главным.
        </div>
        <div class="oracle-quick">
          <div class="eyebrow">Быстрые вопросы</div>
          <div class="quick-list">
            ${ORACLE_QUESTIONS.slice(0, 4).map((q, i) => `<button type="button" class="quick-q" data-action="oracle-set-question" data-question="${esc(q)}" data-key="quick-q-${i}">${esc(q)}</button>`).join('')}
          </div>
        </div>
      </aside>
    </div>
  </main>`;
}

/* ---------- кодекс ---------- */

const LAWS = [
  { icon: '◉', title: 'Активный якорь', text: 'Первый знак справа — Лик. Он задаёт, о ком говорит вся строка: <b>«Я»</b> — твоя воля, <b>«Он / Она»</b> — другой, <b>«Мы»</b> — круг. Пока якорь не сменишь, строка говорит о тебе.' },
  { icon: '≡', title: 'Порядок строки', text: 'Лик → Вектор → один или два Образа → необязательная Связка. Строка пишется и читается <b>справа налево</b>. Второй Лик, второй Вектор или Образ после Связки ломают грамматику.' },
  { icon: '◇', title: 'Два Образа', text: 'После Вектора могут идти <b>Состояние и Ресурс</b> — в любом порядке. Это два крыла одной мысли: каково это и на что опирается. Третий Образ в строку не помещается.' },
  { icon: '⬡', title: 'Связка замыкает', text: '<b>«Если», «Или», «Но», «Потому что», «Чтобы»</b> всегда стоят последними. Они не решают за читателя, а оставляют строку открытой: условием, выбором, возражением, причиной или целью.' },
  { icon: '✒', title: 'Нажим', text: 'Выбранный знак пишется толще, темнее и чуть крупнее. Нажим на <b>Лике</b> делает субъекта главным, на <b>Векторе</b> превращает строку в приказ. Два нажима в одной строке спорят друг с другом.' },
  { icon: '◑', title: 'Зеркало', text: 'Отражение меняет не форму, а направление смысла: <b>Холод ↔ Тепло</b>, <b>Свет ↔ Тьма</b>, <b>Покой ↔ Тревога</b>, <b>Помнить ↔ Забыть</b>, <b>Открыть ↔ Закрыть</b>, <b>Если ↔ Вопреки</b>. Не у каждого знака есть пара.' },
  { icon: '⚡', title: 'Конфликт', text: 'Если в строке встречаются противоположные образы (например, <b>Свет</b> и <b>Тьма</b>) или два знака под нажимом, возникает напряжение. Грамматика не ломается, но смысл начинает спорить сам с собой — Оракул называет это вслух.' },
];

const NPCS = [
  { id: 'aya', name: 'Ая', role: 'Веснянка · ученица скриптория', extra: 'Говорит коротко и замечает, когда строка врёт. Первой протянула тебе стилус и не терпит, когда за всех говорят одним лицом.' },
  { id: 'master', name: 'Мастер', role: 'Наставник · пучок и очки', extra: 'Его печать — код из четырёх модулей: причёска, взгляд, плечи и знак на груди. Учит, что бюст можно повторить, а можно подделать.' },
  { id: 'tishina', name: 'Тишина', role: 'Первый писец · стёрший себя', extra: 'Стёр собственное лицо, чтобы никто не прочёл его по бюсту. Не отвечает прямо — проверяет, умеешь ли ты назвать того, кого не знаешь в лицо.' },
  { id: 'on', name: 'Безликий «Он / Она»', role: 'Незнакомец · три черты и точка', extra: 'Просит, подчиняется приказу, получает имя в строке. Меняет лицо, но не грамматику: безликий Лик — такой же активный якорь.' },
];

function renderCodex() {
  const filter = state.codex.filter;
  const cats = CAT_ORDER.map(cat => {
    const info = CATS[cat];
    const count = DECK.filter(g => g.cat === cat).length;
    return `<article class="cat-card cat--${cat}">
      <div class="frame-preview">${FRAME_ONLY(cat)}</div>
      <div>
        <div class="kp">${esc(info.frame)}</div>
        <h3>${esc(info.plural)}</h3>
        <p class="role">${esc(info.role)}</p>
        <p class="hint">${esc(info.hint)}</p>
      </div>
      <span class="count">${count} знаков</span>
    </article>`;
  }).join('');

  const laws = LAWS.map(law => `<article class="law-card">
    <h3><span class="law-icon" aria-hidden="true">${law.icon}</span>${law.title}</h3>
    <p>${law.text}</p>
  </article>`).join('');

  const registerCard = `<article class="law-card law-card--wide">
    <h3><span class="law-icon" aria-hidden="true">◠</span>Регистры «Я» и «Мы»</h3>
    <div class="register-row">
      <div class="register-item"><span class="mini-glyph">${REGISTER_DIAGRAMS.yaFull()}</span><b>Я</b><span>полный бюст · личная воля</span></div>
      <div class="register-item"><span class="mini-glyph">${REGISTER_DIAGRAMS.on()}</span><b>Он / Она</b><span>безликий · другой</span></div>
      <div class="register-item"><span class="mini-glyph">${glyphSVG('my')}</span><b>Мы</b><span>неличное · я + группа</span></div>
      <div class="register-item"><span class="mini-glyph">${REGISTER_DIAGRAMS.aiFull()}</span><b>Я для ИИ</b><span>знак над опорой · небиологический разум</span></div>
    </div>
    <p>«Я» — полный бюст с плечами, который на письме можно укрупнять. Безликий «Он / Она» — три черты и точка: так пишут о том, кого не знают в лицо. Неличное <b>«Мы»</b> — знак «Я + группа», а соборное «мы» собирается из нескольких бюстов «Я» в шапке текста. Для небиологического разума «Я» строится иначе: упрощённый знак поднят над строкой на фигурной опоре, а в строчном регистре остаётся одним знаком без опоры.</p>
  </article>`;

  const npcs = NPCS.map(n => {
    const g = GLYPHS[n.id];
    return `<article class="npc-card cat--agent">
      <div class="npc-head">
        <span class="npc-glyph">${glyphSVG(n.id)}</span>
        <div><h3>${esc(n.name)}</h3><span class="npc-role">${esc(n.role)}</span></div>
      </div>
      <p>${esc(g.desc)}</p>
      <p class="npc-extra">${esc(n.extra)}</p>
    </article>`;
  }).join('');

  const deckFilters = [['all', 'Все знаки'], ...CAT_ORDER.map(c => [c, CATS[c].plural])].map(([id, label]) =>
    `<button type="button" class="chip ${id !== 'all' ? `cat--${id}` : ''} ${filter === id ? 'is-active' : ''}" data-action="codex-filter" data-filter="${id}" data-key="codex-filter-${id}" aria-pressed="${filter === id}">${label}</button>`
  ).join('');

  const cards = DECK_ORDERED.filter(g => filter === 'all' || g.cat === filter).map(g => `<article class="glyph-card cat--${g.cat}">
    <div class="glyph-card-top">
      <span class="glyph-card-glyph">${glyphSVG(g.id)}</span>
      <div class="glyph-card-head">
        <h4>${esc(g.word)}</h4>
        <span class="glyph-gloss">${esc(g.gloss)}</span>
        <span class="cat-tag">${CATS[g.cat].name}</span>
      </div>
    </div>
    <p>${esc(g.desc)}</p>
    ${g.opposite ? `<div class="mirror-note"><span>зеркало</span><b>${esc(g.opposite)}</b></div>` : ''}
  </article>`).join('');

  return `<main class="screen codex-screen">
    ${topbar('codex')}
    <section class="page-head">
      <div>
        <div class="eyebrow">Кодекс скриптория</div>
        <h1>Язык обратной руки</h1>
        <p>Знаки «Обратной рукой» пишут одной непрерывной линией, начиная справа — той рукой, что ближе к сердцу. Пять мастей, пять правил и несколько пространственных операций: вот и весь язык, которым можно сказать почти всё.</p>
      </div>
      <div class="codex-ornament" aria-hidden="true">
        <span class="cat--agent">${glyphSVG('ya')}</span>
        <span class="cat--action">${glyphSVG('pisat')}</span>
        <span class="cat--resource">${glyphSVG('slovo')}</span>
      </div>
    </section>

    <section class="codex-section" aria-labelledby="codex-cats">
      <div class="section-head"><span class="num">01</span><h2 id="codex-cats">Пять мастей</h2><p>Форма рамки подсказывает роль знака ещё до того, как ты прочтёшь слово.</p></div>
      <div class="cat-grid">${cats}</div>
    </section>

    <section class="codex-section" aria-labelledby="codex-laws">
      <div class="section-head"><span class="num">02</span><h2 id="codex-laws">Законы строки</h2><p>Грамматика здесь — не список запретов, а способ сделать мысль читаемой с первого взгляда.</p></div>
      <div class="law-grid">${laws}${registerCard}</div>
    </section>

    <section class="codex-section" aria-labelledby="codex-npcs">
      <div class="section-head"><span class="num">03</span><h2 id="codex-npcs">Обитатели скриптория</h2><p>Каждый из них когда-то был строкой. Некоторые остались ею до сих пор.</p></div>
      <div class="npc-grid">${npcs}</div>
    </section>

    <section class="codex-section" aria-labelledby="codex-deck">
      <div class="section-head"><span class="num">04</span><h2 id="codex-deck">Полная колода</h2><p>${DECK.length} канонических знаков с глоссами и описаниями. Отражённые значения указаны отдельно.</p></div>
      <div class="filter-chips codex-filters" role="group" aria-label="Фильтр знаков по масти">${deckFilters}</div>
      <div class="deck-grid">${cards}</div>
    </section>
    <footer class="codex-foot">«Всё, что ты напишешь, будет относиться к тебе — пока ты не назовёшь другого».</footer>
  </main>`;
}

/* ---------- рендер ---------- */

function getFocusKey() {
  const el = document.activeElement;
  return el && el.dataset && el.dataset.key ? el.dataset.key : '';
}

function render(opts = {}) {
  const keepScroll = Boolean(opts.keepScroll);
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const focusKey = Object.prototype.hasOwnProperty.call(opts, 'focusKey') ? opts.focusKey : getFocusKey();
  let html;
  if (state.screen === 'start') html = renderStart();
  else if (state.screen === 'path') html = renderPath();
  else if (state.screen === 'play') html = renderPlay();
  else if (state.screen === 'oracle') html = renderOracle();
  else html = renderCodex();
  app.innerHTML = html;
  window.scrollTo(0, keepScroll ? scrollY : 0);
  if (focusKey) {
    const el = [...app.querySelectorAll('[data-key]')].find(n => n.dataset.key === focusKey);
    if (el && !el.disabled) el.focus({ preventScroll: true });
  }
}

/* ---------- действия ---------- */

function go(screen) {
  state.modal = null;
  state.resetArmed = false;
  state.screen = screen;
  render({ keepScroll: false, focusKey: screen === 'start' ? null : `nav-${screen}` });
}

function openEncounter(id) {
  const enc = encById(id);
  if (!enc) return;
  const idx = encIndex(id);
  if (!isUnlocked(idx)) {
    toast('Этот узел ещё закрыт — сначала пройди предыдущую строку.', 'error');
    return;
  }
  initPlay(enc);
  state.screen = 'play';
  render({ keepScroll: false, focusKey: null });
}

function completeEncounter(enc) {
  const wasDone = Boolean(state.completed[enc.id]);
  state.completed[enc.id] = true;
  saveProgress();
  const chEncs = encountersOfChapter(enc.chapter);
  const chapterDone = chEncs.every(e => state.completed[e.id]);
  const isLastChapter = enc.chapter === CHAPTERS.length - 1;
  state.modal = {
    type: 'success', encId: enc.id,
    chapterJustFinished: !wasDone && chapterDone && !isLastChapter,
  };
  if (state.play) state.play.feedback = null;
  render({ keepScroll: false, focusKey: 'modal-next' });
  toast(wasDone ? 'Узел пройден снова — строка выдержала проверку.' : 'Строка легла. Узел пути пройден!', 'success');
}

function checkEncounter() {
  const play = state.play;
  if (!play) return;
  const enc = encById(play.encId);
  if (!enc) return;

  if (enc.kind === 'forge') {
    const diff = Object.keys(BUST_MODULES).filter(m => play.forge[m] !== enc.target[m]);
    if (!diff.length) { completeEncounter(enc); return; }
    play.forgeDiff = diff;
    play.feedback = {
      type: 'error', title: 'Печать не совпала',
      items: ['Расходятся модули: ' + diff.map(m => BUST_MODULES[m].label.toLowerCase()).join(', ') + '. Сверься с образцом на полях.'],
    };
    toast('Оттиск не совпадает — проверь отмеченные модули.', 'error');
    render({ keepScroll: true, focusKey: 'check-encounter' });
    return;
  }

  const parsed = parseSentence(play.tokens);
  const goals = enc.goals || [];
  const missing = goals.filter(g => !goalMet(g, play.tokens));
  if (parsed.valid && missing.length === 0) { completeEncounter(enc); return; }

  const items = [];
  parsed.errors.forEach(e => items.push('Грамматика: ' + e));
  if (missing.length) items.push(`Не выполнено целей: ${missing.length} из ${goals.length}. Сверься со списком целей.`);
  play.feedback = { type: 'error', title: 'Строка пока не сложилась', items: [...new Set(items)] };
  toast('Пока не сходится — проверь порядок знаков и цели.', 'error');
  render({ keepScroll: true, focusKey: 'check-encounter' });
}

function activeLine() {
  if (state.screen === 'oracle') return { obj: state.oracle, prefix: 'oracle', isOracle: true };
  if (state.screen === 'play' && state.play) return { obj: state.play, prefix: 'play', isOracle: false };
  return null;
}

function selectedToken() {
  const line = activeLine();
  if (!line) return null;
  const obj = line.obj;
  if (obj.selected < 0 || !obj.tokens[obj.selected]) return null;
  return { token: obj.tokens[obj.selected], index: obj.selected, line };
}

function actionPressToken() {
  const sel = selectedToken();
  if (!sel) return;
  sel.token.pressed = !sel.token.pressed;
  sel.line.obj.feedback = null;
  if (sel.line.isOracle) oracleClearAnswer();
  render({ keepScroll: true, focusKey: `${sel.line.prefix}-press` });
}

function actionMirrorToken() {
  const sel = selectedToken();
  if (!sel) return;
  if (!GLYPHS[sel.token.baseId].opposite) {
    toast('У этого знака нет зеркальной пары.', 'info');
    return;
  }
  sel.token.flipped = !sel.token.flipped;
  sel.line.obj.feedback = null;
  if (sel.line.isOracle) oracleClearAnswer();
  render({ keepScroll: true, focusKey: `${sel.line.prefix}-mirror` });
}

function actionRemoveToken() {
  const sel = selectedToken();
  if (!sel) return;
  const line = sel.line;
  const obj = line.obj;
  obj.tokens.splice(sel.index, 1);
  obj.selected = obj.tokens.length ? Math.min(sel.index, obj.tokens.length - 1) : -1;
  obj.feedback = null;
  if (line.isOracle) oracleClearAnswer();
  const fallback = line.isOracle ? 'oracle-interpret' : 'check-encounter';
  render({ keepScroll: true, focusKey: obj.selected >= 0 ? `${line.prefix}-token-${obj.selected}` : fallback });
}

/* ---------- оракул: действия ---------- */

function oracleClearAnswer() {
  const o = state.oracle;
  o.result = null; o.error = null; o.feedback = null;
}

function oracleQuestionValue() {
  const o = state.oracle;
  return (o.custom || '').trim() || o.question || ORACLE_QUESTIONS[0];
}

function oracleInterpret() {
  const o = state.oracle;
  const parsed = parseSentence(o.tokens);
  if (!parsed.valid) {
    o.error = parsed.errors;
    o.result = null;
    o.feedback = null;
    render({ keepScroll: true, focusKey: 'oracle-interpret' });
    return;
  }
  const res = interpretSentence(o.tokens);
  if (!res.ok) { o.error = res.errors; o.result = null; render({ keepScroll: true, focusKey: 'oracle-interpret' }); return; }
  res.question = oracleQuestionValue();
  o.result = res; o.error = null; o.feedback = null;
  render({ keepScroll: true, focusKey: 'oracle-interpret' });
  scrollAnswerIntoView();
}

function scrollAnswerIntoView() {
  if (window.innerWidth < 1020) {
    const el = document.getElementById('oracle-answer');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function oracleRandom() {
  const o = state.oracle;
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = arr => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
    return copy;
  };
  const byCat = cat => DECK.filter(g => g.cat === cat).map(g => g.id);
  const tokens = [tokenFromDeck(pick(byCat('agent'))), tokenFromDeck(pick(byCat('action')))];
  const imgCount = Math.random() < 0.45 ? 2 : 1;
  const images = shuffle([...byCat('state'), ...byCat('resource')]).slice(0, imgCount);
  images.forEach(id => tokens.push(tokenFromDeck(id)));
  if (Math.random() < 0.58) tokens.push(tokenFromDeck(pick(byCat('condition'))));
  tokens.forEach((t, i) => {
    const g = GLYPHS[t.baseId];
    if ((i === 0 || i === 1) && Math.random() < 0.28) t.pressed = true;
    if (g.opposite && Math.random() < 0.38) t.flipped = true;
  });
  o.tokens = tokens;
  o.selected = -1;
  o.error = null; o.feedback = null;
  const res = interpretSentence(tokens);
  res.question = oracleQuestionValue();
  o.result = res;
  render({ keepScroll: true, focusKey: 'oracle-again' });
  scrollAnswerIntoView();
}

async function oracleShare() {
  const o = state.oracle;
  if (!o.result) return;
  const text = [
    o.result.question ? `Вопрос: ${o.result.question}` : '',
    `Строка: ${o.result.line}`,
    o.result.text,
    o.result.advice ? `Совет: ${o.result.advice}` : '',
    '— Обратной рукой',
  ].filter(Boolean).join('\n');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast('Толкование скопировано в буфер обмена.', 'success');
      return;
    }
  } catch { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); toast('Толкование скопировано в буфер обмена.', 'success'); }
  catch { toast('Не удалось скопировать — выдели текст вручную.', 'error'); }
  ta.remove();
}

/* ---------- обработчики ---------- */

function handleClick(e) {
  const target = e.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const ds = target.dataset;
  const action = ds.action;

  switch (action) {
    case 'go': go(ds.screen); break;
    case 'start-game': {
      if (doneCount() === totalCount) { go('path'); break; }
      const enc = ENCOUNTERS[nextUnfinishedIndex()];
      initPlay(enc); state.screen = 'play'; render({ keepScroll: false, focusKey: null });
      break;
    }
    case 'open-encounter': openEncounter(ds.id); break;
    case 'next-encounter': openEncounter(ds.id); break;
    case 'reset-progress': {
      if (!state.resetArmed) {
        state.resetArmed = true;
        render({ keepScroll: true, focusKey: 'reset-progress' });
        toast('Нажми ещё раз, чтобы стереть весь пройденный путь.', 'info');
      } else {
        state.completed = {};
        state.resetArmed = false;
        state.modal = null;
        saveProgress();
        render({ keepScroll: true, focusKey: 'reset-progress' });
        toast('Путь стёрт. Скрипторий снова ждёт первой строки.', 'success');
      }
      break;
    }

    /* --- узел: строка --- */
    case 'select-hand-card': {
      const play = state.play; const enc = play && encById(play.encId);
      if (!enc || !enc.hand) break;
      const i = Number(ds.index);
      if (play.tokens.some(t => t.handIndex === i)) break;
      if (play.tokens.length >= MAX_INK) { toast('В строке уже пять знаков — больше не поместится.', 'error'); break; }
      const card = enc.hand[i];
      const token = tokenFromHand(typeof card === 'string' ? { id: card } : card, i);
      play.tokens.push(token);
      play.selected = play.tokens.length - 1;
      play.feedback = null;
      render({ keepScroll: true, focusKey: `play-token-${play.selected}` });
      break;
    }
    case 'select-token': {
      const line = activeLine(); if (!line) break;
      const i = Number(ds.index);
      if (i < 0 || i >= line.obj.tokens.length) break;
      line.obj.selected = i;
      render({ keepScroll: true, focusKey: `${line.prefix}-token-${i}` });
      break;
    }
    case 'press-token': actionPressToken(); break;
    case 'mirror-token': actionMirrorToken(); break;
    case 'remove-token': actionRemoveToken(); break;
    case 'clear-line': {
      const play = state.play; if (!play) break;
      play.tokens = []; play.selected = -1; play.feedback = null;
      render({ keepScroll: true, focusKey: 'check-encounter' });
      break;
    }
    case 'check-encounter': checkEncounter(); break;
    case 'hint-next': {
      const play = state.play; const enc = play && encById(play.encId);
      if (!enc) break;
      const hintCount = (enc.hints || []).length;
      if (play.hintLevel < hintCount) play.hintLevel += 1;
      else if (!play.solutionShown) play.solutionShown = true;
      const more = play.hintLevel < hintCount || !play.solutionShown;
      render({ keepScroll: true, focusKey: more ? 'hint-next' : null });
      break;
    }
    case 'forge-set': {
      const play = state.play; if (!play || !play.forge) break;
      const { module, option } = ds;
      if (!BUST_MODULES[module] || !BUST_MODULES[module].options[option]) break;
      play.forge[module] = option;
      play.forgeDiff = [];
      play.feedback = null;
      render({ keepScroll: true, focusKey: `forge-${module}-${option}` });
      break;
    }
    case 'forge-reset': {
      const play = state.play; const enc = play && encById(play.encId);
      if (!enc || enc.kind !== 'forge') break;
      play.forge = { ...enc.initial }; play.forgeDiff = []; play.feedback = null;
      render({ keepScroll: true, focusKey: 'forge-reset' });
      break;
    }

    /* --- оракул --- */
    case 'oracle-filter': {
      state.oracle.filter = ds.filter;
      render({ keepScroll: true, focusKey: `oracle-filter-${ds.filter}` });
      break;
    }
    case 'oracle-add': {
      const o = state.oracle;
      if (!GLYPHS[ds.id]) break;
      if (o.tokens.length >= MAX_INK) { toast('В строке уже пять знаков — Оракул не услышит больше.', 'error'); break; }
      o.tokens.push(tokenFromDeck(ds.id));
      o.selected = o.tokens.length - 1;
      oracleClearAnswer();
      render({ keepScroll: true, focusKey: `oracle-token-${o.selected}` });
      break;
    }
    case 'oracle-interpret': oracleInterpret(); break;
    case 'oracle-random': oracleRandom(); break;
    case 'oracle-clear': {
      const o = state.oracle;
      o.tokens = []; o.selected = -1;
      oracleClearAnswer();
      render({ keepScroll: true, focusKey: 'oracle-interpret' });
      break;
    }
    case 'oracle-share': oracleShare(); break;
    case 'oracle-set-question': {
      const o = state.oracle;
      o.question = ds.question || ORACLE_QUESTIONS[0];
      o.custom = '';
      oracleClearAnswer();
      render({ keepScroll: true, focusKey: null });
      break;
    }

    /* --- кодекс --- */
    case 'codex-filter': {
      state.codex.filter = ds.filter;
      render({ keepScroll: true, focusKey: `codex-filter-${ds.filter}` });
      break;
    }
    default: break;
  }
}

function handleChange(e) {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  if (el.dataset.change === 'oracle-question') {
    const o = state.oracle;
    o.question = el.value;
    o.custom = '';
    oracleClearAnswer();
    render({ keepScroll: true, focusKey: 'oracle-question-select' });
  }
}

function handleInput(e) {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  if (el.dataset.input === 'oracle-custom') state.oracle.custom = el.value;
}

function handleKeydown(e) {
  if (e.key === 'Escape' && state.modal) {
    e.preventDefault();
    state.modal = null; state.screen = 'path';
    render({ keepScroll: false, focusKey: 'nav-path' });
    return;
  }
  if ((state.screen !== 'play' && state.screen !== 'oracle') || state.modal) return;
  const line = activeLine();
  if (!line) return;
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (line.isOracle) oracleInterpret(); else checkEncounter();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const obj = line.obj;
  const key = e.key;
  const isLatinN = key === 'n' || key === 'N' || key === 'т' || key === 'Т';
  const isLatinM = key === 'm' || key === 'M' || key === 'ь' || key === 'Ь';
  if (isLatinN && obj.selected >= 0 && obj.tokens.length) { e.preventDefault(); actionPressToken(); return; }
  if (isLatinM && obj.selected >= 0 && obj.tokens.length) { e.preventDefault(); actionMirrorToken(); return; }
  if ((key === 'Delete' || key === 'Backspace') && obj.selected >= 0 && obj.tokens.length) { e.preventDefault(); actionRemoveToken(); return; }
}

app.addEventListener('click', handleClick);
app.addEventListener('change', handleChange);
app.addEventListener('input', handleInput);
document.addEventListener('keydown', handleKeydown);

render();

