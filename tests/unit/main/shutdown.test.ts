import { afterEach, expect, test, vi } from 'vitest';
import { ShutdownSteps } from '../../../src/main/shutdown';

afterEach(() => vi.useRealTimers());

test('steps run in the order they were added, each after the one before finished', async () => {
  const log: string[] = [];
  const s = new ShutdownSteps(() => {});
  s.add('first', async () => { log.push('first start'); await new Promise((r) => setTimeout(r, 10)); log.push('first end'); });
  s.add('second', () => { log.push('second'); });
  await s.run();
  expect(log).toEqual(['first start', 'first end', 'second']);
});

test('a step that throws is logged and the others still run', async () => {
  const logged: string[] = [];
  const log: string[] = [];
  const s = new ShutdownSteps((m) => logged.push(m));
  s.add('bad', () => { throw new Error('boom'); });
  s.add('bad async', async () => { throw new Error('later'); });
  s.add('good', () => { log.push('good'); });
  await s.run();
  expect(log).toEqual(['good']);
  expect(logged.length).toBe(2);
  expect(logged[0]).toContain('bad');
  expect(logged[0]).toContain('boom');
});

test('a step that never finishes cannot hold the list past its time limit', async () => {
  vi.useFakeTimers();
  const logged: string[] = [];
  const log: string[] = [];
  const s = new ShutdownSteps((m) => logged.push(m), 3000);
  s.add('stuck', () => new Promise<void>(() => {}));
  s.add('after', () => { log.push('after'); });
  let done = false;
  void s.run().then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(2999);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toBe(true);
  expect(log).toEqual([]);
  expect(logged.some((m) => m.includes('3000'))).toBe(true);
});

test('running twice runs the steps once', async () => {
  let n = 0;
  const s = new ShutdownSteps(() => {});
  s.add('count', () => { n++; });
  await Promise.all([s.run(), s.run()]);
  expect(n).toBe(1);
});
