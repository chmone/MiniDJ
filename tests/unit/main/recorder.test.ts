import * as fs from 'node:fs'; import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { DISK_FULL, inWords, NO_FOLDER, NOT_WRITTEN, Recorder, recordingName, STOP_WAIT_MS, type RecordWriter } from '../../../src/main/record/recorder';
import { MAX_WAITING_BYTES, WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import type { RecordState } from '../../../src/shared/state';
import { readWav } from '../../support/wav';

const AT = new Date(2026, 11, 1, 21, 5, 9);
const NAME = 'MiniDJ 2026-12-01 21-05-09.wav';
const chunk = () => new Uint8Array(19200); // 100 ms
type Cb = (e: NodeJS.ErrnoException | null, v?: number) => void;
/** The real file calls, with the n-th write (the header is the first) failing with `code`; with `code` null, from the n-th on no write answers. */
const failingWrite = (nth: number, code: string | null) => {
  let n = 0;
  return { ...fs, write: (fd: number, b: Uint8Array, off: number, len: number, pos: number, cb: Cb) => {
    n++;
    if (code === null ? n < nth : n !== nth) fs.write(fd, b, off, len, pos, cb);
    else if (code !== null) queueMicrotask(() => cb(Object.assign(new Error('x'), { code })));
  } } as unknown as WavFs;
};
function rig(o: { open?: (base: string) => Promise<RecordWriter>; music?: string; fs?: WavFs; partLimitBytes?: number } = {}) {
  const music = o.music ?? mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const log: string[] = []; const states: RecordState[] = []; const failed: unknown[] = []; const writers: WavWriter[] = [];
  const open = o.open ?? (async (base: string) => { const w = await WavWriter.create(base, { fs: o.fs, partLimitBytes: o.partLimitBytes }); writers.push(w); return w; });
  const r = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), now: () => AT, open });
  r.on('state', (s: RecordState) => states.push(s)); r.on('failed', (f) => failed.push(f));
  return { r, music, folder: join(music, 'MiniDJ', 'Recordings'), engine, log, states, failed, writers };
}

