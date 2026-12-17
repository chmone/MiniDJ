import { HOP_NUMBER_SPAN, OnsetDetector } from '../dsp/beat/onset';
import { bpmOf, type BeatGrid } from '../dsp/beatGrid';
import { ElasticReader } from '../dsp/elastic';
import { BandColumns } from '../dsp/bandColumns';
import { isFxAction, MusicFx } from '../dsp/fx/musicFx';
import { LoopDeck } from '../dsp/loopDeck';
import { MusicChannel } from '../dsp/musicChannel';
import { ProgramBus } from '../dsp/mixer';
import { Probe } from '../dsp/probe';
import type { ActionEvent, Feel, Steps } from '../shared/actions';
import { DEFAULT_LOOK_AHEAD_BARS, isLookAheadBars, type LookAheadBars } from '../shared/lookAhead';
import { isRing, RingWriter, type RingHandles } from '../shared/ring';
import { DEFAULT_TAPE, STATE_INTERVAL_FRAMES, type FromCore, type MusicSettings, type TapeSettings, type ToCore } from './protocol';

const LEVEL_FLOOR_DB = -200;
const DETACH_FADE_SECONDS = 0.005;
const NO_MESSAGES: FromCore[] = [];
/** The tempi a grid may have; one outside them is not taken (the deck's own copy holds 8 beats at 70 BPM). */
const GRID_MIN_BPM = 70, GRID_MAX_BPM = 180;

function isTape(v: unknown): v is TapeSettings {
  const t = v as Partial<TapeSettings> | null;
  return !!t && (t.loopEnd === 'rejoin' || t.loopEnd === 'continue') && typeof t.holdLatch === 'boolean';
}

function toDb(peak: number): number {
  return peak <= 0 ? LEVEL_FLOOR_DB : Math.max(LEVEL_FLOOR_DB, 20 * Math.log10(peak));
}

/**
 * Everything the audio thread does: input, the onset detector, the tape (loops, rolls, brake), the music
 * channel, the effects, the output limiter, the record tap, the stream tap and the level probe.
 */
export class EngineCore {
  private readonly sampleRate: number;
  private readonly onsets: OnsetDetector;
  private readonly deck: LoopDeck;
  private readonly channel: MusicChannel;
  private readonly fx: MusicFx;
  private readonly bus: ProgramBus;
  private readonly probe = new Probe();
  private readonly fadeFrames: number;
  /** The live input in three bands, measured before the deck: the strip's picture of the coming bars. */
  private readonly columns: BandColumns;
  /** The length the look_ahead key and a switch-on use, from the tape settings. */
  private lookAheadBars: LookAheadBars = DEFAULT_LOOK_AHEAD_BARS;

  private reader: ElasticReader | null = null;
  /** Set while the old input fades out: the ring to attach afterwards, or null for none. */
  private pending: { ring: RingHandles; inputRate: number } | null = null;
  private fading = false;
  private fadePos = 0;

  private grid: BeatGrid | null = null;
  /** Where each hop's onset strength goes, for the beat worker; none until the host gives a ring. */
  private onsetWriter: RingWriter | null = null;
  private readonly onsetL = new Float32Array(1);
  private readonly onsetR = new Float32Array(1);
  /** Made once, so that no closure is made per block. */
  private readonly emitOnset: (hop: number, strength: number) => void;

  /** Where the record tap writes what goes out; none until the host gives a ring. */
  private recordWriter: RingWriter | null = null;
  /** The frames the record ring had no room for since it was attached. */
  private recordDropped = 0;

  // Streaming: the stream's copy of what goes to the speakers, while a ring is attached. The writer is made
  // when the ring is attached; frames that do not fit are counted, never waited for.
  private tapWriter: RingWriter | null = null;
  private tapDropped = 0;

  private totalFrames = 0;
  private sinceState = 0;
  private sumSquares = 0;
  private levelFrames = 0;
  /** The last block's peaks after the effects, before the limiter: what the level meter shows. */
  private peakL = 0;
  private peakR = 0;
  private outbox: FromCore[] = [];

