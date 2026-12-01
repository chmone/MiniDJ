import { keyOfCode } from '../../keys/keyIds';
import type { UiBridge } from '../../preload/ui';

const wired = new WeakSet<Window>();

/**
 * Sends the keypad keys and the macro keys (Home, F13 to F24) pressed in `win` to the main process,
 * and tells it when the window loses focus. Only those keys are forwarded and have their default
 * action suppressed, whatever the modifiers: the main process decides what they mean. Wires a window once.
 */
export function forwardKeys(win: Window, bridge: Pick<UiBridge, 'key' | 'blurred'>): void {
  if (wired.has(win)) return;
  wired.add(win);
  const forward = (e: KeyboardEvent) => {
    if (keyOfCode(e.code) === null) return;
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
