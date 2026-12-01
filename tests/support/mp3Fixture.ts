// Real MP3 of the test signal, made in Node with the same encoder the stream uses: for the encoder's own
// tests, the server's and the listener page's.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createMp3Encoder } from '../../src/stream/encoder';
import { SegmentCutter } from '../../src/stream/mp3Frames';
import { FRAME_SAMPLES, SAMPLE_RATE } from '../../src/stream/segment';
import type { StreamKbps } from '../../src/shared/stream';

/** The package's mp3.wasm (LAME), read from node_modules. */
export function mp3Wasm(): Uint8Array {
  return readFileSync(createRequire(import.meta.url).resolve('wasm-media-encoders/wasm/mp3'));
}

const AMP = 10 ** (-20 / 20);

/**
 * The test signal of tests/support/wav.ts at 48 kHz: 100, 1000 and 8000 Hz on both sides, 440 Hz left only,
 * 620 Hz right only, each at −20 dBFS, phase-continuous from sample `from`.
 */
export function testTones(from: number, frames: number): { l: Float32Array; r: Float32Array } {
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  const w = (hz: number, i: number) => AMP * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE);
  for (let k = 0; k < frames; k++) {
    const i = from + k;
    const both = w(100, i) + w(1000, i) + w(8000, i);
    l[k] = both + w(440, i);
    r[k] = both + w(620, i);
  }
  return { l, r };
}

/** Real MP3 segments of the test signal, one after another: each call encodes on until the next segment is whole. */
export async function toneSegments(kbps: StreamKbps): Promise<{ next(): Uint8Array }> {
  const encoder = await createMp3Encoder(kbps, mp3Wasm());
  const cutter = new SegmentCutter(kbps);
  const ready: Uint8Array[] = [];
  let at = 0;
  return {
    next() {
      while (ready.length === 0) {
        const { l, r } = testTones(at, FRAME_SAMPLES);
        at += FRAME_SAMPLES;
        ready.push(...cutter.push(encoder.encode(l, r)));
      }
      return ready.shift()!;
    },
  };
}
