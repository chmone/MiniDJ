import { BEATS_PER_BAR, type DeckLookAhead, type LookAheadBars } from '../shared/lookAhead';
import type { LoopEnd } from '../shared/settings';
import { beatFrames, nearestPoint, nextPoint, type BeatGrid } from './beatGrid';
import { raisedCosine } from './crossfade';
import { Tape } from './tape';

export type { LoopEnd };
export const LOOP_BEATS = [0.125, 0.25, 0.5, 1, 2, 4, 8] as const;
const SHORTEST_LOOP = LOOP_BEATS[0];
const LONGEST_LOOP = LOOP_BEATS[LOOP_BEATS.length - 1]!;
export const SEAM_SECONDS = 0.005;      // the crossfade at every loop seam
export const SWITCH_SECONDS = 0.01;     // into a loop that started a little in the past; into live at a rejoin
export const CATCH_UP_SECONDS = 0.08;   // the catch-up key
export const GAP_CATCH_UP_SECONDS = 0.3; // catching up in a gap
export const GAP_DB = -50; export const GAP_SECONDS = 0.4; // a gap: live input under -50 dBFS RMS for 0.4 s
export const MAX_BEHIND_SECONDS = 60;
export const MAX_LOOP_SECONDS = (8 * 60) / 70; // the longest loop the deck's own copy holds: 8 beats at 70 BPM
export const BRAKE_FADE_IN_SECONDS = 0.01;
/** The brake's level falls to nothing over the last tenth of its time, so a stopped tape never holds a sample's value. */
const BRAKE_FADE_SHARE = 0.1;

export interface LoopDeckState { loopBeats: number; mode: 'live' | 'loop' | 'roll' | 'delayed' | 'brake' | 'stopped'; rollBeats: number | null; exiting: boolean; behindMs: number }

const TAPE_SECONDS = 90;
/** Frames copied from the tape into a loop's own copy at a time. */
const COPY_CHUNK = 4096;
/**
 * At most this many frames go into a loop's own copy per block, so that starting or doubling the longest
 * loop never does seconds of copying in one block; until a frame is copied it is read from the tape, which
 * still holds it (the longest copy is done in about 41 blocks, a tenth of a second; the tape holds 90 s).
 */
const COPY_FRAMES_PER_BLOCK = 2 * COPY_CHUNK;

/** 4-point cubic Hermite through y[0..3] at `t` between y[1] and y[2]. */
function hermite(y: Float64Array, t: number): number {
  const y0 = y[0]!, y1 = y[1]!, y2 = y[2]!, y3 = y[3]!;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * t + c2) * t + c1) * t + y1;
}

/** Non-negative remainder. */
function mod(a: number, n: number): number {
  const m = a % n;
  return m < 0 ? m + n : m;
}

/**
 * A loop's own copy of its stretch, `[start - seam, end)`, kept by absolute position modulo its capacity,
 * so that a loop plays on after its stretch has left the tape. Filled from the tape as the stretch is
 * recorded; or, for a stretch cut from a loop's cycle, from what that loop plays.
 */
class LoopCopy {
  readonly l: Float32Array;
  readonly r: Float32Array;
  start = 0;
  end = 0;
  len = 0;
  /** The positions `[copiedFrom, copied)` are in the copy; any other is read from the source. */
  copiedFrom = 0;
  copied = 0;
  /**
   * Where the stretch was cut from: the tape (null), or a loop's cycle (positions are then that loop's, and a
   * loop plays the same stretch again and again): the loop that was playing, or the loop a playing roll was
   * cut from. Such a source is another of the deck's copies; it is never overwritten while this copy plays.
   */
  source: LoopCopy | null = null;
  /** Whether the last `seam` frames of a cycle blend into the material before the start; off for the last cycle of a loop that carries on. */
  seamOn = true;

  constructor(readonly capacity: number) {
    this.l = new Float32Array(capacity);
    this.r = new Float32Array(capacity);
  }

  index(position: number): number {
    return mod(position, this.capacity);
  }
}

const TAPE_HEAD = 0;
const LOOP_HEAD = 1;
/** The brake: the tape or a loop's copy read from where it was, slower and slower, then silence. */
const BRAKE_HEAD = 2;

/** A read head: the tape at a fixed delay behind now, or a loop's copy at a position. */
class Head {
  kind = TAPE_HEAD;
  delay = 0;
  copy: LoopCopy | null = null;
  position = 0;

  set(from: Head): void {
    this.kind = from.kind;
    this.delay = from.delay;
    this.copy = from.copy;
    this.position = from.position;
  }
}

/** An action that waits for the crossfade in progress to end. */
const NO_ACTION = 0, LOOP_ACTION = 1, ROLL_ACTION = 2, CATCH_UP_ACTION = 3, BRAKE_ACTION = 4;

/**
 * The tape and what plays from it: the live input is written to a 90 s tape, and the output is live, a
 * loop or roll cut from the tape, or the tape some way behind live. Every change crossfades; nothing is
 * allocated after construction. Frame positions are counted from the first frame processed.
 */
