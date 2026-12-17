import type { WebContents } from 'electron';
import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import type { ProbeResult } from '../dsp/probe';
import { ENGINE_SAMPLE_RATE } from '../engine/protocol';
import type { EngineCommand } from '../preload/engine';
import { parseEngineDevices, type EngineDevices } from '../engine/devices';
import type { ActionEvent, MusicActionId } from '../shared/actions';
import { parseColumnBatch } from '../shared/lookAhead';
import { applySettingsPatch, type SettingsPatch } from '../shared/settingsPatch';
import { isLoopEnd, type LoopEnd, type Settings } from '../shared/settings';
import { appEngineState, initialRouting, type AppState, type EngineState, type RecordState, type RoutingState } from '../shared/state';
import { cleanDjName, LIVE_OFF, STREAM_CAP_MAX, STREAM_CAP_MIN, STREAM_KBPS, type LiveState, type StreamKbps, type StreamSettings } from '../shared/stream';
import type { SettingsStore } from './settingsStore';
import type { UpdateCommand } from './update/updateMenu';

export type AppCommand =
  | { cmd: 'setKeypadSwitch'; on: boolean }
  | { cmd: 'toggleKeypadSwitch' }
  | { cmd: 'setMacroKeys'; on: boolean }
  | { cmd: 'toggleHudView' }
  | { cmd: 'setOpacity'; value: number }
  | { cmd: 'setCorner'; corner: 'bottom-left' | 'bottom-right' }
  | { cmd: 'setMonitor'; index: number }
  | { cmd: 'showGuide'; show: boolean }
  | { cmd: 'setHudPosition'; x: number; y: number; monitor: number }
  | { cmd: 'toggleHud' }
  | { cmd: 'setRouting'; on: boolean }
  | { cmd: 'openVolumeMixer' }
  | { cmd: 'cableSetupHelp' }
  | { cmd: 'openMicPrivacy' }
  | { cmd: 'quit' }
  // The tape: what a loop's end does, and whether hold effects latch.
  | { cmd: 'setLoopEnd'; end: LoopEnd }
  /** Look-ahead on or off: announced only, nothing is saved. */
  | { cmd: 'setLookAhead'; on: boolean }
  | { cmd: 'setHoldLatch'; on: boolean }
  // The settings window and recording.
  | { cmd: 'patchSettings'; patch: SettingsPatch }
  | { cmd: 'startRecording' }
  | { cmd: 'stopRecording' }
  | { cmd: 'toggleRecording' }
  | { cmd: 'showRecordings' }
  | { cmd: 'showSettings' }
  | { cmd: 'openVbCable' }
  | { cmd: 'importCornerHud' }
  // Streaming (Go Live). `wifiOnly`: go live on the Wi-Fi link alone ("Share on this Wi-Fi instead").
  | { cmd: 'goLive'; wifiOnly?: boolean }
  | { cmd: 'stopLive' }
  | { cmd: 'copyLiveLink'; which?: 'public' | 'lan' }
  | { cmd: 'showLivePanel' }
  | { cmd: 'setStream'; stream: Partial<StreamSettings> }
  // Updates: only announced, never stored.
  | UpdateCommand;

/** Actions MiniDJ itself runs: their key presses become commands and never reach the engine. */
export const APP_ACTIONS: Readonly<Partial<Record<MusicActionId, AppCommand>>> = { record_toggle: { cmd: 'toggleRecording' } };

/**
 * The part of the keypad's state that comes from the key source rather than the settings; `lettersArmed`
 * (whether the letter keys are armed) is false when left out.
 */
export type KeypadSource = Pick<AppState['keypad'], 'numLockOff' | 'available'> & { lettersArmed?: boolean };

/** How much longer than its own length a probe may take before it is given up. */
const PROBE_GRACE_SECONDS = 5;
/** An engine that has sent no state for this long counts as not flowing, however its last state read. */
export const ENGINE_STALE_MS = 3000;

interface PendingProbe { resolve(r: ProbeResult): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }

/**
 * The main process's link to the engine window: actions and commands out, state and probe results
 * in. Emits 'engine' with each new state, once with `audioFlowing` forced false when the engine
 * goes stale (no state for ENGINE_STALE_MS, or its window stops responding), and with null when the
 * engine goes away; its second argument is true only for the state forced by going stale. Also holds the app-level state: emits 'command' with each AppCommand, and for
 * the settings commands 'settings' with the new settings; 'app' with each new AppState (after a
 * settings change, after every 'engine' event, and after each change of the routing state or of
 * what the key source says). Streaming: emits 'segment' with each MP3 segment the attached engine
 * sends, unchecked, and 'app' after each change of Go Live's state (`setLive`). Look-ahead: emits 'columns'
 * with each well-formed batch of band columns the attached engine sends.
 */
