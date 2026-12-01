import * as fs from 'node:fs'; import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { freeName, HEADER_EVERY_MS, MAX_WAITING_BYTES, openFree, PART_LIMIT_BYTES, WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import { readWav } from '../../support/wav';

const dir = () => mkdtempSync(join(tmpdir(), 'minidj-wav-'));
/** `frames` frames of 16-bit stereo: the left counts up from `from`, the right down. */
const pcm = (frames: number, from = 0) => { const b = new Uint8Array(frames * 4); const v = new DataView(b.buffer); for (let i = 0; i < frames; i++) { v.setInt16(i * 4, (from + i) % 32768, true); v.setInt16(i * 4 + 2, -((from + i) % 32768), true); } return b; };
const header = (p: string) => { const { l: _l, r: _r, ...h } = readWav(p); return h; };
type Cb = (e: NodeJS.ErrnoException | null, v?: number) => void;
/** The real file calls, with `write` replaced: the n-th write (the header is the first) does what `nth` says, the rest as usual. */
const writes = (nth: (n: number, fd: number, b: Uint8Array, off: number, len: number, pos: number, cb: Cb) => boolean) => {
  let n = 0;
  return { ...fs, write: (fd: number, b: Uint8Array, off: number, len: number, pos: number, cb: Cb) => { if (!nth(++n, fd, b, off, len, pos, cb)) fs.write(fd, b, off, len, pos, cb); } } as unknown as WavFs;
};
const enospc = () => Object.assign(new Error('no space left'), { code: 'ENOSPC' });

test('the limits: the header every 10 s, a new part at 3.5 GiB, and at most 30 s of sound waiting for the disk', () => {
  expect(HEADER_EVERY_MS).toBe(10000); expect(PART_LIMIT_BYTES).toBe(3758096384); expect(MAX_WAITING_BYTES).toBe(30 * 192000);
});

test('a second of sound reads back under an exact 48 kHz 16-bit stereo header', async () => {
  const d = dir(); const w = await WavWriter.create(join(d, 'x')); const p = join(d, 'x.wav');
  for (let i = 0; i < 10; i++) w.append(pcm(4800, i * 4800));
  await w.close(); await w.close(); // closing twice does nothing more
  expect(header(p)).toEqual({ riffSize: 36 + 192000, format: 1, channels: 2, sampleRate: 48000, byteRate: 192000, blockAlign: 4, bits: 16, dataSize: 192000, fileSize: 44 + 192000 });
  const f = readWav(p); expect(Math.round(f.l[12345]! * 32767)).toBe(12345); expect(Math.round(f.r[12345]! * 32767)).toBe(-12345);
  expect(readFileSync(p).subarray(0, 4).toString('ascii')).toBe('RIFF'); expect(w.frames).toBe(48000); expect(w.files).toEqual([p]);
});

test('while it records, the sizes in the header are brought up to date every 10 s, each time followed by a background sync', async () => {
  let t = 0; const synced: number[] = [];
  const spy = { ...fs, fdatasync: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { synced.push(t); fs.fdatasync(fd, cb); } } as unknown as WavFs;
  const d = dir(); const w = await WavWriter.create(join(d, 'x'), { now: () => t, fs: spy }); const p = join(d, 'x.wav');
  w.append(pcm(48000)); t = 9999; w.append(pcm(48000)); await w.settled();
  expect(readWav(p).dataSize).toBe(0); // not yet: a crash now loses these two seconds from the header's count
  t = 10000; w.append(pcm(48000)); await w.settled(); expect(header(p)).toMatchObject({ dataSize: 3 * 192000, riffSize: 36 + 3 * 192000 }); expect(synced).toEqual([10000]);
  t = 15000; w.append(pcm(48000)); await w.settled(); expect(readWav(p).dataSize).toBe(3 * 192000);
  t = 20000; w.append(pcm(48000)); await w.settled(); expect(readWav(p).dataSize).toBe(5 * 192000); expect(synced).toEqual([10000, 20000]);
  await w.close(); expect(readWav(p).dataSize).toBe(5 * 192000);
});

test('a chunk that would take a file past its limit starts "… part 2.wav", then "… part 3.wav"', async () => {
  const d = dir(); const base = join(d, 'MiniDJ 2026-12-01 21-05-09'); const w = await WavWriter.create(base, { partLimitBytes: 192000 });
  for (let i = 0; i < 25; i++) w.append(pcm(4800, i * 4800)); // 2.5 s in 100 ms chunks, 1 s a part
  await w.close();
  expect(w.files).toEqual([`${base}.wav`, `${base} part 2.wav`, `${base} part 3.wav`]);
  expect(w.files.map((f) => readWav(f).dataSize)).toEqual([192000, 192000, 96000]);
  expect(Math.round(readWav(w.files[1]!).l[0]! * 32767)).toBe(48000 % 32768); expect(w.frames).toBe(120000);
});

test('an existing file is never written over: the next free name is taken', async () => {
  const d = dir(); writeFileSync(join(d, 'x.wav'), 'mine');
  const w = await WavWriter.create(join(d, 'x')); await w.close();
  expect(w.files).toEqual([join(d, 'x (2).wav')]); expect(readFileSync(join(d, 'x.wav'), 'utf8')).toBe('mine');
});

test('a full disk ends the writing and says so once, a short write counts as one, and close keeps what was written in the header', async () => { // Review Focus 1
  for (const mode of ['throw', 'short'] as const) {
    const full = writes((n, fd, b, off, len, pos, cb) => {
      if (n !== 4) return false; // 1: the header, 2 and 3: sound
      if (mode === 'throw') queueMicrotask(() => cb(enospc()));
      else fs.write(fd, b, off, len / 2, pos, cb);
      return true;
    });
    const d = dir(); const w = await WavWriter.create(join(d, 'x'), { fs: full }); const p = join(d, 'x.wav');
    for (let i = 0; i < 4; i++) w.append(pcm(4800));
    expect(await w.failed, mode).toMatchObject({ code: 'ENOSPC' });
    await w.close();
    const f = readWav(p); expect(f.dataSize, mode).toBe(mode === 'throw' ? 38400 : 38400 + 9600); expect(f.fileSize - 44, mode).toBe(f.dataSize);
  }
});

// The whole-step review, I-2: at the end of the Windows session, the header is written for everything recorded before the handler returns.
test('at the end of the Windows session the sound still waiting is written, the header counts it all, and the file is closed at once, without an fsync', async () => {
  let syncs = 0; const slow: { go: () => void }[] = [];
  const spy = { ...writes((n, fd, b, off, len, pos, cb) => { if (n < 2) return false; slow.push({ go: () => fs.write(fd, b, off, len, pos, cb) }); return true; }),
    fsync: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { syncs++; fs.fsync(fd, cb); } } as unknown as WavFs;
  const d = dir(); const w = await WavWriter.create(join(d, 'x'), { fs: spy }); const p = join(d, 'x.wav');
  for (let i = 0; i < 12; i++) w.append(pcm(4800, i * 4800)); // a slow disk: the first write is under way, eleven wait
  expect(slow).toHaveLength(1);
  w.endNow(); expect(syncs).toBe(0);
  slow[0]!.go(); await w.settled(); // the write under way lands as the app ends
  expect(header(p)).toMatchObject({ dataSize: 12 * 19200, riffSize: 36 + 12 * 19200, fileSize: 44 + 12 * 19200 });
  expect(Math.round(readWav(p).l[11 * 4800]! * 32767)).toBe(11 * 4800 % 32768);
  w.append(pcm(4800)); await w.close(); w.endNow(); await w.settled(); expect(readWav(p).fileSize).toBe(44 + 12 * 19200); expect(syncs).toBe(0);
});

// The whole-step review, M-2: the WAV writer's edge cases.
test('a header that cannot be written (a full disk at the start) closes the file and leaves nothing behind', async () => {
  for (const mode of ['throw', 'short'] as const) {
    const opened: number[] = []; const closed: number[] = [];
    const full = { ...writes((_n, fd, b, off, _len, pos, cb) => { if (mode === 'throw') queueMicrotask(() => cb(enospc())); else fs.write(fd, b, off, 10, pos, cb); return true; }),
      open: (p: string, f: 'wx', cb: Cb) => fs.open(p, f, (e, fd) => { if (!e) opened.push(fd); cb(e, fd); }),
      close: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { closed.push(fd); fs.close(fd, cb); } } as unknown as WavFs;
    const d = dir(); await expect(WavWriter.create(join(d, 'x'), { fs: full }), mode).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(readdirSync(d), mode).toEqual([]); expect(closed, mode).toEqual(opened); expect(opened, mode).toHaveLength(1);
  }
});

test('a short write leaves the header and the file in whole frames', async () => {
  const short = writes((n, fd, b, off, len, pos, cb) => { if (n !== 3) return false; fs.write(fd, b, off, 1001, pos, cb); return true; });
  const d = dir(); const w = await WavWriter.create(join(d, 'x'), { fs: short }); const p = join(d, 'x.wav'); // write 1: the header
  w.append(pcm(4800)); w.append(pcm(4800)); // writes 2 and 3
  expect(await w.failed).toMatchObject({ code: 'ENOSPC' }); await w.close();
  expect(header(p)).toMatchObject({ dataSize: 19200 + 1000, riffSize: 36 + 19200 + 1000, fileSize: 44 + 19200 + 1000 });
});

test('a part whose name is taken gets (2), by the first file\'s rule: nothing is written over', async () => {
  const d = dir(); const base = join(d, 'MiniDJ 2026-12-01 21-05-09'); writeFileSync(`${base} part 2.wav`, 'mine');
  const w = await WavWriter.create(base, { partLimitBytes: 192000 });
  for (let i = 0; i < 25; i++) w.append(pcm(4800, i * 4800));
  await w.close();
  expect(w.files).toEqual([`${base}.wav`, `${base} part 2 (2).wav`, `${base} part 3.wav`]);
  expect(readFileSync(`${base} part 2.wav`, 'utf8')).toBe('mine'); expect(w.files.map((f) => readWav(f).dataSize)).toEqual([192000, 192000, 96000]);
});

test('free names: the name, then (2), (3)…; a folder that holds them all is given up on', async () => {
  expect([1, 2, 3].map((n) => freeName('MiniDJ x', n))).toEqual(['MiniDJ x.wav', 'MiniDJ x (2).wav', 'MiniDJ x (3).wav']);
  const taken = { open: (_p: string, _f: 'wx', cb: (e: NodeJS.ErrnoException | null, fd: number) => void) => queueMicrotask(() => cb(Object.assign(new Error('taken'), { code: 'EEXIST' }), -1)) };
  await expect(openFree(taken, 'x')).rejects.toMatchObject({ code: 'EEXIST' });
});

// The whole-step review, M-8: file calls on the main thread could freeze it past the guard's 3 s on a slow disk.
test('every call while recording is asynchronous, one at a time in order, each write at its fixed place', async () => {
  let inFlight = 0; let most = 0; const places: [number, number][] = [];
  const spy = { ...fs,
    write: (fd: number, b: Uint8Array, off: number, len: number, pos: number, cb: Cb) => { inFlight++; most = Math.max(most, inFlight); places.push([pos, len]); setImmediate(() => fs.write(fd, b, off, len, pos, (e, n) => { inFlight--; cb(e, n); })); },
    writeSync: () => { throw new Error('a synchronous write while recording'); }, closeSync: () => { throw new Error('a synchronous close while recording'); } } as unknown as WavFs;
  const d = dir(); const w = await WavWriter.create(join(d, 'x'), { fs: spy, partLimitBytes: 4 * 19200, headerEveryMs: 0 });
  for (let i = 0; i < 6; i++) w.append(pcm(4800, i * 4800));
  await w.close();
  expect(most).toBe(1);
  // The header, then each chunk after the one before it, the header again after each (every 0 ms here), in each part.
  const sound = places.filter(([, len]) => len === 19200).map(([pos]) => pos);
  expect(sound).toEqual([44, 44 + 19200, 44 + 2 * 19200, 44 + 3 * 19200, 44, 44 + 19200]);
  expect(places.filter(([pos, len]) => pos === 0 && len === 44).length).toBeGreaterThanOrEqual(6);
  expect(w.files.map((f) => readWav(f).dataSize)).toEqual([4 * 19200, 2 * 19200]);
});

test('a disk that stops answering holds up nothing: once 30 s of sound waits, the writing ends as one that failed', async () => {
  const hung = writes((n) => n >= 2); // after the header, no write ever answers
  const w = await WavWriter.create(join(dir(), 'x'), { fs: hung });
  const chunks = MAX_WAITING_BYTES / 19200;
  for (let i = 0; i < chunks; i++) w.append(pcm(4800)); // each returns at once
  let failure: unknown = null; void w.failed.then((e) => { failure = e; });
  await new Promise((r) => setTimeout(r, 0)); expect(failure).toBeNull();
  w.append(pcm(4800)); expect(await w.failed).toMatchObject({ code: 'ETIMEDOUT' });
});