export class LoopDeck {
  private readonly sampleRate: number;
  private readonly tape: Tape;
  private readonly seam: number;
  private readonly switchFrames: number;
  private readonly maxLoopFrames: number;
  /**
   * Three copies: the one playing, the loop it may be cut from, and one for the next stretch, so that a roll
   * cut from a loop can give way to another roll of that loop (behaviour 6) while both copies stay as they are.
   */
  private readonly copies: [LoopCopy, LoopCopy, LoopCopy];
  private readonly scratchL = new Float32Array(COPY_CHUNK);
  private readonly scratchR = new Float32Array(COPY_CHUNK);
  private readonly oneL = new Float32Array(1);
  private readonly oneR = new Float32Array(1);

  private grid: BeatGrid | null = null;
  private loopEnd: LoopEnd = 'rejoin';
  private loopBeats = 4;
  private now = 0;

  private readonly cur = new Head();
  private readonly old = new Head();
  private fading = false;
  private fadePos = 0;
  private fadeLen = 0;

  private mode: LoopDeckState['mode'] = 'live';
  private rollBeats: number | null = null;
  private exiting = false;
  /** The exit point has gone by unused (asked for past it, or passed during a crossfade): leave as soon as possible. */
  private lateExit = false;
  /** The loop's last cycle is under way and it will carry on from its end (no seam, no crossfade). */
  private carryOn = false;
  /** How far behind live the deck was when the loop began. */
  private loopDelay = 0;
  private quietFrames = 0;
  private pending = NO_ACTION;
  private pendingBeats = 0;
  /** A halve (-1) or double (+1) that waits until the play position is clear of the loop's end. */
  private pendingResize = 0;
  /** The brake: its position on the tape (or in the loop's copy), how far into its time, its length and when live comes back. */
  private brakePos = 0;
  private brakeFrames = 0;
  private brakeLength = 1;
  private returnAt = -1;
  /** How far behind live the brake comes back to, taken when the return was asked for. */
  private brakeReturnDelay = 0;
  /** Look-ahead: its bars (0 while off), its length in frames, fixed at switch-on, and when the deck falls back to it (-1: not set). */
  private lookAheadBars: 0 | LookAheadBars = 0;
  private lookAheadFrames = 0;
  private fallbackAt = -1;
  private readonly h0 = new Float64Array(4);
  private readonly h1 = new Float64Array(4);
  /** The sample the last call to `read` produced. */
  private readL = 0;
  private readR = 0;

