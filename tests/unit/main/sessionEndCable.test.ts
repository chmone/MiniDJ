import { expect, test } from 'vitest';
import { SAME_REQUEST_MS, SessionEndCable } from '../../../src/main/sessionEndCable';

function clocked(): { s: SessionEndCable; at: (ms: number) => void } {
  let now = 0;
  return { s: new SessionEndCable(() => now), at: (ms) => { now = ms; } };
}

test('the cable is switched off at the shutdown request, once for all the windows that hear it', () => {
  const { s, at } = clocked();
  at(1000);
  expect(s.atRequest()).toBe(true);
  // The other windows hear the same request a moment later.
  at(1010); expect(s.atRequest()).toBe(false);
  at(1000 + SAME_REQUEST_MS - 1); expect(s.atRequest()).toBe(false);
});

test('a later shutdown request, after one that was cancelled, switches the cable off again', () => {
  const { s, at } = clocked();
  at(0); expect(s.atRequest()).toBe(true);
  // Cancelled; routing takes the cable back. Then the user shuts down again.
  at(40000); expect(s.atRequest()).toBe(true);
  at(40020); expect(s.atRequest()).toBe(false);
});

test('the end of the session tries once more, for the first window only, even after a request', () => {
  const { s, at } = clocked();
  at(0); expect(s.atRequest()).toBe(true);
  at(800); expect(s.atEnd()).toBe(true);
  expect(s.atEnd()).toBe(false);
});

test('the end of the session acts with no request before it', () => {
  const { s } = clocked();
  expect(s.atEnd()).toBe(true);
  expect(s.atEnd()).toBe(false);
});

test('same-request window is five seconds', () => { expect(SAME_REQUEST_MS).toBe(5000); });
