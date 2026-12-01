import * as fs from 'node:fs'; import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { freeName, HEADER_EVERY_MS, openFree, PART_LIMIT_BYTES, WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import { readWav } from '../../support/wav';

const dir = () => mkdtempSync(join(tmpdir(), 'minidj-wav-'));
/** `frames` frames of 16-bit stereo: the left counts up from `from`, the right down. */
const pcm = (frames: number, from = 0) => { const b = new Uint8Array(frames * 4); const v = new DataView(b.buffer); for (let i = 0; i < frames; i++) { v.setInt16(i * 4, (from + i) % 32768, true); v.setInt16(i * 4 + 2, -((from + i) % 32768), true); } return b; };
const header = (p: string) => { const { l: _l, r: _r, ...h } = readWav(p); return h; };

test('the limits: the header every 10 s, a new part at 3.5 GiB', () => { expect(HEADER_EVERY_MS).toBe(10000); expect(PART_LIMIT_BYTES).toBe(3758096384); });

test('a second of sound reads back under an exact 48 kHz 16-bit stereo header', () => {
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p);
  for (let i = 0; i < 10; i++) w.append(pcm(4800, i * 4800));
  w.close(); w.close(); // closing twice does nothing more
  expect(header(p)).toEqual({ riffSize: 36 + 192000, format: 1, channels: 2, sampleRate: 48000, byteRate: 192000, blockAlign: 4, bits: 16, dataSize: 192000, fileSize: 44 + 192000 });
  const f = readWav(p); expect(Math.round(f.l[12345]! * 32767)).toBe(12345); expect(Math.round(f.r[12345]! * 32767)).toBe(-12345);
  expect(readFileSync(p).subarray(0, 4).toString('ascii')).toBe('RIFF'); expect(w.frames).toBe(48000); expect(w.files).toEqual([p]);
});

test('while it records, the sizes in the header are brought up to date every 10 s, each time followed by a background sync', () => {
  let t = 0; const synced: number[] = [];
  const spy = { ...fs, fdatasync: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { synced.push(t); fs.fdatasync(fd, cb); } } as unknown as WavFs;
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { now: () => t, fs: spy });
  w.append(pcm(48000)); t = 9999; w.append(pcm(48000));
  expect(readWav(p).dataSize).toBe(0); // not yet: a crash now loses these two seconds from the header's count
  t = 10000; w.append(pcm(48000)); expect(header(p)).toMatchObject({ dataSize: 3 * 192000, riffSize: 36 + 3 * 192000 }); expect(synced).toEqual([10000]);
  t = 15000; w.append(pcm(48000)); expect(readWav(p).dataSize).toBe(3 * 192000);
  t = 20000; w.append(pcm(48000)); expect(readWav(p).dataSize).toBe(5 * 192000); expect(synced).toEqual([10000, 20000]);
  w.close(); expect(readWav(p).dataSize).toBe(5 * 192000);
});

test('a chunk that would take a file past its limit starts "… part 2.wav", then "… part 3.wav"', () => {
  const d = dir(); const p = join(d, 'MiniDJ 2026-12-01 21-05-09.wav'); const w = WavWriter.open(p, { partLimitBytes: 192000 });
  for (let i = 0; i < 25; i++) w.append(pcm(4800, i * 4800)); // 2.5 s in 100 ms chunks, 1 s a part
  w.close();
  expect(w.files).toEqual([p, join(d, 'MiniDJ 2026-12-01 21-05-09 part 2.wav'), join(d, 'MiniDJ 2026-12-01 21-05-09 part 3.wav')]);
  expect(w.files.map((f) => readWav(f).dataSize)).toEqual([192000, 192000, 96000]);
  expect(Math.round(readWav(w.files[1]!).l[0]! * 32767)).toBe(48000 % 32768); expect(w.frames).toBe(120000);
});

test('at the end of the Windows session the sizes count everything written and the file is closed at once, without an fsync', () => { // the whole-step review, I-2
  let syncs = 0; const spy = { ...fs, fsyncSync: (fd: number) => { syncs++; fs.fsyncSync(fd); } } as unknown as WavFs;
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { fs: spy });
  for (let i = 0; i < 12; i++) w.append(pcm(4800, i * 4800)); expect(readWav(p).dataSize).toBe(0);
  w.endNow(); expect(syncs).toBe(0);
  expect(header(p)).toMatchObject({ dataSize: 12 * 19200, riffSize: 36 + 12 * 19200, fileSize: 44 + 12 * 19200 });
  w.append(pcm(4800)); w.close(); w.endNow(); expect(readWav(p).fileSize).toBe(44 + 12 * 19200); expect(syncs).toBe(0);
});

