import { DEFAULT_FEEL, MUSIC_ACTIONS, type Feel, type MusicActionId } from './actions';
import { clamp } from './math';

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | '/' | '*' | '-' | '+' | 'enter';
export const KEYPAD_KEYS: readonly KeypadKey[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '/', '*', '-', '+', 'enter'];

/** The keys that have a second action under the held `*`: every keypad key but `*` itself. */
export type StarLayerKey = Exclude<KeypadKey, '*'>;
export const STAR_LAYER_KEYS: readonly StarLayerKey[] = KEYPAD_KEYS.filter((k): k is StarLayerKey => k !== '*');

/** The keys that have a second action under the held Enter: every keypad key but Enter itself. */
export type EnterLayerKey = Exclude<KeypadKey, 'enter'>;
export const ENTER_LAYER_KEYS: readonly EnterLayerKey[] = KEYPAD_KEYS.filter((k): k is EnterLayerKey => k !== 'enter');
/** What a loop's end does: rejoin Spotify, or carry on from the loop's end (behind Spotify). */
export type LoopEndSetting = 'rejoin' | 'continue';

export interface Settings {
  version: 2;
  hud: { view: 'compact' | 'large'; x: number | null; y: number | null; monitor: number; corner: 'bottom-left' | 'bottom-right'; opacity: number; guide: boolean };
  keypadSwitchOn: boolean;
  macroKeys: boolean;
  musicKeys: Record<KeypadKey, MusicActionId | 'none'>;
  /** What each key does while `*` is held. */
  musicStarKeys: Record<StarLayerKey, MusicActionId | 'none'>;
  /** What each key does while Enter is held: loops, rolls, the brake, catch-up and the effects. */
  musicEnterKeys: Record<EnterLayerKey, MusicActionId | 'none'>;
  loopEnd: LoopEndSetting;
  /** A quick double press keeps a hold effect on until the next press. */
  holdLatch: boolean;
  feel: Feel;
  routedApps: string[];
  /** Whether the routed apps are sent through the cable into MiniDJ. */
  routingOn: boolean;
  musicInputMatch: string;
  startWithWindows: boolean;
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

export const DEFAULT_SETTINGS: Settings = deepFreeze<Settings>({
  version: 2,
  hud: { view: 'large', x: null, y: null, monitor: 0, corner: 'bottom-right', opacity: 0.94, guide: true },
  keypadSwitchOn: true,
  macroKeys: false,
  musicKeys: {
    '0': 'filter_down', '.': 'filter_up', '2': 'low_down', '3': 'low_up', '5': 'mid_down', '6': 'mid_up',
    '8': 'high_down', '9': 'high_up', '1': 'music_down', '4': 'music_up', '7': 'music_mute',
    '+': 'clutch', '-': 'bass_reset', '*': 'none', '/': 'reset_all', 'enter': 'filter_toggle',
  },
  musicStarKeys: {
    '8': 'high_down_big', '9': 'high_up_big', '5': 'mid_down_big', '6': 'mid_up_big', '2': 'low_down_big', '3': 'low_up_big',
    '0': 'filter_down_big', '.': 'filter_up_big', '1': 'music_down_big', '4': 'music_up_big', '7': 'eq_kill', '-': 'eq_reset',
    '+': 'music_bass_drop', 'enter': 'filter_center', '/': 'none',
  },
  musicEnterKeys: {
    '4': 'loop_toggle', '5': 'loop_halve', '6': 'loop_double', '1': 'roll_1', '2': 'roll_1_2', '3': 'roll_1_4',
    '7': 'sweep_lp', '9': 'sweep_hp', '8': 'echo', '0': 'reverb', '.': 'brake', '+': 'bass_kill', '-': 'catch_up',
    '/': 'fx_next', '*': 'fx_hold',
  },
  loopEnd: 'rejoin',
  holdLatch: false,
  feel: { ...DEFAULT_FEEL },
  routedApps: ['Spotify.exe'],
  routingOn: true,
  musicInputMatch: 'CABLE Output',
  startWithWindows: false,
});

const MAX_ROUTED_APPS = 16;
const MAX_APP_NAME = 260;
const MAX_INPUT_MATCH = 200;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);
const num = (v: unknown, dflt: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : dflt);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T => (allowed.includes(v as T) ? (v as T) : dflt);
const coordinate = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Turns anything (a parsed file, garbage, an old version) into valid settings: every valid field
 * is kept, every invalid one gets its default. Always returns a fresh object.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const r = isRecord(raw) ? raw : {};
  const hud = isRecord(r.hud) ? r.hud : {};
  const keys = isRecord(r.musicKeys) ? r.musicKeys : {};
  const starKeys = isRecord(r.musicStarKeys) ? r.musicStarKeys : {};
  const enterKeys = isRecord(r.musicEnterKeys) ? r.musicEnterKeys : {};
  const feel = isRecord(r.feel) ? r.feel : {};

  // A file of another version was written in full by an earlier MiniDJ with that version's defaults:
  // its old default hold timings move to the new ones, any timing the owner changed stays.
  const migrate = r.version !== 2;
  const musicKeys = {} as Settings['musicKeys'];
  for (const k of KEYPAD_KEYS) {
    musicKeys[k] = k in keys ? oneOf(keys[k], [...MUSIC_ACTIONS, 'none'], 'none') : d.musicKeys[k];
  }
  // A preview file left / unassigned; it now means Reset all there too.
  if (migrate && musicKeys['/'] === 'none') musicKeys['/'] = d.musicKeys['/'];
  const musicStarKeys = {} as Settings['musicStarKeys'];
  for (const k of STAR_LAYER_KEYS) {
    musicStarKeys[k] = k in starKeys ? oneOf(starKeys[k], [...MUSIC_ACTIONS, 'none'], 'none') : d.musicStarKeys[k];
  }
  const musicEnterKeys = {} as Settings['musicEnterKeys'];
  for (const k of ENTER_LAYER_KEYS) {
    musicEnterKeys[k] = k in enterKeys ? oneOf(enterKeys[k], [...MUSIC_ACTIONS, 'none'], 'none') : d.musicEnterKeys[k];
  }

  const routedApps = Array.isArray(r.routedApps)
    ? r.routedApps
        .filter((a): a is string => typeof a === 'string')
        .map((a) => a.trim())
        .filter((a) => a !== '' && a.length <= MAX_APP_NAME)
        .slice(0, MAX_ROUTED_APPS)
    : [...d.routedApps];

  const match = typeof r.musicInputMatch === 'string' ? r.musicInputMatch.trim() : '';
  return {
    version: 2,
    hud: {
      view: oneOf(hud.view, ['compact', 'large'], d.hud.view),
      x: coordinate(hud.x),
      y: coordinate(hud.y),
      monitor: typeof hud.monitor === 'number' && Number.isInteger(hud.monitor) && hud.monitor >= 0 ? hud.monitor : d.hud.monitor,
      corner: oneOf(hud.corner, ['bottom-left', 'bottom-right'], d.hud.corner),
      opacity: num(hud.opacity, d.hud.opacity, 0.2, 1),
      guide: bool(hud.guide, d.hud.guide),
    },
    keypadSwitchOn: bool(r.keypadSwitchOn, d.keypadSwitchOn),
    macroKeys: bool(r.macroKeys, d.macroKeys),
    musicKeys,
    musicStarKeys,
    musicEnterKeys,
    loopEnd: oneOf(r.loopEnd, ['rejoin', 'continue'], d.loopEnd),
    holdLatch: bool(r.holdLatch, d.holdLatch),
    feel: {
      tapSeconds: num(feel.tapSeconds, d.feel.tapSeconds, 0.01, 0.5),
      holdDelaySeconds: num(migrate && feel.holdDelaySeconds === 0.35 ? d.feel.holdDelaySeconds : feel.holdDelaySeconds, d.feel.holdDelaySeconds, 0.1, 2),
      holdSecondsCentreToEnd: num(migrate && feel.holdSecondsCentreToEnd === 6 ? d.feel.holdSecondsCentreToEnd : feel.holdSecondsCentreToEnd, d.feel.holdSecondsCentreToEnd, 1, 30),
    },
    routedApps,
    routingOn: bool(r.routingOn, d.routingOn),
    musicInputMatch: match !== '' && match.length <= MAX_INPUT_MATCH ? match : d.musicInputMatch,
    startWithWindows: bool(r.startWithWindows, d.startWithWindows),
  };
}
