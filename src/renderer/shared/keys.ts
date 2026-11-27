import { KEYPAD_CODES } from '../../keys/keyIds';
import type { UiBridge } from '../../preload/ui';

const wired = new WeakSet<Window>();

/**
 * Sends the keypad keys pressed in `win` to the main process, and tells it when the window loses
 * focus. Only keypad keys are forwarded and have their default action suppressed. Wires a window once.
 */
export function forwardKeys(win: Window, bridge: Pick<UiBridge, 'key' | 'blurred'>): void {
  if (wired.has(win)) return;
  wired.add(win);
  const forward = (e: KeyboardEvent) => {
    if (!Object.hasOwn(KEYPAD_CODES, e.code)) return;
    e.preventDefault();
    bridge.key({
      type: e.type === 'keyup' ? 'keyup' : 'keydown',
      code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, repeat: e.repeat,
    });
  };
  win.addEventListener('keydown', forward);
  win.addEventListener('keyup', forward);
  win.addEventListener('blur', () => bridge.blurred());
}
