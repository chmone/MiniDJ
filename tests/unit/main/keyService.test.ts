import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { MOD_ALT, MOD_CTRL, MOD_LETTER, MOD_SHIFT, MOD_WIN, type KeyEvent } from '../../../src/keys/keyIds';
import type { KeyTableEntry } from '../../../src/keys/table';
import { FocusedKeySource } from '../../../src/main/keys/focusedKeySource';
import { KeyService, type KeyServiceOptions, type KeySource } from '../../../src/main/keys/keyService';
import { Bus } from '../../../src/main/bus';
import { SettingsStore } from '../../../src/main/settingsStore';
import type { ActionEvent } from '../../../src/shared/actions';
import type { AppState } from '../../../src/shared/state';

class FakeSource implements KeySource {
  available = true; starts = 0; stops = 0; tables: [KeyTableEntry[], boolean, boolean][] = []; cbs: ((e: KeyEvent) => void)[] = [];
  numLockCbs: ((off: boolean) => void)[] = []; availableCbs: ((available: boolean) => void)[] = [];
  lettersCbs: ((armed: boolean) => void)[] = [];
  start() { this.starts++; } stop() { this.stops++; }
  setTable(t: KeyTableEntry[], on: boolean, letters = false) { this.tables.push([t, on, letters]); }
  onKey(cb: (e: KeyEvent) => void) { this.cbs.push(cb); }
  onNumLock(cb: (off: boolean) => void) { this.numLockCbs.push(cb); }
  onAvailable(cb: (available: boolean) => void) { this.availableCbs.push(cb); }
  onLettersArmed(cb: (armed: boolean) => void) { this.lettersCbs.push(cb); }
  key(key: KeyEvent['key'], down: boolean, timeMs = 0, mods = 0) { for (const cb of this.cbs) cb({ key, down, mods, timeMs }); }
  numLock(off: boolean) { for (const cb of this.numLockCbs) cb(off); }
  setAvailable(available: boolean) { this.available = available; for (const cb of this.availableCbs) cb(available); }
  lettersArmed(a: boolean) { for (const cb of this.lettersCbs) cb(a); }
}
function setup(o?: KeyServiceOptions) {
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-keys-'))); settings.load();
  const bus = new Bus(settings); const actions: ActionEvent[] = []; const commands: unknown[] = []; const log: string[] = [];
  bus.dispatchAction = (ev) => { actions.push(ev); log.push(`${ev.id}:${ev.phase}`); };
  bus.engineCommand = (c) => { commands.push(c); log.push(`cmd:${c.cmd}`); };
  const src = new FakeSource(); const svc = new KeyService(src, bus, settings, o);
  return { settings, bus, actions, commands, log, src, svc };
}

test('start gives the source the table and the switch, and starts it', () => {
  const { src, svc } = setup(); svc.start();
  expect(src.starts).toBe(1); expect(src.tables).toHaveLength(1);
  expect(src.tables[0]![1]).toBe(true); expect(src.tables[0]![0].length).toBeGreaterThan(0);
});

test('a key press and release dispatch the action down and up', () => {
  const { src, svc, actions } = setup(); svc.start();
  src.key('kp:9', true); src.key('kp:9', false);
  expect(actions).toEqual([{ id: 'high_up', phase: 'down' }, { id: 'high_up', phase: 'up' }]);
});

test('presses are ignored while the keypad is off, but a release still lifts a held key', () => {
  const { src, svc, bus, actions } = setup(); svc.start();
  src.key('kp:9', true); actions.length = 0;
  bus.command({ cmd: 'setKeypadSwitch', on: false });
  expect(actions).toEqual([{ id: 'high_up', phase: 'up' }]);
  src.key('kp:9', false); src.key('kp:8', true); src.key('kp:8', false);
  expect(actions).toEqual([{ id: 'high_up', phase: 'up' }]);
});

test('switching the keypad off lifts what is held, then sends the engine releaseAll', () => {
  const { src, svc, bus, log, commands } = setup(); svc.start();
  src.key('kp:9', true); src.key('kp:1', true); log.length = 0;
  bus.command({ cmd: 'setKeypadSwitch', on: false });
  expect(log).toEqual(['high_up:up', 'music_down:up', 'cmd:releaseAll']); expect(commands).toEqual([{ cmd: 'releaseAll' }]);
  log.length = 0; bus.command({ cmd: 'setKeypadSwitch', on: true });
  expect(log).toEqual([]);
});

