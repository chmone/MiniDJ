import { EventEmitter } from 'node:events';
import { expect, test } from 'vitest';
import { mayPreventClose, QuitState, type QuitSignal } from '../../../src/main/quitState';

test('a close may be turned into a hide only while nothing says the app or the session is ending', () => {
  expect(mayPreventClose([])).toBe(true);
  for (const s of ['before-quit', 'will-quit', 'session-end', 'query-session-end'] as QuitSignal[]) {
    expect(mayPreventClose([s])).toBe(false);
  }
  expect(mayPreventClose(['query-session-end', 'session-end'])).toBe(false);
});

test('the quit state remembers what it has seen, for every window that asks', () => {
  const q = new QuitState();
  expect(q.quitting).toBe(false); expect(q.mayPreventClose()).toBe(true);
  q.note('will-quit');
  expect(q.quitting).toBe(true); expect(q.mayPreventClose()).toBe(false); expect(q.seen).toEqual(['will-quit']);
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
