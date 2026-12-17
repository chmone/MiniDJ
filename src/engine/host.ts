import workletUrl from './worklet.ts?worker&url';
import InputWorker from './input.worker.ts?worker';
import BeatWorker from './beat.worker.ts?worker';
import RecorderWorker from './recorder.worker.ts?worker';
import StreamWorker from './stream.worker.ts?worker';
import type { EngineBridge, EngineCommand } from '../preload/engine';
import { DEFAULT_STEPS, type Feel, type Steps } from '../shared/actions';
import type { FxState } from '../dsp/fx/musicFx';
import type { LoopDeckState } from '../dsp/loopDeck';
import { appendColumns, type ColumnBatch, type LookAheadState } from '../shared/lookAhead';
import { createRing, type RingHandles } from '../shared/ring';
import type { EngineState, MusicState } from '../shared/state';
import type { StreamKbps } from '../shared/stream';
import { InputCapture } from './input';
import type { BeatReport, BeatStart } from './beat.worker';
import type { RecorderChunk, RecorderCommand } from './recorder.worker';
import type { EngineDevices, OutputLists } from './devices';
import { errorName, OutputDevice } from './output';
import { RECORD_RING_SECONDS } from './recordDrain';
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
/** The warning about recorded frames lost comes at most this often, so a busy computer cannot fill the log. */
const RECORD_WARN_MS = 10000;
/** Streaming: the tap ring holds 2 s of the program bus. */
const STREAM_RING_FRAMES = 2 * ENGINE_SAMPLE_RATE;
/** Streaming: a failed encoder is replaced (a new epoch) this long after it went. */
const ENCODER_RESTART_MS = 1000;

// The DOM library has no types yet for choosing an audio context's output device.
interface OutputChoice {
  /** The output device in use: '' for the Windows default. */
  readonly sinkId?: unknown;
  setSinkId?(sinkId: string): Promise<void>;
}

/**
 * Runs the engine in this window: an audio context at 48 kHz whose worklet hosts the engine core,
 * fed by the input capture. Forwards actions and commands from the bridge and reports state to it.
 * Also records into the session it is told (`record`), and plays on the output device chosen by name
 * (`output`), on the Windows default while that device is missing or has stopped working (see
 * src/engine/output.ts); it reports the devices it sees.
 * Streaming: while Go Live asks for it (`stream`), it encodes the program bus in a worker of its own.
 */
