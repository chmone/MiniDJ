// Preload for the hidden engine window: the bridge between the main process and the engine host.
import { contextBridge, ipcRenderer } from 'electron';
import type { ProbeResult } from '../dsp/probe';
import type { LoopEnd } from '../dsp/loopDeck';
import type { ActionEvent, Feel, Steps } from '../shared/actions';
import type { ColumnBatch, LookAheadBars } from '../shared/lookAhead';
import type { EngineState } from '../shared/state';
import type { StreamKbps } from '../shared/stream';
import type { StreamSegment } from '../stream/segment';
import type { EngineDevices } from '../engine/devices';
import { ENGINE_CONFIG_ARG, parseEngineConfig, type EngineConfig } from '../engine/protocol';

export type EngineCommand =
  | { cmd: 'feel'; feel: Feel }
  | { cmd: 'inputMatch'; match: string }
  | { cmd: 'releaseAll' }
  | { cmd: 'probe'; id: number; freqs: number[]; frames: number }
  | { cmd: 'resume' }
  | { cmd: 'test:dropInput' }
  | { cmd: 'test:restoreInput' }
  // Test mode only: as if the audio device in use reported an error.
  | { cmd: 'test:outputError' }
  // What a loop's end does and whether hold effects latch, when they change.
  | { cmd: 'tape'; loopEnd: LoopEnd; holdLatch: boolean; lookAheadBars: LookAheadBars }
  // Look-ahead on or off.
  | { cmd: 'lookAhead'; on: boolean }
  // Streaming: encode the program bus at this quality, or stop (null).
  | { cmd: 'stream'; kbps: StreamKbps | null }
  // How far a tap and a big move go, when they change.
  | { cmd: 'steps'; steps: Steps }
  // The name of the output device to play on; null: the Windows default.
  | { cmd: 'output'; label: string | null }
  // Record into session `id`; null stops recording.
  | { cmd: 'record'; id: number | null };

export interface EngineBridge {
  onAction(cb: (ev: ActionEvent) => void): void;
  onCommand(cb: (c: EngineCommand) => void): void;
  sendState(s: EngineState): void;
  sendProbe(r: ProbeResult): void;
  /** Look-ahead: the band columns made since the last send. */
  sendColumns(b: ColumnBatch): void;
  /** Streaming: one finished MP3 segment for the main process. */
  sendSegment(s: StreamSegment): void;
  /** A chunk of recorded sound (16-bit stereo PCM) for recording session `id`. */
  sendRecord(id: number, bytes: Uint8Array): void;
  /** The devices the engine sees, by name, and whether the chosen output is missing. */
  sendDevices(d: EngineDevices): void;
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
  sendColumns: (b) => ipcRenderer.send('engine:columns', b),
  sendSegment: (s) => ipcRenderer.send('engine:segment', s),
  sendRecord: (id, bytes) => ipcRenderer.send('engine:record', id, bytes),
  sendDevices: (d) => ipcRenderer.send('engine:devices', d),
};

contextBridge.exposeInMainWorld('minidjEngine', bridge);
