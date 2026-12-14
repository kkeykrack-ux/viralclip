// VIRALCLIP AI — interfaz (SPA sin dependencias). Todo el texto del usuario se escapa con esc().
import { LEGAL, LEGAL_UPDATED } from './legal.js';

const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const state = { user: null, config: null, poll: null, pendingFile: null, homeObserver: null, newFile: null };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => {
  s = Math.max(0, Number(s) || 0);
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};
const parseTime = (v) => {
  const t = String(v).trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = t.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const h = t.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (h) return Number(h[1]) * 3600 + Number(h[2]) * 60 + Number(h[3]);
  return NaN;
};
const fmtDur = (s) => ((s = Math.round(s)), s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s} s`);
const fmtDate = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtMB = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`);

async function api(method, url, body) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Error ${r.status}`);
    e.status = r.status; e.code = data.code;
    if (r.status === 401 && state.user) { state.user = null; renderNav(); }
    throw e;
  }
  return data;
}

function toast(msg, isErr = false) {
  const t = document.createElement('div');
  t.className = `toast${isErr ? ' err' : ''}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 5000);
}

function confirmBox(title, text, okLabel = 'Confirmar', danger = true) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="mt"><h3 id="mt">${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="actions"><button class="btn ghost" data-v="0">Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(okLabel)}</button></div></div>`;
    m.hidden = false;
    const done = (v) => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    m.onclick = (e) => { if (e.target === m) done(false); const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1'); };
    m.querySelector('[data-v="1"]').focus();
  });
}

// Modal con formulario. onSubmit(form) puede lanzar un error (se muestra) o devolver true para cerrar.
function formBox(title, inner, okLabel, onSubmit, wide = false) {
  const m = $('#modal');
  m.innerHTML = `<form class="card${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mt" novalidate>
    <h3 id="mt">${esc(title)}</h3>${inner}<p class="err" id="merr"></p>
    <div class="actions"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">${esc(okLabel)}</button></div></form>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  m.onclick = (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); };
  const f = m.querySelector('form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = f.querySelector('.btn.primary');
    b.disabled = true; $('#merr').textContent = '';
    try { if (await onSubmit(f)) close(); } catch (err) { $('#merr').textContent = err.message; } finally { b.disabled = false; }
  };
  f.querySelector('input,textarea')?.focus();
}

function renderNav() {
  const r = location.hash.split('?')[0];
  const on = (h) => (r === h ? ' class="on"' : '');
  $('#nav').innerHTML = state.user
    ? `<a href="#/panel"${on('#/panel')}>Inicio</a><a href="#/proyectos"${on('#/proyectos')}>Proyectos</a><a href="#/estilos"${on('#/estilos')}>Subtítulos</a><a href="#/planes"${on('#/planes')}>Planes</a><a href="#/cuenta"${on('#/cuenta')}>Cuenta</a>${state.user.isAdmin ? `<a href="#/admin"${on('#/admin')}>Admin</a>` : ''}`
    : `<a href="#/planes"${on('#/planes')}>Planes</a><a href="#/entrar"${on('#/entrar')}>Entrar</a><a class="btn primary sm" href="#/registro">Empezar gratis</a>`;
  $('#nav .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

// Menú lateral de la cuenta (computadora). En el teléfono se usa la barra superior.
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  subs: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 15h4M14 15h3M7 11h10"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  upload: '<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
const YT_ICON = '<svg class="yt" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';

function renderSide() {
  const side = $('#side');
  if (!state.user) { side.innerHTML = ''; $('#appbar').innerHTML = ''; delete $('#appbar').dataset.key; return; }
  const u = state.user, r = location.hash.split('?')[0];
  const on = (...h) => (h.includes(r) || h.some((x) => x.endsWith('/') && r.startsWith(x)) ? ' class="on"' : '');
  const L = u.limits, used = u.usage?.videos ?? 0;
  const next = new Date(); next.setMonth(next.getMonth() + 1, 1);
  side.innerHTML = `<a class="brand" href="#/panel"><img src="/logo.svg" alt="" width="30" height="30"><span>VIRALCLIP <b>AI</b></span></a>
    <nav>
      <a href="#/panel"${on('#/panel', '#/nuevo')}>${icon('home')}Inicio</a>
      <a href="#/proyectos"${on('#/proyectos', '#/proyecto/')}>${icon('grid')}Mis proyectos</a>
      <a href="#/estilos"${on('#/estilos')}>${icon('subs')}Subtítulos</a>
      <span class="grp">Cuenta</span>
      <a href="#/planes"${on('#/planes')}>${icon('star')}Planes</a>
      <a href="#/cuenta"${on('#/cuenta')}>${icon('user')}Cuenta</a>
      ${u.isAdmin ? `<a href="#/admin"${on('#/admin')}>${icon('gear')}Admin</a>` : ''}</nav>
    ${L ? `<div class="use"><b>Plan ${esc(u.planName)}</b><span>Videos este mes: ${used} de ${L.videosPerMonth}</span>
      <div class="track"><div class="fill" style="width:${Math.min(100, (used / L.videosPerMonth) * 100)}%"></div></div>
      <small>Se reinicia el ${next.toLocaleDateString('es', { day: 'numeric', month: 'long' })}</small>
      ${u.plan === 'free' ? '<a class="btn sm" href="#/planes">Mejorar a Pro</a>' : ''}</div>` : ''}`;
  renderAppbar();
}

// Barra superior del panel: buscador de proyectos y usuario. No se repinta en cada página (no pierde el foco).
function renderAppbar() {
  const bar = $('#appbar'), u = state.user;
  const key = `${u.id}|${u.name}`;
  if (bar.dataset.key !== key || !$('#q')) {
    bar.dataset.key = key;
    bar.innerHTML = `<label class="search">${icon('search')}<input id="q" type="search" placeholder="Buscar proyectos..." aria-label="Buscar proyectos" autocomplete="off"></label>
      <a class="me" href="#/cuenta"><span>${esc(u.name)}</span><span class="av">${esc((u.name || '?')[0].toUpperCase())}</span></a>`;
    $('#q').oninput = (e) => {
      state.q = e.target.value;
      if (!location.hash.startsWith('#/proyectos')) location.hash = '#/proyectos';
      else state.onSearch?.();
    };
  }
  const q = $('#q');
  if (!location.hash.startsWith('#/proyectos')) { q.value = ''; state.q = ''; }
}

// ---------------- Portada ----------------
const DEMO_CLIPS = [
  ['Humor', 94, 'Se le escapó en pleno directo', 'NADIE ESPERABA <i>ESO</i>', 'c1'],
  ['Momento clave', 91, 'La frase que lo cambió todo', 'ESTO LO <i>CAMBIA</i> TODO', 'c2'],
  ['Drama', 88, 'La discusión que nadie vio venir', '¿EN SERIO <i>DIJISTE</i> ESO?', 'c3'],
  ['Consejo', 85, 'El truco que nadie te cuenta', 'HAZLO <i>ASÍ</i>', 'c4'],
  ['Historia', 82, 'Así empezó todo', 'Y ENTONCES <i>PASÓ</i>', 'c5'],
];
const DEMO_TABS = [
  ['clips', 'Clips con IA'],
  ['track', 'Seguir a quien habla'],
  ['subs', 'Subtítulos'],
];

function demoPane(id) {
  if (id === 'clips') {
    return `<div class="demo-clips">${DEMO_CLIPS.map(([cat, score, title, cap, cls], i) => `
      <div class="dclip ${cls}" style="--d:${i * 90}ms"><div class="dvid"><span class="score">${score}</span><span class="person"></span>
        <span class="dcap">${cap}</span></div><b>${esc(title)}</b><span class="chip">${esc(cat)}</span></div>`).join('')}</div>`;
  }
  if (id === 'track') {
    return `<div class="demo-track"><div class="wide"><span class="person walker"></span><span class="frame"></span><span class="lbl">Video original 16:9</span></div>
      <div class="arrow">→</div><div class="tall"><span class="person"></span><span class="lbl">Clip 9:16</span></div></div>`;
  }
  return `<div class="demo-subs"><div class="tall"><span class="person"></span><p class="karaoke">${['ESTO', 'ES', 'LO', 'QUE', 'NADIE', 'TE', 'CUENTA'].map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ')}</p></div>
    <ul><li><b>Palabra por palabra</b> sincronizados con la voz</li><li><b>Varios estilos</b>: karaoke, clásico, en mayúsculas</li><li><b>Arriba, centro o abajo</b>, donde se lean mejor</li></ul></div>`;
}

function dropBar(id) {
  return `<label class="dropbar" for="${id}"><span class="ico">▲</span><span class="txt"><span class="long">Arrastra tu video aquí o <u>elige un archivo</u></span><span class="short">Elige tu video</span></span>
    <span class="btn primary">Obtener clips</span><input id="${id}" type="file" accept="video/*" hidden></label>`;
}

function askSignup(file) {
  state.pendingFile = file;
  const m = $('#modal');
  m.innerHTML = `<div class="card signup" role="dialog" aria-modal="true" aria-labelledby="mt">
    <h3 id="mt">Crea tu cuenta gratis para obtener tus clips</h3>
    <p class="muted small">Tu video <b>${esc(file.name)}</b> se subirá en cuanto entres. Sin tarjeta de crédito.</p>
    <a class="btn primary" href="#/registro" data-go>Crear cuenta con correo</a>
    <a class="btn ghost" href="#/entrar" data-go>Ya tengo cuenta</a>
    <p class="small muted" style="margin:14px 0 0;text-align:center">Al continuar aceptas los <a href="#/terminos" target="_blank">Términos</a> y la <a href="#/privacidad" target="_blank">Privacidad</a>.</p></div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') { state.pendingFile = null; close(); } };
  document.addEventListener('keydown', onKey);
  m.onclick = (e) => { if (e.target === m) { state.pendingFile = null; close(); } else if (e.target.closest('[data-go]')) close(); };
  m.querySelector('.btn.primary').focus();
}

function viewHome() {
  if (state.user) return (location.hash = '#/panel');
  view.innerHTML = `
  <section class="hero2">
    <span class="chip">Para TikTok · YouTube Shorts · Instagram Reels</span>
    <h1>Convierte cualquier video en <span class="pill">clips virales</span> en minutos</h1>
    <p class="lead">Sube un video largo y la IA encuentra los momentos de humor, drama y las frases clave, los pasa a vertical siguiendo a la persona y les pone subtítulos. Tú solo publicas.</p>
    ${dropBar('hfile')}
    <p class="small muted">Gratis: 3 videos al mes · sin tarjeta</p>
  </section>
  <section class="demo" aria-label="Así funciona">
    <div class="tabs" role="tablist">${DEMO_TABS.map(([id, t], i) => `<button role="tab" data-tab="${id}" aria-selected="${i === 0}">${t}</button>`).join('')}</div>
    <div class="pane" id="pane">${demoPane('clips')}</div>
  </section>
  <section class="facts">
    <div><b>1:00–1:35</b><span>duración de cada clip</span></div>
    <div><b>9:16</b><span>en 720p o 1080p</span></div>
    <div><b>Automático</b><span>sube y se generan solos</span></div>
    <div><b>Español</b><span>títulos y textos listos</span></div>
  </section>
  <section class="steps">
    <div class="card"><h3><span class="n">1</span>Sube tu video</h3><p class="muted">Desde la computadora o el teléfono. MP4, MOV, WEBM y más.</p></div>
    <div class="card"><h3><span class="n">2</span>La IA elige los momentos</h3><p class="muted">Humor, drama, frases clave y lo que se le escapa a la persona, con puntuación.</p></div>
    <div class="card"><h3><span class="n">3</span>Descarga y publica</h3><p class="muted">Clips verticales en MP4 con subtítulos y texto para la publicación.</p></div>
  </section>
  <section class="features">
    <div class="card"><h3>Detección de momentos</h3><p>Lee la transcripción completa y elige los fragmentos con más gancho, con título y puntuación.</p></div>
    <div class="card"><h3>Sigue a la persona</h3><p>Detecta las caras y mueve el encuadre con suavidad; sin personas, muestra el plano completo.</p></div>
    <div class="card"><h3>Subtítulos automáticos</h3><p>Grandes, legibles y sincronizados palabra por palabra, quemados en el video.</p></div>
    <div class="card"><h3>Texto para publicar</h3><p>Título, descripción y hashtags en español para cada clip.</p></div>
  </section>
  <section class="cta-end card">
    <h2>Tu próximo clip viral ya está en tus videos</h2>
    <p class="muted">Empieza gratis y mira qué encuentra la IA.</p>
    <a class="btn primary" href="#/registro">Crear cuenta gratis</a>
  </section>`;

  // Pestañas de la demostración: cambian solas cada 5 s hasta que la persona toca una.
  const tabs = [...view.querySelectorAll('[data-tab]')];
  let idx = 0, auto = true;
  const show = (i) => {
    idx = i;
    tabs.forEach((t, j) => t.setAttribute('aria-selected', String(j === i)));
    $('#pane').innerHTML = demoPane(tabs[i].dataset.tab);
  };
  tabs.forEach((t, i) => { t.onclick = () => { auto = false; show(i); }; });
  const timer = setInterval(() => {
    if (!document.body.contains(tabs[0])) return clearInterval(timer);
    if (auto && document.visibilityState === 'visible') show((idx + 1) % tabs.length);
  }, 5000);

  const take = (file) => file && askSignup(file);
  for (const bar of view.querySelectorAll('.dropbar')) {
    bar.ondragover = (e) => { e.preventDefault(); bar.classList.add('over'); };
    bar.ondragleave = () => bar.classList.remove('over');
    bar.ondrop = (e) => { e.preventDefault(); bar.classList.remove('over'); take(e.dataTransfer.files[0]); };
    bar.querySelector('input').onchange = (e) => take(e.target.files[0]);
  }

  // Barra fija abajo cuando la principal ya no se ve.
  const dock = $('#dock');
  dock.innerHTML = dropBar('dfile');
  const dbar = dock.querySelector('.dropbar');
  dbar.ondragover = (e) => { e.preventDefault(); dbar.classList.add('over'); };
  dbar.ondragleave = () => dbar.classList.remove('over');
  dbar.ondrop = (e) => { e.preventDefault(); dbar.classList.remove('over'); take(e.dataTransfer.files[0]); };
  dbar.querySelector('input').onchange = (e) => take(e.target.files[0]);
  const io = new IntersectionObserver(([en]) => { dock.hidden = en.isIntersecting || !document.body.classList.contains('home'); });
  io.observe(view.querySelector('.hero2 .dropbar'));
  state.homeObserver = io;
}

// ---------------- Autenticación ----------------
function viewAuth(mode) {
  if (state.user) return (location.hash = '#/panel');
  const reg = mode === 'registro';
  view.innerHTML = `<div class="auth"><div class="card">
    <h2>${reg ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}</h2>
    <p class="muted">${reg ? 'Empieza gratis, sin tarjeta.' : 'Entra para ver tus proyectos.'}</p>
    ${state.pendingFile ? `<p class="notice info small">Tu video <b>${esc(state.pendingFile.name)}</b> se subirá en cuanto entres.</p>` : ''}
    <form id="f" novalidate>
      ${reg ? '<div class="field"><label for="name">Nombre</label><input id="name" name="name" autocomplete="name" required maxlength="80"></div>' : ''}
      <div class="field"><label for="email">Correo electrónico</label><input id="email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="password">Contraseña</label><input id="password" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="8" required>
        ${reg ? '<p class="muted small" style="margin:6px 0 0">Mínimo 8 caracteres.</p>' : ''}
        ${!reg && state.config.mail ? '<p class="small" style="margin:8px 0 0;text-align:right"><a href="#/recuperar">¿Olvidaste tu contraseña?</a></p>' : ''}</div>
      ${reg ? '<label class="check field"><input type="checkbox" name="acceptTerms" required> <span>Acepto los <a href="#/terminos" target="_blank">Términos</a> y la <a href="#/privacidad" target="_blank">Política de privacidad</a></span></label>' : ''}
      <p class="err" id="ferr"></p>
      <button class="btn primary" style="width:100%">${reg ? 'Crear cuenta' : 'Entrar'}</button>
    </form>
    <p class="muted small" style="margin:16px 0 0;text-align:center">${reg ? '¿Ya tienes cuenta? <a href="#/entrar">Entrar</a>' : '¿No tienes cuenta? <a href="#/registro">Regístrate gratis</a>'}</p>
  </div></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button');
    const body = Object.fromEntries(new FormData(e.target));
    if (reg) {
      body.acceptTerms = e.target.acceptTerms.checked;
      if (!body.acceptTerms) { $('#ferr').textContent = 'Debes aceptar los Términos y la Política de privacidad.'; return; }
    }
    b.disabled = true; $('#ferr').textContent = '';
    try {
      const r = await api('POST', `/api/auth/${reg ? 'register' : 'login'}`, body);
      state.user = r.user; renderNav();
      location.hash = '#/panel';
    } catch (err) { $('#ferr').textContent = err.message; } finally { b.disabled = false; }
  };
}

function viewForgot() {
  if (!state.config.mail) { view.innerHTML = '<div class="card empty">La recuperación por correo no está disponible. Contacta con soporte.</div>'; return; }
  view.innerHTML = `<div class="auth"><div class="card"><h2>Recupera tu contraseña</h2>
    <p class="muted">Te enviaremos un enlace para crear una nueva. Caduca en 1 hora.</p>
    <form id="f" novalidate><div class="field"><label for="email">Correo electrónico</label><input id="email" name="email" type="email" autocomplete="email" required></div>
    <p class="err" id="ferr"></p><button class="btn primary" style="width:100%">Enviar enlace</button></form>
    <p class="muted small" style="margin:16px 0 0;text-align:center"><a href="#/entrar">Volver a entrar</a></p></div></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button');
    b.disabled = true; $('#ferr').textContent = '';
    try {
      await api('POST', '/api/auth/forgot', { email: e.target.email.value });
      e.target.outerHTML = '<p class="notice info">Si existe una cuenta con ese correo, te enviamos un enlace. Revisa también la carpeta de spam.</p>';
    } catch (err) { $('#ferr').textContent = err.message; b.disabled = false; }
  };
}

function viewReset(token) {
  view.innerHTML = `<div class="auth"><div class="card"><h2>Nueva contraseña</h2>
    <form id="f" novalidate><div class="field"><label for="password">Nueva contraseña</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="field"><label for="password2">Repítela</label><input id="password2" name="password2" type="password" autocomplete="new-password" required></div>
    <p class="err" id="ferr"></p><button class="btn primary" style="width:100%">Guardar y entrar</button></form></div></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value !== f.password2.value) { $('#ferr').textContent = 'Las contraseñas no coinciden.'; return; }
    const b = f.querySelector('button');
    b.disabled = true; $('#ferr').textContent = '';
    try {
      const r = await api('POST', '/api/auth/reset', { token, password: f.password.value });
      state.user = r.user; renderNav(); toast('Contraseña actualizada.');
      location.hash = '#/panel';
    } catch (err) { $('#ferr').textContent = err.message; b.disabled = false; }
  };
}

