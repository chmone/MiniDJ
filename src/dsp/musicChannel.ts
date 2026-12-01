import { DEFAULT_FEEL, DEFAULT_STEPS, sanitizeSteps, type ActionEvent, type Feel, type Steps } from '../shared/actions';
import { clamp, dbToGain } from '../shared/math';
import {
  CLUTCH_DB, CLUTCH_DOWN_SECONDS, CLUTCH_UP_SECONDS, FADE_SECONDS, FILTER_POS_LIMIT, FILTER_SWITCH_SECONDS,
  MUSIC_EQ_LIMIT_DB, MUSIC_GAIN_MAX_DB, MUSIC_GAIN_MIN_DB, MUTE_FADE_SECONDS,
} from '../shared/music';
import type { MusicState } from '../shared/state';
import type { MusicSettings } from '../engine/protocol';
import { Glide } from './glide';
import { MusicEq } from './musicEq';
import { MusicFilter } from './musicFilter';
import { StepControl } from './stepControl';

/** Longest stretch of audio processed with one set of EQ and filter settings. */
const CHUNK = 32;
const MIN_TAP_SECONDS = 0.005;
const MIN_HOLD_CENTRE_TO_END = 0.5;
const FADE_STEP_DB = 2;
const CLUTCH_FADE_DB = -30;
const CLUTCH_FADE_DOWN_SECONDS = 0.3;
const CLUTCH_FADE_UP_SECONDS = 0.4;
const BASS_DROP_DB = [-12, 8] as const;
const BASS_CUT_DB = [-12, 6] as const;
/** A dial move of more than LONG_DIAL_MOVE_POSITIONS, or an EQ move of more than LONG_BAND_MOVE_DB, eases over at least
 *  LONG_DIAL_MOVE_SECONDS. The thresholds stay put whatever the step sizes, so a big step still moves without a click. */
const LONG_DIAL_MOVE_SECONDS = 0.15;
const LONG_DIAL_MOVE_POSITIONS = 4;
const LONG_BAND_MOVE_DB = 12;
const PEAK_FLOOR_DB = -200;

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function sanitise(feel: Feel): Feel {
  return {
    tapSeconds: Math.max(MIN_TAP_SECONDS, finiteOr(feel.tapSeconds, DEFAULT_FEEL.tapSeconds)),
    holdDelaySeconds: Math.max(0, finiteOr(feel.holdDelaySeconds, DEFAULT_FEEL.holdDelaySeconds)),
    holdSecondsCentreToEnd: Math.max(MIN_HOLD_CENTRE_TO_END, finiteOr(feel.holdSecondsCentreToEnd, DEFAULT_FEEL.holdSecondsCentreToEnd)),
  };
}

/** The music channel: EQ, then filter, then fader, steered by key actions. */
export class MusicChannel {
  private feel: Feel;
  /** How far a tap and a big move go; holds keep their pace, which comes from the feel. */
  private steps: Steps;
  private readonly eq: MusicEq;
  private readonly filter: MusicFilter;

  private readonly low: Glide;
  private readonly mid: Glide;
  private readonly high: Glide;
  private readonly dial: Glide;
  private readonly volume: Glide;
  private readonly lowStep: StepControl;
  private readonly midStep: StepControl;
  private readonly highStep: StepControl;
  private readonly dialStep: StepControl;
  private readonly volumeStep: StepControl;

  private readonly clutchAmount: Glide;  // 0 released, 1 clutched
  private readonly fadeOffset: Glide;    // 0 or CLUTCH_FADE_DB
  private readonly muteGain: Glide;      // 1 or 0
  private readonly filterMix: Glide;     // 1 on, 0 off

  private clutched = false;
  private fadedOut = false;
  private muted = false;
  private filterOn = true;
  private bassDropIndex = 0;
  private bassCutIndex = 0;
  private killed = false;
  private killLow = 0;   // what the bands were heading to when the EQ was killed
  private killMid = 0;
  private killHigh = 0;

  private readonly scratchL = new Float32Array(CHUNK);
  private readonly scratchR = new Float32Array(CHUNK);
  private faderGain: number;
  private peakL = 0;
  private peakR = 0;

