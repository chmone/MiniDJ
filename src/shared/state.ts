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
  input: { status: InputStatus; label: string | null; fillMs: number; underruns: number };
  music: MusicState;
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

export interface AppState {
  engine: EngineState | null;
  /**
   * There (true) only while the audio engine has stopped again and again soon after being started
   * anew (see src/main/engineKeeper.ts): MiniDJ should be restarted. Absent otherwise.
   */
  engineStopped?: true;
  mode: 'music';
  keypad: { switchOn: boolean; numLockOff: boolean; armed: boolean; available: boolean };
  hud: { view: 'compact' | 'large'; opacity: number };
  source: { label: string };
  routing: RoutingState;
  /** Go Live: off, starting, live or failed, with the links and the listener count. The bus always sets it; absent reads as off. */
  live?: LiveState;
  /** The stream settings (quality, room, Wi-Fi switch, DJ name), for the Go Live panel. The bus always sets it. */
  stream?: StreamSettings;
}
