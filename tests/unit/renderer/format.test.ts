import { expect, test } from 'vitest';
import { BADGE_COLOUR, badgeText, compactStatus, ENGINE_STOPPED_TEXT, formatDb, formatFilter, formatGain, formatTempo, fxLine, ladderLit, LADDER_SIDE_SEGMENTS, meterFraction, meterSegmentsLit, METER_SEGMENTS, recMark, STATUS_COLOUR, statusText, withRec, type FxPart } from '../../../src/renderer/hud/format';
import type { LoopDeckState } from '../../../src/dsp/loopDeck';
import type { FxState } from '../../../src/dsp/fx/musicFx';
import type { AppState, EngineState } from '../../../src/shared/state';
test('values read like the old HUD', () => { expect(formatDb(1.92)).toBe('+1.9'); expect(formatDb(-3.84)).toBe('-3.8'); expect(formatDb(0)).toBe('+0.0'); expect(formatGain(-2)).toBe('-2.0 dB'); expect(formatFilter(0)).toBe('CENTER'); expect(formatFilter(-1)).toBe('LP 16kHz'); expect(formatFilter(-12)).toBe('LP 250Hz'); expect(formatFilter(1)).toBe('HP 35Hz'); expect(formatFilter(12)).toBe('HP 2.6kHz'); });

test('values near zero show as +0.0', () => {
  expect(formatDb(-0.04)).toBe('+0.0'); expect(formatDb(0.04)).toBe('+0.0'); expect(formatDb(-0)).toBe('+0.0');
  expect(formatDb(-0.05)).toBe('-0.1'); expect(formatDb(12)).toBe('+12.0'); expect(formatGain(0.01)).toBe('+0.0 dB');
});

test('the filter shows every table value and in-between positions while the dial moves', () => {
  expect(formatFilter(-3)).toBe('LP 7.5kHz'); expect(formatFilter(-8)).toBe('LP 1kHz'); expect(formatFilter(-9)).toBe('LP 700Hz');
  expect(formatFilter(10)).toBe('HP 1.1kHz'); expect(formatFilter(11)).toBe('HP 1.7kHz');
  expect(formatFilter(0.04)).toBe('CENTER'); expect(formatFilter(-0.049)).toBe('CENTER');
  // Half-way between 7.5 kHz and 5 kHz is about 6.1 kHz in log frequency.
  expect(formatFilter(-3.5)).toBe('LP 6.1kHz');
  // Half-way between 35 Hz and 50 Hz is about 42 Hz.
  expect(formatFilter(1.5)).toBe('HP 42Hz');
  // Just off centre on the low-pass side, the cutoff is just under the open 20 kHz.
  expect(formatFilter(-0.1)).toBe('LP 19.6kHz');
  // A cutoff that rounds up to 1000 Hz is shown in kHz.
  expect(formatFilter(-8.001)).toBe('LP 1kHz'); expect(formatFilter(-7.999)).toBe('LP 1kHz');
});

const engine = (over: Partial<EngineState> = {}, music: Partial<EngineState['music']> = {}, input: Partial<EngineState['input']> = {}): EngineState => ({
  seq: 1, audioFlowing: true,
  input: { status: 'ok', label: 'Cable', fillMs: 80, underruns: 0, ...input },
  music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20], ...music },
  ...over,
});
const app = (e: EngineState | null, keypad: Partial<AppState['keypad']> = {}): AppState => ({
  engine: e, mode: 'music', keypad: { switchOn: true, numLockOff: true, armed: true, available: true, ...keypad },
  hud: { view: 'large', opacity: 0.94 }, source: { label: 'MUSIC' },
  routing: { cable: 'on', holding: true, apps: [], problem: null },
});
const withProblem = (s: AppState, problem: AppState['routing']['problem']): AppState => ({ ...s, routing: { ...s.routing, problem } });

test('a routing problem is named', () => {
  expect(statusText(withProblem(app(engine()), 'not-following'))).toBe('CHECK OUTPUT');
  expect(statusText(withProblem(app(engine()), 'no-cable'))).toBe('NO CABLE');
  expect(statusText(withProblem(app(engine()), 'no-speakers'))).toBe('NO SPEAKERS');
  expect(statusText(withProblem(app(engine()), 'mic-blocked'))).toBe('MIC BLOCKED');
  expect(statusText(withProblem(app(engine()), 'no-guard'))).toBe('NO GUARD');
  expect(statusText(withProblem(app(engine()), 'not-set-up'))).toBe('NOT SET UP');
  // A missing helper is how every machine without one runs; it is not shown as a problem.
  expect(statusText(withProblem(app(engine()), 'helper-missing'))).toBe('PLAYING');
});

