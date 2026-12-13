import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeVideo } from './helpers.js';
import { planFraming, trackExpr, analyzeFraming } from '../src/framing.js';
import { renderClip, probe, run } from '../src/media.js';
import { fileURLToPath } from 'node:url';

const face = (cx, w = 0.08) => ({ cx, w, h: w * 1.6, score: 0.9 });
const at = (t, ...faces) => ({ t, faces });

test('la cámara sigue a la persona con suavidad y, donde no hay nadie, se queda quieta a pantalla completa', () => {
  const samples = [at(0.3, face(0.3)), at(1, face(0.31)), at(1.6, face(0.33)), at(2.3, face(0.7)), at(3, face(0.72)),
    at(3.6, face(0.71)), at(4.3), at(5, face(0.7)), at(6.3), at(7), at(7.6), at(8.3)];
  const plan = planFraming({ samples, cuts: [6], dur: 9, srcW: 1920, srcH: 1080 });
  assert.equal(plan.win, 0.316); // ventana 9:16 de un video 16:9
  const [a, b] = plan.scenes;
  assert.equal(a.mode, 'track');
  assert.equal(a.keys[0][1], 0.3);
  // Un salto puntual no mueve la cámara; dos seguidos sí, en una panorámica corta.
  assert.equal(a.keys.length, 3);
  assert.ok(a.keys[2][1] > 0.65 && a.keys[2][0] - a.keys[1][0] < 0.61);
  assert.deepEqual([b.mode, b.start, b.end, b.keys[0][1]], ['track', 6, 9, 0.5]);
  assert.match(trackExpr(plan.scenes), /^if\(lt\(t,/);
});

test('grupo que cabe: se centra en todos; video vertical: sin recorte; sin caras: centro a pantalla completa', () => {
  const plan = planFraming({ samples: [at(0.3, face(0.4), face(0.56)), at(1, face(0.4), face(0.56))], cuts: [], dur: 2, srcW: 1920, srcH: 1080 });
  assert.equal(plan.scenes[0].keys[0][1], 0.48);
  assert.equal(planFraming({ samples: [at(0.3, face(0.5))], cuts: [], dur: 2, srcW: 1080, srcH: 1920 }), null);
  assert.deepEqual(planFraming({ samples: [at(0.3), at(1)], cuts: [], dur: 2, srcW: 1920, srcH: 1080 }).scenes[0].keys, [[0, 0.5]]);
});

test('render "Seguir a la persona" con escenas mixtas y análisis real sin caras', async () => {
  const vid = await makeVideo(path.join(os.tmpdir(), 'vc-frame-src.mp4'), { seconds: 6, audio: false });
  const a = await analyzeFraming({ input: vid, start: 1, end: 5, width: 1280, height: 720 });
  assert.ok(a.samples.length >= 3);
  // En el patrón de prueba no hay personas: como mucho, alguna detección dudosa suelta, que el plan descarta.
  assert.ok(a.samples.every((s) => s.faces.every((f) => f.score < 0.5)));
  const track = { win: 0.45, scenes: [{ start: 0, end: 2, mode: 'track', keys: [[0, 0.3], [1, 0.3], [1.6, 0.7]] }, { start: 2, end: 4, mode: 'fit', keys: [] }] };
  for (const t of [track, { ...track, scenes: [track.scenes[0]] }, null]) {
    const out = path.join(os.tmpdir(), `vc-track-${Date.now()}.mp4`);
    await renderClip({ input: vid, out, start: 0, end: 4, resolution: 720, layout: 'track', track: t, watermark: false, hasAudio: false });
    const info = await probe(out);
    assert.deepEqual([info.width, info.height], [720, 1280]);
    fs.rmSync(out);
  }
});

const live = (cx, talk, still = 4, w = 0.06) => ({ cx, cy: 0.3, w, h: w * 1.6, score: 0.9, talk, still });

test('encuadra a quien habla e ignora las caras que no se mueven (carteles, fotos)', () => {
  // Cartel en 0,1 (quieto), una persona callada en 0,35 y otra hablando en 0,85: no caben juntas en la ventana.
  const samples = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5].map((t) => ({ t, faces: [live(0.1, 0.1, 0.1, 0.09), live(0.35, 2, 4), live(0.85, 14, 6)] }));
  const plan = planFraming({ samples, cuts: [], dur: 6, srcW: 1920, srcH: 1080 });
  assert.equal(plan.scenes[0].mode, 'track');
  assert.ok(plan.scenes[0].keys.every(([, x]) => x > 0.7), JSON.stringify(plan.scenes[0].keys));
  // Si nadie habla claramente, la más grande (el cartel no cuenta aunque sea el más grande).
  const quiet = [0.5, 1.5, 2.5, 3.5].map((t) => ({ t, faces: [live(0.1, 0, 0.1, 0.12), live(0.35, 2, 4, 0.08), live(0.85, 2, 4, 0.05)] }));
  assert.ok(planFraming({ samples: quiet, cuts: [], dur: 4, srcW: 1920, srcH: 1080 }).scenes[0].keys[0][1] < 0.45);
});

test('sin caras: sigue la zona con movimiento si está clara; si todo se mueve, centro a pantalla completa', () => {
  const bins = (from, to) => Array.from({ length: 32 }, (_, i) => (i >= from && i < to ? 3 : 0.05));
  const moving = [0.5, 1.5, 2.5, 3.5].map((t) => ({ t, faces: [], motion: bins(24, 30) }));
  const plan = planFraming({ samples: moving, cuts: [], dur: 4, srcW: 1920, srcH: 1080 });
  assert.equal(plan.scenes[0].mode, 'track');
  assert.ok(plan.scenes[0].keys[0][1] > 0.7);
  const all = [0.5, 1.5, 2.5, 3.5].map((t) => ({ t, faces: [], motion: bins(0, 32) }));
  assert.deepEqual(planFraming({ samples: all, cuts: [], dur: 4, srcW: 1920, srcH: 1080 }).scenes[0].keys, [[0, 0.5]]);
});

test('detector de personas: encuentra a cada persona (sin depender solo de la cara) y encuadra a quien habla', async () => {
  const demo = path.join(path.dirname(fileURLToPath(import.meta.resolve('@vladmandic/face-api/package.json'))), 'demo', 'sample2.jpg');
  const out = path.join(os.tmpdir(), 'vc-speaker-scene.mp4');
  // Dos grupos de 3 personas; solo una (a la derecha) mueve la boca. Ligero movimiento de todos.
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x777766:s=1920x1080:r=30:d=6', '-loop', '1', '-i', demo, '-filter_complex',
    "[1]scale=940:-2,split[g1][g2];[g2]hflip[g2f];[0][g1]overlay=x='10+3*sin(2*PI*t*0.6)':y=200[a];[a][g2f]overlay=x='970+3*sin(2*PI*t*0.8)':y=220[b];" +
    "[b]drawbox=x='970+3*sin(2*PI*t*0.8)+940-215':y=220+158:w=48:h=20:color=black@0.9:t=fill:enable='lt(mod(t,0.4),0.2)'[v]",
    '-map', '[v]', '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', out]);
  const a = await analyzeFraming({ input: out, start: 0, end: 6, width: 1920, height: 1080 });
  assert.ok(Math.max(...a.samples.map((s) => s.faces.length)) >= 5, 'encuentra a casi todas las personas');
  const plan = planFraming({ ...a, dur: 6, srcW: 1920, srcH: 1080 });
  assert.ok(plan.scenes[0].keys.every(([, x]) => x > 0.75), `encuadra a quien habla: ${JSON.stringify(plan.scenes[0].keys)}`);
});
