import { KEYPAD_KEYS, MACRO_KEYS, type Settings } from '../shared/settings';
import { MOD_CTRL, macroMods, type KeyId } from './keyIds';
import { KEY_LAYERS, layerInUse } from './layers';

export interface KeyTableEntry { key: KeyId; mods: number; numLockOff: boolean }

/**
 * The keys MiniDJ wants captured: plain keys first, then, when macro keys are on, the Ctrl variants
 * and after them the assigned macro keys (Ctrl+Home, then F13 to F24) with exactly their modifiers.
 * A keypad key is captured when its own action is assigned or it is a layer key in use. A plain key
 * is captured while Num Lock is off, with any Ctrl, Alt and Shift held but never with Win. The Ctrl
 * variants and the macro keys are captured whatever Num Lock says, with exactly their modifiers; a
 * macro key is never a layer's.
 */
export function buildKeyTable(s: Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'musicEnterKeys' | 'macroKeys' | 'musicMacroKeys'>): KeyTableEntry[] {
  const assigned = KEYPAD_KEYS.filter((k) => s.musicKeys[k] !== 'none' || KEY_LAYERS.some((l) => l.key === k && layerInUse(l, s)));
  const table: KeyTableEntry[] = assigned.map((k) => ({ key: `kp:${k}`, mods: 0, numLockOff: true }));
  if (s.macroKeys) {
    for (const k of assigned) table.push({ key: `kp:${k}`, mods: MOD_CTRL, numLockOff: false });
    for (const k of MACRO_KEYS) if (s.musicMacroKeys[k] !== 'none') table.push({ key: k, mods: macroMods(k), numLockOff: false });
  }
  return table;
}
