// Preload for the hidden engine window: the bridge between the main process and the engine host.
import { contextBridge, ipcRenderer } from 'electron';
import type { ProbeResult } from '../dsp/probe';
import type { LoopEnd } from '../dsp/loopDeck';
import type { ActionEvent, Feel } from '../shared/actions';
import type { EngineState } from '../shared/state';
import type { StreamKbps } from '../shared/stream';
import type { StreamSegment } from '../stream/segment';
import { ENGINE_CONFIG_ARG, parseEngineConfig, type EngineConfig } from '../engine/protocol';

export type EngineCommand =
  | { cmd: 'feel'; feel: Feel }
  | { cmd: 'inputMatch'; match: string }
  | { cmd: 'releaseAll' }
  | { cmd: 'probe'; id: number; freqs: number[]; frames: number }
  | { cmd: 'resume' }
  | { cmd: 'test:dropInput' }
  | { cmd: 'test:restoreInput' }
  // What a loop's end does and whether hold effects latch, when they change.
  | { cmd: 'tape'; loopEnd: LoopEnd; holdLatch: boolean }
  // Streaming: encode the program bus at this quality, or stop (null).
  | { cmd: 'stream'; kbps: StreamKbps | null };

export interface EngineBridge {
  onAction(cb: (ev: ActionEvent) => void): void;
  onCommand(cb: (c: EngineCommand) => void): void;
  sendState(s: EngineState): void;
  sendProbe(r: ProbeResult): void;
  /** Streaming: one finished MP3 segment for the main process. */
  sendSegment(s: StreamSegment): void;
}

export type ExposedEngineBridge = EngineBridge & { config: EngineConfig };

function readConfig(): EngineConfig {
  const arg = process.argv.find((a) => a.startsWith(ENGINE_CONFIG_ARG));
  return parseEngineConfig(arg?.slice(ENGINE_CONFIG_ARG.length));
}

const bridge: ExposedEngineBridge = {
  config: readConfig(),
  onAction: (cb) => void ipcRenderer.on('engine:action', (_e, ev: ActionEvent) => cb(ev)),
  onCommand: (cb) => void ipcRenderer.on('engine:command', (_e, c: EngineCommand) => cb(c)),
  sendState: (s) => ipcRenderer.send('engine:state', s),
  sendProbe: (r) => ipcRenderer.send('engine:probe', r),
  sendSegment: (s) => ipcRenderer.send('engine:segment', s),
};

contextBridge.exposeInMainWorld('minidjEngine', bridge);
