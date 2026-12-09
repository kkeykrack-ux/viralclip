// Escritor ZIP mínimo (método "store", sin compresión): los MP4 ya están comprimidos, así que
// comprimirlos otra vez solo gastaría CPU. Se transmite en streaming, sin cargar los archivos en memoria.
import fs from 'node:fs';
import zlib from 'node:zlib';

const MAX = 0xffffffff - 1; // sin ZIP64: cada archivo y el total deben quedar por debajo de 4 GB

async function crcOf(file) {
  let crc = 0;
  for await (const chunk of fs.createReadStream(file)) crc = zlib.crc32(chunk, crc);
  return crc >>> 0;
}

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

// entries: [{ name, path }]. Escribe el ZIP en `out` (un stream escribible, p. ej. la respuesta HTTP).
export async function writeZip(out, entries) {
  const files = [];
  let total = 0;
  for (const e of entries) {
    const size = fs.statSync(e.path).size;
    total += size + 30 + Buffer.byteLength(e.name);
    if (size > MAX || total > MAX) throw new Error('El ZIP superaría 4 GB.');
    files.push({ ...e, size, crc: await crcOf(e.path), nameBuf: Buffer.from(e.name, 'utf8') });
  }
  const write = (buf) => new Promise((res, rej) => (out.write(buf, (err) => (err ? rej(err) : res()))));
  const { time, date } = dosTime(new Date());
  let offset = 0;
  for (const f of files) {
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // UTF-8
    h.writeUInt16LE(0, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12);
    h.writeUInt32LE(f.crc, 14); h.writeUInt32LE(f.size, 18); h.writeUInt32LE(f.size, 22);
    h.writeUInt16LE(f.nameBuf.length, 26); h.writeUInt16LE(0, 28);
    f.offset = offset;
    await write(Buffer.concat([h, f.nameBuf]));
    for await (const chunk of fs.createReadStream(f.path)) await write(chunk);
    offset += 30 + f.nameBuf.length + f.size;
  }
  const cdStart = offset;
  for (const f of files) {
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0, 10); c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14);
    c.writeUInt32LE(f.crc, 16); c.writeUInt32LE(f.size, 20); c.writeUInt32LE(f.size, 24);
    c.writeUInt16LE(f.nameBuf.length, 28); c.writeUInt32LE(f.offset, 42);
    await write(Buffer.concat([c, f.nameBuf]));
    offset += 46 + f.nameBuf.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset - cdStart, 12); end.writeUInt32LE(cdStart, 16);
  await write(end);
}
