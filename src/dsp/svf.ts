/**
 * One-channel topology-preserving-transform state-variable filter
 * (Cytomic / Andrew Simper, "SvfLinearTrapOptimised2"). It stays stable when
 * the coefficients change between blocks.
 */
export class Svf {
  private a1 = 1;
  private a2 = 0;
  private a3 = 0;
  private m0 = 1;
  private m1 = 0;
  private m2 = 0;
  private ic1eq = 0;
  private ic2eq = 0;

  setLowpass(hz: number, q: number, sampleRate: number): void {
    this.setCoefficients(warp(hz, sampleRate), 1 / q, 0, 0, 1);
  }

  setHighpass(hz: number, q: number, sampleRate: number): void {
    const k = 1 / q;
    this.setCoefficients(warp(hz, sampleRate), k, 1, -k, -1);
  }

  /** A band-pass whose peak, at `hz`, is 0 dB whatever `q`. */
  setBandpass(hz: number, q: number, sampleRate: number): void {
    const k = 1 / q;
    this.setCoefficients(warp(hz, sampleRate), k, 0, k, 0);
  }

  setBell(hz: number, q: number, gainDb: number, sampleRate: number): void {
    const a = 10 ** (gainDb / 40);
    const k = 1 / (q * a);
    this.setCoefficients(warp(hz, sampleRate), k, 1, k * (a * a - 1), 0);
  }

  setLowShelf(hz: number, gainDb: number, sampleRate: number): void {
    const a = 10 ** (gainDb / 40);
    const k = 1 / Math.SQRT1_2;
    this.setCoefficients(warp(hz, sampleRate) / Math.sqrt(a), k, 1, k * (a - 1), a * a - 1);
  }

  setHighShelf(hz: number, gainDb: number, sampleRate: number): void {
    const a = 10 ** (gainDb / 40);
    const k = 1 / Math.SQRT1_2;
    this.setCoefficients(warp(hz, sampleRate) * Math.sqrt(a), k, a * a, k * (1 - a) * a, 1 - a * a);
  }

  /** Takes `other`'s coefficients, keeping its own state: the second channel of a stereo filter. */
  copyCoefficients(other: Svf): void {
    this.a1 = other.a1;
    this.a2 = other.a2;
    this.a3 = other.a3;
    this.m0 = other.m0;
    this.m1 = other.m1;
    this.m2 = other.m2;
  }

  process(x: number): number {
    const v3 = x - this.ic2eq;
    const v1 = this.a1 * this.ic1eq + this.a2 * v3;
    const v2 = this.ic2eq + this.a2 * this.ic1eq + this.a3 * v3;
    this.ic1eq = 2 * v1 - this.ic1eq;
    this.ic2eq = 2 * v2 - this.ic2eq;
    return this.m0 * x + this.m1 * v1 + this.m2 * v2;
  }

  /** Snap tiny state values to zero so silence does not leave denormals circulating. */
  flushDenormals(): void {
    if (Math.abs(this.ic1eq) < 1e-20) this.ic1eq = 0;
    if (Math.abs(this.ic2eq) < 1e-20) this.ic2eq = 0;
  }

  /** Put the filter in its steady state for a constant input x (a low-pass then outputs x at once). */
  prime(x: number): void {
    this.ic1eq = 0;
    this.ic2eq = x;
  }

  reset(): void {
    this.ic1eq = 0;
    this.ic2eq = 0;
  }

  private setCoefficients(g: number, k: number, m0: number, m1: number, m2: number): void {
    this.a1 = 1 / (1 + g * (g + k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    this.m0 = m0;
    this.m1 = m1;
    this.m2 = m2;
  }
}

/** Prewarped integrator gain; the cutoff is clamped below Nyquist. */
function warp(hz: number, sampleRate: number): number {
  return Math.tan((Math.PI * Math.min(hz, 0.49 * sampleRate)) / sampleRate);
}
