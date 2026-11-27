// Loaded only when MINIDJ_TEST=1: gives app tests a handle on the main process's objects.
import type { Bus } from './bus';

declare global {
  var __minidj: { bus: Bus } | undefined;
}

export function installTestBridge(bus: Bus): void {
  globalThis.__minidj = { bus };
}
