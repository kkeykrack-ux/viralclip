/* Pociones Revueltas — juego: pantallas, animación, controles y progreso. */
(function () {
  'use strict';
  const { Board, Tracker } = PR.Engine;
  const { LEVELS, WORLDS } = PR.Levels;
  const Art = PR.Art, Snd = PR.Audio;
  const TAU = Math.PI * 2;
  const W = 390;
  let H = 844;

  /* ---------- progreso guardado ---------- */
  const SAVE_KEY = 'pociones-revueltas-v1';
  /* Vidas: 5 como máximo; se pierde una al perder (o abandonar) un nivel y se recupera una cada 5 minutos. */
  const MAX_LIVES = 5, LIFE_MS = 5 * 60 * 1000;
  const DEFAULT_SAVE = { v: 1, unlocked: 1, stars: {}, best: {}, coins: 150, boosters: { spoon: 3, fire: 2, broom: 2 }, lives: 5, livesT: 0, sound: true, music: true, ep: 0, t: 0 };
  let save = load();
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') return clean(Object.assign({}, DEFAULT_SAVE, d, { boosters: Object.assign({}, DEFAULT_SAVE.boosters, d.boosters || {}) }));
      }
    } catch (e) { /* sin almacenamiento: se juega igual */ }
    return JSON.parse(JSON.stringify(DEFAULT_SAVE));
  }
  /* Corrige un guardado dañado o editado a mano para que nunca rompa el juego. */
  function clean(d) {
    const int = (v, lo, hi, def) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
    const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
    d.unlocked = int(d.unlocked, 1, LEVELS.length, 1);
    d.coins = int(d.coins, 0, 1e9, DEFAULT_SAVE.coins);
    const stars = {}, best = {};
    for (const [k, v] of Object.entries(obj(d.stars))) { const id = int(k, 1, LEVELS.length, 0), n = int(v, 0, 3, 0); if (id && n) stars[id] = n; }
    for (const [k, v] of Object.entries(obj(d.best))) { const id = int(k, 1, LEVELS.length, 0), n = int(v, 0, 1e9, 0); if (id && n) best[id] = n; }
    d.stars = stars; d.best = best;
    for (const k of Object.keys(DEFAULT_SAVE.boosters)) d.boosters[k] = int(d.boosters[k], 0, 999, DEFAULT_SAVE.boosters[k]);
    d.sound = d.sound !== false; d.music = d.music !== false;
    d.ep = int(d.ep, 0, 1e15, 0); d.t = int(d.t, 0, 1e15, 0);
    d.lives = int(d.lives, 0, MAX_LIVES, MAX_LIVES); d.livesT = d.lives >= MAX_LIVES ? 0 : int(d.livesT, 0, 1e15, 0);
    if (d.giftDay != null) { d.giftDay = int(d.giftDay, 0, 1e7, undefined); d.giftStreak = int(d.giftStreak, 0, 7, 0); }
    return d;
  }
  function store() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignorar */ } }
  /* Guarda el progreso en el aparato y lo sube a la nube si hay cuenta. touch=false: solo ajustes del aparato. */
  function persist(touch = true) {
    if (touch) save.t = Date.now();
    store();
    if (touch && PR.Cuenta) PR.Cuenta.changed();
  }
  const fullSave = (d) => clean(Object.assign({}, DEFAULT_SAVE, d, { boosters: Object.assign({}, DEFAULT_SAVE.boosters, (d && d.boosters) || {}) }));
  /* Suma las vidas recuperadas desde la última vez. livesT = momento desde el que corre la siguiente. */
  function tickLives() {
    if (save.lives >= MAX_LIVES) { if (save.livesT) { save.livesT = 0; store(); } return; }
    const t = Date.now();
    if (!save.livesT || save.livesT > t) { save.livesT = t; store(); return; }
    const n = Math.floor((t - save.livesT) / LIFE_MS);
    if (n > 0) {
      save.lives = Math.min(MAX_LIVES, save.lives + n);
      save.livesT = save.lives >= MAX_LIVES ? 0 : save.livesT + n * LIFE_MS;
      persist();
    }
  }
  const nextLifeMs = () => (save.lives >= MAX_LIVES ? 0 : Math.max(0, LIFE_MS - (Date.now() - save.livesT)));
  const clock = (ms) => { const sec = Math.ceil(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  /* Quita una vida por la partida actual (una sola vez por partida). */
  function spendLife() {
    if (!game || game.lifeTaken) return;
    game.lifeTaken = true;
    tickLives();
    if (save.lives >= MAX_LIVES) save.livesT = Date.now();
    save.lives = Math.max(0, save.lives - 1);
    persist();
  }
  /* Empieza un nivel si quedan vidas; si no, abre la ventana de vidas. */
  function playLevel(id) {
    tickLives();
    if (save.lives <= 0) {
      Snd.play('nope');
      // Desde una partida terminada se vuelve al mapa para no dejar al jugador en un tablero sin salida.
      if (screen === 'game') go('map', () => { game = null; focusMap(); modal = { type: 'lives', id }; });
      else modal = { type: 'lives', id };
      return;
    }
    go('game', () => startLevel(id));
  }
  const REFILL_PRICE = 150;
  function refillLives() {
    if (save.coins < REFILL_PRICE || save.lives >= MAX_LIVES) return;
    save.coins -= REFILL_PRICE; save.lives = MAX_LIVES; save.livesT = 0; persist();
    Snd.play('coin'); toast('¡Vidas llenas!');
  }
  const totalStars = () => Object.values(save.stars).reduce((a, b) => a + b, 0);
  Snd.sfxOn = save.sound; Snd.musicOn = save.music;

  /* ---------- lienzo ---------- */
  const cv = document.getElementById('game');
  const g = cv.getContext('2d');
  let scale = 1, cssScale = 1, dpr = 1;
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const ar = vh / vw;
    H = ar >= 1.45 ? Math.round(Math.min(940, Math.max(660, W * ar))) : 844;
    let cw = vw, ch = (vw * H) / W;
    if (ch > vh) { ch = vh; cw = (vh * W) / H; }
    cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    cssScale = cw / W; scale = cssScale * dpr;
    Art.setScale(scale);
    bgCache.clear();
    if (game) layoutGame();
  }

  /* ---------- tiempo y esperas ---------- */
  let now = 0;
  const waits = [];
  let settleWaiters = [];
  const wait = (s) => new Promise((res) => waits.push({ t: now + s, res }));
  const settled = () => new Promise((res) => settleWaiters.push(res));

  /* ---------- estado ---------- */
  let screen = 'title';
  let modal = null;
  let game = null;
  let fade = { a: 1, target: 0, then: null };
  const particles = [], floaters = [], effects = [], fliers = [];
  let banner = null;
  const map = { scroll: 0, vel: 0, drag: null, max: 0 };

  function go(next, setup) {
    if (fade.then) return;
    fade.target = 1;
    fade.then = () => { screen = next; modal = null; if (setup) setup(); fade.target = 0; };
  }

  /* ---------- botones ---------- */
  let btns = [];
  let pressed = null;
  function btn(id, x, y, w, h, onTap, layer) { btns.push({ id, x, y, w, h, onTap, layer: layer || (modal ? 'modal' : 'base') }); return pressed && pressed.id === id; }
  const hit = (b, px, py) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;

  /* ---------- fondos ---------- */
  const bgCache = new Map();
  function cachedBg(name, draw) {
    let c = bgCache.get(name);
    if (!c || c._h !== H) {
      c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale); c._h = H;
      const q = c.getContext('2d'); q.scale(scale, scale); draw(q); bgCache.set(name, c);
    }
    g.drawImage(c, 0, 0, W, H);
  }
  function seeded(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  function bokeh(q, n, cols, y0, y1, rnd) {
    for (let i = 0; i < n; i++) {
      const r = 4 + rnd() * 22, cx = rnd() * W, cy = y0 + rnd() * (y1 - y0);
      q.fillStyle = Art.RG(q, cx, cy, 0, r, [[0, cols[i % cols.length]], [1, 'rgba(0,0,0,0)']]); q.beginPath(); q.arc(cx, cy, r, 0, TAU); q.fill();
    }
  }
  function drawLabBg(q) {
    const rnd = seeded(77);
    q.fillStyle = Art.LG(q, 0, 0, 0, H, [[0, '#1a0b33'], [0.5, '#2e1452'], [1, '#120724']]); q.fillRect(0, 0, W, H);
    q.fillStyle = Art.RG(q, W / 2, H * 0.45, 40, H * 0.75, [[0, 'rgba(120,60,200,.18)'], [1, 'rgba(0,0,0,0)']]); q.fillRect(0, 0, W, H);
    bokeh(q, 40, ['rgba(255,190,90,.2)', 'rgba(160,110,255,.2)', 'rgba(110,255,160,.13)'], 0, H, rnd);
  }
  function drawIceBg(q) {
    const rnd = seeded(91);
    q.fillStyle = Art.LG(q, 0, 0, 0, H, [[0, '#0b1d3a'], [0.5, '#163d66'], [1, '#0a1630']]); q.fillRect(0, 0, W, H);
    q.fillStyle = Art.RG(q, W / 2, H * 0.45, 40, H * 0.75, [[0, 'rgba(120,200,255,.2)'], [1, 'rgba(0,0,0,0)']]); q.fillRect(0, 0, W, H);
    bokeh(q, 40, ['rgba(190,235,255,.2)', 'rgba(130,180,255,.18)', 'rgba(255,255,255,.12)'], 0, H, rnd);
  }
  /* ---------- portada: cabaña al atardecer ----------
   * La escena se diseña en un espacio de 390×844 y se encaja entre el logotipo y el botón JUGAR,
   * así se ve completa en cualquier alto de pantalla. */
  function titleLay() {
    const compact = H < 740;
    const top = compact ? 200 : 290, bot = H - 256;
    const k = Math.min(1.12, (bot - top) / 298);
    const off = Math.max(0, (bot - top) - 298 * k) * 0.5;
    return { compact, k, oy: top + off, logoY: compact ? 108 : 146, logoS: compact ? 50 : 64 };
  }
  function sceneT(q, T) { q.translate(W / 2, T.oy); q.scale(T.k, T.k); q.translate(-W / 2, -290); }
  const sceneY = (T, y) => T.oy + (y - 290) * T.k;
  function drawTitleBg(q) {
    const T = titleLay(), rnd = seeded(202);
    const hz = sceneY(T, 470);
    q.fillStyle = Art.LG(q, 0, 0, 0, hz, [[0, '#2a1458'], [0.35, '#7a2a7a'], [0.62, '#e0567a'], [0.85, '#ff9a5a'], [1, '#ffc27a']]); q.fillRect(0, 0, W, H);
    for (let i = 0; i < 80; i++) { const a = rnd(); q.fillStyle = `rgba(255,255,255,${0.15 + a * 0.7})`; q.beginPath(); q.arc(rnd() * W, rnd() * hz * 0.45, 0.4 + rnd() * 1.1, 0, TAU); q.fill(); }
    q.save(); sceneT(q, T);
    const sx = W * 0.66, sy = 371;
    q.fillStyle = Art.RG(q, sx, sy, 0, 250, [[0, 'rgba(255,200,120,.5)'], [1, 'rgba(255,200,120,0)']]); q.beginPath(); q.arc(sx, sy, 250, 0, TAU); q.fill();
    q.beginPath(); q.arc(sx, sy, 58, 0, TAU); q.fillStyle = Art.RG(q, sx, sy - 10, 10, 58, [[0, '#fffbe0'], [1, '#ffc46a']]); q.fill();
    q.fillStyle = 'rgba(255,170,200,.25)'; [[60, 250, 90], [300, 300, 110], [170, 350, 70]].forEach(([x, y, w]) => { q.beginPath(); q.ellipse(x, y, w, 12, 0, 0, TAU); q.fill(); });
    const ridge = (y0, amp, col, f, ph) => { q.fillStyle = col; q.beginPath(); q.moveTo(-300, 2000); for (let x = -300; x <= W + 300; x += 6) q.lineTo(x, y0 - Math.sin(x * f + ph) * amp - Math.sin(x * f * 2.7 + ph) * amp * 0.3); q.lineTo(W + 300, 2000); q.fill(); };
    ridge(422, 26, '#b2477a', 0.018, 1); ridge(464, 30, '#7a2f6e', 0.013, 3);
    // cabaña de la bruja
    const hx = 92, hy = 464;
    q.fillStyle = '#3a1650'; q.beginPath(); q.moveTo(hx - 46, hy); q.lineTo(hx - 46, hy - 50); q.lineTo(hx - 58, hy - 50); q.lineTo(hx - 8, hy - 108); q.lineTo(hx + 22, hy - 80); q.lineTo(hx + 52, hy - 112); q.lineTo(hx + 46, hy - 50); q.lineTo(hx + 40, hy - 50); q.lineTo(hx + 40, hy); q.fill();
    q.fillRect(hx + 20, hy - 128, 14, 40);
    [[hx - 28, hy - 40], [hx + 12, hy - 40], [hx - 8, hy - 80]].forEach(([x, y]) => {
      q.fillStyle = Art.RG(q, x + 7, y + 8, 0, 26, [[0, 'rgba(255,210,110,.6)'], [1, 'rgba(255,210,110,0)']]); q.beginPath(); q.arc(x + 7, y + 8, 26, 0, TAU); q.fill();
      Art.rr(q, x, y, 14, 16, 3); q.fillStyle = '#ffd37a'; q.fill();
    });
    ridge(506, 18, '#4a1b5a', 0.02, 5);
    for (let i = 0; i < 10; i++) { const x = 220 + rnd() * 190, y = 506 + rnd() * 12, s = 0.6 + rnd() * 0.7; q.fillStyle = '#2c0f3e'; q.beginPath(); q.moveTo(x, y - 110 * s); q.lineTo(x - 26 * s, y); q.lineTo(x + 26 * s, y); q.fill(); }
    q.fillStyle = Art.LG(q, 0, 506, 0, 900, [[0, '#2c0f3e'], [1, '#12061e']]); q.fillRect(-300, 506, W + 600, 1500);
    // claro con césped y setas gigantes
    q.fillStyle = Art.LG(q, 0, 476, 0, 566, [[0, '#3c8a4a'], [1, '#173a24']]); q.beginPath(); q.ellipse(W / 2, 534, 190, 48, 0, 0, TAU); q.fill();
    const M = PR.Modelos;
    if (M && M.available()) {
      q.drawImage(M.get(0, { res: 512 }), -34, 396, 165, 165);
      q.save(); q.translate(W + 8, 466); q.scale(-1, 1); q.drawImage(M.get(0, { res: 512 }), 0, 0, 120, 120); q.restore();
    } else { Art.drawPiece(q, { t: 0, sp: null }, 48, 478, 100); Art.drawPiece(q, { t: 0, sp: null }, W - 38, 524, 72); }
    q.restore();
  }
  function drawTitleVignette(q) {
    q.fillStyle = Art.RG(q, W / 2, H * 0.45, H * 0.28, H * 0.78, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.5)']]); q.fillRect(0, 0, W, H);
  }
  /* ---------- logotipo ----------
   * Se dibuja una sola vez en su propio lienzo (LOGO.w × LOGO.h, letra base de 64 px) con
   * contorno doble, relieve, brillo, gotas de poción y sombrero de bruja; luego se reutiliza
   * escalado en la portada, en Ajustes y en el icono de la pestaña. */
  const LOGO = { w: 390, h: 262, y1: 124, size: 64 };
  const LOGO_WORDS = [
    { txt: 'POCIONES', dy: 0, k: 1, arc: 0.05, rot: -0.03,
      face: [[0, '#fffdf0'], [0.38, '#ffe066'], [0.72, '#ffb020'], [1, '#e2700c']],
      side: ['#c46a08', '#6e3202'], line: '#5a2a02', hat: 4 },
    { txt: 'REVUELTAS', dy: 1.03, k: 0.9, arc: -0.03, rot: 0.02,
      face: [[0, '#ffc4ec'], [0.28, '#ff6cc4'], [0.68, '#ea2a94'], [1, '#a80e74']],
      side: ['#a01070', '#4e0436'], line: '#4a0434', drips: { 2: 1, 6: 0.8 } },
  ];
  function logoLayout(q, wd) {
    const size = LOGO.size * wd.k;
    q.font = `${size}px ${Art.FONT_T}`;
    const chars = [...wd.txt], ws = chars.map((c) => q.measureText(c).width), sp = -1;
    let x = -(ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1)) / 2;
    const L = chars.map((c, i) => {
      const t = (i + 0.5) / chars.length - 0.5;
      const l = { c, i, w: ws[i], x: x + ws[i] / 2, y: t * t * wd.arc * size * 4 - (i % 2 ? size * 0.03 : 0), r: t * wd.arc * 1.4 + (i % 2 ? 0.035 : -0.035) };
      x += ws[i] + sp; return l;
    });
    return { size, L, cx: LOGO.w / 2, cy: LOGO.y1 + LOGO.size * wd.dy };
  }
  function dripPath(q, x, size, s) {
    const n = size * 0.068 * s, r = size * 0.09 * s, len = size * 0.34 * s;
    q.beginPath(); q.moveTo(x - size * 0.13 * s, -size * 0.1);
    q.quadraticCurveTo(x - n, -size * 0.02, x - n, len - r * 1.6);
    q.bezierCurveTo(x - n, len - r * 0.9, x - r, len - r * 0.8, x - r, len);
    q.arc(x, len, r, Math.PI, 0, true);
    q.bezierCurveTo(x + r, len - r * 0.8, x + n, len - r * 0.9, x + n, len - r * 1.6);
    q.quadraticCurveTo(x + n, -size * 0.02, x + size * 0.13 * s, -size * 0.1); q.closePath();
  }
  /* Recorre las letras (y gotas) de una palabra con su transformación. */
  function logoEach(q, wd, lay, fn, drips = true) {
    q.save(); q.translate(lay.cx, lay.cy); q.rotate(wd.rot);
    for (const l of lay.L) {
      q.save(); q.translate(l.x, l.y); q.rotate(l.r);
      q.font = `${lay.size}px ${Art.FONT_T}`; q.textAlign = 'center'; q.textBaseline = 'alphabetic'; q.lineJoin = 'round'; q.lineCap = 'round';
      const d = drips && wd.drips && wd.drips[l.i];
      fn((dy, mode) => {
        if (mode !== 'fill') q.strokeText(l.c, 0, dy);
        if (mode !== 'stroke') q.fillText(l.c, 0, dy);
        if (d) { q.save(); q.translate(0, dy); dripPath(q, l.w * 0.08, lay.size, d); if (mode !== 'fill') q.stroke(); if (mode !== 'stroke') q.fill(); q.restore(); }
      }, l);
      q.restore();
    }
    q.restore();
  }
  function witchHat(q, x, y, s, rot) {
    q.save(); q.translate(x, y); q.rotate(rot); q.lineJoin = 'round';
    const cone = () => { q.beginPath(); q.moveTo(-17 * s, 0); q.quadraticCurveTo(-8 * s, -22 * s, 4 * s, -40 * s); q.quadraticCurveTo(10 * s, -47 * s, 22 * s, -44 * s); q.quadraticCurveTo(12 * s, -36 * s, 10 * s, -22 * s); q.quadraticCurveTo(12 * s, -8 * s, 17 * s, 0); q.closePath(); };
    const brim = () => { q.beginPath(); q.ellipse(0, 0, 30 * s, 8 * s, 0, 0, TAU); };
    q.fillStyle = 'rgba(10,2,24,.45)'; q.save(); q.translate(0, 5 * s); brim(); q.fill(); q.restore();
    q.lineWidth = 7 * s; q.strokeStyle = '#1a0634'; brim(); q.stroke(); cone(); q.stroke();
    brim(); q.fillStyle = Art.LG(q, 0, -8 * s, 0, 8 * s, [[0, '#8a46d0'], [1, '#3a1470']]); q.fill();
    cone(); q.fillStyle = Art.LG(q, -16 * s, 0, 18 * s, -30 * s, [[0, '#3a1470'], [0.55, '#7a3ac4'], [1, '#a66ae8']]); q.fill();
    q.save(); cone(); q.clip();
    q.fillStyle = Art.LG(q, 0, -12 * s, 0, -2 * s, [[0, '#ffe680'], [1, '#e09a10']]); q.fillRect(-30 * s, -12 * s, 60 * s, 9 * s);
    q.fillStyle = 'rgba(255,255,255,.22)'; q.beginPath(); q.ellipse(-4 * s, -24 * s, 3 * s, 12 * s, 0.35, 0, TAU); q.fill();
    q.restore();
    Art.sparkle(q, 1 * s, -7.5 * s, 4.2 * s, '#fffbe0');
    q.restore();
  }
  function renderLogo(px) {
    const c = document.createElement('canvas'); c.width = Math.ceil(LOGO.w * px); c.height = Math.ceil(LOGO.h * px);
    const q = c.getContext('2d'); q.scale(px, px);
    const f = document.createElement('canvas'); f.width = c.width; f.height = c.height;
    const fq = f.getContext('2d'); fq.scale(px, px);
    const lays = LOGO_WORDS.map((wd) => logoLayout(q, wd));
    const all = (fn, drips) => LOGO_WORDS.forEach((wd, i) => logoEach(q, wd, lays[i], (sh, l) => fn(sh, l, wd, lays[i]), drips));
    // sombra suave
    all((sh) => { q.fillStyle = 'rgba(10,2,24,.5)'; q.strokeStyle = 'rgba(10,2,24,.5)'; q.lineWidth = 16; q.shadowColor = 'rgba(10,2,24,.7)'; q.shadowBlur = 20; q.shadowOffsetY = 12; sh(6); });
    // contorno exterior claro (brillo de borde) y contorno oscuro grueso, con el relieve incluido
    all((sh, l, wd, lay) => { const s = lay.size, D = Math.round(s * 0.14); q.lineWidth = s * 0.34; q.strokeStyle = 'rgba(255,236,190,.85)'; for (let d = D; d >= 0; d -= 2) sh(d + 2, 'stroke'); });
    all((sh, l, wd, lay) => { const s = lay.size, D = Math.round(s * 0.14); q.lineWidth = s * 0.25; q.strokeStyle = '#1a0634'; for (let d = D; d >= 0; d -= 1.5) sh(d + 2, 'stroke'); });
    // relieve con degradado
    all((sh, l, wd, lay) => {
      const s = lay.size, D = Math.round(s * 0.14);
      q.fillStyle = Art.LG(q, 0, -s * 0.7, 0, D + s * 0.1, [[0, wd.side[0]], [1, wd.side[1]]]); q.strokeStyle = q.fillStyle; q.lineWidth = s * 0.07;
      for (let d = D; d > 0; d--) sh(d);
    });
    all((sh, l, wd, lay) => { q.lineWidth = lay.size * 0.06; q.strokeStyle = wd.line; sh(0, 'stroke'); });
    // cara: en otro lienzo para poder sombrear y abrillantar solo dentro de las letras
    LOGO_WORDS.forEach((wd, i) => logoEach(fq, wd, lays[i], (sh) => { fq.fillStyle = Art.LG(fq, 0, -lays[i].size * 0.78, 0, lays[i].size * 0.32, wd.face); sh(0, 'fill'); }));
    fq.globalCompositeOperation = 'source-atop';
    lays.forEach((lay, i) => {
      const wd = LOGO_WORDS[i], s = lay.size;
      fq.save(); fq.translate(lay.cx, lay.cy); fq.rotate(wd.rot);
      // banda de brillo curva en la mitad de arriba
      fq.beginPath(); fq.moveTo(-220, -s * 1.1); fq.lineTo(220, -s * 1.1); fq.lineTo(220, -s * 0.6);
      fq.bezierCurveTo(80, -s * 0.5, -80, -s * 0.68, -220, -s * 0.54); fq.closePath();
      fq.fillStyle = Art.LG(fq, 0, -s * 0.8, 0, -s * 0.4, [[0, 'rgba(255,255,255,.42)'], [1, 'rgba(255,255,255,.04)']]); fq.fill();
      // sombra interior abajo
      fq.fillStyle = Art.LG(fq, 0, -s * 0.18, 0, s * 0.45, [[0, 'rgba(60,0,40,0)'], [1, 'rgba(60,0,40,.38)']]); fq.fillRect(-220, -s * 0.18, 440, s * 0.5);
      fq.restore();
    });
    fq.globalCompositeOperation = 'source-over';
    // gotas de poción brillantes
    LOGO_WORDS.forEach((wd, i) => logoEach(fq, wd, lays[i], (sh, l) => {
      const d = wd.drips && wd.drips[l.i]; if (!d) return;
      const s = lays[i].size; fq.fillStyle = Art.LG(fq, 0, s * 0.05, 0, s * 0.45 * d, [[0, '#d01884'], [0.5, '#ff5cbc'], [1, '#ff9ad8']]);
      fq.save(); fq.beginPath(); fq.rect(-s, s * 0.06, s * 2, s); fq.clip(); dripPath(fq, l.w * 0.08, s, d); fq.fill(); fq.restore();
    }, false));
    q.drawImage(f, 0, 0, LOGO.w, LOGO.h);
    // bisel: filo de luz en la parte alta de cada letra
    all((sh, l, wd, lay) => { const s = lay.size; q.save(); q.beginPath(); q.rect(-s, -s * 1.2, s * 2, s * 0.78); q.clip(); q.lineWidth = s * 0.04; q.strokeStyle = 'rgba(255,255,255,.75)'; q.font = `${s}px ${Art.FONT_T}`; q.strokeText(l.c, 0, -0.5); q.restore(); }, false);
    // brillos en las gotas
    LOGO_WORDS.forEach((wd, i) => logoEach(q, wd, lays[i], (sh, l) => {
      const d = wd.drips && wd.drips[l.i]; if (!d) return;
      const s = lays[i].size; q.fillStyle = 'rgba(255,255,255,.8)'; q.beginPath(); q.arc(l.w * 0.08 - s * 0.03 * d, s * 0.34 * d - s * 0.025, s * 0.026 * d, 0, TAU); q.fill();
    }, false));
    // sombrero sobre una «O»
    const w0 = LOGO_WORDS[0], l0 = lays[0], o = l0.L[w0.hat];
    q.save(); q.translate(l0.cx, l0.cy); q.rotate(w0.rot); q.translate(o.x, o.y); q.rotate(o.r);
    witchHat(q, o.w * 0.06, -l0.size * 0.66, 1.1, 0.22);
    q.restore();
    // burbujas
    [[34, 200, 6], [20, 178, 3.5], [360, 150, 5], [372, 170, 3]].forEach(([x, y, r]) => {
      q.fillStyle = Art.RG(q, x - r * 0.3, y - r * 0.3, 0, r, [[0, 'rgba(255,240,255,.9)'], [0.6, 'rgba(255,150,220,.45)'], [1, 'rgba(255,150,220,.15)']]);
      q.beginPath(); q.arc(x, y, r, 0, TAU); q.fill(); q.lineWidth = 1.2; q.strokeStyle = 'rgba(255,255,255,.7)'; q.stroke();
      q.fillStyle = '#fff'; q.beginPath(); q.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, TAU); q.fill();
    });
    return c;
  }
  let logoCache = null;
  function logoCanvas() {
    const px = Math.min(4, Math.max(2, scale * 1.15));
    if (!logoCache || logoCache._px !== px) { logoCache = renderLogo(px); logoCache._px = px; }
    return logoCache;
  }
  /* Dibuja el logotipo con la línea base de «POCIONES» en (cx, y) y letra de tamaño sz.
   * shine (0..1): destello que cruza las letras. */
  let shineCv = null;
  function drawLogo(q, cx, y, sz, shine = -1) {
    const k = sz / LOGO.size, c = logoCanvas();
    const x0 = cx - LOGO.w / 2 * k, y0 = y - LOGO.y1 * k, w = LOGO.w * k, h = LOGO.h * k;
    q.save(); q.imageSmoothingEnabled = true; q.imageSmoothingQuality = 'high';
    q.drawImage(c, x0, y0, w, h);
    if (shine >= 0 && shine <= 1) {
      if (!shineCv || shineCv.width !== c.width || shineCv.height !== c.height) { shineCv = document.createElement('canvas'); shineCv.width = c.width; shineCv.height = c.height; }
      const s = shineCv.getContext('2d'), cw = c.width, ch = c.height;
      s.globalCompositeOperation = 'source-over'; s.clearRect(0, 0, cw, ch); s.drawImage(c, 0, 0);
      s.globalCompositeOperation = 'source-atop';
      const bx = -cw * 0.3 + shine * cw * 1.6;
      const gr = s.createLinearGradient(bx - cw * 0.12, 0, bx + cw * 0.12, ch * 0.4);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      s.fillStyle = gr; s.fillRect(0, 0, cw, ch);
      q.drawImage(shineCv, x0, y0, w, h);
    }
    q.restore();
  }
  /* Cinta «El taller mágico de la bruja» con pliegues, ribete dorado y estrellas. */
  function drawTitleRibbon(q) {
    const txt = 'El taller mágico de la bruja', ry = 250, h = 34;
    q.font = `900 14.5px ${Art.FONT_B}`;
    const w = Math.min(292, q.measureText(txt).width + 54), x = W / 2 - w / 2, sag = 7;
    // colas plegadas por detrás
    [-1, 1].forEach((sd) => {
      const ix = sd < 0 ? x + 4 : x + w - 4, ox = ix + sd * 46, ty = ry + 9;
      q.beginPath(); q.moveTo(ix, ty); q.lineTo(ox, ty + 1); q.lineTo(ox - sd * 11, ty + h / 2); q.lineTo(ox, ty + h - 1); q.lineTo(ix, ty + h); q.closePath();
      q.fillStyle = Art.LG(q, 0, ty, 0, ty + h, [[0, '#a02a72'], [1, '#5e0a44']]); q.fill(); q.lineWidth = 3; q.strokeStyle = '#2a0420'; q.stroke();
      q.beginPath(); q.moveTo(ix, ty + h); q.lineTo(ix + sd * 18, ry + h); q.lineTo(ix + sd * 18, ty + h); q.closePath(); q.fillStyle = '#3a0428'; q.fill();
    });
    const band = () => { q.beginPath(); q.moveTo(x, ry); q.quadraticCurveTo(W / 2, ry - sag, x + w, ry); q.lineTo(x + w, ry + h); q.quadraticCurveTo(W / 2, ry + h - sag, x, ry + h); q.closePath(); };
    q.save(); q.shadowColor = 'rgba(20,0,20,.5)'; q.shadowBlur = 10; q.shadowOffsetY = 4; band(); q.fillStyle = '#7a1458'; q.fill(); q.restore();
    band(); q.fillStyle = Art.LG(q, 0, ry - sag, 0, ry + h, [[0, '#e86ab0'], [0.5, '#c0378a'], [1, '#86145e']]); q.fill();
    q.lineWidth = 3; q.strokeStyle = '#2a0420'; q.stroke();
    // ribetes dorados
    q.save(); band(); q.clip(); q.lineWidth = 1.6; q.strokeStyle = 'rgba(255,214,110,.95)';
    [4, h - 4].forEach((o) => { q.beginPath(); q.moveTo(x, ry + o); q.quadraticCurveTo(W / 2, ry + o - sag, x + w, ry + o); q.stroke(); });
    q.fillStyle = 'rgba(255,255,255,.16)'; q.beginPath(); q.moveTo(x, ry); q.quadraticCurveTo(W / 2, ry - sag, x + w, ry); q.lineTo(x + w, ry + h * 0.42); q.quadraticCurveTo(W / 2, ry + h * 0.42 - sag, x, ry + h * 0.42); q.fill();
    q.restore();
    Art.text(q, txt, W / 2, ry + h / 2 + 1.5, 14.5, '#fff', { font: 'body', weight: 900, stroke: '#4e0a36', sw: 3.5, shadow: 'rgba(40,0,30,.55)' });
    Art.sparkle(q, x + 14, ry + h / 2 - 2, 4.5, '#ffe9a0'); Art.sparkle(q, x + w - 14, ry + h / 2 - 2, 4.5, '#ffe9a0');
  }
  function drawTitleLogo(q) {
    const T = titleLay();
    if (!T.compact) drawTitleRibbon(q);
  }

  /* ---------- partículas ---------- */
  function burst(x, y, color, n = 8, speed = 120) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * (0.4 + Math.random());
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0, max: 0.45 + Math.random() * 0.35, color, size: 2 + Math.random() * 3, kind: Math.random() < 0.35 ? 'star' : 'dot' });
    }
  }
  function shards(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = 80 + Math.random() * 140;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0, max: 0.6, color, size: 3 + Math.random() * 3, kind: 'shard', rot: Math.random() * TAU });
    }
  }
  function floater(text, x, y, color = '#fff', size = 18) { floaters.push({ text, x, y, life: 0, max: 0.9, color, size }); }
  function showBanner(text, dur = 1.1, sub) { banner = { text, sub, t0: now, dur }; }

  /* ================== PARTIDA ================== */
  function startLevel(id) {
    const L = LEVELS[id - 1];
    const board = new Board(L);
    game = {
      L, board, tr: new Tracker(L), moves: L.moves, made: 0, busy: false, sel: null, drag: null,
      vis: new Map(), dying: [], hint: null, idle: 0, booster: null, shake: new Map(), extraBought: false,
      lay: null, goalPos: [], ended: false, catBlink: 0,
    };
    layoutGame();
    board.eachCell((ce, r, c) => { if (ce.piece) game.vis.set(ce.piece.id, { x: c, y: r - 9 - (board.rows - r) * 0.3, vy: 0, s: 1 }); });
    particles.length = 0; floaters.length = 0; effects.length = 0; fliers.length = 0; banner = null;
    Snd.play('swap');
  }
  /* Medidas de la partida: tablero a lo ancho, fichas grandes, panel de objetivos alineado con
   * el tablero y ayudas grandes abajo, sin huecos en medio. */
  const LAY = { side: 30, cap: 60, frame: [5, 3.5, 1], tile: 0.8, ps: 0.92, boost: 37, gap: 112, bar: 20, goal: 46, gapTop: 10, hx: 10, ext: 0.06 };
  const LV = () => LAY;
  function layoutGame() {
    if (!game) return;
    const b = game.board, V = LV();
    // arriba: barra del nivel, panel de objetivos y franja de puntos; luego el tablero y las ayudas.
    const top = 58, hudH = H < 720 ? 92 : 100, SH = 40;
    const below = 22 + V.boost * 2 + 14;
    const maxCell = Math.min(V.cap, (W - V.side) / b.cols, (H - top - hudH - 6 - SH - V.gapTop - below) / b.rows);
    const cell = Math.floor(maxCell * 10) / 10;
    const bw = b.cols * cell, bh = b.rows * cell;
    const fixed = top + hudH + 6 + SH + V.gapTop + bh + below;
    // El espacio que sobra en pantallas altas se reparte para que el conjunto quede centrado.
    const extra = Math.max(0, H - fixed);
    const hudY = top + extra * 0.15;
    const barY = hudY + hudH + 6 + extra * 0.05;
    const boardY = barY + SH + V.gapTop + extra * 0.05;
    const boostY = Math.min(H - 14 - V.boost, boardY + bh + 22 + V.boost + extra * 0.32);
    game.lay = { hudY, hudH, cell, bx: (W - bw) / 2, by: boardY, bw, bh, barY, barH: SH, boostY };
  }

  const cellX = (c) => game.lay.bx + (c + 0.5) * game.lay.cell;
  const cellY = (r) => game.lay.by + (r + 0.5) * game.lay.cell;

  function visOf(p, r, c) {
    let v = game.vis.get(p.id);
    if (!v) { v = { x: c, y: r, vy: 0, s: 1 }; game.vis.set(p.id, v); }
    return v;
  }
  function updateVis(dt) {
    const b = game.board;
    let moving = false;
    const seen = new Set();
    b.eachCell((ce, r, c) => {
      const p = ce.piece; if (!p) return;
      seen.add(p.id);
      const v = visOf(p, r, c);
      if (v.y < r - 0.001) {
        v.vy = Math.min(24, v.vy + 60 * dt); v.y += v.vy * dt;
        if (v.y >= r) { v.y = r; v.land = 0.12; v.vy = 0; } else moving = true;
      } else if (v.y > r + 0.001) { v.y = Math.max(r, v.y - 9 * dt); moving = true; v.vy = 0; }
      if (Math.abs(v.x - c) > 0.001) { const d = c - v.x, st = 9 * dt; v.x = Math.abs(d) <= st ? c : v.x + Math.sign(d) * st; moving = true; } else v.x = c;
      if (v.s < 1) { v.s = Math.min(1, v.s + dt * 4); moving = true; }
      if (v.land > 0) v.land = Math.max(0, v.land - dt);
    });
    for (const id of game.vis.keys()) if (!seen.has(id)) game.vis.delete(id);
    for (let i = game.dying.length - 1; i >= 0; i--) { game.dying[i].t += dt; if (game.dying[i].t >= game.dying[i].dur) game.dying.splice(i, 1); }
    if (!moving && !game.dying.length && settleWaiters.length) { const w = settleWaiters; settleWaiters = []; w.forEach((f) => f()); }
  }

  /* ¿Sigue en pantalla la partida G? Una animación se detiene si el jugador salió o empezó otra. */
  const alive = (G) => !!G && game === G && screen === 'game';
  /* El tablero acepta toques solo sin ventanas abiertas ni transiciones. */
  const boardFree = () => !!game && screen === 'game' && !modal && !fade.then && !game.busy && !game.ended;

  /* Recorre una secuencia del motor animando cada paso. */
  async function runGen(gen) {
    const G = game;
    let r;
    while (!(r = gen.next()).done) {
      if (!alive(G)) return false;
      const s = r.value;
      if (s.kind === 'swap') { Snd.play('swap'); await settled(); }
      else if (s.kind === 'swapBack') { Snd.play('nope'); await settled(); }
      else if (s.kind === 'valid') { game.moves--; game.made++; }
      else if (s.kind === 'clear') { showClear(s.res); await wait(0.2); }
      else if (s.kind === 'fall') { showFall(s.g); await settled(); }
      else if (s.kind === 'cats') { Snd.play('meow'); s.moves.forEach((m) => floater('¡Miau!', cellX(m.to[1]), cellY(m.to[0]) - 20, '#ffe14a', 16)); await settled(); }
      else if (s.kind === 'shuffle') { showBanner('¡A mezclar!', 0.9, 'No quedaban jugadas'); Snd.play('shuffle'); await settled(); await wait(0.3); }
      else if (s.kind === 'convert') { Snd.play('magic'); s.list.forEach(({ r, c }) => burst(cellX(c), cellY(r), '#fff6a0', 6)); await wait(0.45); }
    }
    if (!alive(G)) return false;
    return r.value;
  }

  function showClear(res) {
    const tr = game.tr, lay = game.lay;
    const before = tr.goals.map((g2) => g2.done);
    tr.apply(res);
    const cas = res.cascade;
    if (res.cleared.length) Snd.play('pop', cas);
    let sx = 0, sy = 0;
    for (const { r, c, piece } of res.cleared) {
      const v = game.vis.get(piece.id) || { x: c, y: r };
      const x = lay.bx + (v.x + 0.5) * lay.cell, y = lay.by + (v.y + 0.5) * lay.cell;
      game.dying.push({ piece, x, y, t: 0, dur: 0.22 });
      burst(x, y, piece.t >= 0 ? Art.COLORS[piece.t] : '#ffffff', 5);
      sx += x; sy += y;
      const gi = tr.goals.findIndex((g2) => g2.k === 'collect' && g2.t === piece.t);
      if (gi >= 0 && game.goalPos[gi] && before[gi] < tr.goals[gi].n && fliers.length < 40) fliers.push({ piece: { t: piece.t, sp: null }, x0: x, y0: y, gi, t: -Math.random() * 0.08, dur: 0.55 });
    }
    for (const e of res.effects) {
      effects.push(Object.assign({ t0: now }, e));
      if (e.kind === 'row' || e.kind === 'col') Snd.play('zap');
      else if (e.kind === 'bomb') Snd.play('boom');
      else Snd.play('orb');
    }
    for (const c of res.created) {
      Snd.play('create'); burst(cellX(c.c), cellY(c.r), '#fff', 12, 160);
      const v = game.vis.get(c.piece.id); if (v) v.s = 0.4;
    }
    for (const c of res.converted) { const v = game.vis.get(c.piece.id); if (v) v.s = 0.5; }
    for (const h of res.stoneHits) { Snd.play('stone'); shards(cellX(h.c), cellY(h.r), h.left ? 5 : 10, '#8f86a0'); }
    for (const h of res.ices) { Snd.play('ice'); shards(cellX(h.c), cellY(h.r), h.left ? 5 : 9, '#cdefff'); }
    for (const w of res.webs) { Snd.play('web'); burst(cellX(w.c), cellY(w.r), '#eef', 10, 90); }
    for (const k of res.cats) {
      Snd.play('meow');
      effects.push({ kind: 'cat', r: k.r, c: k.c, t0: now });
      floater('¡Fuera, gato!', cellX(k.c), cellY(k.r) - 18, '#ffe14a', 16);
    }
    if (res.cleared.length) floater('+' + res.score.toLocaleString('es-ES'), sx / res.cleared.length, sy / res.cleared.length, cas ? '#fff6a0' : '#ffffff', 16 + Math.min(cas, 4) * 2);
    const words = ['', '', '¡Bien!', '¡Genial!', '¡Increíble!', '¡Mágico!'];
    if (cas >= 2 && cas <= 5) showBanner(words[cas], 0.8);
    tr.goals.forEach((g2, i) => { if (before[i] < g2.n && g2.done >= g2.n) Snd.play('goal'); });
  }
  function showFall(gr) {
    const b = game.board;
    for (const s of gr.spawns) {
      if (s.inPlace) { game.vis.set(s.piece.id, { x: s.c, y: s.r, vy: 0, s: 0 }); continue; }
      let top = 0; while (top < b.rows && b.cells[top][s.c].hole) top++;
      game.vis.set(s.piece.id, { x: s.c, y: top - 1 - s.order, vy: 0, s: 1 });
    }
  }

  async function trySwap(a, b2) {
    if (!boardFree()) return;
    const G = game, B = game.board;
    if (!B.swappable(...a) || !B.swappable(...b2)) { game.shake.set(a[0] * 64 + a[1], 0.3); Snd.play('nope'); return; }
    game.busy = true; game.sel = null; game.hint = null; game.idle = 0;
    const ok = await runGen(B.turn(a, b2));
    if (ok && alive(G)) await endOfMove(G);
    G.busy = false;
  }
  async function endOfMove(G) {
    if (G.tr.complete()) return win(G);
    await runGen(G.board.afterMove(G.made));
    if (!alive(G)) return;
    if (G.tr.complete()) return win(G);
    if (G.moves <= 0) return lose();
  }
  async function useBooster(kind, r, c) {
    if (!boardFree() || !save.boosters[kind]) return;
    const G = game, B = game.board;
    if (!B.playable(r, c)) return;
    let list = [];
    if (kind === 'spoon') list = [[r, c]];
    if (kind === 'fire') for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) list.push([r + i, c + j]);
    if (kind === 'broom') for (let j = 0; j < B.cols; j++) list.push([r, j]);
    save.boosters[kind]--; persist();
    game.booster = null; game.busy = true; game.hint = null; game.idle = 0;
    Snd.play('booster');
    effects.push({ kind: 'boost-' + kind, r, c, t0: now });
    if (kind === 'fire') Snd.play('boom');
    if (kind === 'broom') Snd.play('zap');
    await wait(0.18);
    if (alive(G)) await runGen(B.boost(list));
    if (alive(G) && G.tr.complete()) await win(G);
    G.busy = false;
  }
  function starsFor(score, L) { return 1 + (score >= L.stars[1] ? 1 : 0) + (score >= L.stars[2] ? 1 : 0); }
  async function win(G) {
    G = G || game;
    if (!alive(G) || G.ended) return;
    G.ended = true; G.busy = true;
    Snd.play('win');
    showBanner('¡Poción lista!', 1.4, 'Objetivos cumplidos');
    await wait(1.5);
    if (!alive(G)) return;
    if (game.moves > 0) {
      showBanner('¡Hora mágica!', 1.1, 'Los movimientos sobrantes dan puntos');
      await wait(0.9);
      const n = game.moves;
      game.tr.score += n * 300;
      floater('+' + (n * 300).toLocaleString('es-ES'), W / 2, game.lay.by + game.lay.bh / 2, '#fff6a0', 26);
      game.moves = 0;
      await runGen(game.board.magic(n));
      await wait(0.4);
      if (!alive(G)) return;
    }
    const L = game.L, score = game.tr.score, stars = starsFor(score, L);
    const prev = save.stars[L.id] || 0;
    const firstWin = !prev;
    const coins = (firstWin ? 30 : 0) + Math.max(0, stars - prev) * 20 + 10;
    save.stars[L.id] = Math.max(prev, stars);
    save.best[L.id] = Math.max(save.best[L.id] || 0, score);
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, L.id + 1));
    save.coins += coins;
    persist();
    modal = { type: 'win', t0: now, stars, score, coins, best: save.best[L.id] };
  }
  function lose() {
    game.ended = true;
    Snd.play('lose');
    modal = { type: 'lose', t0: now };
  }
  async function buyMoves() {
    if (!game || save.coins < 100 || game.extraBought) return;
    save.coins -= 100; persist(); Snd.play('coin');
    game.extraBought = true; game.moves += 5; game.ended = false; modal = null;
    floater('+5 movimientos', W / 2, game.lay.by + game.lay.bh / 2, '#c6ff7a', 26);
  }

  /* ---------- entrada en el tablero ---------- */
  function cellAt(px, py) {
    const l = game.lay;
    const c = Math.floor((px - l.bx) / l.cell), r = Math.floor((py - l.by) / l.cell);
    if (r < 0 || c < 0 || r >= game.board.rows || c >= game.board.cols) return null;
    return [r, c];
  }
  function boardDown(px, py) {
    if (!boardFree()) return false;
    const cl = cellAt(px, py);
    if (!cl) return false;
    if (game.booster) {
      if (game.board.playable(...cl)) useBooster(game.booster, ...cl);
      return true;
    }
    game.drag = { cell: cl, x: px, y: py };
    return true;
  }
  function boardMove(px, py) {
    const d = game.drag; if (!d) return;
    if (!boardFree()) { game.drag = null; return; }
    const dx = px - d.x, dy = py - d.y, th = game.lay.cell * 0.42;
    if (Math.abs(dx) < th && Math.abs(dy) < th) return;
    const [r, c] = d.cell;
    const to = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
    game.drag = null;
    if (game.board.inb(...to)) trySwap([r, c], to);
  }
  function boardUp() {
    const d = game.drag; if (!d) return;
    game.drag = null;
    if (!boardFree()) return;
    const cl = d.cell;
    if (game.sel) {
      const [r, c] = game.sel;
      if (Math.abs(r - cl[0]) + Math.abs(c - cl[1]) === 1) { trySwap(game.sel, cl); return; }
      if (r === cl[0] && c === cl[1]) { game.sel = null; return; }
    }
    if (game.board.swappable(...cl)) { game.sel = cl; Snd.play('click'); }
  }

  /* ================== DIBUJO DE LA PARTIDA ================== */
  function goalIcon(q, gl, x, y, s) {
    if (gl.k === 'collect') Art.drawPiece(q, { t: gl.t, sp: null }, x, y, s);
    else if (gl.k === 'web') { q.save(); q.beginPath(); q.arc(x, y, s * 0.48, 0, TAU); q.fillStyle = 'rgba(0,0,0,.3)'; q.fill(); Art.web(q, x - s / 2, y - s / 2, s); q.restore(); }
    else if (gl.k === 'stone') Art.stone(q, x - s / 2, y - s / 2, s, 2);
    else if (gl.k === 'ice') { Art.ice(q, x - s / 2, y - s / 2, s, 2); Art.sparkle(q, x + s * 0.18, y - s * 0.18, s * 0.16); }
    else if (gl.k === 'cat') Art.drawPiece(q, { cat: true }, x, y, s);
    else if (gl.k === 'score') Art.star(q, x, y, s * 0.42);
  }
  function drawHud() {
    const l = game.lay, tr = game.tr;
    const hx = LV().hx;
    Art.panel(g, hx, l.hudY, W - hx * 2, l.hudH, 20);
    Art.text(g, 'OBJETIVO', 34, l.hudY + 24, 14, '#ffd66b', { al: 'left', stroke: '#2a0f4a', sw: 4 });
    const n = tr.goals.length, gw = n === 3 ? 76 : 92;
    game.goalPos = [];
    tr.goals.forEach((gl, i) => {
      const x = 52 + i * gw, y = l.hudY + l.hudH * 0.56;
      game.goalPos[i] = [x, y];
      g.beginPath(); g.arc(x, y, 24, 0, TAU); g.fillStyle = 'rgba(0,0,0,.32)'; g.fill();
      const bump = gl._bump ? Math.max(0, 1 - (now - gl._bump) * 4) : 0;
      goalIcon(g, gl, x, y, LV().goal * (1 + bump * 0.2));
      if (tr.left(gl) <= 0) Art.check(g, x + 18, y + 16, 10);
      else {
        const label = gl.k === 'score' ? (Math.round(tr.left(gl) / 100) / 10).toLocaleString('es-ES') + 'k' : String(tr.left(gl));
        Art.rr(g, x + 2, y + 9, 40, 22, 11); g.fillStyle = '#1a0b2e'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffd66b'; g.stroke();
        Art.text(g, label, x + 22, y + 25, 14, '#fff', { font: 'body', maxW: 34 });
      }
    });
    if (n < 3) Art.cauldron(g, W / 2 + 46, l.hudY + l.hudH * 0.52, 0.26, '#6dff5a', now);
    const mx = W - 62, my = l.hudY + l.hudH * 0.44;
    g.beginPath(); g.arc(mx, my, 33, 0, TAU); g.fillStyle = Art.LG(g, 0, my - 33, 0, my + 33, [[0, '#ffe9a3'], [0.5, '#d6952c'], [1, '#8a5413']]); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#3d2205'; g.stroke();
    g.beginPath(); g.arc(mx, my, 26, 0, TAU); g.fillStyle = game.moves <= 3 ? Art.RG(g, mx, my - 6, 4, 30, [[0, '#ff6b8a'], [1, '#8a0f33']]) : Art.RG(g, mx, my - 6, 4, 30, [[0, '#8a4fe0'], [1, '#3a1670']]); g.fill();
    Art.text(g, String(game.moves), mx, my + 11, 30, '#fff', { stroke: '#2a0f4a', sw: 5 });
    Art.text(g, 'MOVIMIENTOS', mx, l.hudY + l.hudH - 9, 10, '#ffd66b', { font: 'body' });
  }
  function drawBoard() {
    const l = game.lay, b = game.board, cs = l.cell;
    cachedBoard();
    // fichas (recortadas a las casillas del tablero)
    g.save();
    g.beginPath();
    b.eachCell((ce, r, c) => { if (!ce.hole) g.rect(l.bx + c * cs - 0.5, l.by + r * cs - 0.5, cs + 1, cs + 1); });
    g.clip();
    b.eachCell((ce, r, c) => {
      if (ce.ice) Art.ice(g, l.bx + c * cs, l.by + r * cs, cs, ce.ice);
      if (ce.stone) Art.stone(g, l.bx + c * cs, l.by + r * cs, cs, ce.stone);
    });
    const hintIds = new Set();
    if (game.hint) game.hint.forEach(([r, c]) => { const p = b.cells[r][c].piece; if (p) hintIds.add(p.id); });
    b.eachCell((ce, r, c) => {
      const p = ce.piece; if (!p) return;
      const v = visOf(p, r, c);
      let x = l.bx + (v.x + 0.5) * cs, y = l.by + (v.y + 0.5) * cs, s = v.s;
      const sk = game.shake.get(r * 64 + c);
      if (sk) x += Math.sin(now * 60) * 3 * (sk / 0.3);
      if (hintIds.has(p.id)) { s *= 1 + Math.sin(now * 8) * 0.07; }
      if (v.land) { s *= 1 + v.land * 0.35; }
      if (p.sp === 'b') { const pu = 0.5 + 0.5 * Math.sin(now * 5 + p.id); g.fillStyle = Art.RG(g, x, y, 2, cs * 0.6, [[0, `rgba(255,210,110,${0.25 + pu * 0.25})`], [1, 'rgba(255,150,40,0)']]); g.beginPath(); g.arc(x, y, cs * 0.6, 0, TAU); g.fill(); }
      if (p.sp === 'o' && !Art.is3d()) { g.save(); g.translate(x, y); g.rotate(now * 1.5); g.translate(-x, -y); }
      if (p.cat) {
        const blink = (now + p.id * 0.7) % 3.4 < 0.12;
        Art.drawPiece(g, blink ? { cat: true, blink: true } : p, x, y, cs * 1.02, s);
      } else Art.drawPiece(g, p, x, y, cs * LV().ps, s);
      if (p.sp === 'o' && !Art.is3d()) g.restore();
      if (p.sp === 'o' && Art.is3d()) for (let k = 0; k < 3; k++) { const an = now * 2 + k * 2.09 + p.id; Art.sparkle(g, x + Math.cos(an) * cs * 0.4, y + Math.sin(an) * cs * 0.4, cs * (0.06 + 0.03 * Math.sin(now * 6 + k))); }
      if (ce.web) Art.web(g, l.bx + c * cs, l.by + r * cs, cs);
    });
    for (const d of game.dying) {
      const k = d.t / d.dur;
      Art.drawPiece(g, d.piece, d.x, d.y, cs * LV().ps, 1 + k * 0.2, 1 - k);
    }
    g.restore();
    // selección
    if (game.sel) {
      const [r, c] = game.sel;
      g.save(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.shadowColor = '#fff'; g.shadowBlur = 12;
      Art.rr(g, l.bx + c * cs + 2, l.by + r * cs + 2, cs - 4, cs - 4, 9); g.stroke(); g.restore();
    }
    drawEffects();
  }
  function cachedBoard() {
    const l = game.lay, b = game.board, cs = l.cell;
    const key = 'board' + game.L.id + '_' + cs, V = LV(), [f1, f2, f3] = V.frame;
    let c0 = bgCache.get(key);
    if (!c0) {
      const pad = 14;
      c0 = document.createElement('canvas'); c0.width = Math.ceil((l.bw + pad * 2) * scale); c0.height = Math.ceil((l.bh + pad * 2) * scale);
      const q = c0.getContext('2d'); q.scale(scale, scale); q.translate(pad - l.bx, pad - l.by);
      // Marco con la forma real del tablero (los huecos quedan fuera).
      const each = (fn) => b.eachCell((ce, r, c) => { if (!ce.hole) fn(l.bx + c * cs, l.by + r * cs); });
      each((x, y) => { Art.rr(q, x - f1, y - f1, cs + f1 * 2, cs + f1 * 2, 14); q.fillStyle = '#3d2205'; q.fill(); });
      each((x, y) => { Art.rr(q, x - f2, y - f2, cs + f2 * 2, cs + f2 * 2, 12); q.fillStyle = Art.LG(q, 0, l.by - 6, 0, l.by + l.bh + 6, [[0, '#ffe9a3'], [0.25, '#e0a43a'], [0.5, '#9a6018'], [0.75, '#d99a33'], [1, '#ffe08a']]); q.fill(); });
      each((x, y) => { Art.rr(q, x - f3, y - f3, cs + f3 * 2, cs + f3 * 2, 9); q.fillStyle = '#3d2205'; q.fill(); });
      each((x, y) => { q.fillStyle = '#140728'; q.fillRect(x, y, cs, cs); });
      b.eachCell((ce, r, c) => {
        if (ce.hole) return;
        // Casilla hundida: degradado, sombra interior arriba y borde iluminado abajo.
        const x = l.bx + c * cs + V.tile, y = l.by + r * cs + V.tile, w = cs - V.tile * 2, odd = (r + c) % 2;
        Art.rr(q, x, y, w, w, 8);
        q.fillStyle = Art.LG(q, 0, y, 0, y + w, odd ? [[0, 'rgba(80,50,140,.5)'], [1, 'rgba(140,100,210,.42)']] : [[0, 'rgba(100,70,170,.58)'], [1, 'rgba(170,130,240,.5)']]);
        q.fill();
        q.save(); Art.rr(q, x, y, w, w, 8); q.clip();
        q.fillStyle = Art.LG(q, 0, y, 0, y + w * 0.3, [[0, 'rgba(10,0,25,.55)'], [1, 'rgba(10,0,25,0)']]); q.fillRect(x, y, w, w * 0.3);
        q.fillStyle = Art.LG(q, x, 0, x + w * 0.18, 0, [[0, 'rgba(10,0,25,.3)'], [1, 'rgba(10,0,25,0)']]); q.fillRect(x, y, w * 0.18, w);
        q.restore();
        Art.rr(q, x + 0.5, y + 0.5, w - 1, w - 1, 7.5); q.strokeStyle = 'rgba(255,255,255,.08)'; q.lineWidth = 1; q.stroke();
        q.beginPath(); q.moveTo(x + 6, y + w - 0.8); q.lineTo(x + w - 6, y + w - 0.8); q.strokeStyle = 'rgba(220,200,255,.28)'; q.lineWidth = 1.2; q.stroke();
      });
      c0._pad = pad; bgCache.set(key, c0);
    }
    g.drawImage(c0, l.bx - c0._pad, l.by - c0._pad, l.bw + c0._pad * 2, l.bh + c0._pad * 2);
  }
  function drawEffects() {
    const l = game.lay, cs = l.cell;
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i], k = (now - e.t0) / 0.4;
      if (k >= 1) { effects.splice(i, 1); continue; }
      const a = 1 - k;
      g.save();
      if (e.kind === 'row' || e.kind === 'col') {
        const col = e.t >= 0 ? Art.COLORS[e.t] : '#fff';
        g.globalAlpha = a; g.shadowColor = col; g.shadowBlur = 18;
        const th = cs * (0.7 - k * 0.4);
        g.fillStyle = Art.LG(g, 0, 0, e.kind === 'row' ? 0 : W, e.kind === 'row' ? 1 : 0, [[0, '#fff'], [1, '#fff']]);
        g.fillStyle = 'rgba(255,255,255,.9)';
        if (e.kind === 'row') g.fillRect(l.bx, cellY(e.r) - th / 2, l.bw, th); else g.fillRect(cellX(e.c) - th / 2, l.by, th, l.bh);
        g.fillStyle = col; g.globalAlpha = a * 0.5;
        if (e.kind === 'row') g.fillRect(l.bx, cellY(e.r) - th, l.bw, th * 2); else g.fillRect(cellX(e.c) - th, l.by, th * 2, l.bh);
      } else if (e.kind === 'bomb') {
        const R = cs * (e.rad + 0.6) * (0.4 + k * 0.9);
        g.globalAlpha = a; g.strokeStyle = '#ffe08a'; g.lineWidth = 8 * a + 2; g.shadowColor = '#ffb300'; g.shadowBlur = 20;
        g.beginPath(); g.arc(cellX(e.c), cellY(e.r), R, 0, TAU); g.stroke();
        g.fillStyle = `rgba(255,220,140,${0.35 * a})`; g.fill();
      } else if (e.kind === 'orb') {
        g.globalAlpha = a; g.strokeStyle = '#fff'; g.lineWidth = 2; g.shadowColor = '#c9a6ff'; g.shadowBlur = 12;
        const x0 = cellX(e.c), y0 = cellY(e.r);
        (e.targets || []).forEach(([r, c], j) => {
          g.beginPath(); g.moveTo(x0, y0);
          const x1 = cellX(c), y1 = cellY(r);
          for (let s = 1; s <= 4; s++) { const f = s / 4; g.lineTo(x0 + (x1 - x0) * f + Math.sin(j * 7 + s * 3 + now * 30) * 5 * (s < 4), y0 + (y1 - y0) * f + Math.cos(j * 5 + s * 2 + now * 30) * 5 * (s < 4)); }
          g.stroke();
        });
      } else if (e.kind === 'all') {
        g.fillStyle = `rgba(255,255,255,${0.7 * a})`; g.fillRect(l.bx, l.by, l.bw, l.bh);
      } else if (e.kind === 'cat') {
        const x = cellX(e.c) + k * 120, y = cellY(e.r) - Math.sin(k * Math.PI) * 60;
        g.globalAlpha = a; Art.drawPiece(g, { cat: true }, x, y, cs * (1 - k * 0.3));
      } else if (e.kind === 'boost-spoon') {
        g.globalAlpha = a; g.translate(cellX(e.c), cellY(e.r)); g.rotate(-k * 1.2); Art.spoon(g, 0, -cs * 0.2, cs * 0.9);
      } else if (e.kind === 'boost-fire') {
        g.globalAlpha = a; for (let j = 0; j < 3; j++) Art.fire(g, cellX(e.c) + (j - 1) * cs * 0.8, cellY(e.r) - k * 20, cs * (0.9 + k * 0.6));
      } else if (e.kind === 'boost-broom') {
        g.globalAlpha = a; Art.broom(g, l.bx + k * l.bw, cellY(e.r), cs * 1.1);
      }
      g.restore();
    }
  }
  /* Franja de puntos (debajo de los objetivos): número de puntos y barra con las tres estrellas.
   * Al ganar una estrella, suena y la estrella da un salto con chispas. */
  function drawScoreBar() {
    const l = game.lay, tr = game.tr, L = game.L, hx = LV().hx;
    const y = l.barY, h = l.barH;
    glassBox(hx, y, W - hx * 2, h, 14, 0.45);
    const sc = tr.score.toLocaleString('es-ES');
    Art.text(g, sc, hx + 16, y + 21, 19, '#fff', { al: 'left', stroke: '#2a0f4a', sw: 4, maxW: 86 });
    Art.text(g, 'puntos', hx + 16, y + 34, 10.5, '#d9c8f5', { al: 'left', font: 'body', weight: 800 });
    const x = hx + 112, w = W - hx - 26 - x, bh = 16, by = y + (h - bh) / 2;
    Art.rr(g, x, by, w, bh, bh / 2); g.fillStyle = 'rgba(0,0,0,.55)'; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,214,120,.75)'; g.stroke();
    const f = Math.min(1, tr.score / L.stars[2]);
    if (f > 0.01) {
      Art.rr(g, x + 2, by + 2, Math.max(bh - 4, (w - 4) * f), bh - 4, bh / 2 - 2); g.fillStyle = Art.LG(g, 0, by, 0, by + bh, [[0, '#b8ff8a'], [1, '#2fb84a']]); g.fill();
      Art.rr(g, x + 5, by + 3, Math.max(0, (w - 10) * f - 4), 4, 2); g.fillStyle = 'rgba(255,255,255,.5)'; g.fill();
    }
    const got = L.stars.filter((st) => tr.score >= st).length;
    if (game.starsGot == null) game.starsGot = got;
    if (got > game.starsGot) {
      for (let k = game.starsGot; k < got; k++) {
        const sx = x + w * Math.min(1, L.stars[k] / L.stars[2]) - (k === 2 ? 4 : 0);
        Snd.play('star', k); burst(sx, by + bh / 2, '#ffd34a', 14, 150); (game.starPop = game.starPop || [])[k] = now;
      }
      game.starsGot = got;
    }
    L.stars.forEach((st, i) => {
      const pop = game.starPop && game.starPop[i] ? Math.max(0, 1 - (now - game.starPop[i]) * 2.5) : 0;
      const r = (i === 2 ? 15 : 13) * (1 + Math.sin(pop * Math.PI) * 0.45);
      Art.star(g, x + w * Math.min(1, st / L.stars[2]) - (i === 2 ? 4 : 0), by + bh / 2, r, tr.score >= st);
    });
  }

  const BOOSTERS = [
    { k: 'spoon', name: 'Cuchara', desc: 'Quita una ficha', icon: Art.spoon, price: 120 },
    { k: 'fire', name: 'Fuego', desc: 'Quema un cuadro de 3×3', icon: Art.fire, price: 180 },
    { k: 'broom', name: 'Escoba', desc: 'Barre una fila entera', icon: Art.broom, price: 160 },
  ];
  function drawBoosters() {
    const l = game.lay, y = l.boostY, V = LV(), R = V.boost;
    BOOSTERS.forEach((bo, i) => {
      const x = W / 2 + (i - 1) * V.gap;
      const n = save.boosters[bo.k];
      const id = 'boost-' + bo.k;
      const pr = btn(id, x - R - 2, y - R - 2, R * 2 + 4, R * 2 + 4, () => {
        if (!game || game.busy || game.ended) return;
        Snd.play('click');
        if (game.booster === bo.k) { game.booster = null; return; }
        if (n > 0) { game.booster = bo.k; game.sel = null; }
        else modal = { type: 'shop', from: 'game', focus: bo.k };
      });
      Art.roundBtn(g, x, y, R, (q, cx, cy, r) => bo.icon(q, cx, cy, r * 0.9), n > 0 ? n : '+', pr, game.booster === bo.k);
    });
    if (game.booster) {
      const bo = BOOSTERS.find((b) => b.k === game.booster);
      Art.rr(g, W / 2 - 130, y - R - 40, 260, 28, 14); g.fillStyle = 'rgba(20,8,40,.85)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ff9fd8'; g.stroke();
      Art.text(g, bo.desc + ': toca una casilla', W / 2, y - R - 21, 13, '#fff', { font: 'body', maxW: 240 });
    }
  }
  function drawFliers(dt) {
    for (let i = fliers.length - 1; i >= 0; i--) {
      const f = fliers[i]; f.t += dt;
      if (f.t < 0) continue;
      const k = Math.min(1, f.t / f.dur), e = k * k * (3 - 2 * k);
      const [tx, ty] = game.goalPos[f.gi] || [W / 2, 0];
      const x = f.x0 + (tx - f.x0) * e, y = f.y0 + (ty - f.y0) * e - Math.sin(k * Math.PI) * 40;
      Art.drawPiece(g, f.piece, x, y, game.lay.cell * (0.8 - k * 0.3));
      if (k >= 1) { fliers.splice(i, 1); const gl = game.tr.goals[f.gi]; if (gl) gl._bump = now; }
    }
  }
  function drawGame(dt) {
    if (!game) { cachedBg('lab', drawLabBg); return; }
    if (game.L.world === 1) cachedBg('lab-ice', drawIceBg); else cachedBg('lab', drawLabBg);
    updateVis(dt);
    for (const [k, v] of game.shake) { const nv = v - dt; if (nv <= 0) game.shake.delete(k); else game.shake.set(k, nv); }
    // pista tras unos segundos sin jugar
    if (!game.busy && !game.ended && !modal && !game.booster) {
      game.idle += dt;
      if (game.idle > (game.L.id <= 2 ? 2.2 : 6) && !game.hint) game.hint = game.board.findMove();
    }
    // barra superior
    const pr = btn('pause', 14, 8, 44, 44, () => { if (game && !game.busy && !game.ended) { Snd.play('click'); game.booster = null; modal = { type: 'pause' }; } });
    Art.roundBtn(g, 36, 30, 18, (q, cx, cy, r) => Art.pauseIcon(q, cx, cy, r * 0.8), null, pr);
    Art.text(g, 'Nivel ' + game.L.id, W / 2, 39, 24, '#fff', { stroke: '#2a0f4a', sw: 5 });
    Art.coin(g, W - 84, 30, 9); Art.text(g, save.coins.toLocaleString('es-ES'), W - 70, 36, 16, '#fff', { al: 'left', font: 'body' });
    drawHud();
    drawBoard();
    drawScoreBar();
    drawBoosters();
    drawFliers(dt);
    // mano de ayuda en el primer nivel
    if (game.hint && game.L.id === 1 && game.made === 0) {
      const [[r1, c1], [r2, c2]] = game.hint;
      const k = (now * 0.8) % 1, e = Math.min(1, k * 1.6);
      const x = cellX(c1) + (cellX(c2) - cellX(c1)) * e + 8, y = cellY(r1) + (cellY(r2) - cellY(r1)) * e + 14;
      g.save(); g.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : 1; drawHand(x, y); g.restore();
    }
    // toque en el tablero
    btn('board', game.lay.bx, game.lay.by, game.lay.bw, game.lay.bh, null);
  }
  function drawHand(x, y) {
    g.save(); g.translate(x, y); g.rotate(-0.35);
    g.fillStyle = '#fff'; g.strokeStyle = '#2a0f4a'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(-6, 0); g.lineTo(-6, -24); g.quadraticCurveTo(-6, -30, 0, -30); g.quadraticCurveTo(6, -30, 6, -24); g.lineTo(6, -6);
    g.lineTo(16, -8); g.quadraticCurveTo(22, -8, 22, 0); g.lineTo(20, 18); g.quadraticCurveTo(18, 26, 8, 26); g.lineTo(-4, 26); g.quadraticCurveTo(-12, 24, -14, 14); g.lineTo(-18, 2); g.quadraticCurveTo(-18, -4, -12, -3); g.closePath();
    g.fill(); g.stroke(); g.restore();
  }

  /* ================== PORTADA ================== */
  function glassBox(x, y, w, h, r, a = 0.4) { Art.rr(g, x, y, w, h, r); g.fillStyle = `rgba(14,5,32,${a})`; g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.22)'; g.stroke(); }
  function drawTitle() {
    const T = titleLay();
    cachedBg('title', drawTitleBg);
    // capa animada de la escena
    g.save(); sceneT(g, T);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const k = (now * 0.08 + i / 12) % 1, x = 119 + Math.sin(k * 7 + now * 0.6) * 26 * k, y = 324 - k * 240;
      const fadeTop = Math.max(0, Math.min(1, (sceneY(T, y) - (T.compact ? 200 : 296)) / 70));
      if (fadeTop <= 0) continue;
      g.fillStyle = `hsla(${300 - k * 140},90%,70%,${0.26 * (1 - k) * Math.min(1, k * 8) * fadeTop})`; g.beginPath(); g.arc(x, y, 10 + k * 26, 0, TAU); g.fill();
    }
    g.restore();
    Art.cauldron(g, W / 2 + 20, 482, 1.0, '#ff5fc0', now);
    [[1, 75, 530, 40, 0], [4, 313, 536, 42, 2]].forEach(([t, x, y, s, ph]) => {
      g.save(); g.translate(x, y + Math.sin(now * 1.4 + ph) * 4); g.rotate(Math.sin(now * 0.9 + ph) * 0.12); Art.drawPiece(g, { t, sp: null }, 0, 0, s); g.restore();
    });
    for (let i = 0; i < 26; i++) {
      const bx = (i * 151) % 390, by = 300 + ((i * 97) % 260), x = bx + Math.sin(now * 0.5 + i) * 14, y = by + Math.cos(now * 0.7 + i * 1.3) * 10;
      const a = 0.35 + 0.35 * Math.sin(now * 2 + i * 2.1);
      g.fillStyle = `rgba(255,240,140,${a * 0.5})`; g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
      g.fillStyle = `rgba(255,248,190,${a + 0.3})`; g.beginPath(); g.arc(x, y, 1.5, 0, TAU); g.fill();
    }
    g.restore();
    cachedBg('titleVig', drawTitleVignette);
    cachedBg('titleLogo', drawTitleLogo);
    { const ph = (now % 6) / 1.1; drawLogo(g, W / 2, T.logoY, T.logoS, ph <= 1 ? ph : -1); }
    Art.sparkle(g, W / 2 - 150, T.logoY - 46 * T.logoS / 64, 10 + Math.sin(now * 3) * 2.5, '#fff6c0');
    Art.sparkle(g, W / 2 + 152, T.logoY + T.logoS * 0.95, 7 + Math.cos(now * 3) * 2, '#fff');
    titleUI();
  }
  /* Monedas (arriba a la derecha): al tocarlas se abre la tienda. Igual en la portada y en el mapa. */
  function coinChip(y) {
    const pc = btn('coins', W - 138, y, 126, 44 + (y < 16 ? 0 : 6), () => { Snd.init(); Snd.play('click'); modal = { type: 'shop', from: screen }; });
    const d1 = pc ? 1 : 0, h = y < 16 ? 44 : 50, cy = y + h / 2 + d1;
    glassBox(W - 138, y + d1, 126, h, h / 2, 0.55);
    Art.coin(g, W - 112, cy, 13);
    Art.text(g, save.coins.toLocaleString('es-ES'), W - 70, cy + 6, 16, '#fff', { font: 'body', weight: 900, maxW: 52 });
    g.beginPath(); g.arc(W - 33, cy, 12.5, 0, TAU); g.fillStyle = '#2ecc71'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    Art.text(g, '+', W - 33, cy + 6.5, 18, '#fff', { font: 'body' });
  }
  function giftItem() {
    const gd = giftDay();
    return ['gift', 'Regalo', (q, x, y, r) => Art.gift(q, x, y, r * 0.6), () => {
      modal = gd ? { type: 'gift', day: gd, claimed: false } : { type: 'gift', day: Math.max(1, save.giftStreak || 1), claimed: true };
      if (gd) Snd.play('gift');
    }, gd > 0];
  }
  /* Barra inferior con botones redondos y su nombre debajo. Igual en la portada y en el mapa. */
  function bottomBar(items) {
    glassBox(18, H - 96, W - 36, 82, 26, 0.5);
    items.forEach(([id, lb, ic, act, badge], i) => {
      const x = 18 + (W - 36) * (i + 0.5) / items.length, y = H - 64;
      const p = btn(id, x - 36, y - 30, 72, 76, () => { Snd.init(); Snd.play('click'); act(); });
      Art.roundBtn(g, x, y, 24, ic, null, p);
      if (badge) {
        const sc = 1 + Math.max(0, Math.sin(now * 4)) * 0.12;
        g.beginPath(); g.arc(x + 18, y - 18, 9 * sc, 0, TAU); g.fillStyle = '#ff3b6b'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
        Art.text(g, '!', x + 18, y - 13.5, 13, '#fff', { font: 'body' });
      }
      Art.text(g, lb, x, H - 24, 12.5, 'rgba(255,255,255,.92)', { font: 'body', weight: 900 });
    });
  }
  function titleUI() {
    const C = PR.Cuenta && PR.Cuenta.cloud, st = C ? C.state : 'off';
    const lvl = Math.min(save.unlocked, LEVELS.length), world = WORLDS[LEVELS[lvl - 1].world].name;
    // perfil: abre la cuenta
    const pp = btn('profile', 12, 16, 178, 50, () => { Snd.init(); Snd.play('click'); modal = { type: 'account' }; });
    const d0 = pp ? 1 : 0;
    glassBox(12, 16 + d0, 178, 50, 25);
    g.beginPath(); g.arc(37, 41 + d0, 20, 0, TAU); g.fillStyle = Art.LG(g, 0, 21, 0, 61, [[0, '#ffd36a'], [1, '#e08a12']]); g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
    Art.witch(g, 37, 45 + d0, 10);
    const synced = st === 'ok' || st === 'saving';
    Art.text(g, synced && C.name ? C.name : 'Aprendiz de bruja', 64, 37 + d0, 15, '#fff', { al: 'left', font: 'body', weight: 900, maxW: 118 });
    cloudIcon(71, 51 + d0, 7, cloudColor());
    Art.text(g, `Nivel ${lvl} · ${synced ? 'guardado' : st === 'connecting' ? 'conectando' : 'en este teléfono'}`, 82, 55 + d0, 11, 'rgba(235,225,255,.9)', { al: 'left', font: 'body', weight: 800, maxW: 104 });
    coinChip(16);
    // JUGAR
    const by = H - 208;
    g.fillStyle = Art.RG(g, W / 2, by + 38, 0, 170, [[0, 'rgba(255,190,90,.25)'], [1, 'rgba(255,190,90,0)']]); g.fillRect(0, by - 140, W, 340);
    glassBox(W / 2 - 108, by - 40, 216, 28, 14, 0.5);
    Art.star(g, W / 2 - 90, by - 26, 8);
    Art.text(g, `Nivel ${lvl} · ${world}`, W / 2 + 10, by - 21, 12.5, '#fff', { font: 'body', weight: 900, maxW: 170 });
    const pr = btn('play', 70, by, 250, 76, () => { Snd.init(); Snd.play('click'); go('map', () => focusMap()); });
    const pulse = 1 + Math.sin(now * 3) * 0.02;
    g.save(); g.translate(W / 2, by + 38); g.scale(pulse, pulse); g.translate(-W / 2, -(by + 38));
    Art.button3d(g, 70, by, 250, 76, 'JUGAR', '#ffe58a', '#f08a1a', '#7a3a00', 36, pr);
    g.restore();
    // menú inferior
    bottomBar([
      ['shop', 'Tienda', (q, x, y, r) => Art.coin(q, x, y, r * 0.55), () => { modal = { type: 'shop', from: 'title' }; }],
      giftItem(),
      ['account-open', 'Cuenta', (q, x, y, r) => cloudIcon(x, y + 2, r * 0.62, cloudColor()), () => { modal = { type: 'account' }; }],
      ['settings', 'Ajustes', (q, x, y, r) => Art.gear(q, x, y, r * 0.62), () => { modal = { type: 'settings' }; }],
    ]);
  }

  /* ================== MAPA ================== */
  const MAP_GAP = 104;
  function nodePos(i) {
    const base = 260 + (LEVELS.length) * MAP_GAP;
    return [W / 2 + Math.sin(i * 1.05) * 112, base - i * MAP_GAP - (i === LEVELS.length ? 46 : 0)];
  }
  const mapContentH = () => 260 + (LEVELS.length) * MAP_GAP + 140;
  /* Altura (en contenido) de la frontera entre dos mundos: a medio camino entre sus niveles. */
  const worldEdgeY = (w) => (nodePos(WORLDS[w].from - 2)[1] + nodePos(WORLDS[w].from - 1)[1]) / 2;
  const worldAtY = (y) => { let w = 0; for (let i = 1; i < WORLDS.length; i++) if (y < worldEdgeY(i)) w = i; return w; };
  const lakeY = () => (nodePos(WORLDS[1].from + 8)[1] + nodePos(WORLDS[1].from + 9)[1]) / 2;
  const WORLD_LOOK = [
    { sky: ['#0e2a2a', '#143524', '#1c1238'], trees: ['#1f6b3a', '#2b8a4a', '#3fae5c'], panel: ['#2f8a45', '#15532a'], stroke: '#0b3317' },
    { sky: ['#0d2140', '#16406a', '#1b2f55'], trees: ['#2f6f8f', '#4f97b8', '#dff4ff'], panel: ['#2f86b8', '#174d78'], stroke: '#0a2a45' },
  ];
  function focusMap() {
    const cur = Math.min(save.unlocked, LEVELS.length) - 1;
    const [, y] = nodePos(cur);
    map.max = Math.max(0, mapContentH() - H);
    map.scroll = clamp(mapContentH() - H - (y - H * 0.55), 0, map.max);
    map.vel = 0;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let mapDecor = null;
  function buildDecor() {
    const rnd = seeded(31), list = [];
    const ch = mapContentH();
    for (let i = 0; i < 180; i++) {
      const x = rnd() * W, y = 120 + rnd() * (ch - 160);
      let near = false;
      for (let k = 0; k <= LEVELS.length; k++) { const [nx, ny] = nodePos(k); if (Math.hypot(nx - x, ny - y) < 58) near = true; }
      for (let w = 1; w < WORLDS.length; w++) if (Math.abs(y - worldEdgeY(w)) < 50) near = true;
      if (WORLDS.length > 1 && Math.abs(y - lakeY()) < 70) near = true;
      if (!near) list.push({ x, y, k: 0.55 + rnd() * 0.7, kind: rnd() < 0.12 ? 'shroom' : 'tree', w: worldAtY(y) });
    }
    list.sort((a, b) => a.y - b.y);
    return list;
  }
  function drawMap(dt) {
    if (!map.drag) { map.scroll = clamp(map.scroll + map.vel * dt, 0, map.max); map.vel *= Math.pow(0.04, dt); if (Math.abs(map.vel) < 5) map.vel = 0; }
    map.max = Math.max(0, mapContentH() - H);
    const off = mapContentH() - H - map.scroll; // desplazamiento de contenido
    const top = off - 80, bot = off + H + 80;
    // cielo de cada mundo, fundido en la frontera
    for (let w = 0; w < WORLDS.length; w++) {
      const y0 = w + 1 < WORLDS.length ? worldEdgeY(w + 1) - off : -H, y1 = w > 0 ? worldEdgeY(w) - off : H * 2;
      if (y1 < 0 || y0 > H) continue;
      const lk = WORLD_LOOK[w].sky;
      g.fillStyle = Art.LG(g, 0, 0, 0, H, [[0, lk[0]], [0.5, lk[1]], [1, lk[2]]]);
      g.fillRect(0, Math.max(0, y0 - 60), W, Math.min(H, y1 + 60) - Math.max(0, y0 - 60));
    }
    for (let w = 1; w < WORLDS.length; w++) {
      const ey = worldEdgeY(w) - off;
      if (ey < -120 || ey > H + 120) continue;
      const a = WORLD_LOOK[w].sky[1], b = WORLD_LOOK[w - 1].sky[1];
      g.fillStyle = Art.LG(g, 0, ey - 90, 0, ey + 90, [[0, a], [1, b]]); g.fillRect(0, ey - 90, W, 180);
    }
    g.save(); g.translate(0, -off);
    // lago helado del segundo mundo
    if (WORLDS.length > 1) {
      const ly = lakeY();
      if (ly > top - 120 && ly < bot + 120) {
        g.fillStyle = Art.LG(g, 0, ly - 60, 0, ly + 60, [[0, '#bfe9ff'], [1, '#6fb6e0']]);
        g.beginPath(); g.ellipse(W * 0.5, ly, W * 0.62, 52, -0.08, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 3; g.stroke();
        g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 2; g.lineCap = 'round';
        [[-120, -18, 60], [40, 10, 90], [-40, 26, 50], [110, -24, 40]].forEach(([dx, dy, l]) => { g.beginPath(); g.moveTo(W / 2 + dx, ly + dy); g.lineTo(W / 2 + dx + l, ly + dy - l * 0.18); g.stroke(); });
      }
    }
    // río
    const ry = (nodePos(9)[1] + nodePos(10)[1]) / 2;
    if (ry > top - 100 && ry < bot + 100) {
      g.strokeStyle = Art.LG(g, 0, 0, W, 0, [[0, '#1d6f8a'], [1, '#2aa0b8']]); g.lineWidth = 34; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-20, ry); g.bezierCurveTo(120, ry - 40, 200, ry + 80, 420, ry + 30); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, ry - 10); g.bezierCurveTo(130, ry - 38, 200, ry + 72, 400, ry + 30); g.stroke();
    }
    if (!mapDecor) mapDecor = buildDecor();
    for (const d of mapDecor) {
      if (d.y < top || d.y > bot + 60) continue;
      if (d.kind === 'tree') Art.tree(g, d.x, d.y, d.k, WORLD_LOOK[d.w].trees);
      else Art.drawPiece(g, { t: d.w ? 2 : 0, sp: null }, d.x, d.y, 28 * d.k);
    }
    // camino
    g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => { g.beginPath(); for (let i = 0; i <= LEVELS.length; i++) g.lineTo(...nodePos(i)); };
    path(); g.strokeStyle = '#7a5a2e'; g.lineWidth = 26; g.stroke();
    path(); g.strokeStyle = '#c9a46a'; g.lineWidth = 18; g.stroke();
    path(); g.setLineDash([4, 14]); g.strokeStyle = '#e8cf98'; g.lineWidth = 5; g.stroke(); g.setLineDash([]);
    // niveles
    const cur = Math.min(save.unlocked, LEVELS.length);
    for (let i = 0; i <= LEVELS.length; i++) {
      const [cx, cy] = nodePos(i);
      if (cy < top - 40 || cy > bot + 40) continue;
      const last = i === LEVELS.length;
      const id = i + 1, done = !last && !!save.stars[id], current = !last && id === cur && !save.stars[id], open = !last && id <= cur;
      const r = last ? 30 : 25;
      const pr = open && btn('lvl' + id, cx - 32, cy - 32 - off, 64, 64, () => { if (map.moved) return; Snd.play('click'); modal = { type: 'start', id }; });
      const dy = pr ? 2 : 0;
      g.beginPath(); g.arc(cx, cy + 4, r, 0, TAU); g.fillStyle = 'rgba(0,0,0,.4)'; g.fill();
      const DL = !last && LEVELS[i].diff ? DIFF[LEVELS[i].diff] : null;
      g.beginPath(); g.arc(cx, cy + dy, r, 0, TAU); g.fillStyle = DL ? Art.LG(g, 0, cy - r, 0, cy + r, [[0, DL.c[0]], [0.5, DL.c[1]], [1, DL.c[2]]]) : Art.LG(g, 0, cy - r, 0, cy + r, [[0, '#ffe9a3'], [0.5, '#d6952c'], [1, '#8a5413']]); g.fill();
      g.lineWidth = 2; g.strokeStyle = DL ? DL.c[2] : '#3d2205'; g.stroke();
      g.beginPath(); g.arc(cx, cy + dy, r - 6, 0, TAU);
      g.fillStyle = done ? Art.LG(g, 0, cy - r, 0, cy + r, [[0, '#b8ff8a'], [1, '#1f9a3a']]) : current || (open && !done) ? Art.LG(g, 0, cy - r, 0, cy + r, [[0, '#ffc4ec'], [1, '#d01a86']]) : Art.LG(g, 0, cy - r, 0, cy + r, [[0, '#7a7090'], [1, '#3c3450']]);
      g.fill();
      if (current) { g.save(); g.strokeStyle = `rgba(255,180,230,${0.6 + Math.sin(now * 4) * 0.3})`; g.lineWidth = 4; g.shadowColor = '#ff7ad9'; g.shadowBlur = 20; g.beginPath(); g.arc(cx, cy, r + 7 + Math.sin(now * 4) * 2, 0, TAU); g.stroke(); g.restore(); }
      if (last) { Art.castle(g, cx, cy + 8, 30); }
      else if (!open) Art.lock(g, cx, cy, 22);
      else Art.text(g, String(id), cx, cy + dy + 8, 22, '#fff', { stroke: done ? '#0f5a22' : '#6a0a48', sw: 4 });
      if (done) { const n = save.stars[id]; [-1, 0, 1].forEach((d, k) => Art.star(g, cx + d * 15, cy - 31 - (d === 0 ? 5 : 0), 8, k < n)); }
      if (DL) {
        g.font = `900 11px ${Art.FONT_B}`;
        const tw = g.measureText(DL.name).width + 30, ty = cy + r + 6;
        Art.rr(g, cx - tw / 2, ty, tw, 19, 9.5); g.fillStyle = Art.LG(g, 0, ty, 0, ty + 19, [[0, DL.c[1]], [1, DL.c[2]]]); g.fill();
        g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.55)'; g.stroke();
        skull(cx - tw / 2 + 11, ty + 9.5, 5, LEVELS[i].diff);
        Art.text(g, DL.name, cx + 6, ty + 13.5, 11, '#fff', { font: 'body', weight: 900 });
      }
      if (last) {
        Art.rr(g, cx - 56, cy - 66, 112, 24, 12); g.fillStyle = 'rgba(15,6,30,.85)'; g.fill();
        Art.text(g, 'Muy pronto', cx, cy - 49, 13, '#ffd66b', { font: 'body' });
      }
    }
    // carteles de cada mundo
    for (let w = 1; w < WORLDS.length; w++) {
      const ey = worldEdgeY(w);
      if (ey < top - 60 || ey > bot + 60) continue;
      const open = save.unlocked >= WORLDS[w].from;
      const lk = WORLD_LOOK[w];
      Art.panel(g, W / 2 - 112, ey - 24, 224, 48, 16, lk.panel[0], lk.panel[1]);
      Art.text(g, `Mundo ${w + 1} · ${WORLDS[w].name}`, W / 2 + (open ? 0 : 12), ey + 8, 18, '#fff', { stroke: lk.stroke, sw: 4, maxW: open ? 196 : 170 });
      if (!open) Art.lock(g, W / 2 - 88, ey, 18);
    }
    // bruja sobre el nivel actual
    const [ax, ay] = nodePos(cur - 1);
    Art.witch(g, ax + (ax > W / 2 ? -50 : 50), ay - 38 + Math.sin(now * 3) * 3, 19);
    g.restore();
    // nieve sobre el segundo mundo
    if (WORLDS.length > 1) {
      const edge = worldEdgeY(1) - off;
      if (edge > 0) {
        g.save(); g.beginPath(); g.rect(0, 0, W, Math.min(H, edge)); g.clip(); g.fillStyle = 'rgba(255,255,255,.75)';
        for (let i = 0; i < 46; i++) {
          const sp = 18 + (i % 5) * 7, y = ((i * 137.3 + now * sp) % (H + 20)) - 10;
          const x = (i * 83.7 + Math.sin(now * 0.8 + i) * 14 + W) % W;
          g.beginPath(); g.arc(x, y, 1 + (i % 3) * 0.7, 0, TAU); g.fill();
        }
        g.restore();
      }
    }
    // cabecera
    g.fillStyle = Art.LG(g, 0, 0, 0, 120, [[0, 'rgba(10,20,15,.96)'], [1, 'rgba(10,20,15,0)']]); g.fillRect(0, 0, W, 120);
    glassBox(12, 14, 110, 44, 22, 0.55);
    Art.star(g, 36, 36, 13);
    Art.text(g, String(totalStars()), 82, 42, 17, '#fff', { font: 'body', weight: 900, maxW: 56 });
    coinChip(14);
    livesChip(14);
    const wv = worldAtY(off + H * 0.55), wl = WORLD_LOOK[wv];
    Art.panel(g, 76, 66, W - 152, 44, 18, wl.panel[0], wl.panel[1]);
    Art.text(g, `Mundo ${wv + 1}`, W / 2, 82, 10.5, 'rgba(255,255,255,.75)', { font: 'body', weight: 900 });
    Art.text(g, WORLDS[wv].name, W / 2, 102, 20, '#fff', { stroke: wl.stroke, sw: 5, maxW: W - 180 });
    // barra inferior
    g.fillStyle = Art.LG(g, 0, H - 120, 0, H, [[0, 'rgba(18,8,36,0)'], [0.5, 'rgba(18,8,36,.75)'], [1, 'rgba(18,8,36,.95)']]); g.fillRect(0, H - 120, W, 120);
    bottomBar([
      ['home', 'Inicio', (q, x, y, r) => Art.home(q, x, y, r * 0.62), () => go('title')],
      ['shop', 'Tienda', (q, x, y, r) => Art.coin(q, x, y, r * 0.55), () => { modal = { type: 'shop', from: 'map' }; }],
      giftItem(),
      ['settings', 'Ajustes', (q, x, y, r) => Art.gear(q, x, y, r * 0.62), () => { modal = { type: 'settings' }; }],
    ]);
    if (!giftOffered && !modal && !fade.then && fade.a < 0.05) {
      giftOffered = true;
      const d = giftDay();
      if (d) { modal = { type: 'gift', day: d, claimed: false }; Snd.play('gift'); }
    }
  }


  /* ================== VENTANAS ================== */
  function dim(a = 0.6) { g.fillStyle = `rgba(8,2,20,${a})`; g.fillRect(0, 0, W, H); }
  /* ---------- regalo diario ---------- */
  const DAILY = [20, 30, 40, 50, 60, 80, 100];
  const dayNum = (d) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  let giftOffered = false;
  function giftDay() {
    const today = dayNum(new Date());
    if (save.giftDay === today) return 0;
    return save.giftDay === today - 1 ? (save.giftStreak || 0) % 7 + 1 : 1;
  }
  function claimGift(day) {
    save.giftDay = dayNum(new Date()); save.giftStreak = day;
    save.coins += DAILY[day - 1];
    if (day === 7) BOOSTERS.forEach((bo) => { save.boosters[bo.k]++; });
    persist();
  }
  function modalGift(m) {
    const h = 400, y = (H - h) / 2;
    modalFrame(y, h, 'Regalo diario', 'gold', null, 24);
    Art.text(g, m.claimed ? '¡Vuelve mañana a por más!' : 'Entra cada día para mejorar tu regalo.', W / 2, y + 60, 14, '#e6d8ff', { font: 'body', weight: 700, maxW: W - 90 });
    const bw = 62, gap = 8, rowX = (n) => W / 2 - (n * bw + (n - 1) * gap) / 2;
    DAILY.forEach((c, i) => {
      const d = i + 1, row = i < 4 ? 0 : 1, n = row ? 3 : 4, col = row ? i - 4 : i;
      const bx = rowX(n) + col * (bw + gap), by = y + 84 + row * 96, w2 = d === 7 ? bw : bw;
      const isToday = d === m.day, past = d < m.day || (m.claimed && isToday);
      Art.rr(g, bx, by, w2, 84, 14);
      g.fillStyle = isToday ? Art.LG(g, 0, by, 0, by + 84, [[0, '#ff9fd8'], [1, '#b0157a']]) : past ? 'rgba(60,170,90,.35)' : 'rgba(0,0,0,.3)';
      g.fill();
      if (isToday) { g.save(); g.lineWidth = 3; g.strokeStyle = '#ffe28a'; g.shadowColor = '#ffd34a'; g.shadowBlur = 12 + Math.sin(now * 5) * 6; g.stroke(); g.restore(); }
      Art.text(g, `Día ${d}`, bx + w2 / 2, by + 20, 13, '#fff', { font: 'body', weight: 900 });
      if (d === 7) Art.gift(g, bx + w2 / 2, by + 44, 15); else Art.coin(g, bx + w2 / 2, by + 44, 12);
      Art.text(g, String(c), bx + w2 / 2, by + 75, 15, '#ffe28a', { font: 'body' });
      if (past) Art.check(g, bx + w2 - 12, by + 12, 10);
    });
    Art.text(g, 'El día 7 incluye además una ayuda de cada tipo.', W / 2, y + 296, 12.5, '#bfaee0', { font: 'body', weight: 700, maxW: W - 90 });
    if (m.claimed) bigBtn('claim', W / 2 - 100, y + h - 82, 200, 56, 'Continuar', ['#ffd65a', '#e08a12', '#7a4a00'], () => { modal = null; });
    else bigBtn('claim', W / 2 - 100, y + h - 82, 200, 56, 'Recoger', ['#9bff5a', '#2cb33c', '#13631f'], () => {
      claimGift(m.day); m.claimed = true; Snd.play('gift'); Snd.play('coin');
      burst(W / 2, y + 160, '#ffd34a', 26, 220);
    });
  }
  function closeBtn(x, y, onTap) {
    const pr = btn('close', x - 24, y - 24, 48, 48, () => { Snd.play('click'); onTap(); });
    Art.roundBtn(g, x, y, 18, (q, cx, cy, r) => Art.closeIcon(q, cx, cy, r * 0.7), null, pr);
  }
  const RIB = {
    pink: ['#ff9fd8', '#b0127a', '#5a0838'], green: ['#9bff5a', '#2cb33c', '#13631f'], red: ['#ff9fb0', '#c4123c', '#5a0820'],
    gold: ['#ffe28a', '#e39a1c', '#7a4a00'], purple: ['#b79bff', '#5a32c8', '#24105e'], blue: ['#9fe4ff', '#2a8ad8', '#0a3a6e'],
  };
  /* Marco común de todas las ventanas: panel, cinta con el título centrada y botón de cerrar en la esquina. */
  function modalFrame(y, h, title, rib, onClose, px = 30) {
    const [c1, c2, ink] = RIB[rib];
    Art.panel(g, px, y, W - 2 * px, h, 24);
    g.font = `26px ${Art.FONT_T}`;
    const tw = Math.min(W - 2 * px - 120, Math.max(160, g.measureText(title).width + 56)), x = W / 2 - tw / 2, ry = y - 26, rh = 50;
    g.fillStyle = ink;
    [-1, 1].forEach((sd) => {
      const ex = sd < 0 ? x - 20 : x + tw + 20, ix = sd < 0 ? x + 10 : x + tw - 10;
      g.beginPath(); g.moveTo(ix, ry + 12); g.lineTo(ex, ry + 12); g.lineTo(ex + (sd < 0 ? 11 : -11), ry + rh / 2 + 12); g.lineTo(ex, ry + rh + 12); g.lineTo(ix, ry + rh + 12); g.closePath(); g.fill();
    });
    Art.rr(g, x, ry, tw, rh, 16); g.fillStyle = Art.LG(g, 0, ry, 0, ry + rh, [[0, c1], [1, c2]]); g.fill();
    g.lineWidth = 3; g.strokeStyle = '#ffe9a3'; g.stroke();
    Art.rr(g, x + 8, ry + 5, tw - 16, rh * 0.36, 10); g.fillStyle = 'rgba(255,255,255,.26)'; g.fill();
    Art.text(g, title, W / 2, ry + rh / 2 + 9.5, 26, '#fff', { stroke: ink, sw: 5, maxW: tw - 28 });
    if (onClose) closeBtn(W - px - 8, y + 8, onClose);
  }
  function bigBtn(id, x, y, w, h, label, colors, onTap, size = 24, disabled = false) {
    const pr = btn(id, x, y, w, h + 6, () => { if (disabled) { Snd.play('nope'); return; } Snd.play('click'); onTap(); });
    Art.button3d(g, x, y, w, h, label, colors[0], colors[1], colors[2], size, pr && !disabled, disabled);
  }
  const GREEN = ['#9bff5a', '#2cb33c', '#13631f'], PINK = ['#ff9fd8', '#d01a86', '#6a0a48'], PURPLE = ['#a98bff', '#5a32c8', '#2a1470'], GOLD = ['#ffe28a', '#e39a1c', '#7a4a00'];
  function goalText(gl) {
    if (gl.k === 'collect') return `Recoge ${gl.n} ${Art.NAMES[gl.t]}`;
    if (gl.k === 'web') return `Rompe ${gl.n} telarañas`;
    if (gl.k === 'stone') return `Rompe ${gl.n} piedras`;
    if (gl.k === 'ice') return `Derrite ${gl.n} placas de hielo`;
    if (gl.k === 'cat') return gl.n === 1 ? 'Espanta al gato' : `Espanta ${gl.n} gatos`;
    return `Consigue ${gl.n.toLocaleString('es-ES')} puntos`;
  }
  function drawModal() {
    if (!modal) return;
    const m = modal;
    const appear = Math.min(1, (now - (m._t || (m._t = now))) * 5);
    const e = 1 - Math.pow(1 - appear, 3);
    dim(0.62 * e);
    g.save(); g.translate(W / 2, H / 2); g.scale(0.85 + 0.15 * e, 0.85 + 0.15 * e); g.translate(-W / 2, -H / 2); g.globalAlpha = e;
    if (m.type === 'start') modalStart(m);
    else if (m.type === 'pause') modalPause();
    else if (m.type === 'win') modalWin(m);
    else if (m.type === 'lose') modalLose();
    else if (m.type === 'shop') modalShop(m);
    else if (m.type === 'settings') modalSettings(m);
    else if (m.type === 'gift') modalGift(m);
    else if (m.type === 'account') modalAccount(m);
    else if (m.type === 'guide') modalGuide(m);
    else if (m.type === 'lives') modalLives(m);
    g.restore();
  }
  /* Vidas (arriba, en el centro del mapa y de la portada): corazón con el número y el tiempo
   * que falta para la siguiente. Al tocarlo se abre la ventana de vidas. */
  function livesChip(y) {
    tickLives();
    const w = 110, x = W / 2 - w / 2 - 4, h = 44;
    const pr = btn('lives', x, y, w, h, () => { Snd.init(); Snd.play('click'); modal = { type: 'lives' }; });
    glassBox(x, y, w, h, 22, 0.55);
    const cy = y + h / 2 + (pr ? 1 : 0), beat = save.lives > 0 ? 1 + Math.max(0, Math.sin(now * 5)) * 0.06 : 1;
    Art.heart(g, x + 24, cy + 1, 15 * beat);
    Art.text(g, String(save.lives), x + 24, cy + 6, 15, '#fff', { stroke: '#5c0018', sw: 3.5 });
    const full = save.lives >= MAX_LIVES;
    Art.text(g, full ? 'Llenas' : clock(nextLifeMs()), x + 46, cy + 5.5, full ? 15 : 16, full ? '#ffd0dc' : '#fff', { al: 'left', font: 'body', weight: 900 });
  }
  /* Etiqueta pequeña de vidas para la ventana de inicio de nivel. */
  function livesTag(x, y) {
    tickLives();
    Art.rr(g, x - 30, y - 15, 60, 30, 15); g.fillStyle = 'rgba(0,0,0,.32)'; g.fill();
    Art.heart(g, x - 12, y + 1, 10);
    Art.text(g, String(save.lives), x + 12, y + 6, 16, save.lives ? '#fff' : '#ff9fb0', { font: 'body', weight: 900 });
  }
  function modalLives(m) {
    tickLives();
    const full = save.lives >= MAX_LIVES, h = 400, y = (H - h) / 2;
    modalFrame(y, h, full ? 'Vidas' : save.lives ? 'Vidas' : '¡Sin vidas!', 'red', () => { modal = null; });
    // fila de cinco corazones
    for (let i = 0; i < MAX_LIVES; i++) {
      const hx = W / 2 + (i - 2) * 50, hy = y + 92, on = i < save.lives;
      if (on) Art.heart(g, hx, hy, 19);
      else {
        const r = 19; g.beginPath(); g.moveTo(hx, hy + r * 0.8); g.bezierCurveTo(hx - r * 1.3, hy - r * 0.1, hx - r * 0.6, hy - r * 1.1, hx, hy - r * 0.35);
        g.bezierCurveTo(hx + r * 0.6, hy - r * 1.1, hx + r * 1.3, hy - r * 0.1, hx, hy + r * 0.8);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,170,190,.45)'; g.stroke();
      }
    }
    Art.text(g, `${save.lives} de ${MAX_LIVES}`, W / 2, y + 148, 26, '#fff', { stroke: '#5c0018', sw: 5 });
    Art.rr(g, 54, y + 168, W - 108, 64, 16); g.fillStyle = 'rgba(0,0,0,.28)'; g.fill();
    if (full) {
      Art.text(g, '¡Tienes todas tus vidas!', W / 2, y + 196, 17, '#c6ff7a', { font: 'body', weight: 900 });
      Art.text(g, 'Pierdes una cada vez que no superas un nivel.', W / 2, y + 218, 12.5, '#d9c8f5', { font: 'body', weight: 700, maxW: W - 130 });
    } else {
      Art.text(g, 'Próxima vida en', W / 2, y + 192, 14, '#d9c8f5', { font: 'body', weight: 800 });
      Art.text(g, clock(nextLifeMs()), W / 2, y + 222, 26, '#ffe28a', { stroke: '#5a3a00', sw: 4 });
    }
    if (full) {
      bigBtn('lives-ok', W / 2 - 110, y + h - 104, 220, 56, 'Entendido', GREEN, () => { modal = null; }, 22);
    } else {
      const can = save.coins >= REFILL_PRICE;
      bigBtn('refill', W / 2 - 125, y + 252, 250, 56, 'Rellenar vidas', GOLD, () => { refillLives(); if (m.id && save.lives > 0) modal = { type: 'start', id: m.id }; }, 22, !can);
      Art.coin(g, W / 2 - 22, y + 328, 9); Art.text(g, String(REFILL_PRICE), W / 2 + 10, y + 334, 15, can ? '#ffe28a' : '#ff9fb0', { font: 'body' });
      Art.text(g, `Se recupera 1 vida cada ${LIFE_MS / 60000} minutos`, W / 2, y + h - 28, 13, '#bfaee0', { font: 'body', weight: 700 });
    }
  }
  function modalStart(m) {
    const L = LEVELS[m.id - 1];
    // Los niveles con explicación la muestran; los demás, un consejo de estrategia para ese nivel.
    const intro = L.intro || { title: 'Consejo', text: levelTip(L), tip: true };
    const lines = Art.wrap(g, intro.text, 270, 15);
    const h = 138 + L.goals.length * 40 + 24 + 24 + 40 + lines.length * 21 + 96 + 30;
    const y = (H - h) / 2;
    modalFrame(y, h, 'Nivel ' + L.id, 'pink', () => { modal = null; });
    const best = save.stars[L.id] || 0;
    [-1, 0, 1].forEach((d, k) => Art.star(g, W / 2 + d * 40, y + 62 - (d === 0 ? 8 : 0), d === 0 ? 20 : 16, k < best));
    Art.text(g, 'Objetivos', W / 2, y + 108, 18, '#ffd66b', { stroke: '#2a0f4a', sw: 4 });
    L.goals.forEach((gl, i) => {
      const gy = y + 138 + i * 40;
      goalIcon(g, gl, 74, gy, 32);
      Art.text(g, goalText(gl), 100, gy + 6, 16, '#fff', { al: 'left', font: 'body', maxW: 220 });
    });
    let yy = y + 138 + L.goals.length * 40;
    if (L.diff) {
      const D = DIFF[L.diff], label = `${D.name} · ${L.moves} movimientos`;
      g.font = `900 14px ${Art.FONT_B}`;
      const w = g.measureText(label).width + 44;
      Art.rr(g, W / 2 - w / 2, yy - 13, w, 26, 13); g.fillStyle = Art.LG(g, 0, yy - 13, 0, yy + 13, [[0, D.c[0]], [1, D.c[1]]]); g.fill();
      g.lineWidth = 2; g.strokeStyle = D.c[2]; g.stroke();
      skull(W / 2 - w / 2 + 16, yy, 7, L.diff);
      Art.text(g, label, W / 2 + 8, yy + 5, 14, '#fff', { font: 'body', weight: 900, stroke: D.c[2], sw: 3 });
    } else Art.text(g, `${L.moves} movimientos`, W / 2, yy + 6, 15, '#d9c8f5', { font: 'body', weight: 800 });
    {
      yy += 24;
      Art.rr(g, 48, yy, W - 96, 30 + lines.length * 21, 14); g.fillStyle = 'rgba(0,0,0,.28)'; g.fill();
      Art.text(g, intro.title, W / 2, yy + 22, 17, intro.tip ? '#ffe28a' : '#c6ff7a', { stroke: intro.tip ? '#5a3a00' : '#123a12', sw: 4 });
      lines.forEach((ln, i) => Art.text(g, ln, W / 2, yy + 44 + i * 21, 15, '#f2eaff', { font: 'body', weight: 700 }));
    }
    bigBtn('start', W / 2 - 110, y + h - 104, 220, 58, save.lives > 0 ? '¡A cocinar!' : 'Sin vidas', save.lives > 0 ? GREEN : PINK, () => { playLevel(L.id); });
    livesTag(W - 66, y + 66);
    guideLink(y + h - 22, m);
  }
  function modalPause() {
    const h = game && game.made > 0 ? 404 : 384, y = (H - h) / 2, m = modal;
    modalFrame(y, h, 'Pausa', 'purple', () => { modal = null; }, 40);
    bigBtn('resume', W / 2 - 110, y + 54, 220, 54, 'Continuar', GREEN, () => { modal = null; }, 22);
    const costs = game && game.made > 0;
    bigBtn('restart', W / 2 - 110, y + 122, 220, 54, 'Reiniciar', PURPLE, () => { if (!game) return; const id = game.L.id; if (costs) spendLife(); playLevel(id); }, 22);
    bigBtn('tomap', W / 2 - 110, y + 190, 220, 54, 'Salir al mapa', PINK, () => { if (costs) spendLife(); go('map', () => { game = null; focusMap(); }); }, 22);
    if (costs) { g.font = `800 13px ${Art.FONT_B}`; const tw = g.measureText('Reiniciar o salir te cuesta 1 vida').width; Art.heart(g, W / 2 - (tw + 20) / 2 + 6, y + 267, 7); Art.text(g, 'Reiniciar o salir te cuesta 1 vida', W / 2 + 10, y + 271, 13, '#ffb3c4', { font: 'body', weight: 800 }); }
    guideLink(y + (costs ? 304 : 284), m);
    soundToggles(y + h - 46);
  }
  function soundToggles(y) {
    const p1 = btn('sfx', W / 2 - 80, y - 24, 48, 48, () => { save.sound = !save.sound; Snd.setSfx(save.sound); persist(false); Snd.play('click'); });
    Art.roundBtn(g, W / 2 - 56, y, 22, (q, cx, cy, r) => Art.speaker(q, cx, cy, r * 0.8, save.sound), null, p1, !save.sound);
    const p2 = btn('music', W / 2 + 32, y - 24, 48, 48, () => { Snd.init(); save.music = !save.music; Snd.setMusic(save.music); persist(false); Snd.play('click'); });
    Art.roundBtn(g, W / 2 + 56, y, 22, (q, cx, cy, r) => Art.note(q, cx, cy, r * 0.8, save.music), null, p2, !save.music);
  }
  function modalWin(m) {
    const h = 420, y = (H - h) / 2;
    modalFrame(y, h, '¡Nivel superado!', 'green', null);
    [-1, 0, 1].forEach((d, k) => {
      const tk = now - m.t0 - 0.35 - k * 0.35;
      const on = k < m.stars && tk > 0;
      if (on && !m['s' + k]) { m['s' + k] = 1; Snd.play('star', k); burst(W / 2 + d * 70, y + 92, '#ffd34a', 14, 170); }
      const sc = on ? 1 + Math.max(0, 0.4 - tk) * 1.5 : 1;
      Art.star(g, W / 2 + d * 70, y + 92 - (d === 0 ? 16 : 0), (d === 0 ? 38 : 30) * sc, on);
    });
    Art.text(g, 'Puntos', W / 2, y + 170, 16, '#d9c8f5', { font: 'body' });
    const shown = Math.round(m.score * Math.min(1, (now - m.t0) / 1.2));
    Art.text(g, shown.toLocaleString('es-ES'), W / 2, y + 210, 38, '#fff', { stroke: '#2a0f4a', sw: 6 });
    Art.text(g, 'Mejor: ' + m.best.toLocaleString('es-ES'), W / 2, y + 236, 14, '#bfaee0', { font: 'body', weight: 700 });
    Art.rr(g, W / 2 - 70, y + 254, 140, 36, 18); g.fillStyle = 'rgba(0,0,0,.3)'; g.fill();
    Art.coin(g, W / 2 - 40, y + 272, 11); Art.text(g, '+' + m.coins, W / 2 + 10, y + 279, 20, '#ffe28a', { font: 'body' });
    const next = game.L.id < LEVELS.length;
    bigBtn('next', W / 2 - 110, y + h - 106, 220, 56, next ? 'Siguiente' : 'Volver al mapa', GREEN, () => {
      if (!game) return;
      if (next) { const id = game.L.id + 1; go('map', () => { game = null; focusMap(); modal = { type: 'start', id }; }); }
      else go('map', () => { game = null; focusMap(); });
    }, 24);
    const pr = btn('replay', W / 2 - 60, y + h - 42, 120, 34, () => { if (!game) return; Snd.play('click'); playLevel(game.L.id); });
    Art.text(g, 'Jugar otra vez', W / 2, y + h - 20 + (pr ? 1 : 0), 15, '#d9c8f5', { font: 'body', weight: 800 });
  }
  function modalLose() {
    const tr = game.tr;
    const left = tr.goals.filter((gl) => tr.left(gl) > 0);
    const tipLines = Art.wrap(g, levelTip(game.L), W - 116, 13).slice(0, 4);
    const h = 318 + left.length * 40 + 34 + tipLines.length * 17, y = (H - h) / 2;
    modalFrame(y, h, '¡Sin movimientos!', 'red', null);
    Art.text(g, 'Objetivos pendientes', W / 2, y + 62, 17, '#ffd66b', { font: 'body' });
    left.forEach((gl, i) => {
      const gy = y + 96 + i * 40;
      goalIcon(g, gl, 84, gy, 32);
      const txt = gl.k === 'score' ? `Faltan ${tr.left(gl).toLocaleString('es-ES')} puntos` : `Faltan ${tr.left(gl)}`;
      Art.text(g, txt, 112, gy + 6, 17, '#fff', { al: 'left', font: 'body' });
    });
    const by = y + 96 + left.length * 40;
    const can = save.coins >= 100 && !game.extraBought;
    bigBtn('extra', W / 2 - 125, by, 250, 56, game.extraBought ? 'Ya usado' : '+5 movimientos', GOLD, buyMoves, 22, !can);
    if (!game.extraBought) { Art.coin(g, W / 2 - 18, by + 74, 9); Art.text(g, '100', W / 2 + 12, by + 80, 15, save.coins >= 100 ? '#ffe28a' : '#ff9fb0', { font: 'body' }); }
    const ty = by + 96;
    Art.rr(g, 50, ty, W - 100, 26 + tipLines.length * 17, 14); g.fillStyle = 'rgba(0,0,0,.28)'; g.fill();
    Art.text(g, 'Consejo para la próxima', W / 2, ty + 18, 13.5, '#ffe28a', { font: 'body', weight: 900 });
    tipLines.forEach((ln, i) => Art.text(g, ln, W / 2, ty + 36 + i * 17, 13, '#f2eaff', { font: 'body', weight: 700 }));
    bigBtn('retry', W / 2 - 150, y + h - 84, 144, 54, 'Reintentar', GREEN, () => { if (!game) return; const id = game.L.id; spendLife(); playLevel(id); }, 21);
    bigBtn('quit', W / 2 + 6, y + h - 84, 144, 54, 'Mapa', PINK, () => { spendLife(); go('map', () => { game = null; focusMap(); }); }, 21);
    { g.font = `800 12.5px ${Art.FONT_B}`; const tw = g.measureText('Perder el nivel cuesta 1 vida').width;
      Art.heart(g, W / 2 - (tw + 20) / 2 + 6, y + h - 13, 6.5);
      Art.text(g, 'Perder el nivel cuesta 1 vida', W / 2 + 10, y + h - 9, 12.5, '#ffb3c4', { font: 'body', weight: 800 }); }
  }
  function modalShop(m) {
    const h = 470, y = (H - h) / 2;
    modalFrame(y, h, 'Tienda', 'gold', () => { modal = null; }, 24);
    Art.coin(g, W / 2 - 34, y + 54, 11); Art.text(g, save.coins.toLocaleString('es-ES'), W / 2 - 18, y + 61, 20, '#ffe28a', { al: 'left', font: 'body' });
    BOOSTERS.forEach((bo, i) => {
      const ry = y + 86 + i * 112;
      Art.rr(g, 40, ry, W - 80, 100, 18); g.fillStyle = m.focus === bo.k ? 'rgba(255,159,216,.16)' : 'rgba(0,0,0,.26)'; g.fill();
      if (m.focus === bo.k) { g.lineWidth = 2; g.strokeStyle = '#ff9fd8'; g.stroke(); }
      Art.roundBtn(g, 84, ry + 50, 30, (q, cx, cy, r) => bo.icon(q, cx, cy, r * 0.9), save.boosters[bo.k], false);
      Art.text(g, bo.name, 128, ry + 38, 20, '#fff', { al: 'left', stroke: '#2a0f4a', sw: 4 });
      Art.wrap(g, bo.desc, 124, 13).slice(0, 2).forEach((ln, k) => Art.text(g, ln, 128, ry + 60 + k * 17, 13, '#d9c8f5', { al: 'left', font: 'body', weight: 700, maxW: 126 }));
      const can = save.coins >= bo.price;
      const pr = btn('buy-' + bo.k, 262, ry + 30, 88, 46, () => {
        if (!can) { Snd.play('nope'); return; }
        save.coins -= bo.price; save.boosters[bo.k]++; persist(); Snd.play('coin');
        burst(84 + 0, ry + 50, '#ffd34a', 10);
      });
      Art.rr(g, 262, ry + 34 + (pr ? 2 : 0), 88, 40, 20); g.fillStyle = can ? Art.LG(g, 0, ry + 34, 0, ry + 74, [[0, '#9bff5a'], [1, '#2cb33c']]) : 'rgba(120,110,140,.6)'; g.fill();
      g.lineWidth = 2; g.strokeStyle = can ? '#13631f' : 'rgba(0,0,0,.3)'; g.stroke();
      Art.coin(g, 282, ry + 54 + (pr ? 2 : 0), 9); Art.text(g, String(bo.price), 316, ry + 60 + (pr ? 2 : 0), 16, '#fff', { font: 'body' });
    });
    Art.text(g, 'Gana monedas superando niveles y consiguiendo estrellas.', W / 2, y + h - 24, 12.5, '#bfaee0', { font: 'body', weight: 700, maxW: W - 90 });
  }
  function modalSettings(m) {
    const h = m.confirm ? 286 : 452, y = (H - h) / 2;
    if (m.confirm) {
      modalFrame(y, h, '¿Borrar progreso?', 'red', null, 40);
      Art.wrap(g, 'Se perderán tus estrellas, monedas y niveles desbloqueados.', 250, 15).forEach((ln, i) => Art.text(g, ln, W / 2, y + 62 + i * 21, 15, '#d9c8f5', { font: 'body', weight: 700 }));
      bigBtn('yes', W / 2 - 110, y + 136, 220, 52, 'Sí, borrar', PINK, () => {
        save = JSON.parse(JSON.stringify(DEFAULT_SAVE)); save.sound = Snd.sfxOn; save.music = Snd.musicOn; save.ep = Date.now(); persist(); mapDecor = null;
        modal = null; if (screen === 'map') focusMap();
      }, 20);
      bigBtn('no', W / 2 - 110, y + 202, 220, 52, 'Cancelar', PURPLE, () => { m.confirm = false; }, 20);
      return;
    }
    modalFrame(y, h, 'Ajustes', 'purple', () => { modal = null; }, 40);
    const row = (yy, label, on, toggle, icon) => {
      Art.rr(g, 64, yy, W - 128, 56, 16); g.fillStyle = 'rgba(0,0,0,.26)'; g.fill();
      icon(g, 96, yy + 28, 15, on);
      Art.text(g, label, 122, yy + 34, 18, '#fff', { al: 'left', font: 'body' });
      const pr = btn('tg-' + label, W - 146, yy + 10, 74, 36, () => { toggle(); Snd.play('click'); });
      Art.rr(g, W - 140, yy + 14, 62, 30, 15); g.fillStyle = on ? '#2ecc71' : 'rgba(255,255,255,.2)'; g.fill();
      g.beginPath(); g.arc(on ? W - 93 : W - 125, yy + 29 + (pr ? 1 : 0), 12, 0, TAU); g.fillStyle = '#fff'; g.fill();
    };
    row(y + 52, 'Sonido', save.sound, () => { save.sound = !save.sound; Snd.setSfx(save.sound); persist(false); }, (q, x, yy, r, on) => Art.speaker(q, x, yy, r, on));
    row(y + 120, 'Música', save.music, () => { Snd.init(); save.music = !save.music; Snd.setMusic(save.music); persist(false); }, (q, x, yy, r, on) => Art.note(q, x, yy, r, on));
    {
      const yy = y + 188, pa = btn('account', 64, yy, W - 128, 56, () => { Snd.play('click'); modal = { type: 'account', back: 'settings' }; });
      Art.rr(g, 64, yy + (pa ? 1 : 0), W - 128, 56, 16); g.fillStyle = Art.LG(g, 0, yy, 0, yy + 56, [[0, '#7a52e0'], [1, '#4a2aa8']]); g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.25)'; g.stroke();
      cloudIcon(96, yy + 28 + (pa ? 1 : 0), 15, cloudColor());
      Art.text(g, 'Cuenta y progreso', 122, yy + 34 + (pa ? 1 : 0), 18, '#fff', { al: 'left', font: 'body' });
      Art.text(g, '›', W - 88, yy + 37 + (pa ? 1 : 0), 28, '#fff', { font: 'body' });
    }
    {
      const yy = y + 256, pg2 = btn('guide-row', 64, yy, W - 128, 56, () => { Snd.play('click'); modal = { type: 'guide', page: 0, back: { type: 'settings' } }; });
      Art.rr(g, 64, yy + (pg2 ? 1 : 0), W - 128, 56, 16); g.fillStyle = Art.LG(g, 0, yy, 0, yy + 56, [[0, '#e3a32a'], [1, '#9a5a10']]); g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.25)'; g.stroke();
      bookIcon(96, yy + 28 + (pg2 ? 1 : 0), 14);
      Art.text(g, 'Guía de estrategia', 122, yy + 34 + (pg2 ? 1 : 0), 18, '#fff', { al: 'left', font: 'body', maxW: W - 230 });
      Art.text(g, '›', W - 88, yy + 37 + (pg2 ? 1 : 0), 28, '#fff', { font: 'body' });
    }
    const pr = btn('reset', W / 2 - 90, y + 330, 180, 40, () => { Snd.play('click'); m.confirm = true; });
    Art.text(g, 'Borrar progreso', W / 2, y + 356 + (pr ? 1 : 0), 15, '#ff9fb0', { font: 'body', weight: 800 });
    drawLogo(g, W / 2, y + h - 46, 15);
    Art.text(g, 'versión 1.2', W / 2, y + h - 11, 11.5, '#8f7fb0', { font: 'body', weight: 800 });
  }

  /* ---------- dificultad y estrategia ---------- */
  const DIFF = [null,
    { name: 'Difícil', c: ['#ffb3a0', '#e0402a', '#6a1206'] },
    { name: 'Muy difícil', c: ['#e9c2ff', '#8a2ad0', '#33085e'] }];
  /* Icono de dificultad: una llama (difícil) o dos (muy difícil). */
  function skull(x, y, r, n) {
    const flame = (fx, k) => {
      g.beginPath(); g.moveTo(fx, y - r * 1.25 * k); g.quadraticCurveTo(fx + r * 0.95 * k, y - r * 0.1 * k, fx + r * 0.55 * k, y + r * 0.7 * k);
      g.quadraticCurveTo(fx, y + r * 1.05 * k, fx - r * 0.55 * k, y + r * 0.7 * k); g.quadraticCurveTo(fx - r * 0.95 * k, y - r * 0.1 * k, fx, y - r * 1.25 * k);
      g.fillStyle = '#ffe28a'; g.fill();
    };
    if (n >= 2) { flame(x - r * 0.45, 0.85); flame(x + r * 0.45, 0.85); } else flame(x, 1);
  }
  function bookIcon(x, y, r) {
    g.save(); g.translate(x, y);
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(0, -r * 0.55); g.quadraticCurveTo(-r * 0.5, -r * 0.85, -r, -r * 0.6); g.lineTo(-r, r * 0.7); g.quadraticCurveTo(-r * 0.5, r * 0.45, 0, r * 0.75); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, -r * 0.55); g.quadraticCurveTo(r * 0.5, -r * 0.85, r, -r * 0.6); g.lineTo(r, r * 0.7); g.quadraticCurveTo(r * 0.5, r * 0.45, 0, r * 0.75); g.closePath(); g.fillStyle = '#f3e6ff'; g.fill();
    g.strokeStyle = 'rgba(90,50,10,.5)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, -r * 0.5); g.lineTo(0, r * 0.7); g.stroke();
    g.restore();
  }
  /* Consejo de estrategia según los objetivos y el plano del nivel. */
  function levelTip(L) {
    const ks = L.goals.map((gl) => gl.k), lay = L.layout.join(''), low = L.layout.slice(5).join('');
    if (ks.includes('cat')) return 'El gato cambia de sitio cada dos jugadas. Ten preparada una combinación cerca y hazla cuando se ponga a su lado.';
    if (ks.includes('stone') && /[sk]/.test(low)) return 'Las piedras están abajo: juega en la parte baja del tablero. Una ficha rayada vertical las golpea todas a la vez.';
    if (ks.includes('stone')) return 'Las piedras necesitan dos golpes. Las fichas rayadas y los frascos las golpean al pasar.';
    if (lay.includes('I')) return 'El hielo grueso necesita dos golpes. Crea frascos y hazlos explotar encima del hielo.';
    if (ks.includes('ice')) return 'Una ficha rayada derrite una fila entera de hielo. Créalas cerca de las placas.';
    if (ks.includes('web')) return 'Las fichas atrapadas no se mueven, pero sí se combinan: trae fichas iguales a su lado.';
    if (ks.includes('score')) return 'Intercambia dos fichas especiales entre sí: dan muchos más puntos que las jugadas normales.';
    if (ks.filter((k) => k === 'collect').length >= 2) return 'Fíjate en el ingrediente que más te falta. Un orbe intercambiado con esa ficha las recoge todas.';
    return 'Juega en la parte de abajo: las fichas que caen hacen combinaciones gratis.';
  }
  function guideLink(y, from) {
    const p = btn('guide', W / 2 - 90, y - 22, 180, 34, () => { Snd.play('click'); modal = { type: 'guide', page: 0, back: from }; });
    bookIcon(W / 2 - 68, y - 5 + (p ? 1 : 0), 9);
    Art.text(g, 'Ver estrategias', W / 2 + 8, y + (p ? 1 : 0), 15, '#a8f0ff', { font: 'body', weight: 900 });
  }
  const GUIDE = [
    { title: 'Fichas especiales', rows: [
      [[{ t: 1, sp: 'h' }], '4 en línea', 'Ficha rayada: limpia toda su fila o su columna.'],
      [[{ t: 2, sp: 'b' }], 'Forma de L o de T', 'Frasco: explota y limpia las 8 casillas de alrededor.'],
      [[{ t: 0, sp: 'o' }], '5 en línea', 'Orbe: intercámbialo con una ficha y elimina todas las de ese tipo.'],
    ] },
    { title: 'Combinaciones', rows: [
      [[{ t: 1, sp: 'h' }, { t: 4, sp: 'v' }], 'Rayada + rayada', 'Una cruz: limpia una fila y una columna.'],
      [[{ t: 1, sp: 'h' }, { t: 2, sp: 'b' }], 'Rayada + frasco', 'Limpia tres filas y tres columnas.'],
      [[{ t: 2, sp: 'b' }, { t: 5, sp: 'b' }], 'Frasco + frasco', 'Una gran explosión de 5 × 5 casillas.'],
      [[{ t: 0, sp: 'o' }, { t: 4, sp: 'v' }], 'Orbe + especial', 'Todas las fichas de ese tipo se vuelven especiales.'],
      [[{ t: 0, sp: 'o' }, { t: 3, sp: 'o' }], 'Orbe + orbe', 'Limpia el tablero entero.'],
    ] },
    { title: 'Consejos', tips: [
      'Antes de mover, busca 4 o 5 en línea: una ficha especial vale más que tres jugadas pequeñas.',
      'Juega en la parte de abajo: las fichas que caen hacen combinaciones gratis.',
      'Guarda las fichas especiales y combínalas entre sí cuando más las necesites.',
      'Las ayudas (cuchara, fuego y escoba) no gastan movimientos.',
      'Los movimientos que te sobran se convierten en fichas especiales y dan puntos extra.',
      'En los niveles difíciles cada movimiento cuenta: piensa antes de mover.',
    ] },
  ];
  function modalGuide(m) {
    const h = 540, y = (H - h) / 2, P = GUIDE[m.page];
    const close = () => { modal = m.back || null; };
    modalFrame(y, h, 'Estrategia', 'gold', close, 24);
    // pestañas
    const tabW = (W - 88) / 3;
    GUIDE.forEach((pg, i) => {
      const x = 44 + i * tabW, on = i === m.page;
      const p = btn('guide-tab' + i, x, y + 40, tabW, 34, () => { Snd.play('click'); m.page = i; });
      Art.rr(g, x + 2, y + 42 + (p ? 1 : 0), tabW - 4, 30, 15); g.fillStyle = on ? Art.LG(g, 0, y + 42, 0, y + 72, [[0, '#ffe28a'], [1, '#e39a1c']]) : 'rgba(0,0,0,.3)'; g.fill();
      Art.text(g, pg.title, x + tabW / 2, y + 62 + (p ? 1 : 0), 12.5, on ? '#4a2a00' : '#d9c8f5', { font: 'body', weight: 900, maxW: tabW - 12 });
    });
    let yy = y + 90;
    if (P.rows) {
      const rh = P.rows.length > 3 ? 66 : 104;
      P.rows.forEach(([pcs, name, desc], i) => {
        const ry = yy + i * (rh + 6);
        Art.rr(g, 40, ry, W - 80, rh, 16); g.fillStyle = 'rgba(0,0,0,.26)'; g.fill();
        const s = rh > 80 ? 50 : 38, icx = pcs.length > 1 ? 86 : 82;
        if (pcs.length > 1) {
          Art.drawPiece(g, pcs[0], icx - 22, ry + rh / 2, s * 0.85);
          Art.text(g, '+', icx + 1, ry + rh / 2 + 6, 18, '#ffe28a', { font: 'body' });
          Art.drawPiece(g, pcs[1], icx + 24, ry + rh / 2, s * 0.85);
        } else Art.drawPiece(g, pcs[0], icx, ry + rh / 2, s);
        const tx = pcs.length > 1 ? 132 : 122, tw = W - 52 - tx;
        Art.text(g, name, tx, ry + (rh > 80 ? 36 : 26), rh > 80 ? 18 : 16, '#fff', { al: 'left', stroke: '#2a0f4a', sw: 4, maxW: tw });
        Art.wrap(g, desc, tw, 12.5).slice(0, 3).forEach((ln, k) => Art.text(g, ln, tx, ry + (rh > 80 ? 58 : 44) + k * 16, 12.5, '#d9c8f5', { al: 'left', font: 'body', weight: 700, maxW: tw }));
      });
    } else {
      P.tips.forEach((tip, i) => {
        const ls = Art.wrap(g, tip, W - 130, 13).slice(0, 3), ty = yy;
        g.beginPath(); g.arc(58, ty + 9, 10, 0, TAU); g.fillStyle = '#e39a1c'; g.fill();
        Art.text(g, String(i + 1), 58, ty + 14, 12, '#fff', { font: 'body', weight: 900 });
        ls.forEach((ln, k) => Art.text(g, ln, 78, ty + 14 + k * 17, 13, '#f2eaff', { al: 'left', font: 'body', weight: 700 }));
        yy += ls.length * 17 + 13;
      });
    }
    // navegación
    const last = m.page === GUIDE.length - 1;
    GUIDE.forEach((_, i) => { g.beginPath(); g.arc(W / 2 - 16 + i * 16, y + h - 92, 4.5, 0, TAU); g.fillStyle = i === m.page ? '#ffe28a' : 'rgba(255,255,255,.25)'; g.fill(); });
    bigBtn('guide-next', W / 2 - 100, y + h - 76, 200, 52, last ? 'Entendido' : 'Siguiente', last ? GREEN : GOLD, () => { if (last) close(); else m.page++; }, 21);
  }

  /* ---------- cuenta y progreso ---------- */
  function cloudColor() {
    const st = PR.Cuenta ? PR.Cuenta.cloud.state : 'off';
    return st === 'ok' || st === 'saving' ? '#7dff9a' : st === 'connecting' ? '#ffe28a' : st === 'offline' || st === 'readonly' ? '#ffb27a' : '#c9b8ff';
  }
  function cloudIcon(x, y, r, dot) {
    g.save();
    g.beginPath();
    g.arc(x - r * 0.45, y + r * 0.12, r * 0.48, Math.PI * 0.5, Math.PI * 1.5);
    g.arc(x - r * 0.05, y - r * 0.28, r * 0.6, Math.PI * 1.05, Math.PI * 1.85);
    g.arc(x + r * 0.5, y + r * 0.05, r * 0.55, Math.PI * 1.4, Math.PI * 0.5);
    g.closePath();
    g.fillStyle = '#fff'; g.fill();
    if (dot) { g.beginPath(); g.arc(x + r * 0.62, y + r * 0.55, r * 0.32, 0, TAU); g.fillStyle = dot; g.fill(); g.lineWidth = 2; g.strokeStyle = '#2a1545'; g.stroke(); }
    g.restore();
  }
  function ago(ms) {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 10) return 'ahora mismo';
    if (s < 60) return `hace ${s} s`;
    const m = Math.round(s / 60);
    return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
  }
  function cloudText() {
    const C = PR.Cuenta && PR.Cuenta.cloud;
    const st = C ? C.state : 'off';
    if (st === 'ok') return [C.name ? `Conectado como ${C.name}` : 'Conectado con tu cuenta', `Se guarda solo · última copia ${ago(C.lastSync)}`];
    if (st === 'saving') return [C.name ? `Conectado como ${C.name}` : 'Conectado con tu cuenta', 'Guardando…'];
    if (st === 'connecting') return ['Conectando con tu cuenta…', 'Un momento, por favor.'];
    if (st === 'offline') return ['Sin conexión ahora mismo', 'Se guardará en cuanto vuelva la conexión.'];
    if (st === 'readonly') return ['Solo lectura', 'Tu acceso a esta página no permite guardar.'];
    return ['No disponible en este dispositivo', 'Usa el código de transferencia de abajo.'];
  }
  function applyImport(d) {
    const keep = { sound: save.sound, music: save.music };
    save = fullSave(Object.assign({}, d, keep, { ep: Date.now() }));
    persist(); mapDecor = null;
    if (PR.Cuenta) PR.Cuenta.syncNow();
    toast('Progreso recuperado');
    modal = null; if (screen === 'map') focusMap();
  }
  function modalAccount(m) {
    const card = (yy, hh) => { Art.rr(g, 44, yy, W - 88, hh, 18); g.fillStyle = 'rgba(0,0,0,.26)'; g.fill(); };
    if (m.importing) {
      const d = m.importing, st = Object.values(d.stars).reduce((a, b) => a + b, 0);
      const h = 306, y = (H - h) / 2;
      modalFrame(y, h, '¿Usar este código?', 'green', null, 32);
      card(y + 50, 74);
      Art.text(g, `Nivel ${Math.min(d.unlocked, LEVELS.length)}  ·  ${st} estrellas  ·  ${d.coins} monedas`, W / 2, y + 84, 15, '#ffe28a', { font: 'body', weight: 900, maxW: W - 110 });
      Art.text(g, 'Sustituirá el progreso de este dispositivo.', W / 2, y + 108, 13, '#d9c8f5', { font: 'body', weight: 700, maxW: W - 110 });
      bigBtn('imp-yes', W / 2 - 110, y + 152, 220, 52, 'Sí, recuperar', GREEN, () => applyImport(d), 20);
      bigBtn('imp-no', W / 2 - 110, y + 220, 220, 52, 'Cancelar', PURPLE, () => { m.importing = null; }, 20);
      return;
    }
    const h = 526, y = (H - h) / 2;
    modalFrame(y, h, 'Cuenta', 'blue', () => { modal = m.back ? { type: m.back } : null; }, 24);
    // resumen
    Art.text(g, `Nivel ${save.unlocked}  ·  ${totalStars()} estrellas  ·  ${save.coins} monedas`, W / 2, y + 64, 14, '#ffe28a', { font: 'body', weight: 900, maxW: W - 90 });
    // nube
    let yy = y + 84;
    card(yy, 150);
    cloudIcon(80, yy + 36, 20, cloudColor());
    Art.text(g, 'Guardado en la nube', 110, yy + 32, 18, '#fff', { al: 'left', font: 'body', maxW: W - 170 });
    Art.text(g, 'Con tu cuenta de Claude', 110, yy + 52, 12.5, '#bfaee0', { al: 'left', font: 'body', weight: 700, maxW: W - 170 });
    const [l1, l2] = cloudText();
    Art.text(g, l1, W / 2, yy + 92, 15, '#fff', { font: 'body', weight: 800, maxW: W - 110 });
    Art.text(g, l2, W / 2, yy + 116, 13, '#d9c8f5', { font: 'body', weight: 700, maxW: W - 110 });
    if (cloudColor() !== '#c9b8ff') Art.text(g, 'Abre el juego con la misma cuenta en el teléfono nuevo.', W / 2, yy + 138, 11.5, '#9f8cc8', { font: 'body', weight: 700, maxW: W - 110 });
    // código
    yy = y + 250;
    card(yy, 196);
    Art.text(g, 'Código de transferencia', W / 2, yy + 32, 18, '#fff', { font: 'body', maxW: W - 110 });
    Art.wrap(g, 'Sirve en cualquier teléfono, sin cuenta. Guárdalo y pégalo en el nuevo.', W - 120, 13).forEach((ln, i) => Art.text(g, ln, W / 2, yy + 56 + i * 18, 13, '#d9c8f5', { font: 'body', weight: 700 }));
    bigBtn('code-show', 60, yy + 98, W - 120, 46, 'Ver mi código', GOLD, () => { if (PR.Cuenta) PR.Cuenta.showCode(PR.Cuenta.encode(save)); }, 19);
    const pi = btn('code-in', 60, yy + 152, W - 120, 36, () => { Snd.play('click'); if (PR.Cuenta) PR.Cuenta.askCode((d) => { if (modal === m) m.importing = d; }); });
    Art.text(g, 'Tengo un código', W / 2, yy + 176 + (pi ? 1 : 0), 15.5, '#a8f0ff', { font: 'body', weight: 900 });
    Art.text(g, 'Tu progreso también se guarda en este dispositivo.', W / 2, y + h - 24, 11.5, '#8f7fb0', { font: 'body', weight: 700, maxW: W - 80 });
  }
  let toastMsg = null;
  function toast(text) { toastMsg = { text, t0: now }; }
  function drawToast() {
    if (!toastMsg) return;
    const k = (now - toastMsg.t0) / 2.6;
    if (k >= 1) { toastMsg = null; return; }
    const a = Math.min(1, k * 8, (1 - k) * 6);
    g.save(); g.globalAlpha = a;
    g.font = "800 15px Nunito, sans-serif";
    const w = Math.min(W - 40, g.measureText(toastMsg.text).width + 64), x = W / 2 - w / 2, y = H - 110 + (1 - Math.min(1, k * 8)) * 16;
    Art.rr(g, x, y, w, 42, 21); g.fillStyle = 'rgba(20,8,44,.92)'; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(125,255,154,.6)'; g.stroke();
    cloudIcon(x + 24, y + 21, 10, '#7dff9a');
    Art.text(g, toastMsg.text, x + w / 2 + 12, y + 26, 15, '#fff', { font: 'body', weight: 800, maxW: w - 56 });
    g.restore();
  }

  /* ================== BUCLE ================== */
  function drawParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.life += dt;
      if (p.life >= p.max) { particles.splice(i, 1); continue; }
      p.vy += 300 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98;
      const a = 1 - p.life / p.max;
      g.save(); g.globalAlpha = a;
      if (p.kind === 'star') Art.sparkle(g, p.x, p.y, p.size * 1.6, p.color);
      else if (p.kind === 'shard') { g.translate(p.x, p.y); g.rotate(p.rot + p.life * 8); g.fillStyle = p.color; g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7); }
      else { g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size * a, 0, TAU); g.fill(); }
      g.restore();
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i]; f.life += dt;
      if (f.life >= f.max) { floaters.splice(i, 1); continue; }
      const k = f.life / f.max;
      g.save(); g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      Art.text(g, f.text, f.x, f.y - k * 34, f.size, f.color, { stroke: '#2a0f4a', sw: 4 });
      g.restore();
    }
    if (banner) {
      const k = (now - banner.t0) / banner.dur;
      if (k >= 1) banner = null;
      else {
        const sIn = Math.min(1, k * 6), a = k > 0.8 ? (1 - k) / 0.2 : 1;
        const sc = 0.6 + 0.4 * (1 - Math.pow(1 - sIn, 3)) + (sIn >= 1 ? Math.sin(now * 10) * 0.015 : 0);
        const cy = game ? game.lay.by + game.lay.bh * 0.42 : H / 2;
        g.save(); g.globalAlpha = a; g.translate(W / 2, cy); g.scale(sc, sc);
        Art.text(g, banner.text, 0, 0, 44, Art.LG(g, 0, -40, 0, 4, [[0, '#fff6a0'], [1, '#ff9a1a']]), { stroke: '#5a1a00', sw: 8, shadow: 'rgba(0,0,0,.45)', maxW: W - 40 });
        if (banner.sub) Art.text(g, banner.sub, 0, 32, 16, '#fff', { font: 'body', stroke: '#2a0f4a', sw: 4 });
        g.restore();
      }
    }
  }

  let last = performance.now();
  function frame(t) {
    // El siguiente fotograma se pide primero: un fallo al dibujar nunca debe congelar el juego.
    requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (t - last) / 1000));
    last = t; now += dt;
    for (let i = waits.length - 1; i >= 0; i--) if (now >= waits[i].t) { const w = waits.splice(i, 1)[0]; w.res(); }
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.globalAlpha = 1;
    btns = [];
    if (screen === 'title') drawTitle();
    else if (screen === 'map') drawMap(dt);
    else drawGame(dt);
    drawParticles(dt);
    drawModal();
    drawToast();
    if (fade.target !== fade.a) fade.a = fade.target > fade.a ? Math.min(1, fade.a + dt * 5) : Math.max(0, fade.a - dt * 4);
    // Fuera del «if» anterior: si el cambio de pantalla se pide con el fundido ya a 1, también se ejecuta.
    if (fade.a === 1 && fade.target === 1 && fade.then) { const f = fade.then; fade.then = null; f(); btns = []; pressed = null; }
    if (fade.a > 0) { g.fillStyle = `rgba(10,3,24,${fade.a})`; g.fillRect(0, 0, W, H); }
  }

  /* ---------- puntero ---------- */
  function toLocal(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height]; }
  function topBtn(px, py) {
    const layer = modal ? 'modal' : null;
    for (let i = btns.length - 1; i >= 0; i--) {
      const b = btns[i];
      if (layer && b.layer !== 'modal') continue;
      if (hit(b, px, py)) return b;
    }
    return null;
  }
  cv.addEventListener('pointerdown', (e) => {
    Snd.init();
    if (fade.then) return;
    const [px, py] = toLocal(e);
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
    const b = topBtn(px, py);
    pressed = b ? { id: b.id, b, screen, modal } : null;
    if (b && b.id === 'board') { pressed = null; boardDown(px, py); }
    if (screen === 'map' && !modal) { map.drag = { y: py, s: map.scroll, last: py, t: now }; map.moved = false; map.vel = 0; }
  });
  cv.addEventListener('pointermove', (e) => {
    const [px, py] = toLocal(e);
    if (screen === 'game' && game && game.drag) boardMove(px, py);
    if (map.drag) {
      const d = py - map.drag.y;
      if (Math.abs(d) > 8) { map.moved = true; if (pressed && pressed.b.layer === 'base' && pressed.id.startsWith('lvl')) pressed = null; }
      if (map.moved) {
        const nv = map.drag.s + d;
        const dtm = Math.max(0.001, now - map.drag.t);
        map.vel = (py - map.drag.last) / dtm; map.drag.last = py; map.drag.t = now;
        map.scroll = clamp(nv, 0, map.max);
      }
    }
    if (pressed && !hit(pressed.b, px, py)) pressed = null;
  });
  const up = (e) => {
    const [px, py] = toLocal(e);
    if (screen === 'game' && game) boardUp();
    if (map.drag) { map.drag = null; if (!map.moved) map.vel = 0; }
    if (pressed) {
      // El toque vale solo si la pantalla y la ventana no cambiaron mientras se mantenía pulsado;
      // se usa el botón del último fotograma para no ejecutar acciones de una pantalla que ya se cerró.
      const p = pressed; pressed = null;
      const b = p.screen === screen && p.modal === modal && !fade.then ? btns.find((x) => x.id === p.id) : null;
      if (b && b.onTap && hit(b, px, py)) b.onTap();
    }
    setTimeout(() => { map.moved = false; }, 0);
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', () => { pressed = null; map.drag = null; if (game) game.drag = null; });
  cv.addEventListener('wheel', (e) => { if (screen === 'map' && !modal) { map.scroll = clamp(map.scroll - e.deltaY, 0, map.max); map.vel = 0; e.preventDefault(); } }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && ['pause', 'shop', 'settings', 'start', 'account', 'guide', 'lives'].includes(modal.type) && !(PR.Cuenta && PR.Cuenta.open)) { modal = modal.type === 'guide' && modal.back ? modal.back : null; }
    else if (e.key === 'Escape' && screen === 'game' && game && !game.busy && !game.ended) { if (game.booster) game.booster = null; else modal = { type: 'pause' }; }
  });
  document.addEventListener('visibilitychange', () => {
    Snd.suspend(document.hidden);
    if (document.hidden && screen === 'game' && game && !game.busy && !game.ended && !modal) modal = { type: 'pause' };
  });
  window.addEventListener('resize', resize);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  /* Para las pruebas automáticas (no visible en la página). */
  window.__pociones = {
    get screen() { return screen; }, get modal() { return modal && modal.type; }, get game() { return game; }, get save() { return save; },
    get busy() { return !!(game && game.busy) || !!fade.then; },
    cellCenter: (r, c) => { const k = cv.getBoundingClientRect(); return [k.left + (cellX(c) * k.width) / W, k.top + (cellY(r) * k.height) / H]; },
    toPage: (x, y) => { const k = cv.getBoundingClientRect(); return [k.left + (x * k.width) / W, k.top + (y * k.height) / H]; },
    focusLevel: (id) => { const [, y] = nodePos(id - 1); map.scroll = clamp(mapContentH() - H - (y - H * 0.5), 0, map.max); map.vel = 0; },
    touch: () => persist(),
    buttons: () => btns.map((b) => ({ id: b.id, x: b.x + b.w / 2, y: b.y + b.h / 2, layer: b.layer })),
  };

  resize();
  if (PR.Cuenta) PR.Cuenta.start({
    get: () => save,
    clean: fullSave,
    set: (s) => {
      save = fullSave(Object.assign({}, s, { sound: save.sound, music: save.music }));
      store(); mapDecor = null;
      if (screen === 'map' && !modal) focusMap();
      toast('Progreso sincronizado');
    },
  });
  /* Icono de la pestaña y de la pantalla de inicio del móvil: una «P» dorada con sombrero de bruja. */
  function appIcon(px) {
    const c = document.createElement('canvas'); c.width = c.height = px;
    const q = c.getContext('2d'); q.scale(px / 180, px / 180);
    Art.rr(q, 0, 0, 180, 180, 40); q.fillStyle = Art.LG(q, 0, 0, 0, 180, [[0, '#7a2ac0'], [1, '#2a0b52']]); q.fill();
    q.fillStyle = Art.RG(q, 90, 110, 10, 100, [[0, 'rgba(255,110,200,.55)'], [1, 'rgba(255,110,200,0)']]); q.fillRect(0, 0, 180, 180);
    q.font = `128px ${Art.FONT_T}`; q.textAlign = 'center'; q.lineJoin = 'round';
    const by = 158, D = 12;
    q.lineWidth = 30; q.strokeStyle = '#1a0634'; for (let d = D; d >= 0; d -= 2) q.strokeText('P', 86, by + d);
    q.fillStyle = q.strokeStyle = Art.LG(q, 0, 60, 0, by + D, [[0, '#c46a08'], [1, '#6e3202']]); q.lineWidth = 8;
    for (let d = D; d > 0; d--) { q.fillText('P', 86, by + d); q.strokeText('P', 86, by + d); }
    q.fillStyle = Art.LG(q, 0, by - 100, 0, by + 10, [[0, '#fffdf0'], [0.38, '#ffe066'], [0.72, '#ffb020'], [1, '#e2700c']]); q.fillText('P', 86, by);
    q.save(); q.beginPath(); q.rect(0, 0, 180, by - 62); q.clip(); q.fillStyle = 'rgba(255,255,255,.35)'; q.fillText('P', 86, by); q.restore();
    witchHat(q, 104, 56, 1.25, 0.28);
    return c.toDataURL('image/png');
  }
  function setIcons() {
    try {
      [['icon', 64], ['apple-touch-icon', 180]].forEach(([rel, n]) => {
        const l = document.createElement('link'); l.rel = rel; if (rel === 'icon') l.type = 'image/png'; l.sizes = `${n}x${n}`; l.href = appIcon(n); document.head.appendChild(l);
      });
    } catch (e) { /* el icono es solo decoración */ }
  }
  const ready = document.fonts && document.fonts.load ? Promise.race([
    Promise.all([document.fonts.load("40px 'Lilita One'"), document.fonts.load("900 20px Nunito"), document.fonts.load("700 20px Nunito")]),
    new Promise((r) => setTimeout(r, 2500)),
  ]) : Promise.resolve();
  ready.catch(() => {}).then(() => {
    Art.setScale(-1); Art.setScale(scale); bgCache.clear();
    document.body.classList.add('ready');
    setIcons();
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { logoCache = null; bgCache.clear(); });
    requestAnimationFrame((t) => { last = t; frame(t); });
    // Prepara los modelos 3D en segundo plano, uno por fotograma, para que el juego no se trabe al verlos.
    const M = PR.Modelos;
    if (M && M.available()) {
      const warm = [];
      for (let t = 0; t < 6; t++) warm.push([t, null], [t, { stripe: 1 }], [t, { stripe: 2 }], [6, { color: Art.COLORS[t] }]);
      warm.push([7, null], [8, null], [8, { v: 1 }], [9, { v: 2 }], [9, { v: 1 }]);
      const step = () => { const w = warm.shift(); if (!w) return; M.get(w[0], w[1]); requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
  });
})();
