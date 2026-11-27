import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Bus } from '../../../src/main/bus';
import { SettingsStore } from '../../../src/main/settingsStore';
import { throttleLatest, UiLink } from '../../../src/main/windows/uiLink';
import type { AppState } from '../../../src/shared/state';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fakeWindow() {
  const ipc = new EventEmitter();
  const wc = Object.assign(new EventEmitter(), { ipc, sent: [] as [string, unknown][], destroyed: false });
  Object.assign(wc, {
    isDestroyed: () => wc.destroyed,
    send: (channel: string, payload: unknown) => void wc.sent.push([channel, payload]),
  });
  return {
    wc: wc as unknown as WebContents,
    sent: wc.sent,
    states: () => wc.sent.filter(([c]) => c === 'ui:state').map(([, s]) => s as AppState),
    load: () => wc.emit('did-finish-load'),
    ipc: (channel: string, ...args: unknown[]) => ipc.emit(channel, {}, ...args),
    destroy: () => { wc.destroyed = true; wc.emit('destroyed'); },
  };
}

const newBus = () => new Bus(new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-ui-'))));

test('throttleLatest sends at once, then at most once per interval, and always the latest value', () => {
  const got: number[] = [];
  const t = throttleLatest((v: number) => got.push(v), 33);
  t(1); expect(got).toEqual([1]);
  t(2); t(3); t(4); expect(got).toEqual([1]);
  vi.advanceTimersByTime(32); expect(got).toEqual([1]);
  vi.advanceTimersByTime(1); expect(got).toEqual([1, 4]);
  vi.advanceTimersByTime(100); expect(got).toEqual([1, 4]);
  t(5); expect(got).toEqual([1, 4, 5]);
  t(6); t.cancel(); vi.advanceTimersByTime(100); expect(got).toEqual([1, 4, 5]);
});

test('a window gets the state at once when it loads, and the latest state after a burst', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc);
  w.load(); expect(w.states()).toHaveLength(1); expect(w.states()[0]!.keypad.switchOn).toBe(true);
  bus.command({ cmd: 'setKeypadSwitch', on: false }); bus.command({ cmd: 'setKeypadSwitch', on: true }); bus.command({ cmd: 'setKeypadSwitch', on: false });
  vi.advanceTimersByTime(100);
  expect(w.states().length).toBeLessThanOrEqual(3);
  expect(w.states().at(-1)!.keypad.switchOn).toBe(false);
});

test('every attached window is sent the state, and a closed one is dropped', () => {
  const bus = newBus(); const link = new UiLink(bus); const a = fakeWindow(); const b = fakeWindow(); link.attach(a.wc); link.attach(b.wc);
  bus.command({ cmd: 'toggleHudView' }); expect(a.states()).toHaveLength(1); expect(b.states()).toHaveLength(1);
  b.destroy(); vi.advanceTimersByTime(100); bus.command({ cmd: 'toggleHudView' });
  expect(a.states()).toHaveLength(2); expect(b.states()).toHaveLength(1);
});

test('only well-formed actions reach the engine', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc);
  const dispatched: unknown[] = []; bus.dispatchAction = (ev) => void dispatched.push(ev);
  for (const bad of [null, 'high_up', { id: 'explode', phase: 'down' }, { id: 'high_up', phase: 'sideways' }, { id: 'high_up' }, { id: ['high_up'], phase: 'down' }]) w.ipc('ui:action', bad);
  expect(dispatched).toEqual([]);
  w.ipc('ui:action', { id: 'high_up', phase: 'down', extra: 1 });
  expect(dispatched).toEqual([{ id: 'high_up', phase: 'down' }]);
});

test('commands go to the bus, which validates them', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc);
  const commands: unknown[] = []; bus.on('command', (c) => commands.push(c));
  w.ipc('ui:command', { cmd: 'showGuide', show: false }); w.ipc('ui:command', { cmd: 'explode' }); w.ipc('ui:command', 7);
  expect(commands).toEqual([{ cmd: 'showGuide', show: false }]);
});

test('drags and the context menu reach only the hooks of the window that sent them, with finite numbers only', () => {
  const bus = newBus(); const link = new UiLink(bus); const a = fakeWindow(); const b = fakeWindow();
  const moves: [string, number, number][] = []; const ends: string[] = []; const menus: string[] = [];
  link.attach(a.wc, { dragBy: (dx, dy) => moves.push(['a', dx, dy]), dragEnd: () => ends.push('a'), contextMenu: () => menus.push('a') });
  link.attach(b.wc);
  a.ipc('ui:dragBy', 3, -4); a.ipc('ui:dragBy', NaN, 1); a.ipc('ui:dragBy', 1, Infinity); a.ipc('ui:dragBy', '1', 2); a.ipc('ui:dragBy', 1);
  b.ipc('ui:dragBy', 5, 5); b.ipc('ui:dragEnd'); b.ipc('ui:contextMenu');
  a.ipc('ui:dragEnd'); a.ipc('ui:contextMenu');
  expect(moves).toEqual([['a', 3, -4]]); expect(ends).toEqual(['a']); expect(menus).toEqual(['a']);
});

test('the loaded hook runs each time the page loads', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); let loads = 0;
  link.attach(w.wc, { loaded: () => loads++ }); w.load(); w.load(); expect(loads).toBe(2);
});
