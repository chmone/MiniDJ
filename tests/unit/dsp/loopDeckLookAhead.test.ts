import { expect, test } from 'vitest';
import { LoopDeck, type LoopEnd } from '../../../src/dsp/loopDeck';
import { maxDelta, sine } from '../../support/measure';
import { clickTrack } from '../../support/rhythm';

const B = 24000; // a beat at 120 BPM
const grid = { periodFrames: B, anchorFrame: 0, confident: true };
/** Runs `process` in 128-frame blocks over input [from, to) and returns the output, indexed from `from`. */
function feed(d: LoopDeck, l: Float32Array, r: Float32Array, from: number, to: number) {
  const ol = l.slice(from, to), or = r.slice(from, to);
  for (let i = 0; i < ol.length; i += 128) { const n = Math.min(128, ol.length - i); d.process(ol.subarray(i, i + n), or.subarray(i, i + n), n); }
  return { l: ol, r: or };
}
/** A click track plus a 220 Hz tone at 0.05 on both channels: a click track alone is quieter than a gap. */
function music(frames: number) {
  const c = clickTrack({ frames, periodFrames: B }); const t = sine(220, 0.05, frames);
  for (let i = 0; i < frames; i++) { c.l[i]! += t[i]!; c.r[i]! += t[i]!; }
  return c;
}

const deck = (end: LoopEnd = 'rejoin') => { const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid(grid); d.setLoopEnd(end); return d; };
const at = (beats: number) => Math.round(beats * B);
/** Plays the music from beat `from` to beat `to`. */
const play = (d: LoopDeck, m: { l: Float32Array; r: Float32Array }, from: number, to: number) => feed(d, m.l, m.r, at(from), at(to));
const peak = (x: Float32Array) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const L = at(8); // two bars at 120 BPM

