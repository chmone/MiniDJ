import { expect, test } from 'vitest';
import { LIMITER_CEILING } from '../../../src/dsp/limiter';
import { EngineCore } from '../../../src/engine/core';
import type { FromCore } from '../../../src/engine/protocol';
import { DEFAULT_FEEL } from '../../../src/shared/actions';
import { createRing, RingReader, RingWriter, type RingHandles } from '../../../src/shared/ring';
import { sine } from '../../support/measure';

const SR = 48000;
/** An input ring fed with a tone of amplitude `amp`, phase-continuous. */
const feeder = (hz: number, amp: number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = sine(hz, amp, k, SR, (2 * Math.PI * hz * n) / SR); n += k; w.write(x, x, k); } }; };
const core = (input: ReturnType<typeof feeder>) => { const c = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); c.handle({ t: 'input', ring: input.ring, inputRate: SR }); return c; };
/** Runs `frames` frames in 128-frame blocks; returns both outputs and every message. */
function run(c: EngineCore, frames: number, feed?: (n: number) => void) {
  const l = new Float32Array(frames), r = new Float32Array(frames); const msgs: FromCore[] = [];
  for (let i = 0; i < frames; i += 128) { const k = Math.min(128, frames - i); feed?.(k); c.process(l.subarray(i, i + k), r.subarray(i, i + k)); msgs.push(...c.drain()); }
  return { l, r, msgs };
}
const lastState = (msgs: FromCore[]) => msgs.filter((m): m is Extract<FromCore, { t: 'state' }> => m.t === 'state').at(-1)!;
const readAll = (ring: RingHandles) => { const rd = new RingReader(ring); const n = rd.available(); const l = new Float32Array(n), r = new Float32Array(n); rd.read(l, r, n); return { l, r }; };
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('the tap holds exactly what goes to the speakers, after the limiter', () => {
  const f = feeder(1000, 2); const c = core(f); const tap = createRing(SR); c.handle({ t: 'tap', name: 'stream', ring: tap });
  const { l, r } = run(c, 47104, f.feed); const got = readAll(tap);
  expect(got.l.length).toBe(47104); expect(got.l).toEqual(l); expect(got.r).toEqual(r);
  expect(peak(got.l)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); expect(peak(got.l.subarray(24000))).toBeGreaterThan(0.85);
});
test('the sound is the same with or without a tap, and a detached tap writes no more', () => {
  const a = feeder(1000, 0.25), b = feeder(1000, 0.25); const plain = core(a), tapped = core(b);
  const tap = createRing(SR); tapped.handle({ t: 'tap', name: 'stream', ring: tap });
  const x = run(plain, 24576, a.feed), y = run(tapped, 24576, b.feed);
  expect(y.l).toEqual(x.l); expect(y.r).toEqual(x.r);
  tapped.handle({ t: 'tap', name: 'stream', ring: null }); readAll(tap);
  run(tapped, 4096, b.feed); expect(new RingReader(tap).available()).toBe(0);
});
test('a ring that is never read fills, then drops what does not fit and counts it; the sound does not change', () => {
  const a = feeder(1000, 0.25), b = feeder(1000, 0.25); const plain = core(a), tapped = core(b);
  tapped.handle({ t: 'tap', name: 'stream', ring: createRing(1024) });
  const x = run(plain, 24576, a.feed), y = run(tapped, 24576, b.feed);
  expect(y.l).toEqual(x.l); expect(lastState(y.msgs).tapDropped).toBe(24576 - 1024); expect(lastState(x.msgs).tapDropped).toBe(0);
});
test('a new ring starts the count again', () => {
  const f = feeder(1000, 0.25); const c = core(f);
  c.handle({ t: 'tap', name: 'stream', ring: createRing(1024) }); expect(lastState(run(c, 2048, f.feed).msgs).tapDropped).toBe(1024);
  const b = createRing(SR); c.handle({ t: 'tap', name: 'stream', ring: b }); expect(lastState(run(c, 1024, f.feed).msgs).tapDropped).toBe(0);
  expect(new RingReader(b).available()).toBe(1024);
});
test('a malformed tap message is ignored and the tap in place stays', () => {
  const f = feeder(1000, 0.25); const c = core(f); const tap = createRing(SR), other = createRing(SR);
  c.handle({ t: 'tap', name: 'stream', ring: tap });
  for (const m of [{ t: 'tap', name: 'record', ring: other }, { t: 'tap', name: 'stream', ring: {} }, { t: 'tap', name: 'stream' }, { t: 'tap' }]) expect(() => c.handle(m as never)).not.toThrow();
  run(c, 2048, f.feed); expect(new RingReader(tap).available()).toBe(2048); expect(new RingReader(other).available()).toBe(0);
});