async function viewVerify(token) {
  view.innerHTML = '<div class="auth"><div class="card" style="text-align:center"><h2>Confirmando tu correo…</h2><span class="spin"></span></div></div>';
  try {
    await api('POST', '/api/auth/verify', { token });
    if (state.user) state.user.emailVerified = true;
    view.innerHTML = `<div class="auth"><div class="card" style="text-align:center"><h2>¡Correo confirmado!</h2>
      <p class="muted">Ya puedes subir tus videos y crear clips.</p>
      <a class="btn primary" href="${state.user ? '#/panel' : '#/entrar'}">${state.user ? 'Ir a mi panel' : 'Entrar'}</a></div></div>`;
  } catch (err) {
    view.innerHTML = `<div class="auth"><div class="card" style="text-align:center"><h2>No se pudo confirmar</h2>
      <p class="muted">${esc(err.message)}</p><a class="btn ghost" href="#/panel">Ir a mi panel</a></div></div>`;
  }
}

// ---------------- Panel ----------------
// Firma de una tarjeta de clip: si cambia, la tarjeta se vuelve a pintar (incluye el % mientras se genera).
const clipSig = (c) => `${c.status}|${c.renderedAt || ''}|${c.status === 'rendering' || c.status === 'queued' ? c.statusDetail || '' : ''}|${(c.publications || []).map((x) => `${x.id}:${x.status}:${x.detail}`).join(',')}`;

const STATUS = {
  queued: ['En cola', 'warn'], analyzing: ['Analizando', 'warn'], ready: ['Listo', 'ok'], error: ['Error', 'err'], live: ['● En directo', 'livechip'],
};
const LAYOUT_INFO = {
  track: ['Seguir a quien habla', 'Pantalla completa. Encuadra a la persona que está hablando y la sigue.'],
  fit: ['Plano completo', 'Casi toda la escena, con bandas desenfocadas arriba y abajo.'],
  blur: ['Fondo desenfocado', 'El video entero, sin recortar, con bandas desenfocadas.'],
  crop: ['Recortar centro', 'Pantalla completa con el centro del video, sin seguir a nadie.'],
};
const PRESETS = [
  ['Podcast', '🎙', { layout: 'track', captionStyle: 'karaoke', length: 'auto' }],
  ['Tutorial', '📚', { layout: 'track', captionStyle: 'limpio', length: 'long' }],
  ['Gaming', '🎮', { layout: 'crop', captionStyle: 'gamer', length: 'short' }],
  ['Noticias', '📰', { layout: 'track', captionStyle: 'impacto', length: 'auto' }],
  ['Deportes', '⚽', { layout: 'track', captionStyle: 'bestia', length: 'short' }],
];

// Abre la pantalla de ajustes ("Obtener clips") con el video elegido.
function startNew(file, preset = null) {
  if (!file) return;
  state.newFile = { file, preset };
  location.hash = '#/nuevo';
}