  /** `start`: where every value and switch begins, without a glide; omitted, all at their starting positions. */
  constructor(private readonly sampleRate: number, feel: Feel, start?: MusicSettings | null, steps: Steps = DEFAULT_STEPS) {
    this.feel = sanitise(feel);
    this.steps = sanitizeSteps(steps);
    this.eq = new MusicEq(sampleRate);
    this.filter = new MusicFilter(sampleRate);
    const tapSeconds = this.feel.tapSeconds;
    const glide = (value: number, min: number, max: number) => new Glide({ value, min, max, sampleRate, tapSeconds });
    this.low = glide(start?.eqLowDb ?? 0, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB);
    this.mid = glide(start?.eqMidDb ?? 0, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB);
    this.high = glide(start?.eqHighDb ?? 0, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB);
    this.dial = glide(start?.filterPos ?? 0, -FILTER_POS_LIMIT, FILTER_POS_LIMIT);
    this.volume = glide(start?.gainDb ?? 0, MUSIC_GAIN_MIN_DB, MUSIC_GAIN_MAX_DB);
    const delay = this.feel.holdDelaySeconds;
    const eqSpec = () => ({ step: this.steps.eqDb, holdRatePerSecond: 0 });
    this.lowStep = new StepControl(this.low, eqSpec(), delay);
    this.midStep = new StepControl(this.mid, eqSpec(), delay);
    this.highStep = new StepControl(this.high, eqSpec(), delay);
    this.dialStep = new StepControl(this.dial, { step: this.steps.filter, holdRatePerSecond: 0, detent: 0 }, delay);
    this.volumeStep = new StepControl(this.volume, { step: this.steps.volumeDb, holdRatePerSecond: 0 }, delay);
    this.applyHoldRates();
    this.clutched = start?.clutched ?? false;
    this.fadedOut = start?.fadedOut ?? false;
    this.muted = start?.muted ?? false;
    this.filterOn = start?.filterOn ?? true;
    this.clutchAmount = glide(this.clutched ? 1 : 0, 0, 1);
    this.fadeOffset = glide(this.fadedOut ? CLUTCH_FADE_DB : 0, CLUTCH_FADE_DB, 0);
    this.muteGain = glide(this.muted ? 0 : 1, 0, 1);
    this.filterMix = glide(this.filterOn ? 1 : 0, 0, 1);
    // process() sets the EQ and filter only while a control is moving, so a channel started from saved settings must set them here.
    this.eq.set(this.low.value, this.mid.value, this.high.value);
    this.filter.set(this.dial.value * this.filterMix.value);
    this.faderGain = this.computeFaderGain();
  }

  setFeel(feel: Feel): void {
    this.feel = sanitise(feel);
    for (const g of [this.low, this.mid, this.high, this.dial, this.volume]) g.setTapSeconds(this.feel.tapSeconds);
    for (const c of [this.lowStep, this.midStep, this.highStep, this.dialStep, this.volumeStep]) c.setHoldDelaySeconds(this.feel.holdDelaySeconds);
    this.applyHoldRates();
  }

  /** New step sizes, each field checked on its own (a bad one is its default); they apply from the next press. */
  setSteps(steps: Steps): void {
    this.steps = sanitizeSteps(steps);
    for (const c of [this.lowStep, this.midStep, this.highStep]) c.setStep(this.steps.eqDb);
    this.dialStep.setStep(this.steps.filter);
    this.volumeStep.setStep(this.steps.volumeDb);
  }

