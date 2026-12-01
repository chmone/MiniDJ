import { expect, test } from 'vitest';
import { EngineCore } from '../../../src/engine/core';
import { DEFAULT_FEEL, type MusicActionId } from '../../../src/shared/actions';
import type { MusicState } from '../../../src/shared/state';

// Two keypad keys held at once (K5): each control has its own hold, so two controls held together both
// turn at the hold rate. With the default feel a press steps an EQ band 1.92 dB at once, and from 0.25 s
// after the press a held key turns it 6 dB a second (12 dB, centre to end, in 2 s). So a key held for
// 1.25 s leaves its band 1.92 + 6 = 7.92 dB from where it started.
const SR = 48000;
const ONE_STEP_AND_ONE_SECOND = 7.92;
/** A state is sent every 1024 frames (about 0.13 dB of a hold), and the hold starts within a block of 128 frames. */
const NEAR = 0.3;

const act = (core: EngineCore, id: MusicActionId, phase: 'down' | 'up') => core.handle({ t: 'action', ev: { id, phase } });

/** Runs the core for `seconds`, in blocks of 128 frames, and returns the music as its last state reported it. */
function run(core: EngineCore, seconds: number): MusicState {
  const l = new Float32Array(128), r = new Float32Array(128);
  let music: MusicState | null = null;
  for (let i = 0; i < Math.round(seconds * SR); i += 128) {
    core.process(l, r);
    for (const m of core.drain()) if (m.t === 'state') music = m.music;
  }
  if (music === null) throw new Error(`no state in ${seconds} s`);
  return music;
}

function expectNear(v: number, want: number): void {
  expect(v).toBeGreaterThan(want - NEAR);
  expect(v).toBeLessThan(want + NEAR);
}

test('treble up and bass down held together for one second both turn at the hold rate, and both stop when let go', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL });
  act(core, 'high_up', 'down'); act(core, 'low_down', 'down');
  run(core, 0.25 + 1);
  act(core, 'high_up', 'up'); act(core, 'low_down', 'up');
  const m = run(core, 0.5);
  expectNear(m.eqHighDb, ONE_STEP_AND_ONE_SECOND); expectNear(m.eqLowDb, -ONE_STEP_AND_ONE_SECOND);
  const later = run(core, 1);
  expect(later.eqHighDb).toBeCloseTo(m.eqHighDb, 3); expect(later.eqLowDb).toBeCloseTo(m.eqLowDb, 3);
});

test('bass down pressed half a second into a treble hold turns on its own clock and leaves the treble turning', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL });
  act(core, 'high_up', 'down'); run(core, 0.5);
  act(core, 'low_down', 'down'); run(core, 0.75);
  act(core, 'high_up', 'up'); run(core, 0.5); // the treble was held 1.25 s
  act(core, 'low_down', 'up'); // and the bass 1.25 s, from half a second later
  const m = run(core, 0.5);
  expectNear(m.eqHighDb, ONE_STEP_AND_ONE_SECOND); expectNear(m.eqLowDb, -ONE_STEP_AND_ONE_SECOND);
});

test('a tap of bass up while treble up is held is one step, and the treble keeps turning', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL });
  act(core, 'high_up', 'down'); run(core, 0.5);
  act(core, 'low_up', 'down'); run(core, 0.01); act(core, 'low_up', 'up'); run(core, 0.74);
  act(core, 'high_up', 'up');
  const m = run(core, 0.5);
  expect(m.eqLowDb).toBeCloseTo(1.92, 3); expectNear(m.eqHighDb, ONE_STEP_AND_ONE_SECOND);
});
