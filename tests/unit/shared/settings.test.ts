import { expect, test } from 'vitest';
import { DEFAULT_FEEL, DEFAULT_STEPS } from '../../../src/shared/actions';
import { applySettingsPatch } from '../../../src/shared/settingsPatch';
import { DEFAULT_SETTINGS, ENTER_LAYER_KEYS, isLoopEnd, KEYPAD_KEYS, listensToCable, LOOP_ENDS, MACRO_KEYS, STAR_LAYER_KEYS, sanitizeSettings } from '../../../src/shared/settings';
test('garbage becomes defaults', () => { for (const raw of [null, 5, 'x', [], { hud: 7, musicKeys: 'no', feel: null }]) expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS); });
test('valid fields survive and invalid ones are replaced one by one', () => {
  const s = sanitizeSettings({ hud: { view: 'compact', opacity: 7, corner: 'top', x: 10, y: 'a' }, macroKeys: true, musicKeys: { '8': 'clutch', '9': 'explode' }, feel: { tapSeconds: 99, holdDelaySeconds: 0.5 }, routedApps: ['a.exe', '', 3] });
  expect(s.hud.view).toBe('compact'); expect(s.hud.opacity).toBe(1); expect(s.hud.corner).toBe('bottom-right'); expect(s.hud.x).toBe(10); expect(s.hud.y).toBeNull(); expect(s.macroKeys).toBe(true);
  expect(s.musicKeys['8']).toBe('clutch'); expect(s.musicKeys['9']).toBe('none'); expect(s.musicKeys['5']).toBe('mid_down'); expect(s.feel).toEqual({ tapSeconds: 0.5, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 2 }); expect(s.routedApps).toEqual(['a.exe']);
});
test('the defaults are the HUD layout', () => { expect(DEFAULT_SETTINGS.musicKeys).toMatchObject({ '8': 'high_down', '9': 'high_up', '0': 'filter_down', '.': 'filter_up', '7': 'music_mute', '+': 'clutch', '-': 'bass_reset', 'enter': 'filter_toggle', '/': 'reset_all', '*': 'none' }); });

test('the result shares nothing with the defaults or the input, and the defaults cannot be changed', () => {
  const a = sanitizeSettings(null);
  a.hud.view = 'compact'; a.musicKeys['0'] = 'none'; a.feel.tapSeconds = 0.4; a.routedApps.push('x.exe');
  expect(DEFAULT_SETTINGS.hud.view).toBe('large'); expect(DEFAULT_SETTINGS.musicKeys['0']).toBe('filter_down');
  expect(DEFAULT_SETTINGS.feel.tapSeconds).toBe(0.06); expect(DEFAULT_SETTINGS.routedApps).toEqual(['Spotify.exe']);
  expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  expect(() => { (DEFAULT_SETTINGS.hud as { view: string }).view = 'compact'; }).toThrow();
  const raw = { routedApps: ['a.exe'], feel: { tapSeconds: 0.1 } };
  const b = sanitizeSettings(raw);
  b.routedApps.push('b.exe'); b.feel.tapSeconds = 0.2;
  expect(raw).toEqual({ routedApps: ['a.exe'], feel: { tapSeconds: 0.1 } });
  expect(sanitizeSettings({ version: 7 }).version).toBe(2);
});
test('hud position, monitor and booleans are checked', () => {
  const s = sanitizeSettings({ hud: { x: Infinity, y: -5.5, monitor: -1, guide: 'yes' }, keypadSwitchOn: 'no', macroKeys: 1, startWithWindows: true });
  expect(s.hud.x).toBeNull(); expect(s.hud.y).toBe(-5.5); expect(s.hud.monitor).toBe(0); expect(s.hud.guide).toBe(true);
  expect(s.keypadSwitchOn).toBe(true); expect(s.macroKeys).toBe(false); expect(s.startWithWindows).toBe(true);
  expect(sanitizeSettings({ hud: { monitor: 1.5 } }).hud.monitor).toBe(0);
  expect(sanitizeSettings({ hud: { monitor: 2 } }).hud.monitor).toBe(2);
});
test('numbers: non-numeric gives the default, numeric is clamped', () => {
  expect(sanitizeSettings({ hud: { opacity: 'x' } }).hud.opacity).toBe(0.94);
  expect(sanitizeSettings({ hud: { opacity: 0 } }).hud.opacity).toBe(0.2);
  expect(sanitizeSettings({ feel: { tapSeconds: 'a', holdDelaySeconds: 0, holdSecondsCentreToEnd: 100 } }).feel).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.1, holdSecondsCentreToEnd: 30 });
});
test('musicKeys always has exactly the 16 keys with known actions', () => {
  const s = sanitizeSettings({ musicKeys: { '1': 'none', zzz: 'clutch', '2': 5 } });
  expect(Object.keys(s.musicKeys).sort()).toEqual([...KEYPAD_KEYS].sort()); expect(KEYPAD_KEYS).toHaveLength(16);
  expect(s.musicKeys['1']).toBe('none'); expect(s.musicKeys['2']).toBe('none');
});
test('routed apps are trimmed, capped and limited in length; the input match must be a sensible string', () => {
  expect(sanitizeSettings({ routedApps: ['  a.exe  ', '   ', 'x'.repeat(261), 'y'.repeat(260)] }).routedApps).toEqual(['a.exe', 'y'.repeat(260)]);
  expect(sanitizeSettings({ routedApps: Array.from({ length: 30 }, (_, i) => `a${i}.exe`) }).routedApps).toHaveLength(16);
  expect(sanitizeSettings({ routedApps: [] }).routedApps).toEqual([]);
  expect(sanitizeSettings({ musicInputMatch: '' }).musicInputMatch).toBe('CABLE Output');
  expect(sanitizeSettings({ musicInputMatch: 'z'.repeat(201) }).musicInputMatch).toBe('CABLE Output');
  expect(sanitizeSettings({ musicInputMatch: 'Mix' }).musicInputMatch).toBe('Mix');
});

