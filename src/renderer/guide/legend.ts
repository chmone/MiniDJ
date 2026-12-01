// What the key guide writes for its layers. Pure functions, shared by the page and the tests.
import type { GuideKey } from '../../preload/ui';
import { ACTION_LABELS } from '../../shared/actions';

export const STAR_LEGEND = 'Grey line: hold *';
export const ENTER_LEGEND = 'Vermilion line: hold Enter';

/** A key's line on a layer (`*` or `enter`): its label there, or nothing when it has none. */
export function layerLine(labels: ReadonlyMap<string, string>, layer: '*' | 'enter', key: string): string {
  const label = labels.get(`${layer}+${key}`);
  return label === undefined || label === ACTION_LABELS.none ? '' : label;
}

/** The guide's foot: the layers in use (any of their keys assigned), the grey one first; empty when neither is. */
export function guideLegend(keys: readonly GuideKey[]): string {
  const used = (prefix: string) => keys.some((k) => k.key.startsWith(prefix) && k.label !== ACTION_LABELS.none);
  const parts: string[] = [];
  if (used('*+')) parts.push(STAR_LEGEND);
  if (used('enter+')) parts.push(ENTER_LEGEND);
  return parts.join('   ·   ');
}
