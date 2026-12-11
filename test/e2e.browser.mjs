// Prueba de extremo a extremo en navegador real (Chromium + Playwright).
// Uso: node test/e2e.browser.mjs [carpeta-capturas]
import { createRequire } from 'node:module';
// Playwright se instala aparte (npm i -D playwright); aquí se resuelve como require global.
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeVideo, mockServer } from './helpers.js';

const shots = path.resolve(process.argv[2] || 'screenshots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-e2e-'));
const PORT = 3190;
const BASE = `http://localhost:${PORT}`;
const VID = await makeVideo(path.join(os.tmpdir(), 'vc-fixture-200s.mp4'), { seconds: 200 });

// Servidor SMTP local real: recibe el correo de verificación que envía la app.
const { SMTPServer } = await import('smtp-server');
const inbox = [];
const smtp = new SMTPServer({
  authOptional: true, disabledCommands: ['STARTTLS'], logger: false,
  onData(stream, _s, cb) { let raw = ''; stream.on('data', (d) => { raw += d; }); stream.on('end', () => { inbox.push(raw); cb(); }); },
});
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
// Simulador de la API de Anthropic (SOLO en pruebas) para el texto de publicación.
const claude = await mockServer((_req, body) => ({ body: {
  id: 'msg_e2e', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
  content: [{ type: 'text', text: JSON.stringify({ title: 'El ejemplo que nadie te contó', description: 'Guárdalo para verlo después y compártelo con quien lo necesite.', hashtags: ['ejemplo', 'tips', 'parati', 'viral', 'aprende'] }) }],
} }));

