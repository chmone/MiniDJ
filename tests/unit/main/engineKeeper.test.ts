import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ENGINE_FAILURES_STOPPED, ENGINE_GOOD_RUN_MS, EngineKeeper, type KeptEngine } from '../../../src/main/engineKeeper';

// The final review, I5: an engine window whose page process dies (or that is destroyed) is replaced
// after a growing delay, and after repeated failures the HUD says the audio engine stopped.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

interface Made { gone: (why: string) => void; disposed: boolean }

function rig() {
  const r = { made: [] as Made[], stopped: [] as boolean[], quitting: false, log: [] as string[] };
  const keeper = new EngineKeeper({
    make: (): KeptEngine => {
      const m: Made = { gone: () => {}, disposed: false };
      r.made.push(m);
      return { onGone: (cb) => { m.gone = cb; }, dispose: () => { m.disposed = true; } };
    },
    quitting: () => r.quitting,
    setStopped: (v) => r.stopped.push(v),
    log: (m) => r.log.push(m),
  });
  return { r, keeper };
}

/** Lets the window that is up now go, and returns how long it took until a new one was made (null: none within two minutes). */
async function goneAndReplaced(r: ReturnType<typeof rig>['r']): Promise<number | null> {
  const n = r.made.length;
  r.made.at(-1)!.gone('crashed');
  const t0 = performance.now();
  for (let i = 0; i < 1200 && r.made.length === n; i++) await vi.advanceTimersByTimeAsync(100);
  return r.made.length === n ? null : performance.now() - t0;
}

test('an engine window that goes is replaced after a wait that doubles, up to thirty seconds', async () => {
  const { r, keeper } = rig(); keeper.start();
  expect(r.made).toHaveLength(1);
  const waits: (number | null)[] = [];
  for (let i = 0; i < 7; i++) waits.push(await goneAndReplaced(r));
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  // Each window that went is closed before the next is made.
  expect(r.made.slice(0, -1).every((m) => m.disposed)).toBe(true); expect(r.made.at(-1)!.disposed).toBe(false);
  expect(r.log[0]).toMatch(/crashed/);
});

test('after three windows in a row went soon after they were made, the engine counts as stopped; audio flowing again clears it', async () => {
  const { r, keeper } = rig(); keeper.start();
  for (let i = 1; i < ENGINE_FAILURES_STOPPED; i++) await goneAndReplaced(r);
  expect(r.stopped).toEqual([]);
  await goneAndReplaced(r);
  expect(r.stopped).toEqual([true]);
  // It is still tried: a later window that passes audio clears it.
  await goneAndReplaced(r);
  keeper.flowing(); keeper.flowing();
  expect(r.stopped).toEqual([true, false]);
});

test('a window that ran for thirty seconds before it went starts the waits and the count over', async () => {
  const { r, keeper } = rig(); keeper.start();
  expect(await goneAndReplaced(r)).toBe(1000); expect(await goneAndReplaced(r)).toBe(2000);
  await vi.advanceTimersByTimeAsync(ENGINE_GOOD_RUN_MS);
  expect(await goneAndReplaced(r)).toBe(1000);
  expect(await goneAndReplaced(r)).toBe(2000);
  expect(r.stopped).toEqual([]);
});

test('at quit nothing is made again, whether the window goes then or the wait was already running', async () => {
  const a = rig(); a.keeper.start(); a.r.quitting = true;
  expect(await goneAndReplaced(a.r)).toBeNull(); expect(a.r.made).toHaveLength(1);
  const b = rig(); b.keeper.start(); b.r.made[0]!.gone('crashed'); b.r.quitting = true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(b.r.made).toHaveLength(1);
});

test('only the window that is up counts: a window already replaced that goes again changes nothing', async () => {
  const { r, keeper } = rig(); keeper.start();
  await goneAndReplaced(r);
  r.made[0]!.gone('closed');
  await vi.advanceTimersByTimeAsync(5000);
  expect(r.made).toHaveLength(2);
});
