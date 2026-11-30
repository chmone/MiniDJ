import type { KeypadKey } from '../shared/settings';

export type KeyId = `kp:${KeypadKey}`;
export const MOD_CTRL = 1, MOD_ALT = 2, MOD_SHIFT = 4, MOD_WIN = 8, MOD_ENTER = 16, MOD_STAR = 32;
export const ENTER_TAP_MAX_MS = 500;
export interface KeyEvent { key: KeyId; down: boolean; mods: number; timeMs: number }

/** The keyboard `code` of each keypad key, as a page's key events report it. */
export const KEYPAD_CODES: Readonly<Record<string, KeyId>> = {
  Numpad0: 'kp:0', Numpad1: 'kp:1', Numpad2: 'kp:2', Numpad3: 'kp:3', Numpad4: 'kp:4',
  Numpad5: 'kp:5', Numpad6: 'kp:6', Numpad7: 'kp:7', Numpad8: 'kp:8', Numpad9: 'kp:9',
  NumpadDecimal: 'kp:.', NumpadDivide: 'kp:/', NumpadMultiply: 'kp:*', NumpadSubtract: 'kp:-',
  NumpadAdd: 'kp:+', NumpadEnter: 'kp:enter',
};
