export const MUSIC_ACTIONS = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_fade_up','music_fade_down','music_clutch_fade','music_bass_drop','music_normalize','bass_cut_boost','bass_reset'] as const;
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
};

export interface Feel { tapSeconds: number; holdDelaySeconds: number; holdSecondsCentreToEnd: number }
export const DEFAULT_FEEL: Feel = { tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 };
