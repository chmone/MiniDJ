import { ElasticReader } from '../dsp/elastic';
import { MusicChannel } from '../dsp/musicChannel';
import { ProgramBus } from '../dsp/mixer';
import { Probe } from '../dsp/probe';
import type { Feel } from '../shared/actions';
import { RingWriter, type RingHandles } from '../shared/ring';
import { STATE_INTERVAL_FRAMES, type FromCore, type MusicSettings, type ToCore } from './protocol';

const LEVEL_FLOOR_DB = -200;
const DETACH_FADE_SECONDS = 0.005;
const NO_MESSAGES: FromCore[] = [];

function isRing(v: unknown): v is RingHandles {
  const r = v as RingHandles | null;
  return !!r && r.header instanceof SharedArrayBuffer && r.data instanceof SharedArrayBuffer && Number.isFinite(r.capacity);
}

/** Everything the audio thread does: input, music channel, output limiter and level probe. */
export class EngineCore {
  private readonly sampleRate: number;
  private readonly channel: MusicChannel;
  private readonly bus: ProgramBus;
  private readonly probe = new Probe();
  private readonly fadeFrames: number;

  private reader: ElasticReader | null = null;
  /** Set while the old input fades out: the ring to attach afterwards, or null for none. */
  private pending: { ring: RingHandles; inputRate: number } | null = null;
  private fading = false;
  private fadePos = 0;

  // Streaming: the stream's copy of what goes to the speakers, while a ring is attached. The writer is made
  // when the ring is attached; frames that do not fit are counted, never waited for.
  private tapWriter: RingWriter | null = null;
  private tapDropped = 0;

  private totalFrames = 0;
  private sinceState = 0;
  private sumSquares = 0;
  private levelFrames = 0;
  private outbox: FromCore[] = [];

  constructor(o: { sampleRate: number; feel: Feel; music?: MusicSettings | null }) {
    this.sampleRate = o.sampleRate;
    this.channel = new MusicChannel(o.sampleRate, o.feel, o.music);
    this.bus = new ProgramBus(o.sampleRate);
    this.fadeFrames = Math.max(1, Math.round(DETACH_FADE_SECONDS * o.sampleRate));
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
      case 'action': if (msg.ev) this.channel.handle(msg.ev); return;
      case 'feel': if (msg.feel) this.channel.setFeel(msg.feel); return;
      case 'releaseAll': this.channel.releaseAll(); return;
      case 'input': return this.setInput(msg.ring, msg.inputRate);
      case 'probe': {
        const { id, freqs, frames } = msg;
        if (!Number.isFinite(id) || !Array.isArray(freqs) || !freqs.every(Number.isFinite)) return;
        if (!Number.isFinite(frames) || frames < 1) return;
        this.probe.start(id, freqs, Math.floor(frames), this.sampleRate);
        return;
      }
      case 'tap': return this.setTap(msg.name, msg.ring);
    }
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

    this.channel.process(outL, outR, frames);
    this.bus.process(outL, outR, frames);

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
    return {
      t: 'state',
      frames: this.totalFrames,
      music: this.channel.state(),
      input: {
        attached,
        running: stats?.running ?? false,
        fillMs: stats ? stats.fillSeconds * 1000 : 0,
        underruns: stats?.underruns ?? 0,
        levelDb,
      },
      tapDropped: this.tapDropped,
    };
  }

  drain(): FromCore[] {
    if (this.outbox.length === 0) return NO_MESSAGES;
    const out = this.outbox;
    this.outbox = [];
    return out;
  }
}
