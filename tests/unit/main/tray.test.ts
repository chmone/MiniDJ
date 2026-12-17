import { expect, test } from 'vitest';
import type { AppState, RecordState } from '../../../src/shared/state';
import { buildTrayMenu, trayToolTip } from '../../../src/main/tray';
import { updateMenuItem } from '../../../src/main/update/updateMenu';
const state = (switchOn: boolean): AppState => ({ engine: null, mode: 'music' as const, keypad: { switchOn, numLockOff: true, armed: switchOn, available: true }, hud: { view: 'large' as const, opacity: 0.94 }, source: { label: 'MUSIC' }, routing: { cable: 'off' as const, holding: false, apps: [], problem: null } });
const rec = (on: boolean, seconds = 0): RecordState => ({ on, seconds, file: on ? 'MiniDJ 2026-12-01 21-05-09.wav' : null, reason: null });
const live3 = { status: 'live' as const, url: null, lanUrl: null, listeners: 3, problem: null };
test('the tray menu: the HUD and Settings, Go Live, recording, the keypad, then Quit, in groups', () => {
  const m = buildTrayMenu({ ...state(true), record: rec(false) }, true);
  expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Settings…', '', 'Go Live', 'Go Live panel…', '', 'Start recording', 'Open the recordings folder', '', 'Look-ahead', '', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(['Settings…', 'Start recording', 'Open the recordings folder', 'Quit MiniDJ'].map((l) => m.find((i) => i.label === l)!.command)).toEqual([{ cmd: 'showSettings' }, { cmd: 'startRecording' }, { cmd: 'showRecordings' }, { cmd: 'quit' }]);
  const on = buildTrayMenu({ ...state(false), record: rec(true, 75) }, false);
  expect(on[0]!.label).toBe('Show HUD'); expect(on.find((i) => i.command?.cmd === 'stopRecording')!.label).toBe('Stop recording');
  expect(on.find((i) => i.label === 'Keypad keys')).toMatchObject({ type: 'checkbox', checked: false }); expect(on.some((i) => /\d:\d\d/.test(i.label))).toBe(false);
});
const playing = (): AppState => ({ ...state(true), engine: { seq: 1, audioFlowing: true, input: { status: 'ok', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } } });
test('the tooltip says what the music is doing', () => {
  expect(trayToolTip(state(true))).toBe('MiniDJ · STARTING');
  expect(trayToolTip(playing())).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...playing(), routing: { cable: 'absent', holding: false, apps: [], problem: 'no-cable' } })).toBe('MiniDJ · NO CABLE');
  expect(trayToolTip({ ...playing(), routing: { cable: 'off', holding: false, apps: [], problem: 'mic-blocked' } })).toBe('MiniDJ · MIC BLOCKED');
  expect(trayToolTip({ ...playing(), engineStopped: true })).toBe('MiniDJ · AUDIO STOPPED · RESTART MINIDJ');
});
test('the tooltip adds the recording time while recording, after LIVE', () => {
  expect(trayToolTip({ ...playing(), record: rec(true, 75) })).toBe('MiniDJ · PLAYING · REC 1:15'); expect(trayToolTip({ ...playing(), record: rec(true, 3725) })).toBe('MiniDJ · PLAYING · REC 1:02:05');
  expect(trayToolTip({ ...playing(), record: rec(false) })).toBe('MiniDJ · PLAYING'); expect(trayToolTip({ ...playing(), live: live3, record: rec(true, 75) })).toBe('MiniDJ · PLAYING · LIVE 3 · REC 1:15');
  expect(trayToolTip({ ...playing(), engineStopped: true, live: { ...live3, listeners: 100 }, record: rec(true, 359999) }).length).toBeLessThan(128);
  expect(trayToolTip({ ...playing(), engineStopped: true, live: { ...live3, listeners: 100 }, record: rec(true, 359999) }, true).length).toBeLessThan(128);
  expect(trayToolTip({ ...playing(), live: live3, record: rec(true, 75) }, true)).toBe('MiniDJ · PLAYING · LIVE 3 · REC 1:15 · update ready');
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
  expect(labels(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }))).toEqual(['Hide HUD', 'Settings…', '', 'Stop the stream', 'Copy the link', 'Go Live panel…', '', 'Start recording', 'Open the recordings folder', '', 'Look-ahead', '', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null }))).toEqual(['Hide HUD', 'Settings…', '', 'Stop the stream', 'Go Live panel…', '', 'Start recording', 'Open the recordings folder', '', 'Look-ahead', '', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'live', url: null, lanUrl: 'http://192.168.1.23:47474/', listeners: 0, problem: null }))).toContain('Copy the link');
  const cmds = buildTrayMenu(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }), true).slice(3, 6).map((i) => i.command);
  expect(cmds).toEqual([{ cmd: 'stopLive' }, { cmd: 'copyLiveLink' }, { cmd: 'showLivePanel' }]);
  expect(buildTrayMenu(state(true), true)[3]!.command).toEqual({ cmd: 'goLive' });
});
test('after a failed Go Live the tray offers Try again and Stop the stream, which clears the failure', () => {
  for (const problem of ['tunnel-timeout', 'tunnel-missing', 'no-network'] as const) {
    const m = buildTrayMenu(withLive({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem }), true);
    expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Settings…', '', 'Try again', 'Stop the stream', 'Go Live panel…', '', 'Start recording', 'Open the recordings folder', '', 'Look-ahead', '', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']);
    expect(m.slice(3, 6).map((i) => i.command)).toEqual([{ cmd: 'goLive' }, { cmd: 'stopLive' }, { cmd: 'showLivePanel' }]);
  }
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

test('the tray item shows look-ahead and switches it', () => {
  const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 } as const;
  const onMenu = buildTrayMenu({ ...playing(), engine: { ...playing().engine!, lookAhead } }, true);
  expect(onMenu.find((i) => i.label === 'Look-ahead')).toMatchObject({ type: 'checkbox', checked: true, command: { cmd: 'setLookAhead', on: false } });
  expect(buildTrayMenu(playing(), true).find((i) => i.label === 'Look-ahead')).toMatchObject({ checked: false, command: { cmd: 'setLookAhead', on: true } });
});
