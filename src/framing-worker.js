// Hilo aparte: busca caras, quién habla y dónde hay movimiento en un tramo del video, sin bloquear el servidor.
//  - Personas: detector de personas (encuentra a la gente aunque lleve gafas, se tape la boca o esté de perfil) y
//    detector de caras para situar mejor la cabeza cuando la cara se ve.
//  - Quién habla: movimiento en la mitad baja de cada cara (boca y mandíbula) entre fotogramas seguidos. Una cara de
//    un cartel o una pantalla no se mueve nunca, así que se descarta.
//  - Movimiento general por columnas: sirve para encuadrar a quien se mueve cuando las caras no se ven.
import { parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const MOTION_BINS = 32;

function ffmpegOut(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg ${code}: ${err.slice(-500)}`))));
  });
}

async function sceneCuts(input, start, dur) {
  const out = await ffmpegOut(['-v', 'error', '-ss', String(start), '-t', String(dur), '-i', input, '-an',
    '-vf', "scale=192:-2,select='gt(scene,0.3)',metadata=print:file=-", '-f', 'null', '-']);
  return [...String(out).matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.3 && t < dur - 0.3);
}

// Lee los fotogramas de ffmpeg de uno en uno (sin cargar todo el tramo en memoria).
async function* frames(input, start, dur, W, H, fps) {
  const size = W * H * 3;
  const p = spawn('ffmpeg', ['-v', 'error', '-ss', String(start), '-t', String(dur), '-i', input, '-an',
    '-vf', `fps=${fps},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let err = '';
  p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  const closed = new Promise((resolve) => p.on('close', resolve));
  let pending = Buffer.alloc(0);
  for await (const chunk of p.stdout) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= size) {
      yield Buffer.from(pending.subarray(0, size));
      pending = pending.subarray(size);
    }
  }
  const code = await closed;
  if (code !== 0) throw new Error(`ffmpeg ${code}: ${err.slice(-300)}`);
}

// Gris reducido a la mitad (para medir movimiento rápido).
function gray(buf, W, H) {
  const w = W >> 1, h = H >> 1, g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y * 2) * W + x * 2) * 3;
      g[y * w + x] = (buf[i] * 77 + buf[i + 1] * 150 + buf[i + 2] * 29) >> 8;
    }
  }
  return { g, w, h };
}

// Diferencia media entre dos fotogramas dentro de un recuadro (coordenadas en fracción del fotograma).
function boxDiff(a, b, x0, y0, x1, y1) {
  const { w, h } = a;
  const X0 = Math.max(0, Math.floor(x0 * w)), X1 = Math.min(w, Math.ceil(x1 * w));
  const Y0 = Math.max(0, Math.floor(y0 * h)), Y1 = Math.min(h, Math.ceil(y1 * h));
  let s = 0, n = 0;
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { s += Math.abs(a.g[y * w + x] - b.g[y * w + x]); n++; }
  return n ? s / n : 0;
}

// Movimiento por columnas (MOTION_BINS franjas verticales), ignorando el ruido de compresión.
function columnMotion(a, b) {
  const { w, h } = a, bins = new Array(MOTION_BINS).fill(0);
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const d = Math.abs(a.g[y * w + x] - b.g[y * w + x]);
      if (d > 18) bins[Math.min(MOTION_BINS - 1, Math.floor((x / w) * MOTION_BINS))] += d;
    }
  }
  const norm = (w * h) / 4 / MOTION_BINS;
  return bins.map((v) => Math.round((v / norm) * 100) / 100);
}

// Une las caras encontradas en recuadros que se solapan (la misma cara puede salir dos veces).
function mergeBoxes(boxes, iou = 0) {
  const out = [];
  for (const b of [...boxes].sort((x, y) => y.score - x.score)) {
    const dup = out.some((o) => {
      const ix = Math.max(0, Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x));
      const iy = Math.max(0, Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y));
      const inter = ix * iy;
      // Cajas de cara: basta con que se solapen bastante. Siluetas: gente sentada junta se solapa mucho, así
      // que solo se unen si son casi la misma caja (IoU alto).
      return iou ? inter / (o.w * o.h + b.w * b.h - inter) > iou : inter > 0.3 * Math.min(o.w * o.h, b.w * b.h);
    });
    if (!dup) out.push(b);
  }
  return out;
}

