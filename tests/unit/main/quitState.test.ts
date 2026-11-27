import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mayPreventClose, QUERY_SESSION_END_WINDOW_MS, QuitState, type QuitSignal } from '../../../src/main/quitState';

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
