import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Bus } from '../../../src/main/bus';
import { attachRecording, recordingStoppedMessage } from '../../../src/main/record/attach';
import { Recorder } from '../../../src/main/record/recorder';
import { SettingsStore } from '../../../src/main/settingsStore';

function rig(open?: (p: string) => { frames: number; append(b: Uint8Array): void; close(): void; endNow(): void }) {
  const bus = new Bus(new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-ra-')))); const music = mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const shown: unknown[] = []; const opened: string[] = []; const log: string[] = [];
  const recorder = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), ...(open ? { open } : {}) });
  attachRecording(bus, recorder, { showMessage: async (o) => void shown.push(o), openFolder: async (d) => void opened.push(d), mkdir: (d) => mkdirSync(d, { recursive: true }), log: (l) => log.push(l) });
  return { bus, recorder, engine, shown, opened, log };
}

test('the bus carries a recording state from the start, and the commands start, stop and toggle the recorder', () => {
  const r = rig(); expect(r.bus.appState.record).toEqual({ on: false, seconds: 0, file: null, reason: null });
  r.bus.command({ cmd: 'startRecording' }); expect(r.bus.appState.record!.on).toBe(true); expect(r.engine).toEqual([1]);
  r.bus.emit('record', 1, new Uint8Array(48000 * 4)); expect(r.bus.appState.record!.seconds).toBe(1);
  r.bus.command({ cmd: 'toggleRecording' }); expect(r.bus.appState.record!.on).toBe(false); r.bus.command({ cmd: 'toggleRecording' }); expect(r.bus.appState.record!.on).toBe(true);
  r.bus.command({ cmd: 'stopRecording' }); expect(r.engine).toEqual([1, null, 2, null]);
});
test("a new engine page's first report is told to record again while recording, and at no other time", () => { // the whole-step review, M-1
  const r = rig(); const report = (seq: number) => r.bus.emit('engine', { seq }, false);
  report(1); expect(r.engine).toEqual([]);
  r.bus.command({ cmd: 'startRecording' }); expect(r.engine).toEqual([1]);
  report(2); report(3); expect(r.engine).toEqual([1]);
  report(1); expect(r.engine).toEqual([1, 1]); // a page that was still starting did not hear the first
  r.bus.emit('engine', null, false); expect(r.engine).toEqual([1, 1]);
  r.bus.command({ cmd: 'stopRecording' }); report(1); expect(r.engine).toEqual([1, 1, null]);
});
test('Open the recordings folder makes it first, then asks for it to be opened', async () => {
  const r = rig(); r.bus.command({ cmd: 'showRecordings' }); await new Promise((res) => setTimeout(res, 0));
  expect(r.opened).toEqual([r.recorder.folder]); expect(existsSync(r.recorder.folder)).toBe(true);
});
test('a recording that fails says so once, in a message box naming the reason and the file', () => { // Review Focus 1
  let n = 0; const r = rig(() => ({ frames: 0, append: () => { if (++n === 2) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); }, close: () => {}, endNow: () => {} }));
  r.bus.command({ cmd: 'startRecording' }); const file = r.recorder.state.file!;
  for (let i = 0; i < 3; i++) r.bus.emit('record', 1, new Uint8Array(19200));
  expect(r.shown).toEqual([recordingStoppedMessage({ reason: 'The disk is full.', file })]);
  expect(recordingStoppedMessage({ reason: 'The disk is full.', file: 'MiniDJ 2026-12-01 21-05-09.wav' })).toEqual({ type: 'warning', buttons: ['OK'], message: 'Recording stopped.', detail: 'The disk is full. The recording up to then is in MiniDJ 2026-12-01 21-05-09.wav.' });
  expect(r.bus.appState.record).toMatchObject({ on: false, reason: 'The disk is full.' });
});
