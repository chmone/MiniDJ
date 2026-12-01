import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
// resources/icon.ico is written by scripts/make-icon.mjs; the installer and MiniDJ.exe take their icon from it.
test('the Windows icon holds 16, 32, 48 and 256 pixel images', () => {
  const ico = readFileSync(new URL('../../../resources/icon.ico', import.meta.url));
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]); // reserved, type 1 = icon
  const count = ico.readUInt16LE(4);
  expect(count).toBe(4);
  const entries = Array.from({ length: count }, (_, i) => {
    const at = 6 + i * 16;
    return { width: ico[at] || 256, height: ico[at + 1] || 256, size: ico.readUInt32LE(at + 8), offset: ico.readUInt32LE(at + 12) };
  });
  expect(entries.map((e) => [e.width, e.height])).toEqual([[16, 16], [32, 32], [48, 48], [256, 256]]);
  for (const e of entries) expect(e.offset + e.size).toBeLessThanOrEqual(ico.length);
  const image = (e: (typeof entries)[number]) => ico.subarray(e.offset, e.offset + e.size);
  // The small images are uncompressed bitmaps (a 40-byte header, double height for the mask); the 256 one is PNG.
  for (const e of entries.slice(0, 3)) expect([image(e).readUInt32LE(0), image(e).readInt32LE(4), image(e).readInt32LE(8)]).toEqual([40, e.width, e.height * 2]);
  expect(image(entries[3]!).subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
});
test('the icon is the four bars in vermilion on graphite', () => {
  const ico = readFileSync(new URL('../../../resources/icon.ico', import.meta.url));
  const at = ico.readUInt32LE(6 + 2 * 16 + 12); // the 48-pixel image: a bitmap, bottom row first, BGRA
  const px = (x: number, y: number) => { const o = at + 40 + ((47 - y) * 48 + x) * 4; return [ico[o + 2], ico[o + 1], ico[o]]; };
  expect(px(0, 0)).toEqual([0x14, 0x13, 0x11]); expect(px(41, 30)).toEqual([0xff, 0x5a, 0x1f]); // a corner, and inside the tallest bar
});
