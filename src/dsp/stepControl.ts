import type { Glide } from './glide';

export interface StepSpec { step: number; holdRatePerSecond: number; detent?: number }

/** Turns key presses into one eased step, then a steady hold once the key has been down long enough. */
export class StepControl {
  private active: 1 | -1 | null = null;
  private waiting = false;       // the hold timer is armed
  private heldSeconds = 0;
  private holding = false;
  private detentApplies = false; // this press may stop on the detent during its hold

  constructor(
    private readonly glide: Glide,
    private readonly spec: StepSpec,
    private holdDelaySeconds: number,
  ) {}

  down(direction: 1 | -1): void {
    if (this.active === direction) return; // key repeat
    this.endHold();
    const from = this.glide.target;
    const to = from + direction * this.spec.step;
    const detent = this.spec.detent;
    this.active = direction;
    this.heldSeconds = 0;
    if (detent !== undefined && from !== detent && (from - detent) * (to - detent) <= 0) {
      this.glide.moveTo(detent);
      this.waiting = false;
      this.detentApplies = false;
      return;
    }
    this.glide.moveTo(to);
    this.waiting = true;
    this.detentApplies = detent !== undefined;
  }

  up(direction: 1 | -1): void {
    if (this.active !== direction) return;
    this.endHold();
    this.active = null;
  }

  cancel(): void {
    this.endHold();
    this.active = null;
  }

  setHoldDelaySeconds(s: number): void { this.holdDelaySeconds = s; }

  /** Takes effect from the next press; a step already under way keeps its target. */
  setStep(step: number): void { this.spec.step = step; }

  /** Takes effect from the next hold; a hold already turning keeps its rate. */
  setHoldRatePerSecond(r: number): void { this.spec.holdRatePerSecond = r; }

  advance(frames: number): void {
    const sampleRate = this.glide.sampleRate;
    let remaining = frames;
    if (this.waiting && this.active !== null) {
      const untilHold = (this.holdDelaySeconds - this.heldSeconds) * sampleRate;
      if (remaining < untilHold) {
        this.heldSeconds += remaining / sampleRate;
        this.glide.advance(remaining);
        return;
      }
      if (untilHold > 0) this.glide.advance(untilHold);
      remaining -= Math.max(untilHold, 0);
      this.waiting = false;
      this.holding = true;
      this.glide.startHold(this.active * this.spec.holdRatePerSecond);
    }
    const before = this.glide.value;
    this.glide.advance(remaining);
    if (this.holding && this.detentApplies && this.spec.detent !== undefined) {
      const detent = this.spec.detent;
      if ((before - detent) * (this.glide.value - detent) <= 0) {
        this.glide.jump(detent);
        this.holding = false;
      }
    }
  }

  private endHold(): void {
    if (this.holding) this.glide.stopHold();
    this.holding = false;
    this.waiting = false;
    this.heldSeconds = 0;
  }
}
