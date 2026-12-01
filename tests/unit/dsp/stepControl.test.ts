import { expect, test } from 'vitest';
import { Glide } from '../../../src/dsp/glide';
import { StepControl } from '../../../src/dsp/stepControl';
const SR = 48000;
const make = (detent?: number) => { const g = new Glide({ value: 0, min: -12, max: 12, sampleRate: SR, tapSeconds: 0.06 }); return { g, c: new StepControl(g, { step: 1.92, holdRatePerSecond: 2, detent }, 0.35) }; };
test('a tap moves exactly one step', () => { const { g, c } = make(); c.down(1); expect(g.target).toBeCloseTo(1.92, 9); c.advance(0.1 * SR); c.up(1); c.advance(SR); expect(g.value).toBeCloseTo(1.92, 6); });
test('quick taps accumulate from the target', () => { const { g, c } = make(); for (let i = 0; i < 3; i++) { c.down(1); c.advance(480); c.up(1); c.advance(480); } c.advance(SR); expect(g.value).toBeCloseTo(5.76, 6); });
test('holding past the delay turns slowly until release', () => {
  const { g, c } = make(); c.down(1); c.advance(0.35 * SR); const start = g.value; c.advance(3 * SR);
  expect(g.value - start).toBeCloseTo(6, 1); c.up(1); const stopped = g.value; c.advance(SR); expect(g.value).toBeCloseTo(stopped, 6);
});
test('the most recent direction wins and releasing the other key changes nothing', () => {
  const { g, c } = make(); c.down(1); c.advance(SR); expect(g.value).toBeCloseTo(3.22, 1);      // 1.92 step, then 0.65 s at 2 per second
  c.down(-1); c.up(1); c.advance(0.35 * SR + SR); expect(g.value).toBeCloseTo(-0.7, 1); c.up(-1); // back one step, then 1 s the other way
});
test('a press that reaches the detent ends on it, and the next press moves on', () => {
  const { g, c } = make(0); g.jump(-1.5); c.down(1); c.advance(0.35 * SR + 3 * SR); expect(g.value).toBe(0); c.up(1);   // the step crossed the centre: no hold follows
  g.jump(-3); c.down(1); c.advance(0.35 * SR + 3 * SR); expect(g.value).toBe(0); c.up(1);                               // the hold reached the centre and stopped
  c.down(1); c.up(1); c.advance(SR); expect(g.value).toBeCloseTo(1.92, 6);                                              // a fresh press leaves the centre
});
test('cancel stops a hold', () => { const { g, c } = make(); c.down(1); c.advance(SR); c.cancel(); const v = g.value; c.advance(SR); expect(g.value).toBeCloseTo(v, 6); });
test('a new hold rate applies to the next hold', () => { const { g, c } = make(); c.setHoldRatePerSecond(4); c.down(1); c.advance(0.35 * SR + 0.1 * SR); c.advance(SR); c.up(1); expect(g.value).toBeCloseTo(1.92 + 4 * 1.1, 1); });
test('a new step size applies from the next press', () => {
  const g = new Glide({ value: 0, min: -12, max: 12, sampleRate: 48000, tapSeconds: 0.01 }); const c = new StepControl(g, { step: 1, holdRatePerSecond: 0 }, 1);
  c.down(1); c.up(1); c.setStep(3); c.down(1); c.up(1); expect(g.target).toBe(4);
});
