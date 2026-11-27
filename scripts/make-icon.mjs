// Writes resources/icon.png: four rounded bars on the HUD panel colour. Node built-ins only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SIZE = 64;
const BACKGROUND = [0x17, 0x21, 0x2f];
const BARS = [
  { height: 21, color: [0x54, 0xd7, 0xb6] },
  { height: 39, color: [0x6c, 0xa7, 0xea] },
  { height: 30, color: [0xee, 0xa3, 0x5b] },
  { height: 45, color: [0x54, 0xd7, 0xb6] },
];
const BAR_WIDTH = 11;
const BAR_GAP = 4;
const RADIUS = 5;
const BASELINE = 54; // the bottom edge of every bar
const SAMPLES = 4; // per pixel side, for smooth rounded corners

const left = (SIZE - (BARS.length * BAR_WIDTH + (BARS.length - 1) * BAR_GAP)) / 2;

/** Whether the point (x, y) lies inside a rounded rectangle. */
function inside(x, y, rx, ry, w, h, r) {
  if (x < rx || x >= rx + w || y < ry || y >= ry + h) return false;
  const cx = x < rx + r ? rx + r : x > rx + w - r ? rx + w - r : x;
  const cy = y < ry + r ? ry + r : y > ry + h - r ? ry + h - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

const stride = SIZE * 3 + 1;
const raw = Buffer.alloc(stride * SIZE);
for (let py = 0; py < SIZE; py++) {
  raw[py * stride] = 0; // filter type: none
  for (let px = 0; px < SIZE; px++) {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < SAMPLES; sy++) {
      for (let sx = 0; sx < SAMPLES; sx++) {
        const x = px + (sx + 0.5) / SAMPLES;
        const y = py + (sy + 0.5) / SAMPLES;
        let color = BACKGROUND;
        BARS.forEach((bar, i) => {
          if (inside(x, y, left + i * (BAR_WIDTH + BAR_GAP), BASELINE - bar.height, BAR_WIDTH, bar.height, RADIUS)) color = bar.color;
        });
        for (let c = 0; c < 3; c++) sum[c] += color[c];
      }
    }
    for (let c = 0; c < 3; c++) raw[py * stride + 1 + px * 3 + c] = Math.round(sum[c] / (SAMPLES * SAMPLES));
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 2; // colour type: RGB
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../resources/icon.png');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, png);
console.log(`Wrote ${target} (${png.length} bytes)`);