test('the stream settings are part of the settings, each field sanitised on its own, at version 2', () => {
  expect(sanitizeSettings(null).stream).toEqual({ kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' });
  expect(sanitizeSettings({ stream: { kbps: 128, cap: 500, dj: '' } }).stream).toEqual({ kbps: 128, cap: 100, lan: false, dj: 'MiniDJ' });
  const s = sanitizeSettings({ version: 2, stream: 'x' }); expect(s.version).toBe(2); expect(s.stream).toEqual(DEFAULT_SETTINGS.stream);
  expect(() => { (DEFAULT_SETTINGS.stream as { dj: string }).dj = 'x'; }).toThrow();
});

test('hostile input does not throw, pollute prototypes or leak into the result', () => {
  const raw = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"hud":{"__proto__":{"polluted":1},"opacity":null,"x":{"a":1},"view":{}},"musicKeys":{"__proto__":"clutch","constructor":"clutch","8":{"a":1},"9":"clutch"},"feel":{"tapSeconds":{},"holdDelaySeconds":[1],"holdSecondsCentreToEnd":null},"routedApps":[["a"],{"b":1},"ok.exe"],"musicInputMatch":{"x":1},"macroKeys":{}}');
  raw.hud.opacity = NaN; raw.feel.tapSeconds = Infinity;
  let s!: ReturnType<typeof sanitizeSettings>;
  expect(() => { s = sanitizeSettings(raw); }).not.toThrow();
  expect(s).toEqual({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '9': 'clutch', '8': 'none' }, routedApps: ['ok.exe'] });
  expect(Object.keys(s.musicKeys).sort()).toEqual([...KEYPAD_KEYS].sort());
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
});
test('a whitespace-only input match is invalid and a valid one is trimmed', () => {
  expect(sanitizeSettings({ musicInputMatch: '   ' }).musicInputMatch).toBe('CABLE Output');
  expect(sanitizeSettings({ musicInputMatch: '  Mix  ' }).musicInputMatch).toBe('Mix');
});
test('holds start after a quarter of a second and take two seconds from the centre to an end', () => {
  expect(DEFAULT_FEEL).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 });
  expect(DEFAULT_SETTINGS.feel).toEqual(DEFAULT_FEEL); expect(DEFAULT_SETTINGS.version).toBe(2);
});
test('a file from the preview (version 1) takes the new hold timings, and keeps timings that were changed', () => {
  const preview = { version: 1, feel: { tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 } };
  expect(sanitizeSettings(preview)).toMatchObject({ version: 2, feel: { tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 } });
  expect(sanitizeSettings({ version: 1, feel: { holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 9 } }).feel).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 9 });
  // Saved by this version, the old timings are a choice and stay.
  expect(sanitizeSettings({ version: 2, feel: { holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 } }).feel).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 });
  expect(sanitizeSettings(sanitizeSettings(preview))).toEqual(sanitizeSettings(preview));
});
test('the * layer has its defaults, and is checked key by key like the plain keys', () => {
  expect(DEFAULT_SETTINGS.musicStarKeys).toEqual({ '0': 'filter_down_big', '1': 'music_down_big', '2': 'low_down_big', '3': 'low_up_big', '4': 'music_up_big', '5': 'mid_down_big', '6': 'mid_up_big', '7': 'eq_kill', '8': 'high_down_big', '9': 'high_up_big', '.': 'filter_up_big', '/': 'none', '-': 'eq_reset', '+': 'music_bass_drop', enter: 'filter_center' });
  const s = sanitizeSettings({ musicStarKeys: { '9': 'clutch', '8': 'nonsense', '*': 'clutch', zzz: 'clutch' } });
  expect(Object.keys(s.musicStarKeys).sort()).toEqual([...STAR_LAYER_KEYS].sort()); expect(STAR_LAYER_KEYS).toHaveLength(15);
  expect(s.musicStarKeys['9']).toBe('clutch'); expect(s.musicStarKeys['8']).toBe('none'); expect(s.musicStarKeys['5']).toBe('mid_down_big');
  expect(sanitizeSettings({ musicStarKeys: 'no' }).musicStarKeys).toEqual(DEFAULT_SETTINGS.musicStarKeys);
});
test('a file from the preview (version 1) gets Reset all on /, and keeps what was chosen', () => {
  const preview = { version: 1, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'none', '8': 'clutch' } };
  const s = sanitizeSettings(preview);
  expect(s.musicKeys['/']).toBe('reset_all'); expect(s.musicKeys['8']).toBe('clutch'); expect(s.musicStarKeys).toEqual(DEFAULT_SETTINGS.musicStarKeys);
  expect(sanitizeSettings({ version: 1, musicKeys: { '/': 'clutch' } }).musicKeys['/']).toBe('clutch');
  // Saved by this version, a cleared / stays cleared.
  expect(sanitizeSettings({ version: 2, musicKeys: { '/': 'none' } }).musicKeys['/']).toBe('none');
});
test('the Enter layer, the loop end and the latch have their defaults, and survive bad values', () => { // R-l14
  expect(DEFAULT_SETTINGS.musicEnterKeys).toEqual({ '0': 'reverb', '1': 'roll_1', '2': 'roll_1_2', '3': 'roll_1_4', '4': 'loop_toggle', '5': 'loop_halve', '6': 'loop_double', '7': 'sweep_lp', '8': 'echo', '9': 'sweep_hp', '.': 'brake', '/': 'fx_next', '*': 'fx_hold', '-': 'catch_up', '+': 'bass_kill' });
  expect(ENTER_LAYER_KEYS).toHaveLength(15); expect(ENTER_LAYER_KEYS).not.toContain('enter');
  const s = sanitizeSettings({ musicEnterKeys: { '4': 'echo', '8': 'nonsense', enter: 'echo', zzz: 'echo' }, loopEnd: 'sometimes', holdLatch: 'yes' });
  expect(Object.keys(s.musicEnterKeys).sort()).toEqual([...ENTER_LAYER_KEYS].sort());
  expect(s.musicEnterKeys['4']).toBe('echo'); expect(s.musicEnterKeys['8']).toBe('none'); expect(s.musicEnterKeys['.']).toBe('brake');
  expect(s.loopEnd).toBe('rejoin'); expect(s.holdLatch).toBe(false);
  expect(sanitizeSettings({ loopEnd: 'continue', holdLatch: true })).toMatchObject({ loopEnd: 'continue', holdLatch: true });
  expect(sanitizeSettings({ musicEnterKeys: 'no' }).musicEnterKeys).toEqual(DEFAULT_SETTINGS.musicEnterKeys);
  // Every file written so far is version 2 without these fields: they arrive at their defaults.
  expect(sanitizeSettings({ version: 2, musicKeys: DEFAULT_SETTINGS.musicKeys })).toMatchObject({ version: 2, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, loopEnd: 'rejoin', holdLatch: false });
});

