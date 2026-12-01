import { expect, test } from 'vitest';
import { RecordDrain, RECORD_CHUNK_FRAMES, RECORD_RING_SECONDS, toPcm16 } from '../../../src/engine/recordDrain';
import { createRing, RingWriter } from '../../../src/shared/ring';
import { sine, toneDb } from '../../support/measure';

/** A seeded uniform source in [0, 1), so the dither's statistics are the same on every run. */
const seeded = (seed = 1) => { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; };
const samples = (bytes: Uint8Array) => { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const l: number[] = [], r: number[] = []; for (let i = 0; i < bytes.byteLength; i += 4) { l.push(v.getInt16(i, true)); r.push(v.getInt16(i + 2, true)); } return { l, r }; };

test('a chunk is 100 ms and the ring holds 4 s', () => { expect(RECORD_CHUNK_FRAMES).toBe(4800); expect(RECORD_RING_SECONDS).toBe(4); });

test('16-bit samples are little-endian, left then right, rounded to the nearest step', () => {
  const out = new Uint8Array(8);
  toPcm16(Float32Array.of(0.5, -0.25), Float32Array.of(1 / 32767, -1), 2, out, () => 0.5); // r1 + r2 - 1 = 0: no dither
  expect([...out]).toEqual([0x00, 0x40, 0x01, 0x00, 0x00, 0xe0, 0x01, 0x80]); // 16384, 1, -8192, -32767
});

test('the dither is triangular, one step either side: on silence an eighth of the samples go down one, an eighth up one', () => {
  const n = 48000; const out = new Uint8Array(n * 4); const zero = new Float32Array(n);
  toPcm16(zero, zero, n, out, seeded());
  const { l, r } = samples(out); const all = [...l, ...r];
  expect(all.every((v) => v >= -1 && v <= 1)).toBe(true);
  const share = (k: number) => all.filter((v) => v === k).length / all.length;
  for (const k of [-1, 1]) { expect(share(k)).toBeGreaterThan(0.115); expect(share(k)).toBeLessThan(0.135); }
  expect(share(0)).toBeGreaterThan(0.735); expect(share(0)).toBeLessThan(0.765);
});

test('the level is kept: a 1 kHz tone at -6 dBFS comes back within 0.01 dB', () => {
  const n = 48000; const x = sine(1000, 0.5, n); const out = new Uint8Array(n * 4);
  toPcm16(x, x, n, out, seeded(7));
  const back = Float32Array.from(samples(out).l, (v) => v / 32767);
  expect(Math.abs(toneDb(back, 1000) - toneDb(x, 1000))).toBeLessThan(0.01);
});

test('full scale and beyond are clamped to the 16-bit range', () => {
  const out = new Uint8Array(16);
  toPcm16(Float32Array.of(1.5, 1, -1, -1.5), Float32Array.of(-1.5, 1, -1, 1.5), 4, out, seeded(3));
  const { l, r } = samples(out);
  expect([l[0], r[0], l[3], r[3]]).toEqual([32767, -32768, -32768, 32767]);
  expect(l[1]).toBeGreaterThanOrEqual(32766); expect(l[1]).toBeLessThanOrEqual(32767);
  expect(l[2]).toBeGreaterThanOrEqual(-32768); expect(l[2]).toBeLessThanOrEqual(-32766);
});

test("the drain takes whole 100 ms chunks in order across the ring's wrap, and rest() takes what is left", () => {
  const ring = createRing(10000); const w = new RingWriter(ring); const d = new RecordDrain(ring, { random: () => 0.5 });
  const ramp = (from: number, n: number) => { const l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { l[i] = (from + i) / 65536; r[i] = -(from + i) / 65536; } return [l, r] as const; };
  const [l1, r1] = ramp(0, 7000); expect(w.write(l1, r1, 7000)).toBe(7000);
  const first = d.drain(); expect(first.map((c) => c.byteLength)).toEqual([19200]);
  const [l2, r2] = ramp(7000, 7000); expect(w.write(l2, r2, 7000)).toBe(7000); // 2200 waiting + 7000, past the end of the ring
  const second = d.drain(); expect(second.map((c) => c.byteLength)).toEqual([19200]);
  const last = d.rest(); expect(last.map((c) => c.byteLength)).toEqual([4400 * 4]); expect(d.rest()).toEqual([]);
  const { l, r } = samples(Uint8Array.from([...first[0]!, ...second[0]!, ...last[0]!]));
  expect(l).toEqual(Array.from({ length: 14000 }, (_, i) => Math.round((i / 65536) * 32767)));
  expect(r).toEqual(Array.from({ length: 14000 }, (_, i) => Math.round((-i / 65536) * 32767) + 0)); // + 0: a 16-bit sample has no negative zero
});
