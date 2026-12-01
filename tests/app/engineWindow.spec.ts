import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { DEFAULT_STEPS } from '../../src/shared/actions';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
/** Keeps, in the main process, what the engine window sends on `channel`: a recording chunk as [session, bytes], device lists as they are. */
const keep = (h: AppHandle, channel: string) => h.main(`(() => { const got = (globalThis.__kept ??= {}); got[${JSON.stringify(channel)}] = [];
  ${ENGINE}.webContents.ipc.on(${JSON.stringify(channel)}, (_e, a, b) => got[${JSON.stringify(channel)}].push(b === undefined ? a : [a, b.length])); })()`);
const kept = <T>(h: AppHandle, channel: string) => h.main<T[]>(`globalThis.__kept[${JSON.stringify(channel)}]`);
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('recording in the engine: 100 ms chunks of 16-bit stereo, tagged with their session, and none after the stop', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await keep(h, 'engine:record');
    await h.engineCommand({ cmd: 'record', id: 7 }); await pause(3000); await h.engineCommand({ cmd: 'record', id: null }); await pause(2500); // the last part's way back to the main process: 2.5 s of margin
    const got = await kept<[number, number]>(h, 'engine:record');
    expect(got.every(([id]) => id === 7)).toBe(true); expect(got.every(([, n]) => n > 0 && n % 4 === 0)).toBe(true);
    // About 30 whole chunks in the 3 s between the two commands; the bounds leave 2 s for either command to be late.
    const whole = got.filter(([, n]) => n === 19200).length; expect(whole).toBeGreaterThanOrEqual(10); expect(whole).toBeLessThanOrEqual(50);
    expect(got.length - whole).toBeLessThanOrEqual(1); // the last part, at the stop
    await pause(2000); expect((await kept(h, 'engine:record')).length).toBe(got.length);
  } finally { await h.close(); }
});

test('the engine reports its devices, never lists the cable, and says when the chosen output is not there while the music plays on', async () => { // Review Focus 5
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await keep(h, 'engine:devices');
    await h.engineCommand({ cmd: 'output', label: 'No Such Speakers' });
    await expect.poll(async () => (await kept<{ outputMissing: boolean }>(h, 'engine:devices')).at(-1)?.outputMissing, LONG).toBe(true);
    const d = (await kept<{ inputs: string[]; outputs: string[] }>(h, 'engine:devices')).at(-1)!;
    expect(d.inputs.some((n) => n.includes('Fake'))).toBe(true); expect(d.outputs.some((n) => n.includes('VB-Audio Virtual Cable') || n.startsWith('CABLE In'))).toBe(false);
    expect((await h.engineState())!.audioFlowing).toBe(true); expect((await h.probe([1000], 0.5)).toneDb[0]![0]).toBeGreaterThan(-22);
    await h.engineCommand({ cmd: 'output', label: null });
    await expect.poll(async () => (await kept<{ outputMissing: boolean }>(h, 'engine:devices')).at(-1)?.outputMissing, LONG).toBe(false);
  } finally { await h.close(); }
});

test('step sizes from the main process reach the music channel', async () => {
  const h = await launchApp();
  try {
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await h.engineCommand({ cmd: 'steps', steps: { ...DEFAULT_STEPS, eqDb: 3 } });
    await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' });
    await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
  } finally { await h.close(); }
});