test('names are a date and a time in local time', () => {
  expect(recordingName(AT)).toBe('MiniDJ 2026-12-01 21-05-09'); expect(recordingName(new Date(2027, 0, 2, 3, 4, 5))).toBe('MiniDJ 2027-01-02 03-04-05');
});
test('start makes the folder and the file, tells the engine and says so; a second start does nothing more', async () => {
  const t = rig(); expect(await t.r.start()).toBe(true);
  expect(t.r.folder).toBe(t.folder); expect(readdirSync(t.folder)).toEqual([NAME]); expect(t.engine).toEqual([1]); expect(t.r.session).toBe(1);
  expect(t.r.state).toEqual({ on: true, seconds: 0, file: NAME, reason: null }); expect(t.states.at(-1)).toEqual(t.r.state);
  expect(t.log).toEqual([`Recording started: ${NAME}`]); expect(await t.r.start()).toBe(true); expect(t.engine).toEqual([1]);
});
test('chunks of the session are written, whole seconds are published as each passes, and stop closes the file', async () => {
  const t = rig(); await t.r.start(); for (let i = 0; i < 25; i++) t.r.chunk(1, chunk());
  expect(t.r.state.seconds).toBe(2); expect(t.states.map((s) => s.seconds)).toEqual([0, 1, 2]);
  await t.r.stop(); expect(t.engine).toEqual([1, null]); expect(t.r.session).toBeNull();
  expect(t.r.state).toEqual({ on: false, seconds: 2, file: NAME, reason: null }); expect(readWav(join(t.folder, NAME)).dataSize).toBe(25 * 19200);
  expect(t.log.at(-1)).toBe(`Recording stopped: ${NAME} (0:02)`); await t.r.stop(); expect(t.engine).toEqual([1, null]);
});
test('chunks of another session, or after the stop, are dropped; a new start is a new session and a new name', async () => {
  const t = rig(); await t.r.start(); t.r.chunk(2, chunk()); t.r.chunk(1, chunk()); await t.r.stop(); t.r.chunk(1, chunk());
  expect(readWav(join(t.folder, NAME)).dataSize).toBe(19200);
  await t.r.toggle(); expect(t.engine).toEqual([1, null, 2]); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (2).wav'); await t.r.toggle(); expect(t.r.state.on).toBe(false);
});
test('a name that is taken gets (2), then (3): an existing file is never written over', async () => {
  const t = rig(); mkdirSync(t.folder, { recursive: true }); writeFileSync(join(t.folder, NAME), 'keep'); writeFileSync(join(t.folder, 'MiniDJ 2026-12-01 21-05-09 (2).wav'), 'keep');
  await t.r.start(); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (3).wav'); expect(readFileSync(join(t.folder, NAME), 'utf8')).toBe('keep');
});
test('a recordings folder that cannot be made: nothing starts, and the reason is given without a path', async () => { // Review Focus 1
  const base = mkdtempSync(join(tmpdir(), 'minidj-music-')); writeFileSync(join(base, 'MiniDJ'), 'a file where the folder should be');
  const t = rig({ music: base }); expect(await t.r.start()).toBe(false);
  expect(t.r.state).toEqual({ on: false, seconds: 0, file: null, reason: NO_FOLDER }); expect(t.engine).toEqual([]); expect(t.failed).toEqual([]);
  expect(t.log).toEqual([expect.stringMatching(/^Recording: the recordings folder could not be made \((ENOTDIR|EEXIST)\)$/)]); expect(t.log.join('\n')).not.toContain(base);
});
test('a full disk stops the recording, tells the engine, keeps what was written and says so once; another error is "could not be written"', async () => { // Review Focus 1
  for (const [code, reason] of [['ENOSPC', DISK_FULL], ['EIO', NOT_WRITTEN]] as const) {
    const t = rig({ fs: failingWrite(4, code) }); // 1: the header, 2 and 3: sound
    await t.r.start(); for (let i = 0; i < 4; i++) t.r.chunk(1, chunk());
    await vi.waitFor(() => expect(t.failed, code).toHaveLength(1));
    expect(t.engine, code).toEqual([1, null]); expect(t.r.state, code).toEqual({ on: false, seconds: 0, file: NAME, reason });
    expect(t.failed, code).toEqual([{ reason, file: NAME }]); expect(t.log.at(-1), code).toBe(`Recording stopped: ${NAME}: ${code}`);
    await t.writers[0]!.settled(); expect(readWav(join(t.folder, NAME)).dataSize, code).toBe(38400);
    t.r.chunk(1, chunk()); expect(t.failed, code).toHaveLength(1);
  }
  const t = rig({ fs: failingWrite(3, 'ENOSPC') }); await t.r.start(); t.r.chunk(1, chunk()); t.r.chunk(1, chunk()); await vi.waitFor(() => expect(t.failed).toHaveLength(1));
  expect(await t.r.start()).toBe(true); expect(t.r.state.reason).toBeNull(); // a new start clears the reason
});
test('a restarted engine goes on in the same session and file, and the state never names a folder', async () => {
  const t = rig(); await t.r.start(); t.r.chunk(1, chunk());
  expect(t.r.session).toBe(1); // what a new engine window is started with
  t.r.chunk(1, chunk()); await t.r.stop();
  expect(readdirSync(t.folder)).toEqual([NAME]); expect(readWav(join(t.folder, NAME)).dataSize).toBe(38400); expect(JSON.stringify(t.states)).not.toContain(t.music);
});

// The whole-step review, I-2.
test('Windows ending the session ends a recording at once, with everything recorded in its header', async () => {
  const t = rig(); await t.r.start(); for (let i = 0; i < 25; i++) t.r.chunk(1, chunk());
  const path = join(t.folder, NAME);
  t.r.endNow();
  await t.writers[0]!.settled(); // a write still under way as the session ended lands as the app ends
  const f = readWav(path); expect(f.dataSize).toBe(25 * 19200); expect(f.dataSize).toBe(f.fileSize - 44); expect(f.riffSize).toBe(f.fileSize - 8);
  expect(t.engine).toEqual([1, null]); expect(t.r.session).toBeNull(); expect(t.r.state).toEqual({ on: false, seconds: 2, file: NAME, reason: null });
  expect(t.log.at(-1)).toBe(`Recording stopped as Windows ended the session: ${NAME} (0:02)`);
  t.r.chunk(1, chunk()); t.r.endNow(); await t.r.stop(); expect(readWav(path).dataSize).toBe(25 * 19200); expect(t.engine).toEqual([1, null]);
  expect(await t.r.start()).toBe(false); // nothing starts once the session has ended
  const idle = rig(); idle.r.endNow(); expect(idle.engine).toEqual([]); expect(idle.log).toEqual([]);
});

