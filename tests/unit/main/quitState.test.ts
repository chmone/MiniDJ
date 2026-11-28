import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mayPreventClose, QUERY_SESSION_END_WINDOW_MS, QuitState, type QuitSignal } from '../../../src/main/quitState';

// Fake timers fake the system time and `performance.now()`, the clock the quit state reads unless it is
// given another. Advancing them moves both; `vi.setSystemTime` moves the system time alone.
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('a close may be turned into a hide only while nothing says the app or the session is ending', () => {
  expect(mayPreventClose([], 0)).toBe(true);
  for (const signal of ['before-quit', 'will-quit', 'session-end', 'query-session-end'] as QuitSignal[]) {
    expect(mayPreventClose([{ signal, at: 0 }], 0)).toBe(false);
  }
  // Only a shutdown request wears off; the others are for good.
  expect(mayPreventClose([{ signal: 'query-session-end', at: 0 }], QUERY_SESSION_END_WINDOW_MS + 1)).toBe(true);
  expect(mayPreventClose([{ signal: 'session-end', at: 0 }], 1e9)).toBe(false);
  expect(mayPreventClose([{ signal: 'query-session-end', at: 0 }, { signal: 'session-end', at: 5 }], 1e9)).toBe(false);
});

test('the shutdown request window is ten seconds', () => { expect(QUERY_SESSION_END_WINDOW_MS).toBe(10000); });

test('the quit state remembers what it has seen, for every window that asks', () => {
  const q = new QuitState();
  expect(q.quitting).toBe(false); expect(q.mayPreventClose()).toBe(true);
  q.note('will-quit');
  expect(q.quitting).toBe(true); expect(q.mayPreventClose()).toBe(false); expect(q.seen).toEqual(['will-quit']);
  vi.advanceTimersByTime(60000); expect(q.quitting).toBe(true);
});

test('a shutdown request allows closes for ten seconds, then the app goes back to normal', () => {
  const q = new QuitState();
  q.note('query-session-end'); expect(q.mayPreventClose()).toBe(false);
  vi.advanceTimersByTime(9900); expect(q.mayPreventClose()).toBe(false);
  vi.advanceTimersByTime(200); expect(q.mayPreventClose()).toBe(true); expect(q.quitting).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test('session-end inside the window makes it permanent', () => {
  const q = new QuitState();
  q.note('query-session-end'); vi.advanceTimersByTime(5000); q.note('session-end');
  vi.advanceTimersByTime(60000); expect(q.mayPreventClose()).toBe(false);
});

test('a second shutdown request restarts the window', () => {
  const q = new QuitState();
  q.note('query-session-end'); vi.advanceTimersByTime(8000); q.note('query-session-end');
  vi.advanceTimersByTime(9900); expect(q.mayPreventClose()).toBe(false);
  vi.advanceTimersByTime(200); expect(q.mayPreventClose()).toBe(true);
});

/**
 * A quit state timed by a clock that only the test moves, whatever fake timers fake. The clock starts
 * far from zero and from the system time, so a reading taken from any other clock would show.
 */
function handTimed(): { q: QuitState; tick: (ms: number) => void } {
  let now = 600000;
  return { q: new QuitState(() => now), tick: (ms) => { now += ms; } };
}

test('exactly ten seconds after a shutdown request is still inside the window', () => {
  expect(mayPreventClose([{ signal: 'query-session-end', at: 0 }], QUERY_SESSION_END_WINDOW_MS)).toBe(false);
  const { q, tick } = handTimed();
  q.note('query-session-end'); tick(10000); expect(q.mayPreventClose()).toBe(false); expect(q.quitting).toBe(true);
  tick(1); expect(q.mayPreventClose()).toBe(true); expect(q.quitting).toBe(false);
});

test('a final signal after a shutdown request has worn off still makes quitting permanent', () => {
  expect(mayPreventClose([{ signal: 'query-session-end', at: 0 }, { signal: 'session-end', at: 60000 }], 60000)).toBe(false);
  for (const signal of ['session-end', 'before-quit', 'will-quit'] as const) {
    const { q, tick } = handTimed();
    q.note('query-session-end'); tick(10001); expect(q.quitting).toBe(false);
    q.note(signal); expect(q.quitting).toBe(true); expect(q.mayPreventClose()).toBe(false);
    tick(60000); expect(q.quitting).toBe(true); expect(q.mayPreventClose()).toBe(false);
  }
});

test('a jump ahead of the system time does not end the shutdown window early', () => {
  const { q, tick } = handTimed();
  q.note('query-session-end'); vi.setSystemTime(Date.now() + 3600000); tick(1000);
  expect(q.mayPreventClose()).toBe(false);
  tick(9001); expect(q.mayPreventClose()).toBe(true);
});

test('a jump back of the system time does not hold the shutdown window open', () => {
  const { q, tick } = handTimed();
  q.note('query-session-end'); vi.setSystemTime(Date.now() - 3600000); tick(9999);
  expect(q.mayPreventClose()).toBe(false);
  tick(2); expect(q.mayPreventClose()).toBe(true);
});

test('left to its own clock, the quit state does not follow the system time either', () => {
  const q = new QuitState();
  q.note('query-session-end'); vi.setSystemTime(Date.now() + 3600000);
  expect(q.mayPreventClose()).toBe(false);
});

test('a watched window\'s session-end and query-session-end mark the app as quitting, without being prevented', () => {
  for (const event of ['session-end', 'query-session-end'] as const) {
    const q = new QuitState(); const win = new EventEmitter();
    q.watchWindow(win);
    let prevented = false;
    win.emit(event, { preventDefault: () => { prevented = true; } });
    expect(q.quitting).toBe(true); expect(prevented).toBe(false);
  }
});

test('the app\'s before-quit and will-quit mark it as quitting', () => {
  for (const event of ['before-quit', 'will-quit'] as const) {
    const q = new QuitState(); const app = new EventEmitter();
    q.watchApp(app);
    app.emit(event, { preventDefault: () => {} });
    expect(q.quitting).toBe(true); expect(q.seen).toEqual([event]);
  }
});

// The final review, I5: a dead engine window is replaced, except when the app or the session is ending.
test('only a signal that cannot be withdrawn means the app is ending: a shutdown request alone does not', () => {
  const q = new QuitState(() => 0);
  expect(q.ending).toBe(false);
  q.note('query-session-end'); expect(q.ending).toBe(false); expect(q.quitting).toBe(true);
  for (const signal of ['before-quit', 'will-quit', 'session-end'] as const) {
    const r = new QuitState(() => 0); r.note(signal); expect(r.ending).toBe(true);
  }
});
