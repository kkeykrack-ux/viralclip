/* Prueba de las vidas: node juego-pociones/tests/vidas.cjs [carpeta de capturas]
 * Pierde, reintenta, sale con jugadas hechas, se queda sin vidas, espera la recarga y rellena con monedas. */
const { chromium } = require('playwright');const http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert');
const ROOT=path.join(__dirname,'..'),OUT=process.argv[2]||fs.mkdtempSync(path.join(require('os').tmpdir(),'vidas-')),VW=390,VH=735;
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{const p=path.join(ROOT,q.url.split('?')[0].slice(1)||'index.html');if(!p.startsWith(ROOT)||!fs.existsSync(p)){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':T[path.extname(p)]||'text/plain'});fs.createReadStream(p).pipe(r)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch();
const pg=await b.newPage({viewport:{width:VW,height:VH},deviceScaleFactor:VW<380?1:2});const errs=[];
pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await pg.goto('http://127.0.0.1:'+srv.address().port+'/index.html');await pg.waitForFunction(()=>document.body.classList.contains('ready'));await sleep(1000);
const P=e=>pg.evaluate(e);let n=0;
const shot=async(name)=>{await sleep(500);await pg.screenshot({path:`${OUT}/${String(++n).padStart(2,'0')}-${name}.png`});};
const tap=async(id)=>{const bt=await P(`window.__pociones.buttons().find(b=>b.id===${JSON.stringify(id)})`);if(!bt)throw new Error('no '+id+' en '+await P('window.__pociones.screen')+'/'+await P('window.__pociones.modal'));const [x,y]=await P(`window.__pociones.toPage(${bt.x},${bt.y})`);await pg.mouse.click(x,y);await sleep(250);};
const S=()=>P('({l:window.__pociones.save.lives,t:window.__pociones.save.livesT,c:window.__pociones.save.coins,sc:window.__pociones.screen,m:window.__pociones.modal})');
const loseNow=async()=>{await P('window.__pociones.game.moves=1');const mv=await P('window.__pociones.game.board.findMove()');const [x1,y1]=await P(`window.__pociones.cellCenter(${mv[0][0]},${mv[0][1]})`);const [x2,y2]=await P(`window.__pociones.cellCenter(${mv[1][0]},${mv[1][1]})`);
await pg.mouse.move(x1,y1);await pg.mouse.down();await pg.mouse.move(x2,y2,{steps:4});await pg.mouse.up();for(let i=0;i<80&&(await P('window.__pociones.modal'))!=='lose';i++)await sleep(150);};
await tap('gift');await tap('claim');await tap('claim');
await P(`(()=>{const s=window.__pociones.save;s.unlocked=5;for(let i=1;i<=4;i++)s.stars[i]=2;window.__pociones.touch();})()`);
await tap('play');await sleep(900);await P('window.__pociones.focusLevel(4)');await sleep(300);await shot('mapa-5vidas');
await tap('lvl4');await shot('inicio');await tap('start');await sleep(2200);
await loseNow();await shot('derrota');assert.strictEqual((await S()).l,5,'empieza con 5 vidas');
await tap('retry');await sleep(2000);assert.strictEqual((await S()).l,4,'perder quita 1 vida');
await tap('pause');await shot('pausa-sin-jugar');await tap('resume');
// jugar una y pausar
const mv=await P('window.__pociones.game.board.findMove()');const [x1,y1]=await P(`window.__pociones.cellCenter(${mv[0][0]},${mv[0][1]})`);const [x2,y2]=await P(`window.__pociones.cellCenter(${mv[1][0]},${mv[1][1]})`);
await pg.mouse.move(x1,y1);await pg.mouse.down();await pg.mouse.move(x2,y2,{steps:4});await pg.mouse.up();await sleep(2500);
await tap('pause');await shot('pausa-cuesta');await tap('tomap');await sleep(1500);assert.strictEqual((await S()).l,3,'salir con jugadas hechas quita 1 vida');await shot('mapa-timer');
// dejar en 1 vida, perder => 0
await P('(()=>{const s=window.__pociones.save;s.lives=1;s.livesT=Date.now()-60000;})()');
await tap('lvl4');await tap('start');await sleep(2200);await loseNow();await tap('retry');await sleep(1800);{const st=await S();assert.strictEqual(st.l,0);assert.strictEqual(st.sc,'map');assert.strictEqual(st.m,'lives','sin vidas se abre la ventana de vidas en el mapa');}await shot('sin-vidas');
// recarga simulada: 5 min antes
await P('window.__pociones.save.livesT=Date.now()-5*60*1000-1000');await sleep(300);assert.strictEqual((await S()).l,1,'a los 5 minutos vuelve 1 vida');await shot('recargada');
await tap('refill');await sleep(300);{const st=await S();assert.strictEqual(st.l,5);assert.strictEqual(st.c,20,'rellenar cuesta 150 monedas');assert.strictEqual(st.m,'start');}await shot('rellenada');
assert.deepStrictEqual(errs,[],'errores en la consola');console.log('vidas: todo bien');await b.close();srv.close();})().catch(e=>{console.error('FALLO',e.message);process.exit(1)});
