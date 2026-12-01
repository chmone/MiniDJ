// Streaming: the engine encodes the program bus in a worker of its window and sends whole MP3 segments to main.
import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp, type AppHandle } from '../support/launch';
import { testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
type Seg = { epoch: number; index: number; kbps: number; gap: boolean; size: number; tapDropped: number; at: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Records every segment the bus passes on, in the main process. */
const record = (h: AppHandle) => h.main('(() => { globalThis.__segs = []; __minidj.bus.on("segment", (s) => globalThis.__segs.push({ epoch: s.epoch, index: s.index, kbps: s.kbps, gap: s.gap, size: s.bytes.length, tapDropped: s.tapDropped, at: Date.now() })); })()');
const segs = (h: AppHandle) => h.main<Seg[]>('globalThis.__segs');
async function ready(h: AppHandle): Promise<void> {
  await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
}

test('the engine streams the program bus as 1.008 s MP3 segments at the chosen quality, and stops when asked', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await ready(h); await record(h);
    await h.engineCommand({ cmd: 'stream', kbps: 256 });
    await expect.poll(async () => (await segs(h)).length, { timeout: 8000 }).toBeGreaterThanOrEqual(3);
    const before = (await segs(h)).length; await sleep(10000); const all = await segs(h);
    expect(all.length - before).toBeGreaterThanOrEqual(9); expect(all.length - before).toBeLessThanOrEqual(11);
    expect(new Set(all.map((s) => s.epoch)).size).toBe(1);
    expect(all.map((s) => s.index)).toEqual(all.map((_, i) => i));
    for (const s of all) expect([s.kbps, s.size, s.gap, s.tapDropped]).toEqual([256, 32256, false, 0]);
    await h.engineCommand({ cmd: 'stream', kbps: 128 });
    await expect.poll(async () => (await segs(h)).some((s) => s.epoch !== all[0]!.epoch), { timeout: 4000 }).toBe(true);
    const next = (await segs(h)).find((s) => s.epoch !== all[0]!.epoch)!;
    expect([next.kbps, next.size, next.index]).toEqual([128, 16128, 0]);
    await h.engineCommand({ cmd: 'stream', kbps: null });
    await sleep(1500); const stopped = (await segs(h)).length; await sleep(3000);
    expect((await segs(h)).length).toBe(stopped);
  } finally { await h.close(); }
});

test('streaming does not change what the DJ hears', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await ready(h);
    const levels = async () => (await h.probe([440, 620, 1000], 1)).toneDb.flat();
    const first = await levels();
    await h.engineCommand({ cmd: 'stream', kbps: 320 });
    await record(h); await expect.poll(async () => (await segs(h)).length, { timeout: 8000 }).toBeGreaterThanOrEqual(1);
    const second = await levels();
    second.forEach((db, i) => expect(Math.abs(db - first[i]!), `level ${i}`).toBeLessThan(0.3));
    const underruns = (await h.engineState())!.input.underruns; await sleep(10000);
    expect((await h.engineState())!.input.underruns).toBe(underruns);
  } finally { await h.close(); }
});

test('a stream asked for again at the same quality changes nothing', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await ready(h); await record(h);
    await h.engineCommand({ cmd: 'stream', kbps: 192 });
    await expect.poll(async () => (await segs(h)).length, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
    await h.engineCommand({ cmd: 'stream', kbps: 192 });
    const n = (await segs(h)).length;
    await expect.poll(async () => (await segs(h)).length, { timeout: 6000 }).toBeGreaterThanOrEqual(n + 3);
    const all = await segs(h);
    expect(new Set(all.map((s) => s.epoch)).size).toBe(1); expect(all.map((s) => s.index)).toEqual(all.map((_, i) => i));
    for (const s of all) expect(s.size).toBe(24192);
  } finally { await h.close(); }
});
