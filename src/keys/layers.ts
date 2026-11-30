import type { MusicActionId } from '../shared/actions';
import type { KeypadKey, Settings } from '../shared/settings';
import { MOD_ENTER, MOD_STAR } from './keyIds';

/** The settings the layers read. */
export type LayerRules = Pick<Settings, 'musicKeys' | 'musicStarKeys'>;
export type LayerTable = Readonly<Partial<Record<KeypadKey, MusicActionId | 'none'>>>;

/** A keypad key that, held, gives the other keys a second set of actions. */
export interface KeyLayer {
  key: KeypadKey;
  /** The modifier bit the hook sets on keys pressed while this key is held. */
  bit: number;
  table(s: LayerRules): LayerTable;
}

const NO_ASSIGNMENTS: LayerTable = Object.freeze({});

/** Enter first: when both bits arrive on one key, Enter's layer wins. */
export const KEY_LAYERS: readonly KeyLayer[] = [
  { key: 'enter', bit: MOD_ENTER, table: () => NO_ASSIGNMENTS },
  { key: '*', bit: MOD_STAR, table: (s) => s.musicStarKeys },
];

/** The layer key's own action is assigned, or any key of its table is. */
export function layerInUse(layer: KeyLayer, s: LayerRules): boolean {
  if (s.musicKeys[layer.key] !== 'none') return true;
  return Object.values(layer.table(s)).some((a) => a !== undefined && a !== 'none');
}