export class Bus extends EventEmitter {
  private engine: WebContents | null = null;
  private state: EngineState | null = null;
  private stale = false;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private nextProbeId = 1;
  private readonly probes = new Map<number, PendingProbe>();
  private routing: RoutingState = initialRouting();
  /** What the key service last heard from its source; until it speaks, keys are taken as available with Num Lock off and the letter keys not armed. */
  private keys: Required<KeypadSource> = { numLockOff: true, available: true, lettersArmed: false };
  /** The engine has stopped again and again (see `setEngineStopped`). */
  private engineStopped = false;
  private deviceLists: EngineDevices | null = null;
  private record: RecordState | undefined;
  /** Go Live's latest state (see `setLive`). */
  private live: LiveState = { ...LIVE_OFF };

  constructor(private readonly settings: SettingsStore) {
    super();
  }

  attachEngine(wc: WebContents): void {
    this.lose(new Error('engine replaced'));
    this.engine = wc;
    wc.ipc.on('engine:state', (_e, s: EngineState) => {
      if (this.engine !== wc || !s || typeof s !== 'object') return;
      this.state = s;
      this.stale = false;
      this.watch();
      this.emitEngine(s);
    });
    // Streaming: the engine's MP3 segments, passed on as they came (Go Live checks each one before keeping it).
    wc.ipc.on('engine:segment', (_e, seg: unknown) => {
      if (this.engine === wc) this.emit('segment', seg);
    });
    wc.ipc.on('engine:probe', (_e, r: ProbeResult) => {
      const p = this.engine === wc && r ? this.probes.get(r.id) : undefined;
      if (!p) return;
      this.probes.delete(r.id);
      clearTimeout(p.timer);
      p.resolve(r);
    });
    wc.ipc.on('engine:record', (_e, id: unknown, bytes: unknown) => {
      if (this.engine !== wc || typeof id !== 'number' || !Number.isInteger(id) || id < 1 || !(bytes instanceof Uint8Array)) return;
      this.emit('record', id, bytes);
    });
    // Look-ahead: the band columns, checked, as they come (no throttling: each batch is new).
    wc.ipc.on('engine:columns', (_e, v: unknown) => {
      const b = this.engine === wc ? parseColumnBatch(v) : null;
      if (b) this.emit('columns', b);
    });
    wc.ipc.on('engine:devices', (_e, v: unknown) => {
      const d = this.engine === wc ? parseEngineDevices(v) : null;
      if (!d || isDeepStrictEqual(d, this.deviceLists)) return;
      this.deviceLists = d;
      this.emit('devices', d);
    });
    const gone = (why: string) => () => {
      if (this.engine !== wc) return;
      this.lose(new Error(why));
      if (wc.isDestroyed()) this.engine = null;
    };
    wc.on('unresponsive', () => {
      if (this.engine === wc) this.goStale();
    });
    wc.on('render-process-gone', gone('engine process gone'));
    wc.once('destroyed', gone('engine window closed'));
  }

  dispatchAction(ev: ActionEvent): void {
    const app = APP_ACTIONS[ev?.id];
    if (app) {
      if (ev.phase === 'down') this.command(app);
      return;
    }
    this.send('engine:action', ev);
  }

  engineCommand(c: EngineCommand): void {
    this.send('engine:command', c);
  }

  /** Measures the engine's output for `seconds`; rejects if no result arrives within `seconds + 5` s. */
  probe(freqs: number[], seconds: number): Promise<ProbeResult> {
    return new Promise((resolve, reject) => {
      if (!this.engine || this.engine.isDestroyed()) {
        reject(new Error('no engine to probe'));
        return;
      }
      const id = this.nextProbeId++;
      const timer = setTimeout(() => {
        this.probes.delete(id);
        reject(new Error(`probe ${id} got no result within ${seconds + PROBE_GRACE_SECONDS} s`));
      }, (seconds + PROBE_GRACE_SECONDS) * 1000);
      this.probes.set(id, { resolve, reject, timer });
      this.engineCommand({ cmd: 'probe', id, freqs, frames: Math.round(seconds * ENGINE_SAMPLE_RATE) });
    });
  }

  get engineState(): EngineState | null {
    return this.state && this.stale ? { ...this.state, audioFlowing: false } : this.state;
  }

  /** The engine's device lists; null until it says them and again once it is gone. */
  get devices(): EngineDevices | null {
    return this.deviceLists;
  }

