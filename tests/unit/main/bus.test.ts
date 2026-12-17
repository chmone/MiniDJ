import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_ACTIONS, Bus, ENGINE_STALE_MS, type AppCommand } from '../../../src/main/bus';
import { SettingsStore } from '../../../src/main/settingsStore';
import type { AppState } from '../../../src/shared/state';
import type { Settings } from '../../../src/shared/settings';
import type { EngineState } from '../../../src/shared/state';
import { DEFAULT_STREAM, LIVE_OFF } from '../../../src/shared/stream';

/** Just enough of a WebContents for the bus: its ipc emitter, its own events and send. */
function fakeEngine() {
  const ipc = new EventEmitter();
  const wc = Object.assign(new EventEmitter(), { ipc, sent: [] as [string, unknown][], destroyed: false });
  const api = Object.assign(wc, {
    isDestroyed: () => wc.destroyed,
    send: (channel: string, payload: unknown) => void wc.sent.push([channel, payload]),
  });
  return {
    wc: api as unknown as WebContents,
    state: (s: EngineState) => ipc.emit('engine:state', {}, s),
    segment: (s: unknown) => ipc.emit('engine:segment', {}, s),
    emit: (event: string) => wc.emit(event),
    ipc: (channel: string, ...args: unknown[]) => ipc.emit(channel, {}, ...args),
    destroy: () => { wc.destroyed = true; wc.emit('destroyed'); },
  };
}

const state = (seq: number): EngineState => ({
  seq,
  audioFlowing: true,
  input: { status: 'ok', label: 'Cable', fillMs: 80, underruns: 0 },
  music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] },
});

const sentOf = (e: ReturnType<typeof fakeEngine>) => (e.wc as unknown as { sent: [string, unknown][] }).sent;

const testStore = () => new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-bus-')));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('the stale limit is three seconds', () => expect(ENGINE_STALE_MS).toBe(3000));

test('an engine that stops reporting is no longer flowing, and a new state restores it', () => {
  const bus = new Bus(testStore());
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  const events: (EngineState | null)[] = [];
  bus.on('engine', (s: EngineState | null) => events.push(s));
  expect(bus.engineState).toBeNull();
  e.state(state(1));
  expect(bus.engineState!.audioFlowing).toBe(true);
  expect(events).toHaveLength(1);
  vi.advanceTimersByTime(2900);
  expect(bus.engineState!.audioFlowing).toBe(true);
  vi.advanceTimersByTime(200);
  expect(bus.engineState!.audioFlowing).toBe(false);
  expect(bus.engineState!.seq).toBe(1);
  expect(events).toHaveLength(2);
  expect(events[1]!.audioFlowing).toBe(false);
  vi.advanceTimersByTime(10000);
  expect(events).toHaveLength(2);
  e.state(state(2));
  expect(bus.engineState!.audioFlowing).toBe(true);
  expect(events).toHaveLength(3);
});

test('an unresponsive engine window counts as stale at once', () => {
  const bus = new Bus(testStore());
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  const events: (EngineState | null)[] = [];
  e.state(state(1));
  bus.on('engine', (s: EngineState | null) => events.push(s));
  e.emit('unresponsive');
  expect(bus.engineState!.audioFlowing).toBe(false);
  expect(events).toHaveLength(1);
  vi.advanceTimersByTime(5000);
  expect(events).toHaveLength(1);
  e.state(state(2));
  expect(bus.engineState!.audioFlowing).toBe(true);
});

test('the engine event says whether its state is one forced by a stale engine', () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc);
  const seen: [boolean | null, boolean][] = [];
  bus.on('engine', (s: EngineState | null, stale: boolean) => seen.push([s ? s.audioFlowing : null, stale]));
  e.state(state(1)); vi.advanceTimersByTime(3100); e.state(state(2)); e.emit('unresponsive'); e.destroy();
  expect(seen).toEqual([[true, false], [false, true], [true, false], [false, true], [null, false]]);
});

