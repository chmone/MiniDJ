import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Bus } from '../../../src/main/bus';
import { SettingsStore } from '../../../src/main/settingsStore';
import { guardWebContents, throttleLatest, UiLink } from '../../../src/main/windows/uiLink';
import type { AppState } from '../../../src/shared/state';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const OWN_PAGE = 'app://minidj/hud/index.html';

function fakeWindow() {
  const ipc = new EventEmitter();
  const wc = Object.assign(new EventEmitter(), { ipc, sent: [] as [string, unknown][], destroyed: false, url: OWN_PAGE });
  Object.assign(wc, {
    isDestroyed: () => wc.destroyed,
    getURL: () => wc.url,
    send: (channel: string, payload: unknown) => void wc.sent.push([channel, payload]),
  });
  return {
    wc: wc as unknown as WebContents,
    sent: wc.sent,
    states: () => wc.sent.filter(([c]) => c === 'ui:state').map(([, s]) => s as AppState),
    load: () => wc.emit('did-finish-load'),
    ipc: (channel: string, ...args: unknown[]) => ipc.emit(channel, { senderFrame: { url: OWN_PAGE } }, ...args),
    /** A message from a frame showing `url` (null: a frame that is gone). */
    ipcFrom: (url: string | null, channel: string, ...args: unknown[]) => ipc.emit(channel, { senderFrame: url === null ? null : { url } }, ...args),
    navigate: (url: string) => { wc.url = url; },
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

test('messages from a frame that is not a MiniDJ page are ignored', () => {
  const bus = newBus(); const w = fakeWindow();
  const hooks = { moves: 0, ends: 0, menus: 0 };
  new UiLink(bus).attach(w.wc, { dragBy: () => hooks.moves++, dragEnd: () => hooks.ends++, contextMenu: () => hooks.menus++ });
  const dispatched: unknown[] = []; bus.dispatchAction = (ev) => void dispatched.push(ev);
  const commands: unknown[] = []; bus.on('command', (c) => commands.push(c));
  for (const url of ['https://example.com/', 'file:///tmp/x.html', 'app://other/hud/index.html', 'app://minidj', null]) {
    w.ipcFrom(url, 'ui:action', { id: 'high_up', phase: 'down' }); w.ipcFrom(url, 'ui:command', { cmd: 'quit' });
    w.ipcFrom(url, 'ui:dragBy', 1, 1); w.ipcFrom(url, 'ui:dragEnd'); w.ipcFrom(url, 'ui:contextMenu');
  }
  expect(dispatched).toEqual([]); expect(commands).toEqual([]); expect(hooks).toEqual({ moves: 0, ends: 0, menus: 0 });
  w.ipcFrom('app://minidj/guide/index.html', 'ui:command', { cmd: 'quit' }); expect(commands).toEqual([{ cmd: 'quit' }]);
});

test('a window showing a foreign page is not sent the state', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc);
  w.navigate('https://example.com/'); w.load(); bus.command({ cmd: 'toggleHudView' }); vi.advanceTimersByTime(100);
  expect(w.states()).toHaveLength(0);
});

test('a guarded window can neither navigate nor open windows', () => {
  let openHandler: ((d: { url: string }) => { action: string }) | null = null;
  const wc = Object.assign(new EventEmitter(), { setWindowOpenHandler: (h: typeof openHandler) => { openHandler = h; } });
  guardWebContents(wc as unknown as WebContents);
  for (const url of ['https://example.com/', 'file:///tmp/dropped.html', 'app://minidj/guide/index.html']) {
    let prevented = false;
    wc.emit('will-navigate', { preventDefault: () => { prevented = true; } }, url);
    expect(prevented).toBe(true);
  }
  let redirected = false; wc.emit('will-redirect', { preventDefault: () => { redirected = true; } }, 'https://example.com/'); expect(redirected).toBe(true);
  expect(openHandler!({ url: 'https://example.com/' })).toEqual({ action: 'deny' });
});

const keyMsg = (code: string, type = 'keydown') => ({ type, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false });
function keySpy(link: UiLink) {
  const got: [string, unknown, unknown[]][] = [];
  for (const ch of ['ui:key', 'ui:blur']) link.keyChannel.on(ch, (e: { sender: unknown }, ...a: unknown[]) => got.push([ch, e.sender, a]));
  return got;
}

test('key messages from a window are passed on once validated, tagged with the window', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc); const got = keySpy(link);
  w.ipc('ui:key', keyMsg('Numpad8')); w.ipc('ui:key', { ...keyMsg('Numpad8'), junk: 1 }); w.ipc('ui:key', 'x'); w.ipc('ui:key', keyMsg('Numpad8', 'keypress')); w.ipc('ui:blur');
  expect(got).toEqual([['ui:key', w.wc, [keyMsg('Numpad8')]], ['ui:key', w.wc, [keyMsg('Numpad8')]], ['ui:blur', w.wc, []]]);
});

test('key messages from a foreign page are ignored', () => {
  const bus = newBus(); const link = new UiLink(bus); const w = fakeWindow(); link.attach(w.wc); const got = keySpy(link);
  for (const url of ['https://example.com/', 'app://other/x', null]) { w.ipcFrom(url, 'ui:key', keyMsg('Numpad8')); w.ipcFrom(url, 'ui:blur'); }
  expect(got).toEqual([]);
});

test('a window that is hidden, closed or destroyed counts as blurred', () => {
  const bus = newBus(); const link = new UiLink(bus); const got = keySpy(link);
  const owner = new EventEmitter();
  const a = fakeWindow(); link.attach(a.wc, { owner });
  owner.emit('hide'); owner.emit('closed'); a.destroy();
  expect(got.map(([c, s]) => [c, s])).toEqual([['ui:blur', a.wc], ['ui:blur', a.wc], ['ui:blur', a.wc]]);
});

test('columns go at once, unthrottled, only to the windows that ask for them and show a MiniDJ page', () => { // whole-step review, finding 8
  const bus = newBus(); const link = new UiLink(bus);
  const a = fakeWindow(), other = fakeWindow(), foreign = fakeWindow(); (foreign.wc as unknown as { url: string }).url = 'https://example.com/';
  link.attach(a.wc, { columns: true }); link.attach(other.wc); link.attach(foreign.wc, { columns: true });
  const b1 = { first: 0, columnFrames: 480, bands: [1, 1, 1] }, b2 = { first: 480, columnFrames: 480, bands: [2, 2, 2] };
  bus.emit('columns', b1); bus.emit('columns', b2);
  expect(a.sent.filter(([c]) => c === 'ui:columns').map(([, v]) => v)).toEqual([b1, b2]);
  expect(other.sent.some(([c]) => c === 'ui:columns')).toBe(false); expect(foreign.sent.some(([c]) => c === 'ui:columns')).toBe(false);
});
