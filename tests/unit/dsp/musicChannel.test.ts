import { expect, test } from 'vitest';
import { MusicChannel } from '../../../src/dsp/musicChannel';
import { DEFAULT_FEEL, type MusicActionId } from '../../../src/shared/actions';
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
  const ch = make(); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32; const ids = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_bass_drop'] as const;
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
