import { KEYPAD_KEYS, type Settings } from '../shared/settings';
import { MOD_CTRL, type KeyId } from './keyIds';
import { KEY_LAYERS, layerInUse } from './layers';

export interface KeyTableEntry { key: KeyId; mods: number; numLockOff: boolean }

/**
 * The keys MiniDJ wants captured: plain keys first, then Ctrl variants when macro keys are on. A key
 * is captured when its own action is assigned or it is a layer key in use.
 */
export function buildKeyTable(s: Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'musicEnterKeys' | 'macroKeys'>): KeyTableEntry[] {
  const assigned = KEYPAD_KEYS.filter((k) => s.musicKeys[k] !== 'none' || KEY_LAYERS.some((l) => l.key === k && layerInUse(l, s)));
  const table: KeyTableEntry[] = assigned.map((k) => ({ key: `kp:${k}`, mods: 0, numLockOff: true }));
  if (s.macroKeys) {
    for (const k of assigned) table.push({ key: `kp:${k}`, mods: MOD_CTRL, numLockOff: false });
  }
  return table;
}
