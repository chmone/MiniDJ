import { expect, test } from 'vitest';
import type { AppState } from '../../../src/shared/state';
import { buildTrayMenu, trayToolTip } from '../../../src/main/tray';
import { updateMenuItem } from '../../../src/main/update/updateMenu';
const state = (switchOn: boolean): AppState => ({ engine: null, mode: 'music' as const, keypad: { switchOn, numLockOff: true, armed: switchOn, available: true }, hud: { view: 'large' as const, opacity: 0.94 }, source: { label: 'MUSIC' }, routing: { cable: 'off' as const, holding: false, apps: [], problem: null } });
test('the menu reflects the HUD and the keypad switch', () => {
  const m = buildTrayMenu(state(true), true); expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Keypad keys', '', 'Go Live', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']); expect(m[1]).toMatchObject({ type: 'checkbox', checked: true, command: { cmd: 'toggleKeypadSwitch' } }); expect(m[8]!.command).toEqual({ cmd: 'quit' });
  expect(buildTrayMenu(state(false), false)[0]!.label).toBe('Show HUD'); expect(buildTrayMenu(state(false), false)[1]!.checked).toBe(false);
});
const playing = (): AppState => ({ ...state(true), engine: { seq: 1, audioFlowing: true, input: { status: 'ok', label: 'CABLE Output', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } } });
test('the tooltip says what the music is doing', () => {
  expect(trayToolTip(state(true))).toBe('MiniDJ · STARTING');
  expect(trayToolTip(playing())).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...playing(), routing: { cable: 'absent', holding: false, apps: [], problem: 'no-cable' } })).toBe('MiniDJ · NO CABLE');
  expect(trayToolTip({ ...playing(), routing: { cable: 'off', holding: false, apps: [], problem: 'mic-blocked' } })).toBe('MiniDJ · MIC BLOCKED');
  expect(trayToolTip({ ...playing(), engineStopped: true })).toBe('MiniDJ · AUDIO STOPPED · RESTART MINIDJ');
});
test('every tooltip fits in the 127 characters Windows shows', () => {
  for (const problem of [null, 'helper-missing', 'helper-blocked', 'no-cable', 'no-speakers', 'not-following', 'mic-blocked', 'no-guard', 'not-set-up'] as const) {
    expect(trayToolTip({ ...playing(), engineStopped: true, routing: { cable: 'off', holding: false, apps: [], problem } }).length).toBeLessThan(128);
    expect(trayToolTip({ ...playing(), routing: { cable: 'off', holding: false, apps: [], problem } }).length).toBeLessThan(128);
  }
});
// Streaming (Go Live).
const withLive = (live: AppState['live']): AppState => ({ ...state(true), live });
test('the Go Live group follows the live state', () => {
  const labels = (s: AppState) => buildTrayMenu(s, true).map((i) => i.label);
  expect(labels(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }))).toEqual(['Hide HUD', 'Keypad keys', '', 'Stop the stream', 'Copy the link', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null }))).toEqual(['Hide HUD', 'Keypad keys', '', 'Stop the stream', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'live', url: null, lanUrl: 'http://192.168.1.23:47474/', listeners: 0, problem: null }))).toContain('Copy the link');
  expect(labels(withLive({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' }))[3]).toBe('Go Live');
  const cmds = buildTrayMenu(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }), true).slice(3, 6).map((i) => i.command);
  expect(cmds).toEqual([{ cmd: 'stopLive' }, { cmd: 'copyLiveLink' }, { cmd: 'showLivePanel' }]);
  expect(buildTrayMenu(state(true), true)[3]!.command).toEqual({ cmd: 'goLive' });
});
test('the tooltip says LIVE and the count while live, and stays under 128 characters', () => {
  const on = (n: number): AppState => ({ ...playing(), live: { status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: n, problem: null } });
  expect(trayToolTip(on(3))).toBe('MiniDJ · PLAYING · LIVE 3');
  expect(trayToolTip({ ...playing(), live: { status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null } })).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...on(100), engineStopped: true }).length).toBeLessThan(128);
});

test('the update item sits just before Quit MiniDJ, after the separator, and follows the update state', () => {
  const s = playing(); const plain = buildTrayMenu(s, true);
  const ready = buildTrayMenu(s, true, updateMenuItem({ status: 'ready', version: '0.2.1', percent: null }));
  const at = ready.findIndex((i) => i.label === 'Restart to update to 0.2.1');
  expect(ready[at + 1]?.label).toBe('Quit MiniDJ'); expect(ready[at - 1]?.type).toBe('separator');
  expect(ready.filter((_, i) => i !== at)).toEqual(plain);
  expect(ready[at]).toMatchObject({ enabled: true, command: { cmd: 'restartToUpdate' } });
  const checking = buildTrayMenu(s, true, updateMenuItem({ status: 'checking', version: null, percent: null }));
  const busy = checking.find((i) => i.label === 'Checking for updates…')!;
  expect(busy.enabled).toBe(false); expect(busy.command).toBeUndefined();
  expect(buildTrayMenu(s, true, null)).toEqual(plain);
});
test('the tooltip ends with update ready while an update is ready, within the 127 characters Windows shows', () => {
  expect(trayToolTip(playing(), true)).toBe(`${trayToolTip(playing())} · update ready`);
  const live = { status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 100, problem: null } as const;
  for (const problem of [null, 'helper-missing', 'helper-blocked', 'no-cable', 'no-speakers', 'not-following', 'mic-blocked', 'no-guard', 'not-set-up'] as const) {
    expect(trayToolTip({ ...playing(), engineStopped: true, live, routing: { cable: 'off', holding: false, apps: [], problem } }, true).length).toBeLessThan(128);
  }
});
