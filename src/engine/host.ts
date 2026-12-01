import workletUrl from './worklet.ts?worker&url';
import InputWorker from './input.worker.ts?worker';
import BeatWorker from './beat.worker.ts?worker';
import StreamWorker from './stream.worker.ts?worker';
import type { EngineBridge, EngineCommand } from '../preload/engine';
import type { Feel } from '../shared/actions';
import type { FxState } from '../dsp/fx/musicFx';
import type { LoopDeckState } from '../dsp/loopDeck';
import { createRing, type RingHandles } from '../shared/ring';
import type { EngineState, MusicState } from '../shared/state';
import type { StreamKbps } from '../shared/stream';
import { InputCapture } from './input';
import type { BeatReport, BeatStart } from './beat.worker';
import { DEFAULT_TAPE, ENGINE_SAMPLE_RATE, type CoreInputState, musicSettingsOf, type FromCore, type MusicSettings, type TapeSettings, type ToCore } from './protocol';
import type { StreamWorkerMessage, StreamWorkerStart } from './stream.worker';

/** States go to the main process at most this often… */
const STATE_MIN_INTERVAL_MS = 33;
/** …and at least this often, so a living engine can be told from a dead one. */
const HEARTBEAT_MS = 1000;
/** Audio counts as flowing while the core has reported within this time. */
const FLOWING_WINDOW_MS = 500;
/** Wait before replacing a failed worklet node, so a core that keeps failing cannot spin. */
const REBUILD_DELAY_MS = 250;
/** Each worklet node's onset ring: about 22 s of hops, far more than the beat worker leaves unread. */
const ONSET_RING_HOPS = 4096;
/** Streaming: the tap ring holds 2 s of the program bus. */
const STREAM_RING_FRAMES = 2 * ENGINE_SAMPLE_RATE;
/** Streaming: a failed encoder is replaced (a new epoch) this long after it went. */
const ENCODER_RESTART_MS = 1000;

/**
 * Runs the engine in this window: an audio context at 48 kHz whose worklet hosts the engine core,
 * fed by the input capture. Forwards actions and commands from the bridge and reports state to it.
 */
