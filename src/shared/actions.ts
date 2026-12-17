export const MUSIC_ACTIONS = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_fade_up','music_fade_down','music_clutch_fade','music_bass_drop','music_normalize','bass_cut_boost','bass_reset','high_down_big','high_up_big','mid_down_big','mid_up_big','low_down_big','low_up_big','filter_down_big','filter_up_big','music_down_big','music_up_big','eq_kill','eq_reset','filter_center','reset_all','loop_toggle','loop_halve','loop_double','roll_1','roll_1_2','roll_1_4','sweep_lp','sweep_hp','echo','reverb','brake','bass_kill','catch_up','fx_next','fx_hold','record_toggle','look_ahead'] as const;
export type MusicActionId = (typeof MUSIC_ACTIONS)[number];
export interface ActionEvent { id: MusicActionId; phase: 'down' | 'up' }

export const ACTION_LABELS: Record<MusicActionId | 'none', string> = {
  none: 'No assignment',
  low_down: 'Bass −1.92 dB',
  low_up: 'Bass +1.92 dB',
  mid_down: 'Mids −1.92 dB',
  mid_up: 'Mids +1.92 dB',
  high_down: 'Highs −1.92 dB',
  high_up: 'Highs +1.92 dB',
  filter_down: 'Filter darker',
  filter_up: 'Filter brighter',
  filter_toggle: 'Toggle music filter',
  music_down: 'Music −2 dB',
  music_up: 'Music +2 dB',
  music_mute: 'Music mute toggle',
  clutch: 'Clutch toggle',
  music_fade_up: 'Music fade +2 dB',
  music_fade_down: 'Music fade −2 dB',
  music_clutch_fade: 'Music clutch fade',
  music_bass_drop: 'Bass drop / boost',
  music_normalize: 'Normalize EQ and gain',
  bass_cut_boost: 'Bass cut / boost',
  bass_reset: 'Bass reset',
  high_down_big: 'Highs −6 dB',
  high_up_big: 'Highs +6 dB',
  mid_down_big: 'Mids −6 dB',
  mid_up_big: 'Mids +6 dB',
  low_down_big: 'Bass −6 dB',
  low_up_big: 'Bass +6 dB',
  filter_down_big: 'Filter 4 darker',
  filter_up_big: 'Filter 4 brighter',
  music_down_big: 'Music −6 dB',
  music_up_big: 'Music +6 dB',
  eq_kill: 'EQ kill toggle',
  eq_reset: 'EQ reset',
  filter_center: 'Filter to centre',
  reset_all: 'Reset all',
  loop_toggle: 'Loop on / off',
  loop_halve: 'Loop ÷ 2',
  loop_double: 'Loop × 2',
  roll_1: 'Roll 1 beat',
  roll_1_2: 'Roll ½ beat',
  roll_1_4: 'Roll ¼ beat',
  sweep_lp: 'LP sweep',
  sweep_hp: 'HP sweep',
  echo: 'Echo',
  reverb: 'Reverb',
  brake: 'Brake / back',
  bass_kill: 'Bass kill',
  catch_up: 'Catch up',
  fx_next: 'Next effect',
  fx_hold: 'Hold effect',
  record_toggle: 'Record on / off',
  look_ahead: 'Look-ahead on / off',
};

/** How far each key step moves: the small steps (EQ, music volume, filter) and the big ones under `*`. */
export interface Steps { eqDb: number; volumeDb: number; filter: number; bigEqDb: number; bigVolumeDb: number; bigFilter: number }
export const DEFAULT_STEPS: Steps = Object.freeze({ eqDb: 1.92, volumeDb: 2, filter: 1, bigEqDb: 6, bigVolumeDb: 6, bigFilter: 4 });

const stepDb = (v: unknown, dflt: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
const stepWhole = (v: unknown, dflt: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : dflt;

/** Step sizes from anything: each field kept (clamped) or given its default; always a fresh object. */
export function sanitizeSteps(raw: unknown): Steps {
  const r = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_STEPS;
  return {
    eqDb: stepDb(r.eqDb, d.eqDb, 0.5, 6),
    volumeDb: stepDb(r.volumeDb, d.volumeDb, 0.5, 6),
    filter: stepWhole(r.filter, d.filter, 1, 3),
    bigEqDb: stepDb(r.bigEqDb, d.bigEqDb, 1, 12),
    bigVolumeDb: stepDb(r.bigVolumeDb, d.bigVolumeDb, 1, 12),
    bigFilter: stepWhole(r.bigFilter, d.bigFilter, 1, 12),
  };
}

/** A number with at most two decimals and no trailing zeros: 1.92, 2, 0.5. */
export function formatAmount(n: number): string {
  return String(Math.round(n * 100) / 100);
}

const BAND_NAME: Record<string, string> = { low: 'Bass', mid: 'Mids', high: 'Highs' };

/** The label of an action for the given step sizes (the minus is U+2212). */
export function actionLabel(id: MusicActionId | 'none', steps: Steps): string {
  const band = /^(low|mid|high)_(down|up)(_big)?$/.exec(id);
  if (band) return `${BAND_NAME[band[1] ?? 'low']} ${band[2] === 'down' ? '−' : '+'}${formatAmount(band[3] ? steps.bigEqDb : steps.eqDb)} dB`;
  const music = /^music_(down|up)(_big)?$/.exec(id);
  if (music) return `Music ${music[1] === 'down' ? '−' : '+'}${formatAmount(music[2] ? steps.bigVolumeDb : steps.volumeDb)} dB`;
  const filter = /^filter_(down|up)(_big)?$/.exec(id);
  if (filter) {
    const n = filter[2] ? steps.bigFilter : steps.filter;
    const word = filter[1] === 'down' ? 'darker' : 'brighter';
    return n === 1 ? `Filter ${word}` : `Filter ${n} ${word}`;
  }
  return ACTION_LABELS[id];
}

export interface Feel { tapSeconds: number; holdDelaySeconds: number; holdSecondsCentreToEnd: number }
export const DEFAULT_FEEL: Feel = { tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 };