  constructor(o: { sampleRate: number; feel: Feel; music?: MusicSettings | null; tape?: TapeSettings | null; steps?: Steps }) {
    this.sampleRate = o.sampleRate;
    this.onsets = new OnsetDetector(o.sampleRate);
    this.deck = new LoopDeck({ sampleRate: o.sampleRate });
    this.channel = new MusicChannel(o.sampleRate, o.feel, o.music, o.steps);
    this.fx = new MusicFx(o.sampleRate);
    this.bus = new ProgramBus(o.sampleRate);
    this.columns = new BandColumns(o.sampleRate);
    this.fadeFrames = Math.max(1, Math.round(DETACH_FADE_SECONDS * o.sampleRate));
    const tape = isTape(o.tape) ? o.tape : DEFAULT_TAPE;
    this.deck.setLoopEnd(tape.loopEnd);
    this.fx.setLatch(tape.holdLatch);
    if (isLookAheadBars(tape.lookAheadBars)) this.lookAheadBars = tape.lookAheadBars;
    this.emitOnset = (hop, strength) => {
      const w = this.onsetWriter;
      if (!w) return;
      this.onsetL[0] = strength;
      this.onsetR[0] = hop % HOP_NUMBER_SPAN;
      w.write(this.onsetL, this.onsetR, 1);
    };
  }

  handle(msg: ToCore): void {
    try {
      this.dispatch(msg);
    } catch {
      // A bad message must never take the audio thread down.
    }
  }

