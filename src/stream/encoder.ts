// The one way the stream reaches its MP3 encoder: LAME, compiled to WebAssembly by wasm-media-encoders.
// Only createEncoder is imported, with the .wasm given from outside, so no bundle ever inlines the .wasm
// (LAME is LGPL: its .wasm ships as a file of its own that can be replaced). Swapping the encoder touches
// nothing but this file.
import { createEncoder } from 'wasm-media-encoders';
import type { StreamKbps } from '../shared/stream';
import { SAMPLE_RATE } from './segment';

/** 48 kHz stereo at a constant bitrate. */
export interface Mp3Encoder {
  /** Encodes l and r (of equal length); returns a copy of the MP3 bytes ready so far (often none, often part of a frame). */
  encode(l: Float32Array, r: Float32Array): Uint8Array;
}

/** `wasm`: the encoder's .wasm, as a URL (in the engine's worker) or as its bytes (in Node, for the tests). */
export async function createMp3Encoder(kbps: StreamKbps, wasm: string | ArrayBuffer | Uint8Array): Promise<Mp3Encoder> {
  const encoder = await createEncoder('audio/mpeg', wasm);
  encoder.configure({ channels: 2, sampleRate: SAMPLE_RATE, bitrate: kbps });
  const planes: Float32Array[] = [new Float32Array(0), new Float32Array(0)];
  return {
    encode(l, r) {
      planes[0] = l;
      planes[1] = r;
      // The library hands back a view of its own memory, which the next call overwrites.
      return encoder.encode(planes).slice();
    },
  };
}
