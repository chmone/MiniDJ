import { expect, test } from 'vitest';
import { KEY_LAYERS } from '../../../src/keys/layers';
import { DEFAULT_STEPS, MUSIC_ACTIONS } from '../../../src/shared/actions';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';
import { actionChoices, allSlots, duplicatesOf, editorLayers, keyHasDuplicate, layerField, LETTER_OF, restoreKeysPatch, slotName, slotPatch, slotsOf } from '../../../src/renderer/settings/keyEditor';

test('layers are found at run time: * is the musicStarKeys field, and a table that is not a settings field shows no layer', () => {
  const s = sanitizeSettings(null); const star = KEY_LAYERS.find((l) => l.key === '*')!;
  expect(layerField(star, s)).toBe('musicStarKeys'); expect(editorLayers(s).map((l) => [l.layer.key, l.field])).toContainEqual(['*', 'musicStarKeys']);
  expect(editorLayers(s).every((l) => (s as unknown as Record<string, unknown>)[l.field] === l.layer.table(s))).toBe(true);
  expect(layerField({ key: 'enter', bit: 16, table: () => ({ '9': 'clutch' }) }, s)).toBeNull(); // a copy, not the settings' own table
});
test('with the loops step merged, the Enter layer is shown first: its field is musicEnterKeys', () => {
  const s = sanitizeSettings(null);
  expect(editorLayers(s).map((l) => [l.layer.key, l.field])).toEqual([['enter', 'musicEnterKeys'], ['*', 'musicStarKeys']]);
  expect(slotsOf(s, '9').map(slotName)).toEqual(['9', 'Enter + 9', '* + 9']);
});
test('every layer whose table has keys has a settings field (a guard: no layer may vanish from the editor)', () => {
  const s = sanitizeSettings(null);
  for (const layer of KEY_LAYERS) if (Object.keys(layer.table(s)).length > 0) expect(layerField(layer, s), layer.key).not.toBeNull();
});
test("a key's slots: its plain action, then one per layer it belongs to, never the layer key in its own layer", () => {
  const s = sanitizeSettings(null);
  expect(slotsOf(s, '9').map(slotName)[0]).toBe('9'); expect(slotsOf(s, '9').map(slotName)).toContain('* + 9'); expect(slotsOf(s, '9')).toHaveLength(1 + editorLayers(s).length);
  expect(slotsOf(s, '*').map(slotName)).not.toContain('* + *'); expect(slotsOf(s, 'enter').map(slotName)).toContain('* + Enter');
  expect(allSlots(s).slice(-13).map(slotName)).toEqual(['Ctrl+Home', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20', 'F21', 'F22', 'F23', 'F24']);
});
test('duplicates are found over every table: plain, each layer and the macro keys; none for an unassigned slot', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, musicStarKeys: { ...DEFAULT_SETTINGS.musicStarKeys, '9': 'clutch' }, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, f13: 'clutch' } });
  expect(duplicatesOf(s, slotsOf(s, '8')[0]!).map(slotName)).toEqual(['* + 9', '+', 'F13']); // + is the clutch by default
  expect([keyHasDuplicate(s, '8'), keyHasDuplicate(s, '9'), keyHasDuplicate(s, '5')]).toEqual([true, true, false]);
  expect(duplicatesOf(s, allSlots(s).find((x) => slotName(x) === 'F14')!)).toEqual([]);
});
test('the choices: No assignment, then every action in order, labelled with the current steps', () => {
  const c = actionChoices({ ...DEFAULT_STEPS, eqDb: 3 });
  expect(c[0]).toEqual({ value: 'none', label: 'No assignment' }); expect(c.slice(1).map((x) => x.value)).toEqual([...MUSIC_ACTIONS]);
  expect(c.find((x) => x.value === 'high_up')!.label).toBe('Highs +3 dB'); expect(c.find((x) => x.value === 'record_toggle')!.label).toBe('Record on / off');
});
test('each change is one patch of the table it belongs to', () => {
  const s = sanitizeSettings(null);
  expect(slotPatch(slotsOf(s, '9')[0]!, 'clutch')).toEqual({ musicKeys: { '9': 'clutch' } });
  expect(slotPatch(slotsOf(s, '9').find((x) => slotName(x) === '* + 9')!, 'none')).toEqual({ musicStarKeys: { '9': 'none' } });
  expect(slotPatch(allSlots(s).find((x) => slotName(x) === 'F13')!, 'high_up')).toEqual({ musicMacroKeys: { f13: 'high_up' } });
});
test('restoring the keys puts back the plain keys, every layer with a field and the macro keys, and leaves the macro-keys switch', () => {
  const s = sanitizeSettings({ macroKeys: true, musicKeys: { '9': 'clutch' }, musicStarKeys: { '9': 'none' }, musicMacroKeys: { f13: 'clutch' } });
  const p = restoreKeysPatch(s) as Record<string, unknown>;
  expect(p.musicKeys).toEqual(DEFAULT_SETTINGS.musicKeys); expect(p.musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
  for (const l of editorLayers(s)) expect(p[l.field], l.field).toEqual((DEFAULT_SETTINGS as unknown as Record<string, unknown>)[l.field]);
  expect(Object.keys(p).sort()).toEqual(['musicKeys', 'musicMacroKeys', ...editorLayers(s).map((l) => l.field)].sort());
});
test('the letters of the preset for keyboards without a numpad', () => {
  expect(LETTER_OF).toEqual({ '9': 'Q', '8': 'A', '6': 'W', '5': 'S', '3': 'E', '2': 'D', '.': 'R', '0': 'F', enter: 'T', '4': 'X', '1': 'Z', '7': 'C', '+': 'V', '-': 'B', '*': 'G', '/': 'H' });
});
