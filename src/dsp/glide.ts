import { clamp } from '../shared/math';

export interface GlideOptions { value: number; min: number; max: number; sampleRate: number; tapSeconds: number }

type Mode = 'idle' | 'move' | 'hold';

/** A control value that eases to a target or turns at a steady rate; move time is counted in frames. */
export class Glide {
  readonly min: number;
  readonly max: number;
  readonly sampleRate: number;
  private tapSeconds: number;
  private current: number;
  private mode: Mode = 'idle';
  private from = 0;
  private to = 0;
  private elapsed = 0;   // frames since the move began
  private duration = 0;  // frames
  private rate = 0;

  constructor(o: GlideOptions) {
    this.min = o.min;
    this.max = o.max;
    this.sampleRate = o.sampleRate;
    this.tapSeconds = o.tapSeconds;
    this.current = clamp(o.value, o.min, o.max);
  }

  get value(): number { return this.current; }
  get target(): number { return this.mode === 'move' ? this.to : this.current; }
  get moving(): boolean { return this.mode !== 'idle'; }

  jump(v: number): void {
    this.current = clamp(v, this.min, this.max);
    this.mode = 'idle';
  }

  moveTo(target: number, seconds: number = this.tapSeconds): void {
    const to = clamp(target, this.min, this.max);
    if (!(seconds > 0)) { this.jump(to); return; }
    this.from = this.current;
    this.to = to;
    this.elapsed = 0;
    this.duration = seconds * this.sampleRate;
    this.mode = 'move';
  }

  startHold(ratePerSecond: number): void {
    this.rate = ratePerSecond;
    this.mode = 'hold';
  }

  stopHold(): void {
    if (this.mode === 'hold') this.mode = 'idle';
  }

  setTapSeconds(s: number): void { this.tapSeconds = s; }

  advance(frames: number): number {
    if (this.mode === 'move') {
      this.elapsed += frames;
      if (this.elapsed >= this.duration) {
        this.current = this.to;
        this.mode = 'idle';
      } else {
        const eased = (1 - Math.cos(Math.PI * this.elapsed / this.duration)) / 2;
        this.current = this.from + (this.to - this.from) * eased;
      }
    } else if (this.mode === 'hold') {
      this.current = clamp(this.current + this.rate * frames / this.sampleRate, this.min, this.max);
    }
    return this.current;
  }
}
