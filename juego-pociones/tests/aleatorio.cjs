/* Prueba de estrés: node juego-pociones/tests/aleatorio.cjs [semilla] [pasos]
 * Toca botones y casillas al azar, cambia el tamaño de la ventana y simula cambios de pestaña.
 * Falla si hay errores en la consola o si el juego se queda ocupado más de 25 segundos. */
'use strict';
const { chromium } = require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{const p=path.join(ROOT,q.url.split('?')[0].slice(1)||'index.html');if(!p.startsWith(ROOT)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':T[path.extname(p)]});fs.createReadStream(p).pipe(r)});
const seed=+process.argv[2]||1, STEPS=+process.argv[3]||600;
let s=seed;const rnd=()=>{s=(s*16807)%2147483647;return s/2147483647};
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch();
const pg=await b.newPage({viewport:{width:390,height:844}});
const errs=[];pg.on('pageerror',e=>errs.push('pageerror '+e.message+' '+(e.stack||'').split('\n')[1]));pg.on('console',m=>{if((m.type()==='error'||m.type()==='warning')&&!/GPU stall/.test(m.text()))errs.push(m.type()+' '+m.text())});
if(seed%2) await pg.addInitScript(()=>localStorage.setItem('pociones-revueltas-v1',JSON.stringify({v:1,unlocked:40,stars:{},best:{},coins:5000,boosters:{spoon:9,fire:9,broom:9},sound:true,music:true})));
await pg.goto('http://127.0.0.1:'+srv.address().port+'/index.html');await pg.waitForFunction(()=>document.body.classList.contains('ready'));
const P=e=>pg.evaluate(e);let busySince=null;const log=[];
for(let i=0;i<STEPS;i++){try{
  const st=await P('({s:window.__pociones.screen,m:window.__pociones.modal,busy:window.__pociones.busy,ended:window.__pociones.game&&window.__pociones.game.ended})');
  if(st.busy){busySince=busySince||Date.now(); if(Date.now()-busySince>25000){errs.push('BLOQUEO: ocupado >25s '+JSON.stringify(st)+' '+log.slice(-5).join(' | '));break;}} else busySince=null;
  const r=rnd();
  if(r<0.03){const vw=[[390,844],[360,640],[1366,768],[820,1180],[844,390]][Math.floor(rnd()*5)];await pg.setViewportSize({width:vw[0],height:vw[1]});log.push('resize '+vw);}
  else if(r<0.05){await P("document.dispatchEvent(new Event('visibilitychange'))");log.push('vis');}
  else if(r<0.55||st.s!=='game'){const bs=await P('window.__pociones.buttons()');if(bs.length){const bt=bs[Math.floor(rnd()*bs.length)];if(/reset|confirm/.test(bt.id)&&rnd()<0.8)continue;const [x,y]=await P(`window.__pociones.toPage(${bt.x},${bt.y})`);await pg.mouse.click(x,y);log.push(st.s+'/'+st.m+':'+bt.id);}}
  else {const mv=await P(`(()=>{const g=window.__pociones.game;if(!g)return null;const b=g.board;const a=b.allMoves();if(!a.length)return null;return a[Math.floor(${rnd()}*a.length)]})()`);
    if(mv){const [x1,y1]=await P(`window.__pociones.cellCenter(${mv[0][0]},${mv[0][1]})`);const [x2,y2]=await P(`window.__pociones.cellCenter(${mv[1][0]},${mv[1][1]})`);
      if(rnd()<0.3){await pg.mouse.click(x1,y1);await pg.mouse.click(x2,y2);}else{await pg.mouse.move(x1,y1);await pg.mouse.down();await pg.mouse.move(x2,y2,{steps:3});await pg.mouse.up();}log.push('swap');}
    else {const [x,y]=await P(`window.__pociones.toPage(${rnd()*390},${rnd()*844})`);await pg.mouse.click(x,y);log.push('tap');}}
  }catch(e){if(!/reading .lay.|null/.test(e.message))throw e;}
  await pg.waitForTimeout(40+rnd()*250);
}
const fin=await P('({s:window.__pociones.screen,m:window.__pociones.modal,save:window.__pociones.save})');
console.log('semilla',seed,'fin',fin.s,fin.m,'nivel',fin.save.unlocked,'monedas',fin.save.coins,'errores:',errs.length?'\n'+errs.slice(0,8).join('\n'):'0');
await b.close();srv.close();process.exit(errs.length?1:0);})();
