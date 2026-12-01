import { expect, test } from 'vitest';
import { BassKill } from '../../../src/dsp/fx/bassKill';
import { Echo } from '../../../src/dsp/fx/echo';
import { HoldLatch } from '../../../src/dsp/fx/latch';
import { Reverb } from '../../../src/dsp/fx/reverb';
import { Sweep } from '../../../src/dsp/fx/sweep';
import { rmsDb, sine, toneDb } from '../../support/measure';
import { Svf } from '../../../src/dsp/svf';
const SR = 48000;
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
const run = (fx: { process(l: Float32Array, r: Float32Array, frames: number): void }, l: Float32Array, r: Float32Array, from: number, to: number) => {
  for (let i = from; i < to; i += 128) { const n = Math.min(128, to - i); fx.process(l.subarray(i, i + n), r.subarray(i, i + n), n); }
};
const win = (x: Float32Array, fromS: number, toS: number) => x.subarray(Math.round(fromS * SR), Math.round(toS * SR));
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
/** Least-squares slope of 50 ms RMS windows from 0.1 s, while within 60 dB of the first window: RT60 = -60 / slope. */
const measuredRt60 = (x: Float32Array) => {
  const w = 0.05 * SR; const pts: [number, number][] = []; let first: number | null = null;
  for (let s = 0.1 * SR; s + w <= x.length; s += w) { const db = rmsDb(x.subarray(s, s + w)); first ??= db; if (db < first - 60) break; pts.push([s / SR, db]); }
  const mt = pts.reduce((a, p) => a + p[0], 0) / pts.length, md = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxy = 0, sxx = 0; for (const [t, d] of pts) { sxy += (t - mt) * (d - md); sxx += (t - mt) ** 2; }
  return -60 / (sxy / sxx);
};
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };
test('echo repeats a burst every three quarters of a beat of the tempo at its opening, each repeat about half the last, and rings out after release', () => {
  for (const [grid, gap] of [[{ periodFrames: 28800, anchorFrame: 0, confident: true }, 21600], [null, 18000]] as const) { // 3/4 of a 100 BPM beat; 0.375 s without a tempo
    const e = new Echo(SR); e.setGrid(grid); const l = new Float32Array(7 * SR); l.set(sine(1000, 0.5, 2400)); const r = l.slice();
    e.setSend(true); run(e, l, r, 0, 2400); e.setSend(false); expect(e.ringing).toBe(true);
    e.setGrid(null); // the time was taken when the send opened; it stays while the tail rings
    run(e, l, r, 2400, 7 * SR);
    const rep = (k: number) => toneDb(l.subarray(k * gap + 480, k * gap + 2400), 1000, SR); // from the end of the send's 10 ms opening
    expect(Math.abs(rep(1) - -10.46)).toBeLessThan(1); // 0.5 x wet 0.6
    expect(Math.abs(rep(2) - (rep(1) - 6.02))).toBeLessThan(2); expect(Math.abs(rep(3) - (rep(2) - 6.02))).toBeLessThan(2); expect(rep(3)).toBeGreaterThan(-40);
    expect(rmsDb(win(l, 6, 6.5))).toBeLessThan(-80); expect(e.ringing).toBe(false);
  }
});
test('closing the echo send mid-tail lets the tail ring on', () => {
  const e = new Echo(SR); e.setGrid(g120); const l = new Float32Array(3 * SR); l.set(sine(1000, 0.5, 0.3 * SR)); const r = l.slice();
  e.setSend(true); run(e, l, r, 0, 0.6 * SR); e.setSend(false); expect(e.ringing).toBe(true); run(e, l, r, 0.6 * SR, 3 * SR);
  expect(toneDb(win(l, 0.8, 1.0), 1000, SR)).toBeGreaterThan(-10.46 - 6.02 - 2); // the second repeat, after the send closed
});
test('reverb tails decay smoothly to the length the tempo gives', () => {
  for (const [grid, rt60] of [[g120, 2.0], [null, 2.5]] as const) {
    const v = new Reverb(SR); v.setGrid(grid); const l = new Float32Array(4 * SR); l[480] = 0.5; const r = l.slice(); // the impulse arrives once the send's 10 ms opening is over
    v.setSend(true); run(v, l, r, 0, 960); v.setSend(false); run(v, l, r, 960, 4 * SR);
    expect(Math.abs(measuredRt60(l) - rt60) / rt60).toBeLessThan(0.2); // least-squares slope of 50 ms RMS windows from 0.1 s while within 60 dB of the first
  }
});
test('a held low-pass sweep darkens steadily, and released it opens again in half a second', () => {
  const s = new Sweep(SR, 'lp'); const hi = sine(5000, 0.25, 3 * SR), lo = sine(200, 0.25, 3 * SR); const l = hi.map((x, i) => x + lo[i]!), r = l.slice(); const dry = l.slice();
  s.setHeld(true); run(s, l, r, 0, 2 * SR); s.setHeld(false); run(s, l, r, 2 * SR, 3 * SR);
  const at1 = toneDb(win(l, 0.9, 1.0), 5000, SR), at2 = toneDb(win(l, 1.9, 2.0), 5000, SR), dryHi = toneDb(win(dry, 0.9, 1.0), 5000, SR);
  expect(at1).toBeLessThan(dryHi - 3); expect(at2).toBeLessThan(at1 - 3);
  expect(Math.abs(toneDb(win(l, 2.6, 2.7), 5000, SR) - dryHi)).toBeLessThan(0.5);
  expect(Math.abs(toneDb(win(l, 0.9, 1.0), 200, SR) - toneDb(win(dry, 0.9, 1.0), 200, SR))).toBeLessThan(0.5);
  expect(s.active).toBe(false);
});
test('a held high-pass sweep thins steadily, and released it comes back', () => {
  const s = new Sweep(SR, 'hp'); const lo = sine(100, 0.25, 3 * SR), hi = sine(5000, 0.25, 3 * SR); const l = lo.map((x, i) => x + hi[i]!), r = l.slice(); const dry = l.slice();
  s.setHeld(true); run(s, l, r, 0, 2 * SR); s.setHeld(false); run(s, l, r, 2 * SR, 3 * SR);
  const at1 = toneDb(win(l, 0.9, 1.0), 100, SR), at2 = toneDb(win(l, 1.9, 2.0), 100, SR), dryLo = toneDb(win(dry, 0.9, 1.0), 100, SR);
  expect(at1).toBeLessThan(dryLo - 9); expect(at2).toBeLessThan(dryLo - 40);
  expect(Math.abs(toneDb(win(l, 2.6, 2.7), 100, SR) - dryLo)).toBeLessThan(0.5);
  expect(Math.abs(toneDb(win(l, 0.9, 1.0), 5000, SR) - toneDb(win(dry, 0.9, 1.0), 5000, SR))).toBeLessThan(0.5);
  expect(s.active).toBe(false);
});
/** The sweep as it was before m-6: the cutoff worked out on every frame, for each channel. */
class SweepEveryFrame {
  private readonly fl = new Svf(); private readonly fr = new Svf(); private held = false; private at = 0;
  constructor(private readonly lowPass: boolean) {}
  setHeld(held: boolean) { if (held && !this.held && this.at === 0) { this.fl.reset(); this.fr.reset(); } this.held = held; }
  process(l: Float32Array, r: Float32Array, frames: number) {
    if (!this.held && this.at === 0) return;
    const open = this.lowPass ? 20000 : 20, ratio = (this.lowPass ? 300 : 3000) / open;
    for (let i = 0; i < frames; i++) {
      this.at = this.held ? Math.min(1, this.at + 1 / (2 * SR)) : Math.max(0, this.at - 1 / (0.5 * SR));
      const hz = open * ratio ** this.at;
      if (this.lowPass) { this.fl.setLowpass(hz, 1.2, SR); this.fr.setLowpass(hz, 1.2, SR); } else { this.fl.setHighpass(hz, 1.2, SR); this.fr.setHighpass(hz, 1.2, SR); }
      const wet = Math.min(1, this.at / 0.05), xl = l[i]!, xr = r[i]!;
      l[i] = xl + wet * (this.fl.process(xl) - xl); r[i] = xr + wet * (this.fr.process(xr) - xr);
    }
    this.fl.flushDenormals(); this.fr.flushDenormals();
    if (!this.held && this.at === 0) { this.fl.reset(); this.fr.reset(); }
  }
}
test('each sweep works out its cutoff once every 16 frames for both channels, and sounds as it did working it out twice a frame', () => { // m-6
  let seed = 7; const noise = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
  const x = Float32Array.from({ length: 4 * SR }, () => 0.25 * noise()), y = Float32Array.from({ length: 4 * SR }, () => 0.25 * noise());
  for (const kind of ['lp', 'hp'] as const) {
    const now = new Sweep(SR, kind), then = new SweepEveryFrame(kind === 'lp');
    const a = { l: x.slice(), r: y.slice() }, b = { l: x.slice(), r: y.slice() };
    for (const [fx, o] of [[now, a], [then, b]] as const) {
      fx.setHeld(true); run(fx, o.l, o.r, 0, 2.5 * SR); fx.setHeld(false); run(fx, o.l, o.r, 2.5 * SR, 3 * SR); // down, held at the far end, back
      fx.setHeld(true); run(fx, o.l, o.r, 3 * SR, 3.2 * SR); fx.setHeld(false); run(fx, o.l, o.r, 3.2 * SR, 4 * SR); // pressed again on the way back
    }
    for (const ch of ['l', 'r'] as const) {
      const diff = a[ch].map((v, i) => v - b[ch][i]!);
      expect(rmsDb(diff) - rmsDb(b[ch]), `${kind} ${ch}`).toBeLessThan(-62); // the difference over 60 dB below the sound
      expect(diff.reduce((m, v) => Math.max(m, Math.abs(v)), 0), `${kind} ${ch}`).toBeLessThan(0.002);
    }
    expect(a.l.subarray(3.9 * SR)).toEqual(x.subarray(3.9 * SR)); // back at open, untouched
  }
});
test('the bass kill removes 50 Hz by 30 dB within 50 ms and leaves 1 kHz alone, and lets it back within 50 ms', () => {
  const k = new BassKill(SR); const a = sine(50, 0.25, SR), b = sine(1000, 0.25, SR); const l = a.map((x, i) => x + b[i]!), r = l.slice(); const dry = l.slice();
  k.setHeld(true); run(k, l, r, 0, 0.25 * SR); k.setHeld(false); run(k, l, r, 0.25 * SR, SR);
  const d = (x: Float32Array, hz: number, f: number, t: number) => toneDb(win(x, f, t), hz, SR);
  expect(d(l, 50, 0.05, 0.25)).toBeLessThan(d(dry, 50, 0.05, 0.25) - 30); expect(Math.abs(d(l, 1000, 0.05, 0.25) - d(dry, 1000, 0.05, 0.25))).toBeLessThan(1);
  expect(Math.abs(d(l, 50, 0.3, 0.5) - d(dry, 50, 0.3, 0.5))).toBeLessThan(0.5); expect(Math.abs(d(l, 1000, 0.3, 0.5) - d(dry, 1000, 0.3, 0.5))).toBeLessThan(0.5);
});
test('a quick double press latches a hold effect when the setting is on, and the next press lets it go', () => {
  const l = new HoldLatch(48000); expect(l.down(0)).toBe(true); expect(l.up(4800)).toBe(false);
  l.setEnabled(true); expect(l.down(10000)).toBe(true); expect(l.up(12000)).toBe(false); expect(l.down(20000)).toBe(true); expect(l.up(22000)).toBe(true);
  expect(l.down(60000)).toBe(false); expect(l.up(62000)).toBe(false);
  expect(l.down(100000)).toBe(true); expect(l.up(140000)).toBe(false); // more than 0.4 s since the last down: an ordinary hold
});
test('the latch says when it holds an effect on by itself; reset forgets everything; the press that unlatches is not remembered', () => {
  const a = new HoldLatch(48000); a.setEnabled(true);
  a.down(0); expect([a.on, a.latched, a.pressed]).toEqual([true, false, true]); a.up(4800); expect([a.on, a.latched, a.pressed]).toEqual([false, false, false]);
  expect(a.down(9600)).toBe(true); expect([a.latched, a.pressed]).toEqual([true, true]); expect(a.up(12000)).toBe(true); expect([a.on, a.latched, a.pressed]).toEqual([true, true, false]);
  a.reset(); expect([a.on, a.latched, a.pressed]).toEqual([false, false, false]);
  expect(a.down(14000)).toBe(true); expect(a.up(15000)).toBe(false); // nothing before the reset counts: an ordinary hold
  const b = new HoldLatch(48000); b.setEnabled(true);
  b.down(0); b.up(1000); b.down(5000); b.up(6000); expect(b.latched).toBe(true);
  expect(b.down(40000)).toBe(false); expect(b.up(41000)).toBe(false); expect(b.latched).toBe(false);
  expect(b.down(45000)).toBe(true); expect(b.up(46000)).toBe(false); // 0.1 s after the press that unlatched, yet an ordinary hold
});
