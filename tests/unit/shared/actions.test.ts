import { expect, test } from 'vitest';
import { ACTION_LABELS, MUSIC_ACTIONS, DEFAULT_STEPS, actionLabel, formatAmount, sanitizeSteps, type MusicActionId } from '../../../src/shared/actions';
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
  expect(MUSIC_ACTIONS.slice(34, -2).map((id) => [id, ACTION_LABELS[id]])).toEqual([
    ['loop_toggle', 'Loop on / off'], ['loop_halve', 'Loop ÷ 2'], ['loop_double', 'Loop × 2'], ['roll_1', 'Roll 1 beat'], ['roll_1_2', 'Roll ½ beat'], ['roll_1_4', 'Roll ¼ beat'],
    ['sweep_lp', 'LP sweep'], ['sweep_hp', 'HP sweep'], ['echo', 'Echo'], ['reverb', 'Reverb'], ['brake', 'Brake / back'], ['bass_kill', 'Bass kill'], ['catch_up', 'Catch up'],
    ['fx_next', 'Next effect'], ['fx_hold', 'Hold effect'],
  ]);
});
test('the record key, then the look-ahead switch, are the last actions, with their labels', () => {
  expect(MUSIC_ACTIONS.slice(-2)).toEqual(['record_toggle', 'look_ahead']);
  expect(ACTION_LABELS.record_toggle).toBe('Record on / off'); expect(ACTION_LABELS.look_ahead).toBe('Look-ahead on / off');
});
test('the step sizes and their defaults', () => {
  expect(DEFAULT_STEPS).toEqual({ eqDb: 1.92, volumeDb: 2, filter: 1, bigEqDb: 6, bigVolumeDb: 6, bigFilter: 4 }); expect(Object.isFrozen(DEFAULT_STEPS)).toBe(true);
});
test('step sizes are checked field by field: decibels clamped, whole steps clamped, a fraction of a step or garbage gives the default', () => {
  expect(sanitizeSteps({ eqDb: 0.1, volumeDb: 9, filter: 5, bigEqDb: 0, bigVolumeDb: 20, bigFilter: 13 })).toEqual({ eqDb: 0.5, volumeDb: 6, filter: 3, bigEqDb: 1, bigVolumeDb: 12, bigFilter: 12 });
  expect(sanitizeSteps({ eqDb: 3, filter: 1.5, bigFilter: 2.5 })).toEqual({ ...DEFAULT_STEPS, eqDb: 3 });
  expect(sanitizeSteps({ filter: 0, bigFilter: -4 })).toEqual({ ...DEFAULT_STEPS, filter: 1, bigFilter: 1 });
  for (const raw of [null, 'x', [], { eqDb: 'big', volumeDb: Number.NaN, bigEqDb: Infinity }]) expect(sanitizeSteps(raw)).toEqual(DEFAULT_STEPS);
  const a = sanitizeSteps(null); a.eqDb = 5; expect(DEFAULT_STEPS.eqDb).toBe(1.92);
});
test('with the default steps every label is exactly the one shown today', () => {
  for (const id of [...MUSIC_ACTIONS, 'none'] as const) expect(actionLabel(id, DEFAULT_STEPS), id).toBe(ACTION_LABELS[id]);
});
test('labels follow the step sizes', () => {
  const steps = { eqDb: 3, volumeDb: 1.5, filter: 2, bigEqDb: 9, bigVolumeDb: 10.5, bigFilter: 1 };
  const ids: MusicActionId[] = ['high_up', 'mid_down', 'low_up', 'music_down', 'music_up', 'filter_down', 'filter_up', 'high_up_big', 'music_down_big', 'filter_down_big', 'filter_up_big', 'clutch'];
  expect(ids.map((id) => actionLabel(id, steps))).toEqual(['Highs +3 dB', 'Mids −3 dB', 'Bass +3 dB', 'Music −1.5 dB', 'Music +1.5 dB', 'Filter 2 darker', 'Filter 2 brighter', 'Highs +9 dB', 'Music −10.5 dB', 'Filter darker', 'Filter brighter', 'Clutch toggle']);
  expect([1.92, 2, 0.5, 1.234, 12].map(formatAmount)).toEqual(['1.92', '2', '0.5', '1.23', '12']);
});