test('the watchdog stops with the engine window', () => {
  const bus = new Bus(testStore());
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  e.state(state(1));
  e.destroy();
  expect(bus.engineState).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

function appBus() {
  const store = testStore();
  const bus = new Bus(store);
  const commands: AppCommand[] = []; const settings: Settings[] = []; const apps: AppState[] = [];
  bus.on('command', (c: AppCommand) => commands.push(c));
  bus.on('settings', (s: Settings) => settings.push(s));
  bus.on('app', (a: AppState) => apps.push(a));
  return { store, bus, commands, settings, apps };
}

test('the app state is built from the settings and the engine state', () => {
  const { bus } = appBus();
  expect(bus.appState).toEqual({
    engine: null, mode: 'music',
    keypad: { switchOn: true, numLockOff: true, armed: true, available: true },
    hud: { view: 'large', opacity: 0.94 }, source: { label: 'MUSIC' },
    routing: { cable: 'off', holding: false, apps: [], problem: null },
    live: { status: 'off', url: null, lanUrl: null, listeners: 0, problem: null },
    stream: { kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' },
  });
  const e = fakeEngine(); bus.attachEngine(e.wc); e.state(state(4));
  expect(bus.appState.engine!.seq).toBe(4);
  bus.command({ cmd: 'setKeypadSwitch', on: false });
  expect(bus.appState.keypad).toEqual({ switchOn: false, numLockOff: true, armed: false, available: true });
});

test('an engine that stopped is in the app state while it is so, and each change is broadcast once', () => {
  const { bus, apps } = appBus();
  expect(bus.appState.engineStopped).toBeUndefined();
  bus.setEngineStopped(true); bus.setEngineStopped(true);
  expect(bus.appState.engineStopped).toBe(true); expect(apps).toHaveLength(1); expect(apps[0]!.engineStopped).toBe(true);
  bus.setEngineStopped(false);
  expect(bus.appState.engineStopped).toBeUndefined(); expect(apps).toHaveLength(2);
});

test('settings commands update the store and emit command, settings and app', () => {
  const { store, bus, commands, settings, apps } = appBus();
  bus.command({ cmd: 'toggleKeypadSwitch' });
  expect(store.get().keypadSwitchOn).toBe(false);
  expect(commands).toEqual([{ cmd: 'toggleKeypadSwitch' }]); expect(settings).toHaveLength(1); expect(apps).toHaveLength(1);
  expect(settings[0]!.keypadSwitchOn).toBe(false); expect(apps[0]!.keypad.switchOn).toBe(false);
  bus.command({ cmd: 'toggleKeypadSwitch' }); expect(store.get().keypadSwitchOn).toBe(true);
  bus.command({ cmd: 'setMacroKeys', on: true }); expect(store.get().macroKeys).toBe(true);
  bus.command({ cmd: 'toggleHudView' }); expect(store.get().hud.view).toBe('compact'); expect(bus.appState.hud.view).toBe('compact');
  bus.command({ cmd: 'toggleHudView' }); expect(store.get().hud.view).toBe('large');
  bus.command({ cmd: 'setOpacity', value: 0.5 }); expect(bus.appState.hud.opacity).toBe(0.5);
  bus.command({ cmd: 'setOpacity', value: 7 }); expect(store.get().hud.opacity).toBe(1);
  bus.command({ cmd: 'setCorner', corner: 'bottom-left' }); expect(store.get().hud.corner).toBe('bottom-left');
  bus.command({ cmd: 'setMonitor', index: 2 }); expect(store.get().hud.monitor).toBe(2);
  bus.command({ cmd: 'showGuide', show: false }); expect(store.get().hud.guide).toBe(false);
  expect(commands).toHaveLength(10); expect(settings).toHaveLength(10); expect(apps).toHaveLength(10);
});

test('toggleHud and quit are only announced', () => {
  const { store, bus, commands, settings, apps } = appBus();
  const before = store.get();
  bus.command({ cmd: 'toggleHud' }); bus.command({ cmd: 'quit' });
  expect(commands).toEqual([{ cmd: 'toggleHud' }, { cmd: 'quit' }]);
  expect(settings).toHaveLength(0); expect(apps).toHaveLength(0); expect(store.get()).toEqual(before);
});

test('app is emitted after every engine event, including stale and lost', () => {
  const { bus, apps } = appBus();
  const e = fakeEngine(); bus.attachEngine(e.wc);
  e.state(state(1)); expect(apps).toHaveLength(1); expect(apps[0]!.engine!.audioFlowing).toBe(true);
  vi.advanceTimersByTime(3100); expect(apps).toHaveLength(2); expect(apps[1]!.engine!.audioFlowing).toBe(false);
  e.destroy(); expect(apps).toHaveLength(3); expect(apps[2]!.engine).toBeNull();
});

test('commands with a wrong-typed payload, or unknown or non-object commands, change and emit nothing', () => {
  const { store, bus, commands, settings, apps } = appBus();
  store.update((x) => { x.keypadSwitchOn = false; x.macroKeys = true; x.hud.view = 'compact'; x.hud.opacity = 0.5; x.hud.corner = 'bottom-left'; x.hud.monitor = 2; x.hud.guide = false; });
  const before = store.get();
  const bad: unknown[] = [
    { cmd: 'setKeypadSwitch', on: 'yes' }, { cmd: 'setKeypadSwitch' }, { cmd: 'setMacroKeys', on: 1 },
    { cmd: 'setOpacity', value: 'x' }, { cmd: 'setOpacity', value: NaN }, { cmd: 'setOpacity', value: Infinity }, { cmd: 'setOpacity' },
    { cmd: 'setCorner', corner: 'top' }, { cmd: 'setCorner', corner: 3 },
    { cmd: 'setMonitor', index: 'a' }, { cmd: 'setMonitor', index: 1.5 }, { cmd: 'setMonitor', index: -1 },
    { cmd: 'showGuide', show: 'no' }, { cmd: 'showGuide' },
    null, undefined, 'quit', 5, { cmd: 'explode' }, {},
  ];
  for (const c of bad) expect(() => bus.command(c as AppCommand)).not.toThrow();
  expect(store.get()).toEqual(before);
  expect(commands).toHaveLength(0); expect(settings).toHaveLength(0); expect(apps).toHaveLength(0);
  bus.command({ cmd: 'setOpacity', value: 7 }); expect(store.get().hud.opacity).toBe(1);
});

test('a command that changes nothing is announced but not saved or broadcast', () => {
  const { bus, commands, settings, apps } = appBus();
  bus.command({ cmd: 'setOpacity', value: 0.94 }); bus.command({ cmd: 'showGuide', show: true });
  expect(commands).toHaveLength(2); expect(settings).toHaveLength(0); expect(apps).toHaveLength(0);
});

test('settings and app are emitted before command, and command listeners see the new settings', () => {
  const { store, bus } = appBus();
  const order: string[] = [];
  bus.on('settings', () => order.push('settings')); bus.on('app', () => order.push('app'));
  bus.on('command', () => order.push(`command:${store.get().macroKeys}`));
  bus.command({ cmd: 'setMacroKeys', on: true });
  expect(order).toEqual(['settings', 'app', 'command:true']);
});

test('setHudPosition saves where the HUD was dragged, and only finite coordinates', () => {
  const { store, bus, settings } = appBus();
  bus.command({ cmd: 'setHudPosition', x: 100, y: -20, monitor: 1 });
  expect(store.get().hud).toMatchObject({ x: 100, y: -20, monitor: 1 }); expect(settings).toHaveLength(1);
  for (const bad of [{ x: NaN, y: 0, monitor: 0 }, { x: 0, y: Infinity, monitor: 0 }, { x: '1', y: 0, monitor: 0 }, { x: 0, y: 0, monitor: -1 }, { x: 0, y: 0, monitor: 0.5 }, { x: 0, y: 0 }]) {
    bus.command({ cmd: 'setHudPosition', ...bad } as AppCommand);
  }
  expect(store.get().hud).toMatchObject({ x: 100, y: -20, monitor: 1 }); expect(settings).toHaveLength(1);
});

test('setRouting switches routing on and off, and only with a boolean', () => {
  const { store, bus, commands, settings } = appBus();
  expect(store.get().routingOn).toBe(true);
  bus.command({ cmd: 'setRouting', on: false }); expect(store.get().routingOn).toBe(false);
  for (const bad of [{ on: 'no' }, { on: 1 }, {}]) bus.command({ cmd: 'setRouting', ...bad } as unknown as AppCommand);
  expect(store.get().routingOn).toBe(false); expect(settings).toHaveLength(1); expect(commands).toHaveLength(1);
  bus.command({ cmd: 'setRouting', on: true }); expect(store.get().routingOn).toBe(true);
});

test('the routing commands that open things are only announced', () => {
  const { store, bus, commands, settings } = appBus();
  const before = store.get();
  bus.command({ cmd: 'openVolumeMixer' }); bus.command({ cmd: 'cableSetupHelp' }); bus.command({ cmd: 'openMicPrivacy' });
  expect(commands.map((c) => c.cmd)).toEqual(['openVolumeMixer', 'cableSetupHelp', 'openMicPrivacy']);
  expect(settings).toHaveLength(0); expect(store.get()).toEqual(before);
});

test('the app no longer installs the cable itself: installCable is not a command', () => {
  const { store, bus, commands, settings, apps } = appBus();
  const before = store.get();
  bus.command({ cmd: 'installCable' } as unknown as AppCommand);
  expect(commands).toHaveLength(0); expect(settings).toHaveLength(0); expect(apps).toHaveLength(0); expect(store.get()).toEqual(before);
});

test('the routing state is part of the app state, and the first routed app names the source', () => {
  const { bus, apps } = appBus();
  bus.setRouting({ cable: 'on', holding: true, apps: ['Spotify.exe', 'chrome.exe'], problem: null });
  expect(apps).toHaveLength(1);
  expect(bus.appState.routing).toEqual({ cable: 'on', holding: true, apps: ['Spotify.exe', 'chrome.exe'], problem: null });
  expect(bus.appState.source.label).toBe('SPOTIFY');
  bus.setRouting({ cable: 'on', holding: true, apps: ['Spotify.exe', 'chrome.exe'], problem: null });
  expect(apps).toHaveLength(1);
  bus.setRouting({ cable: 'on', holding: true, apps: ['foobar2000'], problem: null }); expect(bus.appState.source.label).toBe('FOOBAR2000');
  bus.setRouting({ cable: 'off', holding: false, apps: [], problem: 'no-cable' }); expect(bus.appState.source.label).toBe('MUSIC');
  expect(apps).toHaveLength(3);
});

test('what the key source says about Num Lock and availability is part of the app state, and announced when it changes', () => {
  const { bus, apps } = appBus();
  bus.setKeypad({ numLockOff: false, available: true });
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: false, armed: false, available: true });
  bus.setKeypad({ numLockOff: false, available: true }); expect(apps).toHaveLength(1);
  bus.setKeypad({ numLockOff: true, available: false });
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: true, armed: true, available: false });
  bus.command({ cmd: 'setKeypadSwitch', on: false });
  expect(bus.appState.keypad).toEqual({ switchOn: false, numLockOff: true, armed: false, available: false });
  expect(apps.map((a) => a.keypad)).toEqual([
    { switchOn: true, numLockOff: false, armed: false, available: true },
    { switchOn: true, numLockOff: true, armed: true, available: false },
    { switchOn: false, numLockOff: true, armed: false, available: false },
  ]);
});

