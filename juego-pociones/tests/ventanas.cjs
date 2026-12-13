/* Recorre todas las ventanas y guarda una captura de cada una: node juego-pociones/tests/ventanas.cjs carpeta [ancho alto]
 * Falla si alguna ventana no se abre o si aparece un error en la consola. */
const { chromium } = require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..'),OUT=process.argv[2],VW=+process.argv[3]||390,VH=+process.argv[4]||844;
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{const p=path.join(ROOT,q.url.split('?')[0].slice(1)||'index.html');if(!p.startsWith(ROOT)||!fs.existsSync(p)){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':T[path.extname(p)]||'text/plain'});fs.createReadStream(p).pipe(r)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch();
const pg=await b.newPage({viewport:{width:VW,height:VH},deviceScaleFactor:1});const errs=[];
pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await pg.goto('http://127.0.0.1:'+srv.address().port+'/index.html');await pg.waitForFunction(()=>document.body.classList.contains('ready'));await sleep(1200);
const P=e=>pg.evaluate(e);let n=0;
const shot=async(name)=>{await sleep(450);await pg.screenshot({path:`${OUT}/${String(++n).padStart(2,'0')}-${name}.png`});};
const tap=async(id)=>{const bt=await P(`window.__pociones.buttons().find(b=>b.id===${JSON.stringify(id)})`);if(!bt)throw new Error('no '+id+' en '+await P('window.__pociones.screen'));const [x,y]=await P(`window.__pociones.toPage(${bt.x},${bt.y})`);await pg.mouse.click(x,y);await sleep(250);};
await shot('portada');
for(const [id,name] of [['gift','regalo'],['coins','tienda'],['account-open','cuenta'],['settings','ajustes']]){await tap(id);await shot(name);if(name==='regalo'){await tap('claim');await tap('claim');}else await tap('close');}
await tap('settings');await tap('reset');await shot('borrar');await tap('no');await tap('close');
await tap('play');await sleep(900);await shot('mapa');
await tap('lvl1');await shot('inicio-nivel');await tap('start');await sleep(1600);await shot('partida');
await tap('pause');await shot('pausa');await tap('resume');
await P(`(()=>{window.__pociones.game.moves=1})()`);
const mv=await P('window.__pociones.game.board.findMove()');const [x1,y1]=await P(`window.__pociones.cellCenter(${mv[0][0]},${mv[0][1]})`);const [x2,y2]=await P(`window.__pociones.cellCenter(${mv[1][0]},${mv[1][1]})`);
await pg.mouse.move(x1,y1);await pg.mouse.down();await pg.mouse.move(x2,y2,{steps:4});await pg.mouse.up();
for(let i=0;i<80&&!(await P('window.__pociones.modal'));i++)await sleep(150);await sleep(500);await shot('derrota');
await tap('retry');await sleep(1800);
await P(`(()=>{const g=window.__pociones.game;g.tr.goals.forEach(x=>x.done=x.n-1);})()`);
for(let i=0;i<20&&!(await P('window.__pociones.modal'));i++){while(await P('window.__pociones.busy'))await sleep(100);if(await P('window.__pociones.modal'))break;const m=await P('window.__pociones.game.board.findMove()');const [a,c]=await P(`window.__pociones.cellCenter(${m[0][0]},${m[0][1]})`);const [d,e]=await P(`window.__pociones.cellCenter(${m[1][0]},${m[1][1]})`);await pg.mouse.move(a,c);await pg.mouse.down();await pg.mouse.move(d,e,{steps:4});await pg.mouse.up();await sleep(300);}
for(let i=0;i<100&&(await P('window.__pociones.modal'))!=='win';i++)await sleep(150);await sleep(3000);await shot('victoria');
if(errs.length){console.error('FALLO',errs);process.exitCode=1}else console.log('ventanas: sin errores');await b.close();srv.close();})().catch(e=>{console.error('FALLO',e.message);process.exit(1)});
