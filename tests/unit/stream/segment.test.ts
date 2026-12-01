import { expect, test } from 'vitest';
import { FRAME_SAMPLES, frameBytes, isFrameHeader, parseSegment, SEGMENT_FRAMES, SEGMENT_SAMPLES, SEGMENT_SECONDS, segmentBytes } from '../../../src/stream/segment';

const BYTE2 = { 128: 0x94, 192: 0xb4, 256: 0xd4, 320: 0xe4 } as const;
/** 42 frames of the right size, each starting with a real frame header (the rest zeros). */
function frames(kbps: 128 | 192 | 256 | 320): Uint8Array {
  const b = new Uint8Array(segmentBytes(kbps));
  for (let o = 0; o < b.length; o += frameBytes(kbps)) b.set([0xff, 0xfb, BYTE2[kbps], 0x44], o);
  return b;
}
const seg = (over: Record<string, unknown> = {}) => ({ epoch: 12345, index: 0, kbps: 256, gap: false, bytes: frames(256), tapDropped: 0, ...over });

test('a segment is 42 frames of 1152 samples: 1.008 s and 126 × kbps bytes', () => {
  expect([FRAME_SAMPLES, SEGMENT_FRAMES, SEGMENT_SAMPLES, SEGMENT_SECONDS]).toEqual([1152, 42, 48384, 1.008]);
  expect(([128, 192, 256, 320] as const).map((k) => [frameBytes(k), segmentBytes(k)])).toEqual([[384, 16128], [576, 24192], [768, 32256], [960, 40320]]);
});
test('a well-formed segment is taken as it is', () => {
  for (const kbps of [128, 192, 256, 320] as const) expect(parseSegment(seg({ kbps, bytes: frames(kbps) }))).toEqual(seg({ kbps, bytes: frames(kbps) }));
});
test('anything else is refused', () => {
  const bad = [null, 'x', seg({ epoch: 0 }), seg({ epoch: -3 }), seg({ epoch: 1.5 }), seg({ epoch: 2 ** 31 }), seg({ index: -1 }), seg({ kbps: 510 }), seg({ gap: 'no' }),
    seg({ tapDropped: -1 }), seg({ bytes: [...frames(256)] }), seg({ bytes: frames(256).subarray(1) }), seg({ bytes: frames(128) }), seg({ kbps: 320 })];
  for (const b of bad) expect(parseSegment(b)).toBeNull();
  const lost = frames(256); lost[768 * 7] = 0x00; expect(parseSegment(seg({ bytes: lost }))).toBeNull();
  const padded = frames(256); padded[768 * 3 + 2] = padded[768 * 3 + 2]! | 0x02; expect(parseSegment(seg({ bytes: padded }))).toBeNull();
  const at44k = frames(256); at44k[2] = 0xd0; expect(parseSegment(seg({ bytes: at44k }))).toBeNull();
});
test('a frame header is MPEG-1 Layer III at 48 kHz, at the bitrate given, not padded', () => {
  const b = frames(256);
  expect([isFrameHeader(b, 0, 256), isFrameHeader(b, 768, 256), isFrameHeader(b, 1, 256), isFrameHeader(b, 0, 320)]).toEqual([true, true, false, false]);
  expect(isFrameHeader(new Uint8Array([0xff, 0xfa, 0xd4, 0x44]), 0, 256)).toBe(true); // with a CRC
  expect(isFrameHeader(new Uint8Array([0xff, 0xfb, 0xd4]), 0, 256)).toBe(false); // cut short
});
