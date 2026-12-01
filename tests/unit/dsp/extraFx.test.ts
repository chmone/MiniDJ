import { expect, test } from 'vitest';
import { raisedCosine } from '../../../src/dsp/crossfade';
import { Svf } from '../../../src/dsp/svf';
import { Crush, CRUSH_HOLD_FRAMES, CRUSH_LEVELS } from '../../../src/dsp/fx/crush';
import { Flanger } from '../../../src/dsp/fx/flanger';
import { Gate } from '../../../src/dsp/fx/gate';
import { Phaser } from '../../../src/dsp/fx/phaser';
import { EXTRA_FADE_SECONDS } from '../../../src/dsp/fx/wetShare';
import { rmsDb, sine, toneDb } from '../../support/measure';

const SR = 48000;
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
const g100 = { periodFrames: 28800, anchorFrame: 1000, confident: true }; // 100 BPM, its beats at 1000 + k · 28800
type Extra = { setGrid(g: typeof g120 | null): void; setOn(on: boolean, frame: number): void; process(l: Float32Array, r: Float32Array, frames: number): void; readonly active: boolean };
const makers: [string, () => Extra][] = [['flanger', () => new Flanger(SR)], ['phaser', () => new Phaser(SR)], ['gate', () => new Gate(SR)], ['crush', () => new Crush(SR)]];
const run = (fx: Extra, l: Float32Array, r: Float32Array, from: number, to: number) => {
  for (let i = from; i < to; i += 128) { const n = Math.min(128, to - i); fx.process(l.subarray(i, i + n), r.subarray(i, i + n), n); }
};
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };

test('each extra effect, off, leaves the sound exactly as it was, and so it does again 10 ms after being switched off', () => {
  for (const [name, make] of makers) {
    const fx = make(); fx.setGrid(g120); const x = seededNoise(2 * SR, 0.3); const l = x.slice(), r = x.slice();
    run(fx, l, r, 0, SR / 2); expect(l.subarray(0, SR / 2), name).toEqual(x.subarray(0, SR / 2)); expect(fx.active, name).toBe(false);
    fx.setOn(true, SR / 2); expect(fx.active, name).toBe(true); run(fx, l, r, SR / 2, SR); fx.setOn(false, SR); run(fx, l, r, SR, 2 * SR);
    const back = SR + Math.round(EXTRA_FADE_SECONDS * SR); // 480 frames after the release
    expect(l.subarray(back), name).toEqual(x.subarray(back)); expect(r.subarray(back), name).toEqual(x.subarray(back)); expect(fx.active, name).toBe(false);
    expect(l.subarray(SR / 2 + 480, SR).some((v, i) => v !== x[SR / 2 + 480 + i]), name).toBe(true); // and it did change the sound while on
  }
});

test('the flanger sweeps its delay from 5 ms at the press to 0.2 ms half a cycle later and back, a cycle every 4 beats', () => {
  const f = new Flanger(SR); f.setGrid(g120); const N0 = 1000, n = N0 + 2 * 96000 + 1000; const l = new Float32Array(n), r = new Float32Array(n);
  // [frames after the press, the delay then in frames]: 240 frames is 5 ms, 48 is 1 ms, 9.6 is 0.2 ms; a cycle is 96000 frames
  const marks = [[960, 239.2], [24000, 48], [48000, 9.6], [72000, 48], [95040, 239.2], [120000, 48]] as const;
  for (const [k] of marks) { l[N0 + k] = 0.5; r[N0 + k] = 0.5; }
  run(f, l, r, 0, N0); f.setOn(true, N0); run(f, l, r, N0, n);
  for (const [k, delay] of marks) {
    const t0 = N0 + k; let at = -1, peak = 0;
    for (let t = t0 + 3; t < t0 + 300; t++) if (Math.abs(l[t]!) > peak) { peak = Math.abs(l[t]!); at = t; }
    expect(Math.abs(at - t0 - delay), `the click ${k} frames after the press`).toBeLessThanOrEqual(1);
  }
});

test('the flanger and the phaser repeat exactly once a cycle of the tempo at the press (4 and 2 beats), and not at half a cycle', () => {
  for (const [name, make, beats] of [['flanger', () => new Flanger(SR), 4], ['phaser', () => new Phaser(SR), 2]] as const) {
    for (const [grid, beat] of [[g100, 28800], [null, 24000]] as const) {
      const cycle = beats * beat; const fx = make(); fx.setGrid(grid); const l = sine(500, 0.25, 4 * cycle), r = l.slice();
      fx.setOn(true, 0); fx.setGrid(g120); // a new grid while it sounds: the cycle stays the one taken at the press
      run(fx, l, r, 0, 4 * cycle);
      let same = 0, half = 0; for (let i = cycle; i < 2 * cycle; i++) { same = Math.max(same, Math.abs(l[i]! - l[i + cycle]!)); half = Math.max(half, Math.abs(l[i]! - l[i + cycle / 2]!)); }
      expect(same, `${name} ${grid ? '100 BPM' : 'no tempo'}`).toBeLessThan(1e-5); expect(half, `${name} ${grid ? '100 BPM' : 'no tempo'}`).toBeGreaterThan(0.1);
    }
  }
});

