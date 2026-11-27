import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { KeyEvent } from '../../../src/keys/keyIds';
import type { KeyTableEntry } from '../../../src/keys/table';
import { KeyService, type KeySource } from '../../../src/main/keys/keyService';
import { Bus } from '../../../src/main/bus';
import { SettingsStore } from '../../../src/main/settingsStore';
import type { ActionEvent } from '../../../src/shared/actions';

class FakeSource implements KeySource {
  available = true; starts = 0; stops = 0; tables: [KeyTableEntry[], boolean][] = []; cbs: ((e: KeyEvent) => void)[] = [];
  start() { this.starts++; } stop() { this.stops++; }
  setTable(t: KeyTableEntry[], on: boolean) { this.tables.push([t, on]); }
  onKey(cb: (e: KeyEvent) => void) { this.cbs.push(cb); }
  onNumLock() {}
  key(key: KeyEvent['key'], down: boolean, timeMs = 0) { for (const cb of this.cbs) cb({ key, down, mods: 0, timeMs }); }
}
function setup() {
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-keys-'))); settings.load();
  const bus = new Bus(settings); const actions: ActionEvent[] = []; const commands: unknown[] = []; const log: string[] = [];
  bus.dispatchAction = (ev) => { actions.push(ev); log.push(`${ev.id}:${ev.phase}`); };
  bus.engineCommand = (c) => { commands.push(c); log.push(`cmd:${c.cmd}`); };
  const src = new FakeSource(); const svc = new KeyService(src, bus, settings);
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
