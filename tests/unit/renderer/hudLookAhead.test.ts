import { expect, test } from 'vitest';
import type { UiBridge } from '../../../src/preload/ui';
import { Hud } from '../../../src/renderer/hud/Hud';
import { ColumnStore } from '../../../src/renderer/hud/lookAheadStrip';
import type { AppState } from '../../../src/shared/state';
import { markup, tag, text } from './markup';

const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 };
const tape = (o = {}) => ({ loopBeats: 4, mode: 'delayed', rollBeats: null, exiting: false, behindMs: 4000, ...o });
const base = (view: 'large' | 'compact'): AppState => ({
  engine: null, mode: 'music' as const, keypad: { switchOn: true, numLockOff: true, armed: true, available: true }, hud: { view, opacity: 0.94 },
  source: { label: 'MUSIC' }, routing: { cable: 'off' as const, holding: false, apps: [], problem: null },
});
const state = (view: 'large' | 'compact', engineExtra: object): AppState => ({
  ...base(view),
  engine: {
    seq: 1, audioFlowing: true, input: { status: 'ok', fillMs: 80, underruns: 0 },
    music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] },
    ...engineExtra,
  },
} as never);
const hud = (s: AppState) => markup(Hud, { state: s, bridge: {} as UiBridge, fallbackView: 'large', columns: new ColumnStore() });

test('off: no strip, nothing moved', () => {
  const h = hud(state('large', {}));
  expect(tag(h, 'look-ahead-strip')).toBe('');
  expect(tag(h, 'hud-below')).toMatch(/top:0[;"]/);
});
test('on, large: the caption with the length in force and the time behind, everything below the header 72 px lower', () => {
  const h = hud(state('large', { lookAhead, tape: tape() }));
  expect(text(h, 'look-ahead-caption')).toBe('LOOK-AHEAD · 2 BARS');
  expect(text(h, 'look-ahead-behind')).toBe('−4.0 s');
  expect(tag(h, 'hud-below')).toContain('top:72px');
  expect(tag(h, 'look-ahead-canvas')).toContain('height="38"');
});
test('on, compact: a 30 px strip without a caption', () => {
  const h = hud(state('compact', { lookAhead, tape: tape() }));
  expect(tag(h, 'look-ahead-strip')).not.toBe('');
  expect(tag(h, 'look-ahead-caption')).toBe('');
  expect(tag(h, 'hud-below')).toContain('top:30px');
  expect(tag(h, 'look-ahead-canvas')).toContain('height="18"');
});
test('during a loop the strip is dimmed', () => {
  expect(tag(hud(state('large', { lookAhead, tape: tape({ mode: 'loop' }) })), 'look-ahead-strip')).toContain('data-dim="true"');
  expect(tag(hud(state('large', { lookAhead, tape: tape() })), 'look-ahead-strip')).toContain('data-dim="false"');
});