test('switching on falls back by exactly the look-ahead length on the next beat', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2);
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: L });
  const out = play(d, m, 20.3, 30);
  expect(out.l.subarray(0, at(21) - at(20.3))).toEqual(m.l.subarray(at(20.3), at(21)));
  expect(out.l.subarray(at(21) + 480 - at(20.3))).toEqual(m.l.subarray(at(13) + 480, at(22)));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(d.lookAhead()).toEqual({ bars: 2, frames: L, heardFrame: at(22), heardMoves: true });
});
test('the fall-back is crossfaded: no step and no quiet millisecond', () => {
  const d = deck(), l = sine(437.3, 0.5, at(30)), r = l.slice(); feed(d, l, r, 0, at(20.3)); d.setLookAhead(2);
  const out = feed(d, l, r, at(20.3), at(30)); expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
  const from = at(21) - at(20.3) - 480; for (let i = from; i < from + 1920; i += 48) expect(peak(out.l.subarray(i, i + 48))).toBeGreaterThan(0.2);
});
test('waits until the tape holds the whole length', () => { // Review Focus 1
  const d = deck(), m = music(at(20)); play(d, m, 0, 2.5); d.setLookAhead(2); const out = play(d, m, 2.5, 14);
  expect(out.l.subarray(0, at(8) - at(2.5))).toEqual(m.l.subarray(at(2.5), at(8)));
  expect(out.l.subarray(at(8) + 480 - at(2.5))).toEqual(m.l.subarray(480, at(6)));
});
test('no quiet-stretch catch-up while on; switching off moves nothing and brings it back', () => {
  const d = deck(), m = music(at(60)); for (const [a, b] of [[34, 36], [50, 52]]) { m.l.fill(0, at(a!), at(b!)); m.r.fill(0, at(a!), at(b!)); }
  play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 44); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  d.setLookAhead(null); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 }); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  play(d, m, 44, 54); expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('loop and roll exits and the brake return to the look-ahead point', () => {
  for (const exit of ['loop', 'roll', 'brake'] as const) {
    const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1);
    if (exit === 'loop') { d.loopToggle(); play(d, m, 24.1, 25.5); d.loopToggle(); }
    if (exit === 'roll') { d.rollDown(1); play(d, m, 24.1, 25.5); d.rollUp(1); }
    if (exit === 'brake') { d.brakeToggle(); play(d, m, 24.1, 25.5); d.brakeToggle(); }
    const out = play(d, m, 25.5, 36);
    expect(d.state(), exit).toMatchObject({ mode: 'delayed', behindMs: 4000 });
    expect(out.l.subarray(out.l.length - at(4))).toEqual(m.l.subarray(at(24), at(28)));
  }
});
test('switched on during a loop from live, the exit goes to the look-ahead point', () => {
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.1); d.loopToggle(); play(d, m, 20.1, 21); d.setLookAhead(2); d.loopToggle(); play(d, m, 21, 32);
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
});
test('the catch-up key switches look-ahead off and goes live in 0.08 s', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24);
  d.catchUp(); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 });
  const out = play(d, m, 24, 28); expect(out.l.subarray(3840)).toEqual(m.l.subarray(at(24) + 3840, at(28)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('the catch-up key cancels a waiting fall-back, and during a loop sends its exit live', () => { // Review Focus 2
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); d.catchUp();
  expect(play(d, m, 20.3, 26).l).toEqual(m.l.subarray(at(20.3), at(26))); expect(d.lookAhead().bars).toBe(0);
  const e = deck(); play(e, m, 0, 20.3); e.setLookAhead(2); play(e, m, 20.3, 24.1); e.loopToggle(); play(e, m, 24.1, 25); e.catchUp(); e.loopToggle(); play(e, m, 25, 32);
  expect(e.state()).toMatchObject({ mode: 'live', behindMs: 0 }); expect(e.lookAhead().bars).toBe(0);
});
test('already at least the length behind: nothing repeats', () => {
  const d = deck('continue'), m = music(at(48)); play(d, m, 0, 20.1); d.loopToggle(); play(d, m, 20.1, 25); d.loopToggle(); play(d, m, 25, 30);
  d.setLookAhead(2); const out = play(d, m, 30, 40);
  expect(out.l).toEqual(m.l.subarray(at(22), at(32))); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: L });
});
test('without a tempo the fall-back is the fallback beats, at once', () => {
  const d = new LoopDeck({ sampleRate: 48000 }), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2);
  const out = play(d, m, 20.3, 30);
  expect(out.l.subarray(480)).toEqual(m.l.subarray(at(20.3) + 480 - 192000, at(30) - 192000));
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: 192000 });
  for (const [bars, frames] of [[1, 96000], [4, 384000]] as const) { const e = new LoopDeck({ sampleRate: 48000 }); play(e, m, 0, 20.3); e.setLookAhead(bars); expect(e.lookAhead().frames).toBe(frames); }
});
test('the length stays as it was at switch-on when the tempo changes', () => { // Review Focus 3
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24);
  d.setGrid({ periodFrames: 20000, anchorFrame: 0, confident: true }); expect(d.lookAhead().frames).toBe(L);
  d.loopToggle(); play(d, m, 24, 26); d.loopToggle(); play(d, m, 26, 36);
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
});
test('the heard position: the return point, moving with live on rejoin, held at the loop end when it carries on', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1); d.loopToggle(); play(d, m, 24.1, 26);
  expect(d.lookAhead()).toMatchObject({ heardFrame: at(26) - L, heardMoves: true });
  const e = deck('continue'); play(e, m, 0, 20.3); e.setLookAhead(2); play(e, m, 20.3, 24.1); e.loopToggle(); play(e, m, 24.1, 26);
  expect(e.lookAhead()).toMatchObject({ heardFrame: at(16), heardMoves: false });
  const b = deck(); play(b, m, 0, 20.3); b.setLookAhead(2); play(b, m, 20.3, 24.1); b.brakeToggle(); play(b, m, 24.1, 26);
  expect(b.lookAhead()).toMatchObject({ heardFrame: at(26) - L, heardMoves: true });
});
test('a new length while on waits for the next switch-on; toggle switches', () => {
  const d = deck(); d.setLookAhead(2); d.setLookAhead(4); expect(d.lookAhead().bars).toBe(2);
  d.toggleLookAhead(4); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 });
  d.toggleLookAhead(4); expect(d.lookAhead()).toMatchObject({ bars: 4, frames: at(16) });
});
test('after a tempo change, the brake comes back on a beat of what is heard', () => { // whole-step review, finding 1
  const P = 22500; // 128 BPM
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  for (const anchor of [0, 7000]) {
    const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1);
    d.setGrid({ periodFrames: P, anchorFrame: anchor, confident: true }); expect(d.lookAhead().frames).toBe(L);
    d.brakeToggle(); play(d, m, 24.1, 25.5); expect(d.state().mode).toBe('stopped'); d.brakeToggle();
    // One frame at a time until the deck is back on the tape: the frame just processed is where it came back.
    let t = at(25.5);
    while (d.state().mode === 'stopped' && t < at(28)) { feed(d, m.l, m.r, t, t + 1); t++; }
    expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
    const heardAtReturn = t - 1 - L;
    const off = mod(heardAtReturn - anchor, P);
    expect(Math.min(off, P - off), `anchor ${anchor}`).toBeLessThanOrEqual(1);
  }
});
test('the catch-up key while the brake waits to come back sends it live, on a beat of live', () => {
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1);
  d.brakeToggle(); play(d, m, 24.1, 25.5); d.brakeToggle(); d.catchUp();
  let t = at(25.5);
  while (d.state().mode === 'stopped' && t < at(28)) { feed(d, m.l, m.r, t, t + 1); t++; }
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
  expect(t - 1).toBe(at(26));
});
test('heardOffset: the tape delay, a rejoin loop\'s return point, how far behind a carry-on loop plays, and the brake\'s return point', () => {
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); expect(d.heardOffset()).toBe(0);
  d.setLookAhead(2); play(d, m, 20.3, 24.1); expect(d.heardOffset()).toBe(L);
  d.loopToggle(); play(d, m, 24.1, 26.05); // a 4-beat rejoin loop: it counts from the look-ahead point it will return to
  expect(d.heardOffset()).toBe(L);
  const c = deck('continue'); play(c, m, 0, 20.3); c.setLookAhead(2); play(c, m, 20.3, 24.1);
  c.loopToggle(); play(c, m, 24.1, 26.05); // a 4-beat loop that carries on: its stretch ends at beat 16 and plays from beat 12
  expect(at(26.05) - c.heardOffset()).toBe(at(14.05));
  const b = deck(); play(b, m, 0, 20.3); b.setLookAhead(2); play(b, m, 20.3, 24.1); b.brakeToggle(); play(b, m, 24.1, 25.5); expect(b.heardOffset()).toBe(L);
});
test('a gate switched on during a ⅛-beat loop or roll counts from live, where it will return, with look-ahead off', () => { // re-review, new finding 2
  const m = music(at(40));
  for (const press of [20.1, 20.23, 20.37, 20.52, 20.68, 20.81]) {
    const d = deck(); play(d, m, 0, press);
    for (let i = 0; i < 5; i++) d.halve();
    expect(d.state().loopBeats).toBe(0.125);
    d.loopToggle(); play(d, m, press, press + 0.3); expect(d.state().mode, `loop at ${press}`).toBe('loop');
    expect(d.heardOffset(), `loop at ${press}`).toBe(0);
    const r = deck(); play(r, m, 0, press); r.rollDown(0.125); play(r, m, press, press + 0.3); expect(r.state().mode, `roll at ${press}`).toBe('roll');
    expect(r.heardOffset(), `roll at ${press}`).toBe(0);
  }
});
test('switched on while the brake waits to come back, it comes back to the look-ahead point on a heard beat, with no live beat first', () => { // re-review, new finding 3
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.brakeToggle(); play(d, m, 20.3, 21.5); expect(d.state().mode).toBe('stopped');
  d.brakeToggle(); d.setLookAhead(2);
  let t = at(21.5);
  while (d.state().mode === 'stopped' && t < at(24)) { feed(d, m.l, m.r, t, t + 1); t++; }
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(t - 1).toBe(at(22));
  const out = feed(d, m.l, m.r, t, at(30));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(out.l.subarray(out.l.length - at(4))).toEqual(m.l.subarray(at(18), at(22)));
});
// Review of pull request #4: a carry-on loop held until it is more than MAX_BEHIND_SECONDS (60 s) behind cannot carry
// on (it returns to the look-ahead point), so the strip must stop holding still at the loop's end.
test('a carry-on loop holds the strip still only while it could still carry on: not past 60 s behind', () => {
  const d = deck('continue'), m = music(at(170)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1); d.loopToggle();
  play(d, m, 24.1, 130);
  expect(d.lookAhead()).toMatchObject({ heardMoves: false });
  play(d, m, 130, 160);
  expect(d.state().mode).toBe('loop');
  expect(d.lookAhead()).toMatchObject({ heardMoves: true, heardFrame: at(160) - L });
});
