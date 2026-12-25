(() => {
  'use strict';

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const canvas = $('c');
  const ctx = canvas.getContext('2d');
  const ui = {
    game: $('game'), score: $('score'), best: $('best'), lives: $('lives'), combo: $('combo'),
    overlay: $('overlay'), eyebrow: $('eyebrow'), title: $('title'), desc: $('desc'), hint: $('hint'),
    start: $('start'), restart: $('restart'), pause: $('pause'), mute: $('mute'),
    bossbar: $('bossbar'), bossfill: $('bossfill'), toast: $('toast'), tip: $('tip'),
    pad: $('pad'), stick: $('stick'), fire: $('fire')
  };

  // ---------- Storage ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, String(value)); } catch (e) { /* storage unavailable */ }
    }
  };
  let best = Math.max(0, Number(store.get('orbit.best', 0)) || 0);
  let muted = store.get('orbit.muted', '0') === '1';

  // ---------- Helpers ----------
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

  // ---------- Audio (Web Audio, no assets) ----------
  const sfx = {
    ctx: null, master: null, noiseBuf: null, lastShot: 0,
    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = muted ? 0 : 0.6;
        this.master.connect(this.ctx.destination);
      } catch (e) { this.ctx = null; }
    },
    applyMute() { if (this.master) this.master.gain.value = muted ? 0 : 0.6; },
    tone(freq, dur, type = 'sine', vol = 0.08, delay = 0, slideTo = 0) {
      if (!this.ctx || muted) return;
      const c = this.ctx, t0 = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.03);
    },
    noise(dur = 0.25, vol = 0.2, cutoff = 900) {
      if (!this.ctx || muted) return;
      const c = this.ctx;
      if (!this.noiseBuf) {
        const len = Math.floor(c.sampleRate);
        this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      const src = c.createBufferSource(); src.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
      const g = c.createGain(); const t0 = c.currentTime;
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0); src.stop(t0 + dur + 0.02);
    },
    shoot() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastShot < 0.055) return;
      this.lastShot = now;
      this.tone(760, 0.07, 'triangle', 0.045, 0, 420);
    },
    hit() { this.tone(240, 0.05, 'square', 0.035, 0, 150); },
    smallBoom() { this.noise(0.16, 0.12, 1600); this.tone(220, 0.14, 'triangle', 0.05, 0, 80); },
    explode() { this.noise(0.28, 0.2, 1100); this.tone(170, 0.24, 'triangle', 0.09, 0, 55); },
    pickup() { this.tone(740, 0.07, 'sine', 0.07); this.tone(1110, 0.11, 'sine', 0.07, 0.06); },
    heal() { this.tone(520, 0.09, 'sine', 0.08); this.tone(660, 0.09, 'sine', 0.08, 0.07); this.tone(880, 0.16, 'sine', 0.08, 0.14); },
    hurt() { this.tone(190, 0.3, 'sawtooth', 0.12, 0, 55); this.noise(0.24, 0.16, 500); },
    bossShot() { this.tone(130, 0.12, 'sawtooth', 0.05, 0, 70); },
    alarm() {
      for (let i = 0; i < 3; i++) {
        this.tone(392, 0.14, 'square', 0.055, i * 0.34);
        this.tone(294, 0.14, 'square', 0.055, i * 0.34 + 0.17);
      }
    },
    win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, i * 0.12)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.28, 'sawtooth', 0.07, i * 0.16, f * 0.86)); }
  };

  // ---------- Tunables ----------
  const WARN_TIME = 28;
  const BOSS_TIME = 32;
  const BOSS_HP = 80;
  const PLAYER_SPEED = 340;
  const FIRE_RATE = 0.125;
  const BULLET_SPEED = 660;
  const INVULN_TIME = 2.2;

  // ---------- State ----------
  let W = 0, H = 0, DPR = 1, touchMode = false;
  let state = 'menu'; // menu | playing | paused | over | won
  let bgTime = 0, lastTs = 0;
  let time = 0, score = 0, lives = 3, combo = 1, shake = 0;
  let spawnTimer = 0, warnShown = false, pendingWin = 0, newRecord = false, bossSpawned = false;
  let player = null, boss = null;
  let bullets = [], enemyBullets = [], enemies = [], crystals = [], particles = [], floaters = [];
  let stars = [];
  const keys = new Set();
  const stick = { x: 0, y: 0 };
  let firing = false;
  let toastTimer = 0, tipTimer = 0;

  // ---------- Sizing ----------
  function makeStars() {
    const count = clamp(Math.floor((W * H) / 7000), 70, 260);
    stars = Array.from({ length: count }, () => ({
      x: rand(0, W), y: rand(0, H), z: rand(0.25, 1), r: rand(0.5, 1.7), p: rand(0, TAU)
    }));
  }

  function playerLimits() {
    const minX = 20, maxX = Math.max(minX + 10, W - 20);
    const baseMinY = Math.min(130, H * 0.24);
    const maxY = Math.max(baseMinY + 40, H - (touchMode ? Math.min(152, H * 0.3) : 32));
    let minY = baseMinY;
    if (boss) minY = Math.max(minY, boss.homeY + boss.r * 0.72 + 14);
    minY = Math.min(minY, maxY - 40);
    return { minX, maxX, minY, maxY };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    touchMode = window.matchMedia('(any-pointer: coarse)').matches || W < 760;
    document.documentElement.classList.toggle('touch', touchMode);
    makeStars();
    if (player) {
      const lim = playerLimits();
      player.x = clamp(player.x, lim.minX, lim.maxX);
      player.y = clamp(player.y, lim.minY, lim.maxY);
    }
    if (boss) {
      const barBottom = ui.bossbar.getBoundingClientRect().bottom || 50;
      boss.homeY = Math.max(112, barBottom + 66);
      boss.r = clamp(Math.round(H * 0.075), 34, 48);
      boss.y = Math.min(boss.y, boss.homeY);
    }
  }

  // ---------- HUD, overlay, notifications ----------
  function updateHUD(force = false) {
    const s = String(Math.floor(score)).padStart(6, '0');
    if (force || ui.score.textContent !== s) ui.score.textContent = s;
    const b = String(Math.max(best, Math.floor(score))).padStart(6, '0');
    if (force || ui.best.textContent !== b) ui.best.textContent = b;
    const l = lives > 0 ? Array(lives).fill('◆').join(' ') : '—';
    if (force || ui.lives.textContent !== l) ui.lives.textContent = l;
    const showCombo = state === 'playing' && combo >= 2;
    ui.combo.classList.toggle('show', showCombo);
    if (showCombo) {
      const c = `КОМБО ×${combo}`;
      if (ui.combo.textContent !== c) ui.combo.textContent = c;
    }
    ui.pause.classList.toggle('disabled', state !== 'playing');
  }

  function controlHintHTML() {
    return touchMode
      ? '<b>Джойстик</b> — движение · <b>ОГОНЬ</b> — выстрел'
      : '<b>WASD / стрелки</b> — движение · <b>Пробел / J</b> — огонь · <b>P / Esc</b> — пауза';
  }

  function showOverlay(kind) {
    const hint = controlHintHTML();
    if (kind === 'menu') {
      ui.eyebrow.textContent = 'Космическая аркада';
      ui.title.innerHTML = 'ORBIT <em>BREAKER</em>';
      ui.desc.textContent = 'Пробейся сквозь рой, собирай ядра и победи Стража орбиты.';
      ui.hint.innerHTML = hint; ui.hint.hidden = false;
      ui.start.textContent = 'НАЧАТЬ ИГРУ'; ui.restart.hidden = true;
    } else if (kind === 'paused') {
      ui.eyebrow.textContent = 'Пауза';
      ui.title.innerHTML = 'ПЕРЕДЫШКА';
      ui.desc.textContent = 'Орбита замерла. Продолжи, когда будешь готов.';
      ui.hint.innerHTML = hint; ui.hint.hidden = false;
      ui.start.textContent = 'ПРОДОЛЖИТЬ'; ui.restart.hidden = false;
    } else if (kind === 'over') {
      ui.eyebrow.textContent = 'Орбита потеряна';
      ui.title.innerHTML = 'ИГРА <em>ОКОНЧЕНА</em>';
      ui.desc.textContent = `Счёт: ${Math.floor(score)} · Рекорд: ${best}` + (newRecord ? ' · Новый рекорд!' : '');
      ui.hint.hidden = true;
      ui.start.textContent = 'ЛЕТЕТЬ СНОВА'; ui.restart.hidden = true;
    } else {
      ui.eyebrow.textContent = 'Зона очищена';
      ui.title.innerHTML = 'ПОБЕДА';
      ui.desc.textContent = `Страж орбиты повержен! Счёт: ${Math.floor(score)} · Рекорд: ${best}` + (newRecord ? ' · Новый рекорд!' : '');
      ui.hint.hidden = true;
      ui.start.textContent = 'НОВЫЙ ПРОРЫВ'; ui.restart.hidden = true;
    }
    ui.overlay.classList.remove('hidden');
  }

  function hideOverlay() { ui.overlay.classList.add('hidden'); }

  function showToast(text, ms = 2000) {
    ui.toast.textContent = text;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), ms);
  }

  function showTip(text, ms = 5000) {
    ui.tip.textContent = text;
    ui.tip.classList.add('show');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => ui.tip.classList.remove('show'), ms);
  }

  // ---------- Flow ----------
  function startGame() {
    sfx.init();
    state = 'playing';
    time = 0; score = 0; lives = 3; combo = 1; shake = 0;
    spawnTimer = 0.9; warnShown = false; pendingWin = 0; newRecord = false; bossSpawned = false;
    bullets.length = 0; enemyBullets.length = 0; enemies.length = 0;
    crystals.length = 0; particles.length = 0; floaters.length = 0;
    boss = null; firing = false; keys.clear();
    stick.x = 0; stick.y = 0;
    ui.stick.style.transform = 'translate(0px, 0px)';
    ui.fire.classList.remove('active');
    ui.bossbar.classList.remove('on');
    ui.bossfill.style.transform = 'scaleX(1)';
    ui.toast.classList.remove('show');
    ui.tip.classList.remove('show');
    const lim = playerLimits();
    player = {
      x: W / 2,
      y: lim.maxY - Math.min(70, (lim.maxY - lim.minY) * 0.25),
      r: 13, cool: 0, inv: 1.6, tilt: 0
    };
    hideOverlay();
    updateHUD(true);
    showTip(touchMode
      ? 'Тяни джойстик, чтобы двигаться · держи ОГОНЬ для выстрела'
      : 'WASD / стрелки — движение · Пробел или J — огонь', 5200);
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    keys.clear(); firing = false; stick.x = 0; stick.y = 0;
    ui.stick.style.transform = 'translate(0px, 0px)';
    ui.fire.classList.remove('active');
    ui.tip.classList.remove('show');
    showOverlay('paused');
    updateHUD();
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    hideOverlay();
    updateHUD();
  }

  function finishGame(won) {
    state = won ? 'won' : 'over';
    newRecord = Math.floor(score) > best;
    if (newRecord) { best = Math.floor(score); store.set('orbit.best', best); }
    ui.bossbar.classList.remove('on');
    ui.tip.classList.remove('show');
    ui.toast.classList.remove('show');
    firing = false; keys.clear();
    updateHUD(true);
    showOverlay(state);
    if (won) sfx.win(); else sfx.lose();
  }

  // ---------- Effects ----------
  function burst(x, y, color, count = 14, speed = 240) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), s = rand(speed * 0.2, speed);
      particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        r: rand(1.2, 3.2), life: rand(0.25, 0.75), max: 0.75, color
      });
    }
    if (particles.length > 520) particles.splice(0, particles.length - 520);
  }

  function addFloater(x, y, text, color = '#dff8ff') {
    floaters.push({ x, y, text, color, life: 0.9, max: 0.9 });
    if (floaters.length > 30) floaters.shift();
  }

  function fireEnemyBullet(x, y, angle, speed, r = 5.5) {
    enemyBullets.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r });
  }

  // ---------- Spawning ----------
  function spawnEnemy() {
    const roll = Math.random();
    let type = 'drone';
    if (time > 8 && roll < 0.24) type = 'tank';
    else if (roll < 0.62) type = 'zig';

    const margin = 42;
    const x = rand(margin, Math.max(margin + 1, W - margin));
    const e = {
      type, x, ox: x, y: -34, r: 11, hp: 1, maxHp: 1,
      vy: 100, vx: 0, amp: 0, phase: rand(0, TAU), flash: 0,
      fire: rand(1.4, 2.6), points: 100, color: '#8ec5ff'
    };
    if (type === 'drone') {
      e.vy = rand(92, 128); e.vx = rand(-22, 22) || 14;
    } else if (type === 'zig') {
      e.amp = Math.min(70, W * 0.16);
      e.ox = clamp(x, e.amp + 24, Math.max(e.amp + 25, W - e.amp - 24));
      e.vy = rand(74, 96); e.points = 150; e.color = '#c6a2ff'; e.r = 12;
    } else {
      e.vy = rand(42, 54); e.hp = e.maxHp = 4; e.points = 300;
      e.color = '#ffb069'; e.r = 19;
    }
    enemies.push(e);
  }

  function spawnBoss() {
    const barBottom = ui.bossbar.getBoundingClientRect().bottom || 50;
    const homeY = Math.max(112, barBottom + 66);
    const r = clamp(Math.round(H * 0.075), 34, 48);
    boss = {
      x: W / 2, y: -90, homeY, r, hp: BOSS_HP, max: BOSS_HP,
      phase: 0, fireFan: 1.3, fireRing: 2.6, flash: 0, entering: true
    };
    ui.bossfill.style.transform = 'scaleX(1)';
    ui.bossbar.classList.add('on');
  }

  function updateBoss(dt) {
    boss.phase += dt;
    if (boss.flash > 0) boss.flash -= dt;

    if (boss.entering) {
      boss.y += 95 * dt;
      if (boss.y >= boss.homeY) { boss.y = boss.homeY; boss.entering = false; }
      return;
    }

    const amp = Math.min(W * 0.26, 220);
    boss.x = W / 2 + Math.sin(boss.phase * 0.85) * amp;
    boss.y = boss.homeY + Math.sin(boss.phase * 1.7) * 7;
    if (!player) return;

    const enraged = boss.hp <= boss.max * 0.45;
    boss.fireFan -= dt;
    boss.fireRing -= dt;

    if (boss.fireFan <= 0) {
      boss.fireFan = enraged ? 0.78 : 1.05;
      const base = Math.atan2(player.y - boss.y, player.x - boss.x);
      const spread = enraged ? 0.14 : 0.15;
      for (let k = -3; k <= 3; k++) fireEnemyBullet(boss.x, boss.y + 12, base + k * spread, 195, 5.5);
      sfx.bossShot();
    }
    if (boss.fireRing <= 0) {
      boss.fireRing = enraged ? 2.6 : 3.4;
      const count = enraged ? 20 : 16;
      for (let k = 0; k < count; k++) {
        fireEnemyBullet(boss.x, boss.y, boss.phase + (k * TAU) / count, 112, 5);
      }
      sfx.bossShot();
    }
  }

  // ---------- Combat ----------
  function shoot() {
    player.cool = FIRE_RATE;
    const bx = player.x, by = player.y - 16;
    bullets.push({ x: bx - 8, y: by, vx: -42 + player.tilt * 90, vy: -BULLET_SPEED, r: 3 });
    bullets.push({ x: bx + 8, y: by, vx: 42 + player.tilt * 90, vy: -BULLET_SPEED, r: 3 });
    sfx.shoot();
  }

  function damagePlayer() {
    if (state !== 'playing' || !player || player.inv > 0 || pendingWin > 0) return;
    lives--; combo = 1; player.inv = INVULN_TIME; shake = Math.max(shake, 16);
    burst(player.x, player.y, '#ff9c90', 26, 280);
    addFloater(player.x, player.y - 26, '−1 жизнь', '#ff9c90');
    sfx.hurt();
    updateHUD();
    if (lives <= 0) finishGame(false);
  }

  function destroyEnemy(e, index) {
    enemies.splice(index, 1);
    const mult = combo;
    const gain = e.points * mult;
    score += gain;
    combo = Math.min(5, combo + 1);
    shake = Math.max(shake, e.type === 'tank' ? 7 : 3);
    burst(e.x, e.y, e.color, e.type === 'tank' ? 24 : 14, e.type === 'tank' ? 320 : 230);
    addFloater(e.x, e.y, `+${gain}`, e.type === 'tank' ? '#ffd08a' : '#d7f4ff');
    sfx.smallBoom();

    const dropChance = e.type === 'tank' ? 1 : 0.3;
    if (Math.random() < dropChance) {
      crystals.push({ x: e.x, y: e.y, vy: 52, rot: rand(0, TAU), kind: 'shard', age: 0, life: 10 });
    }
    if (lives < 3 && Math.random() < (e.type === 'tank' ? 0.5 : 0.07)) {
      crystals.push({ x: e.x + 10, y: e.y, vy: 46, rot: 0, kind: 'core', age: 0, life: 11 });
    }
    updateHUD();
  }

  function collectCrystal(c, index) {
    crystals.splice(index, 1);
    if (c.kind === 'core') {
      if (lives < 3) {
        lives++;
        addFloater(c.x, c.y, '+1 жизнь', '#9bffd0');
        sfx.heal();
      } else {
        score += 300;
        addFloater(c.x, c.y, '+300', '#9bffd0');
        sfx.pickup();
      }
    } else {
      const gain = 150 * combo;
      score += gain;
      addFloater(c.x, c.y, `+${gain}`, '#c4ffd8');
      sfx.pickup();
    }
    burst(c.x, c.y, '#b6ffd0', 7, 140);
    updateHUD();
  }

  function defeatBoss() {
    const bx = boss.x, by = boss.y;
    boss = null;
    ui.bossbar.classList.remove('on');
    enemyBullets.length = 0;
    score += 5000;
    shake = 22;
    for (let i = 0; i < 6; i++) {
      burst(bx + rand(-40, 40), by + rand(-40, 40), i % 2 ? '#ffd08a' : '#ff7466', 26, 360);
    }
    addFloater(bx, by, '+5000', '#ffe2a0');
    sfx.explode(); sfx.explode();
    if (player) player.inv = Math.max(player.inv, 2.6);
    pendingWin = 1.05;
  }

  function updatePlayer(dt) {
    const lim = playerLimits();
    let dx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0) + stick.x;
    let dy = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) + stick.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    player.x = clamp(player.x + dx * PLAYER_SPEED * dt, lim.minX, lim.maxX);
    player.y = clamp(player.y + dy * PLAYER_SPEED * dt, lim.minY, lim.maxY);
    player.tilt += (dx * 0.28 - player.tilt) * Math.min(1, dt * 12);
    if (player.cool > 0) player.cool -= dt;
    if (player.inv > 0) player.inv -= dt;
    if ((keys.has('Space') || keys.has('KeyJ') || firing) && player.cool <= 0) shoot();
  }

  function updateParticles(dt) {
    const drag = Math.exp(-2.6 * dt);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= drag; p.vy *= drag;
    }
  }

  function updateFloaters(dt) {
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dt; f.y -= 34 * dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  }

  function update(dt) {
    time += dt;
    updatePlayer(dt);

    if (!warnShown && time >= WARN_TIME && !bossSpawned) {
      warnShown = true;
      showToast('ВНИМАНИЕ · ПРИБЛИЖАЕТСЯ СТРАЖ', 2600);
      sfx.alarm();
    }
    if (time >= BOSS_TIME && !boss && !bossSpawned) {
      bossSpawned = true;
      spawnBoss();
    }

    if (!boss && !bossSpawned) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnEnemy();
        const pace = Math.max(0.34, 0.95 - time * 0.017);
        spawnTimer = rand(pace * 0.75, pace * 1.25);
      }
    }

    if (boss) updateBoss(dt);

    // Player bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -24 || b.x < -24 || b.x > W + 24) { bullets.splice(i, 1); continue; }
      let consumed = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        const rr = e.r + b.r + 1;
        if (dist2(b.x, b.y, e.x, e.y) <= rr * rr) {
          bullets.splice(i, 1);
          e.hp--; e.flash = 0.08;
          burst(b.x, b.y, '#a9efff', 4, 130);
          if (e.hp <= 0) destroyEnemy(e, j); else sfx.hit();
          consumed = true;
          break;
        }
      }
      if (consumed) continue;
      if (boss) {
        const rr = boss.r * 0.9 + b.r;
        if (dist2(b.x, b.y, boss.x, boss.y) <= rr * rr) {
          bullets.splice(i, 1);
          boss.hp--; boss.flash = 0.07;
          burst(b.x, b.y, '#ffd08a', 3, 120);
          sfx.hit();
          ui.bossfill.style.transform = `scaleX(${clamp(boss.hp / boss.max, 0, 1)})`;
          if (boss.hp <= 0) defeatBoss();
        }
      }
    }

    // Enemy bullets
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      const b = enemyBullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) { enemyBullets.splice(i, 1); continue; }
      if (player && player.inv <= 0 && pendingWin <= 0) {
        const rr = b.r + player.r * 0.68;
        if (dist2(b.x, b.y, player.x, player.y) <= rr * rr) {
          enemyBullets.splice(i, 1);
          burst(b.x, b.y, '#ff9c80', 8, 160);
          damagePlayer();
          if (state !== 'playing') return;
        }
      }
    }

    // Enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.flash > 0) e.flash -= dt;
      e.phase += dt;
      e.y += e.vy * dt;
      if (e.type === 'drone') {
        e.x += e.vx * dt;
        if (e.x < e.r + 6) { e.x = e.r + 6; e.vx = Math.abs(e.vx); }
        else if (e.x > W - e.r - 6) { e.x = W - e.r - 6; e.vx = -Math.abs(e.vx); }
      } else if (e.type === 'zig') {
        e.x = e.ox + Math.sin(e.phase * 2.6) * e.amp;
      } else if (e.type === 'tank') {
        e.fire -= dt;
        if (e.fire <= 0 && e.y > 24 && e.y < H * 0.74 && player) {
          e.fire = rand(2.1, 2.7);
          const a = Math.atan2(player.y - e.y, player.x - e.x);
          fireEnemyBullet(e.x, e.y + 8, a, 160, 5.5);
        }
      }
      if (e.y > H + 44) { enemies.splice(i, 1); continue; }
      if (player && player.inv <= 0 && pendingWin <= 0) {
        const rr = e.r + player.r * 0.72;
        if (dist2(e.x, e.y, player.x, player.y) <= rr * rr) {
          enemies.splice(i, 1);
          burst(e.x, e.y, e.color, 16, 240);
          damagePlayer();
          if (state !== 'playing') return;
        }
      }
    }

    // Boss ramming
    if (boss && player && player.inv <= 0 && pendingWin <= 0) {
      const rr = boss.r * 0.72 + player.r * 0.7;
      if (dist2(boss.x, boss.y, player.x, player.y) <= rr * rr) {
        damagePlayer();
        if (state !== 'playing') return;
      }
    }

    // Crystals
    for (let i = crystals.length - 1; i >= 0; i--) {
      const c = crystals[i];
      c.age += dt; c.y += c.vy * dt; c.rot += dt * (c.kind === 'core' ? 1.6 : 2.4);
      if (c.age > c.life || c.y > H + 30) { crystals.splice(i, 1); continue; }
      if (player) {
        const rr = 20 + player.r;
        if (dist2(c.x, c.y, player.x, player.y) <= rr * rr) collectCrystal(c, i);
      }
    }

    updateParticles(dt);
    updateFloaters(dt);
    shake = Math.max(0, shake - dt * 42);

    if (pendingWin > 0) {
      pendingWin -= dt;
      if (pendingWin <= 0) {
        pendingWin = 0;
        finishGame(true);
        return;
      }
    }
    updateHUD();
  }

  function updateResidual(dt) {
    shake = Math.max(0, shake - dt * 42);
    updateParticles(dt);
    updateFloaters(dt);
  }

  // ---------- Drawing ----------
  function polyPath(x, y, radius, sides, rot) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i * TAU) / sides;
      const px = x + Math.cos(a) * radius, py = y + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawStars() {
    for (const s of stars) {
      const tw = 0.72 + 0.28 * Math.sin(bgTime * (0.8 + s.z * 1.6) + s.p);
      ctx.globalAlpha = (0.22 + 0.65 * s.z) * tw;
      ctx.fillStyle = s.z > 0.72 ? '#d8f4ff' : '#9cc7e8';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawCrystals() {
    for (const c of crystals) {
      const fading = c.age > c.life - 1.5;
      const alpha = fading ? 0.4 + 0.6 * Math.abs(Math.sin(c.age * 12)) : 1;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.globalAlpha = alpha;
      ctx.rotate(c.rot);
      const scale = c.kind === 'core' ? 1.12 + 0.12 * Math.sin(c.age * 6) : 1;
      ctx.scale(scale, scale);
      ctx.shadowColor = c.kind === 'core' ? '#5cffc0' : '#8fffc4';
      ctx.shadowBlur = 16;
      ctx.fillStyle = c.kind === 'core' ? '#8effd0' : '#c4ffd9';
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(8, 0); ctx.lineTo(0, 11); ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      if (c.kind === 'core') {
        ctx.rotate(-c.rot);
        ctx.fillStyle = '#063024';
        ctx.fillRect(-1.6, -4.5, 3.2, 9);
        ctx.fillRect(-4.5, -1.6, 9, 3.2);
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, .75)';
        ctx.beginPath();
        ctx.moveTo(0, -7); ctx.lineTo(4, -1); ctx.lineTo(0, 2); ctx.lineTo(-4, -1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawBullets() {
    ctx.lineCap = 'round';
    for (const b of bullets) {
      ctx.strokeStyle = 'rgba(96, 214, 255, .3)';
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.02, b.y - b.vy * 0.02); ctx.stroke();
      ctx.strokeStyle = '#dff9ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.012, b.y - b.vy * 0.012); ctx.stroke();
    }
    for (const b of enemyBullets) {
      ctx.fillStyle = 'rgba(255, 110, 80, .22)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 2.3, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff8a6c';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff0dd';
      ctx.beginPath(); ctx.arc(b.x - b.r * 0.12, b.y - b.r * 0.12, b.r * 0.42, 0, TAU); ctx.fill();
    }
  }

  function drawEnemies() {
    for (const e of enemies) {
      const flash = e.flash > 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      if (e.type === 'drone') {
        ctx.rotate(e.phase * 0.9);
        ctx.shadowColor = '#6aa7ff'; ctx.shadowBlur = 14;
        ctx.fillStyle = flash ? '#ffffff' : 'rgba(108, 158, 255, .25)';
        ctx.strokeStyle = flash ? '#ffffff' : '#93bcff';
        ctx.lineWidth = 2;
        polyPath(0, 0, e.r, 3, -Math.PI / 2);
        ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
        ctx.fillStyle = '#dceeff';
        ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, TAU); ctx.fill();
      } else if (e.type === 'zig') {
        ctx.rotate(e.phase * 2.2);
        ctx.shadowColor = '#b07cff'; ctx.shadowBlur = 16;
        ctx.fillStyle = flash ? '#ffffff' : 'rgba(176, 124, 255, .24)';
        ctx.strokeStyle = flash ? '#ffffff' : '#d4b6ff';
        ctx.lineWidth = 2;
        polyPath(0, 0, e.r, 4, 0);
        ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
        ctx.fillStyle = '#f2e9ff';
        ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
      } else {
        ctx.rotate(e.phase * 0.4);
        ctx.shadowColor = '#ff9648'; ctx.shadowBlur = 18;
        ctx.fillStyle = flash ? '#ffffff' : 'rgba(255, 150, 72, .2)';
        ctx.strokeStyle = flash ? '#ffffff' : '#ffbd7d';
        ctx.lineWidth = 2.2;
        polyPath(0, 0, e.r, 6, 0);
        ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 205, 150, .6)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, e.r * 0.48, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#ffe3c4';
        ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, TAU); ctx.fill();
      }
      ctx.restore();

      if (e.type === 'tank' && e.hp < e.maxHp) {
        ctx.fillStyle = 'rgba(255, 210, 154, .25)';
        ctx.fillRect(e.x - e.r, e.y + e.r + 6, e.r * 2, 2.5);
        ctx.fillStyle = '#ffd29a';
        ctx.fillRect(e.x - e.r, e.y + e.r + 6, e.r * 2 * (e.hp / e.maxHp), 2.5);
      }
    }
  }

  function drawBoss() {
    const b = boss;
    const flash = b.flash > 0;
    const pulse = 0.5 + 0.5 * Math.sin(b.phase * 4.2);
    ctx.save();
    ctx.translate(b.x, b.y);

    ctx.strokeStyle = `rgba(255, 120, 100, ${0.16 + pulse * 0.14})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, b.r + 14 + pulse * 7, 0, TAU); ctx.stroke();

    ctx.save();
    ctx.rotate(b.phase * 0.5);
    ctx.shadowColor = '#ff6b5e'; ctx.shadowBlur = 28;
    ctx.fillStyle = flash ? '#ffffff' : 'rgba(255, 92, 86, .22)';
    ctx.strokeStyle = flash ? '#ffffff' : '#ff9a7f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const rr = i % 2 ? b.r * 0.62 : b.r;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.rotate(-b.phase * 0.9);
    ctx.strokeStyle = 'rgba(255, 208, 160, .8)';
    ctx.lineWidth = 2;
    polyPath(0, 0, b.r * 0.56, 6, 0);
    ctx.stroke();
    ctx.restore();

    ctx.shadowColor = '#ffd27d'; ctx.shadowBlur = 18;
    ctx.fillStyle = flash ? '#ffffff' : '#ffd98e';
    ctx.beginPath(); ctx.arc(0, 0, 13 + pulse * 2, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#6e1c1c';
    let aim = Math.PI / 2;
    if (player) aim = Math.atan2(player.y - b.y, player.x - b.x);
    ctx.beginPath();
    ctx.arc(Math.cos(aim) * 5, Math.sin(aim) * 5, 6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer() {
    const p = player;
    ctx.save();
    ctx.translate(p.x, p.y);

    if (p.inv > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 18);
      ctx.strokeStyle = `rgba(125, 230, 255, ${0.25 + pulse * 0.35})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, p.r + 12 + pulse * 2, 0, TAU); ctx.stroke();
      const blink = Math.floor(p.inv * 16) % 2 === 0;
      ctx.globalAlpha = blink ? 0.45 : 1;
    }

    ctx.rotate(p.tilt);

    const flick = 8 + Math.sin(time * 48) * 4;
    const fg = ctx.createLinearGradient(0, 8, 0, 24 + flick);
    fg.addColorStop(0, 'rgba(255, 196, 110, .95)');
    fg.addColorStop(0.5, 'rgba(255, 120, 70, .55)');
    fg.addColorStop(1, 'rgba(255, 90, 60, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-6, 9); ctx.lineTo(6, 9); ctx.lineTo(0, 25 + flick);
    ctx.closePath(); ctx.fill();

    ctx.shadowColor = '#5fdcff'; ctx.shadowBlur = 20;
    ctx.fillStyle = '#8fe8ff';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(5, -5);
    ctx.lineTo(15, 11);
    ctx.lineTo(5, 8);
    ctx.lineTo(0, 14);
    ctx.lineTo(-5, 8);
    ctx.lineTo(-15, 11);
    ctx.lineTo(-5, -5);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#f4fdff';
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(4, 2); ctx.lineTo(0, 8); ctx.lineTo(-4, 2);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#1d6f96';
    ctx.beginPath(); ctx.ellipse(0, -3, 2.4, 5.2, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / 0.5, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFloaters() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 13px "Segoe UI", ui-sans-serif, system-ui, sans-serif';
    for (const f of floaters) {
      ctx.globalAlpha = clamp(f.life / (f.max * 0.55), 0, 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawWorld() {
    drawCrystals();
    drawBullets();
    drawEnemies();
    if (boss) drawBoss();
    if (player && state !== 'over') drawPlayer();
    drawParticles();
    drawFloaters();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawStars();
    ctx.save();
    if (shake > 0.1) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawWorld();
    ctx.restore();
  }

  // ---------- Main loop ----------
  function advanceStars(dt) {
    for (const s of stars) {
      s.y += (10 + s.z * 42) * dt;
      if (s.y > H + 3) { s.y = -3; s.x = Math.random() * W; }
    }
  }

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, 0.033);
    bgTime += dt;
    advanceStars(dt);

    if (state === 'playing') update(dt);
    else if (state === 'over' || state === 'won') updateResidual(dt);

    draw();
    requestAnimationFrame(frame);
  }

  // ---------- Input ----------
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    } else if (e.code === 'KeyM') {
      toggleMute();
    } else if (e.code === 'Enter' && state !== 'playing' && state !== 'paused') {
      ui.start.click();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    if (state === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') pauseGame();
  });

  // Touch joystick
  let padPointer = null;
  function moveStick(e) {
    const r = ui.pad.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const max = r.width / 2 - 14;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > max && len > 0) { dx = (dx / len) * max; dy = (dy / len) * max; }
    ui.stick.style.transform = `translate(${dx}px, ${dy}px)`;
    stick.x = dx / max; stick.y = dy / max;
  }
  function releaseStick(e) {
    if (e && e.pointerId !== undefined && e.pointerId !== padPointer) return;
    padPointer = null; stick.x = 0; stick.y = 0;
    ui.stick.style.transform = 'translate(0px, 0px)';
  }
  ui.pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    padPointer = e.pointerId;
    try { ui.pad.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    moveStick(e);
  });
  ui.pad.addEventListener('pointermove', (e) => { if (e.pointerId === padPointer) moveStick(e); });
  ui.pad.addEventListener('pointerup', releaseStick);
  ui.pad.addEventListener('pointercancel', releaseStick);
  ui.pad.addEventListener('lostpointercapture', releaseStick);

  // Fire button
  const stopFire = () => { firing = false; ui.fire.classList.remove('active'); };
  ui.fire.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    firing = true;
    ui.fire.classList.add('active');
    try { ui.fire.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    sfx.init();
  });
  ui.fire.addEventListener('pointerup', stopFire);
  ui.fire.addEventListener('pointercancel', stopFire);
  ui.fire.addEventListener('lostpointercapture', stopFire);
  ui.game.addEventListener('contextmenu', (e) => e.preventDefault());

  // Buttons
  ui.start.addEventListener('click', () => {
    if (state === 'paused') resumeGame(); else startGame();
  });
  ui.restart.addEventListener('click', startGame);
  ui.pause.addEventListener('click', () => { if (state === 'playing') pauseGame(); });

  function syncMuteUI() {
    ui.mute.classList.toggle('muted', muted);
    ui.mute.setAttribute('aria-pressed', String(muted));
    ui.mute.title = muted ? 'Звук выключен (M)' : 'Звук включён (M)';
  }
  function toggleMute() {
    muted = !muted;
    store.set('orbit.muted', muted ? '1' : '0');
    sfx.init();
    sfx.applyMute();
    syncMuteUI();
  }
  ui.mute.addEventListener('click', toggleMute);

  function refreshOverlayHint() {
    if (ui.overlay.classList.contains('hidden')) return;
    if (state === 'paused') showOverlay('paused');
    else if (state === 'over') showOverlay('over');
    else if (state === 'won') showOverlay('won');
    else showOverlay('menu');
  }

  window.addEventListener('resize', () => { resize(); refreshOverlayHint(); });

  // ---------- Boot ----------
  resize();
  syncMuteUI();
  updateHUD(true);
  showOverlay('menu');
  requestAnimationFrame(frame);
})();
