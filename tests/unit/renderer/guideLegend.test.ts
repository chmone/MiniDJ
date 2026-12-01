import { expect, test } from 'vitest';
import { guideLegend, layerLine } from '../../../src/renderer/guide/legend';
const keys = (star: string, enter: string) => [{ key: '9', label: 'Highs +1.92 dB' }, { key: '*+9', label: star }, { key: 'enter+9', label: enter }];
test('the foot names only the layers in use, the grey one first', () => { // R-l11
  expect(guideLegend(keys('Highs +6 dB', 'HP sweep'))).toBe('Grey line: hold *   ·   Vermilion line: hold Enter');
  expect(guideLegend(keys('Highs +6 dB', 'No assignment'))).toBe('Grey line: hold *');
  expect(guideLegend(keys('No assignment', 'HP sweep'))).toBe('Vermilion line: hold Enter');
  expect(guideLegend(keys('No assignment', 'No assignment'))).toBe(''); expect(guideLegend([])).toBe('');
});
test("a key's line on a layer is its label there, or nothing", () => {
  const labels = new Map([['*+9', 'Highs +6 dB'], ['enter+9', 'HP sweep'], ['enter+8', 'No assignment']]);
  expect(layerLine(labels, '*', '9')).toBe('Highs +6 dB'); expect(layerLine(labels, 'enter', '9')).toBe('HP sweep');
  expect(layerLine(labels, 'enter', '8')).toBe(''); expect(layerLine(labels, '*', '8')).toBe('');
});
