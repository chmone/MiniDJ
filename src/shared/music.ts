export const MUSIC_EQ_LIMIT_DB = 12;
export const MUSIC_EQ_STEP_DB = 1.92;
export const MUSIC_GAIN_MIN_DB = -60;
export const MUSIC_GAIN_MAX_DB = 12;
export const MUSIC_GAIN_STEP_DB = 2;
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

/** Cutoff for a (possibly fractional) dial position; interpolates linearly in log-frequency. */
export function dialFilter(position: number): DialFilter {
  if (position === 0) return { mode: 'off', hz: 0 };
  const mode = position < 0 ? 'lp' : 'hp';
  const table = mode === 'lp' ? LP_FREQS : HP_FREQS;
  const open = mode === 'lp' ? LP_OPEN_HZ : HP_OPEN_HZ;
  const p = Math.min(Math.abs(position), FILTER_POS_LIMIT);
  const lower = Math.floor(p);
  const frac = p - lower;
  if (frac === 0) return { mode, hz: table[lower - 1]! };
  const from = lower === 0 ? open : table[lower - 1]!;
  const to = table[lower]!;
  return { mode, hz: Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * frac) };
}
