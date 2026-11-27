import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Bus, ENGINE_STALE_MS } from '../../../src/main/bus';
import type { EngineState } from '../../../src/shared/state';

/** Just enough of a WebContents for the bus: its ipc emitter, its own events and send. */
function fakeEngine() {
  const ipc = new EventEmitter();
  const wc = Object.assign(new EventEmitter(), { ipc, sent: [] as [string, unknown][], destroyed: false });
  const api = Object.assign(wc, {
    isDestroyed: () => wc.destroyed,
    send: (channel: string, payload: unknown) => void wc.sent.push([channel, payload]),
  });
  return {
    wc: api as unknown as WebContents,
    state: (s: EngineState) => ipc.emit('engine:state', {}, s),
    emit: (event: string) => wc.emit(event),
    destroy: () => { wc.destroyed = true; wc.emit('destroyed'); },
  };
}

const state = (seq: number): EngineState => ({
  seq,
  audioFlowing: true,
  input: { status: 'ok', label: 'Cable', fillMs: 80, underruns: 0 },
  music: { gainDb: 0, muted: false, clutched: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] },
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('the stale limit is three seconds', () => expect(ENGINE_STALE_MS).toBe(3000));

test('an engine that stops reporting is no longer flowing, and a new state restores it', () => {
  const bus = new Bus();
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  const events: (EngineState | null)[] = [];
  bus.on('engine', (s: EngineState | null) => events.push(s));
  expect(bus.engineState).toBeNull();
  e.state(state(1));
  expect(bus.engineState!.audioFlowing).toBe(true);
  expect(events).toHaveLength(1);
  vi.advanceTimersByTime(2900);
  expect(bus.engineState!.audioFlowing).toBe(true);
  vi.advanceTimersByTime(200);
  expect(bus.engineState!.audioFlowing).toBe(false);
  expect(bus.engineState!.seq).toBe(1);
  expect(events).toHaveLength(2);
  expect(events[1]!.audioFlowing).toBe(false);
  vi.advanceTimersByTime(10000);
  expect(events).toHaveLength(2);
  e.state(state(2));
  expect(bus.engineState!.audioFlowing).toBe(true);
  expect(events).toHaveLength(3);
});

test('an unresponsive engine window counts as stale at once', () => {
  const bus = new Bus();
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  const events: (EngineState | null)[] = [];
  e.state(state(1));
  bus.on('engine', (s: EngineState | null) => events.push(s));
  e.emit('unresponsive');
  expect(bus.engineState!.audioFlowing).toBe(false);
  expect(events).toHaveLength(1);
  vi.advanceTimersByTime(5000);
  expect(events).toHaveLength(1);
  e.state(state(2));
  expect(bus.engineState!.audioFlowing).toBe(true);
});

test('the watchdog stops with the engine window', () => {
  const bus = new Bus();
  const e = fakeEngine();
  bus.attachEngine(e.wc);
  e.state(state(1));
  e.destroy();
  expect(bus.engineState).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});