test('the letter keys being armed shows in the keypad state, and only while they are', () => {
  const bus = new Bus(testStore()); bus.setKeypad({ numLockOff: false, available: true, lettersArmed: true }); expect(bus.appState.keypad).toMatchObject({ lettersArmed: true, numLockOff: false });
  bus.setKeypad({ numLockOff: false, available: true, lettersArmed: false }); expect('lettersArmed' in bus.appState.keypad).toBe(false);
});

test('choosing a corner or a monitor drops the dragged position, so the HUD goes to the anchor', () => {
  const { store, bus } = appBus();
  bus.command({ cmd: 'setHudPosition', x: 100, y: 200, monitor: 0 });
  bus.command({ cmd: 'setCorner', corner: 'bottom-left' }); expect(store.get().hud).toMatchObject({ x: null, y: null, corner: 'bottom-left' });
  bus.command({ cmd: 'setHudPosition', x: 100, y: 200, monitor: 0 });
  bus.command({ cmd: 'setMonitor', index: 1 }); expect(store.get().hud).toMatchObject({ x: null, y: null, monitor: 1 });
});
test('setLoopEnd and setHoldLatch change the settings, and only with good values', () => {
  const { store, bus, settings } = appBus();
  bus.command({ cmd: 'setLoopEnd', end: 'continue' }); expect(store.get().loopEnd).toBe('continue');
  bus.command({ cmd: 'setHoldLatch', on: true }); expect(store.get().holdLatch).toBe(true);
  for (const bad of [{ cmd: 'setLoopEnd', end: 'sometimes' }, { cmd: 'setLoopEnd' }, { cmd: 'setHoldLatch', on: 'yes' }, { cmd: 'setHoldLatch' }]) bus.command(bad as unknown as AppCommand);
  expect(store.get()).toMatchObject({ loopEnd: 'continue', holdLatch: true }); expect(settings).toHaveLength(2);
  bus.command({ cmd: 'setLoopEnd', end: 'rejoin' }); expect(store.get().loopEnd).toBe('rejoin');
});

