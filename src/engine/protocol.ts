import type { ProbeResult } from '../dsp/probe';
import { DEFAULT_FEEL, type ActionEvent, type Feel } from '../shared/actions';
import type { RingHandles } from '../shared/ring';
import {
  FILTER_POS_LIMIT, MUSIC_EQ_LIMIT_DB, MUSIC_GAIN_MAX_DB, MUSIC_GAIN_MIN_DB,
} from '../shared/music';
import { clamp } from '../shared/math';
import type { MusicState } from '../shared/state';
import { STREAM_KBPS, type StreamKbps } from '../shared/stream';

/** The engine's audio context runs at this rate; probe lengths are counted in its frames. */
export const ENGINE_SAMPLE_RATE = 48000;

/**
 * What the engine window starts with; the main process passes it as a command-line argument of the
 * window. `testMode` enables the test-only commands. `stream`: the quality to stream at from the start
 * (an engine window made again while Go Live is on goes on streaming), or null.
 */
export interface EngineConfig { inputMatch: string; feel: Feel; music: MusicSettings | null; testMode: boolean; stream: { kbps: StreamKbps } | null }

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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The core reports its state each time this many frames have been processed. */
export const STATE_INTERVAL_FRAMES = 1024;

export type ToCore =
  | { t: 'action'; ev: ActionEvent }
  | { t: 'feel'; feel: Feel }
  | { t: 'releaseAll' }
  | { t: 'input'; ring: RingHandles | null; inputRate: number }
  | { t: 'probe'; id: number; freqs: number[]; frames: number }
  // Streaming: a copy of what goes to the speakers, after the limiter, into `ring` (null detaches it).
  // Recording (a later step) adds its own name.
  | { t: 'tap'; name: 'stream'; ring: RingHandles | null };

export interface CoreInputState { attached: boolean; running: boolean; fillMs: number; underruns: number; levelDb: number }

export type FromCore =
  // `tapDropped`: frames the stream's tap dropped since its ring was attached (0 without one).
  | { t: 'state'; frames: number; music: MusicState; input: CoreInputState; tapDropped: number }
  | { t: 'probe'; result: ProbeResult };