  /** A copy of the stored settings. */
  get currentSettings(): Settings {
    return this.settings.get();
  }

  /** The recorder's latest state; emits 'app' when it changed. */
  setRecord(r: RecordState): void {
    if (isDeepStrictEqual(r, this.record)) return;
    this.record = { ...r };
    this.emit('app', this.appState);
  }

  get appState(): AppState {
    const s = this.settings.get();
    const { numLockOff, available, lettersArmed } = this.keys;
    const engine = this.engineState;
    return {
      // Never the input device's name: it reaches only the settings window (design 6.6).
      engine: engine ? appEngineState(engine) : null,
      ...(this.engineStopped ? { engineStopped: true as const } : {}),
      mode: 'music',
      keypad: { switchOn: s.keypadSwitchOn, numLockOff, armed: s.keypadSwitchOn && numLockOff, available, ...(lettersArmed ? { lettersArmed: true as const } : {}) },
      hud: { view: s.hud.view, opacity: s.hud.opacity },
      source: { label: sourceLabel(this.routing.apps) },
      routing: structuredClone(this.routing),
      ...(this.record ? { record: { ...this.record } } : {}),
      live: { ...this.live },
      stream: { ...s.stream },
    };
  }

  /** Go Live's latest state; emits 'app' when it changed. */
  setLive(l: LiveState): void {
    if (isDeepStrictEqual(l, this.live)) return;
    this.live = { ...l };
    this.emit('app', this.appState);
  }

  /** The routing manager's latest state; emits 'app' when it changed. */
  setRouting(r: RoutingState): void {
    if (isDeepStrictEqual(r, this.routing)) return;
    this.routing = structuredClone(r);
    this.emit('app', this.appState);
  }

  /** Whether the engine has stopped again and again, so that MiniDJ should be restarted; emits 'app' when it changed. */
  setEngineStopped(stopped: boolean): void {
    if (stopped === this.engineStopped) return;
    this.engineStopped = stopped;
    this.emit('app', this.appState);
  }

  /**
   * What the key service's source says about Num Lock, whether keys are available and whether the letter keys
   * are armed; emits 'app' when it changed.
   */
  setKeypad(k: KeypadSource): void {
    const lettersArmed = k.lettersArmed === true;
    if (k.numLockOff === this.keys.numLockOff && k.available === this.keys.available && lettersArmed === this.keys.lettersArmed) return;
    this.keys = { numLockOff: k.numLockOff, available: k.available, lettersArmed };
    this.emit('app', this.appState);
  }

  /**
   * Announces `c`; the settings commands also change and save the settings first. A command that is
   * malformed, unknown or has a wrongly typed payload is ignored entirely.
   */
  command(c: AppCommand): void {
    const patch = settingsPatch(c);
    if (patch === 'ignore') return;
    if (typeof patch === 'object' && patch !== null) {
      // A whole patch: kept exactly or not at all.
      const before = this.settings.get();
      const applied = applySettingsPatch(before, patch.patch);
      if (!applied) return;
      const next = isDeepStrictEqual(applied, before) ? before : this.settings.put(applied);
      if (!isDeepStrictEqual(before, next)) {
        this.emit('settings', next);
        this.emit('app', this.appState);
      }
    } else if (patch) {
      const before = this.settings.get();
      const next = this.settings.update(patch);
      if (!isDeepStrictEqual(before, next)) {
        this.emit('settings', next);
        this.emit('app', this.appState);
      }
    }
    this.emit('command', c);
  }

  /** `stale` says the state is the last one with `audioFlowing` forced false because the engine stopped answering. */
  private emitEngine(s: EngineState | null, stale = false): void {
    this.emit('engine', s, stale);
    this.emit('app', this.appState);
  }

  /** Restarts the countdown after which the latest state is stale. */
  private watch(): void {
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = setTimeout(() => this.goStale(), ENGINE_STALE_MS);
    this.staleTimer.unref?.();
  }

  private goStale(): void {
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = null;
    if (!this.state || this.stale) return;
    this.stale = true;
    this.emitEngine(this.engineState, true);
  }

  private send(channel: string, payload: unknown): void {
    if (this.engine && !this.engine.isDestroyed()) this.engine.send(channel, payload);
  }

  /** Forgets the engine's state and fails its pending probes. */
  private lose(reason: Error): void {
    for (const p of this.probes.values()) {
      clearTimeout(p.timer);
      p.reject(reason);
    }
    this.probes.clear();
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = null;
    this.stale = false;
    if (this.deviceLists !== null) {
      this.deviceLists = null;
      this.emit('devices', null);
    }
    if (this.state !== null) {
      this.state = null;
      this.emitEngine(null);
    }
  }
}

