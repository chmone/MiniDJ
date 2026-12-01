import { expect, test } from 'vitest';
import { MusicChannel } from '../../../src/dsp/musicChannel';
import { DEFAULT_FEEL, DEFAULT_STEPS, type MusicActionId, type Steps } from '../../../src/shared/actions';
import { maxDelta, sine, toneDb } from '../../support/measure';
const SR = 48000;
const make = () => new MusicChannel(SR, DEFAULT_FEEL);
const run = (ch: MusicChannel, seconds: number) => { const n = Math.round(seconds * SR); for (let i = 0; i < n; i += 128) { const k = Math.min(128, n - i); ch.process(new Float32Array(k), new Float32Array(k), k); } };
const tap = (ch: MusicChannel, id: MusicActionId, times = 1) => { for (let i = 0; i < times; i++) { ch.handle({ id, phase: 'down' }); run(ch, 0.01); ch.handle({ id, phase: 'up' }); run(ch, 0.01); } run(ch, 0.3); };
test('EQ taps step by 1.92 dB and stop at 12', () => { const ch = make(); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(1.92, 4); tap(ch, 'high_up', 7); expect(ch.state().eqHighDb).toBe(12); tap(ch, 'low_down', 7); expect(ch.state().eqLowDb).toBe(-12); });
test('volume taps step by 2 dB between -60 and +12', () => { const ch = make(); tap(ch, 'music_down'); expect(ch.state().gainDb).toBeCloseTo(-2, 4); tap(ch, 'music_up', 9); expect(ch.state().gainDb).toBe(12); tap(ch, 'music_down', 40); expect(ch.state().gainDb).toBe(-60); });
test('filter taps move one position and stop at the ends', () => { const ch = make(); tap(ch, 'filter_down', 13); expect(ch.state().filterPos).toBe(-12); tap(ch, 'filter_up', 25); expect(ch.state().filterPos).toBe(12); });
test('holding keys turns 6 dB per second on the EQ, 6 positions per second on the filter and 18 dB per second on the volume', () => {
  const ch = make();
  for (const id of ['mid_up', 'filter_down', 'music_down'] as const) ch.handle({ id, phase: 'down' });
  run(ch, 0.25 + 1);
  for (const id of ['mid_up', 'filter_down', 'music_down'] as const) ch.handle({ id, phase: 'up' });
  const s = ch.state();
  expect(s.eqMidDb).toBeGreaterThan(1.92 + 5.7); expect(s.eqMidDb).toBeLessThan(1.92 + 6.3);
  expect(s.filterPos).toBeLessThan(-1 - 5.7); expect(s.filterPos).toBeGreaterThan(-1 - 6.3);
  expect(s.gainDb).toBeLessThan(-2 - 17.1); expect(s.gainDb).toBeGreaterThan(-2 - 18.9);
  run(ch, 1); expect(ch.state().eqMidDb).toBeCloseTo(s.eqMidDb, 3); expect(ch.state().filterPos).toBeCloseTo(s.filterPos, 3); expect(ch.state().gainDb).toBeCloseTo(s.gainDb, 3);
});
test('a hold starts a quarter of a second after the press', () => {
  const ch = make(); ch.handle({ id: 'high_up', phase: 'down' });
  run(ch, 0.24); expect(ch.state().eqHighDb).toBeCloseTo(1.92, 6);
  run(ch, 0.11); expect(ch.state().eqHighDb).toBeCloseTo(1.92 + 0.1 * 6, 2);
  ch.handle({ id: 'high_up', phase: 'up' });
});
test('a filter hold stops on the centre', () => { const ch = make(); tap(ch, 'filter_down', 2); ch.handle({ id: 'filter_up', phase: 'down' }); run(ch, 4); expect(ch.state().filterPos).toBe(0); ch.handle({ id: 'filter_up', phase: 'up' }); });
test('filter toggle keeps the position', () => { const ch = make(); tap(ch, 'filter_down', 6); tap(ch, 'filter_toggle'); expect(ch.state().filterOn).toBe(false); expect(ch.state().filterPos).toBe(-6); tap(ch, 'filter_toggle'); expect(ch.state().filterOn).toBe(true); });
test('bass actions follow the HUD', () => { const ch = make(); tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(-12); tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(8); tap(ch, 'bass_cut_boost'); expect(ch.state().eqLowDb).toBe(-12); tap(ch, 'bass_cut_boost'); expect(ch.state().eqLowDb).toBe(6); tap(ch, 'bass_reset'); expect(ch.state().eqLowDb).toBe(0); });
test('normalize clears EQ, volume and clutch', () => { const ch = make(); tap(ch, 'high_up', 3); tap(ch, 'music_down', 3); tap(ch, 'clutch'); tap(ch, 'music_normalize'); run(ch, 0.5); const s = ch.state(); for (const v of [s.eqLowDb, s.eqMidDb, s.eqHighDb, s.gainDb]) expect(v).toBeCloseTo(0, 6); expect(s.clutched).toBe(false); });
const level = (ch: MusicChannel, seconds: number, hz = 1000) => { const n = Math.round(seconds * SR); const l = sine(hz, 0.25, n), r = l.slice(); for (let i = 0; i < n; i += 128) ch.process(l.subarray(i, Math.min(n, i + 128)), r.subarray(i, Math.min(n, i + 128)), Math.min(128, n - i)); return toneDb(l, hz, SR, n - 2400); };
test('clutch reaches -30 dB in 0.3 s and returns in 0.4 s', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'clutch', phase: 'down' }); expect(level(ch, 0.15)).toBeGreaterThan(base - 29); expect(level(ch, 0.25)).toBeCloseTo(base - 30, 0); expect(ch.state().clutched).toBe(true); ch.handle({ id: 'clutch', phase: 'down' }); expect(level(ch, 0.5)).toBeCloseTo(base, 0); });
test('mute fades to silence and back', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'music_mute', phase: 'down' }); expect(level(ch, 0.2)).toBeLessThan(-100); expect(ch.state().muted).toBe(true); ch.handle({ id: 'music_mute', phase: 'down' }); expect(level(ch, 0.2)).toBeCloseTo(base, 1); });
test('fade actions take 0.15 s', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'music_fade_down', phase: 'down' }); expect(level(ch, 0.06)).toBeGreaterThan(base - 1.9); expect(level(ch, 0.3)).toBeCloseTo(base - 2, 1); });
test('no action puts a discontinuity in the sound', () => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);              // largest sample-to-sample change of a unit sine at 1 kHz
  const actions: MusicActionId[] = ['high_up', 'low_down', 'mid_up', 'music_up', 'music_down', 'filter_down', 'filter_toggle', 'music_mute', 'music_mute', 'clutch', 'clutch', 'music_bass_drop', 'music_normalize'];
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); const n = SR * 4; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice(); let a = 0;
    for (let i = 0; i < n; i += 128) { if (i % 9600 === 4864 && a < actions.length) ch.handle({ id: actions[a++]!, phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
  }
});
test('the remaining actions put no discontinuity in the sound either', () => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);              // largest sample-to-sample change of a unit sine at 1 kHz
  const actions: MusicActionId[] = ['music_clutch_fade', 'music_fade_down', 'music_fade_up', 'bass_cut_boost', 'bass_reset', 'filter_down', 'filter_down', 'filter_up', 'clutch', 'music_mute', 'music_mute', 'clutch', 'music_clutch_fade'];
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); const n = SR * 4; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice(); let a = 0;
    for (let i = 0; i < n; i += 128) { if (i % 9600 === 4864 && a < actions.length) ch.handle({ id: actions[a++]!, phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
  }
});
test('normalize restarts the bass alternations', () => { const ch = make(); tap(ch, 'music_bass_drop'); tap(ch, 'music_normalize'); tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(-12); tap(ch, 'bass_cut_boost'); tap(ch, 'music_normalize'); tap(ch, 'bass_cut_boost'); expect(ch.state().eqLowDb).toBe(-12); });
test('mashing keys keeps every value finite and in range', () => {
  const ch = make(); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32; const ids = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_bass_drop','high_down_big','high_up_big','mid_down_big','mid_up_big','low_down_big','low_up_big','filter_down_big','filter_up_big','music_down_big','music_up_big','eq_kill','eq_reset','filter_center','reset_all'] as const;
  for (let i = 0; i < 400; i++) { ch.handle({ id: ids[Math.floor(rnd() * ids.length)]!, phase: rnd() < 0.6 ? 'down' : 'up' }); const l = sine(200, 2, 256), r = l.slice(); ch.process(l, r, 256); for (const v of l) expect(Number.isFinite(v)).toBe(true); }
  const s = ch.state(); for (const v of [s.eqLowDb, s.eqMidDb, s.eqHighDb]) { expect(v).toBeGreaterThanOrEqual(-12); expect(v).toBeLessThanOrEqual(12); } expect(Math.abs(s.filterPos)).toBeLessThanOrEqual(12); expect(s.gainDb).toBeGreaterThanOrEqual(-60); expect(s.gainDb).toBeLessThanOrEqual(12);
});
test('releaseAll stops every hold', () => { const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); run(ch, 1); ch.releaseAll(); const v = ch.state().eqHighDb; run(ch, 1); expect(ch.state().eqHighDb).toBeCloseTo(v, 3); });
test('a channel started from saved settings reports them and sounds as one turned there', () => {
  const saved = { gainDb: -4, eqLowDb: 0, eqMidDb: 0, eqHighDb: 3.84, filterPos: -3, filterOn: true, muted: false, clutched: false, fadedOut: false };
  const restored = new MusicChannel(SR, DEFAULT_FEEL, saved);
  expect(restored.state()).toMatchObject(saved);
  const turned = make(); tap(turned, 'music_down', 2); tap(turned, 'high_up', 2); tap(turned, 'filter_down', 3); run(turned, 1);
  for (const hz of [1000, 8000]) expect(Math.abs(level(restored, 0.5, hz) - level(turned, 0.5, hz))).toBeLessThan(0.05);
});
test('a channel started muted, clutched or faded is so from its first frame', () => {
  const base = { gainDb: 0, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, muted: false, clutched: false, fadedOut: false };
  const open = level(make(), 0.2);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, muted: true }), 0.06)).toBeLessThan(-100);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, clutched: true }), 0.06)).toBeCloseTo(open - 30, 0);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, fadedOut: true }), 0.06)).toBeCloseTo(open - 30, 0);
});
const home = { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, gainDb: 0, muted: false, clutched: false, fadedOut: false };
test('big moves: 6 dB on each EQ band and the volume, 4 positions on the filter, and they stop at the ends', () => {
  const ch = make();
  tap(ch, 'high_up_big'); expect(ch.state().eqHighDb).toBeCloseTo(6, 6); tap(ch, 'high_up_big', 2); expect(ch.state().eqHighDb).toBe(12);
  tap(ch, 'mid_down_big'); expect(ch.state().eqMidDb).toBeCloseTo(-6, 6); tap(ch, 'mid_down_big', 2); expect(ch.state().eqMidDb).toBe(-12);
  tap(ch, 'low_up_big'); tap(ch, 'low_down_big', 2); expect(ch.state().eqLowDb).toBeCloseTo(-6, 6);
  tap(ch, 'music_down_big'); expect(ch.state().gainDb).toBeCloseTo(-6, 6); tap(ch, 'music_up_big', 4); expect(ch.state().gainDb).toBe(12);
  tap(ch, 'music_down_big', 13); expect(ch.state().gainDb).toBe(-60);
  tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-4, 6); tap(ch, 'filter_down_big', 3); expect(ch.state().filterPos).toBe(-12);
  tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBeCloseTo(-8, 6);
});
test('a big move goes on from where a tap is heading, and holding its key moves it once', () => {
  const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); ch.handle({ id: 'high_up', phase: 'up' }); ch.handle({ id: 'high_up_big', phase: 'down' }); run(ch, 2);
  expect(ch.state().eqHighDb).toBeCloseTo(7.92, 6); ch.handle({ id: 'high_up_big', phase: 'up' }); run(ch, 1); expect(ch.state().eqHighDb).toBeCloseTo(7.92, 6);
});
test('a big filter move that reaches or crosses the centre stops on it, and the next one moves on', () => {
  const ch = make(); tap(ch, 'filter_down', 2); tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBe(0);
  tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBeCloseTo(4, 6); tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBe(0);
  tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-4, 6);
});
test('the EQ kill takes every band to -12, and the second press brings back what they were', () => {
  const ch = make(); tap(ch, 'high_up'); tap(ch, 'mid_down', 2); tap(ch, 'low_up_big');
  tap(ch, 'eq_kill'); let s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb]).toEqual([-12, -12, -12]);
  tap(ch, 'high_up'); // a band moved while killed comes back to where it was before the kill too
  tap(ch, 'eq_kill'); s = ch.state(); expect(s.eqLowDb).toBeCloseTo(6, 6); expect(s.eqMidDb).toBeCloseTo(-3.84, 6); expect(s.eqHighDb).toBeCloseTo(1.92, 6);
});
test('EQ reset, reset all and normalize end a kill', () => {
  for (const id of ['eq_reset', 'reset_all', 'music_normalize'] as const) {
    const ch = make(); tap(ch, 'high_up_big'); tap(ch, 'eq_kill'); tap(ch, id); let s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb], id).toEqual([0, 0, 0]);
    tap(ch, 'eq_kill'); s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb], id).toEqual([-12, -12, -12]);
  }
});
test('EQ reset brings the three bands to zero, restarts the bass alternations, and leaves the rest', () => {
  const ch = make(); tap(ch, 'high_up', 2); tap(ch, 'mid_down'); tap(ch, 'music_bass_drop'); tap(ch, 'music_down'); tap(ch, 'filter_down');
  tap(ch, 'eq_reset'); const s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb]).toEqual([0, 0, 0]); expect(s.gainDb).toBeCloseTo(-2, 6); expect(s.filterPos).toBeCloseTo(-1, 6);
  tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(-12);
});
test('filter to centre centres the dial and leaves the switch as it was', () => {
  const ch = make(); tap(ch, 'filter_up', 5); tap(ch, 'filter_toggle'); tap(ch, 'filter_center'); expect(ch.state()).toMatchObject({ filterPos: 0, filterOn: false });
  tap(ch, 'filter_toggle'); tap(ch, 'filter_down_big'); tap(ch, 'filter_center'); expect(ch.state()).toMatchObject({ filterPos: 0, filterOn: true });
});
test('reset all brings every control home in one press, and the channel sounds as a fresh one', () => {
  const ch = make(); tap(ch, 'high_up', 2); tap(ch, 'mid_down_big'); tap(ch, 'low_up_big'); tap(ch, 'filter_down_big'); tap(ch, 'filter_toggle'); tap(ch, 'music_down_big'); tap(ch, 'music_mute'); tap(ch, 'clutch'); tap(ch, 'music_clutch_fade');
  ch.handle({ id: 'reset_all', phase: 'down' }); ch.handle({ id: 'reset_all', phase: 'up' }); run(ch, 0.5);
  expect(ch.state()).toMatchObject(home);
  for (const hz of [100, 1000, 8000]) expect(Math.abs(level(ch, 0.5, hz) - level(make(), 0.5, hz))).toBeLessThan(0.05);
});
test("a big move, the kill or a reset during a hold ends the hold, and the held key's release changes nothing", () => { // Review Focus 4
  for (const [id, high] of [['high_up_big', 3.42 + 6], ['eq_kill', -12], ['eq_reset', 0], ['reset_all', 0]] as const) {
    const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); run(ch, 0.5); // 1.92, then 0.25 s of hold at 6 dB/s
    ch.handle({ id, phase: 'down' }); ch.handle({ id, phase: 'up' }); run(ch, 0.5); expect(ch.state().eqHighDb, id).toBeCloseTo(high, 6); // a hold left turning would read 6.42
    ch.handle({ id: 'high_up', phase: 'up' }); run(ch, 1); expect(ch.state().eqHighDb, id).toBeCloseTo(high, 6);
  }
});
test('the new actions put no discontinuity in the sound', () => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);
  const actions: MusicActionId[] = ['high_up_big', 'mid_down_big', 'low_up_big', 'filter_down_big', 'music_down_big', 'eq_kill', 'eq_kill', 'filter_up_big', 'music_up_big', 'eq_reset', 'filter_center', 'music_mute', 'clutch', 'music_clutch_fade', 'reset_all'];
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); const n = SR * 4; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice(); let a = 0;
    for (let i = 0; i < n; i += 128) { if (i % 9600 === 4864 && a < actions.length) ch.handle({ id: actions[a++]!, phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
    expect(ch.state()).toMatchObject(home);
  }
});
test('reset all from the far ends puts no discontinuity in the sound', () => { // Review Focus 5
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);
  for (let phase = 0; phase < 16; phase++) {
    const ch = make();
    tap(ch, 'music_down_big', 10); tap(ch, 'high_up_big', 2); tap(ch, 'mid_down_big', 2); tap(ch, 'low_down_big', 2); tap(ch, 'filter_up_big', 3); tap(ch, 'filter_toggle'); tap(ch, 'music_mute'); tap(ch, 'clutch'); tap(ch, 'music_clutch_fade');
    const n = SR; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice();
    for (let i = 0; i < n; i += 128) { if (i === 4864) ch.handle({ id: 'reset_all', phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
    expect(ch.state()).toMatchObject(home);
  }
});
/** Plays 1 kHz through a channel prepared by `prep`, firing `steps` (action, sample offset after 4864) and returns the worst click ratio over 16 phases. */
const worstClick = (prep: (ch: MusicChannel) => void, steps: [MusicActionId, number][]) => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR); let worst = 0;
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); prep(ch);
    const n = SR / 2; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice();
    for (let i = 0; i < n; i += 32) { for (const [id, at] of steps) if (i === 4864 + at) ch.handle({ id, phase: 'down' }); ch.process(l.subarray(i, i + 32), r.subarray(i, i + 32), 32); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    worst = Math.max(worst, maxDelta(l, 4800) / (steady * peak));
  }
  return worst;
};
test('a move across the centre while the dial is still arriving at it does not click', () => {
  const ms = (t: number) => Math.round(t * SR / 32) * 32;
  const cases: [string, (ch: MusicChannel) => void, [MusicActionId, number][]][] = [
    ['centre then big up', (ch) => tap(ch, 'filter_down_big', 3), [['filter_center', 0], ['filter_up_big', ms(0.01)]]],
    ['big up twice from -4', (ch) => tap(ch, 'filter_down_big'), [['filter_up_big', 0], ['filter_up_big', ms(0.01)]]],
    ['reset all then plain up', (ch) => tap(ch, 'filter_down_big', 3), [['reset_all', 0], ['filter_up', ms(0.005)]]],
  ];
  for (const [name, prep, steps] of cases) expect(worstClick(prep, steps), name).toBeLessThan(1.08);
});
test('a long dial move takes 0.15 s and does not click', () => {
  expect(worstClick((ch) => tap(ch, 'filter_down_big', 3), [['filter_center', 0]]), 'filter to centre').toBeLessThan(1.08);
  expect(worstClick((ch) => tap(ch, 'filter_down_big', 3), [['reset_all', 0]]), 'reset all').toBeLessThan(1.08);
});

