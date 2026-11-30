// Windows going to sleep and waking up, as Electron's powerMonitor tells it, passed on to routing.
import type { RoutingManager } from './routing';

/** What `attachSleep` listens to: Electron's `powerMonitor`, or a stand-in. */
export interface PowerEvents { on(event: 'suspend' | 'resume', listener: () => void): unknown }

/** What `attachSleep` needs of the routing manager. */
export type SleepRouting = Pick<RoutingManager, 'suspend' | 'resume'>;

/**
 * Lets go of the cable when Windows goes to sleep, and takes hold again on wake. On 'suspend' it tells
 * `events` `Windows is going to sleep` and calls `routing.suspend()`; on 'resume' it tells `Windows has
 * woken up` and calls `routing.resume()`. Each call is made once the one before it has settled, in
 * the order the events came: a wake waits for the let-go before it (one the sleep cut short
 * included), and a sleep that comes while a wake still waits is not undone by it. Never throws: a
 * call that fails is logged with console.warn.
 */
export function attachSleep(power: PowerEvents, routing: SleepRouting, events?: (text: string) => void): void {
  let last: Promise<void> = Promise.resolve();
  const pass = (text: string, call: () => Promise<void>) => {
    try {
      events?.(text);
    } catch {
      // Telling must never stop routing.
    }
    last = last.then(call).catch((e: unknown) => console.warn(`Routing: could not act on "${text}":`, e));
  };
  power.on('suspend', () => pass('Windows is going to sleep', () => routing.suspend()));
  power.on('resume', () => pass('Windows has woken up', () => routing.resume()));
}
