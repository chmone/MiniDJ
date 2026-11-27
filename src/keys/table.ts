import { KEYPAD_KEYS, type Settings } from '../shared/settings';
import { MOD_CTRL, type KeyId } from './keyIds';

export interface KeyTableEntry { key: KeyId; mods: number; numLockOff: boolean }

/** The keys MiniDJ wants captured: plain keys first, then Ctrl variants when macro keys are on. */
export function buildKeyTable(s: Pick<Settings, 'musicKeys' | 'macroKeys'>): KeyTableEntry[] {
  const assigned = KEYPAD_KEYS.filter((k) => s.musicKeys[k] !== 'none');
  const table: KeyTableEntry[] = assigned.map((k) => ({ key: `kp:${k}`, mods: 0, numLockOff: true }));
  if (s.macroKeys) {
    for (const k of assigned) table.push({ key: `kp:${k}`, mods: MOD_CTRL, numLockOff: false });
  }
  return table;
}