test('a routing problem comes before what the music is doing, but not before STARTING', () => {
  for (const [problem, text] of [['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['no-speakers', 'NO SPEAKERS'], ['mic-blocked', 'MIC BLOCKED'], ['no-guard', 'NO GUARD'], ['not-set-up', 'NOT SET UP']] as const) {
    expect(statusText(withProblem(app(engine({}, { muted: true })), problem))).toBe(text);
    expect(statusText(withProblem(app(engine({}, { clutched: true })), problem))).toBe(text);
    expect(statusText(withProblem(app(engine({}, {}, { status: 'silent' })), problem))).toBe(text);
    expect(statusText(withProblem(app(engine({}, {}, { status: 'missing' })), problem))).toBe(text);
    expect(statusText(withProblem(app(engine()), problem))).toBe(text);
    expect(statusText(withProblem(app(null), problem))).toBe('STARTING');
    expect(statusText(withProblem(app(engine({ audioFlowing: false })), problem))).toBe('STARTING');
    expect(statusText(withProblem(app(engine({}, {}, { status: 'starting' })), problem))).toBe('STARTING');
  }
});

test('a helper that cannot be started is named, apart from a missing one, and ranked with the other routing problems', () => {
  expect(statusText(withProblem(app(engine()), 'helper-blocked'))).toBe('HELPER LOST');
  expect(statusText(withProblem(app(engine({}, { muted: true }, { status: 'missing' })), 'helper-blocked'))).toBe('HELPER LOST');
  expect(statusText(withProblem(app(engine({}, {}, { status: 'starting' })), 'helper-blocked'))).toBe('STARTING');
  expect(statusText(withProblem(app(engine()), 'helper-missing'))).toBe('PLAYING');
});

test('an audio engine that stopped and could not be started again is said before anything else', () => {
  const stopped = (s: AppState): AppState => ({ ...s, engineStopped: true });
  expect(statusText(stopped(app(null)))).toBe('AUDIO STOPPED · RESTART MINIDJ');
  expect(statusText(stopped(withProblem(app(engine({ audioFlowing: false })), 'no-guard')))).toBe('AUDIO STOPPED · RESTART MINIDJ');
  expect(statusText(app(null))).toBe('STARTING');
});

test('after a wake, before MiniDJ has taken hold, the HUD says STARTING', () => {
  const waking = (s: AppState): AppState => ({ ...s, routing: { ...s.routing, holding: false, waking: true } });
  expect(statusText(waking(app(engine({}, {}, { status: 'missing' }))))).toBe('STARTING');
  expect(statusText(app(engine({}, {}, { status: 'missing' })))).toBe('NO INPUT');
  expect(statusText({ ...waking(app(engine())), engineStopped: true })).toBe('AUDIO STOPPED · RESTART MINIDJ');
});

test('a blocked helper is named even while Windows wakes; other problems wait behind STARTING', () => {
  const waking = (s: AppState): AppState => ({ ...s, routing: { ...s.routing, holding: false, waking: true } });
  expect(statusText(waking(withProblem(app(engine()), 'helper-blocked')))).toBe('HELPER LOST');
  expect(statusText(waking(withProblem(app(engine()), 'no-speakers')))).toBe('STARTING');
});

test('the status says what matters most first', () => {
  expect(statusText(app(null))).toBe('STARTING');
  expect(statusText(app(engine({ audioFlowing: false }, { muted: true }, { status: 'missing' })))).toBe('STARTING');
  expect(statusText(app(engine({}, { muted: true }, { status: 'starting' })))).toBe('STARTING');
  expect(statusText(app(engine({}, { muted: true, clutched: true }, { status: 'missing' })))).toBe('NO INPUT');
  expect(statusText(app(engine({}, { muted: true, clutched: true }, { status: 'silent' })))).toBe('MUTED');
  expect(statusText(app(engine({}, { clutched: true }, { status: 'silent' })))).toBe('CLUTCH');
  expect(statusText(app(engine({}, {}, { status: 'silent' })))).toBe('NO SOUND');
  expect(statusText(app(engine()))).toBe('PLAYING');
});

test('the badge shows the keypad switch, then Num Lock', () => {
  expect(badgeText(app(null).keypad)).toBe('KEYPAD ARMED');
  expect(badgeText(app(null, { numLockOff: false, armed: false }).keypad)).toBe('NUM LOCK ON');
  expect(badgeText(app(null, { switchOn: false, numLockOff: false, armed: false }).keypad)).toBe('KEYPAD OFF');
  expect(badgeText(app(null, { switchOn: false, armed: false }).keypad)).toBe('KEYPAD OFF');
});

test('the badge says keys are unavailable before anything else, in red', () => {
  for (const keypad of [{}, { switchOn: false, armed: false }, { numLockOff: false, armed: false }, { switchOn: false, numLockOff: false, armed: false }]) {
    expect(badgeText(app(null, { ...keypad, available: false }).keypad)).toBe('KEYS UNAVAILABLE');
  }
  expect(BADGE_COLOUR['KEYS UNAVAILABLE']).toBe('var(--red)');
});

test('the meter spans -60 to 0 dB', () => {
  expect(meterFraction(-Infinity)).toBe(0); expect(meterFraction(-60)).toBe(0); expect(meterFraction(-30)).toBe(0.5);
  expect(meterFraction(0)).toBe(1); expect(meterFraction(6)).toBe(1); expect(meterFraction(NaN)).toBe(0);
});

test('the meter lights whole segments: 24 over -60 to 0 dB', () => {
  expect(METER_SEGMENTS).toBe(24);
  expect([0, 0.02, 0.021, 0.5, 0.99, 1, 2, -1, Number.NaN].map(meterSegmentsLit)).toEqual([0, 0, 1, 12, 24, 24, 24, 0, 0]);
});
test('a ladder lights one segment a side per twelfth of its range, from the centre', () => {
  expect(LADDER_SIDE_SEGMENTS).toBe(12);
  expect(ladderLit(1.92, 12)).toBe(2); expect(ladderLit(-3.84, 12)).toBe(-4); expect(ladderLit(12, 12)).toBe(12); expect(ladderLit(-99, 12)).toBe(-12);
  expect(ladderLit(0.5, 12)).toBe(1); expect(ladderLit(0.4, 12)).toBe(0); expect(ladderLit(-0.4, 12)).toBe(0); expect(ladderLit(null, 12)).toBe(0); expect(ladderLit(Number.NaN, 12)).toBe(0);
  expect(ladderLit(-3, 12)).toBe(-3); expect(ladderLit(6, 12)).toBe(6);
});
test('the status is ivory while all is well, amber for what a key or a click fixes, red for faults', () => {
  expect(STATUS_COLOUR).toEqual({
    PLAYING: 'var(--ivory)', STARTING: 'var(--legend)', CLUTCH: 'var(--amber)', MUTED: 'var(--amber)', 'NO SOUND': 'var(--amber)', 'CHECK OUTPUT': 'var(--amber)',
    'NO INPUT': 'var(--red)', 'NO CABLE': 'var(--red)', 'NO SPEAKERS': 'var(--red)', 'MIC BLOCKED': 'var(--red)', 'NO GUARD': 'var(--red)', 'NOT SET UP': 'var(--red)', 'HELPER LOST': 'var(--red)', 'AUDIO STOPPED · RESTART MINIDJ': 'var(--red)',
  });
  expect(BADGE_COLOUR).toEqual({ 'KEYPAD ARMED': 'var(--ivory)', 'NUM LOCK ON': 'var(--amber)', 'KEYPAD OFF': 'var(--legend)', 'KEYS UNAVAILABLE': 'var(--red)', 'LETTER KEYS ARMED': 'var(--ivory)' });
});
test('the badge says when the letter keys are armed, before Num Lock', () => {
  const k = { switchOn: true, numLockOff: false, armed: false, available: true };
  expect(badgeText({ ...k, lettersArmed: true })).toBe('LETTER KEYS ARMED'); expect(badgeText(k)).toBe('NUM LOCK ON');
  expect(badgeText({ ...k, switchOn: false, lettersArmed: true })).toBe('KEYPAD OFF'); expect(badgeText({ ...k, available: false, lettersArmed: true })).toBe('KEYS UNAVAILABLE');
});
const tape = (o: Partial<LoopDeckState> = {}): LoopDeckState => ({ loopBeats: 4, mode: 'live', rollBeats: null, exiting: false, behindMs: 0, ...o });
const fx = (o: Partial<FxState> = {}): FxState => ({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false, ...o });
const line = (t?: LoopDeckState, f?: FxState) => fxLine(engine({ tape: t, fx: f }));
test('the effects line: the loop, the chosen extra effect, the effects that are on, and how far behind', () => { // R-l12
  expect(line(tape(), fx())).toEqual([{ text: 'LOOP 4', colour: 'legend' }, { text: 'FLANGER', colour: 'legend' }]);
  expect(line(tape({ mode: 'loop', loopBeats: 0.125 }), fx({ extra: 'gate', extraOn: true, echo: true }))).toEqual([{ text: 'LOOP 1/8', colour: 'hot' }, { text: 'GATE', colour: 'hot' }, { text: 'ECHO', colour: 'hot' }]);
  expect(line(tape({ mode: 'roll', rollBeats: 0.5, loopBeats: 8 }), fx({ extra: 'crush', reverb: true, sweepLp: true, sweepHp: true, bassKill: true }))).toEqual([
    { text: 'ROLL 1/2', colour: 'hot' }, { text: 'CRUSH', colour: 'legend' }, { text: 'REVERB', colour: 'hot' }, { text: 'LP SWEEP', colour: 'hot' }, { text: 'HP SWEEP', colour: 'hot' }, { text: 'BASS KILL', colour: 'hot' },
  ]);
  for (const mode of ['brake', 'stopped'] as const) expect(line(tape({ mode }), fx())[0]).toEqual({ text: 'BRAKE', colour: 'hot' });
  expect(line(tape({ mode: 'delayed', behindMs: 3900, loopBeats: 2 }), fx({ extra: 'phaser' }))).toEqual([{ text: 'LOOP 2', colour: 'legend' }, { text: 'PHASER', colour: 'legend' }, { text: '-3.9 s', colour: 'amber' }]);
  expect([0.125, 0.25, 0.5, 1, 2, 4, 8].map((b) => line(tape({ loopBeats: b }))[0]!.text)).toEqual(['LOOP 1/8', 'LOOP 1/4', 'LOOP 1/2', 'LOOP 1', 'LOOP 2', 'LOOP 4', 'LOOP 8']);
  expect(line()).toEqual([]); expect(fxLine(null)).toEqual([]); // nothing before the engine has said anything about them
});
test('the compact status line adds only what is on or behind', () => { // R5.9
  const p = (text: string, colour: FxPart['colour']): FxPart => ({ text, colour });
  expect(compactStatus('PLAYING', [p('LOOP 4', 'hot'), p('GATE', 'hot')])).toBe('PLAYING · LOOP 4  GATE');
  expect(compactStatus('PLAYING', [p('LOOP 4', 'legend'), p('FLANGER', 'legend')])).toBe('PLAYING');
  expect(compactStatus('MUTED', [p('LOOP 4', 'legend'), p('FLANGER', 'legend'), p('-3.9 s', 'amber')])).toBe('MUTED · -3.9 s');
});
test('the tempo reads in whole beats a minute, and not at all without one', () => {
  expect(formatTempo(124)).toBe('124 BPM'); expect(formatTempo(123.6)).toBe('124 BPM'); expect(formatTempo(null)).toBe(''); expect(formatTempo(undefined)).toBe('');
});
test('the REC mark, and the compact status while recording', () => {
  const rec = (on: boolean, seconds: number) => ({ on, seconds, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null });
  expect(recMark(undefined)).toEqual({ text: '○ REC', on: false }); expect(recMark(rec(false, 12))).toEqual({ text: '○ REC', on: false });
  expect(recMark(rec(true, 75))).toEqual({ text: '● REC 1:15', on: true }); expect(recMark(rec(true, 3725)).text).toBe('● REC 1:02:05');
  expect(withRec('PLAYING', 'PLAYING', rec(true, 75))).toBe('PLAYING · REC 1:15'); expect(withRec('PLAYING', 'PLAYING', undefined)).toBe('PLAYING');
  expect(withRec(ENGINE_STOPPED_TEXT, ENGINE_STOPPED_TEXT, rec(true, 5))).toBe(ENGINE_STOPPED_TEXT);
});
