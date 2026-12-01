// The level of one tone in a block of samples, for the page's test-mode readout (never on the sound's way).

/** The level in dBFS of the tone at `hz` in `x`: a Hann-windowed single-bin DFT, 20·log10(2·|X| / Σw). */
export function toneLevelDb(x: Float32Array, hz: number, sampleRate: number): number {
  const n = x.length;
  if (n < 2) return -200;
  let re = 0;
  let im = 0;
  let sumW = 0;
  const step = (2 * Math.PI * hz) / sampleRate;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    sumW += w;
    re += x[i]! * w * Math.cos(step * i);
    im += x[i]! * w * Math.sin(step * i);
  }
  const amplitude = (2 * Math.hypot(re, im)) / sumW;
  return amplitude <= 1e-10 ? -200 : 20 * Math.log10(amplitude);
}
