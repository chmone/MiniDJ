import { expect, test } from 'vitest';
import { createMp3Encoder } from '../../../src/stream/encoder';
import { frameBytes, isFrameHeader } from '../../../src/stream/segment';
import { STREAM_KBPS } from '../../../src/shared/stream';
import { mp3Wasm, testTones } from '../../support/mp3Fixture';

async function encode(kbps: (typeof STREAM_KBPS)[number], seconds: number): Promise<Uint8Array> {
  const enc = await createMp3Encoder(kbps, mp3Wasm()); const parts: Uint8Array[] = [];
  for (let n = 0; n < seconds * 48000; n += 1152) { const { l, r } = testTones(n, 1152); parts.push(enc.encode(l, r)); }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
test.each(STREAM_KBPS)('at %i kbps the stream is whole frames of 3 × kbps bytes, MPEG-1 Layer III at 48 kHz in joint stereo, from the first byte', async (kbps) => {
  const b = await encode(kbps, 10); const fb = frameBytes(kbps); const whole = Math.floor(b.length / fb);
  expect(whole).toBeGreaterThanOrEqual(410);
  for (let i = 0; i < whole; i++) { expect(isFrameHeader(b, i * fb, kbps)).toBe(true); expect(b[i * fb + 3]! >> 6).toBe(1); }
});
test('it encodes at least ten times faster than real time', async () => {
  const t0 = performance.now(); await encode(320, 30); expect(performance.now() - t0).toBeLessThan(3000);
});
test('the bytes it returns are its own: a later call does not change them', async () => {
  const enc = await createMp3Encoder(256, mp3Wasm()); let first: Uint8Array = new Uint8Array(0); let n = 0;
  while (first.length === 0) { const { l, r } = testTones(n, 1152); first = enc.encode(l, r); n += 1152; }
  const copy = first.slice(); for (let i = 0; i < 20; i++, n += 1152) { const { l, r } = testTones(n, 1152); enc.encode(l, r); }
  expect(first).toEqual(copy);
});
