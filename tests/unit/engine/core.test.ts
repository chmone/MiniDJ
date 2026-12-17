import { expect, test } from 'vitest';
import { EngineCore } from '../../../src/engine/core';
import type { FromCore } from '../../../src/engine/protocol';
import { DEFAULT_FEEL, DEFAULT_STEPS, MUSIC_ACTIONS, type MusicActionId } from '../../../src/shared/actions';
import { Svf } from '../../../src/dsp/svf';
import { LIMITER_LOOKAHEAD_FRAMES } from '../../../src/dsp/limiter';
import { FX_ACTIONS } from '../../../src/dsp/fx/musicFx';
import { RingReader, RingWriter, createRing } from '../../../src/shared/ring';
import { rmsDb, sine, toneDb } from '../../support/measure';
const SR = 48000;
const run = (core: EngineCore, seconds: number, feed?: (n: number) => void) => { const out = new Float32Array(Math.round(seconds * SR)); const msgs: FromCore[] = []; for (let i = 0; i < out.length; i += 128) { feed?.(128); const l = out.subarray(i, i + 128), r = new Float32Array(l.length); core.process(l, r); msgs.push(...core.drain()); } return { out, msgs }; };
const feeder = (hz: number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = sine(hz, 0.25, k, SR, (2 * Math.PI * hz * n) / SR); n += k; w.write(x, x, k); } }; };
test('with no input it outputs silence and says so', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const { out, msgs } = run(core, 0.5); expect(out.every((v) => v === 0)).toBe(true); const s = msgs.filter((m) => m.t === 'state').at(-1)!; expect(s.t === 'state' && s.input.attached).toBe(false); });
test('state arrives every 1024 frames', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const n = run(core, 1).msgs.filter((m) => m.t === 'state').length; expect(n).toBeGreaterThanOrEqual(46); expect(n).toBeLessThanOrEqual(47); });
test('an attached input is heard at unity', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); const { out, msgs } = run(core, 2, f.feed); expect(toneDb(out, 1000, SR, SR)).toBeCloseTo(-12.04, 0); const s = msgs.filter((m) => m.t === 'state').at(-1)!; if (s.t !== 'state') throw new Error(); expect(s.input.running).toBe(true); expect(s.input.levelDb).toBeCloseTo(-15.05, 0); });
test('actions change the sound and the state', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); for (let i = 0; i < 3; i++) { core.handle({ t: 'action', ev: { id: 'music_down', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'music_down', phase: 'up' } }); } const { out, msgs } = run(core, 1, f.feed); expect(toneDb(out, 1000, SR, SR / 2)).toBeCloseTo(-18.04, 0); const s = msgs.filter((m) => m.t === 'state').at(-1)!; expect(s.t === 'state' && s.music.gainDb).toBeCloseTo(-6, 3); });
test('detaching the input goes quiet without a hard edge', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'input', ring: null, inputRate: SR }); const { out } = run(core, 0.5); expect(Math.abs(out[0]! - 0)).toBeLessThan(0.26); let big = 0; for (let n = 1; n < out.length; n++) big = Math.max(big, Math.abs(out[n]! - out[n - 1]!)); expect(big).toBeLessThan(0.04); expect(out[out.length - 1]).toBe(0); });
test('a probe reports once', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'probe', id: 3, freqs: [1000], frames: 24000 }); const probes = run(core, 1, f.feed).msgs.filter((m) => m.t === 'probe'); expect(probes.length).toBe(1); const p = probes[0]!; expect(p.t === 'probe' && p.result.toneDb[0][0]).toBeCloseTo(-12.04, 0); });

