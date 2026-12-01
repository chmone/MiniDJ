import { raisedCosine } from '../crossfade';

/** How long an extra effect takes to come in or go out. */
export const EXTRA_FADE_SECONDS = 0.01;

/**
 * An extra effect's wet share: a count that moves one frame at a time towards `frames` while on and
 * towards 0 while off, read on a raised-cosine curve. At 0 and off the effect is exactly off.
 */
export class WetShare {
  readonly frames: number;
  on = false;
  private count = 0;

  constructor(sampleRate: number) {
    this.frames = Math.max(1, Math.round(EXTRA_FADE_SECONDS * sampleRate));
  }

  /** Moves the count one frame on, then gives the share for this frame. */
  step(): number {
    if (this.on) { if (this.count < this.frames) this.count++; } else if (this.count > 0) this.count--;
    return raisedCosine(this.count, this.frames);
  }

  get idle(): boolean {
    return !this.on && this.count === 0;
  }
}
