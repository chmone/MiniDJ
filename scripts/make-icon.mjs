// Writes resources/icon.png and resources/icon.ico: four rounded bars on the HUD panel colour.
// Node built-ins only, and the same bytes on every run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const DESIGN = 64; // the drawing below is laid out on a 64-pixel square and scaled to each size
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
const SAMPLES = 4; // per pixel side at the design size, for smooth rounded corners

const left = (DESIGN - (BARS.length * BAR_WIDTH + (BARS.length - 1) * BAR_GAP)) / 2;

/** Whether the point (x, y) lies inside a rounded rectangle. */
function inside(x, y, rx, ry, w, h, r) {
  if (x < rx || x >= rx + w || y < ry || y >= ry + h) return false;
  const cx = x < rx + r ? rx + r : x > rx + w - r ? rx + w - r : x;
  const cy = y < ry + r ? ry + r : y > ry + h - r ? ry + h - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** The icon at `size` pixels square, as rows of RGB bytes from the top. */
function render(size) {
  const scale = DESIGN / size;
  // Smaller images take more samples per pixel, so every size is sampled at least as finely as the design.
  const samples = Math.max(SAMPLES, Math.ceil(SAMPLES * scale));
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(size * 3);
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) * scale;
          const y = (py + (sy + 0.5) / samples) * scale;
          let color = BACKGROUND;
          BARS.forEach((bar, i) => {
            if (inside(x, y, left + i * (BAR_WIDTH + BAR_GAP), BASELINE - bar.height, BAR_WIDTH, bar.height, RADIUS)) color = bar.color;
          });
          for (let c = 0; c < 3; c++) sum[c] += color[c];
        }
      }
      for (let c = 0; c < 3; c++) row[px * 3 + c] = Math.round(sum[c] / (samples * samples));
    }
    rows.push(row);
  }
  return rows;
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

/** An RGB PNG of `rows`. */
function png(rows) {
  const size = rows.length;
  const raw = Buffer.concat(rows.flatMap((row) => [Buffer.from([0]), row])); // filter type none on every row
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * An icon image as an uncompressed 32-bit bitmap, the form every Windows tool reads: a BITMAPINFOHEADER
 * whose height counts the colour rows and the mask rows, then the pixels bottom row first (BGRA, opaque),
 * then the all-clear AND mask (one bit per pixel, rows padded to 4 bytes).
 */
function bitmap(rows) {
  const size = rows.length;
  const maskRow = Math.ceil(size / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12); // planes
  header.writeUInt16LE(32, 14); // bits per pixel
  header.writeUInt32LE(size * size * 4 + maskRow * size, 20); // image size; compression (offset 16) is 0
  const pixels = Buffer.alloc(size * size * 4);
  rows.forEach((row, y) => {
    const at = (size - 1 - y) * size * 4;
    for (let x = 0; x < size; x++) {
      pixels[at + x * 4] = row[x * 3 + 2];
      pixels[at + x * 4 + 1] = row[x * 3 + 1];
      pixels[at + x * 4 + 2] = row[x * 3];
      pixels[at + x * 4 + 3] = 0xff;
    }
  });
  return Buffer.concat([header, pixels, Buffer.alloc(maskRow * size)]);
}

/** An .ico file holding `images` ({ size, data }), in the order given. */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head[at] = size >= 256 ? 0 : size; // 0 means 256
    head[at + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, at + 4); // planes
    head.writeUInt16LE(32, at + 6); // bits per pixel
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

// The small images are bitmaps, which every Windows version and tool reads; the 256-pixel one is PNG,
// as Windows Vista and later expect, and electron-builder requires a 256-pixel image.
const outputs = {
  'icon.png': png(render(DESIGN)),
  'icon.ico': ico([
    ...[16, 32, 48].map((size) => ({ size, data: bitmap(render(size)) })),
    { size: 256, data: png(render(256)) },
  ]),
};

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../resources');
mkdirSync(dir, { recursive: true });
for (const [name, data] of Object.entries(outputs)) {
  const target = resolve(dir, name);
  writeFileSync(target, data);
  console.log(`Wrote ${target} (${data.length} bytes)`);
}