async function loadPersonModel(tf) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'centernet.json'), 'utf8'));
  const data = Buffer.concat(j.weightsManifest.flatMap((g) => g.paths).map((f) => fs.readFileSync(path.join(dir, f))));
  return tf.loadGraphModel(tf.io.fromMemory({
    modelTopology: j.modelTopology, weightSpecs: j.weightsManifest.flatMap((g) => g.weights),
    weightData: data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
  }));
}

async function persons(tf, model, buf, W, H) {
  const input = tf.tidy(() => tf.image.resizeBilinear(tf.tensor3d(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), [H, W, 3]).toFloat().expandDims(0), [512, 512]));
  const out = model.execute(input, ['tower_0/detections']);
  const rows = (await out.array())[0];
  tf.dispose([input, out]);
  return rows.filter((r) => r[5] === 0 && r[4] >= 0.25)
    .map((r) => ({ x: r[0] / 512, y: r[1] / 512, w: (r[2] - r[0]) / 512, h: (r[3] - r[1]) / 512, score: r[4] }))
    .filter((b) => b.w > 0.02 && b.h > 0.05);
}

// Cabeza de cada persona: la cara si se ha encontrado dentro de la parte de arriba de su silueta; si no, se estima
// (la cabeza ocupa la parte alta y central de la silueta).
async function heads(people, faces, W, H, findFace) {
  const out = [], used = [];
  const same = (a, b) => Math.abs(a.x - b.x) < a.w * 0.5 && Math.abs(a.y - b.y) < a.h * 0.5;
  for (const p of mergeBoxes(people, 0.6)) {
    // Cara cuyo centro está en la parte alta de la silueta y cerca de su eje (cada cara, para una sola persona).
    const inside = (c) => !used.some((u) => same(u, c)) && Math.abs(c.x + c.w / 2 - (p.x + p.w / 2)) < p.w * 0.42
      && c.y + c.h / 2 > p.y - 0.02 && c.y + c.h / 2 < p.y + p.h * 0.6;
    // Primero entre las del fotograma entero; si no, se busca de cerca.
    const f = faces.find(inside) || (await findFace(p)).find(inside);
    if (f) { used.push(f); out.push({ ...f, score: Math.max(f.score, p.score), body: p }); continue; }
    const hh = Math.min(p.h * H * 0.4, p.w * W * 0.75) / H, hw = Math.min(p.w * 0.8, (hh * H * 0.8) / W);
    out.push({ x: p.x + p.w / 2 - hw / 2, y: p.y, w: hw, h: hh, score: p.score, body: p });
  }
  // Caras sin silueta (primeros planos muy cerrados): también cuentan.
  for (const f of faces) if (!used.some((u) => same(u, f)) && !out.some((o) => o.body && f.x + f.w / 2 > o.body.x && f.x + f.w / 2 < o.body.x + o.body.w)) out.push(f);
  return out;
}

