import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppCommand } from '../../main/bus';
import type { UiBridge } from '../../preload/ui';
import type { Settings } from '../../shared/settings';
import type { SettingsInfo } from '../../shared/settingsInfo';
import type { SettingsPatch } from '../../shared/settingsPatch';
import type { AppState } from '../../shared/state';
import { SettingsPage } from './SettingsPage';
import '../hud/hud.css';
import './settings.css';

declare global {
  interface Window {
    minidj: UiBridge;
  }
}

// Unlike the HUD and the guide, this page passes no keys on to the music: a key typed here stays in the page.
const bridge = window.minidj;

// A file or link dropped on the window must not open in it.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());

// The latest settings, info and app state; each new one replaces the last.
interface Snapshot { settings: Settings | null; info: SettingsInfo | null; state: AppState | null }
let snapshot: Snapshot = { settings: null, info: null, state: null };
const listeners = new Set<() => void>();
const take = (part: Partial<Snapshot>) => {
  snapshot = { ...snapshot, ...part };
  for (const l of listeners) l();
};
const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
bridge.onSettings((s) => { if (isObject(s)) take({ settings: s }); });
bridge.onInfo((i) => { if (isObject(i)) take({ info: i }); });
bridge.onState((s) => { if (isObject(s)) take({ state: s }); });
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const patch = (p: SettingsPatch) => bridge.command({ cmd: 'patchSettings', patch: p });
const send = (c: AppCommand) => bridge.command(c);

function App() {
  const { settings, info, state } = useSyncExternalStore(subscribe, () => snapshot);
  // Nothing is drawn before the settings come: the page only ever shows what is stored.
  return settings ? <SettingsPage settings={settings} info={info} state={state} patch={patch} send={send} /> : null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
