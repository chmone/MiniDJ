import type { BeatGrid } from '../dsp/beatGrid';
import type { FxState } from '../dsp/fx/musicFx';
import type { LoopDeckState, LoopEnd } from '../dsp/loopDeck';
import type { ProbeResult } from '../dsp/probe';
import { DEFAULT_FEEL, sanitizeSteps, type ActionEvent, type Feel, type Steps } from '../shared/actions';
import type { RingHandles } from '../shared/ring';
import {
  FILTER_POS_LIMIT, MUSIC_EQ_LIMIT_DB, MUSIC_GAIN_MAX_DB, MUSIC_GAIN_MIN_DB,
} from '../shared/music';
import { DEFAULT_LOOK_AHEAD_BARS, isLookAheadBars, type ColumnBatch, type CoreLookAhead, type LookAheadBars } from '../shared/lookAhead';
import { clamp } from '../shared/math';
import type { MusicState } from '../shared/state';
import { STREAM_KBPS, type StreamKbps } from '../shared/stream';

/** The engine's audio context runs at this rate; probe lengths are counted in its frames. */
export const ENGINE_SAMPLE_RATE = 48000;

/**
 * What the engine window starts with; the main process passes it as a command-line argument of the
 * window. `steps` are how far a tap and a big move go; `output` is the name of the output device to play
 * on (`null`: the Windows default); `record` is the recording session a new engine goes on recording
 * into (`null`: none). `testMode` enables the test-only commands. `stream`: the quality to stream at from
 * the start (an engine window made again while Go Live is on goes on streaming), or null.
 */
export interface EngineConfig {
  inputMatch: string; feel: Feel; music: MusicSettings | null; tape: TapeSettings; steps: Steps; output: string | null; record: number | null; testMode: boolean;
  stream: { kbps: StreamKbps } | null;
}

/** What the user has set on the music channel, which a restarted engine starts from. */
export type MusicSettings = Pick<MusicState, 'gainDb' | 'eqLowDb' | 'eqMidDb' | 'eqHighDb' | 'filterPos' | 'filterOn' | 'muted' | 'clutched' | 'fadedOut'>;

export function musicSettingsOf(m: MusicState): MusicSettings {
  return {
    gainDb: m.gainDb, eqLowDb: m.eqLowDb, eqMidDb: m.eqMidDb, eqHighDb: m.eqHighDb, filterPos: m.filterPos,
    filterOn: m.filterOn, muted: m.muted, clutched: m.clutched, fadedOut: m.fadedOut,
  };
}
export const ENGINE_CONFIG_ARG = '--minidj-engine-config=';

/** Reads the configuration from its JSON text, field by field; anything missing or wrong becomes its default. */
export function parseEngineConfig(text: string | undefined): EngineConfig {
  let raw: unknown = null;
  try {
    raw = text === undefined ? null : JSON.parse(text);
  } catch {
    raw = null;
  }
  const o = isRecord(raw) ? raw : {};
  const f = isRecord(o.feel) ? o.feel : {};
  const seconds = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);
  return {
    inputMatch: typeof o.inputMatch === 'string' ? o.inputMatch : '',
    feel: {
      tapSeconds: seconds(f.tapSeconds, DEFAULT_FEEL.tapSeconds),
      holdDelaySeconds: seconds(f.holdDelaySeconds, DEFAULT_FEEL.holdDelaySeconds),
      holdSecondsCentreToEnd: seconds(f.holdSecondsCentreToEnd, DEFAULT_FEEL.holdSecondsCentreToEnd),
    },
    music: isRecord(o.music) ? parseMusicSettings(o.music) : null,
    tape: parseTapeSettings(isRecord(o.tape) ? o.tape : {}),
    steps: sanitizeSteps(o.steps),
    output: typeof o.output === 'string' && o.output !== '' ? o.output : null,
    record: typeof o.record === 'number' && Number.isInteger(o.record) && o.record >= 1 ? o.record : null,
    testMode: o.testMode === true,
    stream: isRecord(o.stream) && STREAM_KBPS.includes(o.stream.kbps as StreamKbps) ? { kbps: o.stream.kbps as StreamKbps } : null,
  };
}

