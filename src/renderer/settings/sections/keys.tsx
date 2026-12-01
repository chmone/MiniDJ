import { useState, type CSSProperties, type MouseEvent } from 'react';
import { actionLabel, type MusicActionId } from '../../../shared/actions';
import { MACRO_KEYS, type KeypadKey, type Settings } from '../../../shared/settings';
import type { SettingsPatch } from '../../../shared/settingsPatch';
import { Choice, Toggle } from '../controls';
import { actionChoices, assignmentAt, duplicatesOf, editorLayers, keyHasDuplicate, keyName, LETTER_OF, restoreKeysPatch, slotName, slotPatch, slotsOf, type Slot } from '../keyEditor';
import type { SectionProps, SettingsSection } from '../sections';

/** A key's place in one layer: its slot there, or null on the layer's own key (holding it gives the other keys that layer). */
interface LayerRow { layerKey: KeypadKey; slot: Slot | null }

/**
 * A key in each layer that has a settings field (Enter's, then *'s, as the model finds them at run time), in
 * the layers' order; a layer without the key is skipped.
 */
function layerRows(s: Settings, key: KeypadKey): LayerRow[] {
  const slots = slotsOf(s, key);
  const rows: LayerRow[] = [];
  for (const { layer } of editorLayers(s)) {
    if (layer.key === key) {
      rows.push({ layerKey: key, slot: null });
      continue;
    }
    const slot = slots.find((x) => x.kind === 'layer' && x.layerKey === layer.key);
    if (slot) rows.push({ layerKey: layer.key, slot });
  }
  return rows;
}

/** Where each key sits, as the guide draws the keypad: [key, column, row, columns spanned, rows spanned]. The Num cell is column 1, row 1. */
const PAD: readonly [key: KeypadKey, col: number, row: number, cols: number, rows: number][] = [
  ['/', 2, 1, 1, 1], ['*', 3, 1, 1, 1], ['-', 4, 1, 1, 1],
  ['7', 1, 2, 1, 1], ['8', 2, 2, 1, 1], ['9', 3, 2, 1, 1], ['+', 4, 2, 1, 2],
  ['4', 1, 3, 1, 1], ['5', 2, 3, 1, 1], ['6', 3, 3, 1, 1],
  ['1', 1, 4, 1, 1], ['2', 2, 4, 1, 1], ['3', 3, 4, 1, 1], ['enter', 4, 4, 1, 2],
  ['0', 1, 5, 2, 1], ['.', 3, 5, 1, 1],
];

const place = (col: number, row: number, cols: number, rows: number): CSSProperties => ({ gridColumn: `${col} / span ${cols}`, gridRow: `${row} / span ${rows}` });

/** A key's letter for keyboards without a numpad sits after its name, a second legend in the legend's grey. */
const LETTER: CSSProperties = { color: 'var(--legend)' };

/**
 * The keypad as the guide draws it. Each key shows its name (and after it, while the letter preset is on,
 * the letter that acts as it), what it does, and a smaller line for each layer it belongs to, led by the
 * layer's key (`* Highs +6 dB`); a layer key's own cap says that holding it gives the others their line.
 * Nothing assigned reads `—`, on the key as on its lines. The chosen key has a vermilion edge, a key whose
 * action is also somewhere else an amber dot.
 */
export function KeyPicture({ settings, selected, onSelect }: { settings: Settings; selected: KeypadKey; onSelect(k: KeypadKey): void }) {
  const label = (slot: Slot) => {
    const action = assignmentAt(settings, slot);
    return action === 'none' ? '—' : actionLabel(action, settings.steps);
  };
  return (
    <div className="keypad" role="group" aria-label="Keypad">
      <div className="cap-num" style={place(1, 1, 1, 1)}>
        <span className="cap-name">Num</span>
        <span className="cap-action">Off arms the keys</span>
      </div>
      {PAD.map(([key, col, row, cols, rows]) => {
        const plain: Slot = { kind: 'plain', key };
        const on = key === selected;
        return (
          <button key={key} type="button" className={`cap${on ? ' selected' : ''}${keyHasDuplicate(settings, key) ? ' dup' : ''}`} aria-pressed={on} style={place(col, row, cols, rows)}
            data-testid={`cap-${key}`} onClick={() => onSelect(key)}>
            <span className="cap-name">
              {keyName(key)}
              {settings.letterKeys && <>{' '}<span className="cap-letter" data-testid={`capletter-${key}`} style={LETTER}>{LETTER_OF[key]}</span></>}
            </span>
            <span className={assignmentAt(settings, plain) === 'none' ? 'cap-action none' : 'cap-action'}>{label(plain)}</span>
            {layerRows(settings, key).map(({ layerKey, slot }) => slot === null
              ? <span key={layerKey} className="cap-line" data-testid={`caphold-${key}`}>Hold: <kbd>{keyName(layerKey)}</kbd> line</span>
              : <span key={layerKey} className="cap-line" data-testid={`capline-${key}-${layerKey}`}><kbd>{keyName(layerKey)}</kbd>{` ${label(slot)}`}</span>)}
          </button>
        );
      })}
    </div>
  );
}

type Choices = readonly { value: MusicActionId | 'none'; label: string }[];

