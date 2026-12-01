import { expect, test } from 'vitest';
import { LOOP_BEATS, LoopDeck, type LoopEnd } from '../../../src/dsp/loopDeck';
import { maxDelta, rmsDb, sine } from '../../support/measure';
import { clickTrack } from '../../support/rhythm';

const B = 24000; // a beat at 120 BPM
const grid = { periodFrames: B, anchorFrame: 0, confident: true };
/** Runs `process` in 128-frame blocks over input [from, to) and returns the output, indexed from `from`. */
function feed(d: LoopDeck, l: Float32Array, r: Float32Array, from: number, to: number) {
  const ol = l.slice(from, to), or = r.slice(from, to);
  for (let i = 0; i < ol.length; i += 128) { const n = Math.min(128, ol.length - i); d.process(ol.subarray(i, i + n), or.subarray(i, i + n), n); }
  return { l: ol, r: or };
}
/** [absolute position, height] of every output sample above 0.1. */
function clicksIn(out: { l: Float32Array }, from: number): [number, number][] {
  const c: [number, number][] = []; out.l.forEach((v, i) => { if (v > 0.1) c.push([from + i, v]); }); return c;
}
/** [output beat, input beat] of each click: a click's height says which input beat it was. */
const beatsOf = (clicks: [number, number][]) => clicks.map(([pos, h]) => [Math.round(pos / B), Math.round((h - 0.2) * 1000)]);
/** A click track plus a 220 Hz tone at 0.05 on both channels: a click track alone is quieter than a gap. */
function music(frames: number) {
  const c = clickTrack({ frames, periodFrames: B }); const t = sine(220, 0.05, frames);
  for (let i = 0; i < frames; i++) { c.l[i]! += t[i]!; c.r[i]! += t[i]!; }
  return c;
}

