import type { FxState } from '../dsp/fx/musicFx';
import type { LoopDeckState } from '../dsp/loopDeck';
import type { LookAheadState } from './lookAhead';
import type { LiveState, StreamSettings } from './stream';

// Streaming (Go Live): the live state's types live in ./stream.
export type { LiveProblem, LiveState, LiveStatus } from './stream';

export interface MusicState {
  gainDb: number;
  muted: boolean;
  clutched: boolean;
  /** The clutch fade (`music_clutch_fade`) is down. */
  fadedOut: boolean;
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  filterPos: number;
  filterOn: boolean;
  peakDb: [number, number];
}

export type InputStatus = 'starting' | 'ok' | 'silent' | 'missing';

export interface EngineState {
  seq: number;
  audioFlowing: boolean;
  /** `label`: the name of the input device; for the main process only, never in the app's state (see AppEngineState). */
  input: { status: InputStatus; label: string | null; fillMs: number; underruns: number };
  music: MusicState;
  // The tape and the effects (absent until an engine that has them reports).
  /** The tempo in BPM to one decimal while the beat tracker is confident, else null. */
  tempo?: number | null;
  tape?: LoopDeckState;
  fx?: FxState;
  /** Look-ahead (absent until an engine that has it reports). */
  lookAhead?: LookAheadState;
}

/**
 * The engine's state as the app's state carries it: without the input device's name, which can carry a person's name
 * ("Headset (Chris's AirPods)"). The settings window shows it from its own channel (`SettingsInfo.inUse`); design 6.6.
 */
export type AppEngineState = Omit<EngineState, 'input'> & { input: Omit<EngineState['input'], 'label'> };

/** The engine's state without the input device's name (a state without an input, which the engine never sends, is copied as it is). */
export function appEngineState(s: EngineState): AppEngineState {
  if (typeof s.input !== 'object' || s.input === null) return { ...s };
  const { label: _name, ...input } = s.input;
  return { ...s, input };
}

/**
 * Why routing is not doing its job, if it is not. `not-set-up`: Setup did not say MiniDJ may use the
 * cable. `helper-missing`: there is no helper on this machine. `helper-blocked`: there is one, but it
 * could not be started (it is tried again).
 */
export type RoutingProblem = null | 'helper-missing' | 'helper-blocked' | 'no-cable' | 'no-speakers' | 'not-following' | 'mic-blocked' | 'no-guard' | 'not-set-up';

/**
 * Where the chosen apps' sound is going: the cable's switch, whether MiniDJ holds it, and the apps it
 * moved. `waking` is there (true) from Windows going to sleep until MiniDJ has taken hold again
 * after the wake, or 30 s have passed since it (or it finds routing off or no guard watching, or
 * quits); absent otherwise.
 */
export interface RoutingState { cable: 'on' | 'off' | 'absent' | 'unavailable'; holding: boolean; apps: string[]; problem: RoutingProblem; waking?: true }

/** The routing state before the routing manager has said anything. */
export const initialRouting = (): RoutingState => ({ cable: 'off', holding: false, apps: [], problem: null });

/** Recording, as the bus shows it: the file is a file name, never a folder. */
export interface RecordState { on: boolean; seconds: number; file: string | null; reason: string | null }

export interface AppState {
  engine: AppEngineState | null;
  /**
   * There (true) only while the audio engine has stopped again and again soon after being started
   * anew (see src/main/engineKeeper.ts): MiniDJ should be restarted. Absent otherwise.
   */
  engineStopped?: true;
  mode: 'music';
  /**
   * The keypad switch, Num Lock and whether keys can be had. `lettersArmed` is there (true) only while the
   * letter keys of a keyboard without a numpad are armed (Ctrl+Alt+F12), as the hook says.
   */
  keypad: { switchOn: boolean; numLockOff: boolean; armed: boolean; available: boolean; lettersArmed?: true };
  hud: { view: 'compact' | 'large'; opacity: number };
  source: { label: string };
  routing: RoutingState;
  record?: RecordState;
  /** Go Live: off, starting, live or failed, with the links and the listener count. The bus always sets it; absent reads as off. */
  live?: LiveState;
  /** The stream settings (quality, room, Wi-Fi switch, DJ name), for the Go Live panel. The bus always sets it. */
  stream?: StreamSettings;
}
