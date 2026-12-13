/* Genera dist/index.html: el juego entero en un solo archivo (fuentes y código incluidos).
 * Uso: node juego-pociones/build.cjs */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const b64 = (p) => fs.readFileSync(path.join(ROOT, p)).toString('base64');

let css = read('css/style.css')
  .replace("url('../fonts/lilita-one.woff2')", `url(data:font/woff2;base64,${b64('fonts/lilita-one.woff2')})`)
  .replace("url('../fonts/nunito.woff2')", `url(data:font/woff2;base64,${b64('fonts/nunito.woff2')})`);
if (css.includes('../fonts/')) throw new Error('quedó una fuente sin incluir');

let html = read('index.html');
html = html.replace(/\s*<link rel="preload"[^>]*>/g, '');
html = html.replace('<link rel="stylesheet" href="css/style.css">', `<style>\n${css}</style>`);
html = html.replace(/<script src="(js\/[a-z]+\.js)"><\/script>/g, (_, f) => {
  const code = read(f);
  if (/<\/script/i.test(code)) throw new Error(`${f} contiene </script>`);
  return `<script>\n${code}</script>`;
});
if (/src="js\//.test(html) || /href="css\//.test(html)) throw new Error('quedó un archivo sin incluir');

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist', 'index.html'), html);
console.log(`dist/index.html: ${(html.length / 1024).toFixed(0)} KB`);
