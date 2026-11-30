import { expect, test } from 'vitest';
import { ACTION_LABELS, MUSIC_ACTIONS } from '../../../src/shared/actions';
test('the new actions follow the old ones, each with its label', () => {
  expect(MUSIC_ACTIONS.indexOf('bass_reset')).toBe(19);
  expect(MUSIC_ACTIONS.slice(20, 34).map((id) => [id, ACTION_LABELS[id]])).toEqual([
    ['high_down_big', 'Highs −6 dB'], ['high_up_big', 'Highs +6 dB'], ['mid_down_big', 'Mids −6 dB'], ['mid_up_big', 'Mids +6 dB'],
    ['low_down_big', 'Bass −6 dB'], ['low_up_big', 'Bass +6 dB'], ['filter_down_big', 'Filter 4 darker'], ['filter_up_big', 'Filter 4 brighter'],
    ['music_down_big', 'Music −6 dB'], ['music_up_big', 'Music +6 dB'], ['eq_kill', 'EQ kill toggle'], ['eq_reset', 'EQ reset'],
    ['filter_center', 'Filter to centre'], ['reset_all', 'Reset all'],
  ]);
});