const srv = spawn(process.execPath, ['src/server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, PUBLIC_URL: BASE, NODE_ENV: 'development', ADMIN_EMAILS: 'laura@example.com',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.server.address().port), MAIL_FROM: 'VIRALCLIP AI <no-responder@viralclip.test>',
    ANTHROPIC_API_KEY: 'sk-ant-e2e', ANTHROPIC_BASE_URL: claude.url, BACKUP_INTERVAL_HOURS: '0', AUTO_RENDER: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let srvLog = '';
srv.stdout.on('data', (d) => { srvLog += d; });
srv.stderr.on('data', (d) => { srvLog += d; });
for (let i = 0; i < 50 && !srvLog.includes('escuchando'); i++) await new Promise((r) => setTimeout(r, 100));

const errors = [];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|status of 401/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(BASE);
  await page.waitForSelector('.hero2');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/1-portada.png` });

  await page.click('text=Crear cuenta gratis');
  await page.fill('#name', 'Laura Gómez');
  await page.fill('#email', 'laura@example.com');
  await page.fill('#password', 'una-clave-segura');
  await page.click('button:has-text("Crear cuenta")');
  await page.waitForSelector('#ferr:has-text("Términos")'); // sin aceptar términos no deja continuar
  await page.check('input[name=acceptTerms]');
  await page.click('button:has-text("Crear cuenta")');
  await page.waitForSelector('#verify');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/15-verificar-correo.png` });
  await page.click('#drop');
  await page.waitForSelector('.toast:has-text("confirma tu correo")');

  // Abre el enlace del correo recibido por SMTP (decodificando quoted-printable).
  for (let i = 0; i < 50 && !inbox.length; i++) await new Promise((r) => setTimeout(r, 100));
  const qp = (inbox[0] || '').replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const link = qp.match(/https?:\/\/[^\s"<]+#\/verificar\/[\w-]+/)?.[0];
  if (!link) throw new Error('No llegó el correo de verificación');
  await page.goto(link);
  await page.waitForSelector('h2:has-text("Correo confirmado")');
  await page.click('a:has-text("Ir a mi panel")');
  await page.waitForSelector('#drop:not(.locked)');
  if (await page.locator('#verify').count()) errors.push('El aviso de verificación sigue visible tras confirmar');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/2-panel-vacio.png` });

  await page.setInputFiles('#file', VID);
  // Pantalla de ajustes antes de procesar: vista previa, estilos y «Obtener clips».
  await page.waitForSelector('.cfg');
  await page.waitForSelector('#vinfo:has-text("min")');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/2b-ajustes.png`, fullPage: true });
  await page.click('#getclips');
  await page.waitForURL(/#\/proyecto\//, { timeout: 60e3 });
  await page.waitForSelector('#gallery .gclip', { timeout: 120e3 });
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/3a-galeria.png`, fullPage: true });
  await page.click('#vmode [data-v=list]');
  await page.waitForSelector('.clip');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/3-proyecto-momentos.png`, fullPage: true });

  const first = page.locator('.clip').first();
  await first.locator('select[name=layout]').selectOption('blur');
  await first.locator('[data-a=render]').click();
  await page.locator('.clip').first().locator('a:has-text("Descargar MP4")').waitFor({ timeout: 180e3 });
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/4-clip-listo.png`, fullPage: true });

  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.clip').first().locator('a:has-text("Descargar MP4")').click()]);
  const dlPath = path.join(dataDir, 'descarga.mp4');
  await dl.saveAs(dlPath);
  const size = fs.statSync(dlPath).size;
  if (size < 10000) throw new Error(`Descarga demasiado pequeña: ${size}`);
  console.log(`descarga OK: ${dl.suggestedFilename()} (${size} bytes)`);

  // Renombrar
  await page.click('#renp');
  await page.fill('#rt', 'Entrevista de prueba');
  await page.click('#modal .btn.primary');
  await page.waitForSelector('.proj-head h2:has-text("Entrevista de prueba")');

  // Editor de subtítulos: se inyecta una transcripción como la que guarda Whisper.
  const Database = createRequire(import.meta.url)('better-sqlite3');
  const pid = page.url().split('/').pop();
  const words = [];
  for (let t = 26; t < 60; t += 2) words.push({ word: t % 4 ? 'palabra' : 'ejemplo.', start: t, end: t + 1.5 });
  const sdb = new Database(path.join(dataDir, 'viralclip.db'));
  sdb.prepare('UPDATE projects SET transcript_json=? WHERE id=?').run(JSON.stringify({ words, segments: [] }), pid);
  sdb.close();
  await page.reload();
  await page.waitForSelector('.clip [data-a=captions]');
  const second = page.locator('.clip').nth(0);
  await second.locator('[data-a=captions]').click();
  await page.waitForSelector('#modal .caps input');
  await page.locator('#modal .caps input').first().fill('Texto corregido a mano');
  await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/12-editor-subtitulos.png` });
  await page.click('#modal .btn.primary');
  await page.waitForSelector('.toast:has-text("Subtítulos guardados")');

  // Texto para publicar con IA
  await page.locator('.clip').first().locator('[data-a=copy]').click();
  await page.waitForSelector('#modal #ct');
  if ((await page.inputValue('#modal #ch')) !== '#ejemplo #tips #parati #viral #aprende') errors.push('Hashtags del texto con IA incorrectos');
  await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/16-texto-publicar.png` });
  await page.click('#modal [data-close]');
  await page.waitForSelector('#modal', { state: 'hidden' });
  if (!(await page.locator('.clip').first().locator('[data-a=copy]').textContent()).includes('Ver texto')) errors.push('El botón no indica que ya hay texto');
  await page.locator('.clip').first().locator('input[name=subs]').check();
  await page.locator('.clip').first().locator('select[name=cstyle]').selectOption('resalte');
  await page.locator('.clip').first().locator('[data-a=render]').click();
  await page.locator('.clip').first().locator('.status .spin').waitFor({ timeout: 30e3 });
  await page.locator('.clip').first().locator('.chip.ok').waitFor({ timeout: 180e3 });
  const sub = await page.locator('.clip').first().textContent();
  if (!sub.includes('con subtítulos (Marcador rosa)')) errors.push('El clip no se generó con el estilo de subtítulos elegido');

  // Segundo clip y descarga de todos en ZIP
  await page.locator('.clip').nth(1).locator('[data-a=render]').click();
  const zipBtn = page.locator('#zipbox a:has-text("ZIP")');
  await zipBtn.waitFor({ timeout: 180e3 });
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/14-dos-clips-zip.png`, fullPage: true });
  const [zdl] = await Promise.all([page.waitForEvent('download'), zipBtn.click()]);
  const zipPath = path.join(dataDir, 'clips.zip');
  await zdl.saveAs(zipPath);
  const zipHead = fs.readFileSync(zipPath).subarray(0, 4).toString('hex');
  if (zipHead !== '504b0304') errors.push('El ZIP descargado no es válido');
  console.log(`zip OK: ${zdl.suggestedFilename()} (${fs.statSync(zipPath).size} bytes)`);

  // Panel de administración
  await page.goto(`${BASE}/#/admin`);
  await page.waitForSelector('.kpis');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/13-admin.png`, fullPage: true });


  await page.goto(`${BASE}/#/panel`);
  await page.waitForSelector('.proj');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/5-historial.png` });
  await page.goto(`${BASE}/#/planes`);
  await page.waitForSelector('.plans');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/6-planes.png`, fullPage: true });

  // Móvil
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await m.addCookies((await ctx.cookies()).map((c) => ({ ...c })));
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errors.push(String(e)));
  await mp.goto(`${BASE}/#/panel`);
  await mp.waitForSelector('.proj');
  await mp.waitForTimeout(500); await mp.screenshot({ path: `${shots}/7-movil-panel.png` });
  await mp.click('.proj');
  await mp.waitForSelector('#gallery .gclip');
  await mp.click('#vmode [data-v=list]');
  await mp.waitForSelector('.clip');
  await mp.waitForTimeout(500); await mp.screenshot({ path: `${shots}/8-movil-proyecto.png`, fullPage: true });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) errors.push('La página se desborda horizontalmente en móvil');
  await mp.goto(`${BASE}/`);
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  const ap = await anon.newPage();
  await ap.goto(BASE);
  await ap.waitForSelector('.hero2');
  await ap.waitForTimeout(500); await ap.screenshot({ path: `${shots}/9-movil-portada.png`, fullPage: true });

  // Páginas legales
  for (const k of ['terminos', 'privacidad', 'reembolsos']) {
    await page.goto(`${BASE}/#/${k}`);
    await page.waitForSelector('.legal h1');
  }
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/10-privacidad.png`, fullPage: true });

  // Cuenta: cambiar contraseña, cerrar sesión y volver a entrar con la nueva
  await page.goto(`${BASE}/#/cuenta`);
  await page.waitForSelector('#pw');
  await page.fill('#cur', 'una-clave-segura');
  await page.fill('#np', 'otra-clave-segura');
  await page.click('#pw button');
  await page.waitForSelector('.toast:has-text("Contraseña actualizada")');
  await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/11-cuenta.png`, fullPage: true });
  await page.click('#logout');
  await page.waitForSelector('.hero2');
  await page.goto(`${BASE}/#/entrar`);
  if (!(await page.locator('a:has-text("Olvidaste")').count())) errors.push('Falta "¿Olvidaste tu contraseña?" con el correo configurado');
  await page.fill('#email', 'laura@example.com');
  await page.fill('#password', 'otra-clave-segura');
  await page.click('button:has-text("Entrar")');
  await page.waitForSelector('.proj');
} catch (e) {
  errors.push(String(e));
} finally {
  await browser.close();
  srv.kill();
  smtp.close(); claude.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
if (errors.length) { console.error('ERRORES:\n' + errors.join('\n') + '\n--- log servidor ---\n' + srvLog); process.exit(1); }
console.log('E2E OK');
