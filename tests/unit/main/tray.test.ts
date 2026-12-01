import { expect, test } from 'vitest';
import type { AppState } from '../../../src/shared/state';
import { buildTrayMenu, trayToolTip } from '../../../src/main/tray';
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
  const cmds = buildTrayMenu(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }), true).slice(3, 6).map((i) => i.command);
  expect(cmds).toEqual([{ cmd: 'stopLive' }, { cmd: 'copyLiveLink' }, { cmd: 'showLivePanel' }]);
  expect(buildTrayMenu(state(true), true)[3]!.command).toEqual({ cmd: 'goLive' });
});
test('after a failed Go Live the tray offers Try again and Stop the stream, which clears the failure', () => {
  for (const problem of ['tunnel-timeout', 'tunnel-missing', 'no-network'] as const) {
    const m = buildTrayMenu(withLive({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem }), true);
    expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Keypad keys', '', 'Try again', 'Stop the stream', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']);
    expect(m.slice(3, 6).map((i) => i.command)).toEqual([{ cmd: 'goLive' }, { cmd: 'stopLive' }, { cmd: 'showLivePanel' }]);
  }
});
test('the tooltip says LIVE and the count while live, and stays under 128 characters', () => {
  const on = (n: number): AppState => ({ ...playing(), live: { status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: n, problem: null } });
  expect(trayToolTip(on(3))).toBe('MiniDJ · PLAYING · LIVE 3');
  expect(trayToolTip({ ...playing(), live: { status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null } })).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...on(100), engineStopped: true }).length).toBeLessThan(128);
});