// The whole-step review, M-2.
test('a full disk when a recording starts leaves no file and no open handle, however often it is tried', async () => {
  const opened: number[] = []; const closed: number[] = [];
  const full = { ...fs, write: (_fd: number, _b: Uint8Array, _off: number, _len: number, _pos: number, cb: Cb) => queueMicrotask(() => cb(Object.assign(new Error('no space left'), { code: 'ENOSPC' }))),
    open: (p: string, f: 'wx', cb: Cb) => fs.open(p, f, (e, fd) => { if (!e) opened.push(fd); cb(e, fd); }),
    close: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { closed.push(fd); fs.close(fd, cb); } } as unknown as WavFs;
  const t = rig({ fs: full });
  expect(await t.r.start()).toBe(false); expect(await t.r.start()).toBe(false);
  expect(readdirSync(t.folder)).toEqual([]); expect(opened).toHaveLength(2); expect(closed).toEqual(opened);
  expect(t.r.state).toEqual({ on: false, seconds: 0, file: null, reason: DISK_FULL }); expect(t.engine).toEqual([]);
});
test('a recording that fails in a later part names every file of it in the message', async () => {
  const t = rig({ fs: failingWrite(14, 'EIO'), partLimitBytes: 192000 }); // the header, ten chunks, part 2's header, then a chunk
  await t.r.start(); for (let i = 0; i < 14; i++) t.r.chunk(1, chunk());
  await vi.waitFor(() => expect(t.failed).toEqual([{ reason: NOT_WRITTEN, file: `${NAME} and MiniDJ 2026-12-01 21-05-09 part 2.wav` }]));
  expect(inWords(['A.wav'])).toBe('A.wav'); expect(inWords(['A.wav', 'B.wav', 'C.wav'])).toBe('A.wav, B.wav and C.wav');
});

// The whole-step review, M-8: a slow or unreachable disk must never hold up the main process.
test('a disk that stops answering holds up nothing: once 30 s of sound waits, the recording stops as one that could not be written', async () => {
  const t = rig({ fs: failingWrite(2, null) }); await t.r.start(); // after the header, no write answers
  for (let i = 0; i <= MAX_WAITING_BYTES / 19200; i++) t.r.chunk(1, chunk()); // every chunk returns at once
  await vi.waitFor(() => expect(t.failed).toEqual([{ reason: NOT_WRITTEN, file: NAME }]));
  expect(t.engine).toEqual([1, null]); expect(t.r.state).toMatchObject({ on: false, reason: NOT_WRITTEN }); expect(t.log.at(-1)).toBe(`Recording stopped: ${NAME}: ETIMEDOUT`);
});
test("quitting right after Stop recording waits for that file's close too", async () => {
  let closeIt!: () => void; let quitDone = false;
  const w: RecordWriter = { files: ['/m/x.wav'], frames: 0, failed: new Promise(() => {}), append: () => {}, close: () => new Promise<void>((resolve) => { closeIt = resolve; }), endNow: () => {} };
  const r = new Recorder({ musicDir: mkdtempSync(join(tmpdir(), 'minidj-music-')), engine: () => {}, log: () => {}, open: async () => w, setTimer: () => {} }); // its 1 s never comes here
  await r.start();
  void r.stop(); // "Stop recording"
  const quit = r.stop().then(() => { quitDone = true; }); // the quit's shutdown step, at once after it
  await new Promise((res) => setTimeout(res, 20)); expect(quitDone).toBe(false);
  closeIt(); await quit; expect(quitDone).toBe(true);
});
test('starts and stops run in the order asked, and a stop waits at most a second for a file that will not close', async () => {
  const t = rig(); void t.r.start(); void t.r.toggle(); void t.r.toggle(); await t.r.stop();
  expect(t.engine).toEqual([1, null, 2, null]); expect(t.r.state.on).toBe(false);
  let timers = 0; let closing = false;
  const stuck: RecordWriter = { files: ['/m/x.wav'], frames: 0, failed: new Promise(() => {}), append: () => {}, close: () => { closing = true; return new Promise(() => {}); }, endNow: () => {} };
  const r = new Recorder({ musicDir: mkdtempSync(join(tmpdir(), 'minidj-music-')), engine: () => {}, log: () => {}, open: async () => stuck, setTimer: (fn, ms) => { timers++; expect(ms).toBe(STOP_WAIT_MS); setTimeout(fn, 0); } });
  await r.start(); await r.stop(); expect(closing).toBe(true); expect(timers).toBe(1); expect(r.state.on).toBe(false);
  // A start still waiting on a disk that does not answer: a stop asked meanwhile still comes back within its second.
  const hung = new Recorder({ musicDir: mkdtempSync(join(tmpdir(), 'minidj-music-')), engine: () => {}, log: () => {}, mkdir: () => new Promise(() => {}), setTimer: (fn) => setTimeout(fn, 0) });
  void hung.start(); await hung.stop(); expect(hung.state.on).toBe(false);
});
