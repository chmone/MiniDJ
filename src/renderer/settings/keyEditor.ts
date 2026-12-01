import { KEY_LAYERS, type KeyLayer } from '../../keys/layers';
import { MUSIC_ACTIONS, actionLabel, type MusicActionId, type Steps } from '../../shared/actions';
import type { SettingsPatch } from '../../shared/settingsPatch';
import { DEFAULT_SETTINGS, KEYPAD_KEYS, MACRO_KEYS, type KeypadKey, type MacroKey, type Settings } from '../../shared/settings';

type Assignment = MusicActionId | 'none';

/** A key layer the editor can change: the layer and the settings field that holds its table. */
export interface EditorLayer { layer: KeyLayer; field: string }

export type Slot =
  | { kind: 'plain'; key: KeypadKey }
  | { kind: 'layer'; layerKey: KeypadKey; field: string; key: KeypadKey }
  | { kind: 'macro'; key: MacroKey };

/** The settings field whose value is the very object the layer's table returns; null when the table is not a field of its own. */
export function layerField(layer: KeyLayer, s: Settings): string | null {
  const table = layer.table(s);
  for (const k of Object.keys(s)) if ((s as unknown as Record<string, unknown>)[k] === table) return k;
  return null;
}

/** KEY_LAYERS in order, only the layers that have a field. */
export function editorLayers(s: Settings): EditorLayer[] {
  const out: EditorLayer[] = [];
  for (const layer of KEY_LAYERS) {
    const field = layerField(layer, s);
    if (field !== null) out.push({ layer, field });
  }
  return out;
}

/**
 * The letter on each keypad key for keyboards without a numpad: once Ctrl+Alt+F12 has armed them, Ctrl+Alt
 * with the letter acts as the key (R7.5; the hook's own table is `letter_key` in native/helper/src/decider.rs).
 */
export const LETTER_OF: Readonly<Record<KeypadKey, string>> = {
  '9': 'Q', '8': 'A', '6': 'W', '5': 'S', '3': 'E', '2': 'D', '.': 'R', '0': 'F', enter: 'T', '4': 'X', '1': 'Z', '7': 'C', '+': 'V', '-': 'B', '*': 'G', '/': 'H',
};

export function keyName(k: KeypadKey | MacroKey): string {
  if (k === 'enter') return 'Enter';
  if (k === 'home') return 'Ctrl+Home';
  if (/^f\d+$/.test(k)) return k.toUpperCase();
  return k;
}

export function slotName(slot: Slot): string {
  if (slot.kind === 'layer') return `${keyName(slot.layerKey)} + ${keyName(slot.key)}`;
  return keyName(slot.key);
}

/** The plain slot of a key, then one per editor layer whose table has the key; never a layer key in its own layer. */
export function slotsOf(s: Settings, key: KeypadKey): Slot[] {
  const out: Slot[] = [{ kind: 'plain', key }];
  for (const { layer, field } of editorLayers(s)) {
    if (layer.key === key) continue;
    if (Object.hasOwn(layer.table(s), key)) out.push({ kind: 'layer', layerKey: layer.key, field, key });
  }
  return out;
}

export function allSlots(s: Settings): Slot[] {
  return [...KEYPAD_KEYS.flatMap((k) => slotsOf(s, k)), ...MACRO_KEYS.map((key): Slot => ({ kind: 'macro', key }))];
}

export function assignmentAt(s: Settings, slot: Slot): Assignment {
  if (slot.kind === 'plain') return s.musicKeys[slot.key];
  if (slot.kind === 'macro') return s.musicMacroKeys[slot.key];
  const table = (s as unknown as Record<string, Record<string, Assignment> | undefined>)[slot.field];
  return table?.[slot.key] ?? 'none';
}

function sameSlot(a: Slot, b: Slot): boolean {
  if (a.kind === 'layer') return b.kind === 'layer' && a.field === b.field && a.key === b.key;
  return a.kind === b.kind && a.key === b.key;
}

/** The other slots with the same action, in `allSlots` order; none for an unassigned slot. */
export function duplicatesOf(s: Settings, slot: Slot): Slot[] {
  const action = assignmentAt(s, slot);
  if (action === 'none') return [];
  return allSlots(s).filter((o) => !sameSlot(o, slot) && assignmentAt(s, o) === action);
}

export function keyHasDuplicate(s: Settings, key: KeypadKey): boolean {
  return slotsOf(s, key).some((slot) => duplicatesOf(s, slot).length > 0);
}

export function actionChoices(steps: Steps): { value: Assignment; label: string }[] {
  return [{ value: 'none', label: actionLabel('none', steps) }, ...MUSIC_ACTIONS.map((value) => ({ value, label: actionLabel(value, steps) }))];
}

export function slotPatch(slot: Slot, action: Assignment): SettingsPatch {
  if (slot.kind === 'plain') return { musicKeys: { [slot.key]: action } };
  if (slot.kind === 'macro') return { musicMacroKeys: { [slot.key]: action } };
  return { [slot.field]: { [slot.key]: action } } as SettingsPatch;
}

/** The plain keys, every editor layer's table and the macro keys as the defaults have them; the macro-keys switch stays. */
export function restoreKeysPatch(s: Settings): SettingsPatch {
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, Record<string, unknown>>;
  const patch: Record<string, unknown> = { musicKeys: { ...DEFAULT_SETTINGS.musicKeys }, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys } };
  for (const { field } of editorLayers(s)) patch[field] = { ...defaults[field] };
  return patch as SettingsPatch;
}
