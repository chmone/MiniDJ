import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { attachSleep } from '../../../src/main/sleep';
test('sleep lets go, and the wake comes only after the let-go has finished', async () => {
  const power = new EventEmitter(); const order: string[] = []; let finish!: () => void;
  const routing = { suspend: vi.fn(() => { order.push('suspend'); return new Promise<void>((r) => { finish = () => { order.push('suspended'); r(); }; }); }), resume: vi.fn(async () => { order.push('resume'); }) };
  const events: string[] = []; attachSleep(power, routing, (e) => events.push(e));
  power.emit('suspend'); power.emit('resume');
  await new Promise((r) => setTimeout(r, 10)); expect(order).toEqual(['suspend']);
  finish(); await vi.waitFor(() => expect(order).toEqual(['suspend', 'suspended', 'resume']));
  expect(events).toEqual(['Windows is going to sleep', 'Windows has woken up']);
});
test('a wake with no sleep before it still asks routing to resume, and a failing routing does not throw', async () => {
  const power = new EventEmitter(); const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const routing = { suspend: vi.fn(async () => { throw new Error('helper gone'); }), resume: vi.fn(async () => {}) };
  attachSleep(power, routing);
  power.emit('resume'); await vi.waitFor(() => expect(routing.resume).toHaveBeenCalledTimes(1));
  power.emit('suspend'); power.emit('suspend'); power.emit('resume');
  await vi.waitFor(() => expect(routing.resume).toHaveBeenCalledTimes(2)); expect(routing.suspend).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalled(); warn.mockRestore();
});

// Beyond the brief: routing hears the events in the order they came, each once the one before has settled.
test('a sleep that comes while a wake still waits for the let-go is not undone by that wake', async () => {
  const power = new EventEmitter(); const order: string[] = []; let finish!: () => void;
  const routing = {
    suspend: vi.fn(() => { order.push('suspend'); return order.length === 1 ? new Promise<void>((r) => { finish = r; }) : Promise.resolve(); }),
    resume: vi.fn(async () => { order.push('resume'); }),
  };
  attachSleep(power, routing);
  power.emit('suspend'); power.emit('resume'); power.emit('suspend');
  await new Promise((r) => setTimeout(r, 10)); expect(order).toEqual(['suspend']);
  finish(); await vi.waitFor(() => expect(order).toEqual(['suspend', 'resume', 'suspend']));
});
