import { mkdir as makeDir } from 'node:fs/promises';
import type { EngineState } from '../../shared/state';
import type { Bus } from '../bus';
import type { RecordFailure, Recorder } from './recorder';

export function recordingStoppedMessage(f: RecordFailure) {
  return { type: 'warning' as const, buttons: ['OK'], message: 'Recording stopped.', detail: `${f.reason} The recording up to then is in ${f.file}.` };
}

export interface RecordingDeps {
  showMessage(o: ReturnType<typeof recordingStoppedMessage>): Promise<void>;
  openFolder(dir: string): Promise<void>;
  /** Makes the recordings folder; asynchronous by default, so a slow disk never holds up the main process. */
  mkdir?: (dir: string) => Promise<void> | void;
  log(line: string): void;
}

const codeOf = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c !== '' ? c : 'error';
};

/** Connects the recorder to the bus: its state, its commands and its chunks, and its one message. */
export function attachRecording(bus: Bus, recorder: Recorder, deps: RecordingDeps): void {
  bus.setRecord(recorder.state);
  recorder.on('state', () => bus.setRecord(recorder.state));
  const mkdir = deps.mkdir ?? (async (d: string) => { await makeDir(d, { recursive: true }); });
  bus.on('command', (c: { cmd: string }) => {
    switch (c.cmd) {
      case 'startRecording': void recorder.start(); break;
      case 'stopRecording': void recorder.stop(); break;
      case 'toggleRecording': void recorder.toggle(); break;
      case 'showRecordings': {
        const failed = (e: unknown) => deps.log(`Recording: the recordings folder could not be opened (${codeOf(e)})`);
        void Promise.resolve().then(() => mkdir(recorder.folder)).then(() => deps.openFolder(recorder.folder)).catch(failed);
        break;
      }
    }
  });
  bus.on('record', (id: number, bytes: Uint8Array) => recorder.chunk(id, bytes));
  // Each new engine page's first report (seq 1): one still starting when recording began did not hear it, so it is told again.
  bus.on('engine', (s: EngineState | null) => { if (s?.seq === 1) recorder.engineStarted(); });
  recorder.on('failed', (f: RecordFailure) => {
    deps.showMessage(recordingStoppedMessage(f)).catch((e: unknown) => deps.log(`Recording: the message could not be shown (${codeOf(e)})`));
  });
}
