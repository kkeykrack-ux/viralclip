// Hilo aparte: busca caras y cambios de escena en un tramo del video sin bloquear el servidor.
import { parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

function ffmpegOut(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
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

async function faces(input, start, dur, srcW, srcH, fps) {
  const tf = require('@tensorflow/tfjs');
  const wasm = require('@tensorflow/tfjs-backend-wasm');
  const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
  wasm.setWasmPaths(path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm')) + path.sep);
  await tf.setBackend('wasm');
  await tf.ready();
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(path.join(path.dirname(require.resolve('@vladmandic/face-api/package.json')), 'model'));
  const W = 384, H = Math.max(2, Math.round((W * srcH) / srcW / 2) * 2);
  const buf = await ffmpegOut(['-v', 'error', '-ss', String(start), '-t', String(dur), '-i', input, '-an',
    '-vf', `fps=${fps},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const size = W * H * 3, n = Math.floor(buf.length / size), opts = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 });
  const samples = [];
  for (let i = 0; i < n; i++) {
    const img = tf.tensor3d(new Uint8Array(buf.buffer, buf.byteOffset + i * size, size), [H, W, 3]);
    const det = await faceapi.detectAllFaces(img, opts);
    img.dispose();
    samples.push({
      t: (i + 0.5) / fps,
      faces: det.map((d) => ({ cx: (d.box.x + d.box.width / 2) / W, w: d.box.width / W, h: d.box.height / H, score: d.score })),
    });
    parentPort.postMessage({ progress: (i + 1) / n });
  }
  return samples;
}

const { input, start, dur, width, height, fps } = workerData;
try {
  const cuts = await sceneCuts(input, start, dur);
  const samples = await faces(input, start, dur, width, height, fps);
  parentPort.postMessage({ result: { cuts, samples } });
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