test('settings changes reach the tracker and the table', () => {
  const { src, svc, bus, actions } = setup(); svc.start();
  bus.command({ cmd: 'setMacroKeys', on: true });
  expect(src.tables).toHaveLength(2); expect(src.tables[1]![0].length).toBeGreaterThan(src.tables[0]![0].length);
  bus.command({ cmd: 'setKeypadSwitch', on: false }); expect(src.tables.at(-1)![1]).toBe(false);
  expect(actions).toEqual([]);
});

test('stop lifts what is held and unsubscribes; start twice does not double the subscriptions', () => {
  const { src, svc, bus, actions, commands } = setup(); svc.start(); svc.start();
  expect(src.starts).toBe(1); expect(bus.listenerCount('settings')).toBe(1);
  src.key('kp:9', true); actions.length = 0;
  svc.stop();
  expect(actions).toEqual([{ id: 'high_up', phase: 'up' }]); expect(commands).toEqual([{ cmd: 'releaseAll' }]);
  expect(src.stops).toBe(1); expect(bus.listenerCount('settings')).toBe(0);
  const tables = src.tables.length; bus.command({ cmd: 'toggleHudView' }); expect(src.tables).toHaveLength(tables);
  src.key('kp:9', true); expect(actions).toHaveLength(1);
});

test('the keys work again after a stop and a start', () => {
  const { src, svc, actions } = setup(); svc.start(); svc.stop(); svc.start(); actions.length = 0;
  src.key('kp:9', true); expect(actions).toEqual([{ id: 'high_up', phase: 'down' }]);
});

// Beyond the brief: Num Lock and availability come from the source (the global keypad).

test('Num Lock coming on lets go of everything held at once; presses wait until it goes off, releases do not', () => {
  const { src, svc, bus, log } = setup(); svc.start();
  src.key('kp:9', true); src.key('kp:1', true); log.length = 0;
  src.numLock(false);
  expect(log).toEqual(['high_up:up', 'music_down:up', 'cmd:releaseAll']);
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: false, armed: false, available: true });
  log.length = 0; src.key('kp:9', false); src.key('kp:8', true); src.key('kp:8', false); src.numLock(false);
  expect(log).toEqual([]);
  src.numLock(true); expect(log).toEqual([]); expect(bus.appState.keypad.armed).toBe(true);
  src.key('kp:8', true); expect(log).toEqual(['high_down:down']);
});

test('with Num Lock on, a Ctrl key still works when macro keys are on, as its table entry ignores Num Lock; nothing else does', () => {
  const { src, svc, bus, log } = setup(); svc.start();
  src.numLock(false); expect(log).toEqual(['cmd:releaseAll']); log.length = 0;
  src.key('kp:9', true, 0, MOD_CTRL); src.key('kp:9', false, 0, MOD_CTRL);
  expect(log).toEqual([]);
  bus.command({ cmd: 'setMacroKeys', on: true });
  src.key('kp:9', true, 0, MOD_CTRL); src.key('kp:9', false, 0, MOD_CTRL); src.key('kp:8', true); src.key('kp:8', false);
  expect(log).toEqual(['high_up:down', 'high_up:up']);
  // With the keypad switched off, not even those.
  log.length = 0; bus.command({ cmd: 'setKeypadSwitch', on: false }); src.key('kp:9', true, 0, MOD_CTRL);
  expect(log).toEqual([]);
});

test('a source that becomes unavailable lets go of everything held at once, and the bus says keys are unavailable', () => {
  const { src, svc, bus, log } = setup(); svc.start();
  const apps: AppState[] = []; bus.on('app', (a: AppState) => apps.push(a));
  src.key('kp:9', true); log.length = 0;
  src.setAvailable(false);
  expect(log).toEqual(['high_up:up', 'cmd:releaseAll']);
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: true, armed: true, available: false });
  expect(apps.map((a) => a.keypad.available)).toEqual([false]);
  log.length = 0; src.key('kp:9', false); src.key('kp:8', true); expect(log).toEqual([]);
  src.setAvailable(true); expect(log).toEqual([]); expect(bus.appState.keypad.available).toBe(true);
  src.key('kp:8', true); expect(log).toEqual(['high_down:down']);
});

test('everything is let go once only, however many reasons come in a row', () => {
  const { src, svc, bus, log } = setup(); svc.start();
  src.key('kp:9', true); log.length = 0;
  bus.command({ cmd: 'setKeypadSwitch', on: false }); src.numLock(false); src.setAvailable(false);
  expect(log).toEqual(['high_up:up', 'cmd:releaseAll']);
});

