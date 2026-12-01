// How the HUD writes its values. Pure functions, shared by the page and the tests.
import { dialFilter } from '../../shared/music';
import type { AppEngineState, AppState, RecordState } from '../../shared/state';
import { ENGINE_STOPPED_TEXT, recordTime, type StatusText } from '../../shared/status';
import type { LiveState } from '../../shared/stream';

/** Positions this close to the centre read as the centre. */
const CENTRE_TOLERANCE = 0.05;
/** The level meter's floor; 0 dB fills it. */
const METER_FLOOR_DB = -60;
/** The level meter's LED segments, over -60 to 0 dB. */
export const METER_SEGMENTS = 24;
/** The LED segments on each side of a centre-origin ladder's centre segment. */
export const LADDER_SIDE_SEGMENTS = 12;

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

export { ENGINE_STOPPED_TEXT, statusText, type StatusText } from '../../shared/status';

/**
 * The status line's colour, as a CSS value: ivory while all is well, amber for what a key or a
 * click fixes, red for faults.
 */
export const STATUS_COLOUR: Record<StatusText, string> = {
  PLAYING: 'var(--ivory)', STARTING: 'var(--legend)', CLUTCH: 'var(--amber)', MUTED: 'var(--amber)', 'NO SOUND': 'var(--amber)', 'CHECK OUTPUT': 'var(--amber)',
  'NO INPUT': 'var(--red)', 'NO CABLE': 'var(--red)', 'NO SPEAKERS': 'var(--red)', 'MIC BLOCKED': 'var(--red)', 'NO GUARD': 'var(--red)', 'NOT SET UP': 'var(--red)',
  'HELPER LOST': 'var(--red)', [ENGINE_STOPPED_TEXT]: 'var(--red)',
};

export type BadgeText = 'KEYPAD ARMED' | 'NUM LOCK ON' | 'KEYPAD OFF' | 'KEYS UNAVAILABLE' | 'LETTER KEYS ARMED';

/** The badge's colour, as a CSS value. */
export const BADGE_COLOUR: Record<BadgeText, string> = {
  'KEYPAD ARMED': 'var(--ivory)', 'NUM LOCK ON': 'var(--amber)', 'KEYPAD OFF': 'var(--legend)', 'KEYS UNAVAILABLE': 'var(--red)', 'LETTER KEYS ARMED': 'var(--ivory)',
};

/**
 * The keypad badge: keys that cannot be had first (switching the keypad on would not help), then the switch,
 * then the letter keys of a keyboard without a numpad while they are armed (they work whatever Num Lock says),
 * then Num Lock.
 */
export function badgeText(k: AppState['keypad']): BadgeText {
  if (!k.available) return 'KEYS UNAVAILABLE';
  if (!k.switchOn) return 'KEYPAD OFF';
  if (k.lettersArmed) return 'LETTER KEYS ARMED';
  if (!k.numLockOff) return 'NUM LOCK ON';
  return 'KEYPAD ARMED';
}

/** How full the level meter is for a peak of `db`: 0 at -60 dB or below, 1 at 0 dB or above. */
export function meterFraction(db: number): number {
  if (!(db > METER_FLOOR_DB)) return 0;
  return Math.min(1, (db - METER_FLOOR_DB) / -METER_FLOOR_DB);
}

/** How many of the meter's segments light for a fill of `fraction` (0 to 1): the nearest whole number. */
export function meterSegmentsLit(fraction: number): number {
  if (!(fraction > 0)) return 0;
  return Math.round(Math.min(1, fraction) * METER_SEGMENTS);
}

/**
 * How many segments light on one side of a centre-origin ladder over ±`limit` for `value`: one per
 * twelfth of the range, rounded to the nearest; negative for the left side, 0 for none or no value.
 */
export function ladderLit(value: number | null, limit: number): number {
  if (value === null || !(Math.abs(value) > 0)) return 0;
  const lit = Math.round((Math.min(Math.abs(value), limit) / limit) * LADDER_SIDE_SEGMENTS);
  if (lit === 0) return 0;
  return value < 0 ? -lit : lit;
}

// The tape and the effects.

/** "124 BPM", rounded to a whole number; nothing without a tempo. */
export function formatTempo(bpm: number | null | undefined): string {
  return typeof bpm === 'number' && Number.isFinite(bpm) ? `${Math.round(bpm)} BPM` : '';
}