/** A slot's dropdown, and under it, in amber, the other slots that have the same action. */
function SlotChoice({ settings, slot, label, testId, choices, patch }: { settings: Settings; slot: Slot; label: string; testId: string; choices: Choices; patch(p: SettingsPatch): void }) {
  const dups = duplicatesOf(settings, slot);
  return (
    <div className="slot">
      <Choice label={label} value={assignmentAt(settings, slot)} options={choices} testId={testId} onChange={(v) => patch(slotPatch(slot, v))} />
      {dups.length > 0 && <p className="dups" data-testid={`${testId}-dups`}>{`Also on ${dups.map(slotName).join(', ')}`}</p>}
    </div>
  );
}

/** The chosen key: a dropdown for what it does alone and one for each layer it belongs to; on a layer key, a note in place of its own layer's. */
export function KeyInspector({ settings, keyId, patch }: { settings: Settings; keyId: KeypadKey; patch(p: SettingsPatch): void }) {
  const choices = actionChoices(settings.steps);
  return (
    <div className="key-inspector">
      <h2>{`Key ${keyName(keyId)}`}</h2>
      <SlotChoice settings={settings} slot={{ kind: 'plain', key: keyId }} label="Press" testId="key-press" choices={choices} patch={patch} />
      {layerRows(settings, keyId).map(({ layerKey, slot }) => slot === null
        ? <p key={layerKey} className="layer-note" data-testid={`key-layer-${layerKey}-note`}>{`Held, it gives the other keys their ${keyName(layerKey)} line.`}</p>
        : <SlotChoice key={layerKey} settings={settings} slot={slot} label={`Hold ${keyName(layerKey)} then press`} testId={`key-layer-${layerKey}`} choices={choices} patch={patch} />)}
    </div>
  );
}

/** The macro keys' switch, then a dropdown for each of Ctrl+Home and F13 to F24: dimmed while the switch is off, and still usable. */
export function MacroKeys({ settings, patch }: { settings: Settings; patch(p: SettingsPatch): void }) {
  const choices = actionChoices(settings.steps);
  return (
    <>
      <h2>Macro keys</h2>
      <div className="group">
        <Toggle label="Ctrl + keypad, Ctrl+Home and F13 to F24" note="For keyboards with macro keys, such as G-keys. While this is on, these keys work even with Num Lock on, and other apps do not get the ones MiniDJ uses."
          on={settings.macroKeys} testId="macro-switch" onChange={(on) => patch({ macroKeys: on })} />
        <div className={settings.macroKeys ? 'macros' : 'macros dim'} data-testid="macros">
          {MACRO_KEYS.map((key) => (
            <SlotChoice key={key} settings={settings} slot={{ kind: 'macro', key }} label={keyName(key)} testId={`macro-${key}`} choices={choices} patch={patch} />
          ))}
        </div>
      </div>
    </>
  );
}

/** The letter preset for keyboards without a numpad: its switch, and what Ctrl+Alt+F12 does once it is on. */
export function LetterKeys({ settings, patch }: { settings: Settings; patch(p: SettingsPatch): void }) {
  return (
    <>
      <h2>Letter keys</h2>
      <div className="group">
        <Toggle label="Keyboard without a numpad"
          note="Ctrl+Alt+F12 switches the letter keys on and off. While they are on, Ctrl+Alt with the letter on a key acts as that key. They start switched off each time MiniDJ starts."
          on={settings.letterKeys} testId="letter-switch" onChange={(on) => patch({ letterKeys: on })} />
      </div>
    </>
  );
}

/**
 * The keypad picture beside the chosen key's dropdowns (9 at first), the macro keys and the letter preset
 * under them, and Restore the default keys, which asks first.
 */
export function KeysSection({ settings, patch }: SectionProps) {
  // Kept while the settings change; the section opens on 9 each time it is shown.
  const [chosen, choose] = useState<KeypadKey>('9');
  // Restore asks first, in the button's place. Used from the keyboard (a click with no mouse press), the
  // focus goes to the question's Cancel and, once answered, back to the button; a mouse moves no focus.
  const [restore, setRestore] = useState({ asking: false, byKeyboard: false });
  const answer = (e: MouseEvent, yes: boolean) => {
    if (yes) patch(restoreKeysPatch(settings));
    setRestore({ asking: false, byKeyboard: e.detail === 0 });
  };
  return (
    <>
      <p className="intro">What each key on the keypad does. Choose a key to change it.</p>
      <div className="key-editor">
        <KeyPicture settings={settings} selected={chosen} onSelect={choose} />
        <KeyInspector settings={settings} keyId={chosen} patch={patch} />
      </div>
      <MacroKeys settings={settings} patch={patch} />
      <LetterKeys settings={settings} patch={patch} />
      <div className="actions">
        {restore.asking ? (
          <>
            <p className="warning question">Put every key back as MiniDJ first had them? The macro-keys switch stays as it is.</p>
            <button type="button" className="button" data-testid="keys-restore-yes" onClick={(e) => answer(e, true)}>Restore</button>
            <button type="button" className="button" data-testid="keys-restore-no" autoFocus={restore.byKeyboard} onClick={(e) => answer(e, false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="button" data-testid="keys-restore" autoFocus={restore.byKeyboard} onClick={(e) => setRestore({ asking: true, byKeyboard: e.detail === 0 })}>
            Restore the default keys
          </button>
        )}
      </div>
    </>
  );
}

export const keysSection: SettingsSection = { id: 'keys', title: 'Keys', Component: KeysSection };
