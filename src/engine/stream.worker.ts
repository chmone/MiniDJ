// Streaming: the encoder, in a worker of the engine window. It reads the program bus's copy from the tap ring,
// encodes MP3 with LAME and posts whole 1.008 s segments to the host, keeping nothing. Nothing it does can reach
// the audio thread: when it falls behind the ring fills and the core drops what does not fit, and past 1 s behind
// it skips to the newest audio, drops its half-built segment and marks the next one as a gap (R-s22).
import mp3WasmUrl from 'wasm-media-encoders/wasm/mp3?url';
import { RingReader, type RingHandles } from '../shared/ring';
import type { StreamKbps } from '../shared/stream';
import { createMp3Encoder } from '../stream/encoder';
import { SegmentCutter } from '../stream/mp3Frames';
import { FRAME_SAMPLES, SAMPLE_RATE } from '../stream/segment';

/** Sent once to start the worker. */
export interface StreamWorkerStart { ring: RingHandles; kbps: StreamKbps; epoch: number }
/** Sent back: each finished segment (its bytes transferred), or the error that ended the worker. */
export type StreamWorkerMessage =
  | { t: 'segment'; epoch: number; index: number; kbps: StreamKbps; gap: boolean; bytes: Uint8Array }
  | { t: 'error'; message: string };

/** How often the ring is read. */
const PUMP_MS = 20;
/** Past this much audio waiting (1 s, half the ring), the worker skips ahead. */
const BEHIND_FRAMES = SAMPLE_RATE;

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<StreamWorkerStart>) => void) | null;
  postMessage(m: StreamWorkerMessage, transfer?: Transferable[]): void;
  close(): void;
};

function fail(e: unknown): void {
  scope.postMessage({ t: 'error', message: e instanceof Error ? e.message : String(e) });
  scope.close();
}

async function run({ ring, kbps, epoch }: StreamWorkerStart): Promise<void> {
  const encoder = await createMp3Encoder(kbps, mp3WasmUrl);
  const reader = new RingReader(ring);
  const cutter = new SegmentCutter(kbps);
  const l = new Float32Array(FRAME_SAMPLES);
  const r = new Float32Array(FRAME_SAMPLES);
  let index = 0;
  let gap = false;
  // A ring that waited for this worker (after an encoder restart) holds old audio: start from the newest.
  reader.skip(reader.available());
  const timer = setInterval(() => {
    try {
      let available = reader.available();
      if (available > BEHIND_FRAMES) {
        reader.skip(available);
        cutter.dropPartialSegment();
        gap = true;
        return;
      }
      while (available >= FRAME_SAMPLES) {
        reader.read(l, r, FRAME_SAMPLES);
        available -= FRAME_SAMPLES;
        for (const bytes of cutter.push(encoder.encode(l, r))) {
          scope.postMessage({ t: 'segment', epoch, index: index++, kbps, gap, bytes }, [bytes.buffer as ArrayBuffer]);
          gap = false;
        }
      }
    } catch (e) {
      clearInterval(timer);
      fail(e);
    }
  }, PUMP_MS);
}

scope.onmessage = (e) => {
  scope.onmessage = null;
  run(e.data).catch(fail);
};