test('the phaser notches 200 Hz at the press and 4 kHz half a cycle later', () => {
  for (const [hz, from, notched] of [[200, 480, true], [4000, 23520, true], [200, 23520, false], [4000, 480, false]] as const) {
    const p = new Phaser(SR); p.setGrid(g120); const l = sine(hz, 0.25, 30000), r = l.slice(); const dry = l.slice();
    p.setOn(true, 0); run(p, l, r, 0, 30000);
    const change = toneDb(l.subarray(from, from + 960), hz) - toneDb(dry.subarray(from, from + 960), hz);
    if (notched) expect(change, `${hz} Hz from ${from}`).toBeLessThan(-20); else expect(Math.abs(change), `${hz} Hz from ${from}`).toBeLessThan(1);
  }
});

test('flanger and phaser change the level of noise by little', () => {
  for (const [name, make, lo, hi] of [['flanger', () => new Flanger(SR), -5, 0], ['phaser', () => new Phaser(SR), -3, 0]] as const) {
    const fx = make(); fx.setGrid(g120); const x = seededNoise(4 * SR, 0.25); const l = x.slice(), r = x.slice(); fx.setOn(true, 0); run(fx, l, r, 0, 4 * SR);
    const change = rmsDb(l.subarray(SR)) - rmsDb(x.subarray(SR));
    expect(change, name).toBeGreaterThan(lo); expect(change, name).toBeLessThan(hi);
  }
});

test('the gate opens for the first half of each quarter beat of the grid, closes to silence, and keeps its steps when the grid changes', () => {
  const g = new Gate(SR); g.setGrid(g100); const l = sine(1000, 0.5, 2 * SR), r = l.slice(); const dry = l.slice();
  run(g, l, r, 0, 30000); g.setOn(true, 30000); g.setGrid(g120); run(g, l, r, 30000, 2 * SR); // steps of 7200 frames from 1000
  for (let k = 5; k < 12; k++) {
    const step = 1000 + k * 7200;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 3100)) - rmsDb(dry.subarray(step + 500, step + 3100))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 4100, step + 6700)), `closed ${k}`).toBeLessThan(-100);
  }
});

test('without a confident tempo the gate steps every 0.125 s from the press', () => {
  const g = new Gate(SR); g.setGrid({ ...g120, confident: false }); const l = sine(1000, 0.5, SR), r = l.slice(); const dry = l.slice();
  run(g, l, r, 0, 10000); g.setOn(true, 10000); run(g, l, r, 10000, SR);
  for (let k = 0; k < 5; k++) {
    const step = 10000 + k * 6000;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 2500)) - rmsDb(dry.subarray(step + 500, step + 2500))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 3500, step + 5500)), `closed ${k}`).toBeLessThan(-100);
  }
});

test('the crush holds each sample for 6 frames from the press and rounds it to 1/32, faded in and out over 10 ms', () => {
  const c = new Crush(SR); const l = sine(437.3, 0.5, SR), r = l.slice(); const x = l.slice(); const fade = Math.round(EXTRA_FADE_SECONDS * SR);
  run(c, l, r, 0, 10000); c.setOn(true, 10000); run(c, l, r, 10000, 30000); c.setOn(false, 30000); run(c, l, r, 30000, SR);
  let worst = 0;
  for (let i = 0; i < SR; i++) {
    let want = x[i]!;
    if (i >= 10000) {
      const held = Math.round(x[10000 + CRUSH_HOLD_FRAMES * Math.floor((i - 10000) / CRUSH_HOLD_FRAMES)]! * CRUSH_LEVELS) / CRUSH_LEVELS;
      const j = i < 30000 ? Math.min(fade, i - 10000 + 1) : Math.max(0, fade - (i - 30000 + 1)); // the wet share's place on its curve
      want = x[i]! + raisedCosine(j, fade) * (held - x[i]!);
    }
    worst = Math.max(worst, Math.abs(l[i]! - want), Math.abs(r[i]! - want));
  }
  expect(worst).toBeLessThan(1e-6); expect(c.active).toBe(false); expect([CRUSH_HOLD_FRAMES, CRUSH_LEVELS, fade]).toEqual([6, 32, 480]);
});

test('flanger, phaser and gate switched on and off never click', () => {
  for (const [name, make] of makers.slice(0, 3)) for (let phase = 0; phase < 16; phase++) {
    const fx = make(); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const on = Math.round((0.5 + phase / 160) * SR), off = on + Math.round(0.3 * SR);
    run(fx, l, r, 0, on); fx.setOn(true, on); run(fx, l, r, on, off); fx.setOn(false, off); run(fx, l, r, off, 3 * SR);
    expect(clickDb(l), `${name} at phase ${phase}`).toBeLessThan(-60);
  }
});

test('switched on again while fading out, an effect picks up where it was, without a click', () => {
  for (const [name, make] of makers.slice(0, 3)) {
    const fx = make(); fx.setGrid(g120); const l = sine(437.3, 0.5, 2 * SR), r = l.slice();
    run(fx, l, r, 0, SR / 2); fx.setOn(true, SR / 2); run(fx, l, r, SR / 2, SR); fx.setOn(false, SR); run(fx, l, r, SR, SR + 200); fx.setOn(true, SR + 200); run(fx, l, r, SR + 200, 2 * SR);
    expect(clickDb(l), name).toBeLessThan(-60); expect(fx.active, name).toBe(true);
  }
});