  handle(ev: ActionEvent): void {
    const up = ev.phase === 'up';
    switch (ev.id) {
      case 'low_down': return this.step(this.lowStep, -1, up);
      case 'low_up': return this.step(this.lowStep, 1, up);
      case 'mid_down': return this.step(this.midStep, -1, up);
      case 'mid_up': return this.step(this.midStep, 1, up);
      case 'high_down': return this.step(this.highStep, -1, up);
      case 'high_up': return this.step(this.highStep, 1, up);
      case 'filter_down': return this.step(this.dialStep, -1, up);
      case 'filter_up': return this.step(this.dialStep, 1, up);
      case 'music_down': return this.step(this.volumeStep, -1, up);
      case 'music_up': return this.step(this.volumeStep, 1, up);
    }
    if (up) return;
    switch (ev.id) {
      case 'filter_toggle':
        this.filterOn = !this.filterOn;
        this.filterMix.moveTo(this.filterOn ? 1 : 0, FILTER_SWITCH_SECONDS);
        break;
      case 'music_mute':
        this.muted = !this.muted;
        this.muteGain.moveTo(this.muted ? 0 : 1, MUTE_FADE_SECONDS);
        break;
      case 'clutch':
        this.clutched = !this.clutched;
        this.clutchAmount.moveTo(this.clutched ? 1 : 0, this.clutched ? CLUTCH_DOWN_SECONDS : CLUTCH_UP_SECONDS);
        break;
      case 'music_fade_up': this.fadeVolume(FADE_STEP_DB); break;
      case 'music_fade_down': this.fadeVolume(-FADE_STEP_DB); break;
      case 'music_clutch_fade':
        this.fadedOut = !this.fadedOut;
        this.fadeOffset.moveTo(this.fadedOut ? CLUTCH_FADE_DB : 0, this.fadedOut ? CLUTCH_FADE_DOWN_SECONDS : CLUTCH_FADE_UP_SECONDS);
        break;
      case 'music_bass_drop':
        this.setLow(BASS_DROP_DB[this.bassDropIndex]!);
        this.bassDropIndex = 1 - this.bassDropIndex;
        break;
      case 'bass_cut_boost':
        this.setLow(BASS_CUT_DB[this.bassCutIndex]!);
        this.bassCutIndex = 1 - this.bassCutIndex;
        break;
      case 'bass_reset':
        this.setLow(0);
        this.bassDropIndex = 0;
        this.bassCutIndex = 0;
        break;
      case 'high_down_big': this.bigEq(this.highStep, this.high, -this.steps.bigEqDb); break;
      case 'high_up_big': this.bigEq(this.highStep, this.high, this.steps.bigEqDb); break;
      case 'mid_down_big': this.bigEq(this.midStep, this.mid, -this.steps.bigEqDb); break;
      case 'mid_up_big': this.bigEq(this.midStep, this.mid, this.steps.bigEqDb); break;
      case 'low_down_big': this.bigEq(this.lowStep, this.low, -this.steps.bigEqDb); break;
      case 'low_up_big': this.bigEq(this.lowStep, this.low, this.steps.bigEqDb); break;
      case 'filter_down_big': this.bigFilter(-this.steps.bigFilter); break;
      case 'filter_up_big': this.bigFilter(this.steps.bigFilter); break;
      case 'music_down_big':
        this.volumeStep.cancel();
        this.volume.moveTo(clamp(this.volume.target - this.steps.bigVolumeDb, MUSIC_GAIN_MIN_DB, MUSIC_GAIN_MAX_DB));
        break;
      case 'music_up_big':
        this.volumeStep.cancel();
        this.volume.moveTo(clamp(this.volume.target + this.steps.bigVolumeDb, MUSIC_GAIN_MIN_DB, MUSIC_GAIN_MAX_DB));
        break;
      case 'eq_kill':
        this.cancelEqHolds();
        if (this.killed) {
          this.killed = false;
          this.moveBands(this.killLow, this.killMid, this.killHigh);
        } else {
          this.killed = true;
          this.killLow = this.low.target;
          this.killMid = this.mid.target;
          this.killHigh = this.high.target;
          this.moveBands(-MUSIC_EQ_LIMIT_DB, -MUSIC_EQ_LIMIT_DB, -MUSIC_EQ_LIMIT_DB);
        }
        break;
      case 'eq_reset': this.resetEq(); break;
      case 'filter_center': this.centreDial(); break;
      case 'reset_all':
        this.resetEq();
        if (!this.filterOn && this.filterMix.value === 0 && !this.filterMix.moving) {
          // The filter has no share yet, so the dial can go home at once without being heard; easing it would sweep the filter in while the mix rises.
          this.dialStep.cancel();
          this.dial.jump(0);
        } else {
          this.centreDial();
        }
        this.volumeStep.cancel();
        this.volume.moveTo(0);
        if (!this.filterOn) {
          this.filterOn = true;
          this.filterMix.moveTo(1, FILTER_SWITCH_SECONDS);
        }
        if (this.muted) {
          this.muted = false;
          this.muteGain.moveTo(1, MUTE_FADE_SECONDS);
        }
        if (this.clutched) {
          this.clutched = false;
          this.clutchAmount.moveTo(0, CLUTCH_UP_SECONDS);
        }
        if (this.fadedOut) {
          this.fadedOut = false;
          this.fadeOffset.moveTo(0, CLUTCH_FADE_UP_SECONDS);
        }
        break;
      case 'music_normalize':
        this.killed = false;
        this.setLow(0);
        this.bassDropIndex = 0;
        this.bassCutIndex = 0;
        this.midStep.cancel();
        this.highStep.cancel();
        this.volumeStep.cancel();
        this.moveBand(this.mid, 0);
        this.moveBand(this.high, 0);
        this.volume.moveTo(0);
        this.clutched = false;
        this.clutchAmount.moveTo(0, CLUTCH_UP_SECONDS);
        this.fadedOut = false;
        this.fadeOffset.moveTo(0, CLUTCH_FADE_UP_SECONDS);
        break;
    }
  }

