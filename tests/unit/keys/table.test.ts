import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
test('one entry per assigned key', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys: false }); expect(t).toHaveLength(14); expect(t).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true }); expect(t.some((e) => e.key === 'kp:/' || e.key === 'kp:*')).toBe(false); });
test('macro keys add Ctrl entries that ignore Num Lock', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys: true }); expect(t).toHaveLength(28); expect(t).toContainEqual({ key: 'kp:8', mods: MOD_CTRL, numLockOff: false }); });
test('plain entries come first, in keypad order, then the Ctrl entries', () => {
  const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys: true });
  expect(t.slice(0, 14).every((e) => e.mods === 0)).toBe(true);
  expect(t.slice(14).every((e) => e.mods === MOD_CTRL)).toBe(true);
  expect(t[0]?.key).toBe('kp:0');
  expect(t[13]?.key).toBe('kp:enter');
  expect(t[14]?.key).toBe('kp:0');
});
