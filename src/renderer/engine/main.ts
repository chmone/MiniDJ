import { startEngine } from '../../engine/host';
import type { ExposedEngineBridge } from '../../preload/engine';

declare global {
  interface Window {
    __engineReady?: boolean;
    minidjEngine: ExposedEngineBridge;
  }
}

const bridge = window.minidjEngine;
startEngine(bridge, bridge.config).then(
  () => { window.__engineReady = true; },
  (e: unknown) => console.error('engine: could not start', e),
);