  private dispatch(msg: ToCore): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'action': if (msg.ev) this.action(msg.ev); return;
      case 'feel': if (msg.feel) this.channel.setFeel(msg.feel); return;
      case 'releaseAll':
        // The keypad stopped being armed: whatever a key holds is let go, latched effects too, and a brake comes back.
        this.channel.releaseAll();
        this.deck.releaseAll();
        this.fx.releaseAll();
        return;
      case 'input': return this.setInput(msg.ring, msg.inputRate);
      case 'probe': {
        const { id, freqs, frames } = msg;
        if (!Number.isFinite(id) || !Array.isArray(freqs) || !freqs.every(Number.isFinite)) return;
        if (!Number.isFinite(frames) || frames < 1) return;
        this.probe.start(id, freqs, Math.floor(frames), this.sampleRate);
        return;
      }
      case 'grid': return this.setGrid(msg.grid);
      case 'onsets': if (isRing(msg.ring)) this.onsetWriter = new RingWriter(msg.ring); return;
      case 'tape':
        if (!isTape(msg)) return;
        if (msg.lookAheadBars !== undefined && !isLookAheadBars(msg.lookAheadBars)) return;
        this.deck.setLoopEnd(msg.loopEnd);
        this.fx.setLatch(msg.holdLatch);
        if (msg.lookAheadBars !== undefined) this.lookAheadBars = msg.lookAheadBars;
        return;
      case 'lookAhead': this.deck.setLookAhead(msg.on === true ? this.lookAheadBars : null); return;
      case 'steps': if (msg.steps) this.channel.setSteps(msg.steps); return;
      case 'record': return this.setRecord(msg.ring);
      case 'tap': return this.setTap(msg.name, msg.ring);
    }
  }

  /** A ring starts the record tap afresh, its count of lost frames at 0; null stops it; anything else changes nothing. */
  private setRecord(ring: unknown): void {
    if (ring === null) {
      this.recordWriter = null;
      this.recordDropped = 0;
      return;
    }
    if (!isRing(ring)) return;
    this.recordWriter = new RingWriter(ring);
    this.recordDropped = 0;
  }

  /** Streaming: attaches the stream's ring (a new count of dropped frames), or detaches it (null). Anything else is ignored. */
  private setTap(name: unknown, ring: RingHandles | null): void {
    if (name !== 'stream') return;
    if (ring === null) {
      this.tapWriter = null;
      return;
    }
    if (!isRing(ring)) return;
    this.tapWriter = new RingWriter(ring);
    this.tapDropped = 0;
  }

  /** Loops, rolls, the brake and catch-up go to the deck; the effects to the effects module; the rest to the music channel. */
  private action(ev: ActionEvent): void {
    const down = ev.phase === 'down';
    switch (ev.id) {
      case 'loop_toggle': if (down) this.deck.loopToggle(); return;
      case 'loop_halve': if (down) this.deck.halve(); return;
      case 'loop_double': if (down) this.deck.double(); return;
      case 'brake': if (down) this.deck.brakeToggle(); return;
      case 'catch_up': if (down) this.deck.catchUp(); return;
      case 'look_ahead': if (down) this.deck.toggleLookAhead(this.lookAheadBars); return;
      case 'roll_1': return this.roll(1, down);
      case 'roll_1_2': return this.roll(0.5, down);
      case 'roll_1_4': return this.roll(0.25, down);
      case 'reset_all':
        this.channel.handle(ev);
        if (down) { this.fx.unlatch(); this.deck.releaseBrake(); }
        return;
    }
    if (isFxAction(ev.id)) {
      // The effects count in the core's frames: this action lands on the first frame of the next block. The
      // gate's steps count from the frame of the music heard then, so they keep to its beats while it plays late.
      this.fx.handle(ev.id, down ? 'down' : 'up', this.totalFrames, this.totalFrames - this.deck.heardOffset());
      return;
    }
    this.channel.handle(ev);
  }

  private roll(beats: number, down: boolean): void {
    if (down) this.deck.rollDown(beats);
    else this.deck.rollUp(beats);
  }

  /** A grid is taken only when it is none, or a finite one within 70 to 180 BPM: anything else would turn loops into NaN. */
  private setGrid(grid: unknown): void {
    if (grid !== null) {
      const g = grid as Partial<BeatGrid>;
      if (typeof g !== 'object' || typeof g.confident !== 'boolean' || typeof g.periodFrames !== 'number' || typeof g.anchorFrame !== 'number') return;
      if (!Number.isFinite(g.anchorFrame)) return;
      const shortest = (60 * this.sampleRate) / GRID_MAX_BPM, longest = (60 * this.sampleRate) / GRID_MIN_BPM;
      if (!(g.periodFrames >= shortest && g.periodFrames <= longest)) return;
    }
    const taken = grid === null ? null : { ...(grid as BeatGrid) };
    this.grid = taken;
    this.deck.setGrid(taken);
    this.fx.setGrid(taken);
  }

  private setInput(ring: RingHandles | null, inputRate: number): void {
    let next: { ring: RingHandles; inputRate: number } | null = null;
    if (ring !== null) {
      if (!isRing(ring) || !(inputRate > 0) || !Number.isFinite(inputRate)) return;
      next = { ring, inputRate };
    }
    if (this.reader === null) {
      this.attach(next);
      return;
    }
    this.pending = next;
    if (!this.fading) {
      this.fading = true;
      this.fadePos = 0;
    }
  }

  private attach(next: { ring: RingHandles; inputRate: number } | null): void {
    this.reader = next ? new ElasticReader({ ring: next.ring, inputRate: next.inputRate, outputRate: this.sampleRate }) : null;
  }

  process(outL: Float32Array, outR: Float32Array): void {
    const frames = Math.min(outL.length, outR.length);
    if (frames === 0) return;

    if (this.reader) {
      this.reader.read(outL, outR, frames);
    } else {
      outL.fill(0, 0, frames);
      outR.fill(0, 0, frames);
    }

    let sq = 0;
    for (let i = 0; i < frames; i++) sq += outL[i]! * outL[i]! + outR[i]! * outR[i]!;
    this.sumSquares += sq;
    this.levelFrames += frames;

    if (this.fading) this.applyDetachFade(outL, outR, frames);

    // The live input: its onsets for the beat worker, its band columns for the strip, then the tape, which plays live or what it holds.
    this.onsets.process(outL, outR, frames, this.emitOnset);
    this.columns.process(outL, outR, frames);
    this.deck.process(outL, outR, frames);
    this.channel.process(outL, outR, frames);
    this.fx.process(outL, outR, frames);

    let peakL = 0, peakR = 0;
    for (let i = 0; i < frames; i++) {
      const aL = Math.abs(outL[i]!), aR = Math.abs(outR[i]!);
      if (aL > peakL) peakL = aL;
      if (aR > peakR) peakR = aR;
    }
    this.peakL = peakL;
    this.peakR = peakR;

    this.bus.process(outL, outR, frames);

    // The record tap: exactly what goes out, after the limiter. It never waits: what the ring has no room for is counted.
    const rec = this.recordWriter;
    if (rec !== null) this.recordDropped += frames - rec.write(outL, outR, frames);

    // Streaming: what goes to the speakers, after the limiter, copied for the stream; never waits.
    const tap = this.tapWriter;
    if (tap !== null) {
      const n = tap.write(outL, outR, frames);
      if (n < frames) this.tapDropped += frames - n;
    }

    const result = this.probe.feed(outL, outR, frames);
    if (result) this.outbox.push({ t: 'probe', result });

    this.totalFrames += frames;
    this.sinceState += frames;
    if (this.sinceState >= STATE_INTERVAL_FRAMES) {
      this.sinceState %= STATE_INTERVAL_FRAMES;
      this.outbox.push(this.makeState());
    }
  }

  /** Raised-cosine fade of the input to zero; once it ends the old reader is dropped. */
  private applyDetachFade(l: Float32Array, r: Float32Array, frames: number): void {
    const n = this.fadeFrames;
    for (let i = 0; i < frames; i++) {
      const g = this.fadePos >= n ? 0 : 0.5 * (1 + Math.cos((Math.PI * this.fadePos) / n));
      l[i]! *= g;
      r[i]! *= g;
      if (this.fadePos < n) this.fadePos++;
    }
    if (this.fadePos >= n) {
      this.fading = false;
      const next = this.pending;
      this.pending = null;
      this.reader = null;
      try {
        this.attach(next);
      } catch {
        this.reader = null;
      }
    }
  }

  private makeState(): FromCore {
    const attached = this.reader !== null;
    const stats = this.reader?.stats();
    const levelDb = attached && this.levelFrames > 0 && this.sumSquares > 0
      ? Math.max(LEVEL_FLOOR_DB, 10 * Math.log10(this.sumSquares / (2 * this.levelFrames)))
      : LEVEL_FLOOR_DB;
    this.sumSquares = 0;
    this.levelFrames = 0;
    const music = this.channel.state();
    // The meter shows what the effects make of the sound, a tail through a mute included.
    music.peakDb = [toDb(this.peakL), toDb(this.peakR)];
    const g = this.grid;
    return {
      t: 'state',
      frames: this.totalFrames,
      music,
      input: {
        attached,
        running: stats?.running ?? false,
        fillMs: stats ? stats.fillSeconds * 1000 : 0,
        underruns: stats?.underruns ?? 0,
        levelDb,
      },
      tempo: g !== null && g.confident ? Math.round(bpmOf(g, this.sampleRate) * 10) / 10 : null,
      tape: this.deck.state(),
      fx: this.fx.state(),
      recordDropped: this.recordDropped,
      tapDropped: this.tapDropped,
      lookAhead: { ...this.deck.lookAhead(), grid: g, sampleRate: this.sampleRate },
      columns: this.columns.take(),
    };
  }

  drain(): FromCore[] {
    if (this.outbox.length === 0) return NO_MESSAGES;
    const out = this.outbox;
    this.outbox = [];
    return out;
  }
}