const fmtAgo = (ms) => {
  const d = Math.floor((Date.now() - ms) / 864e5);
  if (d < 1) { const h = Math.floor((Date.now() - ms) / 36e5); return h < 1 ? 'hace un momento' : `hace ${h} h`; }
  return d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : fmtDate(ms);
};
const fmtClock = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const fmtHours = (s) => (s >= 3600 ? `${(s / 3600).toFixed(1).replace('.', ',')} h` : `${Math.round(s / 60)} min`);
const PTABS = [['all', 'Todos'], ['ready', 'Listos'], ['busy', 'Procesando']];
const isBusy = (p) => p.status === 'queued' || p.status === 'analyzing' || p.status === 'live';
const tabFilter = (tab) => (p) => tab === 'all' || (tab === 'ready' ? p.status === 'ready' : isBusy(p) || p.status === 'error');
const tabsHtml = (tab) => `<div class="ptabs" role="tablist">${PTABS.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${n}</button>`).join('')}</div>`;

async function viewDashboard() {
  if (!state.user) return (location.hash = '#/entrar');
  const [{ user }, { projects }, stats] = await Promise.all([api('GET', '/api/me'), api('GET', '/api/projects'), api('GET', '/api/stats')]);
  state.user = user;
  renderSide();
  // Video elegido en la portada antes de crear la cuenta: pasa directo a los ajustes.
  if (state.pendingFile) { const f = state.pendingFile; state.pendingFile = null; return startNew(f); }
  const L = user.limits, yt = state.config.youtube, ok = user.emailVerified;
  const up = (n, txt) => (n > 0 ? `<em>▲ ${txt}</em>` : '<em class="z">Sin cambios esta semana</em>');
  view.innerHTML = `
  ${ok ? '' : `<div class="card notice" id="verify"><div><b>Confirma tu correo para subir videos.</b>
    <span class="muted small">Te enviamos un enlace a ${esc(user.email)}. Revisa también la carpeta de spam.</span></div>
    <button class="btn ghost" id="resend">Reenviar correo</button></div>`}
  <section class="card hello" id="hello">
    <h2>Hola, ${esc(user.name.split(' ')[0])} 👋</h2>
    <p class="muted">Convierte un video largo en clips virales listos para TikTok, Reels y Shorts.</p>
    <form class="newrow" id="ytform" novalidate>
      <label class="linkbox${yt ? '' : ' off'}">${YT_ICON}<input id="yturl" type="url" inputmode="url" placeholder="Pega un enlace: YouTube, TikTok, Facebook, Instagram, Twitch, Kick…" aria-label="Enlace del video o del directo" ${yt && ok ? '' : 'disabled'}></label>
      <button type="button" class="btn${ok ? '' : ' locked'}" id="drop">${icon('upload')}Subir archivo</button>
      <button class="btn primary" id="ytgo" ${yt && ok ? '' : 'disabled'}>Obtener clips</button>
      <input id="file" type="file" accept="video/*" hidden>
    </form>
    ${yt ? '' : '<p class="small muted" style="margin:8px 0 0">Para usar enlaces de video hay que instalar <b>yt-dlp</b> en el servidor (ver README). Mientras tanto, sube el archivo.</p>'}
    <p class="small" id="yterr" role="alert" style="margin:6px 0 0"></p>
    <div class="presets">${PRESETS.map(([name, ico], i) => `<button type="button" class="preset" data-preset="${i}" aria-pressed="false"><span>${ico}</span>${esc(name)}</button>`).join('')}</div>
    <p class="small muted tip">Elige una plantilla (opcional) y pega un enlace o sube tu video. También puedes arrastrarlo aquí · MP4, MOV, WEBM… hasta ${fmtMB(L.maxUploadBytes)} y ${L.maxDurationSec / 60} min.</p>
  </section>
  <div class="dkpis">
    <div class="card"><small>Clips generados</small><b>${stats.clips}</b>${up(stats.clipsWeek, `${stats.clipsWeek} esta semana`)}</div>
    <div class="card"><small>Video analizado</small><b>${fmtHours(stats.seconds)}</b>${up(stats.secondsWeek, `${fmtHours(stats.secondsWeek)} esta semana`)}</div>
    <div class="card"><small>Puntuación media</small><b>${stats.avgScore ?? '—'}</b><em class="z">de 100 en potencial viral</em></div>
    <div class="card"><small>Clips listos para publicar</small><b>${stats.ready}</b>${up(stats.readyWeek, `${stats.readyWeek} esta semana`)}</div>
  </div>
  <div class="sec-title"><h3>Proyectos recientes</h3>${tabsHtml(state.ptab || 'all')}</div>
  <div id="plist"></div>`;

  let list = projects;
  const paint = () => {
    const tab = state.ptab || 'all', rows = list.filter(tabFilter(tab));
    view.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('#plist').innerHTML = rows.length ? `<div class="grid">${rows.slice(0, 8).map(projCard).join('')}</div>${rows.length > 8 ? '<p class="more"><a href="#/proyectos">Ver todos los proyectos →</a></p>' : ''}`
      : `<div class="card empty">${list.length ? 'No hay proyectos en esta pestaña.' : 'Aún no tienes proyectos. Pega un enlace o sube tu primer video para empezar.'}</div>`;
  };
  paint();
  view.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { state.ptab = b.dataset.tab; paint(); }; });
  // Mientras algo se procesa, solo se refresca la lista (no se borra lo que estés escribiendo).
  const refresh = async () => {
    try { list = (await api('GET', '/api/projects')).projects; paint(); } catch { /* reintenta */ }
    if (list.some(isBusy)) schedule(refresh, 3000);
  };
  if (list.some(isBusy)) schedule(refresh, 3000);

  if ($('#resend')) $('#resend').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('POST', '/api/auth/verify/resend');
      if (r.already) return route();
      toast('Correo enviado. Revisa tu bandeja de entrada.');
    } catch (err) { toast(err.message, true); }
    setTimeout(() => { e.target.disabled = false; }, 30000);
  };
  const hello = $('#hello'), input = $('#file');
  let preset = null;
  const pick = () => {
    if (!ok) return toast('Primero confirma tu correo con el enlace que te enviamos.', true);
    input.click();
  };
  $('#drop').onclick = pick;
  hello.ondragover = (e) => { e.preventDefault(); hello.classList.add('over'); };
  hello.ondragleave = (e) => { if (!hello.contains(e.relatedTarget)) hello.classList.remove('over'); };
  hello.ondrop = (e) => { e.preventDefault(); hello.classList.remove('over'); if (!ok) return pick(); startNew(e.dataTransfer.files[0], preset); };
  input.onchange = () => startNew(input.files[0], preset);
  view.querySelectorAll('[data-preset]').forEach((b) => {
    b.onclick = () => {
      const was = b.getAttribute('aria-pressed') === 'true';
      view.querySelectorAll('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', String(!was));
      preset = was ? null : PRESETS[b.dataset.preset][2];
    };
  });
  $('#ytform').onsubmit = async (e) => {
    e.preventDefault();
    const url = $('#yturl').value.trim(), btn = $('#ytgo');
    if (!url) return $('#yturl').focus();
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Abriendo…'; $('#yterr').textContent = '';
    try {
      const { video } = await api('POST', '/api/youtube/info', { url });
      state.newFile = { yt: video, url, preset };
      location.hash = '#/nuevo';
    } catch (err) {
      $('#yterr').innerHTML = `<span class="upload-err">${esc(err.message)}</span>`;
      btn.disabled = false; btn.textContent = 'Obtener clips';
    }
  };
}

async function viewProjects() {
  if (!state.user) return (location.hash = '#/entrar');
  const { projects } = await api('GET', '/api/projects');
  view.innerHTML = `<div class="sec-title"><h2>Mis proyectos</h2><a class="btn primary sm" href="#/panel">+ Nuevo video</a></div>
    <div class="sec-title">${tabsHtml(state.ptab || 'all')}<span class="small muted" id="pcount"></span></div>
    <div id="plist"></div>`;
  let list = projects;
  const paint = () => {
    const tab = state.ptab || 'all', q = (state.q || '').trim().toLowerCase();
    const rows = list.filter(tabFilter(tab)).filter((p) => !q || `${p.title} ${p.originalName || ''}`.toLowerCase().includes(q));
    view.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('#pcount').textContent = `${rows.length} ${rows.length === 1 ? 'proyecto' : 'proyectos'}${q ? ` con «${state.q.trim()}»` : ''}`;
    $('#plist').innerHTML = rows.length ? `<div class="grid">${rows.map(projCard).join('')}</div>`
      : `<div class="card empty">${list.length ? 'Ningún proyecto coincide.' : 'Aún no tienes proyectos. <a href="#/panel">Sube tu primer video</a>.'}</div>`;
  };
  paint();
  state.onSearch = paint;
  view.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { state.ptab = b.dataset.tab; paint(); }; });
  const refresh = async () => {
    try { list = (await api('GET', '/api/projects')).projects; paint(); } catch { /* reintenta */ }
    if (list.some(isBusy)) schedule(refresh, 3000);
  };
  if (list.some(isBusy)) schedule(refresh, 3000);
}

// Galería de todos los estilos de subtítulos; el elegido queda como predeterminado para los proyectos nuevos.
function viewStyles() {
  if (!state.user) return (location.hash = '#/entrar');
  const styles = state.config.captionStyles || {};
  const cur = () => localStorage.getItem('vc.style') || 'karaoke';
  view.innerHTML = `<div class="sec-title"><div><h2>Estilos de subtítulos</h2>
    <p class="muted" style="margin:0">${Object.keys(styles).length} plantillas. Toca una para usarla por defecto en tus próximos proyectos; también puedes cambiarla en cada clip.</p></div></div>
    <div class="styles big">${Object.entries(styles).map(([k, v]) => `<button class="stile" data-style="${esc(k)}"><span class="capx s-${esc(k)}">${capSample(k)}</span><b>${esc(v)}</b><small>Predeterminado</small></button>`).join('')}</div>`;
  const paint = () => view.querySelectorAll('[data-style]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === cur())));
  paint();
  view.querySelectorAll('[data-style]').forEach((b) => {
    b.onclick = () => { localStorage.setItem('vc.style', b.dataset.style); paint(); toast(`«${styles[b.dataset.style]}» será el estilo de tus próximos proyectos.`); };
  });
}

// ---------------- Ajustes antes de procesar ("Obtener clips") ----------------
// Muestra de cada estilo: cuántas palabras salen a la vez y cuál va resaltada (como en el video final).
const CAP_SAMPLE = ['esto', 'es', 'lo', 'que', 'nadie', 'te', 'cuenta'];
const CAP_SHOW = { karaoke: [3, 2], verde: [2, 1], resalte: [3, 2], morado: [3, 2], palabra: [1, 0], titular: [3, 2], manuscrito: [4, 2], clasico: [4, -1], caja: [4, -1], bestia: [2, 1], limpio: [4, 2], elegante: [4, 2] };
function capSample(style) {
  const [n, on] = CAP_SHOW[style] || [3, 2];
  return CAP_SAMPLE.slice(0, n).map((w, i) => `<span${i === on ? ' class="on"' : ''}>${w}</span>`).join(' ');
}

async function viewNew() {
  if (!state.user) return (location.hash = '#/entrar');
  if (!state.newFile) return (location.hash = '#/panel');
  const { user } = await api('GET', '/api/me');
  state.user = user;
  const L = user.limits, { file, preset, yt } = state.newFile;
  const lengths = state.config.clipLengths || { auto: '1:00 – 1:35 (recomendado)' };
  const styles = state.config.captionStyles || {};
  const set = { length: 'auto', layout: 'track', subtitles: true, captionStyle: styles[localStorage.getItem('vc.style')] ? localStorage.getItem('vc.style') : 'karaoke', captionPos: 'bottom', autoRender: true, ...(preset || {}) };
  const url = file ? URL.createObjectURL(file) : null;
  const live = Boolean(yt?.live);
  const liveOpts = (state.config.liveMinutes || [5, 10, 15, 30, 60]).filter((m) => m * 60 <= L.maxDurationSec);
  if (live) Object.assign(set, { liveMode: 'stream', liveMinutes: String(liveOpts.includes(10) ? 10 : liveOpts[liveOpts.length - 1] || 5) });
  let duration = live ? Number(set.liveMinutes) * 60 : yt ? yt.duration : 0;

  view.innerHTML = `
  <div class="cfg-head"><a class="back" href="#/panel" aria-label="Volver">←</a>
    <div><h2>${esc(yt ? yt.title : file.name.replace(/\.[^.]+$/, ''))}</h2><span class="muted small" id="vinfo">${live ? `<span class="live">● EN DIRECTO</span> ${esc(yt.site || 'YouTube')}${yt.channel ? ` · ${esc(yt.channel)}` : ''}` : yt ? `${esc(yt.site || 'YouTube')}${yt.channel ? ` · ${esc(yt.channel)}` : ''}${yt.duration ? ` · ${fmtDur(yt.duration)}` : ''}` : `${fmtMB(file.size)} · leyendo video…`}</span></div></div>
  <div class="cfg">
    <div class="cfg-main">
      ${live ? `<section class="card sec livesec"><h3><span class="live">● EN DIRECTO</span> Este video se está emitiendo ahora</h3>
        <div class="lmodes">
          <button class="lmode" data-lmode="stream"><b>⚡ Clips al instante <em>Recomendado</em></b><span class="muted small">Mientras el directo sigue, VIRALCLIP vigila cada segundo y te entrega cada momento épico en cuanto ocurre, ya generado.</span></button>
          <button class="lmode" data-lmode="block"><b>⏺ Grabar un tramo</b><span class="muted small">Graba los minutos que elijas y después saca todos los clips juntos.</span></button>
        </div>
        <div id="lstream"><ul class="small muted radar">
            <li>🔊 Escucha el sonido sin parar: gritos, aplausos, risas, peleas o un golazo se detectan al momento.</li>
            <li>🧠 La IA lee lo que se dice y decide si el momento es épico o viral (también confesiones, revelaciones y frases que se vuelven virales).</li>
            <li>⚡ Cada clip incluye lo que lo provoca y la reacción, y suele estar listo unos 20-40 s después de ocurrir.</li></ul>
          <p class="small muted" style="margin:8px 0 0">Graba hasta que termine el directo o lo detengas (máximo ${L.maxDurationSec / 60} min con tu plan)${L.maxClipsPerProject < 40 ? `. Se generan hasta ${L.maxClipsPerProject} clips con tu plan; los demás momentos quedan guardados` : ''}.</p></div>
        <div id="lblock"><label>Minutos a grabar</label>
          <div class="seg" data-k="liveMinutes">${liveOpts.map((m) => `<button data-v="${m}">${m} min</button>`).join('')}</div>
          ${liveOpts.length < 5 ? `<p class="small muted" style="margin:8px 0 0">Con Pro puedes grabar hasta 60 min. <a href="#/planes">Ver planes</a></p>` : ''}</div></section>` : ''}
      <section class="card sec"><h3>Modelo de IA</h3>
        <p class="muted small">VIRALCLIP IA lee la transcripción completa y elige los momentos con más gancho, con título y puntuación:</p>
        <div class="chips">${['Humor', 'Drama', 'Momento clave', 'Se le escapó', 'Revelación', 'Historia', 'Consejo', 'Frase citable'].map((c) => `<span class="chip">${c}</span>`).join('')}</div></section>
      <section class="card sec"><h3>Duración de los clips</h3>
        <div class="seg" data-k="length">${Object.entries(lengths).map(([k, v]) => `<button data-v="${k}">${esc(v)}</button>`).join('')}</div></section>
      <section class="card sec"${live ? ' hidden' : ''}><h3>Marco de tiempo</h3><p class="muted small">Procesa solo una parte del video (por ejemplo, sin la introducción).</p>
        <div class="range"><div><label for="from">Desde</label><input id="from" value="0:00" inputmode="decimal"></div>
          <div class="rbar"><div id="rfill"></div></div>
          <div><label for="to">Hasta</label><input id="to" value="" inputmode="decimal"></div></div></section>
      <section class="card sec"><div class="sec-h"><h3>Subtítulos</h3><label class="switch"><input type="checkbox" id="subs"><span></span></label></div>
        <div id="subopts"><div class="styles">${Object.entries(styles).map(([k, v]) => `<button class="stile" data-style="${k}"><span class="capx s-${k}">${capSample(k)}</span><b>${esc(v)}</b></button>`).join('')}</div>
        <div class="seg" data-k="captionPos"><button data-v="bottom">Abajo</button><button data-v="middle">Centro</button></div></div></section>
      <section class="card sec"><h3>Encuadre vertical</h3>
        <div class="layouts">${Object.entries(LAYOUT_INFO).map(([k, [name, desc]]) => `<button class="ltile" data-layout="${k}"><span class="mini l-${k}"><i></i></span><b>${name}${k === 'track' ? ' <em>Recomendado</em>' : ''}</b><span class="muted small">${desc}</span></button>`).join('')}</div></section>
      <section class="card sec"><div class="sec-h"><div><h3>Generar los clips automáticamente</h3><p class="muted small" style="margin:0">Al terminar el análisis se crean todos los clips, sin tocar nada.</p></div>
        <label class="switch"><input type="checkbox" id="auto"><span></span></label></div></section>
    </div>
    <aside class="cfg-side">
      <div class="pv" id="pv">${yt ? `<img class="bg" src="${esc(yt.thumbnail)}" alt=""><div class="fgwrap"><img class="fg" src="${esc(yt.thumbnail)}" alt=""></div>`
        : '<video class="bg" muted loop playsinline></video><div class="fgwrap"><video class="fg" muted loop playsinline></video></div>'}
        <p class="pv-cap"></p><span class="lbl">Vista previa</span></div>
      <ul class="sum" id="sum"></ul>
      <p class="err" id="verr"></p>
      <button class="btn primary big" id="getclips">Obtener clips</button>
      <div id="up" hidden><div class="progress"><div id="bar"></div></div><p class="small muted" id="uptxt"></p></div>
      <p class="small muted" style="margin:8px 0 0;text-align:center">Usará 1 de tus ${L.videosPerMonth} videos de este mes (llevas ${user.usage.videos}).</p>
    </aside>
  </div>`;

  const fg = view.querySelector('#pv .fg'), bg = view.querySelector('#pv .bg');
  if (url) {
    view.querySelectorAll('#pv video').forEach((v) => { v.src = url; });
    fg.addEventListener('timeupdate', () => { if (Math.abs(bg.currentTime - fg.currentTime) > 0.3) bg.currentTime = fg.currentTime; });
  }
  const err = (m) => { $('#verr').textContent = m; $('#getclips').disabled = Boolean(m); };

  const paint = () => {
    view.querySelectorAll('.seg').forEach((g) => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(set[g.dataset.k] === b.dataset.v))));
    view.querySelectorAll('[data-style]').forEach((b) => b.setAttribute('aria-pressed', String(set.captionStyle === b.dataset.style)));
    view.querySelectorAll('[data-lmode]').forEach((b) => b.setAttribute('aria-pressed', String(set.liveMode === b.dataset.lmode)));
    if (live) { $('#lstream').hidden = set.liveMode !== 'stream'; $('#lblock').hidden = set.liveMode !== 'block'; }
    view.querySelectorAll('[data-layout]').forEach((b) => b.setAttribute('aria-pressed', String(set.layout === b.dataset.layout)));
    $('#subs').checked = set.subtitles; $('#auto').checked = set.autoRender;
    $('#subopts').classList.toggle('off', !set.subtitles);
    const pv = $('#pv');
    pv.className = `pv l-${set.layout}${(fg.videoHeight || fg.naturalHeight) > (fg.videoWidth || fg.naturalWidth) ? ' portrait' : ''}`;
    const cap = pv.querySelector('.pv-cap');
    cap.className = `pv-cap capx s-${set.captionStyle} p-${set.captionPos}`;
    cap.hidden = !set.subtitles;
    cap.innerHTML = capSample(set.captionStyle);
    const from = parseTime($('#from').value) || 0, to = parseTime($('#to').value) || duration;
    if (duration) { $('#rfill').style.left = `${(from / duration) * 100}%`; $('#rfill').style.right = `${100 - (to / duration) * 100}%`; }
    $('#sum').innerHTML = [
      ...(live ? [['Directo', set.liveMode === 'stream' ? 'Clips al instante' : `Grabar ${set.liveMinutes} min`]] : []),
      ['Duración', lengths[set.length]],
      ...(live ? [] : [['Tramo', duration ? `${fmtTime(from).replace(/\.\d$/, '')} – ${fmtTime(to).replace(/\.\d$/, '')}` : '—']]),
      ['Subtítulos', set.subtitles ? `${styles[set.captionStyle] || set.captionStyle} · ${set.captionPos === 'middle' ? 'centro' : 'abajo'}` : 'No'],
      ['Encuadre', LAYOUT_INFO[set.layout][0]],
      ['Calidad', `${L.resolution}p${L.watermark ? ' con marca de agua' : ''}`],
    ].map(([k, v]) => `<li><span class="muted">${k}</span><b>${esc(v)}</b></li>`).join('');
  };
  view.querySelectorAll('.seg').forEach((g) => {
    g.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      set[g.dataset.k] = b.dataset.v;
      if (g.dataset.k === 'liveMinutes') { duration = Number(b.dataset.v) * 60; $('#to').value = fmtTime(duration).replace(/\.\d$/, ''); }
      paint();
    };
  });
  view.querySelectorAll('[data-style]').forEach((b) => { b.onclick = () => { set.captionStyle = b.dataset.style; set.subtitles = true; paint(); }; });
  view.querySelectorAll('[data-layout]').forEach((b) => { b.onclick = () => { set.layout = b.dataset.layout; paint(); }; });
  view.querySelectorAll('[data-lmode]').forEach((b) => { b.onclick = () => { set.liveMode = b.dataset.lmode; paint(); }; });
  $('#subs').onchange = (e) => { set.subtitles = e.target.checked; paint(); };
  $('#auto').onchange = (e) => { set.autoRender = e.target.checked; paint(); };
  ['#from', '#to'].forEach((id) => { $(id).oninput = paint; });

  if (file && file.size > L.maxUploadBytes) err(`El archivo pesa ${fmtMB(file.size)}; tu plan permite hasta ${fmtMB(L.maxUploadBytes)}.`);
  if (!user.emailVerified) err('Confirma tu correo (te enviamos un enlace) para poder subir videos.');
  if (yt) { $('#to').value = fmtTime(duration).replace(/\.\d$/, ''); }
  fg.onloadedmetadata = () => {
    duration = fg.duration || 0;
    $('#vinfo').textContent = `${fmtMB(file.size)} · ${fmtDur(duration)} · ${fg.videoWidth}×${fg.videoHeight}`;
    $('#to').value = fmtTime(duration).replace(/\.\d$/, '');
    if (duration > L.maxDurationSec) err(`El video dura ${Math.ceil(duration / 60)} min y tu plan permite hasta ${L.maxDurationSec / 60} min. Recórtalo o pásate a Pro.`);
    fg.play().catch(() => {}); bg.play().catch(() => {});
    paint();
  };
  if (file) fg.onerror = () => { $('#vinfo').textContent = `${fmtMB(file.size)} · sin vista previa en este navegador`; };
  paint();

  $('#getclips').onclick = () => {
    const from = parseTime($('#from').value), to = parseTime($('#to').value);
    if (Number.isNaN(from) || Number.isNaN(to)) return err('Escribe el tramo como minutos:segundos, por ejemplo 1:30.');
    if (duration && to - from < 10) return err('El tramo debe durar al menos 10 segundos.');
    const settings = { ...set, from: from || '', to: duration && to < duration - 1.5 ? to : '' };
    if (live) {
      settings.from = ''; settings.to = '';
      // Para avisar con una notificación cada vez que llegue un clip nuevo.
      if (set.liveMode === 'stream' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    }
    if (yt) createFromLink(state.newFile.url, settings); else uploadFile(file, settings);
  };
}

function projCard(p) {
  const [label, cls] = STATUS[p.status] || [p.status, ''];
  const n = p.clipCount;
  return `<a class="card proj" href="#/proyecto/${esc(p.id)}">
    <div class="th" ${p.thumb ? `style="background-image:url('${esc(p.thumb)}')"` : ''}>${p.status === 'ready' ? '' : `<span class="chip ${cls}">${isBusy(p) ? '<span class="spin"></span>' : ''}${label}</span>`}
      ${p.duration ? `<span class="dur">${fmtClock(p.duration)}</span>` : ''}</div>
    <div class="bd"><span class="t" title="${esc(p.title)}">${esc(p.title)}</span>
    <span class="meta"><span class="small muted"${p.expiresAt ? ` title="Plan Gratis: se borra el ${fmtDate(p.expiresAt)}"` : ''}>${n} ${n === 1 ? 'clip' : 'clips'} · ${fmtAgo(p.createdAt)}</span>
    ${p.bestScore != null ? `<span class="sc" title="Mejor puntuación viral">${p.bestScore}</span>` : ''}</span></div></a>`;
}

async function createFromLink(url, settings) {
  const btn = $('#getclips');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Creando proyecto…';
  try {
    const { project } = await api('POST', '/api/projects/link', { url, ...settings });
    state.newFile = null;
    if (state.user.usage) state.user.usage.videos++;
    location.hash = `#/proyecto/${project.id}`;
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Obtener clips';
    $('#verr').textContent = e.message; toast(e.message, true);
    if (e.code === 'quota') location.hash = '#/planes';
  }
}

