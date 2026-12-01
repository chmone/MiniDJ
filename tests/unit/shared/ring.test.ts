import { expect, test } from 'vitest';
import { RingReader, RingWriter, createRing, isRing } from '../../../src/shared/ring';
test('frames come out in order across the wrap', () => {
  const h = createRing(100); const w = new RingWriter(h), rd = new RingReader(h); const seq = (a: number, n: number) => Float32Array.from({ length: n }, (_, i) => a + i);
  expect(w.write(seq(0, 80), seq(1000, 80), 80)).toBe(80); const l = new Float32Array(60), r = new Float32Array(60); expect(rd.read(l, r, 60)).toBe(60); expect(l[59]).toBe(59); expect(r[0]).toBe(1000);
  expect(w.write(seq(80, 70), seq(1080, 70), 70)).toBe(70); expect(rd.available()).toBe(90); const l2 = new Float32Array(90), r2 = new Float32Array(90); rd.read(l2, r2, 90); expect(l2[0]).toBe(60); expect(l2[89]).toBe(149); expect(r2[89]).toBe(1149);
});
test('a full ring drops the excess and reports it', () => { const h = createRing(10); const w = new RingWriter(h); expect(w.write(new Float32Array(16), new Float32Array(16), 16)).toBeLessThanOrEqual(10); });
test('skip discards frames and never passes the writer', () => {
  const h = createRing(8); const w = new RingWriter(h), rd = new RingReader(h); w.write(Float32Array.of(1, 2, 3, 4), Float32Array.of(5, 6, 7, 8), 4);
  rd.skip(3); expect(rd.available()).toBe(1); rd.skip(10); expect(rd.available()).toBe(0);
  const l = new Float32Array(2), r = new Float32Array(2); expect(rd.read(l, r, 2)).toBe(0); w.write(Float32Array.of(9), Float32Array.of(10), 1); expect(rd.read(l, r, 2)).toBe(1); expect(l[0]).toBe(9); expect(r[0]).toBe(10);
});
const spanOf = (capacity: number) => capacity * Math.floor(2 ** 31 / capacity);
test('the counters wrap at a multiple of the capacity without losing frames', () => {
  const h = createRing(6); const span = spanOf(6); const header = new Int32Array(h.header); header[0] = span - 3; header[1] = span - 3;   // close to the wrap
  const w = new RingWriter(h), rd = new RingReader(h); const l = new Float32Array(4), r = new Float32Array(4); const seq = (a: number) => Float32Array.from({ length: 4 }, (_, i) => a + i);
  for (let round = 0; round < 4; round++) {
    const base = round * 4;
    expect(w.write(seq(base), seq(base + 100), 4)).toBe(4); expect(rd.available()).toBe(4);
    expect(w.write(seq(0), seq(0), 4)).toBe(2);   // only two more fit
    expect(rd.read(l, r, 4)).toBe(4); expect(Array.from(l)).toEqual([base, base + 1, base + 2, base + 3]); expect(r[3]).toBe(base + 103);
    rd.skip(2); expect(rd.available()).toBe(0);
  }
  expect(new Int32Array(h.header)[0]).toBe((span - 3 + 4 * 6) % span); expect(new Int32Array(h.header)[1]).toBe((span - 3 + 4 * 6) % span);
});
test('a writer and a reader constructed late, close to the wrap, still see the frames in order', () => {
  const h = createRing(7); const span = spanOf(7); const header = new Int32Array(h.header); header[0] = span - 9; header[1] = span - 9;
  const w0 = new RingWriter(h), r0 = new RingReader(h); const seq = (a: number, n: number) => Float32Array.from({ length: n }, (_, i) => a + i);
  w0.write(seq(0, 5), seq(50, 5), 5); const skipped = new Float32Array(2); r0.read(skipped, skipped, 2);   // 3 frames left unread, counters at span - 4 and span - 7
  const w = new RingWriter(h), rd = new RingReader(h); expect(rd.available()).toBe(3);
  expect(w.write(seq(5, 6), seq(55, 6), 6)).toBe(4);   // crosses the span; only four fit
  const l = new Float32Array(7), r = new Float32Array(7); expect(rd.read(l, r, 7)).toBe(7); expect(Array.from(l)).toEqual([2, 3, 4, 5, 6, 7, 8]); expect(Array.from(r)).toEqual([52, 53, 54, 55, 56, 57, 58]);
  const rd2 = new RingReader(h), w2 = new RingWriter(h); w2.write(seq(9, 3), seq(59, 3), 3); const l2 = new Float32Array(3), r2 = new Float32Array(3); expect(rd2.read(l2, r2, 3)).toBe(3); expect(Array.from(l2)).toEqual([9, 10, 11]);
  expect(new Int32Array(h.header)[1]).toBe(3);   // span - 7 + 7 + 3 wraps to 3
});
test('isRing knows a ring\'s handles from anything else a message may carry', () => {
  expect(isRing(createRing(16))).toBe(true);
  for (const bad of [null, undefined, {}, 'ring', { header: new ArrayBuffer(8), data: new SharedArrayBuffer(8), capacity: 1 }, { ...createRing(16), capacity: Number.NaN }]) expect(isRing(bad)).toBe(false);
});
