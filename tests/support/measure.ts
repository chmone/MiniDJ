const DEFAULT_RATE = 48000;

export function sine(hz: number, amp: number, frames: number, sampleRate = DEFAULT_RATE, phase = 0): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = amp * Math.sin(phase + (2 * Math.PI * hz * i) / sampleRate);
  return out;
}

/** Goertzel amplitude in dBFS of the component at `hz`, over x from index `from`. */
export function toneDb(x: Float32Array, hz: number, sampleRate = DEFAULT_RATE, from = 0): number {
  const n = x.length - from;
  if (n <= 0) return -200;
  const w = (2 * Math.PI * hz) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = from; i < x.length; i++) {
    const s0 = x[i]! + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  const amp = (2 * Math.sqrt(Math.max(0, power))) / n;
  return amp <= 1e-10 ? -200 : 20 * Math.log10(amp);
}

export function rmsDb(x: Float32Array, from = 0): number {
  const n = x.length - from;
  if (n <= 0) return -200;
  let sum = 0;
  for (let i = from; i < x.length; i++) sum += x[i]! * x[i]!;
  const rms = Math.sqrt(sum / n);
  return rms <= 1e-10 ? -200 : 20 * Math.log10(rms);
}

/** Steady-state gain at `hz`, measured on a 1 s tone with the first 0.5 s skipped. */
export function gainDbAt(
  process: (l: Float32Array, r: Float32Array, n: number) => void,
  hz: number,
  sampleRate = DEFAULT_RATE,
): number {
  const frames = sampleRate;
  const input = sine(hz, 0.25, frames, sampleRate);
  const l = input.slice();
  const r = input.slice();
  for (let start = 0; start < frames; start += 128) {
    const n = Math.min(128, frames - start);
    process(l.subarray(start, start + n), r.subarray(start, start + n), n);
  }
  const from = frames / 2;
  return toneDb(l, hz, sampleRate, from) - toneDb(input, hz, sampleRate, from);
}

/** Largest absolute difference between consecutive samples, from index `from` on. */
export function maxDelta(x: Float32Array, from = 0): number {
  let max = 0;
  for (let i = Math.max(1, from + 1); i < x.length; i++) max = Math.max(max, Math.abs(x[i]! - x[i - 1]!));
  return max;
}
