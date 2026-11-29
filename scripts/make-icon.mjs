import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const rgba = Buffer.alloc(SIZE * SIZE * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const idx = (y * SIZE + x) * 4;
  const alpha = a / 255;
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Rounded square gradient background
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const cx = Math.max(44, Math.min(SIZE - 45, x));
    const cy = Math.max(44, Math.min(SIZE - 45, y));
    const d = Math.hypot(x - cx, y - cy);
    if (d <= 44) {
      const t = (x + y) / (SIZE * 2);
      const r = Math.round(14 + t * 42);
      const g = Math.round(28 + t * 54);
      const b = Math.round(78 + t * 112);
      const aa = d > 42.5 ? Math.max(0, Math.min(255, (44 - d) * 170)) : 255;
      setPixel(x, y, r, g, b, aa);
    }
  }
}

// Draw glowing circle + inscribed triangle + gold vertex dots
const cX = 128;
const cY = 132;
const rad = 74;
const pts = [
  [128, 58],
  [64, 168],
  [192, 168],
];

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dc = Math.abs(Math.hypot(x - cX, y - cY) - rad);
    if (dc < 4.5) {
      setPixel(x, y, 56, 189, 248, Math.round(255 * Math.max(0, 1 - dc / 4.5)));
    }
    const d1 = distToSeg(x, y, pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    const d2 = distToSeg(x, y, pts[1][0], pts[1][1], pts[2][0], pts[2][1]);
    const d3 = distToSeg(x, y, pts[2][0], pts[2][1], pts[0][0], pts[0][1]);
    const dm = Math.min(d1, d2, d3);
    if (dm < 4.5) {
      setPixel(x, y, 251, 191, 36, Math.round(255 * Math.max(0, 1 - dm / 4.5)));
    }
    for (const [vx, vy] of pts) {
      const dv = Math.hypot(x - vx, y - vy);
      if (dv < 10) {
        setPixel(x, y, 248, 250, 252, Math.round(255 * Math.min(1, (10 - dv) * 0.7)));
      }
    }
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

const rawRows = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  rawRows[y * (1 + SIZE * 4)] = 0;
  rgba.copy(rawRows, y * (1 + SIZE * 4) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', zlib.deflateSync(rawRows)),
  pngChunk('IEND', Buffer.alloc(0)),
]);

// ICO header wrapping the 256x256 PNG
const icoDir = Buffer.alloc(6 + 16);
icoDir.writeUInt16LE(0, 0);
icoDir.writeUInt16LE(1, 2); // icon
icoDir.writeUInt16LE(1, 4); // 1 image
icoDir[6] = 0; // 256px
icoDir[7] = 0; // 256px
icoDir[8] = 0;
icoDir[9] = 0;
icoDir.writeUInt16LE(1, 10);
icoDir.writeUInt16LE(32, 12);
icoDir.writeUInt32LE(png.length, 14);
icoDir.writeUInt32LE(22, 18);
const ico = Buffer.concat([icoDir, png]);

fs.mkdirSync(path.resolve('build'), { recursive: true });
fs.writeFileSync(path.resolve('build/icon.png'), png);
fs.writeFileSync(path.resolve('build/icon.ico'), ico);
console.log('Generated build/icon.png and build/icon.ico (256x256)');
