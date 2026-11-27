import { expect, test } from 'vitest';
import { MOD_ALT, MOD_CTRL, MOD_ENTER, MOD_SHIFT, MOD_WIN, type KeyEvent, type KeyId } from '../../../src/keys/keyIds';
import { PressTracker } from '../../../src/keys/pressTracker';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const ev = (key: KeyId, down: boolean, timeMs = 0, mods = 0): KeyEvent => ({ key, down, mods, timeMs });
const make = (macroKeys = false) => new PressTracker({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys });
test('press and release map to down and up', () => { const t = make(); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); });
test('repeats and unassigned keys emit nothing', () => { const t = make(); t.handle(ev('kp:8', true)); expect(t.handle(ev('kp:8', true))).toEqual([]); expect(t.handle(ev('kp:/', true))).toEqual([]); expect(t.handle(ev('kp:/', false))).toEqual([]); });
test('a release pairs with its press after settings change', () => { const t = make(); t.handle(ev('kp:8', true)); t.update({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, macroKeys: false }); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'clutch', phase: 'down' }]); });
test('Enter acts on a quick release', () => { const t = make(); expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]); });
test('Enter held too long does nothing', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:enter', false, 1600))).toEqual([]); });
test('a key pressed under Enter cancels the tap and does nothing itself', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:8', true, 1050))).toEqual([]); expect(t.handle(ev('kp:8', false, 1100))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1150))).toEqual([]); });
test('Ctrl is an alias only with macro keys on', () => { expect(make().handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([]); expect(make(true).handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([{ id: 'high_down', phase: 'down' }]); });
test('Alt with a keypad key does nothing', () => { expect(make(true).handle(ev('kp:8', true, 0, MOD_ALT))).toEqual([]); });
test('releaseAll lifts everything that is down', () => { const t = make(); t.handle(ev('kp:8', true)); t.handle(ev('kp:2', true)); expect(t.releaseAll()).toEqual([{ id: 'high_down', phase: 'up' }, { id: 'low_down', phase: 'up' }]); expect(t.releaseAll()).toEqual([]); expect(t.handle(ev('kp:8', false))).toEqual([]); });

test('Shift, Win and Ctrl together with another modifier do nothing, and the release stays silent', () => {
  for (const mods of [MOD_SHIFT, MOD_WIN, MOD_CTRL | MOD_ALT, MOD_CTRL | MOD_SHIFT]) {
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
  expect(t.handle(ev('kp:8', true, 0, MOD_ENTER))).toEqual([]);
  expect(t.handle(ev('kp:8', false))).toEqual([]);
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
  const t = new PressTracker({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' }, macroKeys: false });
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
  expect(t.releaseAll()).toEqual([{ id: 'low_down', phase: 'up' }]);
  expect(t.handle(ev('kp:enter', false, 10))).toEqual([]);
  expect(t.handle(ev('kp:2', true))).toEqual([{ id: 'low_down', phase: 'down' }]);
});
