import type { ProbeResult } from '../dsp/probe';
import { DEFAULT_FEEL, type ActionEvent, type Feel } from '../shared/actions';
import type { RingHandles } from '../shared/ring';
import type { MusicState } from '../shared/state';

/** The engine's audio context runs at this rate; probe lengths are counted in its frames. */
export const ENGINE_SAMPLE_RATE = 48000;

/**
 * What the engine window starts with; the main process passes it as a command-line argument of the
 * window. `testMode` enables the test-only commands.
 */
export interface EngineConfig { inputMatch: string; feel: Feel; testMode: boolean }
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
    testMode: o.testMode === true,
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
  | { t: 'probe'; id: number; freqs: number[]; frames: number };

export interface CoreInputState { attached: boolean; running: boolean; fillMs: number; underruns: number; levelDb: number }

export type FromCore =
  | { t: 'state'; frames: number; music: MusicState; input: CoreInputState }
  | { t: 'probe'; result: ProbeResult };
