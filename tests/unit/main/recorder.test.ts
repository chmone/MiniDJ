import * as fs from 'node:fs'; import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { DISK_FULL, inWords, NO_FOLDER, NOT_WRITTEN, Recorder, recordingName, type RecordWriter } from '../../../src/main/record/recorder';
import { WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import type { RecordState } from '../../../src/shared/state';
import { readWav } from '../../support/wav';

const AT = new Date(2026, 11, 1, 21, 5, 9);
const NAME = 'MiniDJ 2026-12-01 21-05-09.wav';
const chunk = () => new Uint8Array(19200); // 100 ms
function rig(o: { open?: (p: string) => RecordWriter; music?: string } = {}) {
  const music = o.music ?? mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const log: string[] = []; const states: RecordState[] = []; const failed: unknown[] = [];
  const r = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), now: () => AT, ...(o.open ? { open: o.open } : {}) });
  r.on('state', (s: RecordState) => states.push(s)); r.on('failed', (f) => failed.push(f));
  return { r, music, folder: join(music, 'MiniDJ', 'Recordings'), engine, log, states, failed };
}

test('names are a date and a time in local time', () => {
  expect(recordingName(AT)).toBe('MiniDJ 2026-12-01 21-05-09'); expect(recordingName(new Date(2027, 0, 2, 3, 4, 5))).toBe('MiniDJ 2027-01-02 03-04-05');
});
test('start makes the folder and the file, tells the engine and says so; a second start does nothing more', () => {
  const t = rig(); expect(t.r.start()).toBe(true);
  expect(t.r.folder).toBe(t.folder); expect(readdirSync(t.folder)).toEqual([NAME]); expect(t.engine).toEqual([1]); expect(t.r.session).toBe(1);
  expect(t.r.state).toEqual({ on: true, seconds: 0, file: NAME, reason: null }); expect(t.states.at(-1)).toEqual(t.r.state);
  expect(t.log).toEqual([`Recording started: ${NAME}`]); expect(t.r.start()).toBe(true); expect(t.engine).toEqual([1]);
});
test('chunks of the session are written, whole seconds are published as each passes, and stop closes the file', () => {
  const t = rig(); t.r.start(); for (let i = 0; i < 25; i++) t.r.chunk(1, chunk());
  expect(t.r.state.seconds).toBe(2); expect(t.states.map((s) => s.seconds)).toEqual([0, 1, 2]);
  t.r.stop(); expect(t.engine).toEqual([1, null]); expect(t.r.session).toBeNull();
  expect(t.r.state).toEqual({ on: false, seconds: 2, file: NAME, reason: null }); expect(readWav(join(t.folder, NAME)).dataSize).toBe(25 * 19200);
  expect(t.log.at(-1)).toBe(`Recording stopped: ${NAME} (0:02)`); t.r.stop(); expect(t.engine).toEqual([1, null]);
});
test('chunks of another session, or after the stop, are dropped; a new start is a new session and a new name', () => {
  const t = rig(); t.r.start(); t.r.chunk(2, chunk()); t.r.chunk(1, chunk()); t.r.stop(); t.r.chunk(1, chunk());
  expect(readWav(join(t.folder, NAME)).dataSize).toBe(19200);
  t.r.toggle(); expect(t.engine).toEqual([1, null, 2]); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (2).wav'); t.r.toggle(); expect(t.r.state.on).toBe(false);
});
test('a name that is taken gets (2), then (3): an existing file is never written over', () => {
  const t = rig(); mkdirSync(t.folder, { recursive: true }); writeFileSync(join(t.folder, NAME), 'keep'); writeFileSync(join(t.folder, 'MiniDJ 2026-12-01 21-05-09 (2).wav'), 'keep');
  t.r.start(); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (3).wav'); expect(readFileSync(join(t.folder, NAME), 'utf8')).toBe('keep');
});
test('a recordings folder that cannot be made: nothing starts, and the reason is given without a path', () => { // Review Focus 1
  const base = mkdtempSync(join(tmpdir(), 'minidj-music-')); writeFileSync(join(base, 'MiniDJ'), 'a file where the folder should be');
  const t = rig({ music: base }); expect(t.r.start()).toBe(false);
  expect(t.r.state).toEqual({ on: false, seconds: 0, file: null, reason: NO_FOLDER }); expect(t.engine).toEqual([]); expect(t.failed).toEqual([]);
  expect(t.log).toEqual([expect.stringMatching(/^Recording: the recordings folder could not be made \((ENOTDIR|EEXIST)\)$/)]); expect(t.log.join('\n')).not.toContain(base);
});
test('a full disk stops the recording, tells the engine, keeps what was written and says so once; another error is "could not be written"', () => { // Review Focus 1
  for (const [code, reason] of [['ENOSPC', DISK_FULL], ['EIO', NOT_WRITTEN]] as const) {
    let w: WavWriter | null = null; let n = 0;
    const t = rig({ open: (p) => { w = WavWriter.open(p); return { get frames() { return w!.frames; }, append: (b: Uint8Array) => { if (++n === 3) throw Object.assign(new Error('x'), { code }); w!.append(b); }, close: () => w!.close(), endNow: () => w!.endNow() }; } });
    t.r.start(); for (let i = 0; i < 4; i++) t.r.chunk(1, chunk());
    expect(t.engine, code).toEqual([1, null]); expect(t.r.state, code).toEqual({ on: false, seconds: 0, file: NAME, reason });
    expect(t.failed, code).toEqual([{ reason, file: NAME }]); expect(t.log.at(-1), code).toBe(`Recording stopped: ${NAME}: ${code}`);
    expect(readWav(join(t.folder, NAME)).dataSize, code).toBe(38400);
    expect(t.r.start(), code).toBe(true); expect(t.r.state.reason, code).toBeNull(); // a new start clears the reason
  }
});
test('Windows ending the session ends a recording at once, with everything recorded in its header', () => { // the whole-step review, I-2
  const t = rig(); t.r.start(); for (let i = 0; i < 25; i++) t.r.chunk(1, chunk());
  const path = join(t.folder, NAME); expect(readWav(path).dataSize).toBe(0); // the header is brought up to date only every 10 s
  t.r.endNow();
  const f = readWav(path); expect(f.dataSize).toBe(25 * 19200); expect(f.dataSize).toBe(f.fileSize - 44); expect(f.riffSize).toBe(f.fileSize - 8);
  expect(t.engine).toEqual([1, null]); expect(t.r.session).toBeNull(); expect(t.r.state).toEqual({ on: false, seconds: 2, file: NAME, reason: null });
  expect(t.log.at(-1)).toBe(`Recording stopped as Windows ended the session: ${NAME} (0:02)`);
  t.r.chunk(1, chunk()); t.r.endNow(); t.r.stop(); expect(readWav(path).dataSize).toBe(25 * 19200); expect(t.engine).toEqual([1, null]);
  const idle = rig(); idle.r.endNow(); expect(idle.engine).toEqual([]); expect(idle.log).toEqual([]);
});
test('a full disk when a recording starts leaves no file and no open handle, however often it is tried', () => { // the whole-step review, M-2
  const opened: number[] = []; const closed: number[] = [];
  const full = { ...fs, openSync: (p: string, f: 'wx') => { const fd = fs.openSync(p, f); opened.push(fd); return fd; }, closeSync: (fd: number) => { closed.push(fd); fs.closeSync(fd); },
    writeSync: () => { throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); } } as unknown as WavFs;
  const t = rig({ open: (p) => WavWriter.open(p, { fs: full }) });
  expect(t.r.start()).toBe(false); expect(t.r.start()).toBe(false);
  expect(readdirSync(t.folder)).toEqual([]); expect(opened).toHaveLength(2); expect(closed).toEqual(opened);
  expect(t.r.state).toEqual({ on: false, seconds: 0, file: null, reason: DISK_FULL }); expect(t.engine).toEqual([]);
});
test('a recording that fails in a later part names every file of it in the message', () => { // the whole-step review, M-2
  let n = 0; let w: WavWriter | null = null;
  const t = rig({ open: (p) => { w = WavWriter.open(p, { partLimitBytes: 192000 }); return { get frames() { return w!.frames; }, get files() { return w!.files; }, append: (b: Uint8Array) => { if (++n === 13) throw Object.assign(new Error('x'), { code: 'EIO' }); w!.append(b); }, close: () => w!.close(), endNow: () => w!.endNow() }; } });
  t.r.start(); for (let i = 0; i < 14; i++) t.r.chunk(1, chunk());
  expect(t.failed).toEqual([{ reason: NOT_WRITTEN, file: `${NAME} and MiniDJ 2026-12-01 21-05-09 part 2.wav` }]);
  expect(inWords(['A.wav'])).toBe('A.wav'); expect(inWords(['A.wav', 'B.wav', 'C.wav'])).toBe('A.wav, B.wav and C.wav');
});
test('a restarted engine goes on in the same session and file, and the state never names a folder', () => {
  const t = rig(); t.r.start(); t.r.chunk(1, chunk());
  expect(t.r.session).toBe(1); // what a new engine window is started with
  t.r.chunk(1, chunk()); t.r.stop();
  expect(readdirSync(t.folder)).toEqual([NAME]); expect(readWav(join(t.folder, NAME)).dataSize).toBe(38400); expect(JSON.stringify(t.states)).not.toContain(t.music);
});
