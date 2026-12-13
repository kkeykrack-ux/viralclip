/* Prueba en navegador real: node juego-pociones/tests/e2e.cjs [carpeta-capturas]
 * Abre el juego, lo recorre con toques simulados y falla si hay errores en la consola. */
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'tests', 'capturas');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(viewport, label, deep) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: false });
  const page = await ctx.newPage();
  const errors = [];
  // El aviso «GPU stall due to ReadPixels» es un mensaje de rendimiento del WebGL por software del
  // navegador de pruebas (sin tarjeta gráfica) al copiar los modelos 3D; no es un error del juego.
  const benign = (t) => /GPU stall due to ReadPixels/.test(t);
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !benign(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
  const port = server.address().port;
  await page.goto(`http://127.0.0.1:${port}/index.html`);
  await page.waitForFunction(() => document.body.classList.contains('ready'));
  await sleep(700);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${label}-${n}.png`) });
  const P = (expr) => page.evaluate(expr);
  const tapBtn = async (id) => {
    const b = await P(`window.__pociones.buttons().find(b => b.id === ${JSON.stringify(id)})`);
    if (!b) throw new Error(`${label}: no existe el botón ${id} (pantalla ${await P('window.__pociones.screen')})`);
    const [x, y] = await P(`window.__pociones.toPage(${b.x}, ${b.y})`);
    await page.mouse.click(x, y);
  };
  const idle = async (max = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < max) { if (!(await P('window.__pociones.busy'))) return; await sleep(120); }
    const st = await P(`(() => { const g = window.__pociones.game; return g ? { busy: g.busy, ended: g.ended, moves: g.moves, dying: g.dying.length, modal: window.__pociones.modal, screen: window.__pociones.screen } : null; })()`);
    await shot('atascado');
    throw new Error(`${label}: la partida no termina de animar ${JSON.stringify(st)}`);
  };
  await shot('1-portada');
  await tapBtn('play'); await sleep(900);
  if ((await P('window.__pociones.screen')) !== 'map') throw new Error('no se abrió el mapa');
  await sleep(500);
  // Regalo diario: aparece en la primera visita del día.
  if ((await P('window.__pociones.modal')) !== 'gift') throw new Error('no apareció el regalo diario');
  await shot('2-regalo');
  const c0 = await P('window.__pociones.save.coins');
  await tapBtn('claim'); await sleep(500);
  if ((await P('window.__pociones.save.coins')) !== c0 + 20) throw new Error('el regalo diario no dio monedas');
  await tapBtn('claim'); await sleep(300);
  if (await P('window.__pociones.modal')) throw new Error('el regalo diario no se cerró');
  await shot('2-mapa');
  await tapBtn('lvl1'); await sleep(500);
  await shot('3-inicio-nivel');
  await tapBtn('start'); await sleep(1600);
  if ((await P('window.__pociones.screen')) !== 'game') throw new Error('no empezó la partida');
  await shot('4-partida');
  // Juega con deslizamientos reales de dedo.
  const plays = deep ? 40 : 6;
  for (let i = 0; i < plays; i++) {
    await idle();
    const st = await P('({ modal: window.__pociones.modal, moves: window.__pociones.game.moves })');
    if (st.modal) break;
    const mv = await P(`(() => { const b = window.__pociones.game.board; const all = b.allMoves(); return all[Math.floor(Math.random() * all.length)]; })()`);
    if (!mv) throw new Error('sin jugadas');
    const [x1, y1] = await P(`window.__pociones.cellCenter(${mv[0][0]}, ${mv[0][1]})`);
    const [x2, y2] = await P(`window.__pociones.cellCenter(${mv[1][0]}, ${mv[1][1]})`);
    await page.mouse.move(x1, y1); await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 });
    await page.mouse.up();
    await sleep(150);
    if (i === 2) await shot('5-cascada');
  }
  await idle(30000);
  const end = await P('({ modal: window.__pociones.modal, moves: window.__pociones.game.moves, score: window.__pociones.game.tr.score })');
  await sleep(2200);
  await shot('6-final');
  // Potenciador: escoba sobre una fila
  if (!end.modal) {
    await tapBtn('boost-broom'); await sleep(200); await shot('7-potenciador');
    const [x, y] = await P('window.__pociones.cellCenter(3, 3)');
    await page.mouse.click(x, y); await idle(); await sleep(300);
  }
  // Pausa y tienda
  if (!(await P('window.__pociones.modal'))) {
    await tapBtn('pause'); await sleep(400); await shot('8-pausa');
    await tapBtn('resume'); await sleep(300);
  }
  // Fuerza una victoria para ver la ventana de nivel superado
  if (deep && !(await P('window.__pociones.modal'))) {
    await P(`(() => { const g = window.__pociones.game; g.tr.goals.forEach(x => x.done = x.n - 1); })()`);
    for (let i = 0; i < 30; i++) {
      await idle(30000);
      if (await P('window.__pociones.modal')) break;
      const mv = await P(`window.__pociones.game.board.findMove()`);
      const [x1, y1] = await P(`window.__pociones.cellCenter(${mv[0][0]}, ${mv[0][1]})`);
      const [x2, y2] = await P(`window.__pociones.cellCenter(${mv[1][0]}, ${mv[1][1]})`);
      await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
      await sleep(200);
    }
    await idle(60000);
    await sleep(3200);
    await shot('9-victoria');
  }
  const modal = await P('window.__pociones.modal');
  if (modal === 'win') { await tapBtn('next'); await sleep(1200); await shot('10-mapa-tras-victoria'); }
  // Derrota: nivel 2 con un solo movimiento, comprar +5 y seguir jugando
  if (deep && (await P('window.__pociones.modal')) === 'start') {
    await tapBtn('start'); await sleep(1600);
    await P('window.__pociones.game.moves = 1');
    await idle();
    const mv = await P('window.__pociones.game.board.findMove()');
    const [x1, y1] = await P(`window.__pociones.cellCenter(${mv[0][0]}, ${mv[0][1]})`);
    const [x2, y2] = await P(`window.__pociones.cellCenter(${mv[1][0]}, ${mv[1][1]})`);
    await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
    await idle(); await sleep(700);
    if ((await P('window.__pociones.modal')) !== 'lose') throw new Error('no apareció la ventana de derrota');
    await shot('13-derrota');
    const coins = await P('window.__pociones.save.coins');
    await tapBtn('extra'); await sleep(500);
    const st = await P('({ modal: window.__pociones.modal, moves: window.__pociones.game.moves, coins: window.__pociones.save.coins })');
    if (st.modal || st.moves !== 5 || st.coins !== coins - 100) throw new Error('la compra de movimientos falló ' + JSON.stringify(st));
    await shot('14-mas-movimientos');
    await tapBtn('pause'); await sleep(300); await tapBtn('tomap'); await sleep(1200);
  }
  if ((await P('window.__pociones.modal')) === 'start') { await tapBtn('close'); await sleep(300); }
  if (deep && (await P('window.__pociones.screen')) === 'map') {
    // Segundo mundo: nivel con hielo.
    await P('(() => { window.__pociones.save.unlocked = 21; window.__pociones.focusLevel(21); })()'); await sleep(400);
    await shot('15-mapa-mundo2');
    await tapBtn('lvl21'); await sleep(500); await shot('16-inicio-hielo');
    await tapBtn('start'); await sleep(1600);
    const ice0 = await P('(() => { let n = 0; window.__pociones.game.board.eachCell((c) => { n += c.ice; }); return n; })()');
    if (ice0 !== 16) throw new Error('el nivel 21 no tiene hielo: ' + ice0);
    for (let i = 0; i < 8; i++) {
      await idle();
      if (await P('window.__pociones.modal')) break;
      const mv = await P(`(() => { const b = window.__pociones.game.board; const all = b.allMoves(); const ic = all.filter(m => m.some(([r, c]) => b.cells[r][c].ice)); const l = ic.length ? ic : all; return l[Math.floor(Math.random() * l.length)]; })()`);
      const [x1, y1] = await P(`window.__pociones.cellCenter(${mv[0][0]}, ${mv[0][1]})`);
      const [x2, y2] = await P(`window.__pociones.cellCenter(${mv[1][0]}, ${mv[1][1]})`);
      await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
      await sleep(150);
    }
    await idle(30000);
    await shot('17-partida-hielo');
    const goal = await P('window.__pociones.game.tr.goals[0].done');
    if (!(goal > 0)) throw new Error('no se derritió ningún hielo');
    const m2 = await P('window.__pociones.modal');
    if (m2 === 'win') { await sleep(2500); await tapBtn('next'); await sleep(1200); if ((await P('window.__pociones.modal')) === 'start') { await tapBtn('close'); await sleep(300); } }
    else { if (!m2) { await tapBtn('pause'); await sleep(300); } await tapBtn('tomap'); await sleep(1200); }
    if ((await P('window.__pociones.screen')) !== 'map') throw new Error('no se volvió al mapa desde el nivel 21');
  }
  if ((await P('window.__pociones.screen')) === 'map') { await tapBtn('shop'); await sleep(400); await shot('11-tienda'); await tapBtn('close'); await sleep(300); await tapBtn('settings'); await sleep(400); await shot('12-ajustes'); }
  await browser.close();
  return errors;
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let fail = false;
  const sizes = [
    [{ width: 390, height: 844 }, 'movil', true],
    [{ width: 360, height: 640 }, 'movil-pequeno', false],
    [{ width: 1366, height: 768 }, 'escritorio', false],
    [{ width: 820, height: 1180 }, 'tableta', false],
  ];
  for (const [vp, label, deep] of sizes) {
    try {
      const errs = await run(vp, label, deep);
      if (errs.length) { fail = true; console.log(`✗ ${label}:\n  ` + errs.join('\n  ')); } else console.log(`✓ ${label}: sin errores`);
    } catch (e) { fail = true; console.log(`✗ ${label}: ${e.message}`); }
  }
  server.close();
  process.exit(fail ? 1 : 0);
})();