// Edge paths of the core.
const runBlocks = (core: EngineCore, seconds: number, block: number, feed?: (n: number) => void) => { const out = new Float32Array(Math.round(seconds * SR)); const msgs: FromCore[] = []; for (let i = 0; i < out.length; i += block) { const k = Math.min(block, out.length - i); feed?.(k); const l = out.subarray(i, i + k), r = new Float32Array(k); core.process(l, r); msgs.push(...core.drain()); } return { out, msgs }; };
const states = (msgs: FromCore[]) => msgs.flatMap((m) => (m.t === 'state' ? [m] : []));
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
/** Like `feeder`, for any signal: `gen(i)` is the sample at absolute input frame `i`, the same on both channels. */
const signalFeeder = (gen: (i: number) => number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = new Float32Array(k); for (let i = 0; i < k; i++) x[i] = gen(n + i); n += k; w.write(x, x, k); } }; };
/** 1 kHz at 0.25 for the first half of each 24000-frame beat, plus 8 kHz at 0.05 throughout. */
const beatGatedTone = (i: number) => (i % 24000 < 12000 ? 0.25 * Math.sin((2 * Math.PI * 1000 * i) / SR) : 0) + 0.05 * Math.sin((2 * Math.PI * 8000 * i) / SR);
/** A 1 kHz burst at 0.5 for `frames` frames from frame `from`, silence otherwise. */
const burstAt = (i: number, from: number, frames: number) => (i >= from && i < from + frames ? 0.5 * Math.sin((2 * Math.PI * 1000 * (i - from)) / SR) : 0);
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
test('after a detach the first state without an input reports silence', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'input', ring: null, inputRate: SR }); const s = states(run(core, 0.5).msgs).find((m) => !m.input.attached)!; expect(s.input.levelDb).toBe(-200); expect(s.input.fillMs).toBe(0); expect(s.input.running).toBe(false); });
test('replacing the input during the fade ends on the new input', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const a = feeder(1000), b = feeder(2000); core.handle({ t: 'input', ring: a.ring, inputRate: SR }); run(core, 1, a.feed); core.handle({ t: 'input', ring: null, inputRate: SR }); core.handle({ t: 'input', ring: b.ring, inputRate: SR }); const { out, msgs } = run(core, 2, b.feed); const tail = out.subarray(SR); expect(toneDb(tail, 2000, SR)).toBeCloseTo(-12.04, 0); expect(toneDb(tail, 1000, SR)).toBeLessThan(-60); const s = states(msgs).at(-1)!; expect(s.input.attached).toBe(true); expect(s.input.running).toBe(true); });
test('sending the same ring twice keeps playing', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); const { out } = run(core, 2, f.feed); expect(out.every(Number.isFinite)).toBe(true); expect(toneDb(out.subarray(SR), 1000, SR)).toBeCloseTo(-12.04, 0); });
test.each([[100, 2], [1, 1.2]])('blocks of %i frames sound the same and keep the state cadence', (block, seconds) => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); const { out, msgs } = runBlocks(core, seconds, block, f.feed); const last = block === 1 ? SR * 0.2 : SR; expect(Math.abs(toneDb(out.subarray(out.length - last), 1000, SR) - -12.04)).toBeLessThan(0.5); expect(Math.abs(states(msgs).length - Math.floor(out.length / 1024))).toBeLessThanOrEqual(1); });
test('malformed messages are ignored', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); const before = run(core, 2, f.feed).out; const bad = [{ t: 'action' }, { t: 'feel', feel: {} }, { t: 'input', ring: {}, inputRate: 48000 }, { t: 'probe', id: 1, freqs: 'x', frames: -5 }, { t: 'nope' }]; for (const m of bad) expect(() => core.handle(m as never)).not.toThrow(); const after = run(core, 2, f.feed).out; const lvl = (x: Float32Array) => toneDb(x.subarray(SR), 1000, SR); expect(Math.abs(lvl(after) - lvl(before))).toBeLessThan(0.2); });
test('the core loops what came in, before the EQ, and reports it', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder(beatGatedTone);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 10, f.feed); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'up' } });
  const before = run(core, 4, f.feed); // two cycles of 96000 frames, the first beginning with the switch into the loop
  expect(states(before.msgs).at(-1)!.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
  for (let i = 0; i < 6; i++) { core.handle({ t: 'action', ev: { id: 'high_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'high_up', phase: 'up' } }); }
  const after = run(core, 6, f.feed); // three more cycles; the EQ moves early in the first
  let worst = 0; for (let i = 96000; i < 192000; i++) worst = Math.max(worst, Math.abs(after.out[i]! - after.out[i + 96000]!));
  expect(worst).toBeLessThan(1e-5); // still a loop of 4 beats of 24000 frames
  const hi = (x: Float32Array) => toneDb(x.subarray(96000, 192000), 8000, SR);
  expect(hi(after.out) - hi(before.out)).toBeGreaterThan(4); // the high shelf (+11.52 dB, +5.8 dB at its 8 kHz corner) acts on the loop: the tape is before the EQ
});
test('echo held and released through the core rings out', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder((i) => burstAt(i, 5 * SR, 2400)); // a 50 ms burst written at 5 s; the core plays it about 80 ms later
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 4.9, f.feed); core.handle({ t: 'action', ev: { id: 'echo', phase: 'down' } });
  const held = run(core, 0.4, f.feed); expect(states(held.msgs).at(-1)!.fx.echo).toBe(true);
  core.handle({ t: 'action', ev: { id: 'echo', phase: 'up' } }); const after = run(core, 1, f.feed);
  expect(states(after.msgs).at(-1)!.fx.echo).toBe(false);
  expect(rmsDb(after.out.subarray(0.1 * SR, 0.4 * SR))).toBeGreaterThan(-40); // the burst's first repeat, 3/4 beat after it, while the input is silent
});
test('the tempo is reported only when the grid is confident, to one decimal', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL });
  core.handle({ t: 'grid', grid: { periodFrames: 23225.8, anchorFrame: 0, confident: false } }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBeNull();
  core.handle({ t: 'grid', grid: { periodFrames: 23225.8, anchorFrame: 0, confident: true } }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBe(124);
  core.handle({ t: 'grid', grid: null }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBeNull();
});
test('malformed grid, tape and onset messages are ignored', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const before = run(core, 3, f.feed).out;
  const bad = [{ t: 'grid' }, { t: 'grid', grid: 'x' }, { t: 'grid', grid: { periodFrames: Number.NaN, anchorFrame: 0, confident: true } },
    { t: 'grid', grid: { periodFrames: 1e9, anchorFrame: 0, confident: true } }, { t: 'grid', grid: { periodFrames: 24000, anchorFrame: Infinity, confident: true } },
    { t: 'grid', grid: { periodFrames: 24000, anchorFrame: 0, confident: 'yes' } }, { t: 'tape', loopEnd: 'sometimes', holdLatch: true },
    { t: 'tape', loopEnd: 'rejoin', holdLatch: 'yes' }, { t: 'onsets', ring: {} }, { t: 'onsets' }];
  for (const m of bad) expect(() => core.handle(m as never)).not.toThrow();
  core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'up' } });
  const { out, msgs } = run(core, 3, f.feed);
  expect(out.every(Number.isFinite)).toBe(true);
  expect(states(msgs).at(-1)!.tempo).toBe(120); expect(states(msgs).at(-1)!.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
  const lvl = (x: Float32Array) => toneDb(x.subarray(SR), 1000, SR); expect(Math.abs(lvl(out) - lvl(before))).toBeLessThan(0.5); // a 4-beat loop of the same tone
});
test('effects and mute over a running loop never click, and a tail rings on through a mute', () => { // Review Focus 5, ruling R5.2
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(437.3); // 0.25
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const tap = (id: MusicActionId) => { core.handle({ t: 'action', ev: { id, phase: 'down' } }); core.handle({ t: 'action', ev: { id, phase: 'up' } }); };
  const parts: Float32Array[] = []; const play = (seconds: number) => { const o = run(core, seconds, f.feed); parts.push(o.out); return o; };
  run(core, 2, f.feed); play(1); tap('loop_toggle'); // at 3 s: a 4-beat loop of the tone
  for (const id of ['echo', 'reverb', 'sweep_lp', 'sweep_hp', 'bass_kill'] as const) {
    core.handle({ t: 'action', ev: { id, phase: 'down' } }); play(0.3); core.handle({ t: 'action', ev: { id, phase: 'up' } }); play(0.7);
  }
  tap('music_mute'); play(0.5); tap('music_mute'); play(0.5);
  core.handle({ t: 'action', ev: { id: 'echo', phase: 'down' } }); play(0.3); core.handle({ t: 'action', ev: { id: 'echo', phase: 'up' } }); play(0.1);
  tap('music_mute'); const muted = play(0.4); tap('music_mute'); const end = play(0.5);
  expect(states(end.msgs).at(-1)!.tape.mode).toBe('loop');
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  expect(clickDb(all)).toBeLessThan(-60);
  expect(toneDb(muted.out.subarray(0.05 * SR, 0.35 * SR), 437.3, SR)).toBeGreaterThan(-30); // the dry tone is muted; the echo's tail rings on (R5.2)
  expect(Math.max(...states(muted.msgs).slice(5).map((m) => Math.max(...m.music.peakDb)))).toBeGreaterThan(-30); // R-l13: the meter reads after the effects, so the tail shows through the mute
});
const tapIn = (core: EngineCore) => (id: MusicActionId) => { core.handle({ t: 'action', ev: { id, phase: 'down' } }); core.handle({ t: 'action', ev: { id, phase: 'up' } }); };
test('every action of the effects module is a music action', () => { for (const id of FX_ACTIONS) expect(MUSIC_ACTIONS).toContain(id); });
test('releaseAll lets go of a held roll, held and latched effects and the extra effect, and leaves a loop', () => { // R-l8
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 }); core.handle({ t: 'tape', loopEnd: 'rejoin', holdLatch: true });
  run(core, 2, f.feed); tap('fx_hold'); tap('fx_hold'); // latched by a double press within one block
  core.handle({ t: 'action', ev: { id: 'roll_1_4', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'reverb', phase: 'down' } });
  let s = states(run(core, 0.5, f.feed).msgs).at(-1)!; expect(s.tape).toMatchObject({ mode: 'roll', rollBeats: 0.25 }); expect(s.fx).toMatchObject({ reverb: true, extraOn: true });
  core.handle({ t: 'releaseAll' }); s = states(run(core, 0.5, f.feed).msgs).at(-1)!;
  expect(s.tape).toMatchObject({ mode: 'live', rollBeats: null }); expect(s.fx).toMatchObject({ reverb: false, extraOn: false });
  tap('loop_toggle'); run(core, 0.5, f.feed); core.handle({ t: 'releaseAll' }); expect(states(run(core, 0.5, f.feed).msgs).at(-1)!.tape.mode).toBe('loop');
});
test('Reset all lets go of latched effects and leaves the loop and a held effect as they are', () => { // R-l9, R-l19
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL, tape: { loopEnd: 'rejoin', holdLatch: true, lookAheadBars: 2 } }); const f = feeder(1000); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 2, f.feed); tap('echo'); tap('echo'); tap('loop_toggle'); core.handle({ t: 'action', ev: { id: 'reverb', phase: 'down' } });
  let s = states(run(core, 0.5, f.feed).msgs).at(-1)!; expect(s.fx).toMatchObject({ echo: true, reverb: true }); expect(s.tape.mode).toBe('loop');
  tap('reset_all'); s = states(run(core, 0.5, f.feed).msgs).at(-1)!;
  expect(s.fx).toMatchObject({ echo: false, reverb: true }); expect(s.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
});
test('Reset all, and the keypad going unarmed, bring a braked or stopped deck back to live on the beat, and leave a loop', () => { // m-1
  for (const trigger of ['reset_all', 'releaseAll'] as const) {
    const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); const tap = tapIn(core);
    core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
    const release = () => (trigger === 'reset_all' ? tap('reset_all') : core.handle({ t: 'releaseAll' }));
    run(core, 2, f.feed); tap('brake');
    const stopped = run(core, 1.5, f.feed); expect(states(stopped.msgs).at(-1)!.tape.mode, trigger).toBe('stopped');
    expect(toneDb(stopped.out.subarray(SR), 1000, SR), trigger).toBeLessThan(-90);
    release(); const back = run(core, 1, f.feed); // back on the next beat, at most half a second away
    expect(states(back.msgs).at(-1)!.tape, trigger).toMatchObject({ mode: 'live', behindMs: 0 });
    expect(toneDb(back.out.subarray(SR / 2), 1000, SR), trigger).toBeCloseTo(-12.04, 0);
    tap('brake'); run(core, 0.2, f.feed); release(); run(core, 1, f.feed); // a brake still slowing comes back too
    expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.tape.mode, trigger).toBe('live');
    tap('loop_toggle'); run(core, 0.5, f.feed); release(); expect(states(run(core, 0.5, f.feed).msgs).at(-1)!.tape.mode, trigger).toBe('loop');
  }
});
test("the extra effect is chosen and held through the core, on the beat of the core's frames", () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); const tap = tapIn(core); // 0.25
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 2, f.feed); // 96000 frames, a whole number of the gate's quarter beats (6000 frames from frame 0)
  tap('fx_next'); tap('fx_next'); core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'down' } });
  const held = run(core, 1, f.feed); expect(states(held.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: true });
  for (let k = 1; k < 8; k++) {
    const step = k * 6000 + LIMITER_LOOKAHEAD_FRAMES; // the limiter delays what the core plays by 240 frames
    expect(rmsDb(held.out.subarray(step + 3500, step + 5500)), `closed ${k}`).toBeLessThan(-100);
    expect(toneDb(held.out.subarray(step + 500, step + 2500), 1000, SR), `open ${k}`).toBeGreaterThan(-13);
  }
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'up' } }); const after = run(core, 1, f.feed);
  expect(states(after.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: false });
  expect(toneDb(after.out.subarray(SR / 2), 1000, SR)).toBeGreaterThan(-12.6); // whole again: a gated tone reads about 6 dB lower
});
test('the extra effect and a change of choice over a running loop, with a mute, never click', () => { // Review Focus 5
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(437.3); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const parts: Float32Array[] = []; const play = (seconds: number) => { const o = run(core, seconds, f.feed); parts.push(o.out); return o; };
  run(core, 2, f.feed); play(1); tap('loop_toggle');
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'down' } }); play(0.4); tap('fx_next'); play(0.4); tap('fx_next'); play(0.4); // flanger, phaser, gate
  tap('music_mute'); play(0.3); tap('music_mute'); play(0.3);
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'up' } }); const end = play(0.5);
  expect(states(end.msgs).at(-1)!.tape.mode).toBe('loop'); expect(states(end.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: false });
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  expect(clickDb(all)).toBeLessThan(-60);
});
test("each hop's onset strength goes to the onset ring as one frame: the strength, then the hop number", () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const ring = createRing(4096); const rd = new RingReader(ring);
  const f = signalFeeder((i) => (i % 24000 === 0 ? 0.5 : 0)); // a click every half second
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'onsets', ring });
  run(core, 3, f.feed);
  const n = rd.available(); expect(n).toBe(562); // 144000 frames hold 562 whole hops of 256
  const l = new Float32Array(n), r = new Float32Array(n); rd.read(l, r, n);
  expect([...r.subarray(0, 4)]).toEqual([0, 1, 2, 3]); expect(r[n - 1]).toBe(n - 1);
  expect(l.every((s) => s >= 0)).toBe(true); expect(Math.max(...l)).toBeGreaterThan(0);
});
test('the record ring gets exactly what goes out, after the limiter', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  run(core, 0.5, f.feed); const rec = createRing(SR); core.handle({ t: 'record', ring: rec });
  const { out } = run(core, 0.5, f.feed);
  const l = new Float32Array(SR), r = new Float32Array(SR); const n = new RingReader(rec).read(l, r, SR);
  expect(n).toBe(out.length); expect(l.subarray(0, n)).toEqual(out);
});
test('a record ring that is full counts the frames that did not fit, and a new ring or none starts the count again', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); core.handle({ t: 'record', ring: createRing(1000) });
  expect(states(run(core, 1).msgs).at(-1)!.recordDropped).toBe(46104); // the last state comes at 47104 frames; only the first 1000 fitted
  core.handle({ t: 'record', ring: createRing(SR) }); expect(states(run(core, 0.5).msgs).at(-1)!.recordDropped).toBe(0);
  core.handle({ t: 'record', ring: null }); expect(states(run(core, 0.1).msgs).at(-1)!.recordDropped).toBe(0);
});
test('a malformed record message is ignored', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); core.handle({ t: 'record', ring: createRing(1000) });
  for (const m of [{ t: 'record' }, { t: 'record', ring: {} }, { t: 'record', ring: 'x' }]) expect(() => core.handle(m as never)).not.toThrow();
  expect(states(run(core, 0.1).msgs).at(-1)!.recordDropped).toBeGreaterThan(0); // still the first ring, still counting
});
test('step sizes reach the music channel, at start and by message', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL, steps: { ...DEFAULT_STEPS, eqDb: 3 } });
  const tapHigh = () => { core.handle({ t: 'action', ev: { id: 'high_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'high_up', phase: 'up' } }); };
  tapHigh(); expect(states(run(core, 0.3).msgs).at(-1)!.music.eqHighDb).toBeCloseTo(3, 6);
  core.handle({ t: 'steps', steps: { ...DEFAULT_STEPS, eqDb: 1 } }); tapHigh(); expect(states(run(core, 0.3).msgs).at(-1)!.music.eqHighDb).toBeCloseTo(4, 6);
});
test('a loop on a grid the way the beat tracker reports one, a beat between whole frames, sounds and rejoins through the core', () => { // C-1
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const tap = tapIn(core);
  const f = signalFeeder((i) => 0.25 * Math.sin((2 * Math.PI * 437.3 * i) / SR) + 0.1 * Math.sin((2 * Math.PI * 1234.5 * i) / SR));
  const P = 23226.886125512272, len = Math.round(4 * P); // 124 BPM, as the tracker read it
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: { periodFrames: P, anchorFrame: 557312.4, confident: true } });
  const before = run(core, 10, f.feed); const liveDb = rmsDb(before.out, 5 * SR);
  tap('loop_toggle'); const looping = run(core, 6, f.feed);
  const s = states(looping.msgs).at(-1)!; expect(s.tempo).toBe(124); expect(s.tape).toMatchObject({ mode: 'loop', loopBeats: 4, exiting: false });
  expect(Math.abs(rmsDb(looping.out, SR) - liveDb)).toBeLessThan(1); // the loop sounds as loud as live
  let worst = 0; for (let i = SR; i < SR + len; i++) worst = Math.max(worst, Math.abs(looping.out[i]! - looping.out[i + len]!));
  expect(worst).toBeLessThan(1e-5); // and repeats every 4 beats, rounded to a whole frame
  tap('loop_toggle'); const after = run(core, 3, f.feed); // a cycle is 1.94 s
  expect(states(after.msgs).at(-1)!.tape).toMatchObject({ mode: 'live', exiting: false, behindMs: 0 });
  expect(Math.abs(rmsDb(after.out, 2.5 * SR) - liveDb)).toBeLessThan(1);
});