export async function startEngine(
  bridge: EngineBridge,
  opts: { inputMatch: string; feel: Feel; music?: MusicSettings | null; tape?: TapeSettings | null; testMode?: boolean; stream?: { kbps: StreamKbps } | null },
): Promise<void> {
  const ctx = new AudioContext({ sampleRate: ENGINE_SAMPLE_RATE, latencyHint: 'playback' });
  await ctx.audioWorklet.addModule(workletUrl);

  let feel = opts.feel;
  // Where the music channel is now (or, before the core's first report, where it was told to start).
  let music: MusicSettings | null = opts.music ?? null;
  // What a loop's end does and whether hold effects latch: each new node starts with the latest.
  let tape: TapeSettings = opts.tape ?? DEFAULT_TAPE;
  // The beat worker follows the onsets of the current node only: each node has its own ring and number.
  const beats = new BeatWorker();
  let epoch = 0;
  let node: AudioWorkletNode | null = null;
  let seq = 0;
  let core: { music: MusicState; input: CoreInputState; tempo: number | null; tape: LoopDeckState; fx: FxState } | null = null;
  let coreAt = -Infinity;
  let sentAt = -Infinity;
  let sendTimer: ReturnType<typeof setTimeout> | null = null;

  const toCore = (msg: ToCore) => node?.port.postMessage(msg);

  const send = () => {
    if (!core) return; // nothing to report before the core's first state
    const now = performance.now();
    sentAt = now;
    const state: EngineState = {
      seq: ++seq,
      audioFlowing: ctx.state === 'running' && now - coreAt < FLOWING_WINDOW_MS,
      input: { status: capture.status(now), label: capture.label, fillMs: core.input.fillMs, underruns: core.input.underruns },
      music: core.music,
      tempo: core.tempo,
      tape: core.tape,
      fx: core.fx,
    };
    bridge.sendState(state);
  };
  const requestSend = () => {
    if (sendTimer !== null) return;
    const wait = sentAt + STATE_MIN_INTERVAL_MS - performance.now();
    if (wait <= 0) send();
    else sendTimer = setTimeout(() => { sendTimer = null; send(); }, wait);
  };

  const capture = new InputCapture({ match: opts.inputMatch, createWorker: () => new InputWorker(), toCore, onChange: requestSend });

  const build = () => {
    const n = new AudioWorkletNode(ctx, 'minidj-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { feel, music, tape } });
    n.port.onmessage = (e: MessageEvent<FromCore>) => {
      if (n !== node) return;
      const msg = e.data;
      if (msg.t === 'probe') {
        bridge.sendProbe(msg.result);
      } else if (msg.t === 'state') {
        const now = performance.now();
        tapDropped = msg.tapDropped ?? 0;
        core = { music: msg.music, input: msg.input, tempo: msg.tempo, tape: msg.tape, fx: msg.fx };
        music = musicSettingsOf(msg.music);
        coreAt = now;
        capture.update(msg.input, now);
        requestSend();
      }
    };
    n.onprocessorerror = (e) => {
      if (n !== node) return;
      console.error('engine: the audio processor failed; starting a fresh one', (e as Partial<ErrorEvent>).message ?? '');
      node = null;
      coreAt = -Infinity; // audio is not flowing until the new core reports
      n.port.onmessage = null;
      n.disconnect();
      requestSend();
      setTimeout(build, REBUILD_DELAY_MS);
    };
    n.connect(ctx.destination);
    node = n;
    // A new node counts its frames from 0: it gets a ring of its own and no grid until the worker has one from it.
    epoch++;
    const onsets = createRing(ONSET_RING_HOPS);
    toCore({ t: 'onsets', ring: onsets });
    beats.postMessage({ ring: onsets, epoch } satisfies BeatStart);
    const input = capture.attachment();
    if (input) {
      toCore({ t: 'input', ...input });
      capture.reattached();
    }
    // Streaming: a new core gets the stream's ring again.
    if (stream) toCore({ t: 'tap', name: 'stream', ring: stream.ring });
  };

  // ---- Streaming: the tap ring and its encoder worker, while Go Live asks for them (one worker at a time). ----
  // Every step is guarded: a stream fault never stops the engine's other commands, and never reaches the audio.
  let stream: { kbps: StreamKbps; ring: RingHandles; worker: Worker | null; epoch: number; restart: ReturnType<typeof setTimeout> | null; told: boolean } | null = null;
  let tapDropped = 0;
  /** A random epoch from 1 to 2^31 − 1, other than the last one (R-p9). */
  const newEpoch = (last: number): number => {
    const b = new Uint32Array(1);
    let e = last;
    while (e === last || e < 1) {
      crypto.getRandomValues(b);
      e = b[0]! & 0x7fffffff;
    }
    return e;
  };
  const endWorker = () => {
    const s = stream;
    if (!s) return;
    if (s.restart !== null) clearTimeout(s.restart);
    s.restart = null;
    if (s.worker) {
      s.worker.onmessage = null;
      s.worker.onerror = null;
      s.worker.terminate();
      s.worker = null;
    }
  };
  const startWorker = () => {
    const s = stream;
    if (!s) return;
    s.epoch = newEpoch(s.epoch);
    const w = new StreamWorker();
    s.worker = w;
    const failed = (why: string) => {
      if (stream !== s || s.worker !== w) return;
      w.onmessage = null;
      w.onerror = null;
      w.terminate();
      s.worker = null;
      // Said once per stream command (R-p23); the main process tells the log once per Go Live.
      if (!s.told) {
        s.told = true;
        console.error(`engine: the stream encoder failed (${why}); starting a new one in ${ENCODER_RESTART_MS / 1000} s`);
      }
      s.restart = setTimeout(() => {
        s.restart = null;
        if (stream === s) startWorker();
      }, ENCODER_RESTART_MS);
    };
    w.onmessage = (e: MessageEvent<StreamWorkerMessage>) => {
      const m = e.data;
      if (m.t === 'segment') bridge.sendSegment({ epoch: m.epoch, index: m.index, kbps: m.kbps, gap: m.gap, bytes: m.bytes, tapDropped });
      else failed(m.message);
    };
    w.onerror = (e) => {
      e.preventDefault();
      failed(e.message || 'an error');
    };
    const start: StreamWorkerStart = { ring: s.ring, kbps: s.kbps, epoch: s.epoch };
    w.postMessage(start);
  };
  /** Streams at `kbps` (a new encoder, and a new epoch, when it changes), or stops (null). */
  const setStream = (kbps: StreamKbps | null) => {
    if (kbps === null) {
      if (!stream) return;
      endWorker();
      stream = null;
      toCore({ t: 'tap', name: 'stream', ring: null });
      return;
    }
    if (stream?.kbps === kbps) return;
    if (stream) {
      endWorker();
      stream.kbps = kbps;
      stream.told = false;
      startWorker();
      return;
    }
    const ring = createRing(STREAM_RING_FRAMES);
    stream = { kbps, ring, worker: null, epoch: 0, restart: null, told: false };
    toCore({ t: 'tap', name: 'stream', ring });
    startWorker();
  };
  const streamCommand = (kbps: StreamKbps | null) => {
    try {
      setStream(kbps);
    } catch (e) {
      console.error('engine: the stream could not be changed', e);
    }
  };

  const resume = () => {
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch((e: unknown) => console.warn('engine: could not resume audio', e));
  };
  ctx.onstatechange = () => {
    resume();
    requestSend();
  };

  beats.onmessage = (e: MessageEvent<BeatReport>) => {
    if (e.data && e.data.epoch === epoch) toCore({ t: 'grid', grid: e.data.grid });
  };

  bridge.onAction((ev) => toCore({ t: 'action', ev }));
  bridge.onCommand((c: EngineCommand) => {
    switch (c.cmd) {
      case 'feel': feel = c.feel; toCore({ t: 'feel', feel }); return;
      case 'inputMatch': capture.setMatch(c.match); return;
      case 'releaseAll': toCore({ t: 'releaseAll' }); return;
      case 'probe': toCore({ t: 'probe', id: c.id, freqs: c.freqs, frames: c.frames }); return;
      case 'resume': resume(); return;
      case 'test:dropInput': if (opts.testMode) capture.drop(); return;
      case 'test:restoreInput': if (opts.testMode) capture.restore(); return;
      case 'tape': tape = { loopEnd: c.loopEnd, holdLatch: c.holdLatch }; toCore({ t: 'tape', ...tape }); return;
      case 'stream': streamCommand(c.kbps); return;
    }
  });

  build();
  resume();
  capture.start();
  setInterval(requestSend, HEARTBEAT_MS);
  // Streaming: an engine window made again while Go Live is on goes on streaming (R-s5).
  if (opts.stream) streamCommand(opts.stream.kbps);
}