test('a settings patch changes the settings and says so; one that would not be kept exactly is ignored whole', () => { // Review Focus 2
  const store = testStore(); const bus = new Bus(store); const seen: string[] = []; for (const ev of ['settings', 'app', 'command']) bus.on(ev, () => seen.push(ev));
  bus.command({ cmd: 'patchSettings', patch: { hud: { opacity: 0.5 }, steps: { eqDb: 3 } } });
  expect(seen).toEqual(['settings', 'app', 'command']); expect(store.get().hud.opacity).toBe(0.5); expect(store.get().steps.eqDb).toBe(3); expect(bus.currentSettings).toEqual(store.get());
  seen.length = 0;
  bus.command({ cmd: 'patchSettings', patch: { hud: { opacity: 7 } } }); bus.command({ cmd: 'patchSettings', patch: { version: 3 } } as never); bus.command({ cmd: 'patchSettings' } as never);
  expect(seen).toEqual([]); expect(store.get().hud.opacity).toBe(0.5);
});
test('the record key toggles recording and never reaches the engine', () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c));
  bus.dispatchAction({ id: 'record_toggle', phase: 'down' }); bus.dispatchAction({ id: 'record_toggle', phase: 'up' }); bus.dispatchAction({ id: 'high_up', phase: 'down' });
  expect(commands).toEqual([{ cmd: 'toggleRecording' }]); expect(APP_ACTIONS).toEqual({ record_toggle: { cmd: 'toggleRecording' } });
  expect(sentOf(e)).toEqual([['engine:action', { id: 'high_up', phase: 'down' }]]);
});
test('recording chunks from the engine are passed on with their session; anything malformed is dropped', () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const got: [number, number][] = []; bus.on('record', (id: number, b: Uint8Array) => got.push([id, b.length]));
  e.ipc('engine:record', 3, new Uint8Array(8)); e.ipc('engine:record', 0, new Uint8Array(8)); e.ipc('engine:record', 1.5, new Uint8Array(8)); e.ipc('engine:record', 3, [1, 2]); e.ipc('engine:record', 3);
  expect(got).toEqual([[3, 8]]);
});
test("the engine's device lists are kept and passed on when they change, and forgotten when the engine goes", () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const got: unknown[] = []; bus.on('devices', (d) => got.push(d));
  const d = { inputs: ['CABLE Output (VB-Audio Virtual Cable)'], outputs: ['Speakers (Realtek)'], outputMissing: false, outputFailed: false, inUse: 'CABLE Output (VB-Audio Virtual Cable)' };
  expect(bus.devices).toBeNull(); e.ipc('engine:devices', d); e.ipc('engine:devices', { ...d }); e.ipc('engine:devices', { inputs: 'x' });
  expect(got).toEqual([d]); expect(bus.devices).toEqual(d);
  e.destroy(); expect(bus.devices).toBeNull(); expect(got).toEqual([d, null]);
});
test("the app state never carries the input device's name, though the main process hears it", () => { // the whole-step review, M-5
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const apps: AppState[] = []; bus.on('app', (s: AppState) => apps.push(s));
  const named = { ...state(1), input: { ...state(1).input, label: "Headset (Chris's AirPods)" } }; e.state(named);
  expect(bus.engineState!.input.label).toBe("Headset (Chris's AirPods)");
  expect(bus.appState.engine!.input).toEqual({ status: 'ok', fillMs: 80, underruns: 0 }); expect(apps.at(-1)!.engine!.input).not.toHaveProperty('label');
  expect(JSON.stringify([bus.appState, ...apps])).not.toContain('Chris');
});
test('the recording state joins the app state once the recorder has said it', () => {
  const bus = new Bus(testStore()); const apps: AppState[] = []; bus.on('app', (s: AppState) => apps.push(s));
  expect(bus.appState.record).toBeUndefined(); const r = { on: true, seconds: 3, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null };
  bus.setRecord(r); bus.setRecord({ ...r }); expect(apps).toHaveLength(1); expect(bus.appState.record).toEqual(r);
});
test('the new commands are announced', () => {
  const bus = new Bus(testStore()); const commands: string[] = []; bus.on('command', (c: AppCommand) => commands.push(c.cmd));
  const cmds = ['startRecording', 'stopRecording', 'toggleRecording', 'showRecordings', 'showSettings', 'openVbCable', 'importCornerHud'] as const;
  for (const cmd of cmds) bus.command({ cmd }); expect(commands).toEqual([...cmds]);
});

