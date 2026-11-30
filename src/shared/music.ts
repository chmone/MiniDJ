export const MUSIC_EQ_LIMIT_DB = 12;
export const MUSIC_EQ_STEP_DB = 1.92;
export const MUSIC_GAIN_MIN_DB = -60;
export const MUSIC_GAIN_MAX_DB = 12;
export const MUSIC_GAIN_STEP_DB = 2;
export const BIG_EQ_STEP_DB = 6;
export const BIG_FILTER_STEP = 4;
export const BIG_GAIN_STEP_DB = 6;
export const CLUTCH_DB = -30;
export const CLUTCH_DOWN_SECONDS = 0.3;
export const CLUTCH_UP_SECONDS = 0.4;
export const FADE_SECONDS = 0.15;
export const MUTE_FADE_SECONDS = 0.03;
export const FILTER_SWITCH_SECONDS = 0.2;
export const FILTER_POS_LIMIT = 12;
export const LP_OPEN_HZ = 20000;
export const HP_OPEN_HZ = 20;

/** Low-pass cutoffs for positions -1 to -12, indexed by |position| - 1. */
export const LP_FREQS: readonly number[] = [16000, 11000, 7500, 5000, 3300, 2200, 1500, 1000, 700, 500, 350, 250];
/** High-pass cutoffs for positions +1 to +12, indexed by |position| - 1. */
export const HP_FREQS: readonly number[] = [35, 50, 75, 110, 160, 240, 350, 500, 750, 1100, 1700, 2600];

export interface DialFilter {
  mode: 'off' | 'lp' | 'hp';
  hz: number;
}

/** Cutoff in Hz for a (possibly fractional) dial position, interpolated linearly in log-frequency; 0 for position 0. Does not allocate. */
export function dialCutoffHz(position: number): number {
  if (position === 0) return 0;
  const low = position < 0;
  const table = low ? LP_FREQS : HP_FREQS;
  const open = low ? LP_OPEN_HZ : HP_OPEN_HZ;
  const p = Math.min(Math.abs(position), FILTER_POS_LIMIT);
  const lower = Math.floor(p);
  const frac = p - lower;
  if (frac === 0) return table[lower - 1]!;
  const from = lower === 0 ? open : table[lower - 1]!;
  const to = table[lower]!;
  return Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * frac);
}

/** Mode and cutoff for a (possibly fractional) dial position. */
export function dialFilter(position: number): DialFilter {
  if (position === 0) return { mode: 'off', hz: 0 };
  return { mode: position < 0 ? 'lp' : 'hp', hz: dialCutoffHz(position) };
}