export async function startEngine(
  bridge: EngineBridge,
  opts: {
    inputMatch: string; feel: Feel; music?: MusicSettings | null; tape?: TapeSettings | null; steps?: Steps; output?: string | null; record?: number | null; testMode?: boolean;
    stream?: { kbps: StreamKbps } | null;
  },
): Promise<void> {
  const ctx: AudioContext & OutputChoice = new AudioContext({ sampleRate: ENGINE_SAMPLE_RATE, latencyHint: 'playback' });
  await ctx.audioWorklet.addModule(workletUrl);

  let feel = opts.feel;
  // How far a tap and a big move go: each new node starts with the latest.
  let steps: Steps = opts.steps ?? DEFAULT_STEPS;
  // Where the music channel is now (or, before the core's first report, where it was told to start).
  let music: MusicSettings | null = opts.music ?? null;
  // What a loop's end does and whether hold effects latch: each new node starts with the latest.
  let tape: TapeSettings = opts.tape ?? DEFAULT_TAPE;
  // The beat worker follows the onsets of the current node only: each node has its own ring and number.
  const beats = new BeatWorker();
  let epoch = 0;
  // The recording under way: its session, the ring the core writes into and the worker that drains it.
  // A rebuilt node is given the same ring (its counters are shared, so the worker reads on where the
  // failed core stopped). The core's count of lost frames last warned about, and when.
  let recording: { id: number; ring: RingHandles; worker: Worker } | null = null;
  let warnedDropped = 0;
  let warnedAt = -Infinity;
  let node: AudioWorkletNode | null = null;
  /** When the current node was made: the output's stall check counts from there at the earliest. */
  let builtAt = -Infinity;
  let seq = 0;
  let core: { music: MusicState; input: CoreInputState; tempo: number | null; tape: LoopDeckState; fx: FxState; lookAhead: LookAheadState } | null = null;
  // Look-ahead: the band columns the core reported since the last send, joined while they follow on.
  let columns: ColumnBatch | null = null;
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
      lookAhead: core.lookAhead,
    };
    bridge.sendState(state);
    if (columns) {
      bridge.sendColumns(columns);
      columns = null;
    }
  };
  const requestSend = () => {
    if (sendTimer !== null) return;
    const wait = sentAt + STATE_MIN_INTERVAL_MS - performance.now();
    if (wait <= 0) send();
    else sendTimer = setTimeout(() => { sendTimer = null; send(); }, wait);
  };

  // The device lists the output last told, with the input in use added: sent again whenever either changes. Names go to the
  // settings window only (the main process keeps them out of its log and of the app's state).
  let lists: OutputLists | null = null;
  let devicesSent = '';
  const sendDevices = () => {
    if (!lists) return;
    const d: EngineDevices = { ...lists, inUse: capture.label };
    const text = JSON.stringify(d);
    if (text === devicesSent) return;
    devicesSent = text;
    bridge.sendDevices(d);
  };

  const capture = new InputCapture({ match: opts.inputMatch, createWorker: () => new InputWorker(), toCore, onChange: () => { requestSend(); sendDevices(); } });

  /** Warns when the core has lost more recorded frames than last warned about, at most every RECORD_WARN_MS. */
  const noteDropped = (dropped: number, now: number) => {
    if (dropped < warnedDropped) warnedDropped = 0; // a new ring, or a new core, counts from 0
    if (!(dropped > warnedDropped) || now - warnedAt < RECORD_WARN_MS) return;
    warnedDropped = dropped;
    warnedAt = now;
    console.warn(`recording: ${dropped} frames were lost: the computer was too busy`);
  };

  const build = () => {
    // A new node starts with look-ahead off and an empty tape.
    if (core !== null && core.lookAhead.bars > 0) console.warn('engine: look-ahead went off: the audio processor started again, and its tape is empty');
    const n = new AudioWorkletNode(ctx, 'minidj-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { feel, music, tape, steps } });
    n.port.onmessage = (e: MessageEvent<FromCore>) => {
      if (n !== node) return;
      const msg = e.data;
      if (msg.t === 'probe') {
        bridge.sendProbe(msg.result);
      } else if (msg.t === 'state') {
        const now = performance.now();
        tapDropped = msg.tapDropped ?? 0;
        core = { music: msg.music, input: msg.input, tempo: msg.tempo, tape: msg.tape, fx: msg.fx, lookAhead: { ...msg.lookAhead, at: Date.now() } };
        columns = appendColumns(columns, msg.columns);
        music = musicSettingsOf(msg.music);
        coreAt = now;
        capture.update(msg.input, now);
        noteDropped(msg.recordDropped, now);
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
    builtAt = performance.now();
    // A new node counts its frames from 0: it gets a ring of its own and no grid until the worker has one from it.
    epoch++;
    const onsets = createRing(ONSET_RING_HOPS);
    toCore({ t: 'onsets', ring: onsets });
    beats.postMessage({ ring: onsets, epoch } satisfies BeatStart);
    // A recording goes on in its ring, which the recorder worker keeps draining.
    if (recording) toCore({ t: 'record', ring: recording.ring });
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

  // The output device chosen by its name (null: the Windows default): the Windows default plays while it is missing or has stopped
  // working, and it is tried again when Windows reports a change in its devices. The device lists go to the main process.
  const output = new OutputDevice({
    context: {
      sinkId: () => (typeof ctx.sinkId === 'string' ? ctx.sinkId : ''),
      setSinkId: typeof ctx.setSinkId === 'function' ? (id) => ctx.setSinkId!(id) : null,
      state: () => ctx.state,
      resume: () => ctx.resume(),
    },
    chosen: opts.output ?? null,
    listDevices: () => navigator.mediaDevices.enumerateDevices(),
    report: (d) => { lists = d; sendDevices(); },
    warn: (text) => console.warn(text),
    now: () => performance.now(),
    setTimer: (fn, ms) => void setTimeout(fn, ms),
  });
  ctx.onstatechange = () => {
    output.stateChanged();
    requestSend();
  };
  ctx.addEventListener('error', () => output.error());

  beats.onmessage = (e: MessageEvent<BeatReport>) => {
    if (e.data && e.data.epoch === epoch) toCore({ t: 'grid', grid: e.data.grid });
  };

  /** A fresh 4 s ring for the core, and a recorder worker of its own on it whose chunks go out tagged with `id`. */
  const startRecording = (id: number) => {
    let ring: RingHandles, worker: Worker;
    try {
      ring = createRing(RECORD_RING_SECONDS * ENGINE_SAMPLE_RATE);
      worker = new RecorderWorker();
    } catch (e) {
      console.warn(`recording: could not start (${errorName(e)})`);
      return;
    }
    let failed = false;
    worker.onmessage = (e: MessageEvent<RecorderChunk>) => {
      if (e.data?.t === 'chunk' && e.data.bytes.length > 0) bridge.sendRecord(id, e.data.bytes);
    };
    worker.onerror = (e) => {
      // Said once: a worker that keeps failing cannot fill the log. The music is not touched.
      e.preventDefault();
      if (!failed) console.warn('recording: the recorder failed:', e.message ?? '');
      failed = true;
    };
    recording = { id, ring, worker };
    toCore({ t: 'record', ring });
    worker.postMessage({ t: 'start', ring } satisfies RecorderCommand);
  };

  /** The core lets go of the ring first; then the worker sends what is left in it and ends. */
  const stopRecording = () => {
    const r = recording;
    if (!r) return;
    recording = null;
    toCore({ t: 'record', ring: null });
    r.worker.postMessage({ t: 'stop' } satisfies RecorderCommand);
  };

  /** Records into session `id` (a whole number from 1), stopping a recording under another session first; null stops recording. */
  const record = (id: number | null) => {
    if (id === null) return stopRecording();
    if (!Number.isInteger(id) || id < 1 || recording?.id === id) return;
    stopRecording();
    startRecording(id);
  };

  bridge.onAction((ev) => toCore({ t: 'action', ev }));
  bridge.onCommand((c: EngineCommand) => {
    switch (c.cmd) {
      case 'feel': feel = c.feel; toCore({ t: 'feel', feel }); return;
      case 'inputMatch': capture.setMatch(c.match); return;
      case 'releaseAll': toCore({ t: 'releaseAll' }); return;
      case 'probe': toCore({ t: 'probe', id: c.id, freqs: c.freqs, frames: c.frames }); return;
      case 'resume': output.resume(); return;
      case 'test:dropInput': if (opts.testMode) capture.drop(); return;
      case 'test:restoreInput': if (opts.testMode) capture.restore(); return;
      // As if the audio device in use reported an error (the context's own `error` event).
      case 'test:outputError': if (opts.testMode) ctx.dispatchEvent(new Event('error')); return;
      case 'tape': tape = { loopEnd: c.loopEnd, holdLatch: c.holdLatch, lookAheadBars: c.lookAheadBars }; toCore({ t: 'tape', ...tape }); return;
      case 'lookAhead': toCore({ t: 'lookAhead', on: c.on === true }); return;
      case 'stream': streamCommand(c.kbps); return;
      case 'steps': steps = c.steps; toCore({ t: 'steps', steps }); return;
      case 'output': output.choose(typeof c.label === 'string' && c.label !== '' ? c.label : null); return;
      case 'record': record(c.id); return;
    }
  });

  build();
  // A new engine window goes on recording into the session it was started with.
  record(opts.record ?? null);
  output.resume();
  capture.start();
  navigator.mediaDevices.addEventListener('devicechange', () => output.devicesChanged());
  output.look();
  setInterval(() => {
    // Whether the chosen output still renders: the core's last report, or since its node was made.
    output.check(Math.max(coreAt, builtAt));
    requestSend();
  }, HEARTBEAT_MS);
  // Streaming: an engine window made again while Go Live is on goes on streaming (R-s5).
  if (opts.stream) streamCommand(opts.stream.kbps);
}