/** Level of a tone in each 10 ms window of a stretch run through the channel (the first window starts at the press). */
const windowLevels = (ch: MusicChannel, hz: number, seconds: number) => {
  const w = SR / 100; const out: number[] = [];
  for (let k = 0; k < Math.round(seconds * 100); k++) { const l = sine(hz, 0.25, w, SR, (2 * Math.PI * hz * k * w) / SR), r = l.slice(); ch.process(l, r, w); out.push(toneDb(l, hz, SR, 0)); }
  return out;
};
test('reset all from a filter that is switched off does not sweep the filter in', () => {
  for (const [pos, hz] of [[-12, 16000], [12, 60]] as const) {
    const ch = make(); tap(ch, pos < 0 ? 'filter_down_big' : 'filter_up_big', 3); tap(ch, 'filter_toggle'); run(ch, 0.5);
    expect(ch.state()).toMatchObject({ filterOn: false, filterPos: pos });
    const before = windowLevels(ch, hz, 0.05).at(-1)!;
    ch.handle({ id: 'reset_all', phase: 'down' });
    for (const db of windowLevels(ch, hz, 0.3)) expect(db, `${hz} Hz`).toBeGreaterThan(before - 0.5);
  }
});
/** Energy above 1 kHz in x[from, to) relative to `ref`, the energy of the whole output over the same stretch, in dB.
 *  The band is split off with a 4th-order Butterworth high-pass at 1 kHz (two RBJ biquads, Q 0.5412 and 1.3066), which is 96 dB down at 60 Hz,
 *  so the tone itself does not count and what is left is what a zipper adds. The filter runs from the start of x so it is settled by `from`. */
