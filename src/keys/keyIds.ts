import type { KeypadKey, MacroKey } from '../shared/settings';

/** A key MiniDJ can take: a keypad key, or a macro key (Ctrl+Home, F13 to F24), as the hook names them. */
export type KeyId = `kp:${KeypadKey}` | MacroKey;
export const MOD_CTRL = 1, MOD_ALT = 2, MOD_SHIFT = 4, MOD_WIN = 8, MOD_ENTER = 16, MOD_STAR = 32;
/**
 * The hook's mark on a letter chord of a keyboard without a numpad (Ctrl+Alt with a letter, once
 * Ctrl+Alt+F12 has armed the letters): the keypad key it acts as, whatever Num Lock says. Like the
 * layer bits, it is not a modifier.
 */
export const MOD_LETTER = 64;
export const ENTER_TAP_MAX_MS = 500;
export interface KeyEvent { key: KeyId; down: boolean; mods: number; timeMs: number }

/** The keyboard `code` of each keypad key, as a page's key events report it. */
export const KEYPAD_CODES: Readonly<Record<string, KeyId>> = {
  Numpad0: 'kp:0', Numpad1: 'kp:1', Numpad2: 'kp:2', Numpad3: 'kp:3', Numpad4: 'kp:4',
  Numpad5: 'kp:5', Numpad6: 'kp:6', Numpad7: 'kp:7', Numpad8: 'kp:8', Numpad9: 'kp:9',
  NumpadDecimal: 'kp:.', NumpadDivide: 'kp:/', NumpadMultiply: 'kp:*', NumpadSubtract: 'kp:-',
  NumpadAdd: 'kp:+', NumpadEnter: 'kp:enter',
};

/** The keyboard `code` of each macro key (the navigation Home, F13 to F24), as a page's key events report it. */
export const MACRO_CODES: Readonly<Record<string, MacroKey>> = {
  Home: 'home', F13: 'f13', F14: 'f14', F15: 'f15', F16: 'f16', F17: 'f17', F18: 'f18',
  F19: 'f19', F20: 'f20', F21: 'f21', F22: 'f22', F23: 'f23', F24: 'f24',
};

const MACRO_IDS: ReadonlySet<string> = new Set(Object.values(MACRO_CODES));

/** The key a page's key event `code` names, or null for a key MiniDJ never takes. */
export function keyOfCode(code: string): KeyId | null {
  if (Object.hasOwn(KEYPAD_CODES, code)) return KEYPAD_CODES[code]!;
  if (Object.hasOwn(MACRO_CODES, code)) return MACRO_CODES[code]!;
  return null;
}

/** Whether `k` is a macro key rather than a keypad key. */
export function isMacroKey(k: KeyId): k is MacroKey {
  return MACRO_IDS.has(k);
}

/** The modifiers a macro key is taken with, exactly: Ctrl for Home, none for F13 to F24. */
export function macroMods(k: MacroKey): number {
  return k === 'home' ? MOD_CTRL : 0;
}
