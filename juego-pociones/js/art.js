/* Pociones Revueltas — ilustraciones vectoriales dibujadas en canvas. */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const FONT_T = "'Lilita One', 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif";
  const FONT_B = "Nunito, 'Segoe UI', system-ui, sans-serif";
  const COLORS = ['#e8293b', '#3fcf4a', '#2aa8ff', '#ffb914', '#a64dff', '#ff4fb4'];
  const NAMES = ['setas', 'hojas', 'cristales', 'runas', 'lunas', 'gotas'];

  const LG = (g, x0, y0, x1, y1, st) => { const k = g.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, c]) => k.addColorStop(o, c)); return k; };
  const RG = (g, cx, cy, r0, r1, st) => { const k = g.createRadialGradient(cx, cy, r0, cx, cy, r1); st.forEach(([o, c]) => k.addColorStop(o, c)); return k; };
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

  function gloss(g, cx, cy, w, h, a = 0.55, rot = -0.5) {
    g.save(); g.fillStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.ellipse(cx, cy, Math.max(0.1, w), Math.max(0.1, h), rot, 0, TAU); g.fill(); g.restore();
  }
  function sparkle(g, cx, cy, r, col = '#fff') {
    g.save(); g.fillStyle = col; g.shadowColor = col; g.shadowBlur = r;
    g.beginPath(); g.moveTo(cx, cy - r); g.quadraticCurveTo(cx, cy, cx + r, cy); g.quadraticCurveTo(cx, cy, cx, cy + r);
    g.quadraticCurveTo(cx, cy, cx - r, cy); g.quadraticCurveTo(cx, cy, cx, cy - r); g.fill(); g.restore();
  }
  function shadowUnder(g, cx, cy, s) { g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(cx, cy + s * 0.42, s * 0.3, s * 0.065, 0, 0, TAU); g.fill(); }

  /* ---------- fichas ---------- */
  function mushroom(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s);
    g.fillStyle = LG(g, 0, cy, 0, cy + s * 0.4, [[0, '#fff6e0'], [1, '#e2c59a']]); rr(g, cx - s * 0.13, cy - s * 0.02, s * 0.26, s * 0.4, s * 0.1); g.fill();
    g.lineWidth = s * 0.037; g.strokeStyle = '#7a4a24'; g.stroke();
    g.beginPath(); g.moveTo(cx - s * 0.4, cy + s * 0.04); g.bezierCurveTo(cx - s * 0.44, cy - s * 0.42, cx + s * 0.44, cy - s * 0.42, cx + s * 0.4, cy + s * 0.04);
    g.quadraticCurveTo(cx, cy + s * 0.14, cx - s * 0.4, cy + s * 0.04); g.closePath();
    g.fillStyle = LG(g, cx, cy - s * 0.35, cx, cy + s * 0.1, [[0, '#ff7a6b'], [0.55, '#e8293b'], [1, '#a1122a']]); g.fill();
    g.lineWidth = s * 0.046; g.strokeStyle = '#5c0b1b'; g.stroke();
    g.fillStyle = '#fff';
    [[-0.2, -0.12, 0.07], [0.06, -0.22, 0.06], [0.24, -0.06, 0.055], [-0.03, -0.03, 0.045]].forEach(([a, b, r]) => { g.beginPath(); g.ellipse(cx + a * s, cy + b * s, r * s, r * s * 0.8, 0, 0, TAU); g.fill(); });
    gloss(g, cx - s * 0.15, cy - s * 0.24, s * 0.1, s * 0.05, 0.6);
  }
  function leaf(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s); g.save(); g.translate(cx, cy); g.rotate(-0.7);
    g.beginPath(); g.moveTo(0, -s * 0.44); g.bezierCurveTo(s * 0.34, -s * 0.22, s * 0.3, s * 0.24, 0, s * 0.4); g.bezierCurveTo(-s * 0.3, s * 0.24, -s * 0.34, -s * 0.22, 0, -s * 0.44);
    g.fillStyle = LG(g, -s * 0.3, -s * 0.3, s * 0.3, s * 0.3, [[0, '#b6ff7a'], [0.5, '#3fcf4a'], [1, '#137a33']]); g.fill();
    g.lineWidth = s * 0.046; g.strokeStyle = '#0b4a22'; g.stroke();
    g.strokeStyle = 'rgba(10,80,30,.7)'; g.lineWidth = s * 0.037; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -s * 0.36); g.lineTo(0, s * 0.42); g.stroke();
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(0, i * s * 0.1); g.lineTo(s * 0.17, i * s * 0.1 - s * 0.1); g.moveTo(0, i * s * 0.1); g.lineTo(-s * 0.17, i * s * 0.1 - s * 0.1); g.stroke(); }
    gloss(g, -s * 0.1, -s * 0.18, s * 0.06, s * 0.13, 0.45); g.restore();
  }
  function crystal(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s);
    const p = [[0, -0.44], [0.3, -0.2], [0.3, 0.2], [0, 0.42], [-0.3, 0.2], [-0.3, -0.2]].map(([a, b]) => [cx + a * s, cy + b * s]);
    g.beginPath(); p.forEach((q) => g.lineTo(...q)); g.closePath();
    g.fillStyle = LG(g, cx, cy - s * 0.4, cx, cy + s * 0.4, [[0, '#bff3ff'], [0.5, '#2aa8ff'], [1, '#1546c9']]); g.fill();
    const ctr = [cx, cy - s * 0.05];
    const fc = ['rgba(255,255,255,.45)', 'rgba(255,255,255,.2)', 'rgba(0,30,120,.25)', 'rgba(0,30,120,.4)', 'rgba(0,30,120,.15)', 'rgba(255,255,255,.3)'];
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(...ctr); g.lineTo(...p[i]); g.lineTo(...p[(i + 1) % 6]); g.fillStyle = fc[i]; g.fill(); }
    g.beginPath(); p.forEach((q) => g.lineTo(...q)); g.closePath(); g.lineWidth = s * 0.046; g.lineJoin = 'round'; g.strokeStyle = '#0a2a7a'; g.stroke();
    sparkle(g, cx - s * 0.12, cy - s * 0.2, s * 0.09);
  }
  function rune(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s);
    g.beginPath(); g.arc(cx, cy, s * 0.38, 0, TAU);
    g.fillStyle = LG(g, cx, cy - s * 0.4, cx, cy + s * 0.4, [[0, '#fff2a8'], [0.45, '#ffc21a'], [1, '#c06b00']]); g.fill();
    g.lineWidth = s * 0.046; g.strokeStyle = '#6b3a00'; g.stroke();
    g.beginPath(); g.arc(cx, cy, s * 0.28, 0, TAU); g.lineWidth = s * 0.04; g.strokeStyle = 'rgba(120,60,0,.6)'; g.stroke();
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5 - Math.PI / 2, r = k % 2 ? s * 0.08 : s * 0.2; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#d97c00'; g.fill();
    gloss(g, cx - s * 0.14, cy - s * 0.18, s * 0.12, s * 0.06, 0.6);
  }
  function moon(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s);
    const S = Math.ceil(s * 1.2), o = document.createElement('canvas');
    const k = 3; o.width = o.height = S * k; const q = o.getContext('2d'); q.scale(k, k); const m = S / 2;
    q.beginPath(); q.arc(m, m, s * 0.38, 0, TAU);
    q.fillStyle = LG(q, m - s * 0.4, m - s * 0.4, m + s * 0.3, m + s * 0.4, [[0, '#f1c8ff'], [0.5, '#a64dff'], [1, '#4b148f']]); q.fill();
    q.lineWidth = s * 0.05; q.strokeStyle = '#2c0a5c'; q.stroke();
    q.globalCompositeOperation = 'destination-out'; q.beginPath(); q.arc(m + s * 0.2, m - s * 0.12, s * 0.3, 0, TAU); q.fill();
    q.globalCompositeOperation = 'source-over'; q.beginPath(); q.arc(m + s * 0.2, m - s * 0.12, s * 0.3, 1.75, 3.9); q.lineWidth = s * 0.05; q.strokeStyle = '#2c0a5c'; q.stroke();
    g.save(); g.shadowColor = 'rgba(176,107,255,.8)'; g.shadowBlur = s * 0.2; g.drawImage(o, cx - m, cy - m, S, S); g.restore();
    gloss(g, cx - s * 0.22, cy - s * 0.05, s * 0.05, s * 0.12, 0.5, -0.3);
    sparkle(g, cx + s * 0.25, cy + s * 0.22, s * 0.07, '#f3d9ff');
  }
  function drop(g, cx, cy, s) {
    shadowUnder(g, cx, cy, s);
    g.beginPath(); g.moveTo(cx, cy - s * 0.44); g.bezierCurveTo(cx + s * 0.1, cy - s * 0.25, cx + s * 0.36, cy, cx + s * 0.34, cy + s * 0.14);
    g.arc(cx, cy + s * 0.12, s * 0.34, 0, Math.PI); g.bezierCurveTo(cx - s * 0.36, cy, cx - s * 0.1, cy - s * 0.25, cx, cy - s * 0.44);
    g.fillStyle = LG(g, cx, cy - s * 0.4, cx, cy + s * 0.45, [[0, '#ffc4ec'], [0.5, '#ff4fb4'], [1, '#b0106f']]); g.fill();
    g.lineWidth = s * 0.046; g.strokeStyle = '#5c063a'; g.stroke();
    gloss(g, cx - s * 0.12, cy + s * 0.02, s * 0.07, s * 0.12, 0.55);
  }
  const PIECES = [mushroom, leaf, crystal, rune, moon, drop];

  /* Frasco explosivo del color de la ficha. */
  function flask(g, cx, cy, s, t) {
    shadowUnder(g, cx, cy, s);
    const col = COLORS[t] || '#fff';
    g.fillStyle = RG(g, cx, cy + s * 0.08, s * 0.05, s * 0.55, [[0, 'rgba(255,230,140,.75)'], [1, 'rgba(255,170,40,0)']]);
    g.beginPath(); g.arc(cx, cy + s * 0.08, s * 0.55, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(cx - s * 0.1, cy - s * 0.34); g.lineTo(cx - s * 0.1, cy - s * 0.12);
    g.arc(cx, cy + s * 0.12, s * 0.28, -Math.PI / 2 - 0.37, -Math.PI / 2 + 0.37 + TAU, true);
    g.lineTo(cx + s * 0.1, cy - s * 0.34); g.closePath();
    g.fillStyle = 'rgba(235,250,255,.9)'; g.fill();
    g.save(); g.clip();
    g.fillStyle = LG(g, 0, cy, 0, cy + s * 0.4, [[0, col], [1, '#1b0730']]); g.fillRect(cx - s * 0.4, cy, s * 0.8, s * 0.45);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(cx - s * 0.4, cy - s * 0.01, s * 0.8, s * 0.04);
    [[-0.1, 0.12, 0.04], [0.08, 0.2, 0.03], [0.02, 0.06, 0.025]].forEach(([a, b, r]) => { g.beginPath(); g.arc(cx + a * s, cy + b * s, r * s, 0, TAU); g.fill(); });
    g.restore();
    g.lineWidth = s * 0.05; g.strokeStyle = '#241037'; g.stroke();
    g.fillStyle = LG(g, 0, cy - s * 0.44, 0, cy - s * 0.32, [[0, '#d39a5a'], [1, '#7a4a1e']]); rr(g, cx - s * 0.13, cy - s * 0.44, s * 0.26, s * 0.12, s * 0.04); g.fill();
    g.lineWidth = s * 0.035; g.strokeStyle = '#3d2205'; g.stroke();
    gloss(g, cx - s * 0.13, cy + s * 0.02, s * 0.05, s * 0.12, 0.65, 0.3);
    sparkle(g, cx + s * 0.25, cy - s * 0.25, s * 0.08, '#fff3b0');
  }
  function stripes(g, cx, cy, s, dir) {
    g.save(); g.beginPath(); g.arc(cx, cy, s * 0.44, 0, TAU); g.clip();
    g.fillStyle = 'rgba(255,255,255,.62)';
    for (let i = -3; i <= 3; i++) {
      if (dir === 'h') g.fillRect(cx - s * 0.5, cy + i * s * 0.14 - s * 0.03, s, s * 0.065);
      else g.fillRect(cx + i * s * 0.14 - s * 0.03, cy - s * 0.5, s * 0.065, s);
    }
    g.restore();
    g.save(); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = s * 0.05; g.shadowColor = '#fff'; g.shadowBlur = s * 0.2;
    g.beginPath(); g.arc(cx, cy, s * 0.45, 0, TAU); g.stroke(); g.restore();
    const a = s * 0.46;
    g.fillStyle = '#fff';
    const tri = (x1, y1, x2, y2, x3, y3) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.fill(); };
    if (dir === 'h') { tri(cx - a - s * 0.06, cy, cx - a + s * 0.05, cy - s * 0.07, cx - a + s * 0.05, cy + s * 0.07); tri(cx + a + s * 0.06, cy, cx + a - s * 0.05, cy - s * 0.07, cx + a - s * 0.05, cy + s * 0.07); }
    else { tri(cx, cy - a - s * 0.06, cx - s * 0.07, cy - a + s * 0.05, cx + s * 0.07, cy - a + s * 0.05); tri(cx, cy + a + s * 0.06, cx - s * 0.07, cy + a - s * 0.05, cx + s * 0.07, cy + a - s * 0.05); }
  }
  function orb(g, cx, cy, s) {
    g.fillStyle = RG(g, cx, cy, 2, s * 0.5, [[0, '#fff'], [0.3, 'rgba(255,214,255,.9)'], [0.6, 'rgba(143,233,255,.5)'], [1, 'rgba(120,80,255,0)']]);
    g.beginPath(); g.arc(cx, cy, s * 0.5, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx, cy, s * 0.31, 0, TAU);
    g.fillStyle = LG(g, cx - s * 0.3, cy - s * 0.3, cx + s * 0.3, cy + s * 0.3, [[0, '#ff7ad9'], [0.33, '#ffd93d'], [0.66, '#5cf0ff'], [1, '#9b6bff']]); g.fill();
    g.lineWidth = s * 0.05; g.strokeStyle = '#fff'; g.stroke();
    for (let i = 0; i < 4; i++) sparkle(g, cx + Math.cos(i * 1.57 + 0.7) * s * 0.36, cy + Math.sin(i * 1.57 + 0.7) * s * 0.36, s * 0.08);
    gloss(g, cx - s * 0.1, cy - s * 0.12, s * 0.09, s * 0.05, 0.8);
  }
  function cat(g, cx, cy, s, blink) {
    shadowUnder(g, cx, cy + s * 0.02, s * 1.1); g.fillStyle = '#1a1424';
    g.beginPath(); g.ellipse(cx, cy + s * 0.18, s * 0.3, s * 0.24, 0, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx, cy - s * 0.08, s * 0.27, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(cx - s * 0.25, cy - s * 0.15); g.lineTo(cx - s * 0.24, cy - s * 0.42); g.lineTo(cx - s * 0.06, cy - s * 0.3); g.fill();
    g.beginPath(); g.moveTo(cx + s * 0.25, cy - s * 0.15); g.lineTo(cx + s * 0.24, cy - s * 0.42); g.lineTo(cx + s * 0.06, cy - s * 0.3); g.fill();
    g.strokeStyle = '#1a1424'; g.lineWidth = s * 0.09; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx + s * 0.26, cy + s * 0.3); g.quadraticCurveTo(cx + s * 0.5, cy + s * 0.25, cx + s * 0.42, cy - s * 0.02); g.stroke();
    g.fillStyle = '#ff8fb8';
    g.beginPath(); g.moveTo(cx - s * 0.21, cy - s * 0.2); g.lineTo(cx - s * 0.2, cy - s * 0.34); g.lineTo(cx - s * 0.1, cy - s * 0.27); g.fill();
    g.beginPath(); g.moveTo(cx + s * 0.21, cy - s * 0.2); g.lineTo(cx + s * 0.2, cy - s * 0.34); g.lineTo(cx + s * 0.1, cy - s * 0.27); g.fill();
    [-1, 1].forEach((d) => {
      if (blink) { g.strokeStyle = '#ffe14a'; g.lineWidth = s * 0.03; g.beginPath(); g.moveTo(cx + d * s * 0.11 - s * 0.06, cy - s * 0.08); g.lineTo(cx + d * s * 0.11 + s * 0.06, cy - s * 0.08); g.stroke(); return; }
      g.fillStyle = '#ffe14a'; g.save(); g.shadowColor = '#ffe14a'; g.shadowBlur = s * 0.15;
      g.beginPath(); g.ellipse(cx + d * s * 0.11, cy - s * 0.08, s * 0.075, s * 0.09, 0, 0, TAU); g.fill(); g.restore();
      g.fillStyle = '#111'; g.beginPath(); g.ellipse(cx + d * s * 0.11, cy - s * 0.08, s * 0.02, s * 0.07, 0, 0, TAU); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + d * s * 0.11 - s * 0.02, cy - s * 0.11, s * 0.018, 0, TAU); g.fill();
    });
    g.fillStyle = '#ff8fb8'; g.beginPath(); g.moveTo(cx - s * 0.03, cy + s * 0.02); g.lineTo(cx + s * 0.03, cy + s * 0.02); g.lineTo(cx, cy + s * 0.05); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(0.6, s * 0.022);
    [-1, 1].forEach((d) => { g.beginPath(); g.moveTo(cx + d * s * 0.08, cy + s * 0.04); g.lineTo(cx + d * s * 0.3, cy); g.moveTo(cx + d * s * 0.08, cy + s * 0.06); g.lineTo(cx + d * s * 0.3, cy + s * 0.08); g.stroke(); });
  }
  function web(g, x, y, s) {
    const cx = x + s / 2, cy = y + s / 2;
    g.save(); g.strokeStyle = 'rgba(240,244,255,.88)'; g.lineWidth = Math.max(0.8, s * 0.026); g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 2;
    for (let a = 0; a < 8; a++) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a * 0.785 + 0.2) * s * 0.62, cy + Math.sin(a * 0.785 + 0.2) * s * 0.62); g.stroke(); }
    for (let r = s * 0.12; r < s * 0.6; r += s * 0.14) {
      g.beginPath();
      for (let a = 0; a <= 8; a++) { const an = a * 0.785 + 0.2, q = r * (a % 2 ? 0.88 : 1); g.lineTo(cx + Math.cos(an) * q, cy + Math.sin(an) * q); }
      g.stroke();
    }
    g.restore();
  }
  /* Hielo bajo la ficha: placa translúcida con escarcha; más opaca si tiene dos capas. */
  function ice(g, x, y, s, hp) {
    const m = s * 0.04;
    g.save();
    rr(g, x + m, y + m, s - m * 2, s - m * 2, s * 0.16);
    g.fillStyle = LG(g, x, y, x + s, y + s, hp > 1 ? [[0, 'rgba(230,250,255,.9)'], [1, 'rgba(120,196,240,.82)']] : [[0, 'rgba(200,240,255,.5)'], [1, 'rgba(110,190,240,.42)']]);
    g.fill();
    g.lineWidth = Math.max(1, s * 0.035); g.strokeStyle = hp > 1 ? 'rgba(240,252,255,.95)' : 'rgba(230,250,255,.7)'; g.stroke();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(0.8, s * 0.02); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + s * 0.1, y + s * 0.34); g.lineTo(x + s * 0.34, y + s * 0.1);
    g.moveTo(x + s * 0.12, y + s * 0.56); g.lineTo(x + s * 0.56, y + s * 0.12);
    g.moveTo(x + s * 0.64, y + s * 0.9); g.lineTo(x + s * 0.9, y + s * 0.64); g.stroke();
    if (hp > 1) {
      rr(g, x + s * 0.13, y + s * 0.13, s * 0.74, s * 0.74, s * 0.1);
      g.lineWidth = Math.max(1, s * 0.03); g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke();
      g.fillStyle = 'rgba(255,255,255,.5)';
      [[0.22, 0.78], [0.8, 0.24], [0.5, 0.5]].forEach(([a, b]) => { g.beginPath(); g.arc(x + a * s, y + b * s, s * 0.035, 0, TAU); g.fill(); });
    }
    g.restore();
  }
  function stone(g, x, y, s, hp) {
    if (M3()) { blit(g, sprite('m-stone' + hp, s, (q, cx, cy, ss) => model(q, cx, cy, ss, 9, { v: hp }, false, 1)), x + s / 2, y + s / 2, s); return; }
    rr(g, x + s * 0.06, y + s * 0.06, s * 0.88, s * 0.88, s * 0.2);
    g.fillStyle = LG(g, x, y, x, y + s, hp > 1 ? [[0, '#b2a9c2'], [1, '#5f556e']] : [[0, '#9d93ad'], [1, '#4c4359']]); g.fill();
    g.lineWidth = s * 0.05; g.strokeStyle = '#2d2638'; g.stroke();
    g.fillStyle = 'rgba(255,255,255,.25)'; rr(g, x + s * 0.16, y + s * 0.13, s * 0.68, s * 0.1, s * 0.05); g.fill();
    g.fillStyle = 'rgba(40,30,55,.35)'; [[0.3, 0.6, 0.07], [0.68, 0.35, 0.05], [0.62, 0.72, 0.06]].forEach(([a, b, r]) => { g.beginPath(); g.arc(x + a * s, y + b * s, r * s, 0, TAU); g.fill(); });
    if (hp <= 1) {
      g.strokeStyle = '#231c2e'; g.lineWidth = s * 0.045; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x + s * 0.28, y + s * 0.18); g.lineTo(x + s * 0.48, y + s * 0.45); g.lineTo(x + s * 0.38, y + s * 0.72); g.lineTo(x + s * 0.46, y + s * 0.88);
      g.moveTo(x + s * 0.48, y + s * 0.45); g.lineTo(x + s * 0.76, y + s * 0.52); g.lineTo(x + s * 0.86, y + s * 0.44); g.stroke();
    }
  }

  /* ---------- caché de sprites ---------- */
  let cache = new Map();
  let pxScale = 1;
  function setScale(s) { if (s !== pxScale) { pxScale = s; cache = new Map(); } }
  function sprite(id, size, draw) {
    const k = id + '@' + Math.round(size * 10);
    let c = cache.get(k);
    if (!c) {
      const pad = 1.5, px = Math.ceil(size * pad * pxScale);
      c = document.createElement('canvas'); c.width = c.height = px;
      const g = c.getContext('2d'); g.scale(pxScale, pxScale);
      draw(g, (size * pad) / 2, (size * pad) / 2, size);
      c._pad = pad;
      cache.set(k, c);
    }
    return c;
  }
  function blit(g, c, cx, cy, size, scale = 1, alpha = 1) {
    const d = size * c._pad * scale;
    if (alpha < 1) { g.save(); g.globalAlpha *= alpha; g.drawImage(c, cx - d / 2, cy - d / 2, d, d); g.restore(); }
    else g.drawImage(c, cx - d / 2, cy - d / 2, d, d);
  }
  /* ---------- modelos 3D (modelos.js) ---------- */
  const M3 = () => root.PR && root.PR.Modelos && root.PR.Modelos.available() ? root.PR.Modelos : null;
  function model(g, cx, cy, s, id, opts, shadow = true, k = 1.1) {
    const img = M3().get(id, opts);
    if (shadow) {
      g.fillStyle = RG(g, cx, cy + s * 0.43, 0, s * 0.34, [[0, 'rgba(0,0,0,.42)'], [1, 'rgba(0,0,0,0)']]);
      g.save(); g.translate(cx, cy + s * 0.43); g.scale(1, 0.24); g.beginPath(); g.arc(0, 0, s * 0.34, 0, TAU); g.restore(); g.fill();
    }
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const d = s * 1.5 * k;
    g.drawImage(img, cx - d / 2, cy - d / 2, d, d);
  }
  /* Marco brillante y flechas de las fichas rayadas (sobre el modelo 3D). */
  function stripeArrows(g, cx, cy, s, dir) {
    g.save(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = s * 0.035; g.shadowColor = '#fff'; g.shadowBlur = s * 0.18;
    g.beginPath(); g.arc(cx, cy, s * 0.47, 0, TAU); g.stroke(); g.restore();
    const a = s * 0.47;
    g.fillStyle = '#fff';
    const tri = (x1, y1, x2, y2, x3, y3) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.fill(); };
    if (dir === 'h') { tri(cx - a - s * 0.06, cy, cx - a + s * 0.05, cy - s * 0.07, cx - a + s * 0.05, cy + s * 0.07); tri(cx + a + s * 0.06, cy, cx + a - s * 0.05, cy - s * 0.07, cx + a - s * 0.05, cy + s * 0.07); }
    else { tri(cx, cy - a - s * 0.06, cx - s * 0.07, cy - a + s * 0.05, cx + s * 0.07, cy - a + s * 0.05); tri(cx, cy + a + s * 0.06, cx - s * 0.07, cy + a - s * 0.05, cx + s * 0.07, cy + a - s * 0.05); }
  }
  function whiskers(g, cx, cy, s) {
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = Math.max(0.6, s * 0.018); g.lineCap = 'round';
    [-1, 1].forEach((d) => { g.beginPath(); g.moveTo(cx + d * s * 0.17, cy + s * 0.14); g.lineTo(cx + d * s * 0.44, cy + s * 0.08); g.moveTo(cx + d * s * 0.17, cy + s * 0.17); g.lineTo(cx + d * s * 0.44, cy + s * 0.2); g.stroke(); });
  }
  function drawPiece3d(g, p, cx, cy, size, scale, alpha) {
    let c;
    if (p.cat) c = sprite(p.blink ? 'm-catb' : 'm-cat', size, (q, x, y, s) => { model(q, x, y, s, 8, { v: p.blink ? 1 : 0 }); whiskers(q, x, y, s); });
    else if (p.sp === 'o') c = sprite('m-orb', size, (q, x, y, s) => {
      q.fillStyle = RG(q, x, y, 2, s * 0.62, [[0, 'rgba(255,240,255,.55)'], [0.6, 'rgba(160,120,255,.25)'], [1, 'rgba(120,80,255,0)']]);
      q.beginPath(); q.arc(x, y, s * 0.62, 0, TAU); q.fill();
      model(q, x, y, s, 7, null);
    });
    else if (p.sp === 'b') c = sprite('m-flask' + p.t, size, (q, x, y, s) => {
      q.fillStyle = RG(q, x, y, s * 0.05, s * 0.6, [[0, 'rgba(255,230,140,.55)'], [1, 'rgba(255,170,40,0)']]);
      q.beginPath(); q.arc(x, y, s * 0.6, 0, TAU); q.fill();
      model(q, x, y, s, 6, { color: COLORS[p.t] });
    });
    else if (p.sp === 'h' || p.sp === 'v') c = sprite('m-st' + p.sp + p.t, size, (q, x, y, s) => { model(q, x, y, s, p.t, { stripe: p.sp === 'h' ? 1 : 2 }); stripeArrows(q, x, y, s, p.sp); });
    else c = sprite('m-p' + p.t, size, (q, x, y, s) => model(q, x, y, s, p.t, null));
    blit(g, c, cx, cy, size, scale, alpha);
  }
  /* Ficha completa (tipo + especial) */
  function drawPiece(g, p, cx, cy, size, scale = 1, alpha = 1) {
    if (!p) return;
    if (M3()) { drawPiece3d(g, p, cx, cy, size, scale, alpha); return; }
    let c;
    if (p.cat) c = sprite(p.blink ? 'catb' : 'cat', size, (q, x, y, s) => cat(q, x, y, s, p.blink));
    else if (p.sp === 'o') c = sprite('orb', size, (q, x, y, s) => orb(q, x, y, s));
    else if (p.sp === 'b') c = sprite('flask' + p.t, size, (q, x, y, s) => flask(q, x, y, s, p.t));
    else if (p.sp === 'h' || p.sp === 'v') c = sprite('st' + p.sp + p.t, size, (q, x, y, s) => { PIECES[p.t](q, x, y, s); stripes(q, x, y, s, p.sp); });
    else c = sprite('p' + p.t, size, (q, x, y, s) => PIECES[p.t](q, x, y, s));
    blit(g, c, cx, cy, size, scale, alpha);
  }

  /* ---------- interfaz ---------- */
  function goldFrame(g, x, y, w, h, r, t = 6) {
    rr(g, x - t, y - t, w + 2 * t, h + 2 * t, r + t);
    g.fillStyle = LG(g, 0, y - t, 0, y + h + t, [[0, '#ffe9a3'], [0.25, '#e0a43a'], [0.5, '#9a6018'], [0.75, '#d99a33'], [1, '#ffe08a']]); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#3d2205'; g.stroke();
    rr(g, x, y, w, h, r); g.strokeStyle = '#3d2205'; g.lineWidth = 2; g.stroke();
  }
  function panel(g, x, y, w, h, r, top = '#4a2b6e', bot = '#2a1545', t = 6) {
    goldFrame(g, x, y, w, h, r, t); rr(g, x, y, w, h, r); g.fillStyle = LG(g, 0, y, 0, y + h, [[0, top], [1, bot]]); g.fill();
    g.save(); rr(g, x, y, w, h, r); g.clip(); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x, y, w, Math.min(h * 0.45, 60)); g.restore();
  }
  function text(g, t, x, y, size, fill, o = {}) {
    const { al = 'center', font = 'title', stroke = null, sw = 6, shadow = null, weight = 900, base = 'alphabetic', maxW } = o;
    g.font = font === 'title' ? `${size}px ${FONT_T}` : `${weight} ${size}px ${FONT_B}`;
    g.textAlign = al; g.textBaseline = base; g.lineJoin = 'round';
    let sx = 1;
    if (maxW) { const m = g.measureText(t).width; if (m > maxW) sx = maxW / m; }
    g.save(); g.translate(x, y); g.scale(sx, 1);
    if (shadow) { g.fillStyle = shadow; if (stroke) { g.lineWidth = sw; g.strokeStyle = shadow; g.strokeText(t, 0, size * 0.09); } g.fillText(t, 0, size * 0.09); }
    if (stroke) { g.lineWidth = sw; g.strokeStyle = stroke; g.strokeText(t, 0, 0); }
    g.fillStyle = fill; g.fillText(t, 0, 0); g.restore();
  }
  function wrap(g, str, maxW, size) {
    g.font = `800 ${size}px ${FONT_B}`;
    const words = str.split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  }
  function button3d(g, x, y, w, h, label, c1, c2, edge, size = 24, pressed = false, disabled = false) {
    const dy = pressed ? 4 : 0;
    if (disabled) { c1 = '#9a92a8'; c2 = '#6c6478'; edge = '#3e3848'; }
    rr(g, x, y + 6, w, h, h / 2.4); g.fillStyle = edge; g.fill();
    rr(g, x, y + dy, w, h, h / 2.4); g.fillStyle = LG(g, 0, y + dy, 0, y + dy + h, [[0, c1], [1, c2]]); g.fill();
    g.lineWidth = 2.5; g.strokeStyle = 'rgba(0,0,0,.35)'; g.stroke();
    rr(g, x + 6, y + dy + 4, w - 12, h * 0.4, h / 3); g.fillStyle = 'rgba(255,255,255,.32)'; g.fill();
    text(g, label, x + w / 2, y + dy + h / 2 + size * 0.36, size, '#fff', { stroke: edge, sw: 5, maxW: w - 24 });
  }
  function roundBtn(g, cx, cy, r, draw, badge, pressed = false, active = false) {
    const dy = pressed ? 3 : 0;
    g.beginPath(); g.arc(cx, cy + 4, r, 0, TAU); g.fillStyle = 'rgba(12,4,26,.7)'; g.fill();
    g.beginPath(); g.arc(cx, cy + dy, r, 0, TAU); g.fillStyle = LG(g, 0, cy - r, 0, cy + r, [[0, '#ffe9a3'], [0.5, '#d6952c'], [1, '#8a5413']]); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#3d2205'; g.stroke();
    g.beginPath(); g.arc(cx, cy + dy, r - Math.max(4, r * 0.16), 0, TAU);
    g.fillStyle = active ? LG(g, 0, cy - r, 0, cy + r, [[0, '#ff9fd8'], [1, '#b0127a']]) : LG(g, 0, cy - r, 0, cy + r, [[0, '#7b4bc2'], [1, '#3a1a6a']]); g.fill();
    draw(g, cx, cy + dy, r);
    if (badge != null && badge !== '') {
      const bx = cx + r * 0.72, by = cy - r * 0.72 + dy;
      g.beginPath(); g.arc(bx, by, 11, 0, TAU); g.fillStyle = badge === '+' ? '#2ecc71' : '#ff3b5c'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      text(g, String(badge), bx, by + 5, 13, '#fff', { font: 'body' });
    }
  }
  function heart(g, cx, cy, r) {
    g.beginPath(); g.moveTo(cx, cy + r * 0.8); g.bezierCurveTo(cx - r * 1.3, cy - r * 0.1, cx - r * 0.6, cy - r * 1.1, cx, cy - r * 0.35);
    g.bezierCurveTo(cx + r * 0.6, cy - r * 1.1, cx + r * 1.3, cy - r * 0.1, cx, cy + r * 0.8);
    g.fillStyle = LG(g, 0, cy - r, 0, cy + r, [[0, '#ff8a9a'], [1, '#d1123a']]); g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#5c0018'; g.stroke();
  }
  function coin(g, cx, cy, r) {
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = LG(g, 0, cy - r, 0, cy + r, [[0, '#fff1a0'], [1, '#d48a00']]); g.fill();
    g.lineWidth = 1.5; g.strokeStyle = '#6b3a00'; g.stroke();
    g.beginPath(); g.arc(cx, cy, r * 0.6, 0, TAU); g.strokeStyle = 'rgba(107,58,0,.6)'; g.stroke();
    gloss(g, cx - r * 0.35, cy - r * 0.4, r * 0.3, r * 0.15, 0.6);
  }
  function star(g, cx, cy, r, on = true) {
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5 - Math.PI / 2, q = k % 2 ? r * 0.47 : r; g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
    g.closePath(); g.lineJoin = 'round';
    g.fillStyle = on ? LG(g, 0, cy - r, 0, cy + r, [[0, '#fff3a0'], [1, '#ffab00']]) : 'rgba(30,15,50,.85)'; g.fill();
    g.lineWidth = Math.max(1.4, r * 0.12); g.strokeStyle = on ? '#7a3d00' : 'rgba(255,255,255,.28)'; g.stroke();
    if (on) gloss(g, cx - r * 0.22, cy - r * 0.25, r * 0.22, r * 0.11, 0.55, -0.6);
  }
  function lock(g, cx, cy, s) {
    g.fillStyle = '#e0d8ef'; rr(g, cx - s * 0.36, cy - s * 0.1, s * 0.72, s * 0.56, s * 0.1); g.fill();
    g.strokeStyle = '#e0d8ef'; g.lineWidth = s * 0.14; g.beginPath(); g.arc(cx, cy - s * 0.1, s * 0.24, Math.PI, 0); g.stroke();
    g.fillStyle = '#5a4c72'; g.beginPath(); g.arc(cx, cy + s * 0.13, s * 0.08, 0, TAU); g.fill();
  }
  function gear(g, cx, cy, r) {
    g.fillStyle = '#fff'; g.beginPath();
    for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, q = k % 2 ? r * 0.72 : r; g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
    g.closePath(); g.fill(); g.fillStyle = '#4b2a85'; g.beginPath(); g.arc(cx, cy, r * 0.36, 0, TAU); g.fill();
  }
  function pauseIcon(g, cx, cy, r) { g.fillStyle = '#fff'; rr(g, cx - r * 0.42, cy - r * 0.48, r * 0.3, r * 0.96, 2); g.fill(); rr(g, cx + r * 0.12, cy - r * 0.48, r * 0.3, r * 0.96, 2); g.fill(); }
  function closeIcon(g, cx, cy, r) { g.strokeStyle = '#fff'; g.lineWidth = r * 0.28; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx - r * 0.4, cy - r * 0.4); g.lineTo(cx + r * 0.4, cy + r * 0.4); g.moveTo(cx + r * 0.4, cy - r * 0.4); g.lineTo(cx - r * 0.4, cy + r * 0.4); g.stroke(); }
  function speaker(g, cx, cy, r, on) {
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx - r * 0.55, cy - r * 0.2); g.lineTo(cx - r * 0.25, cy - r * 0.2); g.lineTo(cx + r * 0.1, cy - r * 0.5);
    g.lineTo(cx + r * 0.1, cy + r * 0.5); g.lineTo(cx - r * 0.25, cy + r * 0.2); g.lineTo(cx - r * 0.55, cy + r * 0.2); g.closePath(); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.12; g.lineCap = 'round';
    if (on) { g.beginPath(); g.arc(cx + r * 0.12, cy, r * 0.3, -0.8, 0.8); g.stroke(); g.beginPath(); g.arc(cx + r * 0.12, cy, r * 0.52, -0.8, 0.8); g.stroke(); }
    else { g.beginPath(); g.moveTo(cx + r * 0.25, cy - r * 0.25); g.lineTo(cx + r * 0.6, cy + r * 0.25); g.moveTo(cx + r * 0.6, cy - r * 0.25); g.lineTo(cx + r * 0.25, cy + r * 0.25); g.stroke(); }
  }
  function note(g, cx, cy, r, on) {
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = r * 0.12;
    g.beginPath(); g.ellipse(cx - r * 0.25, cy + r * 0.35, r * 0.2, r * 0.15, -0.4, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(cx + r * 0.35, cy + r * 0.25, r * 0.2, r * 0.15, -0.4, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(cx - r * 0.08, cy + r * 0.33); g.lineTo(cx - r * 0.08, cy - r * 0.45); g.lineTo(cx + r * 0.52, cy - r * 0.55); g.lineTo(cx + r * 0.52, cy + r * 0.23); g.stroke();
    if (!on) { g.strokeStyle = '#ff5c7a'; g.lineWidth = r * 0.14; g.beginPath(); g.moveTo(cx - r * 0.6, cy - r * 0.6); g.lineTo(cx + r * 0.6, cy + r * 0.6); g.stroke(); }
  }
  function spoon(g, cx, cy, r) {
    g.save(); g.translate(cx, cy); g.rotate(-0.6);
    g.fillStyle = LG(g, -r * 0.2, 0, r * 0.2, 0, [[0, '#f2f2fa'], [1, '#9a9ab8']]);
    rr(g, -r * 0.1, -r * 0.05, r * 0.2, r * 0.75, r * 0.1); g.fill();
    g.beginPath(); g.ellipse(0, -r * 0.3, r * 0.3, r * 0.4, 0, 0, TAU); g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#3a3a52'; g.stroke();
    gloss(g, -r * 0.08, -r * 0.4, r * 0.08, r * 0.16, 0.8, 0); g.restore();
  }
  function fire(g, cx, cy, r) {
    g.fillStyle = LG(g, 0, cy + r * 0.5, 0, cy - r * 0.55, [[0, '#ff3d00'], [0.6, '#ffb300'], [1, '#fff3a0']]);
    g.beginPath(); g.moveTo(cx - r * 0.4, cy + r * 0.42); g.quadraticCurveTo(cx - r * 0.55, cy - r * 0.1, cx - r * 0.05, cy - r * 0.6);
    g.quadraticCurveTo(cx, cy - r * 0.15, cx + r * 0.2, cy - r * 0.3); g.quadraticCurveTo(cx + r * 0.55, cy + r * 0.05, cx + r * 0.4, cy + r * 0.42); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,250,200,.85)'; g.beginPath(); g.ellipse(cx, cy + r * 0.22, r * 0.16, r * 0.22, 0, 0, TAU); g.fill();
  }
  function broom(g, cx, cy, r) {
    g.save(); g.translate(cx, cy); g.rotate(0.55);
    g.fillStyle = '#8a5a2b'; g.fillRect(-r * 0.07, -r * 0.7, r * 0.14, r * 0.8);
    g.fillStyle = LG(g, 0, r * 0.1, 0, r * 0.65, [[0, '#ffd37a'], [1, '#c78a2a']]);
    g.beginPath(); g.moveTo(-r * 0.2, r * 0.08); g.lineTo(r * 0.2, r * 0.08); g.lineTo(r * 0.42, r * 0.66); g.lineTo(-r * 0.42, r * 0.66); g.closePath(); g.fill();
    g.fillStyle = '#c0392b'; g.fillRect(-r * 0.22, r * 0.06, r * 0.44, r * 0.1);
    g.strokeStyle = '#6b4310'; g.lineWidth = 1;
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * r * 0.05, r * 0.2); g.lineTo(i * r * 0.12, r * 0.64); g.stroke(); }
    g.restore();
  }
  function gift(g, cx, cy, r) {
    g.fillStyle = '#ff4f6b'; rr(g, cx - r * 0.5, cy - r * 0.15, r, r * 0.65, 3); g.fill();
    g.fillStyle = '#ff7a8f'; rr(g, cx - r * 0.58, cy - r * 0.4, r * 1.16, r * 0.3, 3); g.fill();
    g.fillStyle = '#ffd34a'; g.fillRect(cx - r * 0.09, cy - r * 0.4, r * 0.18, r * 0.9);
    g.strokeStyle = '#ffd34a'; g.lineWidth = r * 0.12; g.beginPath(); g.ellipse(cx - r * 0.2, cy - r * 0.52, r * 0.2, r * 0.12, 0.4, 0, TAU); g.ellipse(cx + r * 0.2, cy - r * 0.52, r * 0.2, r * 0.12, -0.4, 0, TAU); g.stroke();
  }
  function home(g, cx, cy, r) {
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx - r * 0.6, cy - r * 0.02); g.lineTo(cx, cy - r * 0.6); g.lineTo(cx + r * 0.6, cy - r * 0.02); g.closePath(); g.fill();
    g.fillRect(cx - r * 0.42, cy - r * 0.05, r * 0.84, r * 0.55); g.fillStyle = '#4b2a85'; g.fillRect(cx - r * 0.12, cy + r * 0.15, r * 0.24, r * 0.35);
  }
  function retry(g, cx, cy, r) {
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.18; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, r * 0.45, -0.3, Math.PI * 1.5); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx + r * 0.2, cy - r * 0.72); g.lineTo(cx + r * 0.62, cy - r * 0.45); g.lineTo(cx + r * 0.18, cy - r * 0.2); g.fill();
  }
  function play(g, cx, cy, r) { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx - r * 0.3, cy - r * 0.45); g.lineTo(cx + r * 0.5, cy); g.lineTo(cx - r * 0.3, cy + r * 0.45); g.closePath(); g.fill(); }
  function check(g, cx, cy, r) {
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = LG(g, 0, cy - r, 0, cy + r, [[0, '#8cf56b'], [1, '#1f9a3a']]); g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.28; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(cx - r * 0.45, cy); g.lineTo(cx - r * 0.1, cy + r * 0.35); g.lineTo(cx + r * 0.5, cy - r * 0.35); g.stroke();
  }
  function cauldron(g, cx, cy, k, liquid = '#6dff5a', t = 0) {
    if (M3()) { cauldron3d(g, cx, cy, k, liquid, t); return; }
    g.save(); g.translate(cx, cy); g.scale(k, k);
    g.fillStyle = RG(g, 0, 30, 10, 140, [[0, 'rgba(255,140,40,.4)'], [1, 'rgba(255,140,40,0)']]); g.beginPath(); g.arc(0, 30, 140, 0, TAU); g.fill();
    [-34, 0, 34].forEach((f, i) => {
      const fl = Math.sin(t * 9 + i * 2) * 6;
      g.fillStyle = LG(g, 0, 95, 0, 60, [[0, '#ff4d00'], [0.6, '#ffb300'], [1, '#fff3a0']]);
      g.beginPath(); g.moveTo(f - 18, 98); g.quadraticCurveTo(f - 14, 70, f, 52 - (i % 2) * 10 + fl); g.quadraticCurveTo(f + 14, 70, f + 18, 98); g.fill();
    });
    g.fillStyle = '#2a1d12'; rr(g, -90, 92, 180, 12, 6); g.fill();
    g.fillStyle = LG(g, -80, 0, 80, 0, [[0, '#120c1c'], [0.35, '#3d3250'], [0.6, '#251c33'], [1, '#0d0914']]);
    g.beginPath(); g.ellipse(0, 10, 86, 72, 0, -0.15, Math.PI + 0.15); g.closePath(); g.fill(); g.lineWidth = 3; g.strokeStyle = '#07040c'; g.stroke();
    g.fillStyle = '#120c1c'; g.fillRect(-66, 66, 16, 30); g.fillRect(50, 66, 16, 30);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.ellipse(-42, 22, 10, 30, -0.25, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(0, -22, 92, 22, 0, 0, TAU); g.fillStyle = LG(g, 0, -44, 0, 0, [[0, '#5a4c6e'], [1, '#1d1529']]); g.fill(); g.lineWidth = 3; g.strokeStyle = '#07040c'; g.stroke();
    g.save(); g.beginPath(); g.ellipse(0, -22, 78, 15, 0, 0, TAU);
    g.fillStyle = RG(g, 0, -22, 5, 80, [[0, '#eaffd0'], [0.35, liquid], [1, '#1f8a2a']]); g.shadowColor = liquid; g.shadowBlur = 30; g.fill(); g.restore();
    [[-40, -26, 7], [-12, -20, 5], [20, -28, 9], [45, -22, 4]].forEach(([a, b, r], i) => {
      const ph = (t * 1.3 + i * 0.37) % 1; g.beginPath(); g.arc(a, b, r * (0.4 + ph * 0.8), 0, TAU); g.fillStyle = `rgba(230,255,210,${0.9 - ph * 0.6})`; g.fill();
    });
    for (let i = 0; i < 9; i++) {
      const ph = (t * 0.25 + i / 9) % 1, by = -40 - ph * 170, bx = Math.sin(ph * 6 + i) * 18 - 10 + i * 3;
      g.beginPath(); g.arc(bx, by, 4 + ph * 12, 0, TAU); g.fillStyle = `rgba(170,255,150,${0.5 * (1 - ph)})`; g.fill();
    }
    g.restore();
  }
  /* Caldero 3D: fuego y burbujas animados en 2D alrededor del modelo. */
  function cauldron3d(g, cx, cy, k, liquid, t) {
    g.save(); g.translate(cx, cy); g.scale(k, k);
    g.fillStyle = RG(g, 0, 30, 10, 140, [[0, 'rgba(255,140,40,.4)'], [1, 'rgba(255,140,40,0)']]); g.beginPath(); g.arc(0, 30, 140, 0, TAU); g.fill();
    [-34, 0, 34].forEach((f, i) => {
      const fl = Math.sin(t * 9 + i * 2) * 6;
      g.fillStyle = LG(g, 0, 118, 0, 70, [[0, '#ff4d00'], [0.6, '#ffb300'], [1, '#fff3a0']]);
      g.beginPath(); g.moveTo(f - 20, 118); g.quadraticCurveTo(f - 15, 92, f, 66 - (i % 2) * 10 + fl); g.quadraticCurveTo(f + 15, 92, f + 20, 118); g.fill();
    });
    g.fillStyle = RG(g, 0, -26, 4, 110, [[0, liquid + '88'], [1, liquid + '00']]); g.beginPath(); g.arc(0, -26, 110, 0, TAU); g.fill();
    const big = k * (g.getTransform().a || 1) > 0.9;
    const img = M3().get(10, { color: liquid, res: big ? 768 : 320 });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const S = 180;
    g.drawImage(img, -S * 0.75, -4 - S * 0.75, S * 1.5, S * 1.5);
    [[-40, -28, 7], [-12, -22, 5], [20, -30, 9], [45, -24, 4]].forEach(([a, b, r], i) => {
      const ph = (t * 1.3 + i * 0.37) % 1; g.beginPath(); g.arc(a, b, r * (0.4 + ph * 0.8), 0, TAU); g.fillStyle = `rgba(230,255,210,${0.9 - ph * 0.6})`; g.fill();
    });
    for (let i = 0; i < 9; i++) {
      const ph = (t * 0.25 + i / 9) % 1, by = -44 - ph * 170, bx = Math.sin(ph * 6 + i) * 18 - 10 + i * 3;
      g.beginPath(); g.arc(bx, by, 4 + ph * 12, 0, TAU); g.fillStyle = `rgba(170,255,150,${0.5 * (1 - ph)})`; g.fill();
    }
    g.restore();
  }
  function tree(g, x, y, k, pal) {
    g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x, y + 4, 18 * k, 5 * k, 0, 0, TAU); g.fill();
    g.fillStyle = '#4a2f1a'; g.fillRect(x - 3 * k, y - 10 * k, 6 * k, 14 * k);
    pal.forEach((cl, l) => { g.fillStyle = cl; g.beginPath(); g.moveTo(x, y - (64 - l * 14) * k); g.lineTo(x - (26 - l * 5) * k, y - (18 + l * 14) * k); g.lineTo(x + (26 - l * 5) * k, y - (18 + l * 14) * k); g.closePath(); g.fill(); });
  }
  function witch(g, cx, cy, r) {
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.moveTo(cx - r * 0.36, cy + r * 0.8); g.lineTo(cx, cy + r * 1.36); g.lineTo(cx + r * 0.36, cy + r * 0.8); g.fill();
    g.beginPath(); g.arc(cx, cy, r * 0.82, 0, TAU); g.fillStyle = LG(g, 0, cy - r, 0, cy + r, [[0, '#ffd9b8'], [1, '#f0a878']]); g.fill();
    g.fillStyle = '#ff9fbf'; g.beginPath(); g.arc(cx - r * 0.42, cy + r * 0.3, r * 0.13, 0, TAU); g.arc(cx + r * 0.42, cy + r * 0.3, r * 0.13, 0, TAU); g.fill();
    g.fillStyle = '#2a1545'; g.beginPath(); g.moveTo(cx - r * 1.05, cy - r * 0.18); g.lineTo(cx + r * 1.05, cy - r * 0.18); g.lineTo(cx + r * 0.2, cy - r * 1.6);
    g.quadraticCurveTo(cx, cy - r * 1.85, cx - r * 0.25, cy - r * 1.35); g.closePath(); g.fill();
    g.fillStyle = '#ffd34a'; g.fillRect(cx - r * 0.55, cy - r * 0.38, r * 1.1, r * 0.18);
    g.fillStyle = '#2a1545'; g.beginPath(); g.arc(cx - r * 0.28, cy + r * 0.12, r * 0.1, 0, TAU); g.arc(cx + r * 0.28, cy + r * 0.12, r * 0.1, 0, TAU); g.fill();
    g.strokeStyle = '#a0402a'; g.lineWidth = r * 0.07; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy + r * 0.32, r * 0.18, 0.2, Math.PI - 0.2); g.stroke();
  }
  function castle(g, cx, cy, s) {
    g.fillStyle = '#e8e0f8';
    g.fillRect(cx - s * 0.42, cy - s * 0.3, s * 0.84, s * 0.6);
    g.fillRect(cx - s * 0.55, cy - s * 0.55, s * 0.28, s * 0.85); g.fillRect(cx + s * 0.27, cy - s * 0.55, s * 0.28, s * 0.85);
    g.fillStyle = '#7a4fd0';
    g.beginPath(); g.moveTo(cx - s * 0.6, cy - s * 0.55); g.lineTo(cx - s * 0.41, cy - s * 0.95); g.lineTo(cx - s * 0.22, cy - s * 0.55); g.fill();
    g.beginPath(); g.moveTo(cx + s * 0.22, cy - s * 0.55); g.lineTo(cx + s * 0.41, cy - s * 0.95); g.lineTo(cx + s * 0.6, cy - s * 0.55); g.fill();
    g.fillStyle = '#4b2a85'; rr(g, cx - s * 0.12, cy - s * 0.05, s * 0.24, s * 0.35, [s * 0.12, s * 0.12, 0, 0]); g.fill();
  }

  root.PR = root.PR || {};
  root.PR.Art = {
    TAU, FONT_T, FONT_B, COLORS, NAMES, LG, RG, rr, gloss, sparkle, PIECES, flask, orb, cat, web, ice, stone, stripes, is3d: () => !!M3(),
    setScale, sprite, blit, drawPiece, goldFrame, panel, text, wrap, button3d, roundBtn, heart, coin, star, lock, gear,
    pauseIcon, closeIcon, speaker, note, spoon, fire, broom, gift, home, retry, play, check, cauldron, tree, witch, castle,
  };
})(window);
