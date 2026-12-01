import { beatFrames, nearestPoint, nextPoint, type BeatGrid } from './beatGrid';
import { raisedCosine } from './crossfade';
import { Tape } from './tape';

export type LoopEnd = 'rejoin' | 'continue';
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
 * A loop's own copy of its stretch of the tape, `[start - seam, end)`, kept by absolute position modulo its
 * capacity, so that a loop plays on after its stretch has left the tape. Filled from the tape as the
 * stretch is recorded.
 */
class LoopCopy {
  readonly l: Float32Array;
  readonly r: Float32Array;
  start = 0;
  end = 0;
  len = 0;
  /** The positions `[copiedFrom, copied)` are in the copy; any other is read from the tape. */
  copiedFrom = 0;
  copied = 0;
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
  private readonly copies: [LoopCopy, LoopCopy];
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
    this.copies = [new LoopCopy(capacity), new LoopCopy(capacity)];
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setLoopEnd(end: LoopEnd): void {
    this.loopEnd = end;
  }

  loopToggle(): void {
    if (this.mode === 'loop') {
      if (!this.exiting) {
        this.exiting = true;
      } else if (!this.carryOn || this.cur.position < this.cur.copy!.end - this.seam) {
        // A second press before the loop's end is under way keeps the loop.
        this.exiting = false;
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
    if (this.mode === 'roll' && this.rollBeats === beats) this.exiting = true;
  }

  /** Lets go of a held roll as its key's release would. */
  releaseAll(): void {
    if (this.pending === ROLL_ACTION) this.pending = NO_ACTION;
    if (this.mode === 'roll' && this.rollBeats !== null) this.rollUp(this.rollBeats);
  }

  catchUp(): void {
    if (this.mode === 'delayed') this.request(CATCH_UP_ACTION, 0);
  }

  /** Slows the tape to a stop over a beat; pressed again, live comes back on the next beat. */
  brakeToggle(): void {
    if (this.mode === 'brake' || this.mode === 'stopped') {
      if (this.returnAt < 0) {
        const confident = this.grid !== null && this.grid.confident;
        this.returnAt = confident ? nextPoint(this.grid!, this.now, beatFrames(this.grid, 1, this.sampleRate)) : this.now;
      }
      return;
    }
    this.request(BRAKE_ACTION, 0);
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
    this.fill(this.cur.copy);
    if (this.fading) this.fill(this.old.copy);
    if (this.pendingResize !== 0) this.tryResize();

    const cur = this.cur, old = this.old;
    for (let i = 0; i < frames; i++) {
      const t = this.now + i;
      if (cur.kind === LOOP_HEAD) this.atLoopEdges(t);
      else if (cur.kind === BRAKE_HEAD && this.returnAt >= 0 && t >= this.returnAt && !this.fading) this.backFromBrake();
      if (this.fading && old.kind === LOOP_HEAD && old.position >= old.copy!.end) old.position = old.copy!.start;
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

    // A quiet stretch of the live input catches a delayed deck up, landing in the quiet.
    if (this.mode === 'delayed' && !this.fading) {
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
    this.carryOn = false;
    this.loopDelay = 0;
    this.pendingResize = 0;
  }

  /** Live fades back in; whatever loop or delay there was is gone. */
  private backFromBrake(): void {
    this.returnAt = -1;
    this.fadeTo(TAPE_HEAD, 0, null, 0, Math.max(1, Math.round(BRAKE_FADE_IN_SECONDS * this.sampleRate)));
    this.mode = 'live';
  }

  private advanceBrake(): void {
    if (this.brakeFrames >= this.brakeLength) return;
    this.brakePos += 1 - this.brakeFrames / this.brakeLength;
    if (++this.brakeFrames >= this.brakeLength && this.mode === 'brake') this.mode = 'stopped';
  }

  /** Where the playing head is on the tape now. */
  private position(): number {
    return this.cur.kind === LOOP_HEAD ? this.cur.position : this.now - this.cur.delay;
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
    const copy = this.cur.copy === this.copies[0] ? this.copies[1] : this.copies[0];
    copy.start = end - length;
    copy.end = end;
    copy.len = length;
    copy.copiedFrom = copy.start - this.seam;
    copy.copied = copy.copiedFrom;
    copy.seamOn = true;
    if (this.cur.kind === TAPE_HEAD) this.loopDelay = this.cur.delay;
    // The copy is made block by block from the next block on; until then the stretch is read from the tape.
    this.fadeTo(LOOP_HEAD, 0, copy, copy.start + mod(p - end, length), this.switchFrames);
    this.mode = roll ? 'roll' : 'loop';
    this.rollBeats = roll ? beats : null;
    this.exiting = false;
    this.carryOn = false;
    this.pendingResize = 0;
  }

  /** Crossfades to live over `frames`. */
  private toLive(frames: number): void {
    this.fadeTo(TAPE_HEAD, 0, null, 0, frames);
    this.mode = 'live';
    this.rollBeats = null;
    this.exiting = false;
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

  /** What happens as the loop head comes to its exit point and its end. */
  private atLoopEdges(t: number): void {
    const cur = this.cur;
    const copy = cur.copy!;
    if (this.exiting && !this.carryOn && !this.fading && cur.position === copy.end - this.switchFrames) {
      const delay = t + this.switchFrames - copy.end;
      const tapeFrom = this.tape.written - this.tape.capacity;
      const canCarryOn = this.mode === 'loop' && this.loopEnd === 'continue' && delay <= MAX_BEHIND_SECONDS * this.sampleRate && copy.end - tapeFrom > 2 * this.switchFrames + 256;
      if (canCarryOn) {
        this.carryOn = true;
        copy.seamOn = false;
      } else {
        this.toLive(this.switchFrames);
        return;
      }
    }
    if (cur.position >= copy.end) {
      if (this.carryOn) {
        // Carry on from the loop's end: the tape, as far behind as the loop has made it.
        cur.kind = TAPE_HEAD;
        cur.delay = t - copy.end;
        cur.copy = null;
        this.mode = 'delayed';
        this.exiting = false;
        this.carryOn = false;
        this.rollBeats = null;
      } else {
        cur.position = copy.start + (cur.position - copy.end);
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
    this.readLoop(head.copy!, head.position);
  }

  /** The loop's sample at position `q` of its cycle, with the seam's blend, into readL and readR. */
  private readLoop(copy: LoopCopy, q: number): void {
    this.readCopy(copy, q);
    let yl = this.readL, yr = this.readR;
    const fromSeam = q - (copy.end - this.seam);
    if (copy.seamOn && fromSeam >= 0) {
      // The cycle's last frames blend into what came just before the loop's start, so its first frame follows on.
      this.readCopy(copy, q - copy.len);
      const w = raisedCosine(fromSeam, this.seam);
      yl += w * (this.readL - yl);
      yr += w * (this.readR - yr);
    }
    this.readL = yl;
    this.readR = yr;
  }

  /** The stretch's frame at `position`: from the loop's own copy once it is there, from the tape until then. */
  private readCopy(copy: LoopCopy, position: number): void {
    if (position >= copy.copiedFrom && position < copy.copied) {
      const i = copy.index(position);
      this.readL = copy.l[i]!;
      this.readR = copy.r[i]!;
      return;
    }
    this.tape.read(position, this.oneL, this.oneR, 1);
    this.readL = this.oneL[0]!;
    this.readR = this.oneR[0]!;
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
        const q = copy.start + mod(i - 1 + k - copy.start, copy.len);
        this.readLoop(copy, q);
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
    let budget = COPY_FRAMES_PER_BLOCK;
    const upTo = Math.min(copy.end, this.tape.written, copy.copied + budget);
    if (upTo > copy.copied) {
      this.copyFromTape(copy, copy.copied, upTo);
      budget -= upTo - copy.copied;
      copy.copied = upTo;
    }
    const lowest = copy.start - this.seam;
    if (budget > 0 && copy.copiedFrom > lowest) {
      const from = Math.max(lowest, copy.copiedFrom - budget);
      this.copyFromTape(copy, from, copy.copiedFrom);
      copy.copiedFrom = from;
    }
  }

  private copyFromTape(copy: LoopCopy, from: number, to: number): void {
    const capacity = copy.capacity;
    for (let f = from; f < to; f += COPY_CHUNK) {
      const n = Math.min(COPY_CHUNK, to - f);
      this.tape.read(f, this.scratchL, this.scratchR, n);
      let k = copy.index(f);
      for (let i = 0; i < n; i++) {
        copy.l[k] = this.scratchL[i]!;
        copy.r[k] = this.scratchR[i]!;
        if (++k === capacity) k = 0;
      }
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
      if (longer > this.maxLoopFrames || !this.tape.has(Math.max(0, start - this.seam), copy.start - this.seam - Math.max(0, start - this.seam))) {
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
