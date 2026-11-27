import { RingWriter, type RingHandles } from '../shared/ring';
import { toStereo } from './stereo';

// The DOM library's AudioData types are incomplete; this is the part used here.
interface AudioChunk {
  readonly numberOfFrames: number;
  readonly numberOfChannels: number;
  copyTo(destination: Float32Array, options: { planeIndex: number; format: 'f32-planar' }): void;
  close(): void;
}

/** Sent once to start the worker: the track's frames and the ring to write them to. */
export interface WorkerStart { readable: ReadableStream<AudioChunk>; ring: RingHandles }
/** Sent back when the stream stops, after which the worker does nothing more. */
export type WorkerReport = { t: 'ended' } | { t: 'error'; message: string };

const COPY = [{ planeIndex: 0, format: 'f32-planar' }, { planeIndex: 1, format: 'f32-planar' }] as const;

// Buffers are reused for every chunk and only grow when a larger chunk arrives.
let size = 0;
let planes: Float32Array[] = [];
let left = new Float32Array(0);
let right = new Float32Array(0);
const views: Float32Array[][] = [[], [], []]; // the planes for 0, 1 and 2 channels

function ensure(frames: number): void {
  if (frames <= size) return;
  size = Math.max(frames, size * 2, 1024);
  planes = [new Float32Array(size), new Float32Array(size)];
  left = new Float32Array(size);
  right = new Float32Array(size);
  views[1] = [planes[0]!];
  views[2] = [planes[0]!, planes[1]!];
}

async function pump({ readable, ring }: WorkerStart): Promise<void> {
  const writer = new RingWriter(ring);
  const reader = readable.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      try {
        const frames = value.numberOfFrames;
        const channels = Math.min(2, value.numberOfChannels);
        ensure(frames);
        for (let c = 0; c < channels; c++) value.copyTo(planes[c]!, COPY[c]!);
        toStereo(views[channels]!, frames, left, right);
        writer.write(left, right, frames);
      } finally {
        value.close();
      }
    }
  } catch (e) {
    // Release the stream so the browser stops queueing chunks nobody will close.
    reader.cancel().catch(() => {});
    throw e;
  }
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerStart>) => void) | null; postMessage(m: WorkerReport): void };
scope.onmessage = (e) => {
  scope.onmessage = null;
  pump(e.data).then(
    () => scope.postMessage({ t: 'ended' }),
    (err: unknown) => scope.postMessage({ t: 'error', message: err instanceof Error ? err.message : String(err) }),
  );
};