const deck = (end: LoopEnd = 'rejoin') => { const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid(grid); d.setLoopEnd(end); return d; };
const at = (beats: number) => Math.round(beats * B);
test('a loop repeats the four beats that ended at the nearest beat, beat for beat', () => {
  const d = deck(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle();
  const out = feed(d, c.l, c.r, at(20.1), at(30));
  expect(beatsOf(clicksIn(out, at(20.1)))).toEqual([[21, 17], [22, 18], [23, 19], [24, 16], [25, 17], [26, 18], [27, 19], [28, 16], [29, 17]]);
  for (const [pos] of clicksIn(out, at(20.1))) expect(pos % B).toBe(0);
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, exiting: false, behindMs: 0 });
});
test('a loop pressed just before a beat waits for it', () => {
  const d = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(d, c.l, c.r, 0, at(19.9)); d.loopToggle();
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(19.9), at(26)), at(19.9)))).toEqual([[20, 16], [21, 17], [22, 18], [23, 19], [24, 16], [25, 17]]);
});
test('every seam is click-free, even when the loop is not a whole number of cycles of a tone', () => {
  const d = deck(); const l = sine(437.3, 0.5, at(24)), r = l.slice();
  feed(d, l, r, 0, at(8.1)); d.loopToggle(); const out = feed(d, l, r, at(8.1), at(24));
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
});
test('loop off rejoins live at the end of the cycle, on the beat', () => {
  const d = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.loopToggle();
  expect(d.state()).toMatchObject({ mode: 'loop', exiting: true });
  const out = feed(d, c.l, c.r, at(21.5), at(26));
  expect(beatsOf(clicksIn(out, at(21.5)))).toEqual([[22, 18], [23, 19], [24, 24], [25, 25]]);
  expect(out.l.subarray(at(24) - at(21.5))).toEqual(c.l.subarray(at(24), at(26)));
  expect(d.state()).toMatchObject({ mode: 'live', exiting: false, behindMs: 0 });
});
test('a second press before the cycle ends keeps the loop', () => {
  const d = deck(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.loopToggle(); d.loopToggle();
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(21.5), at(26)), at(21.5)))).toEqual([[22, 18], [23, 19], [24, 16], [25, 17]]);
});
test('continue plays on from the loop end and says how far behind it is', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle();
  const out = feed(d, m.l, m.r, at(25), at(32));
  // The cycle that held beat 25 ends at beat 28; from there it plays the input from beat 20 on, 8 beats late.
  expect(out.l.subarray(at(28) - at(25))).toEqual(m.l.subarray(at(20), at(24)));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000, exiting: false });
});
test('catch-up jumps to live at once', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30));
  d.catchUp(); const out = feed(d, m.l, m.r, at(30), at(34));
  expect(out.l.subarray(3840)).toEqual(m.l.subarray(at(30) + 3840, at(34)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('a gap in the live input catches up by itself, landing in silence', () => {
  const d = deck('continue'); const m = music(at(48)); m.l.fill(0, at(32), at(34)); m.r.fill(0, at(32), at(34)); // one second of silence from beat 32
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle();
  const out = feed(d, m.l, m.r, at(25), at(40));
  expect(rmsDb(out.l.subarray(at(33.8) - at(25), at(34) - at(25)))).toBeLessThan(-90);
  expect(out.l.subarray(at(34) - at(25))).toEqual(m.l.subarray(at(34), at(40)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('continue never falls more than a minute behind: past it, the loop end rejoins', () => {
  const d = deck('continue'); d.double(); const m = music(at(170)); // 8-beat loops
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle();
  feed(d, m.l, m.r, at(20.1), at(149)); d.loopToggle(); // the cycle ending at beat 156 would leave it 136 beats (68 s) behind
  const out = feed(d, m.l, m.r, at(149), at(160));
  expect(out.l.subarray(at(156) - at(149))).toEqual(m.l.subarray(at(156), at(160)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('halve keeps the half that is playing, double reaches back, and lengths stay between 1/8 and 8 beats', () => {
  const d = deck(); for (let i = 0; i < 6; i++) d.halve(); expect(d.state().loopBeats).toBe(0.125);
  for (let i = 0; i < 7; i++) d.double(); expect(d.state().loopBeats).toBe(8); for (let i = 0; i < 2; i++) d.halve(); expect(d.state().loopBeats).toBe(2);
  d.double(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.halve(); // playing input beat 17.5: the first half [16, 18)
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(21.5), at(26)), at(21.5)))).toEqual([[22, 16], [23, 17], [24, 16], [25, 17]]);
  expect(d.state().loopBeats).toBe(2);
  const e = deck(); feed(e, c.l, c.r, 0, at(20.1)); e.loopToggle(); feed(e, c.l, c.r, at(20.1), at(21.5)); e.double(); // [12, 20), still at 17.5
  expect(beatsOf(clicksIn(feed(e, c.l, c.r, at(21.5), at(27)), at(21.5)))).toEqual([[22, 18], [23, 19], [24, 12], [25, 13], [26, 14]]);
  expect(e.state().loopBeats).toBe(8);
});
test('a roll held loops a quarter beat on the quarter-beat grid, and its release rejoins live at the end of the roll cycle, in continue mode too', () => {
  const d = deck('continue'); const q = clickTrack({ frames: at(24), periodFrames: B / 4 }); // a click every quarter beat; height says which
  feed(d, q.l, q.r, 0, 483400); d.rollDown(0.25);
  expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 0.25 });
  const held = feed(d, q.l, q.r, 483400, 500000); d.rollUp(0.25);
  // The nearest quarter beat is 486000 (quarter 81): from there the quarter that ended at it, quarter 80, again and again.
  expect(clicksIn(held, 483400).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[486000, 80], [492000, 80], [498000, 80]]);
  const after = feed(d, q.l, q.r, 500000, 516000);
  expect(clicksIn(after, 500000).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 84], [510000, 85]]);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
});
test('without a confident tempo a loop is two seconds long and ends where the key was pressed', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ ...grid, confident: false }); const c = clickTrack({ frames: at(30), periodFrames: B });
  feed(d, c.l, c.r, 0, 482400); d.loopToggle(); // plays [386400, 482400) from its start
  expect(clicksIn(feed(d, c.l, c.r, 482400, 620000), 482400).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 17], [528000, 18], [552000, 19], [576000, 20], [600000, 17]]);
});
test('a tempo change while a loop runs leaves it as it was; the next loop uses the new grid', () => { // Review Focus 1
  const d = deck(); const m = music(at(60));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(21)); d.setGrid({ periodFrames: 23000, anchorFrame: 0, confident: true });
  const looping = feed(d, m.l, m.r, at(21), at(33));
  expect(looping.l.subarray(at(24) - at(21), at(28) - at(21))).toEqual(looping.l.subarray(at(28) - at(21), at(32) - at(21))); // still 4 beats of 24000
  d.loopToggle(); feed(d, m.l, m.r, at(33), at(37)); expect(d.state().mode).toBe('live'); // rejoined at beat 36, the old loop's cycle end
  feed(d, m.l, m.r, at(37), 897000); d.loopToggle(); // the new grid: 897000 = 39 × 23000 is a grid point; 4 beats = 92000
  const next = feed(d, m.l, m.r, 897000, 897000 + 3 * 92000);
  expect(next.l.subarray(92000, 184000)).toEqual(next.l.subarray(184000, 276000));
});
test('a loop keeps its length and content when a new grid and then no grid arrive while it runs; only the next loop follows', () => { // Review Focus 1
  const d = deck(); const m = music(at(60));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); // the loop [at(16), at(20)): 4 beats of 24000 frames
  feed(d, m.l, m.r, at(20.1), at(21)); d.setGrid({ periodFrames: 23000, anchorFrame: 0, confident: true });
  feed(d, m.l, m.r, at(21), at(22)); d.setGrid(null);
  const looping = feed(d, m.l, m.r, at(22), at(33));
  const cycle = (k: number) => looping.l.subarray(at(24 + 4 * k) - at(22), at(28 + 4 * k) - at(22)); // the cycles that start at beats 24 and 28
  expect(cycle(0)).toEqual(cycle(1));
  expect(cycle(0).subarray(0, at(4) - 240)).toEqual(m.l.subarray(at(16), at(20) - 240)); // the same four beats; only the last 5 ms seam blends
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, exiting: false });
  d.loopToggle(); feed(d, m.l, m.r, at(33), at(37)); expect(d.state().mode).toBe('live'); // rejoined at beat 36, the cycle's end
  feed(d, m.l, m.r, at(37), at(41.3)); d.loopToggle(); // no grid now: 4 x 0.5 s = 96000 frames, ending where the key was pressed (991200, not a beat)
  const next = feed(d, m.l, m.r, at(41.3), at(53.3));
  expect(next.l.subarray(96000, 192000)).toEqual(next.l.subarray(192000, 288000));
  expect(next.l.subarray(96000, 192000 - 240)).toEqual(m.l.subarray(at(41.3) - 96000, at(41.3) - 240));
});
test('a loop held for two minutes keeps playing its own copy, and in continue mode its end rejoins', () => { // Review Focus 3
  const d = deck('continue'); const c = clickTrack({ frames: at(270), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle();
  feed(d, c.l, c.r, at(20.1), at(260)); // 120 s on: beats 16 to 19 have left the 90 s tape
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(260), at(264)), at(260)))).toEqual([[260, 16], [261, 17], [262, 18], [263, 19]]);
  d.loopToggle(); const out = feed(d, c.l, c.r, at(264), at(270));
  expect(out.l.subarray(at(268) - at(264))).toEqual(c.l.subarray(at(268), at(270)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('no transition puts a discontinuity in the sound', () => {
  for (let phase = 0; phase < 16; phase++) {
    const d = deck('continue'); const l = sine(437.3, 0.5, at(40)), r = l.slice(); const s = (beats: number) => at(beats + phase / 64);
    const steps: [number, () => void][] = [[s(8.1), () => d.loopToggle()], [s(10.6), () => d.halve()], [s(12.2), () => d.double()], [s(14), () => d.loopToggle()],
      [s(20.4), () => d.catchUp()], [s(22.14), () => d.rollDown(0.5)], [s(24.8), () => d.rollUp(0.5)], [s(26.3), () => d.rollDown(1)], [s(27.1), () => d.rollDown(0.25)], [s(29.9), () => d.rollUp(0.25)]];
    let from = 0; const out = new Float32Array(at(40));
    for (const [t, act] of steps) { out.set(feed(d, l, r, from, t).l, from); act(); from = t; }
    out.set(feed(d, l, r, from, at(40)).l, from);
    expect(maxDelta(out)).toBeLessThan(maxDelta(l) * 1.3);
  }
});
test('the longest loop (8 beats at 70 BPM) plays its stretch exactly, while its own copy is still being made and after the tape has dropped it', () => {
  const P = 41142; // a beat at 70 BPM: 8 of them just fit the deck's own copy
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ periodFrames: P, anchorFrame: 0, confident: true }); d.double();
  const m = music(Math.round(145 * 48000)); const E = 20 * P, L = 8 * P, seam = 240;
  const p0 = Math.round(19.9 * P); feed(d, m.l, m.r, 0, p0); d.loopToggle(); // waits for beat 20, playing the loop's end as it is recorded
  const first = feed(d, m.l, m.r, p0, E + L);
  expect(first.l.subarray(0, E - seam - p0)).toEqual(m.l.subarray(p0, E - seam)); // the loop's last frames, read before the copy has them
  expect(first.l.subarray(E - p0, E - p0 + L - seam)).toEqual(m.l.subarray(E - L, E - seam)); // then the whole stretch from its start
  const late = Math.round(130 * 48000); feed(d, m.l, m.r, E + L, late); // the tape (90 s) no longer holds the stretch
  const cycleStart = E + L * Math.ceil((late - E) / L); const after = feed(d, m.l, m.r, late, cycleStart + L);
  expect(after.l.subarray(cycleStart - late, cycleStart - late + L - seam)).toEqual(m.l.subarray(E - L, E - seam));
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 8 });
});
test('releaseAll lets go of a held roll as its release would, and leaves a loop alone', () => {
  const d = deck('continue'); const q = clickTrack({ frames: at(24), periodFrames: B / 4 });
  feed(d, q.l, q.r, 0, 483400); d.rollDown(0.25); feed(d, q.l, q.r, 483400, 500000); d.releaseAll();
  const after = feed(d, q.l, q.r, 500000, 516000); // as in the roll test: out at the end of the roll cycle, then live, in continue mode too
  expect(clicksIn(after, 500000).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 84], [510000, 85]]);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
  const e = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(e, c.l, c.r, 0, at(20.1)); e.loopToggle(); feed(e, c.l, c.r, at(20.1), at(21)); e.releaseAll();
  feed(e, c.l, c.r, at(21), at(26)); expect(e.state()).toMatchObject({ mode: 'loop', exiting: false });
});
const zeroCrossings = (x: Float32Array) => { let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1]! < 0) !== (x[i]! < 0)) n++; return n; };
test('the brake slows the music to a stop over one beat, and stays silent', () => {
  const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); expect(d.state().mode).toBe('brake');
  const out = feed(d, l, r, at(20), at(22));
  const zc = Array.from({ length: 9 }, (_, k) => zeroCrossings(out.l.subarray(k * 2400, (k + 1) * 2400)));
  for (let k = 1; k < 9; k++) expect(zc[k]).toBeLessThan(zc[k - 1]!);
  expect(rmsDb(out.l.subarray(B))).toBeLessThan(-90); expect(d.state().mode).toBe('stopped');
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05);
});
test('a second press brings live back on the next beat, faded in', () => {
  const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); feed(d, l, r, at(20), at(22.6)); d.brakeToggle();
  const out = feed(d, l, r, at(22.6), at(25));
  expect(rmsDb(out.l.subarray(0, at(23) - at(22.6)))).toBeLessThan(-90);
  expect(out.l.subarray(at(23) - at(22.6) + 480)).toEqual(l.subarray(at(23) + 480, at(25)));
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05);
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('a brake from a loop or a delay comes back to live', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30)); // delayed 8 beats
  d.brakeToggle(); feed(d, m.l, m.r, at(30), at(32)); d.brakeToggle(); const out = feed(d, m.l, m.r, at(32), at(35));
  expect(out.l.subarray(480)).toEqual(m.l.subarray(at(32) + 480, at(35))); // 32 is a beat: back at once, after the fade-in
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('without a confident tempo the brake takes half a second and comes back at once', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ periodFrames: 28800, anchorFrame: 0, confident: false }); const l = sine(1000, 0.5, 48000 * 8), r = l.slice();
  feed(d, l, r, 0, 48000 * 4); d.brakeToggle(); feed(d, l, r, 48000 * 4, 48000 * 4 + 24000); expect(d.state().mode).toBe('stopped');
  d.brakeToggle(); const out = feed(d, l, r, 48000 * 4 + 24000, 48000 * 6);
  expect(out.l.subarray(480)).toEqual(l.subarray(48000 * 4 + 24000 + 480, 48000 * 6));
});
test('the brake takes one beat of the tempo it follows, not the half second of no tempo', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ periodFrames: 28800, anchorFrame: 0, confident: true }); // 100 BPM
  const l = sine(1000, 0.5, 28800 * 10), r = l.slice();
  feed(d, l, r, 0, 28800 * 5); d.brakeToggle(); // 144000, a beat of this grid
  const first = feed(d, l, r, 28800 * 5, 28800 * 5 + 24000);
  expect(d.state().mode).toBe('brake'); // without a tempo it would have stopped by now
  expect(rmsDb(first.l.subarray(21600, 24000))).toBeGreaterThan(-12); // still sounding: the level fade is the last tenth of 28800 frames
  expect(maxDelta(first.l)).toBeLessThan(maxDelta(l) * 1.05);
  const rest = feed(d, l, r, 28800 * 5 + 24000, 28800 * 7);
  expect(d.state().mode).toBe('stopped'); expect(rmsDb(rest.l.subarray(4800))).toBeLessThan(-90); // silent from 28800 frames after the press
  d.brakeToggle(); const back = feed(d, l, r, 28800 * 7, 28800 * 9); // 201600 is a beat of this grid: back at once, faded in
  expect(back.l.subarray(480)).toEqual(l.subarray(28800 * 7 + 480, 28800 * 9));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test("a brake from a loop that has left the tape slows the loop's own copy", () => { // F4
  const d = deck(); const l = sine(1000, 0.5, at(266)), r = l.slice();
  feed(d, l, r, 0, at(20.1)); d.loopToggle(); feed(d, l, r, at(20.1), at(260)); // 120 s on: the loop's beats 16 to 19 have left the 90 s tape
  d.brakeToggle(); const out = feed(d, l, r, at(260), at(262));
  expect(rmsDb(out.l.subarray(0, 4800))).toBeGreaterThan(-12); // full level at first: the copy, not the silence of a tape that no longer holds it
  const zc = Array.from({ length: 9 }, (_, k) => zeroCrossings(out.l.subarray(k * 2400, (k + 1) * 2400)));
  for (let k = 1; k < 9; k++) expect(zc[k]).toBeLessThan(zc[k - 1]!);
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05); expect(d.state().mode).toBe('stopped');
});
test('loop off pressed at any frame of a cycle\'s last 12 ms leaves at that cycle\'s end, crossfading over what remains but never less than a seam, without a click', () => { // m-2; re-review, New Breakage 3
  // The loop [16, 20) pressed at 482432 plays its first full cycle from 480000 to 576000; its exit point is 575520.
  // Two tones that do not repeat with the loop: the loop, live and the tape a loop behind are all out of step,
  // so a crossfade too short to hide the step between them is heard (and measured) as a click.
  const l = twoTones(700000), r = l.slice();
  const offs = [575420, 575497, 575519, 575520, 575521, 575600, 575700, 575759, 575760, 575761, 575800, 575900, 575950, 575980, 575990];
  for (let left = 1; left <= 5; left++) offs.push(576000 - left);
  for (const end of ['rejoin', 'continue'] as const) {
    for (const off of offs) {
      const d = deck(end); feed(d, l, r, 0, 482432); d.loopToggle(); feed(d, l, r, 482432, off); d.loopToggle();
      const out = feed(d, l, r, off, 600000);
      const label = `${end}, off at ${off}`;
      expect(d.state().mode, label).toBe(end === 'rejoin' ? 'live' : 'delayed');
      // From the cycle's end, or a seam after the press if fewer frames were left: live, or the tape from the
      // loop's end on (one loop behind).
      const from = Math.max(576000, off + 240), behind = end === 'rejoin' ? 0 : 96000;
      expect(out.l.subarray(from - off), label).toEqual(l.subarray(from - behind, 600000 - behind));
      // The steps around the exit are no larger than the music's own.
      expect(maxDelta(out.l), label).toBeLessThan(maxDelta(l) * 1.15);
    }
  }
});
test('a roll released inside its own start crossfade, across its cycle\'s end, leaves at once after the crossfade, not a roll cycle later', () => { // m-2
  const d = deck(); const l = sine(1000, 0.5, at(24)), r = l.slice();
  feed(d, l, r, 0, 485800); d.rollDown(0.25); d.rollUp(0.25); // the roll [480000, 486000) begins 200 frames before its end
  const out = feed(d, l, r, 485800, 500000);
  // Its 480-frame crossfade in ends at 486280, past the cycle's end: out from there over 480 frames, live from 486760.
  expect(out.l.subarray(486760 - 485800)).toEqual(l.subarray(486760, 500000));
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, exiting: false });
});
test('a second press of loop or brake while it waits for a crossfade to end takes it back: nothing starts', () => { // m-3
  for (const press of [(d: LoopDeck) => d.loopToggle(), (d: LoopDeck) => d.brakeToggle()]) {
    const d = deck('continue'); const m = music(at(40));
    feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30)); // delayed 8 beats
    d.catchUp(); feed(d, m.l, m.r, at(30), at(30) + 1280); // 10 of the catch-up's 30 blocks of crossfade
    press(d); press(d);
    const out = feed(d, m.l, m.r, at(30) + 1280, at(34));
    expect(d.state()).toMatchObject({ mode: 'live', exiting: false, behindMs: 0 });
    expect(out.l.subarray(3840 - 1280)).toEqual(m.l.subarray(at(30) + 3840, at(34))); // live from the end of the catch-up, and nothing else
  }
});
test('a single press of loop or brake during a crossfade still happens once it has ended', () => { // m-3
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30));
  d.catchUp(); feed(d, m.l, m.r, at(30), at(30) + 1280); d.loopToggle(); feed(d, m.l, m.r, at(30) + 1280, at(31));
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4 });
});
for (const how of ['releaseAll', 'releaseBrake'] as const) {
  test(`${how} brings a stopped brake back on the next beat, faded in, as a second press would`, () => { // m-1
    const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
    feed(d, l, r, 0, at(20)); d.brakeToggle(); feed(d, l, r, at(20), at(22.6)); expect(d.state().mode).toBe('stopped');
    d[how](); const out = feed(d, l, r, at(22.6), at(25));
    expect(rmsDb(out.l.subarray(0, at(23) - at(22.6)))).toBeLessThan(-90);
    expect(out.l.subarray(at(23) - at(22.6) + 480)).toEqual(l.subarray(at(23) + 480, at(25)));
    expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05);
    expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
  });
  test(`${how} cuts a brake short on the next beat, brings it back at once without a tempo, and leaves a loop or a live deck alone`, () => { // m-1
    const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
    feed(d, l, r, 0, at(20.4)); d.brakeToggle(); feed(d, l, r, at(20.4), at(20.6)); expect(d.state().mode).toBe('brake');
    d[how](); const out = feed(d, l, r, at(20.6), at(23));
    expect(out.l.subarray(at(21) - at(20.6) + 480)).toEqual(l.subarray(at(21) + 480, at(23))); // back at beat 21, before the brake would have stopped (21.4)
    expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
    const e = new LoopDeck({ sampleRate: 48000 }); e.setGrid({ ...grid, confident: false });
    feed(e, l, r, 0, at(10)); e.brakeToggle(); feed(e, l, r, at(10), at(12)); expect(e.state().mode).toBe('stopped');
    e[how](); const back = feed(e, l, r, at(12), at(13));
    expect(back.l.subarray(480)).toEqual(l.subarray(at(12) + 480, at(13)));
    const f = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
    feed(f, c.l, c.r, 0, at(20.1)); f.loopToggle(); feed(f, c.l, c.r, at(20.1), at(21)); f[how]();
    expect(beatsOf(clicksIn(feed(f, c.l, c.r, at(21), at(26)), at(21)))).toEqual([[21, 17], [22, 18], [23, 19], [24, 16], [25, 17]]);
    expect(f.state()).toMatchObject({ mode: 'loop', exiting: false });
    const g = deck(); g[how](); expect(feed(g, l, r, 0, at(1)).l).toEqual(l.subarray(0, at(1)));
  });
  test(`${how} keeps a brake still waiting for a crossfade from starting`, () => { // m-1
    const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
    feed(d, l, r, 0, at(20.1)); d.loopToggle(); d.loopToggle(); // a loop on its way in, and marked to end with its cycle
    d.brakeToggle(); d[how](); // the brake would have waited for the loop's 10 ms crossfade
    feed(d, l, r, at(20.1), at(22)); expect(d.state()).toMatchObject({ mode: 'loop', exiting: true });
    feed(d, l, r, at(22), at(24.5)); expect(d.state().mode).toBe('live');
  });
}
/** [position, quarter beat] of each click of a quarter-beat click track in `out`. */
const quartersIn = (out: { l: Float32Array }, from: number) => clicksIn(out, from).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)]);
test('a roll pressed during a loop that has left the tape repeats the part of the loop it was pressed in, from the loop\'s own copy', () => { // I-1
  const d = deck(); const q = clickTrack({ frames: at(266), periodFrames: B / 4 }); // a click every quarter beat; height says which
  feed(d, q.l, q.r, 0, at(20.1)); d.loopToggle(); // the loop [16, 20): quarters 64 to 79
  feed(d, q.l, q.r, at(20.1), at(260.3)); // 120 s on, the tape no longer holds the loop's beats; at 260.3 the loop plays beat 16.3
  d.rollDown(0.25); // the nearest quarter is 16.25: the roll repeats quarter 64
  const held = feed(d, q.l, q.r, at(260.3), at(262)); d.rollUp(0.25);
  expect(quartersIn(held, at(260.3))).toEqual([6252000, 6258000, 6264000, 6270000, 6276000, 6282000].map((pos) => [pos, 64]));
  const after = feed(d, q.l, q.r, at(262), at(264));
  expect(after.l.subarray(6294000 - at(262))).toEqual(q.l.subarray(6294000, at(264))); // live again from the end of the roll cycle
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
});
test('a roll pressed during a loop that has left the tape sounds at full level, without a jump', () => { // I-1
  const d = deck(); const l = sine(1000, 0.5, at(266)), r = l.slice();
  feed(d, l, r, 0, at(20.1)); d.loopToggle(); feed(d, l, r, at(20.1), at(260));
  d.rollDown(0.25); const held = feed(d, l, r, at(260), at(262)); d.rollUp(0.25);
  expect(rmsDb(held.l)).toBeGreaterThan(-9.1); // a 0.5 sine is -9 dB: the loop's copy, not the silence of the tape that no longer holds it
  expect(maxDelta(held.l)).toBeLessThan(maxDelta(l) * 1.3);
});
test('a loop pressed during such a roll holds what the loop under the roll plays, outlives the roll key, and its end rejoins live even when continue is chosen', () => { // I-1; re-review, New Breakage 4
  const d = deck('continue'); const q = clickTrack({ frames: at(274), periodFrames: B / 4 });
  feed(d, q.l, q.r, 0, at(20.1)); d.loopToggle(); feed(d, q.l, q.r, at(20.1), at(260.3)); d.rollDown(0.25); // as above: quarter 64, again and again
  // At 261.1 the roll plays beat 16.1 of the loop: the four beats of the loop's cycle that end at beat 16 are the
  // whole loop, and it goes on from 16.1 (as a loop pressed during a roll from live holds the tape).
  feed(d, q.l, q.r, at(260.3), at(261.1)); d.loopToggle();
  feed(d, q.l, q.r, at(261.1), at(261.5)); d.rollUp(0.25);
  const looped = feed(d, q.l, q.r, at(261.5), at(268));
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, rollBeats: null, exiting: false });
  expect(quartersIn(looped, at(261.5))).toEqual(Array.from({ length: 26 }, (_, i) => [at(261.5) + 6000 * i, 64 + ((i + 2) % 16)]));
  d.loopToggle(); const out = feed(d, q.l, q.r, at(268), at(272)); // the loop's cycles end at 265, 269, …
  expect(out.l.subarray(at(269) - at(268))).toEqual(q.l.subarray(at(269), at(272)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('a roll longer than the loop it is pressed in repeats what the loop plays, not the music around it on the tape', () => { // I-1
  const d = deck(); for (let i = 0; i < 3; i++) d.halve(); // half-beat loops
  const q = clickTrack({ frames: at(26), periodFrames: B / 4 });
  feed(d, q.l, q.r, 0, at(20.1)); d.loopToggle(); // the half beat [19.5, 20): quarters 78 and 79
  feed(d, q.l, q.r, at(20.1), at(21)); d.rollDown(1); // the beat that ends at the nearest beat (20), through the loop: its half beat twice
  const held = feed(d, q.l, q.r, at(21), at(23));
  expect(quartersIn(held, at(21))).toEqual([[504000, 78], [510000, 79], [516000, 78], [522000, 79], [528000, 78], [534000, 79], [540000, 78], [546000, 79]]);
});
test('rolls and loops cut one from another in quick succession, from a loop that has left the tape, wait for what they need and never fall silent or jump', () => { // I-1
  const d = deck(); const l = sine(1000, 0.5, at(268)), r = l.slice();
  feed(d, l, r, 0, at(20.1)); d.loopToggle(); feed(d, l, r, at(20.1), at(260));
  const out = new Float32Array(at(264) - at(260)); let from = at(260);
  const steps: [number, () => void][] = [
    [at(260), () => d.rollDown(0.5)], // a roll from the loop's copy
    [at(260) + 128, () => d.loopToggle()], // a loop of what the roll plays, asked for while the roll fades in
    [at(260) + 640, () => d.rollDown(0.25)], // a roll of that loop: it waits until the loop has its own copy of its four beats
    [at(262), () => d.rollUp(0.25)],
  ];
  for (const [to, act] of steps) { out.set(feed(d, l, r, from, to).l, from - at(260)); act(); from = to; }
  expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 0.25, exiting: true });
  out.set(feed(d, l, r, from, at(264)).l, from - at(260));
  for (let w = 0; w + 1200 <= at(262) - at(260); w += 1200) expect(rmsDb(out.subarray(w, w + 1200)), `at ${w}`).toBeGreaterThan(-9.5);
  expect(maxDelta(out)).toBeLessThan(maxDelta(l) * 1.3);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null });
});
test('the roll ladder from live: each roll key pressed while a roll is held switches to that roll of the music, from the tape, and releasing the earlier keys does nothing', () => { // re-review, probe C (behaviour 6)
  const d = deck(); const q = clickTrack({ frames: at(30), periodFrames: B / 4 }); // a click every quarter beat; height says which
  feed(d, q.l, q.r, 0, at(20.1)); d.rollDown(0.25); // the nearest quarter is beat 20: quarter 79, again and again
  const quarter = feed(d, q.l, q.r, at(20.1), at(20.6)); d.rollDown(0.5); // the half beat that ends at beat 20: quarters 78 and 79
  const half = feed(d, q.l, q.r, at(20.6), at(21.1)); d.rollDown(1); // the beat that ends at beat 20: quarters 76 to 79
  const whole = feed(d, q.l, q.r, at(21.1), at(23));
  expect(quartersIn(quarter, at(20.1))).toEqual([[486000, 79], [492000, 79]]);
  expect(quartersIn(half, at(20.6))).toEqual([[498000, 78], [504000, 79]]);
  expect(quartersIn(whole, at(21.1))).toEqual([[510000, 76], [516000, 77], [522000, 78], [528000, 79], [534000, 76], [540000, 77], [546000, 78]]);
  expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 1, exiting: false });
  d.rollUp(0.25); d.rollUp(0.5); expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 1, exiting: false });
  d.rollUp(1); const after = feed(d, q.l, q.r, at(23), at(26)); // out at the end of the roll cycle under way, 558000
  expect(after.l.subarray(558000 - at(23))).toEqual(q.l.subarray(558000, at(26)));
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
});
test('a loop pressed during a roll from live holds the four beats the tape holds there, outlives the roll key, and in continue mode carries on from its end', () => { // re-review, probe D
  const d = deck('continue'); const q = clickTrack({ frames: at(40), periodFrames: B / 4 });
  feed(d, q.l, q.r, 0, at(20.1)); d.rollDown(0.25); // quarter 79, again and again
  feed(d, q.l, q.r, at(20.1), at(20.6)); d.loopToggle(); // the four beats that end at beat 20 on the tape: quarters 64 to 79
  feed(d, q.l, q.r, at(20.6), at(21)); d.rollUp(0.25);
  const looped = feed(d, q.l, q.r, at(21), at(25));
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, rollBeats: null, exiting: false });
  // The loop goes on from where the roll was (quarter 79) and comes round to quarter 64 at 498000.
  expect(quartersIn(looped, at(21))).toEqual(Array.from({ length: 16 }, (_, i) => [at(21) + 6000 * i, 64 + ((i + 1) % 16)]));
  d.loopToggle(); const out = feed(d, q.l, q.r, at(25), at(32)); // the cycle under way ends at 690000; the loop's end, 480000, carries on
  expect(out.l.subarray(690000 - at(25))).toEqual(q.l.subarray(480000, at(32) - 210000));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4375, exiting: false });
});
test('the roll ladder in a loop that has left the tape switches to that roll of the loop, and never falls silent or jumps', () => { // re-review, New Breakage 4
  const ladder = (x: { l: Float32Array; r: Float32Array }) => {
    const d = deck();
    feed(d, x.l, x.r, 0, at(20.1)); d.loopToggle(); // the loop [16, 20): quarters 64 to 79
    feed(d, x.l, x.r, at(20.1), at(260.3)); d.rollDown(0.25); // 120 s on, the loop plays beat 16.3: the roll repeats quarter 64
    const quarter = feed(d, x.l, x.r, at(260.3), at(260.6)); d.rollDown(0.5); // the roll plays beat 16.1: the half beat that ends at 16, through the loop's cycle its last, quarters 78 and 79
    const half = feed(d, x.l, x.r, at(260.6), at(261.1)); d.rollDown(1); // beat 15.6 (19.6 of the loop): the beat that ends at 16 (20), quarters 76 to 79
    const whole = feed(d, x.l, x.r, at(261.1), at(263));
    expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 1 });
    const all = new Float32Array(at(263) - at(260.3)); all.set(quarter.l); all.set(half.l, quarter.l.length); all.set(whole.l, quarter.l.length + half.l.length);
    return { quarter, half, whole, all };
  };
  const q = clickTrack({ frames: at(266), periodFrames: B / 4 }), tone = sine(1000, 0.05, at(266)); // the tone is nought at every click
  for (const x of [q.l, q.r]) for (let i = 0; i < x.length; i++) x[i]! += tone[i]!;
  const heard = ladder(q);
  expect(quartersIn(heard.quarter, at(260.3)).map(([, k]) => k)).toEqual([64]);
  expect(quartersIn(heard.half, at(260.6))).toEqual([[at(260.75), 79], [at(261), 78]]);
  expect(quartersIn(heard.whole, at(261.1))).toEqual([[at(261.25), 79], [at(261.5), 76], [at(261.75), 77], [at(262), 78], [at(262.25), 79], [at(262.5), 76], [at(262.75), 77]]);
  for (let w = 0; w + 1200 <= heard.all.length; w += 1200) expect(rmsDb(heard.all.subarray(w, w + 1200)), `at ${w}`).toBeGreaterThan(-32); // the tone alone is at -29 dB
  const l = sine(1000, 0.5, at(266));
  expect(maxDelta(ladder({ l, r: l.slice() }).all)).toBeLessThan(maxDelta(l) * 1.3);
});
test('rolls and loops cut from a loop or roll still waiting for its end, on fractional grids, never play a frame the tape has not written: no sample steps out of line', () => { // re-review, probes A and E
  // Grids whose rounded lengths do not divide evenly (round(P) = 2 round(P / 2) - 1, round(4P) = 16 round(P / 4) - 6, and others).
  const SR = 48000;
  for (const P of [24001.2, 24002.4, 23226.886, 24001.417, 22498.316, 28800.7]) {
    const g = { periodFrames: P, anchorFrame: 0, confident: true };
    const l = twoTones(30 * SR), r = l.slice(); const step = maxDelta(l);
    const cases: [string, (d: LoopDeck) => void, (d: LoopDeck) => void, number][] = [
      // A: a 1-beat roll 13 ms after a half-beat loop that waits for its end on an off-beat (probe A).
      ['a 1-beat roll after a half-beat loop', (d) => { for (let i = 0; i < 3; i++) d.halve(); d.loopToggle(); }, (d) => d.rollDown(1), 20.5 * P - 0.15 * P],
      // E: a 4-beat loop 13 ms after a quarter-beat roll that waits for its end (probe E).
      ['a 4-beat loop after a quarter-beat roll', (d) => d.rollDown(0.25), (d) => d.loopToggle(), 20.25 * P - 0.08 * P],
      ['a half-beat roll after a 2-beat loop', (d) => { d.halve(); d.loopToggle(); }, (d) => d.rollDown(0.5), 21 * P - 0.3 * P],
      ['a 1-beat roll after a quarter-beat roll', (d) => d.rollDown(0.25), (d) => d.rollDown(1), 20.25 * P - 0.1 * P],
      ['a 1-beat roll after a 1/8-beat loop', (d) => { for (let i = 0; i < 5; i++) d.halve(); d.loopToggle(); }, (d) => d.rollDown(1), 20.125 * P - 0.05 * P],
    ];
    for (const [name, first, second, at0] of cases) {
      const d = new LoopDeck({ sampleRate: SR }); d.setGrid(g);
      const p = Math.round(at0), p2 = p + 640;
      feed(d, l, r, 0, p); first(d); const lead = feed(d, l, r, p, p2); second(d);
      const out = feed(d, l, r, p2, p2 + 24000);
      const label = `${name} at ${P} frames a beat`;
      const all = new Float32Array(lead.l.length + out.l.length); all.set(lead.l); all.set(out.l, lead.l.length);
      expect(maxDelta(all), label).toBeLessThan(step * 1.3);
      expect(all.filter((v) => v === 0).length, label).toBe(0);
      expect(Math.abs(rmsDb(out.l, 4800) - rmsDb(l.subarray(p2 + 4800, p2 + 24000))), label).toBeLessThan(3);
    }
  }
});
test('while braking or stopped, the loop, roll and catch-up keys do nothing, and the brake still comes back on the beat', () => { // R-l18
  const d = deck('continue'); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); feed(d, l, r, at(20), at(20.5));
  d.loopToggle(); d.rollDown(1); d.catchUp(); expect(d.state()).toMatchObject({ mode: 'brake', rollBeats: null, exiting: false, behindMs: 0 });
  feed(d, l, r, at(20.5), at(22)); d.rollUp(1); d.loopToggle(); d.halve();
  expect(d.state()).toMatchObject({ mode: 'stopped', loopBeats: 2 });
  d.brakeToggle(); const out = feed(d, l, r, at(22), at(25));
  expect(out.l.subarray(480)).toEqual(l.subarray(at(22) + 480, at(25))); // 22 is a beat: back at once, after the fade-in
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0, exiting: false, loopBeats: 2 });
});

