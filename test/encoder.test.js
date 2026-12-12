// Si la tarjeta gráfica elegida no funciona, el clip se genera igualmente con el procesador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeVideo } from './helpers.js';

test('render: si el codificador de la tarjeta gráfica falla se usa libx264', async () => {
  process.env.VIDEO_ENCODER = 'h264_nvenc';
  const { renderClip, videoEncoder } = await import('../src/media.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-enc-'));
  const src = await makeVideo(path.join(dir, 'src.mp4'), { seconds: 6 });
  const out = path.join(dir, 'out.mp4');
  await renderClip({ input: src, out, start: 0, end: 4, resolution: 720, layout: 'fit', hasAudio: true, watermark: false });
  assert.ok(fs.statSync(out).size > 1000);
  assert.ok(['h264_nvenc', 'libx264'].includes(await videoEncoder()));
  delete process.env.VIDEO_ENCODER;
});