  constructor(o: { sampleRate: number; tapeSeconds?: number }) {
    this.sampleRate = o.sampleRate;
    this.tape = new Tape({ seconds: o.tapeSeconds ?? TAPE_SECONDS, sampleRate: o.sampleRate });
    this.seam = Math.max(1, Math.round(SEAM_SECONDS * o.sampleRate));
    this.switchFrames = Math.max(1, Math.round(SWITCH_SECONDS * o.sampleRate));
    this.maxLoopFrames = Math.ceil(MAX_LOOP_SECONDS * o.sampleRate);
    const capacity = this.maxLoopFrames + this.seam;
    this.copies = [new LoopCopy(capacity), new LoopCopy(capacity), new LoopCopy(capacity)];
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setLoopEnd(end: LoopEnd): void {
    this.loopEnd = end;
  }

  loopToggle(): void {
    // A second press takes back a loop still waiting to start.
    if (this.pending === LOOP_ACTION) {
      this.pending = NO_ACTION;
      return;
    }
    if (this.mode === 'loop') {
      if (!this.exiting) {
        this.markExit();
      } else if (!this.carryOn || this.cur.position < this.cur.copy!.end - this.seam) {
        // A second press before the loop's end is under way keeps the loop.
        this.exiting = false;
        this.lateExit = false;
        if (this.carryOn) { this.carryOn = false; this.cur.copy!.seamOn = true; }
      }
      return;
    }
    if (this.mode === 'brake' || this.mode === 'stopped') return;
    this.request(LOOP_ACTION, this.loopBeats);
  }

  halve(): void {
    if (this.mode !== 'loop') {
      this.loopBeats = Math.max(SHORTEST_LOOP, this.loopBeats / 2);
      return;
    }
    if (this.loopBeats > SHORTEST_LOOP) this.pendingResize = -1;
  }

  double(): void {
    if (this.mode !== 'loop') {
      this.loopBeats = Math.min(LONGEST_LOOP, this.loopBeats * 2);
      return;
    }
    if (this.loopBeats < LONGEST_LOOP) this.pendingResize = 1;
  }

  rollDown(beats: number): void {
    if (this.mode === 'brake' || this.mode === 'stopped') return;
    this.request(ROLL_ACTION, beats);
  }

  rollUp(beats: number): void {
    if (this.pending === ROLL_ACTION && this.pendingBeats === beats) {
      this.pending = NO_ACTION;
      return;
    }
    if (this.mode === 'roll' && this.rollBeats === beats && !this.exiting) this.markExit();
  }

  /**
   * The loop or roll ends with the cycle under way. Asked for past that cycle's exit point (in its last
   * `switchFrames`), it leaves at the cycle's end all the same, crossfading over the frames that remain.
   */
  private markExit(): void {
    this.exiting = true;
    // A head at the end is about to start the next cycle: not late.
    const cur = this.cur;
    this.lateExit = cur.kind === LOOP_HEAD && cur.position > cur.copy!.end - this.switchFrames && cur.position < cur.copy!.end;
  }

  /**
   * For when the keypad stops being armed: lets go of a held roll as its key's release would, and brings a
   * braked or stopped deck back as `releaseBrake` does, since nothing could bring it back from the keys.
   * A loop plays on.
   */
  releaseAll(): void {
    if (this.pending === ROLL_ACTION) this.pending = NO_ACTION;
    if (this.mode === 'roll' && this.rollBeats !== null) this.rollUp(this.rollBeats);
    this.releaseBrake();
  }

  /**
   * Brings a braked or stopped deck back to live as a second press of the brake does (Reset all, and the
   * keypad going unarmed); a brake still waiting to start does not start. Anything else is left alone.
   */
  releaseBrake(): void {
    if (this.pending === BRAKE_ACTION) this.pending = NO_ACTION;
    if (this.mode === 'brake' || this.mode === 'stopped') this.comeBack();
  }

  /** Switches look-ahead off too, so a loop under way leaves for live and a fall-back still waiting never happens. */
  catchUp(): void {
    this.setLookAhead(null);
    if (this.mode === 'delayed') this.request(CATCH_UP_ACTION, 0);
  }

  /**
   * Look-ahead on (`bars`) or off (null). Switched on, the deck falls back on the next beat of what is heard
   * (at once without a confident tempo) to the tape `bars` bars behind live, once the tape holds that much,
   * unless it is that far behind already; every return that would go to live goes there instead. The length
   * is fixed now: a later grid, or a new length while on, waits for the next switch-on. Switched off, nothing
   * moves: the quiet-stretch catch-up takes the deck back to live in the next gap.
   */
  setLookAhead(bars: LookAheadBars | null): void {
    if (bars === null) {
      this.lookAheadBars = 0;
      this.lookAheadFrames = 0;
      this.fallbackAt = -1;
      // A brake waiting to come back to the look-ahead point comes back to live instead, on a beat of live.
      if (this.returnAt >= 0 && this.brakeReturnDelay > 0) {
        this.returnAt = -1;
        this.comeBack();
      }
      return;
    }
    if (this.lookAheadBars !== 0) return;
    this.lookAheadBars = bars;
    this.lookAheadFrames = Math.round(beatFrames(this.grid, BEATS_PER_BAR * bars, this.sampleRate));
    // A brake waiting to come back to live comes back to the look-ahead point instead, on a beat of what is heard.
    if (this.returnAt >= 0 && this.brakeReturnDelay === 0) {
      this.returnAt = -1;
      this.comeBack();
    }
  }

  toggleLookAhead(bars: LookAheadBars): void {
    this.setLookAhead(this.lookAheadBars !== 0 ? null : bars);
  }

  /**
   * The look-ahead in force and what is heard: on the tape, the frame playing; in a loop that would carry on if
   * it ended in this cycle, the loop's end (held still); in any other loop, a roll or the brake, the point the deck
   * will return to.
   */
  lookAhead(): DeckLookAhead {
    const cur = this.cur;
    let heardFrame: number, heardMoves = true;
    if (cur.kind === TAPE_HEAD) {
      heardFrame = this.now - cur.delay;
    } else if (cur.kind === LOOP_HEAD && this.carriesOn(cur.copy!, this.now - cur.position)) {
      heardFrame = cur.copy!.end;
      heardMoves = false;
    } else {
      heardFrame = this.now - this.returnDelay(this.now);
    }
    return { bars: this.lookAheadBars, frames: this.lookAheadFrames, heardFrame, heardMoves };
  }

  /**
   * How far behind live what is heard now is, in frames, for effects that keep to the beats of what is heard
   * (the gate): on the tape, its delay; in a loop that will carry on, how far behind its play position is
   * (whole beats from the grid, as its stretch is cut there); in any other loop, a roll or the brake, the point
   * it will return to, so that the gate keeps to the grid it comes back to (a ⅛-beat loop is half a gate step).
   */
  heardOffset(): number {
    const cur = this.cur;
    if (cur.kind === TAPE_HEAD) return cur.delay;
    if (cur.kind === LOOP_HEAD) {
      return this.mode === 'loop' && this.loopEnd === 'continue' && cur.copy!.source === null ? this.now - cur.position : this.returnDelay(this.now);
    }
    return this.returnAt >= 0 ? this.brakeReturnDelay : this.returnDelay(this.now);
  }

  /** How far behind live a return goes at output frame `t`: the look-ahead length while on and the tape holds it, else live. */
  private returnDelay(t: number): number {
    return this.lookAheadFrames > 0 && this.tape.has(t - this.lookAheadFrames) ? this.lookAheadFrames : 0;
  }

  /**
   * Sets when the deck falls back to the look-ahead point: a head on the tape less than that far behind falls
   * back on the next beat of what it plays at which the tape holds the whole length (at once, or once it
   * does, without a confident tempo). A head off the tape (a loop, a roll, the brake) drops the time; the
   * deck's return goes to the look-ahead point instead.
   */
  private scheduleFallBack(): void {
    const cur = this.cur;
    if (cur.kind !== TAPE_HEAD) {
      this.fallbackAt = -1;
      return;
    }
    if (this.fallbackAt >= 0 || this.fading || cur.delay >= this.lookAheadFrames) return;
    const length = this.lookAheadFrames;
    const grid = this.grid;
    if (grid !== null && grid.confident) {
      const heard = Math.max(this.now - cur.delay, length - cur.delay);
      this.fallbackAt = Math.round(nextPoint(grid, heard, beatFrames(grid, 1, this.sampleRate))) + cur.delay;
    } else {
      this.fallbackAt = Math.max(this.now, length);
    }
  }

  /** Slows the tape to a stop over a beat; pressed again, live comes back on the next beat. */
  brakeToggle(): void {
    // A second press takes back a brake still waiting to start.
    if (this.pending === BRAKE_ACTION) {
      this.pending = NO_ACTION;
      return;
    }
    if (this.mode === 'brake' || this.mode === 'stopped') {
      this.comeBack();
      return;
    }
    this.request(BRAKE_ACTION, 0);
  }

  /**
   * Live (or the look-ahead point) fades back in on the next beat of what will be heard with a confident
   * tempo, else at once (once asked, the time and the point stand). The beat is found on the heard timeline,
   * `returnDelay` behind live, so the return lands on a beat whatever the tempo was at switch-on.
   */
  private comeBack(): void {
    if (this.returnAt >= 0) return;
    const delay = this.returnDelay(this.now);
    this.brakeReturnDelay = delay;
    const confident = this.grid !== null && this.grid.confident;
    this.returnAt = confident ? nextPoint(this.grid!, this.now - delay, beatFrames(this.grid, 1, this.sampleRate)) + delay : this.now;
  }

  state(): LoopDeckState {
    const delay = this.mode === 'delayed' ? this.cur.delay : this.mode === 'loop' || this.mode === 'roll' ? this.loopDelay : 0;
    return { loopBeats: this.loopBeats, mode: this.mode, rollBeats: this.rollBeats, exiting: this.exiting, behindMs: (delay / this.sampleRate) * 1000 };
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    let squares = 0;
    for (let i = 0; i < frames; i++) squares += l[i]! * l[i]! + r[i]! * r[i]!;
    this.tape.write(l, r, frames);
    if (!this.fading && this.pending !== NO_ACTION) this.runPending();
    if (this.lookAheadBars !== 0) this.scheduleFallBack();
    // What the playing loop is cut from first, then the loop, then the one fading out.
    const playing = this.cur.copy;
    if (playing !== null && playing.source !== null) this.fill(playing.source);
    this.fill(playing);
    if (this.fading && this.old.copy !== playing?.source) this.fill(this.old.copy);
    if (this.pendingResize !== 0) this.tryResize();

    const cur = this.cur, old = this.old;
    for (let i = 0; i < frames; i++) {
      const t = this.now + i;
      if (this.fallbackAt >= 0 && t >= this.fallbackAt && !this.fading && cur.kind === TAPE_HEAD) {
        this.toTape(this.lookAheadFrames, this.switchFrames);
        this.fallbackAt = -1;
      }
      if (cur.kind === LOOP_HEAD) this.atLoopEdges(t);
      else if (cur.kind === BRAKE_HEAD && this.returnAt >= 0 && t >= this.returnAt && !this.fading) this.backFromBrake();
      if (this.fading && old.kind === LOOP_HEAD && old.position >= old.copy!.end) {
        if (old.copy!.seamOn) {
          old.position = old.copy!.start;
        } else {
          // A loop fading out in its last cycle carries on from its end, as it would have.
          old.kind = TAPE_HEAD;
          old.delay = t - old.copy!.end;
          old.copy = null;
        }
      }
      this.read(cur, t);
      let yl = this.readL, yr = this.readR;
      if (this.fading) {
        const w = raisedCosine(this.fadePos + 1, this.fadeLen);
        this.read(old, t);
        yl = this.readL + w * (yl - this.readL);
        yr = this.readR + w * (yr - this.readR);
        if (old.kind === LOOP_HEAD) old.position++;
        else if (old.kind === BRAKE_HEAD) this.advanceBrake();
        if (++this.fadePos >= this.fadeLen) { this.fading = false; old.copy = null; old.kind = TAPE_HEAD; }
      }
      if (cur.kind === LOOP_HEAD) cur.position++;
      else if (cur.kind === BRAKE_HEAD) this.advanceBrake();
      l[i] = yl;
      r[i] = yr;
    }
    this.now += frames;

    // A quiet stretch of the live input catches a delayed deck up, landing in the quiet (not while look-ahead is on).
    if (this.mode === 'delayed' && !this.fading && this.lookAheadBars === 0) {
      const quiet = squares / (2 * frames) < 10 ** (GAP_DB / 10);
      this.quietFrames = quiet ? this.quietFrames + frames : 0;
      if (this.quietFrames >= GAP_SECONDS * this.sampleRate) this.toLive(Math.round(GAP_CATCH_UP_SECONDS * this.sampleRate));
    } else {
      this.quietFrames = 0;
    }
  }

  /** Runs an action now, or once the crossfade in progress has ended. */
  private request(action: number, beats: number): void {
    this.pending = action;
    this.pendingBeats = beats;
    if (!this.fading) this.runPending();
  }

  private runPending(): void {
    const action = this.pending;
    // A new stretch waits until what it is cut from can give every frame of it.
    if ((action === LOOP_ACTION || action === ROLL_ACTION) && !this.canCutFrom(this.cutSource())) return;
    this.pending = NO_ACTION;
    if (action === LOOP_ACTION) this.startLoop(this.pendingBeats, false);
    else if (action === ROLL_ACTION) this.startLoop(this.pendingBeats, true);
    else if (action === CATCH_UP_ACTION && this.mode === 'delayed') this.toLive(Math.round(CATCH_UP_SECONDS * this.sampleRate));
    else if (action === BRAKE_ACTION && this.mode !== 'brake' && this.mode !== 'stopped') this.startBrake();
  }

  /**
   * The brake starts where the head is, at full speed, so nothing jumps: on the tape, or in the loop's own
   * copy (wrapping as the loop does, so a loop that has left the tape brakes like any other).
   */
  private startBrake(): void {
    const cur = this.cur;
    if (cur.kind === LOOP_HEAD) {
      this.brakePos = cur.position;
    } else {
      this.brakePos = this.now - cur.delay;
      cur.copy = null;
    }
    cur.kind = BRAKE_HEAD;
    this.brakeFrames = 0;
    this.brakeLength = Math.max(1, Math.round(beatFrames(this.grid, 1, this.sampleRate)));
    this.returnAt = -1;
    this.mode = 'brake';
    this.rollBeats = null;
    this.exiting = false;
    this.lateExit = false;
    this.carryOn = false;
    this.loopDelay = 0;
    this.pendingResize = 0;
  }

  /** Live fades back in (the look-ahead point while look-ahead is on); whatever loop or delay there was is gone. */
  private backFromBrake(): void {
    this.returnAt = -1;
    const delay = this.brakeReturnDelay;
    this.fadeTo(TAPE_HEAD, delay, null, 0, Math.max(1, Math.round(BRAKE_FADE_IN_SECONDS * this.sampleRate)));
    this.mode = delay > 0 ? 'delayed' : 'live';
  }

  private advanceBrake(): void {
    if (this.brakeFrames >= this.brakeLength) return;
    this.brakePos += 1 - this.brakeFrames / this.brakeLength;
    if (++this.brakeFrames >= this.brakeLength && this.mode === 'brake') this.mode = 'stopped';
  }

  /** Where the playing head is now: on the tape, or in the loop's or roll's stretch (whose positions are its source's). */
  private position(): number {
    return this.cur.kind === LOOP_HEAD ? this.cur.position : this.now - this.cur.delay;
  }

  /**
   * What a new loop or roll is cut from. While a loop plays, its cycle: its stretch may have left the tape (I-1).
   * While a roll plays, what that roll was cut from: the tape for a roll from live, so that a second roll key
   * switches to a roll of the music (behaviour 6) and a loop holds what the tape holds; the loop's cycle for a
   * roll cut from a loop. Otherwise the tape.
   */
  private cutSource(): LoopCopy | null {
    if (this.cur.kind !== LOOP_HEAD) return null;
    return this.mode === 'roll' ? this.cur.copy!.source : this.cur.copy;
  }

  /**
   * Whether a stretch can be cut from `from` now. From the tape, always. From a loop's cycle, once it can give
   * every frame: once its own copy holds all of its stretch, or, for a loop cut from the tape, once its end is
   * recorded (until then its cycle would read frames the tape has not written). A loop cut from another loop
   * waits for its own copy, so that a chain is one loop deep at most.
   */
  private canCutFrom(from: LoopCopy | null): boolean {
    if (from === null) return true;
    return this.complete(from) || (from.source === null && from.end <= this.tape.written);
  }

  /** A copy that neither the playing head nor what it is cut from uses (startLoop runs only between crossfades). */
  private freeCopy(): LoopCopy {
    const playing = this.cur.copy;
    const under = playing !== null ? playing.source : null;
    for (let i = 0; i < this.copies.length; i++) {
      const c = this.copies[i]!;
      if (c !== playing && c !== under) return c;
    }
    return this.copies[0];
  }

  /**
   * A loop (or roll) of `beats` from where the head is: it ends at the nearest grid point (or where the
   * key was pressed, without a confident tempo), and the head moves to the place in it that matches
   * where it was, crossfading from what played.
   *
   * A tracked beat is seldom a whole number of frames, so a grid point usually falls between two frames:
   * the loop ends on the frame nearest it. With the length rounded too, every bound of the stretch and
   * every position of the head is a whole frame, as the tape, the loop's own copy and the exit test need.
   */
  private startLoop(beats: number, roll: boolean): void {
    const p = this.position();
    const length = Math.min(this.maxLoopFrames, Math.round(beatFrames(this.grid, beats, this.sampleRate)));
    // Points a beat apart, or a roll's fraction of a beat apart, on the grid itself.
    const spacing = beatFrames(this.grid, Math.min(1, beats), this.sampleRate);
    const end = this.grid !== null && this.grid.confident ? Math.round(nearestPoint(this.grid, p, spacing)) : p;
    const copy = this.freeCopy();
    // Cut from a loop's cycle, the stretch is what that loop plays: its own copy has it even once the tape has
    // dropped it. A playing loop cut from another loop has its own copy of all of it by now (runPending waited),
    // so it no longer reads through that one.
    const from = this.cutSource();
    if (from !== null && from === this.cur.copy) from.source = null;
    copy.source = from;
    copy.start = end - length;
    copy.end = end;
    copy.len = length;
    copy.copiedFrom = copy.start - this.seam;
    copy.copied = copy.copiedFrom;
    copy.seamOn = true;
    if (this.cur.kind === TAPE_HEAD) this.loopDelay = this.cur.delay;
    // The copy is made block by block from the next block on; until then the stretch is read from its source.
    this.fadeTo(LOOP_HEAD, 0, copy, copy.start + mod(p - end, length), this.switchFrames);
    this.mode = roll ? 'roll' : 'loop';
    this.rollBeats = roll ? beats : null;
    this.exiting = false;
    this.lateExit = false;
    this.carryOn = false;
    this.pendingResize = 0;
  }

  /** Crossfades to live over `frames`. */
  private toLive(frames: number): void {
    this.toTape(0, frames);
  }

  /** Crossfades over `frames` to the tape `delay` frames behind live: live at 0, else delayed. */
  private toTape(delay: number, frames: number): void {
    this.fadeTo(TAPE_HEAD, delay, null, 0, frames);
    this.mode = delay === 0 ? 'live' : 'delayed';
    this.rollBeats = null;
    this.exiting = false;
    this.lateExit = false;
    this.carryOn = false;
    this.loopDelay = 0;
    this.quietFrames = 0;
  }

  private fadeTo(kind: number, delay: number, copy: LoopCopy | null, position: number, frames: number): void {
    this.old.set(this.cur);
    this.cur.kind = kind;
    this.cur.delay = delay;
    this.cur.copy = copy;
    this.cur.position = position;
    this.fading = true;
    this.fadePos = 0;
    this.fadeLen = frames;
  }

  /**
   * Whether a loop leaving with the tape `delay` frames behind live would carry on from its end. A loop cut from
   * another loop's cycle has no place on the tape to carry on from, and neither has one too far behind live or
   * whose end the tape no longer holds: those rejoin (live, or the look-ahead point while look-ahead is on). The
   * strip holds still at the loop's end only when this holds (review of pull request #4).
   */
  private carriesOn(copy: LoopCopy, delay: number): boolean {
    const tapeFrom = this.tape.written - this.tape.capacity;
    return this.mode === 'loop' && this.loopEnd === 'continue' && copy.source === null && delay <= MAX_BEHIND_SECONDS * this.sampleRate && copy.end - tapeFrom > 2 * this.switchFrames + 256;
  }

  /** What happens as the loop head comes to its end and its exit point. */
  private atLoopEdges(t: number): void {
    const cur = this.cur;
    const copy = cur.copy!;
    if (cur.position >= copy.end) {
      if (this.carryOn) {
        // Carry on from the loop's end: the tape, as far behind as the loop has made it.
        cur.kind = TAPE_HEAD;
        cur.delay = t - copy.end;
        cur.copy = null;
        this.mode = 'delayed';
        this.exiting = false;
        this.lateExit = false;
        this.carryOn = false;
        this.rollBeats = null;
        return;
      }
      cur.position = copy.start + (cur.position - copy.end);
    }
    if (this.exiting && !this.carryOn) {
      const atExit = cur.position === copy.end - this.switchFrames;
      if (this.fading) {
        // One crossfade at a time: an exit point passed during one is used as soon as it has ended.
        if (atExit) this.lateExit = true;
      } else if (atExit || this.lateExit) {
        // The way out takes the cycle's last `switchFrames`, or what remains of them when late, but never less
        // than a seam: with fewer frames left it runs on a little into the next cycle, which follows on through
        // the seam. A head that a crossfade carried past the cycle's end leaves at once, for the tape where that
        // end carried on.
        const left = copy.end - cur.position;
        const inCycle = left <= this.switchFrames;
        const delay = inCycle ? t + left - copy.end : t - cur.position - copy.len;
        const canCarryOn = this.carriesOn(copy, delay);
        if (canCarryOn && inCycle && left > this.seam) {
          // Before the seam: the stretch's own end runs on into the tape, with no crossfade.
          this.carryOn = true;
          copy.seamOn = false;
        } else {
          this.toTape(canCarryOn ? delay : this.returnDelay(t), inCycle ? Math.max(left, this.seam) : this.switchFrames);
        }
      }
    }
  }

  /** The sample of `head` at output frame `t`, into readL and readR. */
  private read(head: Head, t: number): void {
    if (head.kind === BRAKE_HEAD) {
      this.readBrake(head.copy);
      return;
    }
    if (head.kind === TAPE_HEAD) {
      this.tape.read(t - head.delay, this.oneL, this.oneR, 1);
      this.readL = this.oneL[0]!;
      this.readR = this.oneR[0]!;
      return;
    }
    this.readLoop(head.copy!, head.position, head.copy!.seamOn);
  }

  /** The loop's sample at position `q` of its cycle, with the seam's blend if `seam`, into readL and readR. */
  private readLoop(copy: LoopCopy, q: number, seam: boolean): void {
    this.readCopy(copy, q);
    let yl = this.readL, yr = this.readR;
    const fromSeam = q - (copy.end - this.seam);
    if (seam && fromSeam >= 0) {
      // The cycle's last frames blend into what came just before the loop's start, so its first frame follows on.
      this.readCopy(copy, q - copy.len);
      const w = raisedCosine(fromSeam, this.seam);
      yl += w * (this.readL - yl);
      yr += w * (this.readR - yr);
    }
    this.readL = yl;
    this.readR = yr;
  }

  /** What `copy`'s loop plays at any position, through its cycle, seams and all, into readL and readR. */
  private readThrough(copy: LoopCopy, position: number): void {
    this.readLoop(copy, copy.start + mod(position - copy.start, copy.len), true);
  }

  /** The stretch's frame at `position`: from the loop's own copy once it is there, from its source until then. */
  private readCopy(copy: LoopCopy, position: number): void {
    if (position >= copy.copiedFrom && position < copy.copied) {
      const i = copy.index(position);
      this.readL = copy.l[i]!;
      this.readR = copy.r[i]!;
      return;
    }
    // A source never has a source of its own while it is one, so this goes one loop deep at most.
    if (copy.source !== null) {
      this.readThrough(copy.source, position);
      return;
    }
    this.tape.read(position, this.oneL, this.oneR, 1);
    this.readL = this.oneL[0]!;
    this.readR = this.oneR[0]!;
  }

  /** Whether all of `copy`'s stretch is in its own copy. */
  private complete(copy: LoopCopy): boolean {
    return copy.copiedFrom <= copy.start - this.seam && copy.copied >= copy.end;
  }

  /** The braking head's sample: cubic between four neighbours, from the tape or the loop's copy, faded out over the brake's last tenth. */
  private readBrake(copy: LoopCopy | null): void {
    const done = this.brakeFrames;
    const length = this.brakeLength;
    if (done >= length) { this.readL = 0; this.readR = 0; return; }
    const fadeFrom = length * (1 - BRAKE_FADE_SHARE);
    const level = done < fadeFrom ? 1 : (length - done) / (length - fadeFrom);
    const pos = this.brakePos;
    const i = Math.floor(pos);
    const f = pos - i;
    if (copy) {
      for (let k = 0; k < 4; k++) {
        this.readThrough(copy, i - 1 + k);
        this.h0[k] = this.readL;
        this.h1[k] = this.readR;
      }
      this.readL = level * hermite(this.h0, f);
      this.readR = level * hermite(this.h1, f);
      return;
    }
    const tape = this.tape;
    if (tape.has(i - 1, 4)) {
      this.readL = level * tape.sample(0, pos);
      this.readR = level * tape.sample(1, pos);
    } else {
      // At the newest frame written, as at the start of a brake from live: linear between the two frames around it.
      tape.read(i, this.scratchL, this.scratchR, 2);
      const hasNext = tape.has(i + 1, 1);
      const nl = hasNext ? this.scratchL[1]! : this.scratchL[0]!, nr = hasNext ? this.scratchR[1]! : this.scratchR[0]!;
      this.readL = level * (this.scratchL[0]! + f * (nl - this.scratchL[0]!));
      this.readR = level * (this.scratchR[0]! + f * (nr - this.scratchR[0]!));
    }
  }

  /**
   * Copies some more of the loop's stretch into its own copy, up to a block's share: first what the tape now
   * holds above what is copied, then (after a double) what lies below it.
   */
  private fill(copy: LoopCopy | null): void {
    if (!copy) return;
    if (copy.source !== null) {
      this.fillThrough(copy, copy.source);
      return;
    }
    let budget = COPY_FRAMES_PER_BLOCK;
    const upTo = Math.min(copy.end, this.tape.written, copy.copied + budget);
    if (upTo > copy.copied) {
      this.copyFromTape(copy, copy.copied, copy.copied, upTo - copy.copied);
      budget -= upTo - copy.copied;
      copy.copied = upTo;
    }
    const lowest = copy.start - this.seam;
    if (budget > 0 && copy.copiedFrom > lowest) {
      const from = Math.max(lowest, copy.copiedFrom - budget);
      this.copyFromTape(copy, from, from, copy.copiedFrom - from);
      copy.copiedFrom = from;
    }
  }

  /** As `fill`, for a stretch cut from another loop: what that loop plays, up to a block's share. */
  private fillThrough(copy: LoopCopy, from: LoopCopy): void {
    let budget = COPY_FRAMES_PER_BLOCK;
    const upTo = Math.min(copy.end, copy.copied + budget);
    if (upTo > copy.copied) {
      const reached = this.copyThrough(copy, from, copy.copied, upTo);
      budget -= reached - copy.copied;
      copy.copied = reached;
    }
    const lowest = copy.start - this.seam;
    if (budget > 0 && copy.copiedFrom > lowest) {
      const down = Math.max(lowest, copy.copiedFrom - budget);
      if (this.copyThrough(copy, from, down, copy.copiedFrom) === copy.copiedFrom) copy.copiedFrom = down;
    }
  }

  /**
   * Puts what `from`'s loop plays at the positions `[x, to)` into `copy`, in runs from `from`'s own copy or
   * from the tape (where `from`, cut from the tape, has not copied them yet), and frame by frame across its
   * seam. Stops at the first frame that is in neither yet (only a loop still waiting for its end has such
   * frames), and says where it stopped.
   */
  private copyThrough(copy: LoopCopy, from: LoopCopy, x: number, to: number): number {
    const written = this.tape.written;
    const plainEnd = from.end - this.seam;
    while (x < to) {
      const q = from.start + mod(x - from.start, from.len);
      if (q >= written && !(q >= from.copiedFrom && q < from.copied)) return x;
      if (q >= plainEnd) {
        this.readThrough(from, x);
        const i = copy.index(x);
        copy.l[i] = this.readL;
        copy.r[i] = this.readR;
        x++;
        continue;
      }
      let n = Math.min(to - x, plainEnd - q);
      if (q >= from.copiedFrom && q < from.copied) {
        n = Math.min(n, from.copied - q);
        this.copyFromCopy(from, q, copy, x, n);
      } else {
        n = Math.min(n, (q < from.copiedFrom ? from.copiedFrom : written) - q);
        this.copyFromTape(copy, x, q, n);
      }
      x += n;
    }
    return x;
  }

  /** Copies `n` frames of the tape from position `q` into `copy` at position `x`. */
  private copyFromTape(copy: LoopCopy, x: number, q: number, n: number): void {
    const capacity = copy.capacity;
    for (let done = 0; done < n; done += COPY_CHUNK) {
      const m = Math.min(COPY_CHUNK, n - done);
      this.tape.read(q + done, this.scratchL, this.scratchR, m);
      let k = copy.index(x + done);
      for (let i = 0; i < m; i++) {
        copy.l[k] = this.scratchL[i]!;
        copy.r[k] = this.scratchR[i]!;
        if (++k === capacity) k = 0;
      }
    }
  }

  /** Copies `n` frames of `src`'s copy from position `q` into `dst` at position `x` (all the copies are the same size). */
  private copyFromCopy(src: LoopCopy, q: number, dst: LoopCopy, x: number, n: number): void {
    const capacity = src.capacity;
    let i = src.index(q), k = dst.index(x);
    for (let j = 0; j < n; j++) {
      dst.l[k] = src.l[i]!;
      dst.r[k] = src.r[i]!;
      if (++i === capacity) i = 0;
      if (++k === capacity) k = 0;
    }
  }

  /** Halves or doubles the running loop once the head is clear of the loop's last frames, so it never jumps. */
  private tryResize(): void {
    const copy = this.cur.copy;
    if (this.mode !== 'loop' || this.cur.kind !== LOOP_HEAD || !copy) {
      this.pendingResize = 0;
      return;
    }
    const q = this.cur.position;
    // Only while the head is clear of the loop's last frames (its seam and its way out), so nothing jumps.
    const margin = this.switchFrames + 128;
    if (this.pendingResize < 0) {
      const half = Math.round(copy.len / 2);
      const firstHalf = q < copy.start + half;
      const end = firstHalf ? copy.start + half : copy.end;
      if (q >= end - margin || q >= copy.end - margin) return;
      if (firstHalf) copy.end = copy.start + half;
      else copy.start = copy.end - half;
      copy.len = half;
      this.loopBeats /= 2;
    } else {
      const longer = 2 * copy.len;
      const start = copy.end - longer;
      // A stretch cut from another loop reaches back through that loop's cycle, which goes back for ever.
      const reachable = copy.source !== null || this.tape.has(Math.max(0, start - this.seam), copy.start - this.seam - Math.max(0, start - this.seam));
      if (longer > this.maxLoopFrames || !reachable) {
        this.pendingResize = 0;
        return;
      }
      if (q >= copy.end - margin) return;
      // What lies below the old start is copied block by block (fill), and read from the tape until then.
      copy.start = start;
      copy.len = longer;
      this.loopBeats *= 2;
    }
    this.pendingResize = 0;
  }
}
