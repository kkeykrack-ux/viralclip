/* Pociones Revueltas — cuenta: progreso en la nube y código de transferencia.
 *
 * Dos formas de no perder nada al cambiar de teléfono:
 *  1. Nube: si la página se abre con una cuenta de Claude, el progreso se guarda solo en un
 *     espacio privado de esa cuenta y se recupera en cualquier dispositivo con la misma cuenta.
 *  2. Código de transferencia: un texto corto con todo el progreso que se copia en un
 *     teléfono y se pega en el otro. Funciona en cualquier sitio, sin servidor.
 */
(function () {
  'use strict';
  const PR = (window.PR = window.PR || {});
  const N_LEVELS = 40;
  const BOOST_KEYS = ['spoon', 'fire', 'broom'];

  /* ---------- código de transferencia ---------- */
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36).slice(-4).padStart(4, '0').toUpperCase();
  }
  const b64u = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

  function encode(save) {
    let stars = '';
    const best = [];
    for (let i = 1; i <= N_LEVELS; i++) { stars += String(save.stars[i] || 0); best.push(save.best[i] || 0); }
    while (best.length && !best[best.length - 1]) best.pop();
    const pack = [1, save.unlocked, save.coins, stars.replace(/0+$/, ''), best, BOOST_KEYS.map((k) => save.boosters[k] || 0), save.giftDay || 0, save.giftStreak || 0];
    const body = b64u(JSON.stringify(pack));
    return 'PR1-' + body + '-' + hash(body);
  }
  /* Devuelve el progreso del código, o null si el código no es válido. */
  function decode(code) {
    const s = String(code || '').replace(/\s+/g, '');
    const m = /^PR1-([A-Za-z0-9_-]+)-([0-9A-Z]{4})$/i.exec(s);
    if (!m || hash(m[1]) !== m[2].toUpperCase()) return null;
    try {
      const p = JSON.parse(unb64u(m[1]));
      if (!Array.isArray(p) || p[0] !== 1) return null;
      const stars = {}, best = {}, boosters = {};
      String(p[3] || '').split('').forEach((ch, i) => { const n = +ch; if (n > 0) stars[i + 1] = n; });
      (Array.isArray(p[4]) ? p[4] : []).forEach((v, i) => { if (v > 0) best[i + 1] = v; });
      BOOST_KEYS.forEach((k, i) => { boosters[k] = (Array.isArray(p[5]) && p[5][i]) || 0; });
      const d = { unlocked: p[1], coins: p[2], stars, best, boosters };
      if (p[6]) { d.giftDay = p[6]; d.giftStreak = p[7]; }
      return d;
    } catch (e) { return null; }
  }

  /* ---------- mezcla de dos guardados ----------
   * Un borrado o una importación (época más reciente) manda sobre todo lo anterior.
   * Con la misma época se conserva lo mejor de cada lado: niveles, estrellas y récords;
   * monedas, ayudas y regalo diario vienen del guardado cambiado más tarde. */
  function merge(a, b) {
    if (!b) return a;
    if ((b.ep || 0) !== (a.ep || 0)) return (b.ep || 0) > (a.ep || 0) ? Object.assign({}, b, { sound: a.sound, music: a.music }) : a;
    const newer = (b.t || 0) > (a.t || 0) ? b : a;
    const out = Object.assign({}, a, {
      unlocked: Math.max(a.unlocked || 1, b.unlocked || 1),
      stars: Object.assign({}, a.stars), best: Object.assign({}, a.best),
      coins: newer.coins, boosters: Object.assign({}, newer.boosters),
      giftDay: newer.giftDay, giftStreak: newer.giftStreak,
      lives: newer.lives, livesT: newer.livesT,
      t: Math.max(a.t || 0, b.t || 0),
    });
    for (const [k, v] of Object.entries(b.stars || {})) out.stars[k] = Math.max(out.stars[k] || 0, v);
    for (const [k, v] of Object.entries(b.best || {})) out.best[k] = Math.max(out.best[k] || 0, v);
    if (out.giftDay == null) { delete out.giftDay; delete out.giftStreak; }
    return out;
  }
  /* Solo lo que importa para comparar dos guardados (sin sonido ni música, que son del aparato). */
  function core(s) {
    const c = Object.assign({}, s);
    delete c.sound; delete c.music;
    return JSON.stringify(c, Object.keys(c).sort());
  }

  /* ---------- nube ---------- */
  const cloud = { state: 'off', name: '', lastSync: 0 };
  let hooks = null, ref = null, loaded = false, writing = false, dirty = false, timer = 0, lastSent = '';

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), ms))]);
  }
  async function start(h) {
    hooks = h;
    const C = window.claude;
    if (!C || typeof C.use !== 'function') return;
    cloud.state = 'connecting';
    try {
      const [db, user] = await Promise.all([C.use('db'), C.use('user')]);
      if (!db || !user) { cloud.state = 'off'; return; }
      const id = await user.id();
      if (!id) { cloud.state = 'off'; return; }
      try { const me = await user.me(); cloud.name = (me && me.name) || ''; } catch (e) { /* sin nombre */ }
      ref = db.doc('data/users/' + id + '/progreso');
      firstRead(0);
    } catch (e) { cloud.state = 'off'; }
  }
  /* Primera lectura: hasta que la nube responde no se escribe nada, para no pisar
   * el progreso guardado desde otro teléfono con el de una partida nueva. */
  async function firstRead(tries) {
    try {
      const snap = await withTimeout(ref.get(), 10000);
      if (snap.metadata && snap.metadata.fromCache) throw { code: 'cache' };
      const local = hooks.get();
      const remote = snap.exists && snap.data() && snap.data().save ? hooks.clean(JSON.parse(JSON.stringify(snap.data().save))) : null;
      const merged = remote ? hooks.clean(merge(local, remote)) : local;
      if (remote && core(merged) !== core(local)) hooks.set(merged);
      loaded = true;
      cloud.state = 'ok'; cloud.lastSync = Date.now();
      lastSent = remote ? core(remote) : '';
      // Se sube solo si hay algo que la nube no tiene, y nunca un progreso vacío sin jugar.
      if ((remote || (merged.t || 0) > 0) && core(merged) !== lastSent) schedule(0);
    } catch (e) {
      if (e && (e.code === 'revoked' || e.code === 'not_granted' || e.code === 'capability_disabled' || e.code === 'capability_removed')) { cloud.state = 'off'; return; }
      cloud.state = 'offline';
      setTimeout(() => firstRead(tries + 1), Math.min(60000, 8000 * (tries + 1)));
    }
  }
  function schedule(ms) {
    dirty = true;
    if (!loaded || !ref) return;
    clearTimeout(timer);
    timer = setTimeout(flush, ms == null ? 1500 : ms);
  }
  async function flush() {
    if (writing || !dirty || !loaded) return;
    const s = hooks.get();
    const c = core(s);
    if (c === lastSent) { dirty = false; return; }
    writing = true; dirty = false; cloud.state = 'saving';
    try {
      const data = JSON.parse(JSON.stringify(s));
      delete data.sound; delete data.music;
      await withTimeout(ref.set({ save: data, at: Date.now() }), 15000);
      lastSent = c; cloud.state = 'ok'; cloud.lastSync = Date.now();
    } catch (e) {
      dirty = true;
      if (e && e.code === 'invalid_argument') { cloud.state = 'readonly'; writing = false; return; }
      if (e && (e.code === 'revoked' || e.code === 'not_granted')) { cloud.state = 'off'; writing = false; return; }
      cloud.state = 'offline';
      clearTimeout(timer); timer = setTimeout(flush, 20000);
    }
    writing = false;
    if (dirty) schedule(800);
  }
  // Al salir de la página se intenta subir lo pendiente.
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty && loaded) { clearTimeout(timer); flush(); } });

  /* ---------- ventana HTML para copiar o pegar el código ---------- */
  let box = null;
  function closeBox() { if (box) { box.remove(); box = null; } }
  function makeBox(title, text, field, buttons) {
    closeBox();
    box = document.createElement('div');
    box.className = 'codebox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const card = document.createElement('div'); card.className = 'codebox-card';
    const h = document.createElement('h2'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    const ta = document.createElement('textarea');
    ta.spellcheck = false; ta.autocapitalize = 'off'; ta.autocomplete = 'off'; ta.rows = 4;
    if (field.value != null) { ta.value = field.value; ta.readOnly = true; }
    if (field.placeholder) ta.placeholder = field.placeholder;
    const msg = document.createElement('p'); msg.className = 'codebox-msg'; msg.setAttribute('aria-live', 'polite');
    const row = document.createElement('div'); row.className = 'codebox-row';
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button'; el.textContent = b.label; el.className = b.cls || '';
      el.addEventListener('click', () => b.onClick({ ta, msg, el }));
      row.appendChild(el);
    });
    card.append(h, p, ta, msg, row);
    box.appendChild(card);
    box.addEventListener('pointerdown', (e) => { if (e.target === box) closeBox(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeBox(); } });
    document.body.appendChild(box);
    setTimeout(() => { if (field.value != null) { ta.focus(); ta.select(); } else ta.focus(); }, 30);
    return ta;
  }
  async function copy(text, ta) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* sin portapapeles */ }
    try { ta.focus(); ta.select(); return document.execCommand('copy'); } catch (e) { return false; }
  }
  function showCode(code) {
    makeBox('Tu código de progreso',
      'Cópialo y guárdalo en un lugar seguro. En el teléfono nuevo, abre Ajustes › Cuenta › «Tengo un código» y pégalo.',
      { value: code },
      [
        { label: 'Copiar', cls: 'ok', onClick: async ({ ta, msg }) => { msg.textContent = (await copy(code, ta)) ? 'Código copiado.' : 'Selecciona el texto y cópialo a mano.'; } },
        { label: 'Cerrar', onClick: closeBox },
      ]);
  }
  function askCode(onValid) {
    makeBox('Recuperar progreso',
      'Pega el código que copiaste en tu otro teléfono. El progreso de este dispositivo se sustituirá por el del código.',
      { placeholder: 'PR1-…' },
      [
        { label: 'Recuperar', cls: 'ok', onClick: ({ ta, msg }) => {
          const d = decode(ta.value);
          if (!d) { msg.textContent = 'El código no es válido. Revisa que esté completo.'; msg.classList.add('bad'); return; }
          closeBox(); onValid(d);
        } },
        { label: 'Cancelar', onClick: closeBox },
      ]);
  }

  PR.Cuenta = {
    encode, decode, merge, start, cloud, showCode, askCode, closeBox,
    changed: () => schedule(),
    syncNow: () => { if (loaded) schedule(0); },
    get open() { return !!box; },
  };
})();