/** The look's tokens a part of the effects line takes: hot for what is on, legend for what is quiet, amber for behind. */
export type FxColour = 'hot' | 'legend' | 'amber';
export interface FxPart { text: string; colour: FxColour }

const BEATS_TEXT: Readonly<Record<number, string>> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2', 1: '1', 2: '2', 4: '4', 8: '8' };
const beatsText = (beats: number) => BEATS_TEXT[beats] ?? String(beats);

/**
 * The large view's effects line: the loop (its length, the roll or the brake), the chosen extra effect,
 * the hold effects that are on, and how far behind Spotify MiniDJ plays. Empty before the engine has said.
 */
export function fxLine(e: AppEngineState | null): FxPart[] {
  const parts: FxPart[] = [];
  const tape = e?.tape;
  const fx = e?.fx;
  if (tape) {
    if (tape.mode === 'roll' && tape.rollBeats !== null) parts.push({ text: `ROLL ${beatsText(tape.rollBeats)}`, colour: 'hot' });
    else if (tape.mode === 'brake' || tape.mode === 'stopped') parts.push({ text: 'BRAKE', colour: 'hot' });
    else parts.push({ text: `LOOP ${beatsText(tape.loopBeats)}`, colour: tape.mode === 'loop' ? 'hot' : 'legend' });
  }
  if (fx) {
    parts.push({ text: fx.extra.toUpperCase(), colour: fx.extraOn ? 'hot' : 'legend' });
    if (fx.echo) parts.push({ text: 'ECHO', colour: 'hot' });
    if (fx.reverb) parts.push({ text: 'REVERB', colour: 'hot' });
    if (fx.sweepLp) parts.push({ text: 'LP SWEEP', colour: 'hot' });
    if (fx.sweepHp) parts.push({ text: 'HP SWEEP', colour: 'hot' });
    if (fx.bassKill) parts.push({ text: 'BASS KILL', colour: 'hot' });
  }
  if (tape && tape.behindMs > 0) parts.push({ text: `-${(tape.behindMs / 1000).toFixed(1)} s`, colour: 'amber' });
  return parts;
}

/** The compact view's status line: the status, then what is on or behind; the status alone when nothing is. */
export function compactStatus(status: string, parts: readonly FxPart[]): string {
  const shown = parts.filter((p) => p.colour !== 'legend').map((p) => p.text);
  return shown.length === 0 ? status : `${status} · ${shown.join('  ')}`;
}

// ---- Recording ----

/** The REC mark: `○ REC` while not recording (and before the bus has said), `● REC <time>` while recording. */
export function recMark(r: RecordState | undefined): { text: string; on: boolean } {
  return r?.on ? { text: `● REC ${recordTime(r.seconds)}`, on: true } : { text: '○ REC', on: false };
}

/**
 * A status line with the recording's time after it while recording (`PLAYING · REC 1:15`); the line alone while
 * not recording, and whenever the audio engine has stopped (its message needs the whole line).
 */
export function withRec(line: string, status: StatusText, r: RecordState | undefined): string {
  return r?.on && status !== ENGINE_STOPPED_TEXT ? `${line} · REC ${recordTime(r.seconds)}` : line;
}

// ---- Streaming (Go Live) ----

/** The LIVE mark: its light, its text and the text's colour (a CSS value). */
export interface LiveMark { light: 'hot' | 'amber' | 'red'; text: string; colour: string }

/**
 * The LIVE mark for a live state: vermilion while live with nothing wrong, amber while starting or with a
 * warning (any problem while live, even a tunnel fault while the Wi-Fi link plays), red with no link; none while off.
 */
export function liveMark(live: LiveState | null | undefined): LiveMark | null {
  switch (live?.status) {
    case 'starting': return { light: 'amber', text: 'GOING LIVE', colour: 'var(--legend)' };
    case 'live': return live.problem === null
      ? { light: 'hot', text: `LIVE ${live.listeners}`, colour: 'var(--hot)' }
      : { light: 'amber', text: `LIVE ${live.listeners}`, colour: 'var(--amber)' };
    case 'failed': return { light: 'red', text: 'NO LINK', colour: 'var(--red)' };
    default: return null;
  }
}
