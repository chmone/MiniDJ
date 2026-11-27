import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { UiBridge } from '../../preload/ui';
import type { AppState } from '../../shared/state';
import { forwardKeys } from '../shared/keys';
import { Hud } from './Hud';
import './hud.css';

declare global {
  interface Window {
    minidj: UiBridge;
  }
}

const bridge = window.minidj;
forwardKeys(window, bridge);

// A file or link dropped on the window must not open in it.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());

// Only the latest state is kept; each new one replaces it.
let latest: AppState | null = null;
const listeners = new Set<() => void>();
bridge.onState((s) => {
  latest = s;
  for (const l of listeners) l();
});
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// Before the first state arrives, the window's size says which view it is.
const fallbackView = window.innerWidth < 300 ? 'compact' : 'large';

function App() {
  const state = useSyncExternalStore(subscribe, () => latest);
  return <Hud state={state} bridge={bridge} fallbackView={fallbackView} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