async function analyze({ input, start, dur, width, height, fps }) {
  const tf = require('@tensorflow/tfjs');
  const wasm = require('@tensorflow/tfjs-backend-wasm');
  const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
  wasm.setWasmPaths(path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm')) + path.sep);
  await tf.setBackend('wasm');
  await tf.ready();
  await faceapi.nets.tinyFaceDetector.loadFromDisk(path.join(path.dirname(require.resolve('@vladmandic/face-api/package.json')), 'model'));
  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 });
  const near = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.35 });
  const personModel = await loadPersonModel(tf);

  // Resolución de análisis: lado corto de 540 px.
  const scale = 540 / Math.min(width, height);
  const W = Math.max(2, Math.round((width * scale) / 2) * 2), H = Math.max(2, Math.round((height * scale) / 2) * 2);

  // Se decodifica a 6× la frecuencia de muestreo: las personas se buscan en uno de cada 6 fotogramas y el movimiento
  // de boca y cabeza se mide entre fotogramas seguidos (≈0,17 s), que es lo que delata a quien está hablando.
  const step = 6, total = Math.max(1, Math.floor(dur * fps * step));
  const samples = [];
  let prev = null, last = null, k = 0;
  for await (const buf of frames(input, start, dur, W, H, fps * step)) {
    const cur = gray(buf, W, H);
    if (k % step === 0) {
      const img = tf.tensor3d(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), [H, W, 3]);
      const det = await faceapi.detectAllFaces(img, opts);
      const faces = det.map((d) => ({ x: d.box.x / W, y: d.box.y / H, w: d.box.width / W, h: d.box.height / H, score: d.score }));
      // Búsqueda de cara de cerca: recorte de la parte alta de cada persona, ampliado.
      const findFace = async (p) => {
        const x0 = Math.max(0, Math.floor((p.x - p.w * 0.1) * W)), x1 = Math.min(W, Math.ceil((p.x + p.w * 1.1) * W));
        const y0 = Math.max(0, Math.floor((p.y - p.h * 0.05) * H)), y1 = Math.min(H, Math.ceil((p.y + Math.min(p.h, (p.w * W * 1.3) / H)) * H));
        if (x1 - x0 < 16 || y1 - y0 < 16) return [];
        const crop = tf.slice(img, [y0, x0, 0], [y1 - y0, x1 - x0, 3]);
        const d = await faceapi.detectAllFaces(crop, near);
        crop.dispose();
        return d.map((r) => ({ x: (x0 + r.box.x) / W, y: (y0 + r.box.y) / H, w: r.box.width / W, h: r.box.height / H, score: r.score }));
      };
      const boxes = await heads(await persons(tf, personModel, buf, W, H), faces, W, H, findFace);
      img.dispose();
      last = {
        t: (k + 0.5) / (fps * step),
        faces: boxes.map((b) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, score: Math.round(b.score * 100) / 100, x0: b.x, y0: b.y, talk: 0, still: 0 })),
        motion: prev ? columnMotion(prev, cur) : new Array(MOTION_BINS).fill(0),
      };
      samples.push(last);
      parentPort.postMessage({ progress: Math.min(1, (k + 1) / total) });
    } else if (last && prev) {
      // Boca y mandíbula (mitad baja de la cabeza) frente a toda la cabeza: hablar mueve sobre todo la parte de abajo.
      for (const f of last.faces) {
        const low = boxDiff(prev, cur, f.x0, f.y0 + f.h * 0.5, f.x0 + f.w, f.y0 + f.h * 1.05);
        const all = boxDiff(prev, cur, f.x0 - f.w * 0.2, f.y0 - f.h * 0.2, f.x0 + f.w * 1.2, f.y0 + f.h * 1.2);
        f.talk += low;
        f.still += all;
      }
    }
    prev = cur;
    k++;
  }
  personModel.dispose();
  for (const s of samples) {
    s.faces = s.faces.map(({ x0, y0, ...f }) => ({ ...f, cx: r3(f.cx), cy: r3(f.cy), w: r3(f.w), h: r3(f.h), talk: r2(f.talk / (step - 1)), still: r2(f.still / (step - 1)) }));
  }
  return samples;
}
const r3 = (v) => Math.round(v * 1000) / 1000;
const r2 = (v) => Math.round(v * 100) / 100;

if (parentPort && workerData) {
  const { input, start, dur, width, height, fps } = workerData;
  try {
    const cuts = await sceneCuts(input, start, dur);
    const samples = await analyze({ input, start, dur, width, height, fps });
    parentPort.postMessage({ result: { cuts, samples } });
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
}