test('the bus hears what the source says only while the service runs', () => {
  const { src, svc, bus } = setup();
  src.available = false; src.numLock(false);
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: true, armed: true, available: true });
  svc.start(); expect(bus.appState.keypad.available).toBe(false);
  src.setAvailable(true); src.numLock(false); expect(bus.appState.keypad).toMatchObject({ numLockOff: false, available: true });
  svc.stop(); src.numLock(true); src.setAvailable(false);
  expect(bus.appState.keypad).toMatchObject({ numLockOff: false, available: true });
});

test('when the global keypad was asked for but there is no helper, the keypad counts as unavailable and the source given still works', () => {
  const { src, svc, bus, log } = setup({ hookMissing: true }); svc.start();
  expect(bus.appState.keypad).toEqual({ switchOn: true, numLockOff: true, armed: true, available: false });
  src.key('kp:9', true); src.key('kp:9', false);
  expect(log).toEqual(['high_up:down', 'high_up:up']);
});

// Keys held together: the keypad with Ctrl, Alt or Shift held (K1, K2, K4), and two keypad keys at once (K5).

test('with Num Lock off a key works with Ctrl, Alt or Shift held, and not with Win', () => {
  const { src, svc, log } = setup(); svc.start();
  src.key('kp:9', true, 0, MOD_SHIFT); src.key('kp:9', false, 10, MOD_SHIFT);
  src.key('kp:9', true, 20, MOD_CTRL | MOD_ALT); src.key('kp:9', false, 30);
  src.key('kp:9', true, 40, MOD_WIN); src.key('kp:9', false, 50, MOD_WIN);
  expect(log).toEqual(['high_up:down', 'high_up:up', 'high_up:down', 'high_up:up']);
});

test('with Num Lock on only the Ctrl alias works, and only with exactly Ctrl', () => {
  const { src, svc, bus, log } = setup(); svc.start(); bus.command({ cmd: 'setMacroKeys', on: true });
  src.numLock(false); log.length = 0;
  for (const mods of [MOD_SHIFT, MOD_ALT, MOD_CTRL | MOD_SHIFT, MOD_CTRL | MOD_ALT]) { src.key('kp:9', true, 0, mods); src.key('kp:9', false, 0, mods); }
  expect(log).toEqual([]);
  src.key('kp:9', true, 0, MOD_CTRL); src.key('kp:9', false, 0, MOD_CTRL);
  expect(log).toEqual(['high_up:down', 'high_up:up']);
});

test('two keys held together each reach the engine on their own, and Num Lock coming on lets go of both', () => {
  const { src, svc, log } = setup(); svc.start();
  src.key('kp:9', true, 0); src.key('kp:3', true, 10, MOD_SHIFT); src.key('kp:9', false, 900); src.key('kp:3', false, 1000);
  expect(log).toEqual(['high_up:down', 'low_up:down', 'high_up:up', 'low_up:up']);
  log.length = 0; src.key('kp:3', true, 2000); src.key('kp:9', true, 2010, MOD_CTRL); src.numLock(false);
  expect(log).toEqual(['low_up:down', 'high_up:down', 'low_up:up', 'high_up:up', 'cmd:releaseAll']);
});

type Listener = (e: { sender: unknown }, ...args: unknown[]) => void;
test("MiniDJ's own windows follow the hook's rule: Ctrl, Alt and Shift count, Win does not, and two keys work at once", () => {
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-keys-'))); settings.load();
  const bus = new Bus(settings); const log: string[] = [];
  bus.dispatchAction = (ev) => { log.push(`${ev.id}:${ev.phase}`); }; bus.engineCommand = (c) => { log.push(`cmd:${c.cmd}`); };
  const listeners = new Map<string, Listener[]>();
  const ipc = { on(channel: string, l: Listener) { listeners.set(channel, [...(listeners.get(channel) ?? []), l]); return this; } };
  const svc = new KeyService(new FocusedKeySource(ipc, () => 0), bus, settings); svc.start();
  const hud = { name: 'hud' };
  const key = (code: string, type: 'keydown' | 'keyup', held: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean } = {}) => {
    for (const l of listeners.get('ui:key') ?? []) l({ sender: hud }, { type, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...held });
  };
  key('Numpad9', 'keydown', { shiftKey: true }); key('Numpad9', 'keyup', { shiftKey: true });
  key('Numpad9', 'keydown', { ctrlKey: true, altKey: true }); key('Numpad9', 'keyup');
  key('Numpad9', 'keydown', { metaKey: true }); key('Numpad9', 'keyup', { metaKey: true });
  expect(log).toEqual(['high_up:down', 'high_up:up', 'high_up:down', 'high_up:up']);
  log.length = 0; key('Numpad9', 'keydown'); key('Numpad3', 'keydown', { shiftKey: true }); key('Numpad9', 'keyup'); key('Numpad3', 'keyup');
  expect(log).toEqual(['high_up:down', 'low_up:down', 'high_up:up', 'low_up:up']);
});

