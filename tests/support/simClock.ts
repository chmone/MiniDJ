import { ElasticReader, type ElasticStats } from '../../src/dsp/elastic';
import { RingWriter, createRing } from '../../src/shared/ring';

export interface SimOptions {
  inputRate: number;
  seconds: number;
  keepSeconds?: number;
  producerPpm?: number;
  jitterMs?: number;
  stallAt?: number;
  stallSeconds?: number;
  /** Input already in the ring before the first read, in seconds of input. */
  prefillSeconds?: number;
  /** The reading side makes no reads from pauseAt for pauseSeconds; that output is recorded as silence. */
  pauseAt?: number;
  pauseSeconds?: number;
  signal: (n: number) => [number, number];
}

const OUTPUT_RATE = 48000;
const BLOCK = 128;
const SEED = 0x2f6b1d35;

/** Small fixed-seed generator (mulberry32), uniform in [0, 1). */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs a producer writing 10 ms chunks on its own clock (offset by producerPpm, each chunk delayed
 * by up to jitterMs, nothing delivered during a stall) against an ElasticReader read in 128-frame
 * blocks at 48000 Hz. Deterministic. maxDelta leaves out the step into and out of a reader pause,
 * since the output device itself is not playing then.
 */
export function simulate(o: SimOptions): { l: Float32Array; r: Float32Array; stats: ElasticStats; fillTrace: number[]; ratioTrace: number[]; maxDelta: number } {
  const ring = createRing(o.inputRate);
  const writer = new RingWriter(ring);
  const reader = new ElasticReader({ ring, inputRate: o.inputRate, outputRate: OUTPUT_RATE });
  const rand = random(SEED);

  const chunkFrames = Math.round(o.inputRate / 100);
  const chunkPeriod = 0.01 / (1 + (o.producerPpm ?? 0) * 1e-6); // reader seconds per chunk
  const jitter = (o.jitterMs ?? 0) / 1000;
  const stallAt = o.stallAt ?? Infinity;
  const stallSeconds = o.stallSeconds ?? 0;
  const chunkL = new Float32Array(chunkFrames);
  const chunkR = new Float32Array(chunkFrames);
  let chunk = 0;
  let produced = 0;
  let lastArrival = -Infinity;
  const arrival = (k: number): number => {
    let t = k * chunkPeriod;
    if (t >= stallAt) t += stallSeconds;
    return Math.max(lastArrival, t + rand() * jitter);
  };
  let nextArrival = arrival(0);
  const produce = (frames: number): void => {
    for (let i = 0; i < frames; i++) {
      const [a, b] = o.signal(produced + i);
      chunkL[i] = a;
      chunkR[i] = b;
    }
    writer.write(chunkL, chunkR, frames);
    produced += frames;
  };
  for (let left = Math.round((o.prefillSeconds ?? 0) * o.inputRate); left > 0; left -= chunkFrames) produce(Math.min(chunkFrames, left));
  const pauseAt = o.pauseAt ?? Infinity;
  const pauseEnd = pauseAt + (o.pauseSeconds ?? 0);

  const total = Math.round(o.seconds * OUTPUT_RATE);
  const keep = Math.min(total, Math.round((o.keepSeconds ?? o.seconds) * OUTPUT_RATE));
  const keptL = new Float32Array(keep);
  const keptR = new Float32Array(keep);
  const blockL = new Float32Array(BLOCK);
  const blockR = new Float32Array(BLOCK);
  const fillTrace: number[] = [];
  const ratioTrace: number[] = [];
  let maxDelta = 0;
  let prev = 0;
  let wasPaused = false;

  for (let start = 0; start < total; start += BLOCK) {
    const now = start / OUTPUT_RATE;
    while (nextArrival <= now) {
      produce(chunkFrames);
      lastArrival = nextArrival;
      nextArrival = arrival(++chunk);
    }

    const n = Math.min(BLOCK, total - start);
    const paused = now >= pauseAt && now < pauseEnd;
    if (paused) {
      blockL.fill(0);
      blockR.fill(0);
    } else {
      reader.read(blockL, blockR, n);
    }
    for (let i = 0; i < n; i++) {
      const frame = start + i;
      const v = blockL[i]!;
      const across = i === 0 && paused !== wasPaused;
      if (frame > OUTPUT_RATE && !across && !paused) maxDelta = Math.max(maxDelta, Math.abs(v - prev));
      prev = v;
      const slot = frame - (total - keep);
      if (slot >= 0) {
        keptL[slot] = v;
        keptR[slot] = blockR[i]!;
      }
    }

    wasPaused = paused;
    const end = start + n;
    if (Math.floor(end / OUTPUT_RATE) > Math.floor(start / OUTPUT_RATE)) {
      const s = reader.stats();
      fillTrace.push(s.fillSeconds);
      ratioTrace.push(s.ratio);
    }
  }

  return { l: keptL, r: keptR, stats: reader.stats(), fillTrace, ratioTrace, maxDelta };
}
