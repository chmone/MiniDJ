// The beat tracker's survey (I-2 of the loops step's review): every drum style at tempi from 90 to 174 BPM,
// from starts between 0 and 0.4 s, read whenever the tracker is confident. One test file per style, so
// that the five run side by side.
import { expect, test } from 'vitest';
import { OnsetDetector } from '../../src/dsp/beat/onset';
import { BeatTracker } from '../../src/dsp/beat/tracker';
import { bpmOf, type BeatGrid } from '../../src/dsp/beatGrid';
import { drumPattern, type DrumStyle } from './rhythm';

export const SURVEY_BPMS = [90, 100, 110, 120, 128, 140, 150, 160, 172, 174] as const;
export const SURVEY_STARTS = [0, 0.1, 0.2, 0.3, 0.4] as const;
const SR = 48000;
const SECONDS = 12;

/** What a grid says of music at `bpm`: its tempo, half or double it (loops and effects stay on the bar), or something else. */
export function reading(g: BeatGrid, bpm: number): 'tempo' | 'octave' | 'wrong' {
  const got = bpmOf(g, SR);
  if (Math.abs(got - bpm) < 1) return 'tempo';
  if (Math.abs(got - bpm / 2) < 1 || Math.abs(got - 2 * bpm) < 1) return 'octave';
  return 'wrong';
}

/**
 * The survey's test for one style: 12 s of each tempo from each start, through the onset detector into the
 * tracker in 128-frame blocks. Whenever the tracker is confident, from its first estimate to the last, it
 * reads the tempo or exactly half or double it, within 1 BPM, and never a rival such as 2/3 or 4/5 of it:
 * no tempo is acceptable, a wrong one is not. At 12 s it is confident in at least `minConfident` of the 50.
 */
export function surveyStyle(style: DrumStyle, minConfident: number): void {
  test(`${style}, ${SURVEY_BPMS[0]} to ${SURVEY_BPMS.at(-1)} BPM from ${SURVEY_STARTS.length} starts: a confident tempo is the tempo, or half or double it, at every estimate up to ${SECONDS} s; confident at ${SECONDS} s in at least ${minConfident} of ${SURVEY_BPMS.length * SURVEY_STARTS.length}`, () => {
    const wrong: string[] = [];
    let confident = 0;
    for (const bpm of SURVEY_BPMS) {
      for (const start of SURVEY_STARTS) {
        const p = drumPattern({ bpm, seconds: SECONDS, style, startSeconds: start });
        const det = new OnsetDetector(SR), t = new BeatTracker({ sampleRate: SR });
        let seen: BeatGrid | null = null;
        for (let i = 0; i < p.l.length; i += 128) {
          det.process(p.l.subarray(i, i + 128), p.r.subarray(i, i + 128), Math.min(128, p.l.length - i), (hop, s) => {
            t.push(hop, s);
            const g = t.grid();
            if (g === seen || g === null) return; // a new grid comes with each estimate
            seen = g;
            if (g.confident && reading(g, bpm) === 'wrong') wrong.push(`${bpm} BPM from ${start} s, at ${((hop * 256) / SR).toFixed(2)} s: ${bpmOf(g, SR).toFixed(1)} BPM`);
          });
        }
        if (t.grid()?.confident) confident++;
      }
    }
    expect(wrong).toEqual([]);
    expect(confident).toBeGreaterThanOrEqual(minConfident);
  });
}
