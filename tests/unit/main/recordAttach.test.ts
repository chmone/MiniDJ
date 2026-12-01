import * as fs from 'node:fs'; import { existsSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Bus } from '../../../src/main/bus';
import { attachRecording, recordingStoppedMessage } from '../../../src/main/record/attach';
import { Recorder } from '../../../src/main/record/recorder';
import { WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import { SettingsStore } from '../../../src/main/settingsStore';

function rig(writeFs?: WavFs) {
  const bus = new Bus(new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-ra-')))); const music = mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const shown: unknown[] = []; const opened: string[] = []; const log: string[] = [];
  const recorder = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), ...(writeFs ? { open: (base: string) => WavWriter.create(base, { fs: writeFs }) } : {}) });
  attachRecording(bus, recorder, { showMessage: async (o) => void shown.push(o), openFolder: async (d) => void opened.push(d), log: (l) => log.push(l) });
  return { bus, recorder, engine, shown, opened, log };
}

test('the bus carries a recording state from the start, and the commands start, stop and toggle the recorder', async () => {
  const r = rig(); expect(r.bus.appState.record).toEqual({ on: false, seconds: 0, file: null, reason: null });
  r.bus.command({ cmd: 'startRecording' }); await vi.waitFor(() => expect(r.bus.appState.record!.on).toBe(true)); expect(r.engine).toEqual([1]);
  r.bus.emit('record', 1, new Uint8Array(48000 * 4)); expect(r.bus.appState.record!.seconds).toBe(1);
  r.bus.command({ cmd: 'toggleRecording' }); await vi.waitFor(() => expect(r.bus.appState.record!.on).toBe(false));
  r.bus.command({ cmd: 'toggleRecording' }); await vi.waitFor(() => expect(r.bus.appState.record!.on).toBe(true));
  r.bus.command({ cmd: 'stopRecording' }); await vi.waitFor(() => expect(r.engine).toEqual([1, null, 2, null]));
});
test("a new engine page's first report is told to record again while recording, and at no other time", async () => { // the whole-step review, M-1
  const r = rig(); const report = (seq: number) => r.bus.emit('engine', { seq }, false);
  report(1); expect(r.engine).toEqual([]);
  r.bus.command({ cmd: 'startRecording' }); await vi.waitFor(() => expect(r.engine).toEqual([1]));
  report(2); report(3); expect(r.engine).toEqual([1]);
  report(1); expect(r.engine).toEqual([1, 1]); // a page that was still starting did not hear the first
  r.bus.emit('engine', null, false); expect(r.engine).toEqual([1, 1]);
  r.bus.command({ cmd: 'stopRecording' }); await vi.waitFor(() => expect(r.engine).toEqual([1, 1, null])); report(1); expect(r.engine).toEqual([1, 1, null]);
});
test('Open the recordings folder makes it first, then asks for it to be opened', async () => {
  const r = rig(); r.bus.command({ cmd: 'showRecordings' });
  await vi.waitFor(() => expect(r.opened).toEqual([r.recorder.folder])); expect(existsSync(r.recorder.folder)).toBe(true);
});
test('a recording that fails says so once, in a message box naming the reason and the file', async () => { // Review Focus 1
  let n = 0;
  const full = { ...fs, write: (fd: number, b: Uint8Array, off: number, len: number, pos: number, cb: (e: NodeJS.ErrnoException | null, v?: number) => void) => {
    if (++n === 3) queueMicrotask(() => cb(Object.assign(new Error('x'), { code: 'ENOSPC' }))); else fs.write(fd, b, off, len, pos, cb);
  } } as unknown as WavFs;
  const r = rig(full);
  r.bus.command({ cmd: 'startRecording' }); await vi.waitFor(() => expect(r.recorder.state.on).toBe(true)); const file = r.recorder.state.file!;
  for (let i = 0; i < 3; i++) r.bus.emit('record', 1, new Uint8Array(19200));
  await vi.waitFor(() => expect(r.shown).toEqual([recordingStoppedMessage({ reason: 'The disk is full.', file })]));
  expect(recordingStoppedMessage({ reason: 'The disk is full.', file: 'MiniDJ 2026-12-01 21-05-09.wav' })).toEqual({ type: 'warning', buttons: ['OK'], message: 'Recording stopped.', detail: 'The disk is full. The recording up to then is in MiniDJ 2026-12-01 21-05-09.wav.' });
  expect(r.bus.appState.record).toMatchObject({ on: false, reason: 'The disk is full.' });
});