// Streaming (Go Live): the stream settings, the live state, the commands and the engine's segments.
test('setStream changes the stream settings, and anything malformed in it ignores the whole command', () => {
  const store = testStore(); const bus = new Bus(store);
  const commands: AppCommand[] = []; const settings: Settings[] = [];
  bus.on('command', (c: AppCommand) => commands.push(c)); bus.on('settings', (s: Settings) => settings.push(s));
  bus.command({ cmd: 'setStream', stream: { kbps: 320, cap: 7, lan: true, dj: ' DJ\u0007 Kat ' } });
  expect(store.get().stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect(bus.appState.stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect([settings.length, commands.length]).toEqual([1, 1]);
  for (const stream of [{ kbps: 510 }, { cap: 0 }, { cap: 101 }, { cap: 1.5 }, { lan: 'yes' }, { dj: '   ' }, { dj: 'x'.repeat(41) }, { dj: 5 }, { nope: 1 }, { kbps: 128, cap: 'x' }, null, [], 'x']) {
    bus.command({ cmd: 'setStream', stream } as never);
  }
  expect(store.get().stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect([settings.length, commands.length]).toEqual([1, 1]);
});
test('the Go Live commands are announced and change no setting; a malformed one is ignored', () => {
  const store = testStore(); const bus = new Bus(store); const before = store.get();
  const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c));
  const good: AppCommand[] = [{ cmd: 'goLive' }, { cmd: 'goLive', wifiOnly: true }, { cmd: 'stopLive' }, { cmd: 'showLivePanel' }, { cmd: 'copyLiveLink' }, { cmd: 'copyLiveLink', which: 'public' }, { cmd: 'copyLiveLink', which: 'lan' }];
  for (const c of good) bus.command(c);
  for (const c of [{ cmd: 'goLive', wifiOnly: 'yes' }, { cmd: 'copyLiveLink', which: 'both' }]) bus.command(c as never);
  expect(commands).toEqual(good); expect(store.get()).toEqual(before);
});
test('the live state is part of the app state, and a change of it is announced once', () => {
  const bus = new Bus(testStore()); const apps: AppState[] = []; bus.on('app', (a: AppState) => apps.push(a));
  expect(bus.appState.live).toEqual(LIVE_OFF); expect(bus.appState.stream).toEqual(DEFAULT_STREAM);
  const live = { status: 'live' as const, url: 'https://a-b.trycloudflare.com', lanUrl: null, listeners: 2, problem: null };
  bus.setLive(live); bus.setLive({ ...live });
  expect(apps).toHaveLength(1); expect(apps[0]!.live).toEqual(live);
  live.listeners = 9; expect(bus.appState.live!.listeners).toBe(2);
});
test("the engine's segments are passed on as 'segment', only from the engine attached now", () => {
  const bus = new Bus(testStore()); const a = fakeEngine(); const b = fakeEngine(); const got: unknown[] = [];
  bus.on('segment', (s: unknown) => got.push(s));
  bus.attachEngine(a.wc); a.segment({ epoch: 1 }); bus.attachEngine(b.wc); a.segment({ epoch: 2 }); b.segment({ epoch: 3 });
  expect(got).toEqual([{ epoch: 1 }, { epoch: 3 }]);
});

test('the update commands are only announced', () => {
  const store = testStore(); const bus = new Bus(store); const seen: AppCommand[] = []; let settings = 0;
  bus.on('command', (c: AppCommand) => seen.push(c)); bus.on('settings', () => { settings++; });
  const before = store.get();
  bus.command({ cmd: 'checkForUpdates' }); bus.command({ cmd: 'restartToUpdate' });
  expect(seen).toEqual([{ cmd: 'checkForUpdates' }, { cmd: 'restartToUpdate' }]); expect(settings).toBe(0); expect(store.get()).toEqual(before);
});
test('setLookAhead is announced and changes no setting; a malformed one is ignored', () => {
  const bus = new Bus(testStore()); const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c)); const before = bus.currentSettings;
  bus.command({ cmd: 'setLookAhead', on: true }); bus.command({ cmd: 'setLookAhead', on: 'yes' } as never);
  expect(commands).toEqual([{ cmd: 'setLookAhead', on: true }]); expect(bus.currentSettings).toEqual(before);
});

test('columns from the attached engine are checked and passed on; others are dropped', () => {
  const bus = new Bus(testStore());
  const got: unknown[] = []; bus.on('columns', (b) => got.push(b)); const a = fakeEngine(); bus.attachEngine(a.wc);
  const b = { first: 0, columnFrames: 480, bands: [1, 2, 3] }; a.ipc('engine:columns', b); a.ipc('engine:columns', { ...b, bands: [1, 2] });
  const n = fakeEngine(); bus.attachEngine(n.wc); a.ipc('engine:columns', b); expect(got).toEqual([b]);
});
