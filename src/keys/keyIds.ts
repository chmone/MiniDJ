import type { KeypadKey } from '../shared/settings';

export type KeyId = `kp:${KeypadKey}`;
export const MOD_CTRL = 1, MOD_ALT = 2, MOD_SHIFT = 4, MOD_WIN = 8, MOD_ENTER = 16;
export const ENTER_TAP_MAX_MS = 500;
export interface KeyEvent { key: KeyId; down: boolean; mods: number; timeMs: number }