function uploadFile(file, settings) {
  const btn = $('#getclips');
  btn.disabled = true;
  btn.textContent = 'Subiendo…';
  $('#up').hidden = false;
  $('#bar').style.width = '0%';
  $('#uptxt').textContent = `Subiendo ${file.name}…`;
  const fd = new FormData();
  for (const [k, v] of Object.entries(settings)) fd.append(k, String(v));
  fd.append('video', file);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/projects');
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const p = (e.loaded / e.total) * 100;
    $('#bar').style.width = `${p}%`;
    $('#uptxt').textContent = p < 100 ? `Subiendo ${file.name}… ${Math.round(p)}%` : 'Verificando el video…';
  };
  // Si la subida falla, el motivo queda escrito (no solo en un aviso que desaparece).
  const failUpload = (msg) => {
    btn.disabled = false; btn.textContent = 'Obtener clips';
    $('#bar').style.width = '0%';
    $('#uptxt').innerHTML = `<span class="upload-err">${esc(msg)}</span>`;
    toast(msg, true);
  };
  xhr.onload = () => {
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch { /* vacío */ }
    if (xhr.status === 201) { state.newFile = null; if (state.user.usage) state.user.usage.videos++; location.hash = `#/proyecto/${data.project.id}`; return; }
    failUpload(data.error || uploadErrorText(xhr.status));
    if (data.code === 'quota') location.hash = '#/planes';
  };
  xhr.onerror = () => failUpload('Se perdió la conexión durante la subida. Revisa tu internet y vuelve a intentarlo.');
  xhr.ontimeout = () => failUpload('La subida tardó demasiado y se canceló. Prueba con un video más corto o con mejor conexión.');
  xhr.timeout = 30 * 60e3;
  xhr.send(fd);
}

// Mensajes para errores que no vienen de VIRALCLIP (p. ej. del túnel o proxy que hay delante).
function uploadErrorText(status) {
  if (status === 413) return 'El archivo es demasiado grande para esta conexión. Con una dirección trycloudflare.com el máximo es 100 MB.';
  if ([502, 503, 504, 520, 521, 522, 523, 524, 530].includes(status)) return `El servidor no respondió a tiempo (error ${status}). Comprueba que la ventana de VIRALCLIP sigue abierta y vuelve a intentarlo.`;
  return `No se pudo subir (error ${status}).`;
}

// ---------------- Proyecto ----------------
const SOURCE = { ai: 'Elegido por IA', audio: 'Análisis de audio', manual: 'Manual', interval: 'Intervalo' };
let segmentStop = null;

// ---------- Galería de clips (vista principal del proyecto) ----------
const galSig = (c) => `${clipSig(c)}|${c.title}|${c.score}`;
const clipLen = (c) => { const d = Math.round(c.end - c.start); return `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`; };
function galleryCard(c, p, rank) {
  const done = c.status === 'done', busy = c.status === 'queued' || c.status === 'rendering';
  const pct = (c.statusDetail || '').match(/(\d+)%/);
  const media = done
    ? `<video src="${esc(c.file)}" preload="metadata" muted loop playsinline></video>`
    : `<video src="/api/projects/${esc(p.id)}/video#t=${c.start.toFixed(1)}" data-start="${c.start}" data-end="${c.end}" preload="none" muted playsinline${p.thumb ? ` poster="${esc(p.thumb)}"` : ''}></video>`;
  const state = busy ? `<div class="gstate"><span class="spin"></span>${c.status === 'queued' ? 'En cola' : `Generando${pct ? ` ${pct[1]}%` : '…'}`}</div>`
    : c.status === 'error' ? '<div class="gstate err">Error al generar</div>'
    : !done ? '<div class="gstate idle">Vista previa · sin generar</div>' : '';
  return `<div class="gclip${done ? ' done' : ''}" data-id="${esc(c.id)}" data-sig="${esc(galSig(c))}">
    <div class="gvid">${media}${state}
      ${c.score ? `<span class="score">${c.score}</span>` : ''}${rank === 0 && c.score ? '<span class="best">★ Más potencial</span>' : ''}
      <span class="dur">${clipLen(c)}</span></div>
    <b class="gt">${esc(c.title)}</b>
    <div class="gmeta">${c.ai?.category ? `<span class="chip">${esc(c.ai.category)}</span>` : ''}<span class="small muted">${fmtTime(c.start).replace(/\.\d$/, '')}</span></div>
    <div class="gact">
      ${done ? `<a class="ibtn" href="${esc(c.file)}?download=1" title="Descargar MP4">⬇ Descargar</a>`
        : busy ? '' : `<button class="ibtn primary" data-g="render">▶ Generar</button>`}
      <button class="ibtn" data-g="edit" title="Editar inicio, fin, subtítulos y formato">✂ Editar</button>
      ${done ? `<button class="ibtn primary wide" data-g="publish" title="Publicar en TikTok, YouTube, Instagram o Facebook">📤 Publicar en redes${(c.publications || []).some((x) => x.status === 'done') ? ' ✓' : ''}</button>` : ''}</div></div>`;
}
const byPotential = (clips) => [...clips].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.start - b.start);