test('the new fields have their defaults, and a file written before them takes them', () => {
  expect(DEFAULT_SETTINGS.steps).toEqual(DEFAULT_STEPS); expect(DEFAULT_SETTINGS.outputDevice).toBeNull(); expect(DEFAULT_SETTINGS.letterKeys).toBe(false); expect(DEFAULT_SETTINGS.cornerHudWarned).toBe(false);
  expect(MACRO_KEYS).toEqual(['home', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23', 'f24']);
  expect(Object.values(DEFAULT_SETTINGS.musicMacroKeys)).toEqual(MACRO_KEYS.map(() => 'none'));
  expect(Object.values(DEFAULT_SETTINGS.musicKeys)).not.toContain('record_toggle');
  const old = sanitizeSettings({ version: 2, macroKeys: true, hud: { view: 'compact' } });
  expect(old).toMatchObject({ steps: DEFAULT_STEPS, outputDevice: null, letterKeys: false, cornerHudWarned: false, macroKeys: true }); expect(old.musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
});
test('macro keys are checked key by key like the plain keys', () => {
  const s = sanitizeSettings({ musicMacroKeys: { home: 'clutch', f13: 'record_toggle', f14: 'explode', f12: 'clutch', zzz: 'clutch' } });
  expect(Object.keys(s.musicMacroKeys)).toEqual([...MACRO_KEYS]); expect([s.musicMacroKeys.home, s.musicMacroKeys.f13, s.musicMacroKeys.f14]).toEqual(['clutch', 'record_toggle', 'none']);
  expect(sanitizeSettings({ musicMacroKeys: 'no' }).musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
});
test('the output device is a trimmed name of 1 to 200 characters, or the Windows default', () => {
  expect(sanitizeSettings({ outputDevice: '  Headphones (USB) ' }).outputDevice).toBe('Headphones (USB)');
  for (const bad of ['', '   ', 'x'.repeat(201), 7, null, {}]) expect(sanitizeSettings({ outputDevice: bad }).outputDevice).toBeNull();
  expect(sanitizeSettings({ outputDevice: 'x'.repeat(200) }).outputDevice).toHaveLength(200);
});
test('step sizes, the letter keys and the Corner HUD warning are kept when valid', () => {
  expect(sanitizeSettings({ steps: { eqDb: 3, bigFilter: 6 }, letterKeys: true, cornerHudWarned: true })).toMatchObject({ steps: { ...DEFAULT_STEPS, eqDb: 3, bigFilter: 6 }, letterKeys: true, cornerHudWarned: true });
  expect(sanitizeSettings({ letterKeys: 'yes', cornerHudWarned: 1 })).toMatchObject({ letterKeys: false, cornerHudWarned: false });
});
test('MiniDJ itself is never one of the apps sent through MiniDJ', () => {
  expect(sanitizeSettings({ routedApps: ['Spotify.exe', 'MiniDJ.exe', 'minidj.EXE', 'Game.exe'] }).routedApps).toEqual(['Spotify.exe', 'Game.exe']);
});
test('the two loop ends are the only ones there are', () => {
  expect(LOOP_ENDS).toEqual(['rejoin', 'continue']); for (const e of LOOP_ENDS) expect(isLoopEnd(e)).toBe(true);
  for (const bad of ['sometimes', '', 'Rejoin', null, undefined, 1]) expect(isLoopEnd(bad)).toBe(false);
});
test('the cable is the input when the setting names it: the default, the full device name, or the cable by its family name', () => {
  for (const m of ['CABLE Output', 'cable output', 'CABLE Output (VB-Audio Virtual Cable)', 'VB-Audio Virtual Cable']) expect(listensToCable(m), m).toBe(true);
  for (const m of ['Microphone (USB Mic)', 'Line In (Realtek Audio)', 'Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)', 'CABLE-A Output (VB-Audio Cable A)', 'Fake Audio Input 1']) expect(listensToCable(m), m).toBe(false);
  expect(listensToCable(DEFAULT_SETTINGS.musicInputMatch)).toBe(true);
});
test('look-ahead: two bars by default, 1, 2 or 4 kept, anything else the default; never on or off', () => {
  expect(DEFAULT_SETTINGS.lookAhead).toEqual({ bars: 2 });
  for (const bars of [1, 2, 4] as const) expect(sanitizeSettings({ lookAhead: { bars } }).lookAhead).toEqual({ bars });
  for (const raw of [{ bars: 3 }, { bars: '4' }, null, 'x', { on: true }]) expect(sanitizeSettings({ lookAhead: raw }).lookAhead).toEqual({ bars: 2 });
  expect(Object.keys(sanitizeSettings({ lookAhead: { bars: 4, on: true } }).lookAhead)).toEqual(['bars']);
  expect(applySettingsPatch(DEFAULT_SETTINGS, { lookAhead: { bars: 4 } })!.lookAhead).toEqual({ bars: 4 });
  expect(applySettingsPatch(DEFAULT_SETTINGS, { lookAhead: { bars: 3 } })).toBeNull();
  expect(sanitizeSettings({ lookAhead: { bars: 4 } }).version).toBe(2);
  for (const layer of [DEFAULT_SETTINGS.musicKeys, DEFAULT_SETTINGS.musicStarKeys, DEFAULT_SETTINGS.musicEnterKeys, DEFAULT_SETTINGS.musicMacroKeys]) expect(Object.values(layer)).not.toContain('look_ahead');
});
