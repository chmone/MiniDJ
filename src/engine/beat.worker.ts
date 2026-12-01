import type { BeatGrid } from '../dsp/beatGrid';
import type { RingHandles } from '../shared/ring';
import { BeatFeed } from './beatFeed';
import { ENGINE_SAMPLE_RATE } from './protocol';

/** Sent for each worklet node the host builds: the node's onset ring, and the number the grids found from it carry. */
export interface BeatStart { ring: RingHandles; epoch: number }
/** Sent back each time the grid changes, with the number of the ring it came from. */
export interface BeatReport { grid: BeatGrid | null; epoch: number }

/** How often the worker reads what is new. */
const POLL_MS = 100;

let feed: BeatFeed | null = null;
let epoch = 0;

const isRing = (v: unknown): v is RingHandles => {
  const r = v as RingHandles | null;
  return !!r && r.header instanceof SharedArrayBuffer && r.data instanceof SharedArrayBuffer && Number.isFinite(r.capacity);
};

const scope = self as unknown as { onmessage: ((e: MessageEvent<BeatStart>) => void) | null; postMessage(m: BeatReport): void };
scope.onmessage = (e) => {
  const m = e.data;
  if (!m || !isRing(m.ring) || !Number.isFinite(m.epoch)) return;
  // A new core counts its frames from 0 again: everything heard from the old one is forgotten.
  feed = new BeatFeed({ ring: m.ring, sampleRate: ENGINE_SAMPLE_RATE });
  epoch = m.epoch;
};

setInterval(() => {
  const grid = feed?.poll();
  if (grid !== undefined) scope.postMessage({ grid, epoch });
}, POLL_MS);