function bindGallery(p) {
  const g = $('#gallery');
  if (!g || g.dataset.bound) return;
  g.dataset.bound = '1';
  // Al pasar el ratón (o tocar) se reproduce el clip; las vistas previas sin generar reproducen su tramo del video original.
  const play = (v) => {
    if (!v) return;
    if (v.dataset.start && (v.currentTime < Number(v.dataset.start) || v.currentTime >= Number(v.dataset.end))) v.currentTime = Number(v.dataset.start);
    v.play().catch(() => {});
  };
  g.addEventListener('mouseover', (e) => { const card = e.target.closest('.gclip'); if (card) play(card.querySelector('video')); });
  g.addEventListener('mouseout', (e) => { const card = e.target.closest('.gclip'); if (card && !card.contains(e.relatedTarget)) card.querySelector('video')?.pause(); });
  g.addEventListener('timeupdate', (e) => { const v = e.target; if (v.dataset?.end && v.currentTime >= Number(v.dataset.end)) v.currentTime = Number(v.dataset.start); }, true);
  g.addEventListener('click', async (e) => {
    const card = e.target.closest('.gclip');
    if (!card) return;
    const act = e.target.closest('[data-g]')?.dataset.g;
    if (act === 'edit') {
      setProjView('list');
      const el = document.querySelector(`#cliplist .clip[data-id="${CSS.escape(card.dataset.id)}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1600);
    } else if (act === 'publish') {
      const c = (await api('GET', `/api/projects/${p.id}`)).clips.find((x) => x.id === card.dataset.id);
      if (c) publishDialog(c, p);
    } else if (act === 'render') {
      e.target.disabled = true;
      try { await api('POST', `/api/clips/${card.dataset.id}/render`, {}); viewProject(p.id); } catch (err) {
        toast(err.message, true); e.target.disabled = false;
        if (err.status === 402 && state.user?.plan === 'free') location.hash = '#/planes';
      }
    } else if (e.target.closest('.gvid')) {
      const v = card.querySelector('video');
      if (v.paused) play(v); else v.pause();
    }
  });
}
function setProjView(mode) {
  state.projView = mode;
  try { localStorage.setItem('vc.projView', mode); } catch { /* sin almacenamiento */ }
  $('#gallery')?.toggleAttribute('hidden', mode !== 'grid');
  $('#workspace')?.toggleAttribute('hidden', mode !== 'list');
  document.querySelectorAll('#vmode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === mode)));
}

function processingCard(p) {
  const d = (p.statusDetail || '').toLowerCase();
  const yt = Boolean(p.sourceUrl);
  const stage = /descargando/.test(d) ? 0 : p.status === 'queued' && !yt ? 1 : /transcrib/.test(d) ? 2 : /eligiendo|intensidad|momentos/.test(d) ? 3 : yt && p.status === 'queued' ? 0 : 1;
  const rec = (d.match(/(\d+)%/) || [])[1];
  if (p.liveMode === 'stream') {
    const stg = /conectando|conectado|esperando la señal/.test(d) ? 0 : 1;
    const html = processingSteps(p, stg, ['Conectando con el directo', 'Grabando y vigilando cada segundo', 'Cada momento épico se convierte en clip al instante'],
      'Los clips aparecen en cuanto pasa algo épico (gritos, aplausos, peleas, revelaciones…), unos segundos después. Puedes salir de esta página.');
    return html.replace('<h3>Tu video se está procesando</h3>', '<h3><span class="live">● EN DIRECTO</span> Clips al instante</h3>')
      .replace(/<li class="[^"]*">(Generar los clips automáticamente|Los clips se generan cuando tú elijas)<\/li>/, '')
      .replace('</ol>', '</ol><button class="btn sm" id="stoplive" style="justify-self:start">■ Detener directo</button>');
  }
  if (p.live) {
    const stg = /grabando/.test(d) || p.status === 'queued' ? 0 : /transcrib/.test(d) ? 2 : /eligiendo|intensidad|momentos/.test(d) ? 3 : 1;
    return processingSteps(p, stg, [`Grabando el directo${rec ? ` (${rec}%)` : ''}`, 'Preparando el video', 'Transcribiendo el audio', 'Eligiendo los mejores momentos'], 'Puedes salir de esta página: la grabación y el análisis siguen en el servidor.');
  }
  const steps = [yt ? `Descargando de ${esc(p.sourceSite || 'internet')}${(d.match(/(\d+)%/) || [])[1] ? ` (${d.match(/(\d+)%/)[1]}%)` : ''}` : 'Video subido', 'Preparando el video', 'Transcribiendo el audio', 'Eligiendo los mejores momentos'];
  return processingSteps(p, stage, steps, 'Puedes salir de esta página: el análisis sigue en el servidor.');
}

function processingSteps(p, stage, steps, note) {
  const s = p.settings || {};
  const lengths = state.config.clipLengths || {}, styles = state.config.captionStyles || {};
  const tramo = s.from || s.to ? `${fmtTime(s.from || 0).replace(/\.\d$/, '')} – ${fmtTime(s.to || p.duration).replace(/\.\d$/, '')}` : 'Video completo';
  return `<div class="card processing">
    <div class="ph"><span class="spin big"></span><div><h3>Tu video se está procesando</h3><p class="muted small" style="margin:0">${esc(p.statusDetail || 'En cola…')}</p></div></div>
    <ol class="psteps">${steps.map((t, i) => `<li class="${i < stage ? 'done' : i === stage ? 'now' : ''}">${t}</li>`).join('')}
      <li class="${s.autoRender ? '' : 'skip'}">${s.autoRender ? 'Generar los clips automáticamente' : 'Los clips se generan cuando tú elijas'}</li></ol>
    <ul class="sum">${[
      ['Duración de clips', lengths[s.length] || '—'], [p.live ? 'Grabación' : 'Tramo', p.liveMode === 'stream' ? 'Hasta que termine el directo' : p.live ? `${Math.round(p.duration / 60)} min del directo` : tramo],
      ['Subtítulos', s.subtitles ? `${styles[s.captionStyle] || s.captionStyle} · ${s.captionPos === 'middle' ? 'centro' : 'abajo'}` : 'No'],
      ['Encuadre', LAYOUT_INFO[s.layout]?.[0] || '—'],
    ].map(([k, v]) => `<li><span class="muted">${k}</span><b>${esc(v)}</b></li>`).join('')}</ul>
    <p class="muted small" style="margin:0">${note}</p></div>`;
}

async function viewProject(id) {
  if (!state.user) return (location.hash = '#/entrar');
  let data;
  try { data = await api('GET', `/api/projects/${id}`); } catch (e) {
    view.innerHTML = `<div class="card empty">${esc(e.message)} <a href="#/panel">Volver</a></div>`; return;
  }
  const { project: p, clips } = data;
  const liveNow = p.status === 'live';
  const busy = p.status === 'queued' || p.status === 'analyzing' || (liveNow && !p.width);
  const existing = $('#player');
  const keepPlayer = existing && existing.dataset.id === p.id;

  const head = `<div class="proj-head">
    <div><a class="small muted" href="#/proyectos">← Mis proyectos</a><h2 style="margin-top:6px">${esc(p.title)}</h2>
      <p class="muted small" style="margin:0">${[p.duration && !liveNow ? fmtDur(p.duration) : '', p.width ? `${p.width}×${p.height}` : '', p.sizeBytes && !liveNow ? fmtMB(p.sizeBytes) : '',
        p.sourceUrl ? `<a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">${p.live ? `Directo de ${esc(p.sourceSite || 'YouTube')}` : esc(p.sourceSite || 'YouTube')}</a>` : '', fmtDate(p.createdAt)].filter(Boolean).join(' · ')}</p>
      ${p.expiresAt ? `<p class="small" style="margin:4px 0 0;color:var(--warn)">Plan Gratis: este proyecto se eliminará el ${fmtDate(p.expiresAt)}. Descarga tus clips o <a href="#/planes">pásate a Pro</a> para conservarlo.</p>` : ''}</div>
    <div class="actions"><button class="btn sm" id="renp">Renombrar</button><button class="btn danger sm" id="delp" ${busy || liveNow ? 'disabled' : ''}>Eliminar proyecto</button></div></div>`;

  if (busy || p.status === 'error') {
    view.innerHTML = head + (busy
      ? processingCard(p)
      : `<div class="card"><p class="notice">${esc(p.statusDetail)}</p>${p.live && !p.width ? '<button class="btn primary sm" id="reai">↻ Volver a conectar con el directo</button>' : canRetryAI(p) ? '<button class="btn primary sm" id="reai">↻ Reintentar análisis</button>' : ''}</div>`);
    bindDeleteProject(p);
    bindRetryAI(p);
    bindStopLive(p);
    if (busy) schedule(() => viewProject(id), 2500);
    return;
  }
  notifyNewClips(p, clips);

  // El momento con mejor puntuación de la IA lleva la etiqueta «Mejor momento».
  const best = clips.filter((c) => c.ai && c.score).sort((a, b) => b.score - a.score)[0];
  p.bestClipId = clips.filter((c) => c.ai).length > 1 ? best?.id : null;
  const clipsHtml = clips.length ? clips.map((c) => clipCard(c, p)).join('') : '<div class="card empty">No hay momentos todavía. Crea uno manual desde el reproductor.</div>';
  const sorted = byPotential(clips);
  if (keepPlayer) {
    // Galería: solo cambia las tarjetas cuyo estado cambió (no corta la reproducción).
    const gal = $('#gallery');
    if (clips.length) document.querySelectorAll('#gallery > .empty, #cliplist > .empty').forEach((el) => el.remove());
    if ($('#mcount')) $('#mcount').textContent = `Momentos (${clips.length})`;
    sorted.forEach((c, i) => {
      const el = gal.querySelector(`.gclip[data-id="${CSS.escape(c.id)}"]`);
      if (el && el.dataset.sig === galSig(c)) return;
      const tmp = document.createElement('div');
      tmp.innerHTML = galleryCard(c, p, i);
      if (el) el.replaceWith(tmp.firstElementChild); else gal.append(tmp.firstElementChild);
    });
    gal.querySelectorAll('.gclip').forEach((el) => { if (!clips.some((c) => c.id === el.dataset.id)) el.remove(); });
    $('#gcount').textContent = `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} · ordenados por potencial`;
    const lb = $('#livebar');
    if (lb && liveNow) { lb.outerHTML = liveBar(p); bindStopLive(p); }
    else if (lb) { lb.remove(); toast('El directo terminó. Ya tienes todos los clips.'); route(); return; }
    else if (liveNow) { route(); return; }
    // Solo reemplaza las tarjetas cuyo estado cambió: no interrumpe la reproducción ni lo que el usuario esté editando.
    const list = $('#cliplist');
    const sig = clipSig;
    const ids = new Set(clips.map((c) => c.id));
    list.querySelectorAll('.clip').forEach((el) => { if (!ids.has(el.dataset.id)) el.remove(); });
    for (const c of clips) {
      const el = list.querySelector(`.clip[data-id="${CSS.escape(c.id)}"]`);
      if (el && el.dataset.sig === sig(c)) continue;
      const tmp = document.createElement('div');
      tmp.innerHTML = clipCard(c, p);
      if (el) el.replaceWith(tmp.firstElementChild); else list.append(tmp.firstElementChild);
    }
  } else {
    view.innerHTML = head + (liveNow ? liveBar(p) : '') + `
    ${!liveNow && (p.statusDetail || canRetryAI(p)) ? `<div class="notice info retry">${p.statusDetail ? `<span>${esc(p.statusDetail)}</span>` : '<span>Estos momentos se eligieron por análisis de audio.</span>'}${canRetryAI(p) ? '<button class="btn sm" id="reai">✦ Reintentar con IA</button>' : ''}</div>` : ''}
    <div class="viewbar"><div class="seg" id="vmode"><button data-v="grid">▦ Galería</button><button data-v="list">✂ Editar</button></div>
      <span class="small muted" id="gcount">${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} · ordenados por potencial</span><span style="flex:1"></span><span id="zipbox"></span></div>
    <div class="gallery" id="gallery">${clips.length ? sorted.map((c, i) => galleryCard(c, p, i)).join('') : '<div class="card empty">No hay momentos todavía.</div>'}</div>
    <div class="workspace" id="workspace">
      <div class="player card">
        <video id="player" data-id="${esc(p.id)}" src="/api/projects/${esc(p.id)}/video" controls preload="metadata" playsinline></video>
        <div class="row"><span class="small muted" id="pos">0:00.0</span><span style="flex:1"></span>
          <button class="btn sm" id="newclip">+ Nuevo clip desde aquí (1 min)</button></div>
        <p class="small muted" style="margin:10px 0 0">Momentos detectados por: <b>${esc(SOURCE[p.detectionMethod] || '—')}</b>${p.hasTranscript ? ` · Transcripción disponible${p.language ? ` (${esc(p.language)})` : ''}` : ''}</p>
      </div>
      <div><div class="list-head"><h3 id="mcount">Momentos (${clips.length})</h3></div><div class="clips" id="cliplist">${clipsHtml}</div></div>
    </div>`;
    const v = $('#player');
    v.ontimeupdate = () => {
      $('#pos').textContent = fmtTime(v.currentTime);
      if (segmentStop !== null && v.currentTime >= segmentStop) { v.pause(); segmentStop = null; }
    };
    $('#newclip').onclick = async () => {
      const start = v.currentTime || 0;
      const end = Math.min(p.duration, start + 60);
      if (end - start < 3) return toast('Coloca el reproductor más atrás para crear un clip.', true);
      try { await api('POST', `/api/projects/${p.id}/clips`, { start, end, title: `Clip manual (${fmtTime(start)})` }); toast('Clip creado.'); viewProject(id); } catch (e) { toast(e.message, true); }
    };
    $('#cliplist').addEventListener('click', (e) => onClipAction(e, p));
    $('#vmode').onclick = (e) => { const b = e.target.closest('button'); if (b) setProjView(b.dataset.v); };
    setProjView(state.projView || (() => { try { return localStorage.getItem('vc.projView'); } catch { return null; } })() || 'grid');
    bindGallery(p);
    bindDeleteProject(p);
    bindRetryAI(p);
    bindStopLive(p);
  }
  const zb = $('#zipbox');
  const nDone = clips.filter((c) => c.status === 'done').length;
  if (zb) zb.innerHTML = nDone > 1 ? `<a class="btn sm" href="/api/projects/${esc(p.id)}/clips.zip">Descargar todos (${nDone}) · ZIP</a>` : '';
  if (clips.some((c) => c.status === 'queued' || c.status === 'rendering')) schedule(() => viewProject(id), 1500);
  else if (clips.some(pubPending)) schedule(() => viewProject(id), 3000);
  else if (liveNow) schedule(() => viewProject(id), 4000);
}

// ---------- Clips en vivo ----------
function liveBar(p) {
  return `<div class="card livebar" id="livebar"><span class="live">● EN DIRECTO</span>
    <div><b>Clips al instante · vigilando cada momento</b><span class="small muted">${esc(p.statusDetail || 'Grabando…')}</span></div>
    <button class="btn sm" id="stoplive" ${p.liveStopping ? 'disabled' : ''}>${p.liveStopping ? 'Deteniendo…' : '■ Detener directo'}</button></div>`;
}
function bindStopLive(p) {
  const b = $('#stoplive');
  if (!b) return;
  b.onclick = async () => {
    if (!(await confirmBox('¿Detener el directo?', 'Se deja de grabar. El último tramo se analiza igualmente y conservas todos los clips.', 'Detener'))) return;
    b.disabled = true; b.textContent = 'Deteniendo…';
    try { await api('POST', `/api/projects/${p.id}/live/stop`); toast('Deteniendo el directo: se procesa el último tramo.'); } catch (e) { toast(e.message, true); b.disabled = false; }
  };
}
// Avisa (en la página y con una notificación del navegador) de cada clip nuevo que termina de generarse.
const seenClips = new Map(); // id de proyecto → ids de clips ya listos
function notifyNewClips(p, clips) {
  const done = clips.filter((c) => c.status === 'done');
  const seen = seenClips.get(p.id);
  seenClips.set(p.id, new Set(done.map((c) => c.id)));
  if (!seen || !(p.status === 'live' || p.liveMode === 'stream')) return;
  for (const c of done.filter((x) => !seen.has(x.id))) {
    toast(`🎬 Nuevo clip listo: ${c.title}${c.score ? ` (${c.score})` : ''}`);
    try {
      if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        new Notification('VIRALCLIP · nuevo clip del directo', { body: c.title, icon: '/logo.svg', tag: c.id });
      }
    } catch { /* algunos navegadores no permiten notificaciones aquí */ }
  }
}

// Reintentar con IA: tras un error, o si los momentos salieron del análisis de audio porque la IA falló.
function canRetryAI(p) {
  const ai = state.config.ai;
  if (!ai.momentsAI && !ai.transcription) return false;
  if (p.status === 'error') return true;
  return p.status === 'ready' && p.detectionMethod === 'audio' && ai.momentsAI && /IA|Transcripción no disponible/.test(p.statusDetail || '');
}
function bindRetryAI(p) {
  const b = $('#reai');
  if (!b) return;
  b.onclick = async () => {
    b.disabled = true;
    try { await api('POST', `/api/projects/${p.id}/reanalyze`); toast(p.live && !p.width ? 'Conectando otra vez con el directo…' : 'Reanalizando el video…'); route(); } catch (e) { toast(e.message, true); b.disabled = false; }
  };
}

function bindDeleteProject(p) {
  const rn = $('#renp');
  if (rn) rn.onclick = () => formBox('Renombrar proyecto', `<div class="field"><label for="rt">Nombre</label><input id="rt" name="title" maxlength="120" value="${esc(p.title)}"></div>`, 'Guardar', async (f) => {
    const r = await api('PATCH', `/api/projects/${p.id}`, { title: f.title.value });
    p.title = r.project.title;
    const h = $('.proj-head h2'); if (h) h.textContent = r.project.title;
    toast('Proyecto renombrado.');
    return true;
  });
  const b = $('#delp');
  if (!b) return;
  b.onclick = async () => {
    if (!(await confirmBox('¿Eliminar proyecto?', 'Se borrarán el video original y todos sus clips. No se puede deshacer.', 'Eliminar'))) return;
    try { await api('DELETE', `/api/projects/${p.id}`); toast('Proyecto eliminado.'); location.hash = '#/panel'; } catch (e) { toast(e.message, true); }
  };
}

const postCopies = new Map(); // id de clip → último texto generado

function copyText(c) {
  return `${c.title}\n\n${c.description}\n\n${c.hashtags.map((h) => `#${h}`).join(' ')}`;
}
function showCopy(id, copy) {
  formBox('Texto para publicar', `<p class="muted small" style="margin:0 0 10px">Generado con IA a partir de lo que se dice en el clip. Revísalo y edítalo antes de publicar.</p>
    <div class="field"><label for="ct">Título</label><input id="ct" name="title" value="${esc(copy.title)}"></div>
    <div class="field"><label for="cd">Descripción</label><textarea id="cd" name="description" rows="4">${esc(copy.description)}</textarea></div>
    <div class="field"><label for="ch">Hashtags</label><input id="ch" name="hashtags" value="${esc(copy.hashtags.map((h) => `#${h}`).join(' '))}"></div>
    <button type="button" class="btn sm" id="regen">↻ Generar otra versión</button>`,
  'Copiar todo', async (f) => {
    const text = copyText({ title: f.title.value, description: f.description.value, hashtags: f.hashtags.value.split(/\s+/).filter(Boolean).map((h) => h.replace(/^#+/, '')) });
    try { await navigator.clipboard.writeText(text); } catch { f.description.select(); throw new Error('Tu navegador no permitió copiar: selecciona el texto y cópialo manualmente.'); }
    toast('Texto copiado. ¡Listo para publicar!');
    return true;
  }, true);
  $('#regen').onclick = async (e) => {
    e.target.disabled = true;
    try { await generateCopy(id); } catch (err) { $('#merr').textContent = err.message; e.target.disabled = false; }
  };
}
async function generateCopy(id) {
  const r = await api('POST', `/api/clips/${id}/copy`);
  postCopies.set(id, r.copy);
  showCopy(id, r.copy);
  const btn = document.querySelector(`.clip[data-id="${CSS.escape(id)}"] [data-a=copy]`);
  if (btn) btn.textContent = 'Ver texto para publicar';
  toast(`Texto generado. Te quedan ${r.remaining} hoy.`);
}

const BREAKDOWN = [['hook', 'Gancho'], ['value', 'Valor'], ['standalone', 'Se entiende solo'], ['emotion', 'Emoción']];
function clipCard(c, p) {
  if (c.postCopy) postCopies.set(c.id, c.postCopy);
  const working = c.status === 'queued' || c.status === 'rendering';
  const subsDisabled = !p.hasTranscript;
  return `<div class="card clip" data-id="${esc(c.id)}" data-sig="${esc(clipSig(c))}">
    <div class="hd"><div>${c.id === p.bestClipId || c.ai?.category ? `<div class="tags">${c.id === p.bestClipId ? '<span class="chip lime">★ Mejor momento</span>' : ''}${c.ai?.category ? `<span class="chip">${esc(c.ai.category)}</span>` : ''}</div>` : ''}<h3>${esc(c.title)}</h3><span class="small muted">${SOURCE[c.source] || ''} · ${fmtTime(c.start)} – ${fmtTime(c.end)} (${Math.round(c.end - c.start)} s)</span></div>
      ${c.score ? `<span class="score" title="Potencial viral estimado (1–100)">${c.score}</span>` : ''}</div>
    ${c.ai?.hook ? `<blockquote class="hook">«${esc(c.ai.hook)}»</blockquote>` : ''}
    ${c.reason ? `<p class="muted small" style="margin:0">${esc(c.reason)}</p>` : ''}
    ${c.ai?.breakdown ? `<div class="breakdown">${BREAKDOWN.map(([k, label]) => `<span title="${label}: ${c.ai.breakdown[k]} de 10"><i style="width:${c.ai.breakdown[k] * 10}%"></i>${label} <b>${c.ai.breakdown[k]}</b></span>`).join('')}</div>` : ''}
    <div class="times">
      <div><label>Inicio</label><div class="with"><input name="start" value="${fmtTime(c.start)}" inputmode="decimal" ${working ? 'disabled' : ''}><button class="btn sm" data-a="setstart" title="Usar posición actual del reproductor" ${working ? 'disabled' : ''}>⇤</button></div></div>
      <div><label>Fin</label><div class="with"><input name="end" value="${fmtTime(c.end)}" inputmode="decimal" ${working ? 'disabled' : ''}><button class="btn sm" data-a="setend" title="Usar posición actual del reproductor" ${working ? 'disabled' : ''}>⇥</button></div></div>
    </div>
    <div class="opts">
      <div><label>Formato vertical</label><select name="layout" ${working ? 'disabled' : ''}>
        <option value="track" ${c.layout === 'track' ? 'selected' : ''}>Seguir a quien habla</option>
        <option value="fit" ${c.layout === 'fit' ? 'selected' : ''}>Plano completo</option>
        <option value="crop" ${c.layout === 'crop' ? 'selected' : ''}>Recortar centro</option>
        <option value="blur" ${c.layout === 'blur' ? 'selected' : ''}>Fondo desenfocado</option></select></div>
      <label class="check" title="${subsDisabled ? 'No hay transcripción para este video' : ''}"><input type="checkbox" name="subs" ${c.subtitles && !subsDisabled ? 'checked' : ''} ${subsDisabled || working ? 'disabled' : ''}> Subtítulos automáticos</label>
    </div>
    ${c.framingNote && c.layout === 'track' ? `<p class="small muted" style="margin:0">🎥 ${esc(c.framingNote)}</p>` : ''}
    ${subsDisabled ? '<p class="small muted" style="margin:0">Subtítulos no disponibles para este video (sin transcripción).</p>' : `<div class="opts">
      <div><label>Estilo de subtítulos</label><select name="cstyle" ${working ? 'disabled' : ''}>${Object.entries(state.config.captionStyles).map(([k, v]) => `<option value="${esc(k)}" ${c.captionStyle === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label>Posición</label><select name="cpos" ${working ? 'disabled' : ''}><option value="bottom" ${c.captionPos === 'bottom' ? 'selected' : ''}>Abajo</option><option value="middle" ${c.captionPos === 'middle' ? 'selected' : ''}>Centro</option></select></div>
    </div>`}
    <div class="actions">
      <button class="btn sm" data-a="preview">▶ Ver fragmento</button>
      ${p.hasTranscript ? `<button class="btn sm" data-a="captions" ${working ? 'disabled' : ''}>Editar subtítulos</button>` : ''}
      ${p.hasTranscript && state.config.ai.momentsAI ? `<button class="btn sm" data-a="copy">${c.postCopy ? 'Ver texto para publicar' : '✦ Texto para publicar'}</button>` : ''}
      <button class="btn primary sm" data-a="render" ${working ? 'disabled' : ''}>${c.status === 'done' ? 'Volver a generar' : 'Generar clip'}</button>
      <span style="flex:1"></span>
      <button class="btn danger sm" data-a="delete" ${c.status === 'rendering' ? 'disabled' : ''}>Eliminar</button>
    </div>
    ${working ? `<div class="status"><span class="spin"></span>${esc(c.statusDetail || 'Procesando…')}</div>` : ''}
    ${c.status === 'error' ? `<p class="notice" style="margin:0">${esc(c.statusDetail)}</p>` : ''}
    ${c.status === 'done' ? `<div class="result"><video src="${esc(c.file)}?v=${c.renderedAt}" controls playsinline preload="metadata"></video>
      <div><span class="chip ok">Clip listo</span><p class="small muted" style="margin:8px 0">MP4 vertical 9:16 · ${state.user.limits.resolution}p${c.subtitles ? ` · con subtítulos (${esc(state.config.captionStyles[c.captionStyle] || '')})` : ''}</p>
      <div class="actions" style="margin:0"><a class="btn sm" href="${esc(c.file)}?download=1">Descargar MP4</a><button class="btn primary sm" data-a="publish">📤 Publicar en redes</button></div></div></div>` : ''}
    ${pubList(c)}
  </div>`;
}

// ---------- Publicar en redes sociales ----------
const NET_ICON = { youtube: '▶️', facebook: '📘', instagram: '📸', tiktok: '🎵' };
function pubList(c) {
  const pubs = c.publications || [];
  if (!pubs.length) return '';
  return `<div class="pubs"><span class="small muted">Publicaciones</span>${pubs.slice(-8).reverse().map((x) => `<div class="pub ${esc(x.status)}">
    <span>${NET_ICON[x.network] || ''} <b>${esc(x.networkName)}</b>${x.target ? ` · ${esc(x.target)}` : ''}</span>
    <span class="small">${x.status === 'queued' || x.status === 'uploading' ? '<span class="spin"></span>' : x.status === 'done' ? '✓ ' : '⚠ '}${esc(x.detail || '')}</span>
    ${x.url ? `<a class="small" href="${esc(x.url)}" target="_blank" rel="noopener">Ver publicación ↗</a>` : ''}</div>`).join('')}</div>`;
}
const pubPending = (c) => (c.publications || []).some((x) => x.status === 'queued' || x.status === 'uploading');

async function publishDialog(c, p) {
  let soc;
  try { soc = await api('GET', '/api/social'); } catch (e) { return toast(e.message, true); }
  if (!soc.targets.length) {
    const any = Object.values(soc.providers).some((x) => x.configured);
    if (await confirmBox('Conecta tus redes', any
      ? 'Todavía no conectaste ninguna red social. Conecta TikTok, YouTube, Instagram o Facebook en tu cuenta y vuelve aquí para publicar con un clic.'
      : 'La publicación en redes aún no está activada en este servidor. El administrador debe configurarla (ver docs/REDES-SOCIALES.md).', any ? 'Conectar redes' : 'Ver mi cuenta', false)) location.hash = '#/cuenta';
    return;
  }
  const copy = postCopies.get(c.id) || c.postCopy || { title: c.title, description: '', hashtags: [] };
  const nets = soc.targets.map((t, i) => `<label class="check net"><input type="checkbox" name="t${i}" checked> ${NET_ICON[t.network]} <b>${esc({ youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }[t.network])}</b> <span class="small muted">${esc(t.name || '')}</span></label>`).join('');
  formBox('Publicar en redes', `<p class="muted small" style="margin:0 0 10px">El clip se sube directamente a tus cuentas. Puedes cerrar esta ventana: verás el avance debajo del clip.</p>
    <div class="field"><label>Dónde publicar</label><div class="nets">${nets}</div></div>
    <div class="field"><label for="pt">Título</label><input id="pt" name="title" maxlength="100" value="${esc(copy.title)}"></div>
    <div class="field"><label for="pd">Descripción</label><textarea id="pd" name="description" rows="3" maxlength="2000">${esc(copy.description)}</textarea></div>
    <div class="field"><label for="ph">Hashtags</label><input id="ph" name="hashtags" value="${esc((copy.hashtags || []).map((h) => `#${h}`).join(' '))}" placeholder="#viral #parati"></div>
    <div class="field"><label for="pp">Quién puede verlo</label><select id="pp" name="privacy">
      <option value="public">Público</option><option value="unlisted">Oculto (solo con el enlace · YouTube)</option><option value="private">Privado (solo yo)</option></select></div>
    <p class="small muted" style="margin:0">Al publicar aceptas las normas de cada red. Publica solo contenido tuyo o que tengas permiso para usar.</p>`,
  'Publicar ahora', async (f) => {
    const targets = soc.targets.filter((_, i) => f[`t${i}`].checked).map((t) => ({ network: t.network, targetId: t.targetId }));
    if (!targets.length) throw new Error('Marca al menos una red.');
    await api('POST', `/api/clips/${c.id}/publish`, {
      targets, title: f.title.value, description: f.description.value,
      hashtags: f.hashtags.value.split(/[\s,]+/).filter(Boolean), privacy: f.privacy.value,
    });
    toast(`Publicando en ${targets.length} ${targets.length === 1 ? 'red' : 'redes'}…`);
    setTimeout(() => viewProject(p.id), 300);
    return true;
  }, true);
}

async function onClipAction(e, p) {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const card = b.closest('.clip');
  const id = card.dataset.id;
  const v = $('#player');
  const a = b.dataset.a;
  const start = parseTime(card.querySelector('[name=start]').value);
  const end = parseTime(card.querySelector('[name=end]').value);
  if (a === 'setstart' || a === 'setend') {
    card.querySelector(`[name=${a === 'setstart' ? 'start' : 'end'}]`).value = fmtTime(v.currentTime);
    return;
  }
  if (a === 'captions') {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Revisa los tiempos (formato m:ss).', true);
    let lines;
    try { ({ lines } = await api('GET', `/api/clips/${id}/captions?start=${start}&end=${end}`)); } catch (err) { return toast(err.message, true); }
    if (!lines.length) return toast('No hay voz transcrita en este tramo.', true);
    formBox('Editar subtítulos', `<p class="muted small" style="margin:0 0 10px">Corrige el texto de cada frase. Los tiempos se mantienen; deja una frase vacía para quitarla. Los cambios se aplican a todos los clips de este video.</p>
      <div class="caps">${lines.map((l, i) => `<label class="cap"><span class="small muted">${fmtTime(l.start)}</span><input name="t${i}" value="${esc(l.text)}" maxlength="300"></label>`).join('')}</div>`,
    'Guardar subtítulos', async (f) => {
      const texts = lines.map((_, i) => f[`t${i}`].value);
      await api('PUT', `/api/clips/${id}/captions`, { start, end, texts });
      toast(card.dataset.sig.startsWith('done') ? 'Subtítulos guardados. Vuelve a generar el clip para aplicarlos.' : 'Subtítulos guardados.');
      return true;
    }, true);
    return;
  }
  if (a === 'copy') {
    if (postCopies.has(id)) return showCopy(id, postCopies.get(id));
    b.disabled = true; const label = b.textContent; b.innerHTML = '<span class="spin"></span>Escribiendo…';
    try { await generateCopy(id); } catch (err) {
      toast(err.message, true);
      if (err.status === 429 && state.user.plan === 'free') location.hash = '#/planes';
      b.textContent = label;
    }
    b.disabled = false;
    return;
  }
  if (a === 'publish') {
    const c = (await api('GET', `/api/projects/${p.id}`)).clips.find((x) => x.id === id);
    if (c) publishDialog(c, p);
    return;
  }
  if (a === 'preview') {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Revisa los tiempos (formato m:ss).', true);
    v.currentTime = start; segmentStop = end;
    v.play().catch(() => {});
    v.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (a === 'delete') {
    if (!(await confirmBox('¿Eliminar este clip?', 'Se borrará el momento y el video generado, si existe.', 'Eliminar'))) return;
    try { await api('DELETE', `/api/clips/${id}`); card.remove(); toast('Clip eliminado.'); } catch (err) { toast(err.message, true); }
    return;
  }
  if (a === 'render') {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Revisa los tiempos (formato m:ss).', true);
    b.disabled = true;
    try {
      await api('POST', `/api/clips/${id}/render`, {
        start, end, layout: card.querySelector('[name=layout]').value,
        subtitles: card.querySelector('[name=subs]').checked,
        captionStyle: card.querySelector('[name=cstyle]')?.value,
        captionPos: card.querySelector('[name=cpos]')?.value,
      });
      toast('Generando tu clip…');
      viewProject(p.id);
    } catch (err) {
      b.disabled = false;
      toast(err.message, true);
      if (err.status === 402) location.hash = '#/planes';
    }
  }
}

// ---------------- Planes ----------------
async function viewPlans() {
  const cfg = state.config;
  if (state.user) state.user = (await api('GET', '/api/me')).user;
  const u = state.user;
  const F = cfg.plans.free, P = cfg.plans.pro, B = cfg.billing;
  const isPro = u?.plan === 'pro';
  const sub = u?.subscription;
  const feat = (L) => `<li>${L.videosPerMonth} videos al mes</li><li>Videos de hasta ${L.maxDurationSec / 60} min (${fmtMB(L.maxUploadBytes)})</li>
    <li>Hasta ${L.maxClipsPerProject} clips por video</li><li>Exportación ${L.resolution}p</li><li>${L.watermark ? 'Con marca de agua' : 'Sin marca de agua'}</li><li>${L.retentionDays ? `Proyectos guardados ${L.retentionDays} días` : 'Proyectos guardados mientras tengas Pro'}</li><li>Subtítulos automáticos</li>`;
  const proAction = (key) => {
    if (!u) return '<a class="btn primary" href="#/registro" style="width:100%">Crear cuenta para suscribirte</a>';
    if (isPro) return `<p class="small muted">${sub?.plan_key === key && sub?.status === 'ACTIVE' ? 'Tu plan actual.' : 'Ya tienes Pro activo.'}</p>`;
    if (!cfg.paypal.enabled) return '<p class="notice" style="margin:0">Los pagos se habilitarán muy pronto en este servidor.</p>';
    return `<div class="pp" id="pp-${key}"><span class="small muted">Cargando PayPal…</span></div>`;
  };
  view.innerHTML = `
    <div style="text-align:center;max-width:640px;margin:0 auto 28px"><h1 style="font-size:clamp(30px,4vw,46px)">Planes simples para crecer en redes</h1>
    <p class="muted">Empieza gratis. Pásate a Pro cuando quieras más videos, más duración y exportación sin marca de agua.</p></div>
    ${isPro ? `<div class="card" style="max-width:720px;margin:0 auto 24px">
      <h3>Tu suscripción Pro</h3>
      <p class="muted" style="margin:0 0 12px">Acceso Pro hasta el <b style="color:var(--ink)">${fmtDate(u.proUntil)}</b>${sub ? ` · ${sub.plan_key === 'yearly' ? 'anual' : 'mensual'} · estado PayPal: ${esc(sub.status)}` : ''}</p>
      ${sub?.status === 'ACTIVE' ? '<button class="btn danger sm" id="cancel">Cancelar renovación</button>' : '<p class="small muted" style="margin:0">La renovación está cancelada: conservas Pro hasta esa fecha.</p>'}</div>` : ''}
    <div class="plans">
      <div class="card plan"><h3>Gratis</h3><div class="price">US$0</div><ul>${feat(F)}</ul>
        <div class="act">${u ? (isPro ? '' : '<span class="chip">Tu plan actual</span>') : '<a class="btn" href="#/registro" style="width:100%">Empezar gratis</a>'}</div></div>
      <div class="card plan"><h3>Pro mensual</h3><div class="price">US$${B.monthly.price} <small>/ mes</small></div><ul>${feat(P)}</ul>
        <div class="act">${proAction('monthly')}</div></div>
      <div class="card plan hl"><span class="chip brand tag">Ahorra 33%</span><h3>Pro anual</h3><div class="price">US$${B.yearly.price} <small>/ año</small></div><ul>${feat(P)}</ul>
        <div class="act">${proAction('yearly')}</div></div>
    </div>
    <p class="muted small" style="text-align:center;margin-top:20px">Pagos seguros con PayPal. Puedes cancelar la renovación cuando quieras y conservas Pro hasta el final del periodo pagado.</p>`;

  $('#cancel')?.addEventListener('click', async () => {
    if (!(await confirmBox('¿Cancelar la renovación?', 'No se te volverá a cobrar. Conservarás Pro hasta el final del periodo ya pagado.', 'Cancelar renovación'))) return;
    try { const r = await api('POST', '/api/billing/cancel'); state.user = r.user; toast('Renovación cancelada.'); viewPlans(); } catch (e) { toast(e.message, true); }
  });
  if (u && !isPro && cfg.paypal.enabled) mountPayPal();
}

let paypalLoading = null;
function loadPayPalSdk() {
  if (window.paypal) return Promise.resolve(window.paypal);
  if (paypalLoading) return paypalLoading;
  paypalLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(state.config.paypal.clientId)}&vault=true&intent=subscription&locale=es_ES`;
    s.onload = () => resolve(window.paypal);
    s.onerror = () => { paypalLoading = null; reject(new Error('No se pudo cargar PayPal. Revisa tu conexión.')); };
    document.head.append(s);
  });
  return paypalLoading;
}

async function mountPayPal() {
  let pp;
  try { pp = await loadPayPalSdk(); } catch (e) {
    for (const k of ['monthly', 'yearly']) { const el = $(`#pp-${k}`); if (el) el.innerHTML = `<p class="notice" style="margin:0">${esc(e.message)}</p>`; }
    return;
  }
  for (const key of ['monthly', 'yearly']) {
    const el = $(`#pp-${key}`);
    if (!el) continue;
    el.innerHTML = '';
    pp.Buttons({
      style: { shape: 'rect', color: 'gold', layout: 'vertical', label: 'subscribe' },
      createSubscription: async () => (await api('POST', '/api/billing/subscribe', { plan: key })).id,
      onApprove: async (data) => {
        el.innerHTML = '<div class="status"><span class="spin"></span>Verificando el pago con PayPal…</div>';
        try {
          const r = await api('POST', '/api/billing/confirm', { subscriptionId: data.subscriptionID });
          state.user = r.user;
          toast('¡Listo! Tu plan Pro está activo.');
          viewPlans();
        } catch (e) { toast(e.message, true); viewPlans(); }
      },
      onCancel: () => toast('Pago cancelado. No se realizó ningún cobro.', true),
      onError: () => toast('PayPal no pudo completar la operación. Inténtalo de nuevo.', true),
    }).render(el).catch(() => { el.innerHTML = '<p class="notice" style="margin:0">No se pudo mostrar el botón de PayPal.</p>'; });
  }
}

// ---------------- Cuenta ----------------
async function viewAccount() {
  if (!state.user) return (location.hash = '#/entrar');
  const { user } = await api('GET', '/api/me');
  state.user = user;
  view.innerHTML = `<div class="account"><h2>Tu cuenta</h2>
    <div class="card" style="display:grid;gap:12px">
      <div><span class="small muted">Nombre</span><div>${esc(user.name)}</div></div>
      <div><span class="small muted">Correo</span><div>${esc(user.email)}</div></div>
      <div><span class="small muted">Plan</span><div>${esc(user.planName)}${user.plan === 'pro' ? (user.proUntil ? ` · hasta el ${fmtDate(user.proUntil)}` : ' · cuenta de dueño, sin vencimiento') : ''} <a class="small" href="#/planes">Gestionar</a></div></div>
      <div><span class="small muted">Uso este mes</span><div>${user.usage.videos} de ${user.limits.videosPerMonth} videos</div></div>
      <div><button class="btn" id="logout">Cerrar sesión</button></div>
    </div>
    <div class="card" id="social"><h3>Redes sociales</h3><p class="muted small">Conecta tus cuentas para publicar tus clips con un clic. Iniciarás sesión en la página oficial de cada red: nunca vemos tu contraseña.</p><div id="socials"><span class="spin"></span></div></div>
    <div class="card"><h3>Cambiar contraseña</h3>
      <form id="pw" novalidate>
        <div class="field"><label for="cur">Contraseña actual</label><input id="cur" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="np">Nueva contraseña</label><input id="np" type="password" autocomplete="new-password" minlength="8" required></div>
        <p class="err" id="pwerr"></p><button class="btn">Guardar contraseña</button>
      </form>
    </div>
    <div class="card"><h3>Eliminar cuenta</h3>
      <p class="muted small">Se borran tu cuenta, tus videos y tus clips de forma permanente. Si tienes Pro, primero se cancela la renovación en PayPal.</p>
      <form id="del" novalidate>
        <div class="field"><label for="dpw">Confirma con tu contraseña</label><input id="dpw" type="password" autocomplete="current-password" required></div>
        <p class="err" id="delerr"></p><button class="btn danger">Eliminar mi cuenta</button>
      </form>
    </div></div>`;
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  if (qs.get('ok')) toast(`Cuenta conectada: ${qs.get('ok')}. Ya puedes publicar tus clips.`);
  if (qs.get('error')) toast(qs.get('error'), true);
  if (qs.get('ok') || qs.get('error')) { history.replaceState(null, '', '#/cuenta'); $('#social').scrollIntoView({ block: 'center' }); }
  loadSocial();
  $('#logout').onclick = async () => {
    await api('POST', '/api/auth/logout').catch(() => {});
    state.user = null; renderNav(); location.hash = '#/';
  };
  $('#pw').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button');
    b.disabled = true; $('#pwerr').textContent = '';
    try {
      await api('POST', '/api/account/password', { currentPassword: $('#cur').value, newPassword: $('#np').value });
      e.target.reset(); toast('Contraseña actualizada. Cerramos tus otras sesiones.');
    } catch (err) { $('#pwerr').textContent = err.message; } finally { b.disabled = false; }
  };
  $('#del').onsubmit = async (e) => {
    e.preventDefault();
    if (!$('#dpw').value) { $('#delerr').textContent = 'Escribe tu contraseña.'; return; }
    if (!(await confirmBox('¿Eliminar tu cuenta para siempre?', 'Perderás todos tus proyectos y clips. Esta acción no se puede deshacer.', 'Eliminar cuenta'))) return;
    const b = e.target.querySelector('button');
    b.disabled = true; $('#delerr').textContent = '';
    try {
      const r = await fetch('/api/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#dpw').value }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
      state.user = null; renderNav(); toast('Tu cuenta fue eliminada.'); location.hash = '#/';
    } catch (err) { $('#delerr').textContent = err.message; b.disabled = false; }
  };
}

const PROV_ICON = { google: '▶️', meta: '📘📸', tiktok: '🎵' };
async function loadSocial() {
  const box = $('#socials');
  if (!box) return;
  let soc;
  try { soc = await api('GET', '/api/social'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  box.innerHTML = `<div class="socials">${Object.entries(soc.providers).map(([k, x]) => `<div class="soc">
    <div><b>${PROV_ICON[k]} ${esc(x.name)}</b><div class="small muted">${!x.configured ? 'No disponible todavía en este servidor'
      : x.connected ? `${x.needsReconnect ? '<span style="color:var(--warn)">⚠ Vuelve a conectar · </span>' : '✓ Conectado · '}${esc(x.account || '')}${k === 'meta' ? ` · ${x.pages.length} ${x.pages.length === 1 ? 'página' : 'páginas'}, ${x.instagram.length} Instagram` : ''}`
      : 'Sin conectar'}</div>
      ${k === 'meta' && x.connected && !x.instagram.length ? '<div class="small muted">Para Instagram, usa una cuenta profesional vinculada a tu página de Facebook y vuelve a conectar.</div>' : ''}
      ${soc.redirectUris && !x.configured ? `<div class="small muted">Admin: URL de redirección <code>${esc(soc.redirectUris[k])}</code></div>` : ''}</div>
    <div class="actions" style="margin:0">${x.configured ? `<a class="btn ${x.connected && !x.needsReconnect ? '' : 'primary'} sm" href="/api/social/connect/${k}">${x.connected ? 'Volver a conectar' : 'Conectar'}</a>` : ''}
      ${x.connected ? `<button class="btn ghost sm" data-off="${k}">Desconectar</button>` : ''}</div></div>`).join('')}</div>
    ${soc.redirectUris ? '<p class="small muted" style="margin:10px 0 0">Guía para activar cada red: <code>docs/REDES-SOCIALES.md</code></p>' : ''}`;
  box.onclick = async (e) => {
    const b = e.target.closest('[data-off]');
    if (!b) return;
    if (!(await confirmBox('¿Desconectar esta red?', 'Ya no se podrá publicar en ella hasta que la vuelvas a conectar. Lo ya publicado no se borra.', 'Desconectar'))) return;
    try { await api('DELETE', `/api/social/${b.dataset.off}`); toast('Red desconectada.'); loadSocial(); } catch (err) { toast(err.message, true); }
  };
}

// ---------------- Administración ----------------
async function viewAdmin() {
  if (!state.user?.isAdmin) { view.innerHTML = '<div class="card empty">Página no encontrada.</div>'; return; }
  const d = await api('GET', '/api/admin/stats');
  const svc = (ok, name) => `<span class="chip ${ok ? 'ok' : 'warn'}">${name}: ${ok ? 'activo' : 'no configurado'}</span>`;
  const kpi = (label, value, sub = '') => `<div class="card kpi"><span class="small muted">${label}</span><b>${value}</b>${sub ? `<span class="small muted">${sub}</span>` : ''}</div>`;
  view.innerHTML = `<h2>Administración</h2>
    <div class="actions" style="margin-bottom:16px">${svc(d.services.transcription, `Transcripción${d.services.transcriptionProvider ? ` (${esc(d.services.transcriptionProvider)})` : ''}`)}${svc(d.services.momentsAI, `IA momentos${d.services.aiProvider ? ` (${esc(d.services.aiProvider)})` : ''}`)}${svc(d.services.paypal, 'PayPal')}${svc(d.services.mail, 'Correo')}</div>
    <div class="kpis">
      ${kpi('Ingreso mensual recurrente (estimado)', `US$${d.mrrUsd.toFixed(2)}`, `${d.activeSubscriptions.monthly} mensuales · ${d.activeSubscriptions.yearly} anuales`)}
      ${kpi('Usuarios', d.users, `${d.newUsers7d} ${d.newUsers7d === 1 ? 'nuevo' : 'nuevos'} en 7 días · ${d.proUsers} Pro`)}
      ${kpi('Videos este mes', d.videosThisMonth, `${d.clipsRendered} ${d.clipsRendered === 1 ? 'clip generado' : 'clips generados'} en total`)}
      ${kpi('En proceso', d.queue.analyzing + d.queue.rendering, `${d.queue.analyzing} análisis · ${d.queue.rendering} renders`)}
      ${kpi('Almacenamiento', fmtMB(d.storageBytes))}
    </div>
    <h3 style="margin-top:28px">Últimos usuarios</h3>
    <div class="card scroll" style="padding:0"><table><thead><tr><th>Correo</th><th>Nombre</th><th>Plan</th><th class="num">Proyectos</th><th>Alta</th></tr></thead><tbody>
      ${d.recentUsers.map((u) => `<tr><td>${esc(u.email)}</td><td>${esc(u.name)}</td><td>${u.plan === 'pro' ? '<span class="chip brand">Pro</span>' : 'Gratis'}</td><td class="num">${u.projects}</td><td>${fmtDate(u.createdAt)}</td></tr>`).join('')}
    </tbody></table></div>
    <h3 style="margin-top:28px">Errores recientes</h3>
    ${d.recentErrors.length ? `<div class="card scroll" style="padding:0"><table><thead><tr><th>Tipo</th><th>Nombre</th><th>Detalle</th><th>Fecha</th></tr></thead><tbody>
      ${d.recentErrors.map((e) => `<tr><td>${esc(e.kind)}</td><td>${esc(e.title)}</td><td class="small">${esc(e.detail)}</td><td>${fmtDate(e.at)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">Sin errores recientes.</div>'}`;
}

// ---------------- Páginas legales ----------------
function viewLegal(kind) {
  const L = state.config.legal;
  const contact = L.email ? `<a href="mailto:${esc(L.email)}">${esc(L.email)}</a>` : 'el formulario de contacto del sitio';
  const html = LEGAL[kind]?.({ name: esc(L.name), contact, country: esc(L.country), plans: state.config });
  view.innerHTML = html ? `<article class="legal">${html}<p class="muted small">Última actualización: ${LEGAL_UPDATED}</p></article>` : '';
}

// ---------------- Enrutador ----------------
function schedule(fn, ms) {
  clearTimeout(state.poll);
  const hash = location.hash;
  state.poll = setTimeout(() => { if (location.hash === hash && document.visibilityState !== 'hidden') fn(); else if (location.hash === hash) schedule(fn, ms); }, ms);
}

async function route() {
  clearTimeout(state.poll);
  segmentStop = null;
  state.onSearch = null;
  const [path] = location.hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  renderNav();
  const home = !parts.length;
  document.body.classList.toggle('home', home);
  document.body.classList.toggle('app', Boolean(state.user) && !home);
  renderSide();
  $('#announce').hidden = !home;
  state.homeObserver?.disconnect(); state.homeObserver = null;
  $('#dock').hidden = true; $('#dock').innerHTML = '';
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  try {
    if (!parts.length) viewHome();
    else if (parts[0] === 'entrar' || parts[0] === 'registro') viewAuth(parts[0]);
    else if (parts[0] === 'panel') await viewDashboard();
    else if (parts[0] === 'proyectos') await viewProjects();
    else if (parts[0] === 'estilos') viewStyles();
    else if (parts[0] === 'nuevo') await viewNew();
    else if (parts[0] === 'proyecto' && parts[1]) await viewProject(parts[1]);
    else if (parts[0] === 'planes') await viewPlans();
    else if (parts[0] === 'cuenta') await viewAccount();
    else if (parts[0] === 'recuperar') viewForgot();
    else if (parts[0] === 'admin') await viewAdmin();
    else if (parts[0] === 'restablecer' && parts[1]) viewReset(parts[1]);
    else if (parts[0] === 'verificar' && parts[1]) await viewVerify(parts[1]);
    else if (['terminos', 'privacidad', 'reembolsos'].includes(parts[0])) viewLegal(parts[0]);
    else view.innerHTML = '<div class="card empty">Página no encontrada. <a href="#/">Ir al inicio</a></div>';
  } catch (e) {
    if (e.status === 401) { location.hash = '#/entrar'; return; }
    view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`;
  }
  window.scrollTo({ top: 0 });
}

(async function init() {
  $('#year').textContent = new Date().getFullYear();
  state.config = await api('GET', '/api/config');
  try { state.user = (await api('GET', '/api/session')).user; } catch { state.user = null; }
  window.addEventListener('hashchange', route);
  route();
})();
