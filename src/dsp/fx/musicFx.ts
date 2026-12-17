import type { BeatGrid } from '../beatGrid';
import { BassKill } from './bassKill';
import { Crush } from './crush';
import { Echo } from './echo';
import { Flanger } from './flanger';
import { Gate } from './gate';
import { HoldLatch } from './latch';
import { Phaser } from './phaser';
import { Reverb } from './reverb';
import { Sweep } from './sweep';

/** The actions the effects module takes; the engine core passes it these and no others. */
export const FX_ACTIONS = ['sweep_lp', 'sweep_hp', 'echo', 'reverb', 'bass_kill', 'fx_next', 'fx_hold'] as const;
export type FxActionId = (typeof FX_ACTIONS)[number];

export function isFxAction(id: string): id is FxActionId {
  return (FX_ACTIONS as readonly string[]).includes(id);
}

/** The extra effects, in the order Next effect goes through them. */
export const EXTRA_FX = ['flanger', 'phaser', 'gate', 'crush'] as const;
export type ExtraFxName = (typeof EXTRA_FX)[number];

export interface FxState { echo: boolean; reverb: boolean; sweepLp: boolean; sweepHp: boolean; bassKill: boolean; extra: ExtraFxName; extraOn: boolean }

interface ExtraEffect {
  setGrid(grid: BeatGrid | null): void;
  setOn(on: boolean, frame: number): void;
  process(l: Float32Array, r: Float32Array, frames: number): void;
  readonly active: boolean;
}

const ECHO = 0, REVERB = 1, SWEEP_LP = 2, SWEEP_HP = 3, BASS_KILL = 4, EXTRA = 5;

/**
 * The effects after the fader, in their order: the chosen extra effect, the bass kill, the low-pass and
 * high-pass sweeps, the echo and the reverb. One latch per key decides whether its effect is on. One
 * extra effect is chosen at a time (the flanger at start); choosing while it sounds switches at once.
 */
export class MusicFx {
  private readonly echo: Echo;
  private readonly reverb: Reverb;
  private readonly sweepLp: Sweep;
  private readonly sweepHp: Sweep;
  private readonly bassKill: BassKill;
  private readonly extras: ExtraEffect[];
  private readonly latches: HoldLatch[];
  private chosen = 0;

  constructor(sampleRate: number) {
    this.echo = new Echo(sampleRate);
    this.reverb = new Reverb(sampleRate);
    this.sweepLp = new Sweep(sampleRate, 'lp');
    this.sweepHp = new Sweep(sampleRate, 'hp');
    this.bassKill = new BassKill(sampleRate);
    this.extras = [new Flanger(sampleRate), new Phaser(sampleRate), new Gate(sampleRate), new Crush(sampleRate)];
    this.latches = [ECHO, REVERB, SWEEP_LP, SWEEP_HP, BASS_KILL, EXTRA].map(() => new HoldLatch(sampleRate));
  }

  /**
   * `frame` is the core's frame the action lands on; `heardFrame` is the frame of the music heard then (behind
   * `frame` while the tape plays late), which the extra effects that keep to the beat count from.
   */
  handle(id: FxActionId, phase: 'down' | 'up', frame: number, heardFrame = frame): void {
    if (id === 'fx_next') {
      if (phase === 'down') this.next(heardFrame);
      return;
    }
    const which = id === 'echo' ? ECHO : id === 'reverb' ? REVERB : id === 'sweep_lp' ? SWEEP_LP : id === 'sweep_hp' ? SWEEP_HP : id === 'bass_kill' ? BASS_KILL : EXTRA;
    const latch = this.latches[which]!;
    this.apply(which, phase === 'down' ? latch.down(frame) : latch.up(frame), heardFrame);
  }

  setGrid(grid: BeatGrid | null): void {
    this.echo.setGrid(grid);
    this.reverb.setGrid(grid);
    for (let i = 0; i < this.extras.length; i++) this.extras[i]!.setGrid(grid);
  }

  setLatch(enabled: boolean): void {
    for (let i = 0; i < this.latches.length; i++) this.latches[i]!.setEnabled(enabled);
  }

  /** Lets go of every effect, held or latched (the keypad stopped being armed); tails ring out. */
  releaseAll(): void {
    for (let which = ECHO; which <= EXTRA; which++) {
      this.latches[which]!.reset();
      this.apply(which, false, 0);
    }
  }

  /** Lets go of the effects the latch holds on (Reset all); an effect whose key is down stays on. */
  unlatch(): void {
    for (let which = ECHO; which <= EXTRA; which++) {
      const latch = this.latches[which]!;
      if (latch.latched && !latch.pressed) {
        latch.reset();
        this.apply(which, false, 0);
      }
    }
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    // Every extra effect runs: each leaves the sound alone while off, and the flanger keeps its line going then.
    for (let i = 0; i < this.extras.length; i++) this.extras[i]!.process(l, r, frames);
    this.bassKill.process(l, r, frames);
    this.sweepLp.process(l, r, frames);
    this.sweepHp.process(l, r, frames);
    this.echo.process(l, r, frames);
    this.reverb.process(l, r, frames);
  }

  state(): FxState {
    const latches = this.latches;
    return {
      echo: latches[ECHO]!.on, reverb: latches[REVERB]!.on, sweepLp: latches[SWEEP_LP]!.on, sweepHp: latches[SWEEP_HP]!.on, bassKill: latches[BASS_KILL]!.on,
      extra: EXTRA_FX[this.chosen]!, extraOn: latches[EXTRA]!.on,
    };
  }

  /** Chooses the next extra effect; while the extra effect is on, the old one goes out and the new one comes in. */
  private next(frame: number): void {
    const on = this.latches[EXTRA]!.on;
    if (on) this.extras[this.chosen]!.setOn(false, frame);
    this.chosen = (this.chosen + 1) % this.extras.length;
    if (on) this.extras[this.chosen]!.setOn(true, frame);
  }

  private apply(which: number, on: boolean, frame: number): void {
    switch (which) {
      case ECHO: this.echo.setSend(on); return;
      case REVERB: this.reverb.setSend(on); return;
      case SWEEP_LP: this.sweepLp.setHeld(on); return;
      case SWEEP_HP: this.sweepHp.setHeld(on); return;
      case BASS_KILL: this.bassKill.setHeld(on); return;
      default: this.extras[this.chosen]!.setOn(on, frame);
    }
  }
}