  releaseAll(): void {
    for (const c of [this.lowStep, this.midStep, this.highStep, this.dialStep, this.volumeStep]) c.cancel();
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    let peakL = 0;
    let peakR = 0;
    const sl = this.scratchL;
    const sr = this.scratchR;
    for (let start = 0; start < frames; start += CHUNK) {
      const n = Math.min(CHUNK, frames - start);
      for (let i = 0; i < n; i++) { sl[i] = l[start + i]!; sr[i] = r[start + i]!; }

      const wasMoving = this.anyMoving();
      this.lowStep.advance(n);
      this.midStep.advance(n);
      this.highStep.advance(n);
      this.dialStep.advance(n);
      this.volumeStep.advance(n);
      this.clutchAmount.advance(n);
      this.fadeOffset.advance(n);
      this.muteGain.advance(n);
      this.filterMix.advance(n);
      if (wasMoving || this.anyMoving()) {
        this.eq.set(this.low.value, this.mid.value, this.high.value);
        this.filter.set(this.dial.value * this.filterMix.value);
      }

      this.eq.process(sl, sr, n);
      this.filter.process(sl, sr, n);

      const from = this.faderGain;
      const to = this.computeFaderGain();
      const slope = (to - from) / n;
      for (let i = 0; i < n; i++) {
        const g = from + slope * (i + 1);
        const outL = sl[i]! * g;
        const outR = sr[i]! * g;
        l[start + i] = outL;
        r[start + i] = outR;
        const aL = Math.abs(Math.fround(outL));
        const aR = Math.abs(Math.fround(outR));
        if (aL > peakL) peakL = aL;
        if (aR > peakR) peakR = aR;
      }
      this.faderGain = to;
    }
    this.peakL = peakL;
    this.peakR = peakR;
  }

  state(): MusicState {
    return {
      gainDb: this.volume.value,
      muted: this.muted,
      clutched: this.clutched,
      fadedOut: this.fadedOut,
      eqLowDb: this.low.value,
      eqMidDb: this.mid.value,
      eqHighDb: this.high.value,
      filterPos: this.dial.value,
      filterOn: this.filterOn,
      peakDb: [toDb(this.peakL), toDb(this.peakR)],
    };
  }

  private step(control: StepControl, direction: 1 | -1, up: boolean): void {
    if (!up && control === this.dialStep) {
      // A tap that starts while the dial is still far from where it was heading must not sweep it in one tap time.
      const long = Math.abs(this.dial.target + direction * this.steps.filter - this.dial.value) > LONG_DIAL_MOVE_POSITIONS;
      this.dial.setTapSeconds(long ? Math.max(this.feel.tapSeconds, LONG_DIAL_MOVE_SECONDS) : this.feel.tapSeconds);
    }
    if (up) control.up(direction); else control.down(direction);
  }

