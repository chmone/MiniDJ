import type { RingHandles } from '../shared/ring';
import { RecordDrain } from './recordDrain';

/** Sent to the worker: `start` once, with the record ring the core writes into; `stop` to send what is left and end. */
export type RecorderCommand = { t: 'start'; ring: RingHandles } | { t: 'stop' };
/** Sent back for each chunk of recorded sound: dithered 16-bit stereo PCM, its buffer transferred. */
export interface RecorderChunk { t: 'chunk'; bytes: Uint8Array }

/** How often the worker takes the whole chunks waiting in the ring: far inside the ring's 4 s. */
const POLL_MS = 50;

let drain: RecordDrain | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<RecorderCommand>) => void) | null;
  postMessage(m: RecorderChunk, transfer: Transferable[]): void;
  close(): void;
};

const post = (chunks: Uint8Array[]) => {
  for (const bytes of chunks) scope.postMessage({ t: 'chunk', bytes }, [bytes.buffer]);
};

scope.onmessage = (e) => {
  const m = e.data;
  if (m?.t === 'start') {
    if (drain !== null) return; // one ring for the worker's whole life
    const d = new RecordDrain(m.ring);
    drain = d;
    timer = setInterval(() => post(d.drain()), POLL_MS);
  } else if (m?.t === 'stop') {
    // What the ring still holds goes too, the last part shorter than a chunk; then the worker ends.
    if (timer !== null) clearInterval(timer);
    if (drain !== null) post(drain.rest());
    scope.onmessage = null;
    scope.close();
  }
};
