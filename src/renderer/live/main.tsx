// The Go Live panel's page. It talks to the main process only through the UI preload, as the HUD does. It does
// not forward keypad keys: it holds a text field (the DJ name).
import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { UiBridge } from '../../preload/ui';
import type { AppState } from '../../shared/state';
import { Panel } from './Panel';
import '../hud/hud.css';
import './live.css';

declare global {
  interface Window {
    minidj: UiBridge;
  }
}

const bridge = window.minidj;

// A file or link dropped on the window must not open in it.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());
// Escape closes the panel; closing it does nothing to the stream.
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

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

function App() {
  const state = useSyncExternalStore(subscribe, () => latest);
  return <Panel state={state} bridge={bridge} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