function parseMusicSettings(m: Record<string, unknown>): MusicSettings {
  const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : 0);
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    gainDb: num(m.gainDb, MUSIC_GAIN_MIN_DB, MUSIC_GAIN_MAX_DB),
    eqLowDb: num(m.eqLowDb, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB),
    eqMidDb: num(m.eqMidDb, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB),
    eqHighDb: num(m.eqHighDb, -MUSIC_EQ_LIMIT_DB, MUSIC_EQ_LIMIT_DB),
    filterPos: num(m.filterPos, -FILTER_POS_LIMIT, FILTER_POS_LIMIT),
    filterOn: flag(m.filterOn, true),
    muted: flag(m.muted, false),
    clutched: flag(m.clutched, false),
    fadedOut: flag(m.fadedOut, false),
  };
}

/** Field by field: carry on only when it says so, latch only when it is true. */
function parseTapeSettings(t: Record<string, unknown>): TapeSettings {
  return { loopEnd: t.loopEnd === 'continue' ? 'continue' : 'rejoin', holdLatch: t.holdLatch === true, lookAheadBars: isLookAheadBars(t.lookAheadBars) ? t.lookAheadBars : DEFAULT_LOOK_AHEAD_BARS };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** What a loop's end does and whether hold effects latch: the engine starts with them and is told when they change. */
export interface TapeSettings { loopEnd: LoopEnd; holdLatch: boolean; lookAheadBars: LookAheadBars }
export const DEFAULT_TAPE: TapeSettings = { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: DEFAULT_LOOK_AHEAD_BARS };

/** The core reports its state each time this many frames have been processed. */
export const STATE_INTERVAL_FRAMES = 1024;

export type ToCore =
  | { t: 'action'; ev: ActionEvent }
  | { t: 'feel'; feel: Feel }
  | { t: 'releaseAll' }
  | { t: 'input'; ring: RingHandles | null; inputRate: number }
  | { t: 'probe'; id: number; freqs: number[]; frames: number }
  // The tape and the effects.
  | { t: 'grid'; grid: BeatGrid | null }
  | { t: 'onsets'; ring: RingHandles }
  // `lookAheadBars`: the length the look_ahead key and the next switch-on use; a message whose length is not 1, 2 or 4 is ignored whole.
  | { t: 'tape'; loopEnd: LoopEnd; holdLatch: boolean; lookAheadBars?: LookAheadBars }
  // Look-ahead on (with the length from the tape settings) or off.
  | { t: 'lookAhead'; on: boolean }
  // How far a tap and a big move go, from the next press.
  | { t: 'steps'; steps: Steps }
  // Where the record tap writes what goes out; null stops it.
  | { t: 'record'; ring: RingHandles | null }
  // Streaming: a copy of what goes to the speakers, after the limiter, into `ring` (null detaches it).
  // Recording has its own message (`record`, above) and its own ring.
  | { t: 'tap'; name: 'stream'; ring: RingHandles | null };

export interface CoreInputState { attached: boolean; running: boolean; fillMs: number; underruns: number; levelDb: number }

/**
 * `recordDropped`: the frames the record ring had no room for since it was attached (0 without one).
 * `tapDropped`: frames the stream's tap dropped since its ring was attached (0 without one).
 * `lookAhead`: the deck's look-ahead, the grid and the sample rate. `columns`: the band columns made since the last state, or null.
 */
export type FromCore =
  | { t: 'state'; frames: number; music: MusicState; input: CoreInputState; tempo: number | null; tape: LoopDeckState; fx: FxState; recordDropped: number; tapDropped: number; lookAhead: CoreLookAhead; columns: ColumnBatch | null }
  | { t: 'probe'; result: ProbeResult };