/** What the HUD calls the music: the first routed app, without `.exe`, in capitals; else MUSIC. */
function sourceLabel(apps: readonly string[]): string {
  const name = apps[0]?.replace(/\.exe$/i, '').trim();
  return name ? name.toUpperCase() : 'MUSIC';
}

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * Streaming: the stream settings a `setStream` command asks for, cleaned, or null when anything in it is
 * malformed (an unknown key, or a value that is not acceptable as it is).
 */
function streamChange(v: unknown): Partial<StreamSettings> | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const out: Partial<StreamSettings> = {};
  for (const [key, value] of Object.entries(v)) {
    if (key === 'kbps' && STREAM_KBPS.includes(value as StreamKbps)) out.kbps = value as StreamKbps;
    else if (key === 'cap' && Number.isInteger(value) && (value as number) >= STREAM_CAP_MIN && (value as number) <= STREAM_CAP_MAX) out.cap = value as number;
    else if (key === 'lan' && isBool(value)) out.lan = value;
    else if (key === 'dj' && cleanDjName(value) !== null) out.dj = cleanDjName(value)!;
    else return null;
  }
  return out;
}

/**
 * What a settings command does to the settings; null for a command that is only announced, and
 * 'ignore' for one that is unknown or carries a wrongly typed or unacceptable value.
 */
function settingsPatch(c: AppCommand): ((s: Settings) => void) | { patch: unknown } | null | 'ignore' {
  if (typeof c !== 'object' || c === null) return 'ignore';
  switch (c.cmd) {
    case 'toggleHud':
    case 'openVolumeMixer':
    case 'cableSetupHelp':
    case 'openMicPrivacy':
    case 'quit':
    case 'startRecording':
    case 'stopRecording':
    case 'toggleRecording':
    case 'showRecordings':
    case 'showSettings':
    case 'openVbCable':
    case 'importCornerHud':
    case 'checkForUpdates':
    case 'restartToUpdate': return null;
    case 'patchSettings': return { patch: c.patch };
    case 'setRouting': return isBool(c.on) ? (s) => { s.routingOn = c.on; } : 'ignore';
    case 'setKeypadSwitch': return isBool(c.on) ? (s) => { s.keypadSwitchOn = c.on; } : 'ignore';
    case 'toggleKeypadSwitch': return (s) => { s.keypadSwitchOn = !s.keypadSwitchOn; };
    case 'setMacroKeys': return isBool(c.on) ? (s) => { s.macroKeys = c.on; } : 'ignore';
    case 'toggleHudView': return (s) => { s.hud.view = s.hud.view === 'large' ? 'compact' : 'large'; };
    case 'setOpacity': return isFiniteNumber(c.value) ? (s) => { s.hud.opacity = c.value; } : 'ignore';
    // Choosing a corner or a monitor puts the HUD at that anchor, so a dragged position is dropped.
    case 'setCorner': return c.corner === 'bottom-left' || c.corner === 'bottom-right' ? (s) => { s.hud.corner = c.corner; s.hud.x = null; s.hud.y = null; } : 'ignore';
    case 'setMonitor': return isIndex(c.index) ? (s) => { s.hud.monitor = c.index; s.hud.x = null; s.hud.y = null; } : 'ignore';
    case 'setHudPosition': return isFiniteNumber(c.x) && isFiniteNumber(c.y) && isIndex(c.monitor) ? (s) => { s.hud.x = c.x; s.hud.y = c.y; s.hud.monitor = c.monitor; } : 'ignore';
    case 'showGuide': return isBool(c.show) ? (s) => { s.hud.guide = c.show; } : 'ignore';
    case 'setLoopEnd': return isLoopEnd(c.end) ? (s) => { s.loopEnd = c.end; } : 'ignore';
    case 'setLookAhead': return isBool(c.on) ? null : 'ignore';
    case 'setHoldLatch': return isBool(c.on) ? (s) => { s.holdLatch = c.on; } : 'ignore';
    // Streaming (Go Live).
    case 'goLive': return c.wifiOnly === undefined || isBool(c.wifiOnly) ? null : 'ignore';
    case 'stopLive':
    case 'showLivePanel': return null;
    case 'copyLiveLink': return c.which === undefined || c.which === 'public' || c.which === 'lan' ? null : 'ignore';
    case 'setStream': {
      const change = streamChange(c.stream);
      return change ? (s) => { Object.assign(s.stream, change); } : 'ignore';
    }
    default: return 'ignore';
  }
}
