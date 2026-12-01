import { EventEmitter } from 'node:events'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

interface Win extends EventEmitter { destroyed: boolean; minimised: boolean; focused: number; url: string; sent: [string, unknown][]; webContents: EventEmitter; destroy(): void }
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class BrowserWindow extends EventEmitter {
    static made: BrowserWindow[] = [];
    destroyed = false; minimised = false; focused = 0; url = ''; readonly sent: [string, unknown][] = [];
    readonly webContents = Object.assign(new EventEmitter(), { send: (c: string, p: unknown) => void this.sent.push([c, p]), isDestroyed: () => this.destroyed, getURL: () => this.url });
    constructor(readonly options: Record<string, unknown>) { super(); BrowserWindow.made.push(this); }
    removeMenu() {} loadURL(u: string) { this.url = u; return Promise.resolve(); } isDestroyed() { return this.destroyed; } isMinimized() { return this.minimised; }
    restore() { this.minimised = false; } show() {} focus() { this.focused++; } destroy() { this.destroyed = true; this.emit('closed'); }
  }
  return { BrowserWindow };
});
const FakeWin = ((await import('electron')) as unknown as { BrowserWindow: { made: Win[] } }).BrowserWindow;
const { SettingsWindow, settingsWindowOptions, SETTINGS_TITLE } = await import('../../../src/main/windows/settingsWindow');
const { Bus } = await import('../../../src/main/bus');
const { SettingsStore } = await import('../../../src/main/settingsStore');

const INFO = { version: '1', windows: false, inputs: [], outputs: [], outputMissing: false, outputFailed: false, inUse: null, apps: [], appsListable: false, displays: [], cornerHudFile: false };
function rig() {
  FakeWin.made.length = 0; const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-sw-'))); const bus = new Bus(store);
  const hooks: { loaded?: () => void }[] = []; const link = { attach: (_wc: unknown, h: { loaded?: () => void } = {}) => void hooks.push(h) };
  const feed = Object.assign(new EventEmitter(), { info: INFO, start: vi.fn(), stop: vi.fn() });
  return { store, bus, hooks, feed, w: new SettingsWindow(bus, link as never, feed as never, '/preload/ui.mjs') };
}

test('the window: framed, 820 × 620 and at least 700 × 520, titled, graphite before it loads, on the taskbar, focusable, no menu bar', () => {
  expect(settingsWindowOptions('/p.mjs')).toMatchObject({ width: 820, height: 620, minWidth: 700, minHeight: 520, title: 'MiniDJ settings', show: false, backgroundColor: '#141311', autoHideMenuBar: true, resizable: true, focusable: true, skipTaskbar: false, webPreferences: { preload: '/p.mjs', contextIsolation: true, nodeIntegration: false } });
  expect(SETTINGS_TITLE).toBe('MiniDJ settings'); expect(settingsWindowOptions('/p.mjs')).not.toHaveProperty('frame');
});
test('show makes one window, and asking again brings it back to the front', () => {
  const r = rig(); r.w.show(); expect(FakeWin.made).toHaveLength(1); expect(FakeWin.made[0]!.url).toBe('app://minidj/settings/index.html'); expect(r.feed.start).toHaveBeenCalledTimes(1);
  FakeWin.made[0]!.minimised = true; r.w.show(); expect(FakeWin.made).toHaveLength(1); expect(FakeWin.made[0]!.minimised).toBe(false); expect(FakeWin.made[0]!.focused).toBe(1); expect(r.w.isOpen).toBe(true);
});
test('the page is sent the settings and the info when it loads, and again whenever they change, while it is open', () => {
  const r = rig(); r.w.show(); const win = FakeWin.made[0]!; r.hooks[0]!.loaded!();
  expect(win.sent.map(([c]) => c)).toEqual(['ui:settings', 'ui:info']); expect(win.sent[0]![1]).toEqual(r.store.get()); expect(win.sent[1]![1]).toEqual(INFO);
  r.bus.command({ cmd: 'setMacroKeys', on: true }); expect((win.sent.at(-1)![1] as { macroKeys: boolean }).macroKeys).toBe(true);
  r.feed.emit('info', { ...INFO, version: '2' }); expect(win.sent.at(-1)).toEqual(['ui:info', { ...INFO, version: '2' }]);
});
test('closing forgets the window and stops the info; a page that crashed is closed; the next show makes a new window', () => {
  const r = rig(); r.w.show(); const first = FakeWin.made[0]!; first.destroy(); expect(r.feed.stop).toHaveBeenCalledTimes(1); expect(r.w.isOpen).toBe(false);
  const before = first.sent.length; r.bus.command({ cmd: 'setMacroKeys', on: true }); r.feed.emit('info', INFO); expect(first.sent).toHaveLength(before);
  r.w.show(); expect(FakeWin.made).toHaveLength(2); FakeWin.made[1]!.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); expect(FakeWin.made[1]!.destroyed).toBe(true);
  r.w.show(); expect(FakeWin.made).toHaveLength(3);
});
