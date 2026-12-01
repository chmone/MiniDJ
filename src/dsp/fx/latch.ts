/** A second press within this time of the first latches a hold effect on. */
export const LATCH_WINDOW_SECONDS = 0.4;

/**
 * Whether a hold effect is on, from its key's presses and releases (frame positions in the core's
 * frames). Without latching (the default) it is on while held. With latching, a quick double press
 * keeps it on after the release, until the next press, which lets it go (and is not remembered).
 */
export class HoldLatch {
  private readonly window: number;
  private enabled = false;
  private onNow = false;
  private latchedNow = false;
  private pressedNow = false;
  private lastDown: number | null = null;
  /** The press now held was the one that unlatched: its release changes nothing more. */
  private unlatching = false;

  constructor(sampleRate: number) {
    this.window = LATCH_WINDOW_SECONDS * sampleRate;
  }

  get on(): boolean { return this.onNow; }
  /** Held on by the latch rather than by the key. */
  get latched(): boolean { return this.latchedNow; }
  get pressed(): boolean { return this.pressedNow; }

  setEnabled(on: boolean): void {
    this.enabled = on;
    // Presses made while latching is off are not remembered.
    if (!on) this.lastDown = null;
  }

  down(frame: number): boolean {
    this.pressedNow = true;
    if (this.latchedNow) {
      this.latchedNow = false;
      this.onNow = false;
      this.unlatching = true;
      this.lastDown = null;
      return false;
    }
    this.unlatching = false;
    if (this.enabled && this.lastDown !== null && frame - this.lastDown <= this.window) this.latchedNow = true;
    this.onNow = true;
    this.lastDown = this.enabled ? frame : null;
    return true;
  }

  up(_frame: number): boolean {
    this.pressedNow = false;
    if (this.unlatching) {
      this.unlatching = false;
      return false;
    }
    if (this.latchedNow) return true;
    this.onNow = false;
    return false;
  }

  reset(): void {
    this.onNow = false;
    this.latchedNow = false;
    this.pressedNow = false;
    this.lastDown = null;
    this.unlatching = false;
  }
}
