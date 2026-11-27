// Preload for the hidden engine window: the bridge between the main process and the engine host.
import { contextBridge, ipcRenderer } from 'electron';
import type { ProbeResult } from '../dsp/probe';
import { DEFAULT_FEEL, type ActionEvent, type Feel } from '../shared/actions';
import type { EngineState } from '../shared/state';
import { ENGINE_CONFIG_ARG, type EngineConfig } from '../engine/protocol';

export type EngineCommand =
  | { cmd: 'feel'; feel: Feel }
  | { cmd: 'inputMatch'; match: string }
  | { cmd: 'releaseAll' }
  | { cmd: 'probe'; id: number; freqs: number[]; frames: number }
  | { cmd: 'resume' }
  | { cmd: 'test:dropInput' }
  | { cmd: 'test:restoreInput' };

export interface EngineBridge {
  onAction(cb: (ev: ActionEvent) => void): void;
  onCommand(cb: (c: EngineCommand) => void): void;
  sendState(s: EngineState): void;
  sendProbe(r: ProbeResult): void;
}

export type ExposedEngineBridge = EngineBridge & { config: EngineConfig };

function readConfig(): EngineConfig {
  const arg = process.argv.find((a) => a.startsWith(ENGINE_CONFIG_ARG));
  const fallback: EngineConfig = { inputMatch: '', feel: DEFAULT_FEEL };
  if (!arg) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(arg.slice(ENGINE_CONFIG_ARG.length)) as Partial<EngineConfig>) };
  } catch {
    return fallback;
  }
}

const bridge: ExposedEngineBridge = {
  config: readConfig(),
  onAction: (cb) => void ipcRenderer.on('engine:action', (_e, ev: ActionEvent) => cb(ev)),
  onCommand: (cb) => void ipcRenderer.on('engine:command', (_e, c: EngineCommand) => cb(c)),
  sendState: (s) => ipcRenderer.send('engine:state', s),
  sendProbe: (r) => ipcRenderer.send('engine:probe', r),
};

contextBridge.exposeInMainWorld('minidjEngine', bridge);
