/* Prueba de la cuenta: node juego-pociones/tests/cuenta.cjs [carpeta-capturas]
 * 1) Código de transferencia: copiar, borrar el progreso y recuperarlo con el código.
 * 2) Nube simulada: lo jugado en un «teléfono» aparece en otro con la misma cuenta,
 *    y un teléfono nuevo sin jugar nunca pisa lo guardado. */
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'tests', 'capturas');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { throw new Error(m); };

/* Nube falsa compartida por los «teléfonos» (vive en Node). */
const cloud = new Map();
let writes = 0;
const FAKE = `(() => {
  const snap = (v) => ({ exists: v != null, data: () => (v == null ? undefined : v), metadata: { fromCache: false, hasPendingWrites: false } });
  const db = { doc: (p) => ({ path: p, get: async () => snap(await window.__cloudGet(p)), set: async (d) => { await window.__cloudSet(p, d); } }) };
  const user = { id: async () => 'u-ana', me: async () => ({ id: 'u-ana', name: 'Ana' }) };
  window.claude = { use: (n) => new Promise((r) => setTimeout(() => r(n === 'db' ? db : n === 'user' ? user : null), 300)) };
})();`;

async function phone(browser, withCloud) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  const benign = (t) => /GPU stall due to ReadPixels/.test(t);
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !benign(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  if (withCloud) {
    await page.exposeFunction('__cloudGet', (p) => (cloud.has(p) ? JSON.parse(cloud.get(p)) : null));
    await page.exposeFunction('__cloudSet', (p, d) => { writes++; cloud.set(p, JSON.stringify(d)); });
    await page.addInitScript(FAKE);
  }
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction(() => document.body.classList.contains('ready'));
  await sleep(600);
  const P = (e) => page.evaluate(e);
  const tap = async (id) => {
    const b = await P(`window.__pociones.buttons().find(b => b.id === ${JSON.stringify(id)})`);
    if (!b) fail(`no existe el botón ${id}`);
    const [x, y] = await P(`window.__pociones.toPage(${b.x}, ${b.y})`);
    await page.mouse.click(x, y); await sleep(350);
  };
  const toMap = async () => {
    await tap('play'); await sleep(700);
    if ((await P('window.__pociones.modal')) === 'gift') { await tap('claim'); await tap('claim'); }
  };
  return { ctx, page, P, tap, toMap, errors, shot: (n) => page.screenshot({ path: path.join(OUT, `cuenta-${n}.png`) }) };
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    /* ---- 1) código de transferencia ---- */
    const A = await phone(browser, false);
    // botones de la portada
    for (const [id, want] of [['profile', 'account'], ['coins', 'shop'], ['shop', 'shop'], ['account-open', 'account'], ['settings', 'settings'], ['gift', 'gift']]) {
      await A.tap(id);
      if ((await A.P('window.__pociones.modal')) !== want) fail(`la portada: ${id} no abrió ${want}`);
      if (want === 'gift') { await A.tap('claim'); await A.tap('claim'); }
      else await A.tap('close');
      if (await A.P('window.__pociones.modal')) fail(`la portada: ${id} no se cerró`);
    }
    await A.tap('gift');
    if (!(await A.P('window.__pociones.modal')) ) fail('el regalo ya recogido no abrió');
    await A.tap('claim');
    await A.toMap();
    await A.P(`(() => { const s = window.__pociones.save; s.unlocked = 12; s.coins = 777; for (let i = 1; i < 12; i++) { s.stars[i] = 1 + i % 3; s.best[i] = 1000 * i; } s.boosters.fire = 9; window.__pociones.touch(); })()`);
    await A.tap('settings'); await A.shot('1-ajustes');
    await A.tap('account'); await A.shot('2-cuenta-sin-nube');
    if ((await A.P('window.__pociones.modal')) !== 'account') fail('no se abrió la cuenta');
    await A.tap('code-show');
    const code = await A.page.inputValue('.codebox textarea');
    if (!/^PR1-[A-Za-z0-9_-]+-[0-9A-Z]{4}$/.test(code)) fail('código raro: ' + code);
    console.log('código:', code.length, 'caracteres');
    await A.shot('3-codigo');
    await A.page.click('.codebox button:has-text("Cerrar")'); await sleep(200);
    if (await A.page.$('.codebox')) fail('la ventana del código no se cerró');
    await A.tap('close'); await sleep(200);
    await A.tap('reset'); await A.tap('yes');
    if ((await A.P('window.__pociones.save.unlocked')) !== 1) fail('no se borró');
    // código inválido
    await A.tap('settings'); await A.tap('account'); await A.tap('code-in');
    await A.page.fill('.codebox textarea', code.slice(0, -2) + 'ZZ');
    await A.page.click('.codebox button:has-text("Recuperar")'); await sleep(150);
    if (!/no es válido/.test(await A.page.textContent('.codebox-msg'))) fail('aceptó un código dañado');
    await A.page.fill('.codebox textarea', '  ' + code + '\n');
    await A.page.click('.codebox button:has-text("Recuperar")'); await sleep(400);
    await A.shot('4-confirmar');
    await A.tap('imp-yes'); await sleep(300);
    const s = await A.P('window.__pociones.save');
    if (s.unlocked !== 12 || s.coins !== 777 || s.stars[5] !== 3 || s.best[11] !== 11000 || s.boosters.fire !== 9) fail('no se recuperó bien: ' + JSON.stringify(s));
    await A.shot('5-recuperado');
    const stored = await A.P(`JSON.parse(localStorage.getItem('pociones-revueltas-v1')).unlocked`);
    if (stored !== 12) fail('no quedó guardado en el aparato');
    if (A.errors.length) fail('errores: ' + A.errors.join(' | '));
    await A.ctx.close();

    /* ---- 2) nube simulada ---- */
    const B = await phone(browser, true);   // teléfono nuevo sin jugar
    await sleep(1500);
    if (writes) fail('un teléfono sin jugar escribió en la nube');
    await B.toMap(); await sleep(2500);       // recoger el regalo sí es progreso: se sube
    const w1 = writes;
    if (!w1) fail('el regalo no se subió a la nube');
    await B.P(`(() => { const s = window.__pociones.save; s.unlocked = 9; s.stars[3] = 3; s.coins = 400; window.__pociones.touch(); })()`);
    await sleep(2500);
    if (JSON.parse(cloud.get('data/users/u-ana/progreso')).save.unlocked !== 9) fail('la nube no tiene el progreso');
    await B.tap('settings'); await B.tap('account'); await sleep(300); await B.shot('6-cuenta-nube');
    await B.ctx.close();

    const C = await phone(browser, true);   // otro teléfono, misma cuenta
    await sleep(1800);
    const c = await C.P('window.__pociones.save');
    if (c.unlocked !== 9 || c.stars[3] !== 3 || c.coins !== 400) fail('el teléfono nuevo no recuperó el progreso: ' + JSON.stringify(c));
    await C.toMap(); await sleep(300); await C.shot('7-telefono-nuevo');
    // un borrado en este teléfono también manda en la nube
    await C.tap('settings'); await C.tap('reset'); await C.tap('yes'); await sleep(2500);
    if (JSON.parse(cloud.get('data/users/u-ana/progreso')).save.unlocked !== 1) fail('el borrado no llegó a la nube');
    if (B.errors.length || C.errors.length) fail('errores: ' + B.errors.concat(C.errors).join(' | '));
    await C.ctx.close();
    console.log('cuenta: todo bien, escrituras en la nube:', writes);
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
