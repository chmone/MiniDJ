import { expect, test } from 'vitest';
import { MOD_ALT, MOD_CTRL, MOD_ENTER, MOD_SHIFT, MOD_STAR, MOD_WIN, type KeyEvent, type KeyId } from '../../../src/keys/keyIds';
import { PressTracker } from '../../../src/keys/pressTracker';
import { DEFAULT_SETTINGS, type Settings } from '../../../src/shared/settings';
const ev = (key: KeyId, down: boolean, timeMs = 0, mods = 0): KeyEvent => ({ key, down, mods, timeMs });
const make = (macroKeys = false) => new PressTracker({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, musicMacroKeys: DEFAULT_SETTINGS.musicMacroKeys, macroKeys });
test('press and release map to down and up', () => { const t = make(); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); });
test('repeats and unassigned keys emit nothing', () => { const t = new PressTracker({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'none' } }); t.handle(ev('kp:8', true)); expect(t.handle(ev('kp:8', true))).toEqual([]); expect(t.handle(ev('kp:/', true))).toEqual([]); expect(t.handle(ev('kp:/', false))).toEqual([]); });
test('a release pairs with its press after settings change', () => { const t = make(); t.handle(ev('kp:8', true)); t.update({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, musicMacroKeys: DEFAULT_SETTINGS.musicMacroKeys, macroKeys: false }); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'clutch', phase: 'down' }]); });
test('Enter acts on a quick release', () => { const t = make(); expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]); });
test('Enter held too long does nothing', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:enter', false, 1600))).toEqual([]); });
test('a key pressed under Enter cancels the tap; one with nothing on the layer does nothing itself', () => { const t = new PressTracker({ ...DEFAULT_SETTINGS, musicEnterKeys: { ...DEFAULT_SETTINGS.musicEnterKeys, '8': 'none' } }); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:8', true, 1050))).toEqual([]); expect(t.handle(ev('kp:8', false, 1100))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1150))).toEqual([]); });
// K1 changed the next two: Ctrl counted only with macro keys on, and Alt not at all.
test('Ctrl with a keypad key is the key alone, with or without macro keys', () => { expect(make().handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(make(true).handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([{ id: 'high_down', phase: 'down' }]); });
test('Alt with a keypad key is the key alone', () => { expect(make(true).handle(ev('kp:8', true, 0, MOD_ALT))).toEqual([{ id: 'high_down', phase: 'down' }]); });
test('releaseAll lifts everything that is down', () => { const t = make(); t.handle(ev('kp:8', true)); t.handle(ev('kp:2', true)); expect(t.releaseAll()).toEqual([{ id: 'high_down', phase: 'up' }, { id: 'low_down', phase: 'up' }]); expect(t.releaseAll()).toEqual([]); expect(t.handle(ev('kp:8', false))).toEqual([]); });

// K1 changed this one: it was "Shift, Win and Ctrl together with another modifier do nothing"; only Win is left.
test('Win, alone or with other modifiers, does nothing, and the release stays silent', () => {
  for (const mods of [MOD_WIN, MOD_WIN | MOD_SHIFT, MOD_WIN | MOD_CTRL | MOD_ALT]) {
    const t = make(true);
    expect(t.handle(ev('kp:8', true, 0, mods))).toEqual([]);
    expect(t.handle(ev('kp:8', true, 0, 0))).toEqual([]);
    expect(t.handle(ev('kp:8', false))).toEqual([]);
  }
});
test('a release is paired by key, whatever modifiers are held at release', () => {
  const t = make(true);
  t.handle(ev('kp:8', true, 0, MOD_CTRL));
  expect(t.handle(ev('kp:8', false, 0, MOD_ALT))).toEqual([{ id: 'high_down', phase: 'up' }]);
});
test('a key carrying the Enter bit belongs to the Enter layer even if Enter is not down here', () => {
  const t = make();
  expect(t.handle(ev('kp:8', true, 0, MOD_ENTER))).toEqual([{ id: 'echo', phase: 'down' }]);
  expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'echo', phase: 'up' }]);
  expect(t.handle(ev('kp:/', true, 10, MOD_ENTER))).toEqual([{ id: 'fx_next', phase: 'down' }]);
  expect(t.handle(ev('kp:/', false, 20))).toEqual([{ id: 'fx_next', phase: 'up' }]);
});
test('the Enter bit cancels a tracked Enter tap', () => {
  const t = make();
  t.handle(ev('kp:enter', true, 1000));
  t.handle(ev('kp:8', true, 1010, MOD_ENTER));
  expect(t.handle(ev('kp:enter', false, 1100))).toEqual([]);
});
test('Enter with Ctrl and macro keys behaves as Enter alone', () => {
  const t = make(true);
  t.handle(ev('kp:enter', true, 1000, MOD_CTRL));
  expect(t.handle(ev('kp:enter', false, 1100, MOD_CTRL))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('an unassigned Enter emits nothing', () => {
  const t = new PressTracker({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' }, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, musicMacroKeys: DEFAULT_SETTINGS.musicMacroKeys, macroKeys: false });
  t.handle(ev('kp:enter', true, 1000));
  expect(t.handle(ev('kp:enter', false, 1100))).toEqual([]);
});
test('Enter tap boundary is exclusive at 500 ms', () => {
  const t = make();
  t.handle(ev('kp:enter', true, 0));
  expect(t.handle(ev('kp:enter', false, 500))).toEqual([]);
  t.handle(ev('kp:enter', true, 0));
  expect(t.handle(ev('kp:enter', false, 499))).toHaveLength(2);
});
test('releases of keys never seen down emit nothing', () => {
  const t = make();
  expect(t.handle(ev('kp:8', false))).toEqual([]);
  expect(t.handle(ev('kp:enter', false, 100))).toEqual([]);
});
test('releaseAll forgets Enter and returns ups in press order', () => {
  const t = make();
  t.handle(ev('kp:2', true));
  t.handle(ev('kp:enter', true, 0));
  t.handle(ev('kp:8', true));
  expect(t.releaseAll()).toEqual([{ id: 'low_down', phase: 'up' }, { id: 'echo', phase: 'up' }]);
  expect(t.handle(ev('kp:enter', false, 10))).toEqual([]);
  expect(t.handle(ev('kp:2', true))).toEqual([{ id: 'low_down', phase: 'down' }]);
});
test("* held, then a key, sends the key's * layer action; * alone does nothing", () => {
  const t = make();
  expect(t.handle(ev('kp:*', true, 0))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 50))).toEqual([{ id: 'high_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:9', false, 90))).toEqual([{ id: 'high_up_big', phase: 'up' }]);
  expect(t.handle(ev('kp:*', false, 120))).toEqual([]);
  expect(t.handle(ev('kp:*', true, 1000))).toEqual([]); expect(t.handle(ev('kp:*', false, 1100))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 1200))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('every key of the * layer sends its default action, and / there has none', () => {
  const layer = [['8', 'high_down_big'], ['9', 'high_up_big'], ['5', 'mid_down_big'], ['6', 'mid_up_big'], ['2', 'low_down_big'], ['3', 'low_up_big'], ['0', 'filter_down_big'], ['.', 'filter_up_big'],
    ['1', 'music_down_big'], ['4', 'music_up_big'], ['7', 'eq_kill'], ['-', 'eq_reset'], ['+', 'music_bass_drop'], ['enter', 'filter_center']] as const;
  for (const [k, id] of layer) { const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]); expect(t.handle(ev(`kp:${k}`, false, 20)), k).toEqual([{ id, phase: 'up' }]); }
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:/', true, 10))).toEqual([]); expect(t.handle(ev('kp:/', false, 20))).toEqual([]);
});
test('a * layer key ends on its own release even when * came up first', () => { // Review Focus 2
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:4', true, 10))).toEqual([{ id: 'music_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:*', false, 300))).toEqual([]); expect(t.handle(ev('kp:4', false, 900))).toEqual([{ id: 'music_up_big', phase: 'up' }]);
  expect(t.handle(ev('kp:4', true, 1000))).toEqual([{ id: 'music_up', phase: 'down' }]);
});
test('keys the hook reports with the * bit use the * layer even if * is not down here', () => {
  const t = make(); expect(t.handle(ev('kp:7', true, 0, MOD_STAR))).toEqual([{ id: 'eq_kill', phase: 'down' }]);
  expect(t.handle(ev('kp:7', false, 50))).toEqual([{ id: 'eq_kill', phase: 'up' }]);
  expect(t.handle(ev('kp:/', true, 60, MOD_STAR))).toEqual([]); expect(t.handle(ev('kp:/', false, 70))).toEqual([]);
});
test("the first layer key held wins: Enter under * is the * layer's Enter, and * under Enter is the Enter layer's *", () => {
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:enter', true, 10))).toEqual([{ id: 'filter_center', phase: 'down' }]);
  expect(t.handle(ev('kp:enter', false, 50))).toEqual([{ id: 'filter_center', phase: 'up' }]); expect(t.handle(ev('kp:*', false, 60))).toEqual([]);
  const u = make(); u.handle(ev('kp:enter', true, 0)); expect(u.handle(ev('kp:*', true, 10))).toEqual([{ id: 'fx_hold', phase: 'down' }]); expect(u.handle(ev('kp:9', true, 20))).toEqual([{ id: 'sweep_hp', phase: 'down' }]);
  expect(u.handle(ev('kp:9', false, 30))).toEqual([{ id: 'sweep_hp', phase: 'up' }]); expect(u.handle(ev('kp:*', false, 40))).toEqual([{ id: 'fx_hold', phase: 'up' }]); expect(u.handle(ev('kp:enter', false, 50))).toEqual([]);
});
test('* given an action of its own acts on a quick lone tap, as Enter does', () => {
  const t = new PressTracker({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '*': 'clutch' } });
  t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:*', false, 200))).toEqual([{ id: 'clutch', phase: 'down' }, { id: 'clutch', phase: 'up' }]);
  t.handle(ev('kp:*', true, 1000)); expect(t.handle(ev('kp:*', false, 1500))).toEqual([]);
  t.handle(ev('kp:*', true, 2000)); t.handle(ev('kp:9', true, 2010)); t.handle(ev('kp:9', false, 2020)); expect(t.handle(ev('kp:*', false, 2100))).toEqual([]);
});
test('with the * layer emptied and no action of its own, * is an ordinary unassigned key', () => {
  const empty = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.musicStarKeys).map((k) => [k, 'none'])) as typeof DEFAULT_SETTINGS.musicStarKeys;
  const t = new PressTracker({ ...DEFAULT_SETTINGS, musicStarKeys: empty });
  expect(t.handle(ev('kp:*', true, 0))).toEqual([]); expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
// K1 changed this one: Alt with the key did nothing, and without macro keys Ctrl with * started no layer.
test('Ctrl with * and then Ctrl or Alt with a key use the layer, with or without macro keys', () => {
  for (const macroKeys of [true, false]) {
    const t = make(macroKeys); t.handle(ev('kp:*', true, 0, MOD_CTRL)); expect(t.handle(ev('kp:9', true, 10, MOD_CTRL)), `${macroKeys}`).toEqual([{ id: 'high_up_big', phase: 'down' }]);
    expect(t.handle(ev('kp:3', true, 20, MOD_ALT)), `${macroKeys}`).toEqual([{ id: 'low_up_big', phase: 'down' }]);
  }
});
test('releaseAll lifts a held * layer action and forgets *', () => { // Review Focus 2
  const t = make(); t.handle(ev('kp:*', true, 0)); t.handle(ev('kp:9', true, 10));
  expect(t.releaseAll()).toEqual([{ id: 'high_up_big', phase: 'up' }]); expect(t.handle(ev('kp:9', false, 20))).toEqual([]); expect(t.handle(ev('kp:*', false, 30))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 40))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
// K1 changed this one (F7): a layer key pressed with Alt was silent and started no layer; with Win it still is.
test('a layer key pressed with Win is silent and starts no layer', () => {
  const t = make(); expect(t.handle(ev('kp:*', true, 0, MOD_WIN))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('kp:*', false, 20))).toEqual([]);
});
test('a layer key pressed with Alt starts its layer, and taps as itself', () => {
  const t = make(); expect(t.handle(ev('kp:*', true, 0, MOD_ALT))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up_big', phase: 'down' }]); t.handle(ev('kp:9', false, 20)); expect(t.handle(ev('kp:*', false, 30))).toEqual([]);
  t.handle(ev('kp:enter', true, 1000, MOD_ALT)); expect(t.handle(ev('kp:enter', false, 1100, MOD_ALT))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('a layer bit does not count while its own key is held here and started no layer', () => {
  const t = make(); t.handle(ev('kp:*', true, 0)); t.handle(ev('kp:enter', true, 10)); t.handle(ev('kp:*', false, 20));
  expect(t.handle(ev('kp:9', true, 30, MOD_ENTER))).toEqual([{ id: 'high_up', phase: 'down' }]);
  const u = make(); u.handle(ev('kp:enter', true, 0)); u.handle(ev('kp:*', true, 10, MOD_ENTER)); u.handle(ev('kp:enter', false, 20));
  expect(u.handle(ev('kp:9', true, 30, MOD_STAR))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('a held key under the * layer acts once per press, whatever repeats or * does', () => {
  const t = make(); t.handle(ev('kp:*', true, 0));
  expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:9', true, 20))).toEqual([]); expect(t.handle(ev('kp:*', false, 30))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 40))).toEqual([]); expect(t.handle(ev('kp:9', false, 50))).toEqual([{ id: 'high_up_big', phase: 'up' }]);
});
test('the Enter layer sends its own actions, and Enter alone still toggles the filter', () => {
  const t = new PressTracker(DEFAULT_SETTINGS);
  expect(t.handle(ev('kp:enter', true, 0))).toEqual([]); expect(t.handle(ev('kp:4', true, 50))).toEqual([{ id: 'loop_toggle', phase: 'down' }]);
  expect(t.handle(ev('kp:4', false, 90))).toEqual([{ id: 'loop_toggle', phase: 'up' }]); expect(t.handle(ev('kp:enter', false, 120))).toEqual([]);
  expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('keys the hook reports with the Enter modifier use the layer', () => {
  const t = new PressTracker(DEFAULT_SETTINGS); expect(t.handle(ev('kp:0', true, 0, MOD_ENTER))).toEqual([{ id: 'reverb', phase: 'down' }]);
  expect(t.handle(ev('kp:0', false, 400, MOD_ENTER))).toEqual([{ id: 'reverb', phase: 'up' }]); expect(t.handle(ev('kp:*', true, 500, MOD_ENTER))).toEqual([{ id: 'fx_hold', phase: 'down' }]);
});
test('a held layer effect, a roll and the extra effect each end on their own release even when Enter came up first', () => { // Review Focus 2
  for (const [k, id] of [['8', 'echo'], ['3', 'roll_1_4'], ['*', 'fx_hold']] as const) {
    const t = new PressTracker(DEFAULT_SETTINGS);
    t.handle(ev('kp:enter', true, 0)); expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]);
    expect(t.handle(ev('kp:enter', false, 300)), k).toEqual([]); expect(t.handle(ev(`kp:${k}`, false, 900)), k).toEqual([{ id, phase: 'up' }]);
  }
});
test('every key of the Enter layer sends its default action, and Enter stays silent', () => {
  const layer = [['4', 'loop_toggle'], ['5', 'loop_halve'], ['6', 'loop_double'], ['1', 'roll_1'], ['2', 'roll_1_2'], ['3', 'roll_1_4'], ['7', 'sweep_lp'], ['9', 'sweep_hp'],
    ['8', 'echo'], ['0', 'reverb'], ['.', 'brake'], ['+', 'bass_kill'], ['-', 'catch_up'], ['/', 'fx_next'], ['*', 'fx_hold']] as const;
  for (const [k, id] of layer) {
    const t = make(); t.handle(ev('kp:enter', true, 0));
    expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]); expect(t.handle(ev(`kp:${k}`, false, 20)), k).toEqual([{ id, phase: 'up' }]);
    expect(t.handle(ev('kp:enter', false, 30)), k).toEqual([]);
  }
});

const macro = (keys: Partial<Settings['musicMacroKeys']>, macroKeys = true) => new PressTracker({ ...DEFAULT_SETTINGS, macroKeys, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, ...keys } });
test('with macro keys on, Ctrl+Home and F13 to F24 send their own actions', () => {
  const t = macro({ home: 'clutch', f13: 'high_up', f24: 'music_mute' });
  expect(t.handle(ev('home', true, 0, MOD_CTRL))).toEqual([{ id: 'clutch', phase: 'down' }]); expect(t.handle(ev('home', false, 10))).toEqual([{ id: 'clutch', phase: 'up' }]);
  expect(t.handle(ev('f13', true, 20))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('f13', false, 30))).toEqual([{ id: 'high_up', phase: 'up' }]);
  expect(t.handle(ev('f24', true, 40))).toEqual([{ id: 'music_mute', phase: 'down' }]); expect(t.handle(ev('f14', true, 50))).toEqual([]);
});
test('macro keys do nothing with macro keys off, or with other modifiers than their own', () => { // Review Focus 3
  expect(macro({ f13: 'high_up', home: 'clutch' }, false).handle(ev('f13', true))).toEqual([]);
  const t = macro({ f13: 'high_up', home: 'clutch' });
  for (const [key, mods] of [['home', 0], ['home', MOD_CTRL | MOD_SHIFT], ['home', MOD_ALT], ['f13', MOD_CTRL], ['f13', MOD_SHIFT]] as const) {
    expect(t.handle(ev(key, true, 0, mods)), `${key} ${mods}`).toEqual([]); expect(t.handle(ev(key, false, 5)), `${key} ${mods}`).toEqual([]);
  }
});
test("a macro key is never part of a layer and does not spoil a layer key's tap", () => {
  const t = macro({ f13: 'high_up' });
  t.handle(ev('kp:enter', true, 0)); expect(t.handle(ev('f13', true, 50))).toEqual([{ id: 'high_up', phase: 'down' }]); t.handle(ev('f13', false, 80));
  expect(t.handle(ev('kp:enter', false, 200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
  t.handle(ev('kp:*', true, 1000)); expect(t.handle(ev('f13', true, 1010))).toEqual([{ id: 'high_up', phase: 'down' }]); t.handle(ev('f13', false, 1020));
  expect(t.handle(ev('f13', true, 1030, MOD_STAR))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('releaseAll lifts a held macro action', () => { const t = macro({ f13: 'high_up' }); t.handle(ev('f13', true)); expect(t.releaseAll()).toEqual([{ id: 'high_up', phase: 'up' }]); });

// Beyond the plan: a held macro key starts no layer and spoils no tap, its release pairs with its
// press whatever the settings did meanwhile, and its modifiers are read as for the keypad.
test('a key pressed while a macro key is held is a plain key, and a layer key tapped then still taps', () => {
  const t = macro({ f13: 'clutch' }); expect(t.handle(ev('f13', true, 0))).toEqual([{ id: 'clutch', phase: 'down' }]);
  expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('kp:9', false, 20))).toEqual([{ id: 'high_up', phase: 'up' }]);
  expect(t.handle(ev('kp:enter', true, 30))).toEqual([]); expect(t.handle(ev('kp:enter', false, 100))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
  expect(t.handle(ev('f13', false, 200))).toEqual([{ id: 'clutch', phase: 'up' }]);
});
test("a macro key's release pairs with its press after its assignment changes or macro keys go off", () => {
  const t = macro({ home: 'clutch' }); expect(t.handle(ev('home', true, 0, MOD_CTRL))).toEqual([{ id: 'clutch', phase: 'down' }]);
  t.update({ ...DEFAULT_SETTINGS, macroKeys: false, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, home: 'music_mute' } });
  expect(t.handle(ev('home', false, 10))).toEqual([{ id: 'clutch', phase: 'up' }]); expect(t.handle(ev('home', true, 20, MOD_CTRL))).toEqual([]);
});
test('a layer bit on Ctrl+Home is no modifier, the Windows key is, and a repeat acts once', () => {
  const t = macro({ home: 'clutch', f13: 'high_up' });
  expect(t.handle(ev('home', true, 0, MOD_CTRL | MOD_ENTER))).toEqual([{ id: 'clutch', phase: 'down' }]); expect(t.handle(ev('home', true, 5, MOD_CTRL))).toEqual([]);
  expect(t.handle(ev('home', false, 10))).toEqual([{ id: 'clutch', phase: 'up' }]);
  expect(t.handle(ev('f13', true, 20, MOD_WIN))).toEqual([]); expect(t.handle(ev('f13', false, 30))).toEqual([]);
});

// Keys held together: the keypad with Ctrl, Alt or Shift held (K1, K2), and two keypad keys at once (K5).
test('Ctrl, Alt and Shift in any mix count as the key alone, with or without macro keys, and the release pairs whatever is held then', () => {
  for (const macroKeys of [false, true]) {
    for (const mods of [MOD_CTRL, MOD_ALT, MOD_SHIFT, MOD_CTRL | MOD_ALT, MOD_CTRL | MOD_SHIFT, MOD_ALT | MOD_SHIFT, MOD_CTRL | MOD_ALT | MOD_SHIFT]) {
      const t = make(macroKeys);
      expect(t.handle(ev('kp:9', true, 0, mods)), `${macroKeys} ${mods}`).toEqual([{ id: 'high_up', phase: 'down' }]);
      expect(t.handle(ev('kp:9', false, 10, MOD_WIN)), `${macroKeys} ${mods}`).toEqual([{ id: 'high_up', phase: 'up' }]);
    }
  }
});
test('with Win held a key does nothing under a held layer key either, and the layer goes on for the next key', () => {
  for (const [layer, id] of [['*', 'high_up_big'], ['enter', 'sweep_hp']] as const) {
    const t = make(); t.handle(ev(`kp:${layer}`, true, 0));
    expect(t.handle(ev('kp:9', true, 10, MOD_WIN)), layer).toEqual([]); expect(t.handle(ev('kp:9', false, 20)), layer).toEqual([]);
    expect(t.handle(ev('kp:9', true, 30, MOD_SHIFT)), layer).toEqual([{ id, phase: 'down' }]);
  }
});
test("a key pressed with Win while a layer key is held spoils no tap: the hook leaves it to Windows and never reports it", () => {
  for (const [layer, id] of [['enter', 'filter_toggle'], ['*', 'clutch']] as const) {
    const t = new PressTracker({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '*': 'clutch' } });
    t.handle(ev(`kp:${layer}`, true, 0)); expect(t.handle(ev('kp:9', true, 10, MOD_WIN)), layer).toEqual([]); expect(t.handle(ev('kp:9', false, 20)), layer).toEqual([]);
    expect(t.handle(ev(`kp:${layer}`, false, 100)), layer).toEqual([{ id, phase: 'down' }, { id, phase: 'up' }]);
  }
});
test('two keys held together each act on their own, whichever comes up first', () => {
  const t = make();
  expect(t.handle(ev('kp:9', true, 0))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('kp:3', true, 10))).toEqual([{ id: 'low_up', phase: 'down' }]);
  expect(t.handle(ev('kp:9', false, 900))).toEqual([{ id: 'high_up', phase: 'up' }]); expect(t.handle(ev('kp:3', false, 1000))).toEqual([{ id: 'low_up', phase: 'up' }]);
  expect(t.handle(ev('kp:9', true, 2000))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('kp:3', true, 2010))).toEqual([{ id: 'low_up', phase: 'down' }]);
  expect(t.handle(ev('kp:3', false, 2900))).toEqual([{ id: 'low_up', phase: 'up' }]); expect(t.handle(ev('kp:9', false, 3000))).toEqual([{ id: 'high_up', phase: 'up' }]);
  expect(t.releaseAll()).toEqual([]);
});
test('a tap while another key is held is a tap, a repeat of either acts not again, and both directions of one control each send their own', () => {
  const t = make();
  expect(t.handle(ev('kp:9', true, 0))).toEqual([{ id: 'high_up', phase: 'down' }]);
  expect(t.handle(ev('kp:3', true, 300))).toEqual([{ id: 'low_up', phase: 'down' }]); expect(t.handle(ev('kp:9', true, 320))).toEqual([]);
  expect(t.handle(ev('kp:3', false, 340))).toEqual([{ id: 'low_up', phase: 'up' }]);
  expect(t.handle(ev('kp:8', true, 400))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(t.handle(ev('kp:8', true, 420))).toEqual([]);
  expect(t.handle(ev('kp:8', false, 500))).toEqual([{ id: 'high_down', phase: 'up' }]);
  expect(t.releaseAll()).toEqual([{ id: 'high_up', phase: 'up' }]);
});
test('under a held layer key two keys held together each send their layer action', () => {
  const t = make(); t.handle(ev('kp:*', true, 0));
  expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up_big', phase: 'down' }]); expect(t.handle(ev('kp:3', true, 20, MOD_CTRL))).toEqual([{ id: 'low_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:9', false, 30))).toEqual([{ id: 'high_up_big', phase: 'up' }]); expect(t.handle(ev('kp:3', false, 40))).toEqual([{ id: 'low_up_big', phase: 'up' }]);
});
