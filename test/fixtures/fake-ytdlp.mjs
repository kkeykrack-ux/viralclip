// yt-dlp simulado para pruebas (sin red): responde como el real a lo que usa VIRALCLIP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const args = process.argv.slice(2);
const url = args[args.length - 1];
if (args.includes('--version')) { console.log('2026.12.06'); process.exit(0); }
if (/netflix\.com/.test(url)) { console.error('ERROR: [Netflix] 80000000: This video is DRM protected'); process.exit(1); }
if (/v=privado/.test(url)) { console.error('ERROR: [youtube] privado: Private video. Sign in if you\'ve been granted access'); process.exit(1); }
const long = /v=largo/.test(url), live = /v=endirecto|kick\.com/.test(url), soon = /v=proximo/.test(url);
if (args.includes('--dump-single-json')) {
  if (live) console.log(JSON.stringify({ title: 'Partido en vivo', is_live: true, live_status: 'is_live', channel: 'Canal de prueba' }));
  else if (soon) console.log(JSON.stringify({ title: 'Directo de mañana', is_live: false, live_status: 'is_upcoming' }));
  else if (/tiktok\.com/.test(url)) console.log(JSON.stringify({ title: 'Pelea en la casa', duration: 90, uploader: 'fans_reality', extractor_key: 'TikTok', live_status: 'not_live' }));
  else console.log(JSON.stringify({ title: long ? 'Charla eterna' : 'Entrevista en YouTube', duration: long ? 7200 : 90, channel: 'Canal de prueba', live_status: 'not_live' }));
  process.exit(0);
}
// -g: dirección de la señal del directo (aquí, un archivo local que ffmpeg lee como si fuera la emisión).
// v=endirectoNF…: la primera vez YouTube no ofrece formato (como con un yt-dlp desactualizado).
if (args.includes('-g') && /endirectoNF/.test(url)) {
  const flag = path.join(os.tmpdir(), `vc-fake-nf-${url.replace(/\W/g, '')}`);
  if (!fs.existsSync(flag)) {
    fs.writeFileSync(flag, '1');
    console.error('ERROR: [youtube] endirectoNF1: Requested format is not available. Use --list-formats for a list of available formats');
    process.exit(1);
  }
}
if (args.includes('-g')) { console.log(process.env.FAKE_YT_SOURCE); process.exit(0); }
const out = args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4');
for (const p of [10, 55.5, 100]) console.log(`[download] ${p}% of 10.00MiB at 1.00MiB/s ETA 00:01`);
fs.copyFileSync(process.env.FAKE_YT_SOURCE, out);