test('the letter preset goes to the source, armed letters are published, and their keys count whatever Num Lock says', () => {
  const { src, svc, bus, settings, actions } = setup(); settings.update((s) => { s.letterKeys = true; }); svc.start();
  expect(src.tables.at(-1)![2]).toBe(true);
  src.numLock(false); src.key('kp:9', true, 0); expect(actions).toEqual([]); // Num Lock on: a plain keypad key is not taken
  src.lettersArmed(true); expect(bus.appState.keypad.lettersArmed).toBe(true);
  src.key('kp:9', true, 10, MOD_LETTER); expect(actions).toEqual([{ id: 'high_up', phase: 'down' }]); src.key('kp:9', false, 20); expect(actions.at(-1)).toEqual({ id: 'high_up', phase: 'up' });
  src.lettersArmed(false); expect('lettersArmed' in bus.appState.keypad).toBe(false);
});

// Beyond the brief: letter chords through the layers, every press paired with its release in any order, and a
// held chord let go once. The hook marks a chord's press and its release with the letter bit alone (Task 8.1).

test('with Num Lock on, letter chords act as their keys through the * and Enter layers, and every press gets its release in any order', () => {
  const { src, svc, settings, log } = setup(); settings.update((s) => { s.letterKeys = true; }); svc.start();
  src.numLock(false); src.lettersArmed(true); log.length = 0;
  const chord = (key: KeyEvent['key'], down: boolean, timeMs: number) => src.key(key, down, timeMs, MOD_LETTER);
  chord('kp:9', true, 0); chord('kp:3', true, 10); chord('kp:9', false, 20); chord('kp:3', false, 30);
  chord('kp:9', true, 40); chord('kp:3', true, 50); chord('kp:3', false, 60); chord('kp:9', false, 70);
  expect(log).toEqual(['high_up:down', 'low_up:down', 'high_up:up', 'low_up:up', 'high_up:down', 'low_up:down', 'low_up:up', 'high_up:up']);
  // G is * and T is Enter: held, they give the other chords their line, whichever comes up first.
  log.length = 0;
  chord('kp:*', true, 100); chord('kp:9', true, 110); chord('kp:*', false, 120); chord('kp:9', false, 130);
  chord('kp:enter', true, 200); chord('kp:8', true, 210); chord('kp:8', false, 220); chord('kp:enter', false, 230);
  expect(log).toEqual(['high_up_big:down', 'high_up_big:up', 'echo:down', 'echo:up']);
  // T tapped alone is Enter's own action.
  log.length = 0; chord('kp:enter', true, 300); chord('kp:enter', false, 350);
  expect(log).toEqual(['filter_toggle:down', 'filter_toggle:up']);
});

test('a held letter chord is let go once: at once when Num Lock comes on, or by its own release when the switch goes off with Num Lock on', () => {
  const { src, svc, bus, settings, log } = setup(); settings.update((s) => { s.letterKeys = true; }); svc.start(); src.lettersArmed(true);
  src.key('kp:9', true, 0, MOD_LETTER); src.numLock(false); src.key('kp:9', false, 10, MOD_LETTER);
  expect(log).toEqual(['high_up:down', 'high_up:up', 'cmd:releaseAll']);
  // The hook lets go of held chords itself when the switch goes off; after that no chord is taken.
  log.length = 0; src.key('kp:9', true, 20, MOD_LETTER); bus.command({ cmd: 'setKeypadSwitch', on: false }); src.key('kp:9', false, 30, MOD_LETTER);
  src.key('kp:9', true, 40, MOD_LETTER); src.key('kp:9', false, 50, MOD_LETTER);
  expect(log).toEqual(['high_up:down', 'high_up:up']);
});

test('the letter preset follows the settings, and a stopped service forgets that the letters were armed', () => {
  const { src, svc, bus } = setup(); svc.start();
  expect(src.tables.at(-1)![2]).toBe(false);
  bus.command({ cmd: 'patchSettings', patch: { letterKeys: true } }); expect(src.tables.at(-1)![2]).toBe(true);
  src.lettersArmed(true); svc.stop(); src.lettersArmed(true); expect(bus.appState.keypad.lettersArmed).toBe(true); // the bus hears nothing while stopped
  svc.start(); expect('lettersArmed' in bus.appState.keypad).toBe(false);
  bus.command({ cmd: 'patchSettings', patch: { letterKeys: false } }); expect(src.tables.at(-1)![2]).toBe(false);
});
