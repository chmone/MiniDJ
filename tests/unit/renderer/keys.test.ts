import { expect, test } from 'vitest';
import { forwardKeys } from '../../../src/renderer/shared/keys';
import type { UiKey } from '../../../src/main/keys/focusedKeySource';
import { MACRO_CODES } from '../../../src/keys/keyIds';

function fakeWin() {
  const target = new EventTarget(); let adds = 0;
  const win = { addEventListener: (...a: Parameters<EventTarget['addEventListener']>) => { adds++; target.addEventListener(...a); } } as unknown as Window;
  const fire = (type: string, props: Record<string, unknown> = {}) => { const e = Object.assign(new Event(type, { cancelable: true }), props); target.dispatchEvent(e); return e; };
  return { win, fire, adds: () => adds };
}
const key = (code: string, extra = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...extra });

test('keypad keys are forwarded and prevented; other keys are left alone', () => {
  const w = fakeWin(); const keys: UiKey[] = []; let blurs = 0;
  forwardKeys(w.win, { key: (k) => keys.push(k), blurred: () => blurs++ });
  const down = w.fire('keydown', key('Numpad9', { ctrlKey: true })); const up = w.fire('keyup', key('Numpad9'));
  const other = w.fire('keydown', key('Tab')); w.fire('keyup', key('KeyA'));
  expect(keys).toEqual([
    { type: 'keydown', code: 'Numpad9', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, repeat: false },
    { type: 'keyup', code: 'Numpad9', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false },
  ]);
  expect(down.defaultPrevented).toBe(true); expect(up.defaultPrevented).toBe(true); expect(other.defaultPrevented).toBe(false);
  w.fire('blur'); expect(blurs).toBe(1);
});
test('Home and F13 to F24 are forwarded and prevented as well', () => {
  const w = fakeWin(); const keys: UiKey[] = []; forwardKeys(w.win, { key: (k) => keys.push(k), blurred: () => {} });
  const f13 = w.fire('keydown', key('F13')); const home = w.fire('keydown', key('Home', { ctrlKey: true })); w.fire('keydown', key('F12'));
  expect(keys.map((k) => k.code)).toEqual(['F13', 'Home']); expect(f13.defaultPrevented).toBe(true); expect(home.defaultPrevented).toBe(true);
});
// Beyond the plan: the main process decides what a macro key's modifiers mean, as for the keypad.
test('every macro key is forwarded and prevented on its way up too, whatever the modifiers', () => {
  const w = fakeWin(); const keys: UiKey[] = []; forwardKeys(w.win, { key: (k) => keys.push(k), blurred: () => {} });
  for (const code of Object.keys(MACRO_CODES)) expect(w.fire('keyup', key(code, { shiftKey: true })).defaultPrevented, code).toBe(true);
  expect(keys.map((k) => [k.type, k.code, k.shiftKey])).toEqual(Object.keys(MACRO_CODES).map((code) => ['keyup', code, true]));
});

test('listeners are registered once per window', () => {
  const w = fakeWin(); const keys: UiKey[] = []; const bridge = { key: (k: UiKey) => keys.push(k), blurred: () => {} };
  forwardKeys(w.win, bridge); forwardKeys(w.win, bridge);
  expect(w.adds()).toBe(3); w.fire('keydown', key('Numpad1')); expect(keys).toHaveLength(1);
});
