import { expect, test } from 'vitest';
import { DEFAULT_TAPE, parseEngineConfig } from '../../../src/engine/protocol';
import { DEFAULT_FEEL, DEFAULT_STEPS } from '../../../src/shared/actions';

const defaults = { inputMatch: '', feel: DEFAULT_FEEL, music: null, tape: { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 2 }, steps: DEFAULT_STEPS, output: null, record: null, testMode: false, stream: null };

test('a well-formed configuration is kept', () => {
  const c = {
    inputMatch: 'Fake', feel: { tapSeconds: 0.1, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 8 }, music: null, tape: { loopEnd: 'continue', holdLatch: true, lookAheadBars: 2 },
    steps: { ...DEFAULT_STEPS, eqDb: 3 }, output: 'Speakers', record: 2, testMode: true, stream: { kbps: 192 },
  };
  expect(parseEngineConfig(JSON.stringify(c))).toEqual(c);
});

test('missing or unreadable configuration gives the defaults', () => {
  expect(parseEngineConfig(undefined)).toEqual(defaults);
  expect(parseEngineConfig('{nope')).toEqual(defaults);
  expect(parseEngineConfig('null')).toEqual(defaults);
  expect(parseEngineConfig('[1]')).toEqual(defaults);
});

test('each wrong field falls back on its own', () => {
  expect(parseEngineConfig(JSON.stringify({ inputMatch: 7, feel: { tapSeconds: 0.2, holdDelaySeconds: 'x' }, testMode: 'yes' }))).toEqual({
    inputMatch: '',
    feel: { ...DEFAULT_FEEL, tapSeconds: 0.2 },
    music: null,
    tape: { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 2 },
    steps: DEFAULT_STEPS,
    output: null,
    record: null,
    testMode: false,
    stream: null,
  });
  expect(parseEngineConfig(JSON.stringify({ inputMatch: 'Cable', feel: 3 }))).toEqual({ ...defaults, inputMatch: 'Cable' });
  expect(parseEngineConfig(JSON.stringify({ feel: { tapSeconds: -1, holdDelaySeconds: null, holdSecondsCentreToEnd: 1e400 } })).feel).toEqual(DEFAULT_FEEL);
});

test('the music settings a new engine starts with are read field by field', () => {
  const music = { gainDb: -4, eqLowDb: 3.84, eqMidDb: -1.92, eqHighDb: 12, filterPos: -3, filterOn: false, muted: true, clutched: true, fadedOut: true };
  expect(parseEngineConfig(JSON.stringify({ music })).music).toEqual(music);
  expect(parseEngineConfig(JSON.stringify({ music: { gainDb: 40, eqLowDb: -99, eqMidDb: 'x', eqHighDb: null, filterPos: Number.NaN, filterOn: 'yes', muted: 1 } })).music)
    .toEqual({ gainDb: 12, eqLowDb: -12, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, muted: false, clutched: false, fadedOut: false });
  expect(parseEngineConfig(JSON.stringify({ music: 'loud' })).music).toBeNull();
  expect(parseEngineConfig(JSON.stringify({})).music).toBeNull();
  expect(parseEngineConfig(undefined).music).toBeNull();
});
test('the loop end and the latch a new engine starts with are read field by field', () => {
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'continue', holdLatch: true, lookAheadBars: 2 } })).tape).toEqual({ loopEnd: 'continue', holdLatch: true, lookAheadBars: 2 });
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'sometimes', holdLatch: 'yes' } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 2 });
  expect(parseEngineConfig(JSON.stringify({ tape: { holdLatch: true, lookAheadBars: 2 } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: true, lookAheadBars: 2 });
  expect(parseEngineConfig(JSON.stringify({ tape: 'loud' })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 2 });
});
test('the step sizes, the output device and the recording session a new engine starts with are read field by field', () => {
  expect(parseEngineConfig(JSON.stringify({ steps: { eqDb: 3 }, output: 'Headphones (USB)', record: 4 }))).toMatchObject({ steps: { ...DEFAULT_STEPS, eqDb: 3 }, output: 'Headphones (USB)', record: 4 });
  for (const bad of [{ output: '', record: 0 }, { output: 7, record: 1.5 }, { record: -2 }, {}]) expect(parseEngineConfig(JSON.stringify(bad)), JSON.stringify(bad)).toMatchObject({ steps: DEFAULT_STEPS, output: null, record: null });
});

test('the stream a new engine starts with is a known quality or none', () => {
  expect(parseEngineConfig(JSON.stringify({ stream: { kbps: 320 } })).stream).toEqual({ kbps: 320 });
  for (const stream of [{ kbps: 510 }, { kbps: '256' }, 'x', null, []]) expect(parseEngineConfig(JSON.stringify({ stream })).stream).toBeNull();
  expect(parseEngineConfig(undefined).stream).toBeNull();
});
test('the tape settings carry the look-ahead length: 1, 2 or 4 kept, anything else 2', () => {
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 });
  expect(parseEngineConfig(JSON.stringify({ tape: { lookAheadBars: 3 } })).tape.lookAheadBars).toBe(2);
  expect(parseEngineConfig(undefined).tape.lookAheadBars).toBe(2); expect(DEFAULT_TAPE.lookAheadBars).toBe(2);
});
