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
test('the loop, roll, brake, catch-up and effect actions follow, each with a label short enough for one line of the guide', () => { // R-l10
  expect(MUSIC_ACTIONS.indexOf('reset_all')).toBe(33);
  expect(MUSIC_ACTIONS.slice(34).map((id) => [id, ACTION_LABELS[id]])).toEqual([
    ['loop_toggle', 'Loop on / off'], ['loop_halve', 'Loop ÷ 2'], ['loop_double', 'Loop × 2'], ['roll_1', 'Roll 1 beat'], ['roll_1_2', 'Roll ½ beat'], ['roll_1_4', 'Roll ¼ beat'],
    ['sweep_lp', 'LP sweep'], ['sweep_hp', 'HP sweep'], ['echo', 'Echo'], ['reverb', 'Reverb'], ['brake', 'Brake / back'], ['bass_kill', 'Bass kill'], ['catch_up', 'Catch up'],
    ['fx_next', 'Next effect'], ['fx_hold', 'Hold effect'],
  ]);
});
