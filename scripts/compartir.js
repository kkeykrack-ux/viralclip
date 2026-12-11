#!/usr/bin/env node
// Publica VIRALCLIP desde tu computadora con una dirección https:// gratuita (Cloudflare Quick Tunnel).
// Uso: npm run compartir
//
// 1. Abre un túnel de Cloudflare hacia este equipo (no hace falta cuenta ni tarjeta).
// 2. Arranca el servidor con PUBLIC_URL = la dirección del túnel (los enlaces de los correos,
//    la protección CSRF y PayPal dependen de ella) y en modo producción (cookies seguras).
// La dirección cambia cada vez que lo ejecutas y deja de funcionar al cerrar esta ventana
// o apagar la computadora. Es para probar y enseñar la plataforma; para clientes, usa un servidor.
import { spawn, spawnSync } from 'node:child_process';
import { loadDotEnv } from '../src/config.js';

loadDotEnv();
const PORT = process.env.PORT || '3000';
const isWin = process.platform === 'win32';

const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore', shell: isWin }).status === 0;
if (!has('cloudflared')) {
  console.error('\nFalta "cloudflared" (el programa gratuito de Cloudflare que crea el túnel).');
  console.error(isWin
    ? 'Instálalo en PowerShell con:  winget install --id Cloudflare.cloudflared\nLuego cierra y vuelve a abrir la ventana, y ejecuta otra vez: npm run compartir\n'
    : 'Instrucciones: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/\n');
  process.exit(1);
}

console.log('Abriendo el túnel de Cloudflare…');
const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { shell: isWin });
let server = null;
let url = null;

const stop = () => {
  server?.kill('SIGTERM');
  tunnel.kill();
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const timer = setTimeout(() => {
  if (url) return;
  console.error('Cloudflare no respondió en 60 s. Revisa tu conexión a internet y vuelve a intentarlo.');
  stop();
}, 60e3);

let log = '';
const onData = (d) => {
  log = (log + String(d)).slice(-4000);
  const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!m || url) return;
  url = m[0];
  clearTimeout(timer);
  server = spawn(process.execPath, ['src/server.js'], {
    stdio: 'inherit',
    env: { ...process.env, PORT, PUBLIC_URL: url, NODE_ENV: 'production' },
  });
  server.on('exit', (code) => { console.log(`El servidor se detuvo (código ${code}).`); tunnel.kill(); process.exit(code || 0); });
  console.log(`\n==============================================================`);
  console.log(`  VIRALCLIP AI está en línea:  ${url}`);
  console.log(`  Ábrela en el teléfono o compártela. Para detenerla: Ctrl + C`);
  console.log(`==============================================================\n`);
};
tunnel.stdout.on('data', onData);
tunnel.stderr.on('data', onData);
tunnel.on('exit', (code) => {
  if (!url) {
    console.error(`No se pudo abrir el túnel (cloudflared terminó con código ${code}).`);
    const lines = log.split(/\r?\n/).filter((l) => /ERR|error|failed|429|Too Many/i.test(l)).slice(-5);
    if (lines.length) console.error('Lo que respondió Cloudflare:\n  ' + lines.join('\n  '));
    if (/429|Too Many/i.test(log)) console.error('Cloudflare limita cuántos túneles gratuitos se abren seguidos: espera unos minutos y vuelve a intentarlo.');
  }
  else console.log('Se cerró el túnel de Cloudflare.');
  server?.kill('SIGTERM');
  process.exit(code || 0);
});