// Grids as the beat tracker reports them: a beat that is not a whole number of frames, from an anchor that need not be one either.
const FRACTIONAL = [
  { periodFrames: 23226.886125512272, anchorFrame: 37312, confident: true }, // 124 BPM as the tracker read it; its beat rounds up
  { periodFrames: 24001.417370385396, anchorFrame: 1234.5678, confident: true }, // 120 BPM read a little slow, from between two frames; its beat rounds down
];
/** [beat of the grid, input beat] of each click in `out` (which starts at `from`), and how far in frames the furthest lies from its beat. */
function gridBeats(out: { l: Float32Array }, from: number, g: { periodFrames: number; anchorFrame: number }) {
  const c = clicksIn(out, from).map(([pos, h]) => [(pos - g.anchorFrame) / g.periodFrames, Math.round((h - 0.2) * 1000)] as const);
  return { beats: c.map(([b, k]) => [Math.round(b), k]), worst: Math.max(0, ...c.map(([b]) => Math.abs(b - Math.round(b)) * g.periodFrames)) };
}
/** Two tones at 0.3 and 0.2: a steady level, and no whole number of cycles in any loop. */
const twoTones = (frames: number) => { const a = sine(437.3, 0.3, frames), b = sine(1234.5, 0.2, frames); for (let i = 0; i < frames; i++) a[i]! += b[i]!; return a; };
for (const g of FRACTIONAL) {
  const P = g.periodFrames, A = g.anchorFrame, name = `on a grid of ${P.toFixed(3)} frames from frame ${A}`;
  const beat = (b: number) => Math.round(A + b * P);
  const fdeck = (end: LoopEnd = 'rejoin') => { const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid(g); d.setLoopEnd(end); return d; };
  test(`${name}, a loop repeats the four beats that ended at the nearest beat and rejoins live at the end of its cycle`, () => { // C-1
    const d = fdeck(); const c = clickTrack({ frames: beat(36), periodFrames: P, anchorFrame: A });
    feed(d, c.l, c.r, 0, beat(20.1)); d.loopToggle();
    const out = feed(d, c.l, c.r, beat(20.1), beat(29.5));
    const got = gridBeats(out, beat(20.1), g);
    expect(got.beats).toEqual([[21, 17], [22, 18], [23, 19], [24, 16], [25, 17], [26, 18], [27, 19], [28, 16], [29, 17]]);
    expect(got.worst).toBeLessThan(3); // the loop is a whole number of frames, a fraction of a frame off four beats
    d.loopToggle(); expect(d.state()).toMatchObject({ mode: 'loop', exiting: true });
    const end = beat(20), len = Math.round(4 * P), cycleEnd = end + 3 * len; // the cycle under way at beat 29.5 ends near beat 32
    const rest = feed(d, c.l, c.r, beat(29.5), beat(35));
    expect(rest.l.subarray(cycleEnd - beat(29.5))).toEqual(c.l.subarray(cycleEnd, beat(35)));
    expect(gridBeats(rest, beat(29.5), g).beats).toEqual([[30, 18], [31, 19], [32, 32], [33, 33], [34, 34]]);
    expect(d.state()).toMatchObject({ mode: 'live', exiting: false, behindMs: 0 });
  });
  test(`${name}, a 1-beat roll repeats the beat that ended at the nearest beat, and its release rejoins live at the end of the roll cycle`, () => { // C-1
    const d = fdeck('continue'); const c = clickTrack({ frames: beat(30), periodFrames: P, anchorFrame: A });
    feed(d, c.l, c.r, 0, beat(20.3)); d.rollDown(1);
    const held = feed(d, c.l, c.r, beat(20.3), beat(23.6)); d.rollUp(1);
    const end = beat(20), len = Math.round(P);
    const clicks = clicksIn(held, beat(20.3));
    expect(clicks.map(([, h]) => Math.round((h - 0.2) * 1000))).toEqual([19, 19, 19]); // the beat before the nearest beat, again and again
    clicks.forEach(([pos], m) => expect(Math.abs(pos - (end + (m + 1) * len))).toBeLessThanOrEqual(1));
    const cycleEnd = end + 4 * len; // the roll cycle under way at the release
    const after = feed(d, c.l, c.r, beat(23.6), beat(27));
    expect(after.l.subarray(cycleEnd - beat(23.6))).toEqual(c.l.subarray(cycleEnd, beat(27)));
    expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
  });
  test(`${name}, continue carries on from the loop's end, a whole number of loops behind`, () => { // C-1
    const d = fdeck('continue'); const l = twoTones(beat(40)), r = l.slice();
    feed(d, l, r, 0, beat(20.1)); d.loopToggle(); feed(d, l, r, beat(20.1), beat(25)); d.loopToggle();
    const out = feed(d, l, r, beat(25), beat(34));
    const end = beat(20), len = Math.round(4 * P), cycleEnd = end + 2 * len; // the cycle under way at beat 25 ends near beat 28
    expect(d.state()).toMatchObject({ mode: 'delayed', exiting: false });
    expect(d.state().behindMs).toBeCloseTo((2 * len * 1000) / 48000, 6);
    expect(out.l.subarray(cycleEnd - beat(25))).toEqual(l.subarray(cycleEnd - 2 * len, beat(34) - 2 * len)); // the input from the loop's end on, two loops late
    expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
  });
  test(`${name}, halve and double keep the loop sounding without a jump, and loop off rejoins`, () => { // C-1
    const d = fdeck(); const l = twoTones(beat(48)), r = l.slice();
    feed(d, l, r, 0, beat(20.1)); d.loopToggle();
    const out = new Float32Array(beat(44) - beat(20.1)); let from = beat(20.1);
    const steps: [number, () => void][] = [[beat(21), () => d.halve()], [beat(23), () => d.double()], [beat(25.3), () => d.double()], [beat(33), () => d.loopToggle()]];
    for (const [to, act] of steps) { out.set(feed(d, l, r, from, to).l, from - beat(20.1)); act(); from = to; }
    out.set(feed(d, l, r, from, beat(44)).l, from - beat(20.1));
    expect(maxDelta(out)).toBeLessThan(maxDelta(l) * 1.3);
    expect(rmsDb(out.subarray(0, beat(33) - beat(20.1)))).toBeCloseTo(rmsDb(l.subarray(beat(20.1), beat(33))), 0);
    expect(d.state()).toMatchObject({ mode: 'live', loopBeats: 8 });
    expect(out.subarray(out.length - 4800)).toEqual(l.subarray(beat(44) - 4800, beat(44)));
  });
}
test('random fractional grids and press times: every loop and roll is as loud as what came in, and live again within a cycle and 10 ms of loop off', () => { // C-1
  let seed = 2026; const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const SR = 48000; const l = twoTones(42 * SR), r = l.slice(); const inDb = rmsDb(l);
  for (let k = 0; k < 40; k++) {
    const P = (60 * SR) / (70 + 110 * rand()), g = { periodFrames: P, anchorFrame: 4 * SR * rand(), confident: true };
    const roll = k % 4 === 3, beats = roll ? [1, 0.5, 0.25][k % 3]! : LOOP_BEATS[Math.floor(rand() * LOOP_BEATS.length)]!;
    const len = Math.round(P * beats), end: LoopEnd = rand() < 0.5 ? 'rejoin' : 'continue';
    const d = new LoopDeck({ sampleRate: SR }); d.setGrid(g); d.setLoopEnd(end);
    if (!roll) { while (d.state().loopBeats > beats) d.halve(); while (d.state().loopBeats < beats) d.double(); }
    const on = Math.round(SR * (8 + 4 * rand())), off = on + len + Math.round(2 * len * rand()) + 960;
    const label = `${roll ? 'roll' : 'loop'} of ${beats} beat at ${((60 * SR) / P).toFixed(3)} BPM from frame ${g.anchorFrame.toFixed(3)}, ${end}, on at ${on}, off at ${off}`;
    feed(d, l, r, 0, on); if (roll) d.rollDown(beats); else d.loopToggle();
    const looped = feed(d, l, r, on, off);
    expect(Math.abs(rmsDb(looped.l, 960) - inDb), label).toBeLessThan(3);
    if (roll) d.rollUp(beats); else d.loopToggle();
    let back = -1; // the end of the first block after which the deck no longer loops
    for (let t = off; t < off + len + 480 + 4 * 128 && back < 0; t += 128) { feed(d, l, r, t, t + 128); if (d.state().mode !== 'loop' && d.state().mode !== 'roll') back = t + 128; }
    expect(back, label).toBeGreaterThan(0);
    expect(back - off, label).toBeLessThanOrEqual(len + 480 + 128);
    const after = feed(d, l, r, back, back + 4800);
    expect(Math.abs(rmsDb(after.l) - inDb), label).toBeLessThan(3);
  }
});