  private setLow(db: number): void {
    this.lowStep.cancel();
    this.moveBand(this.low, db);
  }

  /** Moves an EQ band, easing over at least 0.15 s when the action moves more than 12 dB in all (`travelDb`, by default this band's own
   *  travel): with the EQ updated once per block, a faster sweep of the low bass zippers. */
  private moveBand(band: Glide, to: number, travelDb: number = Math.abs(to - band.value)): void {
    const long = travelDb > LONG_BAND_MOVE_DB;
    band.moveTo(to, long ? Math.max(this.feel.tapSeconds, LONG_DIAL_MOVE_SECONDS) : this.feel.tapSeconds);
  }

  /** A long dial move eases over at least 0.15 s: a sweep of many positions in one tap would click. */
  private centreDial(): void {
    this.dialStep.cancel();
    this.moveDial(0);
  }

  /** Moves the dial, easing over at least 0.15 s when it has more than four positions to travel from where it is now. */
  private moveDial(to: number): void {
    const long = Math.abs(to - this.dial.value) > LONG_DIAL_MOVE_POSITIONS;
    this.dial.moveTo(to, long ? Math.max(this.feel.tapSeconds, LONG_DIAL_MOVE_SECONDS) : this.feel.tapSeconds);
  }

  /** Moves all three bands at once; the action counts as one move of the sum of their travels. */
  private moveBands(low: number, mid: number, high: number): void {
    const travel = Math.abs(low - this.low.value) + Math.abs(mid - this.mid.value) + Math.abs(high - this.high.value);
    this.moveBand(this.low, low, travel);
    this.moveBand(this.mid, mid, travel);
    this.moveBand(this.high, high, travel);
  }

  private cancelEqHolds(): void {
    this.lowStep.cancel();
    this.midStep.cancel();
    this.highStep.cancel();
  }

  private resetEq(): void {
    this.cancelEqHolds();
    this.killed = false;
    this.moveBands(0, 0, 0);
    this.bassDropIndex = 0;
    this.bassCutIndex = 0;
  }

  private bigEq(control: StepControl, band: Glide, deltaDb: number): void {
    control.cancel();
    this.moveBand(band, clamp(band.target + deltaDb, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB));
  }

  /** Like the plain filter keys, a move from off the centre that would reach or cross it stops on it. */
  private bigFilter(delta: number): void {
    this.dialStep.cancel();
    const from = this.dial.target;
    const to = from + delta;
    this.moveDial(from !== 0 && from * to <= 0 ? 0 : clamp(to, -FILTER_POS_LIMIT, FILTER_POS_LIMIT));
  }

  private fadeVolume(deltaDb: number): void {
    this.volumeStep.cancel();
    this.volume.moveTo(clamp(this.volume.target + deltaDb, MUSIC_GAIN_MIN_DB, MUSIC_GAIN_MAX_DB), FADE_SECONDS);
  }

  private applyHoldRates(): void {
    const span = this.feel.holdSecondsCentreToEnd;
    const eq = MUSIC_EQ_LIMIT_DB / span;
    this.lowStep.setHoldRatePerSecond(eq);
    this.midStep.setHoldRatePerSecond(eq);
    this.highStep.setHoldRatePerSecond(eq);
    this.dialStep.setHoldRatePerSecond(FILTER_POS_LIMIT / span);
    this.volumeStep.setHoldRatePerSecond(36 / span);
  }

  private anyMoving(): boolean {
    return this.low.moving || this.mid.moving || this.high.moving || this.dial.moving || this.volume.moving
      || this.clutchAmount.moving || this.fadeOffset.moving || this.muteGain.moving || this.filterMix.moving;
  }

  private computeFaderGain(): number {
    const base = this.volume.value + this.fadeOffset.value;
    const effectiveDb = base + this.clutchAmount.value * (Math.min(base, CLUTCH_DB) - base);
    return dbToGain(effectiveDb) * this.muteGain.value;
  }
}

function toDb(peak: number): number {
  return peak <= 0 ? PEAK_FLOOR_DB : Math.max(PEAK_FLOOR_DB, 20 * Math.log10(peak));
}
