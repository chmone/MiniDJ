import { expect, test } from 'vitest';
import { forwardKeys } from '../../../src/renderer/shared/keys';
import type { UiKey } from '../../../src/main/keys/focusedKeySource';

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

test('listeners are registered once per window', () => {
  const w = fakeWin(); const keys: UiKey[] = []; const bridge = { key: (k: UiKey) => keys.push(k), blurred: () => {} };
  forwardKeys(w.win, bridge); forwardKeys(w.win, bridge);
  expect(w.adds()).toBe(3); w.fire('keydown', key('Numpad1')); expect(keys).toHaveLength(1);
});
