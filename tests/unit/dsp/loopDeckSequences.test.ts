import { expect, test } from 'vitest';
import { LoopDeck } from '../../../src/dsp/loopDeck';
import { maxDelta, sine } from '../../support/measure';

const SR = 48000;
/** Two tones that repeat with no loop: any step between what plays before and after a change is heard. */
const twoTones = (frames: number) => { const a = sine(437.3, 0.3, frames), b = sine(1234.5, 0.2, frames); for (let i = 0; i < frames; i++) a[i]! += b[i]!; return a; };

// Re-review, New Breakage 2 and 4: every way of cutting a loop or roll from another (from the tape, through a
// loop's cycle, from what a roll was cut from, while the one playing still waits for its end), on the tempi
// the tracker reports, in quick succession, with loops sometimes held until the tape has dropped them.
test('random presses of every key on fractional grids never play a zero, a NaN or a step out of line, outside the brake', () => {
  let seed = 7; const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const l = twoTones(170 * SR), r = l.slice(), step = maxDelta(l);
  const ol = new Float32Array(128), or = new Float32Array(128);
  const problems: string[] = [];
  for (let run = 0; run < 100 && problems.length === 0; run++) {
    const P = (60 * SR) / (70 + 110 * rand());
    const d = new LoopDeck({ sampleRate: SR }); d.setGrid({ periodFrames: P, anchorFrame: 3 * SR * rand(), confident: true }); d.setLoopEnd(rand() < 0.5 ? 'rejoin' : 'continue');
    const held: number[] = [];
    const end = Math.round((run % 10 === 0 ? 160 : 40) * SR); // every tenth run holds on long enough for a loop to leave the 90 s tape
    let next = 8 * SR, prev = 0, fresh = true;
    for (let t = 0; t < end && problems.length === 0; t += 128) {
      if (t >= next) {
        const x = rand();
        if (x < 0.2) d.loopToggle();
        else if (x < 0.45) { const b = [1, 0.5, 0.25][Math.floor(rand() * 3)]!; if (!held.includes(b)) { d.rollDown(b); held.push(b); } }
        else if (x < 0.65) { if (held.length) d.rollUp(held.splice(Math.floor(rand() * held.length), 1)[0]!); }
        else if (x < 0.72) d.halve();
        else if (x < 0.79) d.double();
        else if (x < 0.83) d.catchUp();
        else if (x < 0.86) d.brakeToggle();
        else if (x < 0.88) { d.releaseAll(); held.length = 0; }
        // A third of the presses come 5 to 35 ms after the one before; now and then one waits a long while.
        next = t + (rand() < 0.35 ? Math.round(SR * (0.005 + 0.03 * rand())) : Math.round(SR * (0.02 + 0.68 * rand() ** 2))) + (rand() < 0.03 ? Math.round(100 * SR * rand()) : 0);
      }
      const n = Math.min(128, end - t);
      ol.set(l.subarray(t, t + n)); or.set(r.subarray(t, t + n));
      const before = d.state().mode;
      d.process(ol.subarray(0, n), or.subarray(0, n), n);
      const after = d.state().mode;
      if (t < 8 * SR) continue; // live until the first press (the tones start at nought)
      // The brake slows the music to silence and fades it in again; anything else must stay on the music's steps.
      if (before === 'brake' || before === 'stopped' || after === 'brake' || after === 'stopped') { fresh = true; continue; }
      for (let i = 0; i < n; i++) {
        const v = ol[i]!;
        const bad = Number.isNaN(v) || v === 0 ? `${v}` : !fresh && Math.abs(v - prev) > step * 1.3 ? `a step ${(Math.abs(v - prev) / step).toFixed(2)} times the music's` : '';
        if (bad) problems.push(`${bad} at run ${run} (${((60 * SR) / P).toFixed(2)} BPM), ${((t + i) / SR).toFixed(4)} s, ${after}`);
        prev = v; fresh = false;
      }
    }
  }
  expect(problems).toEqual([]);
}, 60000);