const highEnergyDb = (x: Float32Array, from: number, to: number, ref: number) => {
  const w0 = 2 * Math.PI * 1000 / SR, cs = Math.cos(w0), sn = Math.sin(w0);
  const sections = [0.5412, 1.3066].map((q) => {
    const alpha = sn / (2 * q), a0 = 1 + alpha;
    return { b0: (1 + cs) / 2 / a0, b1: -(1 + cs) / a0, b2: (1 + cs) / 2 / a0, a1: -2 * cs / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
  });
  let hi = 0;
  for (let i = 0; i < to; i++) {
    let v = x[i]!;
    for (const s of sections) { const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2; s.x2 = s.x1; s.x1 = v; s.y2 = s.y1; s.y1 = y; v = y; }
    if (i >= from) hi += v * v;
  }
  return 10 * Math.log10(hi / ref + 1e-30);
};
test('a 60 Hz tone at +12 on all three bands stays clean through the kill and through reset all', () => {
  for (const id of ['eq_kill', 'reset_all'] as const) {
    let worst = -Infinity;
    for (let phase = 0; phase < 8; phase++) {
      const ch = make(); tap(ch, 'high_up_big', 2); tap(ch, 'mid_up_big', 2); tap(ch, 'low_up_big', 2); run(ch, 0.3);
      const n = Math.round(SR * 0.3), start = 24000;
      const l = sine(60, 0.1, start + n, SR, (phase / 8) * 2 * Math.PI), r = l.slice();
      for (let i = 0; i < start + n; i += 32) { if (i === start) ch.handle({ id, phase: 'down' }); ch.process(l.subarray(i, i + 32), r.subarray(i, i + 32), 32); }
      let ref = 0; for (let i = start; i < start + n; i++) ref += l[i]! * l[i]!;
      worst = Math.max(worst, highEnergyDb(l, start, start + n, ref));
    }
    expect(worst, id).toBeLessThanOrEqual(-45);
  }
});
const stepsOf = (o: Partial<Steps>): Steps => ({ ...DEFAULT_STEPS, ...o });
test('taps and big moves go by the step sizes given, and holds keep their pace', () => {
  const ch = new MusicChannel(SR, DEFAULT_FEEL, null, stepsOf({ eqDb: 1, volumeDb: 3, filter: 2, bigEqDb: 4, bigVolumeDb: 10, bigFilter: 6 }));
  tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(1, 6); tap(ch, 'music_down'); expect(ch.state().gainDb).toBeCloseTo(-3, 6); tap(ch, 'filter_down'); expect(ch.state().filterPos).toBeCloseTo(-2, 6);
  tap(ch, 'high_up_big'); expect(ch.state().eqHighDb).toBeCloseTo(5, 6); tap(ch, 'music_down_big'); expect(ch.state().gainDb).toBeCloseTo(-13, 6); tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-8, 6);
  ch.handle({ id: 'mid_up', phase: 'down' }); run(ch, 0.25 + 1); ch.handle({ id: 'mid_up', phase: 'up' });
  expect(ch.state().eqMidDb).toBeGreaterThan(1 + 5.7); expect(ch.state().eqMidDb).toBeLessThan(1 + 6.3); // one 1 dB tap, then 6 dB a second
});
test('new step sizes apply from the next press, and a bad one is the default', () => {
  const ch = make(); tap(ch, 'high_up'); ch.setSteps(stepsOf({ eqDb: 3, bigEqDb: 2 })); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(4.92, 6);
  tap(ch, 'high_down_big'); expect(ch.state().eqHighDb).toBeCloseTo(2.92, 6);
  ch.setSteps({ eqDb: 'x' } as unknown as Steps); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(4.84, 6);
});