// The whole-step review, M-2: the WAV writer's edge cases.
test('a header that cannot be written (a full disk at the start) closes the file and leaves nothing behind', () => {
  for (const mode of ['throw', 'short'] as const) {
    const opened: number[] = []; const closed: number[] = [];
    const full = { ...fs,
      openSync: (p: string, f: 'wx') => { const fd = fs.openSync(p, f); opened.push(fd); return fd; },
      closeSync: (fd: number) => { closed.push(fd); fs.closeSync(fd); },
      writeSync: (fd: number, b: Uint8Array, off: number, len: number, pos: number) => {
        if (mode === 'throw') throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
        return fs.writeSync(fd, b, off, 10, pos);
      } } as unknown as WavFs;
    const d = dir(); expect(() => WavWriter.open(join(d, 'x.wav'), { fs: full }), mode).toThrow(expect.objectContaining({ code: 'ENOSPC' }));
    expect(readdirSync(d), mode).toEqual([]); expect(closed, mode).toEqual(opened); expect(opened, mode).toHaveLength(1);
  }
});

test('a short write leaves the header and the file in whole frames', () => {
  let writes = 0;
  const short = { ...fs, writeSync: (fd: number, b: Uint8Array, off: number, len: number, pos: number) => fs.writeSync(fd, b, off, ++writes === 3 ? 1001 : len, pos) } as unknown as WavFs;
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { fs: short }); // write 1: the header
  w.append(pcm(4800)); expect(() => w.append(pcm(4800))).toThrow(expect.objectContaining({ code: 'ENOSPC' })); // writes 2 and 3
  expect(w.frames).toBe(4800 + 250); w.close();
  expect(header(p)).toMatchObject({ dataSize: 19200 + 1000, riffSize: 36 + 19200 + 1000, fileSize: 44 + 19200 + 1000 });
});

test('a part whose name is taken gets (2), by the first file\'s rule: nothing is written over', () => {
  const d = dir(); const p = join(d, 'MiniDJ 2026-12-01 21-05-09.wav'); writeFileSync(join(d, 'MiniDJ 2026-12-01 21-05-09 part 2.wav'), 'mine');
  const w = WavWriter.open(p, { partLimitBytes: 192000 });
  for (let i = 0; i < 25; i++) w.append(pcm(4800, i * 4800));
  w.close();
  expect(w.files).toEqual([p, join(d, 'MiniDJ 2026-12-01 21-05-09 part 2 (2).wav'), join(d, 'MiniDJ 2026-12-01 21-05-09 part 3.wav')]);
  expect(readFileSync(join(d, 'MiniDJ 2026-12-01 21-05-09 part 2.wav'), 'utf8')).toBe('mine'); expect(w.files.map((f) => readWav(f).dataSize)).toEqual([192000, 192000, 96000]);
});

test('free names: the name, then (2), (3)…; a folder that holds them all is given up on', () => {
  expect([1, 2, 3].map((n) => freeName('MiniDJ x', n))).toEqual(['MiniDJ x.wav', 'MiniDJ x (2).wav', 'MiniDJ x (3).wav']);
  const taken = { openSync: () => { throw Object.assign(new Error('taken'), { code: 'EEXIST' }); } };
  expect(() => openFree(taken, 'x')).toThrow(expect.objectContaining({ code: 'EEXIST' }));
});

test('an existing file is never written over', () => {
  const p = join(dir(), 'x.wav'); writeFileSync(p, 'mine');
  expect(() => WavWriter.open(p)).toThrow(expect.objectContaining({ code: 'EEXIST' })); expect(readFileSync(p, 'utf8')).toBe('mine');
});

test('a full disk throws ENOSPC, a short write counts as one, and close keeps what was written in the header', () => { // Review Focus 1
  for (const mode of ['throw', 'short'] as const) {
    let writes = 0;
    const full = { ...fs, writeSync: (fd: number, b: Uint8Array, off: number, len: number, pos: number) => {
      if (++writes !== 4) return fs.writeSync(fd, b, off, len, pos);
      if (mode === 'throw') throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
      return fs.writeSync(fd, b, off, len / 2, pos);
    } } as unknown as WavFs;
    const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { fs: full }); // write 1: the header
    w.append(pcm(4800)); w.append(pcm(4800)); // writes 2 and 3
    expect(() => w.append(pcm(4800)), mode).toThrow(expect.objectContaining({ code: 'ENOSPC' }));
    w.close();
    const f = readWav(p); expect(f.dataSize, mode).toBe(mode === 'throw' ? 38400 : 38400 + 9600); expect(f.fileSize - 44, mode).toBe(f.dataSize);
  }
});
