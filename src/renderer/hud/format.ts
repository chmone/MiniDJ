// How the HUD writes its values. Pure functions, shared by the page and the tests.
import { dialFilter } from '../../shared/music';
import type { AppState } from '../../shared/state';

/** Positions this close to the centre read as the centre. */
const CENTRE_TOLERANCE = 0.05;
/** The level meter's floor; 0 dB fills it. */
const METER_FLOOR_DB = -60;

/** Always signed, one decimal: "+1.9", "-3.8"; anything that rounds to zero is "+0.0". */
export function formatDb(db: number): string {
  const digits = Math.abs(db).toFixed(1);
  if (digits === '0.0') return '+0.0';
  return (db < 0 ? '-' : '+') + digits;
}

/** "+0.0 dB". */
export function formatGain(db: number): string {
  return `${formatDb(db)} dB`;
}

function formatHz(hz: number): string {
  const whole = Math.round(hz);
  if (whole < 1000) return `${whole}Hz`;
  return `${Number((hz / 1000).toFixed(1))}kHz`;
}

/** "CENTER", "LP 16kHz", "LP 250Hz", "HP 35Hz", "HP 2.6kHz"; in-between positions show in-between cutoffs. */
export function formatFilter(pos: number): string {
  if (Math.abs(pos) < CENTRE_TOLERANCE) return 'CENTER';
  const f = dialFilter(pos);
  return `${f.mode === 'lp' ? 'LP' : 'HP'} ${formatHz(f.hz)}`;
}

export type StatusText = 'PLAYING' | 'CLUTCH' | 'MUTED' | 'NO SOUND' | 'NO INPUT' | 'STARTING' | 'CHECK OUTPUT' | 'NO CABLE' | 'NO SPEAKERS' | 'MIC BLOCKED' | 'NO GUARD' | 'NOT SET UP' | 'HELPER BLOCKED'
  | typeof ENGINE_STOPPED_TEXT;

/** What the HUD says when the audio engine has stopped and could not be started again (it is still tried). */
export const ENGINE_STOPPED_TEXT = 'AUDIO STOPPED · RESTART MINIDJ';

/**
 * The routing problems the HUD names. A missing helper is not one: machines without it simply do not
 * route. A helper that is there but could not be started is (`HELPER BLOCKED`).
 */
const ROUTING_TEXT: Partial<Record<NonNullable<AppState['routing']['problem']>, StatusText>> = {
  'not-following': 'CHECK OUTPUT', 'no-cable': 'NO CABLE', 'no-speakers': 'NO SPEAKERS', 'mic-blocked': 'MIC BLOCKED', 'no-guard': 'NO GUARD', 'not-set-up': 'NOT SET UP', 'helper-blocked': 'HELPER BLOCKED',
};

/**
 * What the music is doing, most important first: an engine that stopped for good comes before all
 * else, and a routing problem, which explains a missing input, comes right after STARTING.
 */
export function statusText(s: AppState): StatusText {
  if (s.engineStopped) return ENGINE_STOPPED_TEXT;
  const e = s.engine;
  if (!e || !e.audioFlowing || e.input.status === 'starting') return 'STARTING';
  const routing = s.routing?.problem ? ROUTING_TEXT[s.routing.problem] : undefined;
  if (routing) return routing;
  if (e.input.status === 'missing') return 'NO INPUT';
  if (e.music.muted) return 'MUTED';
  if (e.music.clutched) return 'CLUTCH';
  if (e.input.status === 'silent') return 'NO SOUND';
  return 'PLAYING';
}

export type BadgeText = 'KEYPAD ARMED' | 'NUM LOCK ON' | 'KEYPAD OFF' | 'KEYS UNAVAILABLE';

/** The badge's colour, as a CSS value. */
export const BADGE_COLOUR: Record<BadgeText, string> = { 'KEYPAD ARMED': 'var(--green)', 'NUM LOCK ON': 'var(--orange)', 'KEYPAD OFF': 'var(--muted)', 'KEYS UNAVAILABLE': 'var(--red)' };

/** The keypad badge: keys that cannot be had first (switching the keypad on would not help), then the switch, then Num Lock. */
export function badgeText(k: AppState['keypad']): BadgeText {
  if (!k.available) return 'KEYS UNAVAILABLE';
  if (!k.switchOn) return 'KEYPAD OFF';
  if (!k.numLockOff) return 'NUM LOCK ON';
  return 'KEYPAD ARMED';
}

/** How full the level meter is for a peak of `db`: 0 at -60 dB or below, 1 at 0 dB or above. */
export function meterFraction(db: number): number {
  if (!(db > METER_FLOOR_DB)) return 0;
  return Math.min(1, (db - METER_FLOOR_DB) / -METER_FLOOR_DB);
}
