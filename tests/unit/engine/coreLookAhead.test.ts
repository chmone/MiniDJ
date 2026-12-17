import { expect, test } from 'vitest';
import { EngineCore } from '../../../src/engine/core';
import type { FromCore } from '../../../src/engine/protocol';
import { LIMITER_LOOKAHEAD_FRAMES } from '../../../src/dsp/limiter';
import { DEFAULT_FEEL } from '../../../src/shared/actions';
import { RingWriter, createRing } from '../../../src/shared/ring';
import { rmsDb, sine } from '../../support/measure';
const SR = 48000;
const run = (core: EngineCore, seconds: number, feed?: (n: number) => void) => { const out = new Float32Array(Math.round(seconds * SR)); const msgs: FromCore[] = []; for (let i = 0; i < out.length; i += 128) { feed?.(128); const l = out.subarray(i, i + 128), r = new Float32Array(l.length); core.process(l, r); msgs.push(...core.drain()); } return { out, msgs }; };
const feeder = (hz: number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = sine(hz, 0.25, k, SR, (2 * Math.PI * hz * n) / SR); n += k; w.write(x, x, k); } }; };
const runBlocks = (core: EngineCore, seconds: number, block: number, feed?: (n: number) => void) => { const out = new Float32Array(Math.round(seconds * SR)); const msgs: FromCore[] = []; for (let i = 0; i < out.length; i += block) { const k = Math.min(block, out.length - i); feed?.(k); const l = out.subarray(i, i + k), r = new Float32Array(k); core.process(l, r); msgs.push(...core.drain()); } return { out, msgs }; };
const states = (msgs: FromCore[]) => msgs.flatMap((m) => (m.t === 'state' ? [m] : []));
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };

test('the state carries the deck look-ahead, the grid and the sample rate', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  core.handle({ t: 'grid', grid: g120 }); run(core, 5, f.feed); core.handle({ t: 'lookAhead', on: true });
  const s = states(run(core, 2, f.feed).msgs).at(-1)!;
  expect(s.lookAhead).toMatchObject({ bars: 2, frames: 192000, heardMoves: true, grid: g120, sampleRate: 48000 }); expect(s.lookAhead.heardFrame).toBe(s.frames - 192000);
  expect(s.tape.behindMs).toBe(4000);
  core.handle({ t: 'lookAhead', on: false }); expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead.bars).toBe(0);
});
test('the look_ahead key toggles with the length from the tape settings; a bad length is ignored with its message', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 9, f.feed);
  core.handle({ t: 'tape', loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 }); core.handle({ t: 'tape', loopEnd: 'continue', holdLatch: true, lookAheadBars: 3 } as never);
  core.handle({ t: 'action', ev: { id: 'look_ahead', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'look_ahead', phase: 'up' } });
  expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead).toMatchObject({ bars: 4, frames: 384000 });
  core.handle({ t: 'action', ev: { id: 'catch_up', phase: 'down' } }); expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead.bars).toBe(0);
  expect(() => core.handle({ t: 'lookAhead' } as never)).not.toThrow();
});
test('every column arrives once, numbered by its start frame, whatever the block size', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  const ss = states(runBlocks(core, 1.2, 100, f.feed).msgs); const batches = ss.flatMap((s) => (s.columns ? [s.columns] : []));
  expect(batches[0]!.first).toBe(0);
  for (let i = 1; i < batches.length; i++) expect(batches[i]!.first).toBe(batches[i - 1]!.first + (batches[i - 1]!.bands.length / 3) * 480);
  expect(batches.reduce((n, b) => n + b.bands.length / 3, 0)).toBe(Math.floor(ss.at(-1)!.frames / 480));
});
test('the columns are measured before the music channel: a mute does not change them', () => {
  const bands = (mute: boolean) => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
    if (mute) core.handle({ t: 'action', ev: { id: 'music_mute', phase: 'down' } }); return states(run(core, 1, f.feed).msgs).flatMap((s) => s.columns?.bands ?? []); };
  expect(bands(true)).toEqual(bands(false));
});
test('after a tempo change with look-ahead on, the gate steps on the beats of what is heard', () => { // whole-step review, finding 1
  const L = 192000, step = 5625; // two bars at 120 BPM; a quarter beat at 128 BPM
  for (const anchor of [0, 1000]) {
    const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
    core.handle({ t: 'grid', grid: g120 }); run(core, 5, f.feed); core.handle({ t: 'lookAhead', on: true }); run(core, 2, f.feed);
    core.handle({ t: 'grid', grid: { periodFrames: 22500, anchorFrame: anchor, confident: true } });
    core.handle({ t: 'action', ev: { id: 'fx_next', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'fx_next', phase: 'down' } });
    core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'down' } });
    const from = 7 * SR, { out, msgs } = run(core, 2, f.feed); expect(states(msgs).at(-1)!.tape.behindMs).toBe(4000);
    // Output frame t plays what was live at t - L (and the limiter's look-ahead later): the steps start where that is on the grid.
    let checked = 0;
    for (let t = LIMITER_LOOKAHEAD_FRAMES + L + anchor + Math.ceil((from + 0.25 * SR - L - anchor) / step) * step; t + step < from + out.length; t += step) {
      const i = t - from;
      expect(rmsDb(out.subarray(i + 300, i + 2500)), `open at ${t}, anchor ${anchor}`).toBeGreaterThan(-30);
      expect(rmsDb(out.subarray(i + 3100, i + 5300)), `closed at ${t}, anchor ${anchor}`).toBeLessThan(-80);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  }
});
test('after look-ahead is switched off and caught up, a tone that stops leaves silence: nothing from the tape comes back', () => { // Windows proofs run #116
  // The runner's sequence at 48 kHz in 128-frame blocks: tone A, look-ahead on (the fallback grid), tone A stops, look-ahead off and
  // the catch-up key, tone B for 4.5 s, then 10 s of silence. From 0.2 s after tone B stops nothing may be heard (below -60 dBFS).
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const ring = createRing(SR), w = new RingWriter(ring); let n = 0, on = true;
  const feed = (k: number) => { const x = on ? sine(440, 0.25, k, SR, (2 * Math.PI * 440 * n) / SR) : new Float32Array(k); w.write(x, x, k); n += k; };
  core.handle({ t: 'input', ring, inputRate: SR }); run(core, 1, feed); core.handle({ t: 'grid', grid: { periodFrames: 24000, anchorFrame: 1234, confident: false } }); run(core, 2.3, feed);
  core.handle({ t: 'lookAhead', on: true }); expect(states(run(core, 6.5, feed).msgs).at(-1)!.tape.behindMs).toBe(4000);
  on = false; run(core, 12.5, feed);
  core.handle({ t: 'lookAhead', on: false }); core.handle({ t: 'action', ev: { id: 'catch_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'catch_up', phase: 'up' } });
  expect(states(run(core, 0.1, feed).msgs).at(-1)!.tape).toMatchObject({ mode: 'live', behindMs: 0 });
  on = true; const b = run(core, 4.5, feed).out; expect(rmsDb(b.subarray(b.length - 4800))).toBeGreaterThan(-20);
  on = false; const { out } = run(core, 10, feed);
  let peak = 0; for (let i = Math.round(0.2 * SR); i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  expect(peak).toBeLessThan(1e-3);
});
