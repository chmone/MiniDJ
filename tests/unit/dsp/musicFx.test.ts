import { expect, test } from 'vitest';
import { EXTRA_FX, FX_ACTIONS, isFxAction, MusicFx, type FxActionId } from '../../../src/dsp/fx/musicFx';
import { Svf } from '../../../src/dsp/svf';
import { rmsDb, sine, toneDb } from '../../support/measure';
const SR = 48000;
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
const g100 = { periodFrames: 28800, anchorFrame: 1000, confident: true };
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
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };
test('every effect at rest leaves the sound exactly as it was', () => {
  const fx = new MusicFx(SR); const x = seededNoise(SR, 0.3); const l = x.slice(), r = x.slice(); run(fx, l, r, 0, SR);
  expect(l).toEqual(x); expect(r).toEqual(x);
});
test('no effect switched on or off clicks', () => {
  for (const id of ['echo', 'reverb', 'sweep_lp', 'sweep_hp', 'bass_kill', 'fx_hold'] as const) for (let phase = 0; phase < 16; phase++) {
    const fx = new MusicFx(SR); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const on = Math.round((0.5 + phase / 160) * SR), off = on + Math.round(0.3 * SR);
    run(fx, l, r, 0, on); fx.handle(id, 'down', on); run(fx, l, r, on, off); fx.handle(id, 'up', off); run(fx, l, r, off, 3 * SR);
    expect(clickDb(l), `${id} at phase ${phase}`).toBeLessThan(-60);
  }
});
test('Next effect cycles the four extra effects from the flanger; Hold effect switches the chosen one on while held', () => { // R-l2, R-l4
  const fx = new MusicFx(SR); const names: string[] = [fx.state().extra];
  for (let i = 0; i < 4; i++) { fx.handle('fx_next', 'down', i); fx.handle('fx_next', 'up', i); names.push(fx.state().extra); }
  expect(names).toEqual(['flanger', 'phaser', 'gate', 'crush', 'flanger']); expect(fx.state().extraOn).toBe(false);
  fx.handle('fx_hold', 'down', 10); expect(fx.state()).toMatchObject({ extra: 'flanger', extraOn: true });
  fx.handle('fx_hold', 'up', 20); expect(fx.state()).toMatchObject({ extra: 'flanger', extraOn: false });
  expect(isFxAction('fx_hold')).toBe(true); expect(isFxAction('loop_toggle')).toBe(false); expect(FX_ACTIONS).toHaveLength(7); expect(EXTRA_FX).toEqual(['flanger', 'phaser', 'gate', 'crush']);
});
test('choosing while the extra effect sounds switches at once, and the new one keeps to the grid it was given', () => { // R-l3, R-l6
  const fx = new MusicFx(SR); fx.setGrid(g100); const l = sine(1000, 0.5, 2 * SR), r = l.slice(); const dry = l.slice();
  run(fx, l, r, 0, 12000); fx.handle('fx_hold', 'down', 12000); run(fx, l, r, 12000, 24000);
  for (let i = 0; i < 2; i++) { fx.handle('fx_next', 'down', 24000); fx.handle('fx_next', 'up', 24000); } // flanger → phaser → gate, all at once
  expect(fx.state()).toMatchObject({ extra: 'gate', extraOn: true });
  run(fx, l, r, 24000, 2 * SR);
  for (let k = 5; k < 12; k++) { // the flanger has faded out; the gate's quarter beats of 7200 frames start on the grid's beats, from 1000
    const step = 1000 + k * 7200;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 3100)) - rmsDb(dry.subarray(step + 500, step + 3100))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 4100, step + 6700)), `closed ${k}`).toBeLessThan(-100);
  }
});
test('a choice made while the extra effect fades out only changes the choice', () => {
  const fx = new MusicFx(SR); const x = seededNoise(SR, 0.3); const l = x.slice(), r = x.slice();
  fx.handle('fx_hold', 'down', 0); run(fx, l, r, 0, 24000); fx.handle('fx_hold', 'up', 24000); run(fx, l, r, 24000, 24100);
  fx.handle('fx_next', 'down', 24100); fx.handle('fx_next', 'up', 24100); expect(fx.state()).toMatchObject({ extra: 'phaser', extraOn: false });
  run(fx, l, r, 24100, SR);
  expect(l.subarray(24480)).toEqual(x.subarray(24480)); // the flanger's fade ended 480 frames after the release; the phaser never came on
});
test('changing the extra effect while it sounds never clicks', () => { // Review Focus 5
  for (let phase = 0; phase < 16; phase++) {
    const fx = new MusicFx(SR); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const t = (s: number) => Math.round((s + phase / 160) * SR);
    run(fx, l, r, 0, t(0.5)); fx.handle('fx_hold', 'down', t(0.5)); run(fx, l, r, t(0.5), t(0.9));
    fx.handle('fx_next', 'down', t(0.9)); fx.handle('fx_next', 'up', t(0.9)); run(fx, l, r, t(0.9), t(1.3)); // flanger → phaser
    fx.handle('fx_next', 'down', t(1.3)); fx.handle('fx_next', 'up', t(1.3)); run(fx, l, r, t(1.3), t(1.7)); // phaser → gate
    fx.handle('fx_hold', 'up', t(1.7)); run(fx, l, r, t(1.7), 3 * SR);
    expect(clickDb(l), `phase ${phase}`).toBeLessThan(-60);
  }
});
test('with the latch on, a quick double press keeps a hold effect or the extra effect on until the next press', () => { // R-l8
  const fx = new MusicFx(SR); fx.setLatch(true);
  for (const [id, key] of [['echo', 'echo'], ['reverb', 'reverb'], ['sweep_lp', 'sweepLp'], ['sweep_hp', 'sweepHp'], ['bass_kill', 'bassKill'], ['fx_hold', 'extraOn']] as const) {
    fx.handle(id, 'down', 0); fx.handle(id, 'up', 4800); fx.handle(id, 'down', 9600); fx.handle(id, 'up', 12000);
    expect(fx.state()[key], id).toBe(true);
    fx.handle(id, 'down', 60000); expect(fx.state()[key], id).toBe(false); fx.handle(id, 'up', 62000); expect(fx.state()[key], id).toBe(false);
  }
  const plain = new MusicFx(SR); plain.handle('echo', 'down', 0); plain.handle('echo', 'up', 4800); plain.handle('echo', 'down', 9600); plain.handle('echo', 'up', 12000);
  expect(plain.state().echo).toBe(false); // latching is off until asked for
});
test("releaseAll lets go of every effect, held or latched, and the echo's tail rings on", () => { // R-l8
  const fx = new MusicFx(SR); fx.setGrid(g120); const l = new Float32Array(3 * SR); l.set(sine(1000, 0.5, 0.3 * SR)); const r = l.slice();
  fx.handle('echo', 'down', 0); run(fx, l, r, 0, 0.6 * SR); fx.releaseAll(); expect(fx.state().echo).toBe(false); run(fx, l, r, 0.6 * SR, 3 * SR);
  expect(toneDb(win(l, 0.8, 1.0), 1000, SR)).toBeGreaterThan(-10.46 - 6.02 - 2); // the second repeat, after everything was let go
  const all = new MusicFx(SR); all.setLatch(true); const press = (id: FxActionId, f: number) => { all.handle(id, 'down', f); all.handle(id, 'up', f + 100); };
  press('reverb', 0); press('reverb', 200); press('fx_hold', 0); press('fx_hold', 200); // both latched
  all.handle('sweep_lp', 'down', 0); all.handle('bass_kill', 'down', 0); all.handle('echo', 'down', 0); // held
  expect(all.state()).toEqual({ echo: true, reverb: true, sweepLp: true, sweepHp: false, bassKill: true, extra: 'flanger', extraOn: true });
  all.releaseAll();
  expect(all.state()).toEqual({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false });
  all.handle('sweep_lp', 'up', 1000); all.handle('echo', 'up', 1000); expect(all.state()).toMatchObject({ sweepLp: false, echo: false }); // their keys' late releases change nothing
});
test("Reset all's unlatch lets go of latched effects only: an effect whose key is down stays on", () => { // R-l9, R-l19
  const fx = new MusicFx(SR); fx.setLatch(true); const press = (id: FxActionId, f: number) => { fx.handle(id, 'down', f); fx.handle(id, 'up', f + 100); };
  press('echo', 0); press('echo', 200); press('fx_hold', 0); press('fx_hold', 200); fx.handle('reverb', 'down', 300);
  fx.unlatch();
  expect(fx.state()).toMatchObject({ echo: false, extraOn: false, reverb: true });
  fx.handle('reverb', 'up', 5000); expect(fx.state().reverb).toBe(false);
  press('echo', 10000); expect(fx.state().echo).toBe(false); // after the unlatch nothing earlier counts: one press is an ordinary hold
});
test('the extra effect comes before the sweeps: a held low-pass sweep takes away the crush’s grit', () => { // R-l5
  const grit = (sweep: boolean) => {
    const fx = new MusicFx(SR); const l = sine(200, 0.25, 3 * SR), r = l.slice();
    for (let i = 0; i < 3; i++) { fx.handle('fx_next', 'down', 0); fx.handle('fx_next', 'up', 0); } // flanger → phaser → gate → crush
    fx.handle('fx_hold', 'down', 0); if (sweep) fx.handle('sweep_lp', 'down', 0);
    run(fx, l, r, 0, 3 * SR); return toneDb(win(l, 2.1, 2.5), 7800, SR); // the crush's image of 200 Hz just below its 8 kHz
  };
  expect(grit(false)).toBeGreaterThan(-60);
  expect(grit(true)).toBeLessThan(grit(false) - 30); // two seconds in, the sweep stands at 300 Hz, after the crush
});
