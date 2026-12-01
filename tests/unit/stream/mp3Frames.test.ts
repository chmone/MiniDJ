import { expect, test } from 'vitest';
import { createMp3Encoder } from '../../../src/stream/encoder';
import { SegmentCutter } from '../../../src/stream/mp3Frames';
import { frameBytes, isFrameHeader, segmentBytes } from '../../../src/stream/segment';
import { mp3Wasm, testTones, toneSegments } from '../../support/mp3Fixture';

async function stream(seconds: number): Promise<Uint8Array> {
  const enc = await createMp3Encoder(256, mp3Wasm()); const parts: number[] = [];
  for (let n = 0; n < seconds * 48000; n += 1152) { const { l, r } = testTones(n, 1152); parts.push(...enc.encode(l, r)); }
  return Uint8Array.from(parts);
}
let seed = 7; const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return 1 + (seed % n); };

test('a byte stream cut anywhere becomes the same whole segments', async () => {
  const s = await stream(5); const cut = new SegmentCutter(256); const segs: Uint8Array[] = [];
  for (let o = 0; o < s.length;) { const k = Math.min(rand(2000), s.length - o); segs.push(...cut.push(s.subarray(o, o + k))); o += k; }
  expect(segs.length).toBe(Math.floor(s.length / segmentBytes(256)));
  segs.forEach((g, i) => { expect(g.length).toBe(32256); expect(g).toEqual(s.subarray(i * 32256, (i + 1) * 32256)); for (let o = 0; o < g.length; o += 768) expect(isFrameHeader(g, o, 256)).toBe(true); });
  expect(cut.skipped).toBe(0);
});
test('dropping the half-built segment keeps the partial frame, so the next segment starts on a frame', async () => {
  const s = await stream(5); const fb = frameBytes(256); const cut = new SegmentCutter(256);
  expect(cut.push(s.subarray(0, 10 * fb + 100))).toEqual([]);
  cut.dropPartialSegment();
  const segs = cut.push(s.subarray(10 * fb + 100, 52 * fb));
  expect(segs).toHaveLength(1); expect(segs[0]).toEqual(s.subarray(10 * fb, 52 * fb));
});
test('bytes before the first frame header are skipped and counted', async () => {
  const s = await stream(3); const cut = new SegmentCutter(256);
  const segs = cut.push(Uint8Array.from([0, 1, 2, 3, 4, ...s.subarray(0, 32256)]));
  expect(cut.skipped).toBe(5); expect(segs).toHaveLength(1); expect(segs[0]).toEqual(s.subarray(0, 32256));
});
test('the fixture makes one real segment of the test signal at a time', async () => {
  const t = await toneSegments(128); const a = t.next(), b = t.next();
  expect([a.length, b.length]).toEqual([16128, 16128]); expect(a).not.toEqual(b); expect(isFrameHeader(b, 0, 128)).toBe(true);
});
